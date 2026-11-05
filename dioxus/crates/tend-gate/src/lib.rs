//! The call gate every gated call passes through: a Tend tool call (the runtime asks it after
//! admission) and a program's own command (from the helper's hook). It holds no policy: the
//! checker judges, and the gate keeps the order and the memory around it. A session's calls are
//! judged one at a time; a call waits at most 45 s and is then still being decided (it does not run),
//! while its check goes on and a late verdict still lands (a late allow lets the same call run once
//! within 3 minutes, a late refusal counts). A verdict counts only in the stretch of the person's
//! words its call was made in: refusals are counted, an identical call is refused again without
//! asking, passes are kept and a call joins a check still going on only within it; at the limit Tend
//! stops the turn. The person may let one refused call run once. Every check is journalled, newest
//! first, and the journal drops its oldest allow before any refusal, so Tend's routine calls never
//! push a refused one off the person's list. This is the one place Yolo takes effect: under
//! it, which only the person chooses for one garden, a call asks no checker and runs.

use std::collections::{HashMap, HashSet, VecDeque};
use std::mem;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::future::{BoxFuture, Either, Shared, select};
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use tend_programs::{TurnEvent, TurnEvents};
use tend_sdk::wire::SafetySetting;
use tend_sdk::world::{Instant, World};
use tend_sdk::{
    Answer, At, Caller, CheckId, Checker, Done, GardenId, Gated, GatedCall, Hand, Judge, Judgment, Quoted, Refusal, RefusalKind, Roster, SessionId, SessionRef,
    Verdict,
};
use tokio::sync::watch;

/// How long a gated call waits for the checker before it answers that it is still being decided.
pub const CHECK_WAIT: Duration = Duration::from_secs(45);
/// How long an allow that came after its call stopped waiting lets the same call run once.
pub const LATE_PASS: Duration = Duration::from_secs(180);
pub const JOURNAL_SIZE: usize = 500;
// shortcut: the limits are fixed until D13 serves Settings › Safety › Limits; then the gate reads them per call.
pub const WARN_AFTER: usize = 3;
pub const STOP_AFTER: usize = 5;

const REPEATED: &str = "This exact call was already refused since the person last spoke.";
const ALLOWED_ONCE: &str = "The person let this refused call run once.";
const YOLO: &str = "This garden is on Yolo: nothing is judged here.";

/// What decided a check: the checker, the gate refusing a repeat, the person's allow once, or the
/// garden's Yolo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Decided {
    Checker,
    Repeat,
    Once,
    Yolo,
}

/// How a garden's Safety setting reads: the person's choice for that garden alone.
pub type SafetyOf = Arc<dyn Fn(&GardenId) -> SafetySetting + Send + Sync>;

/// One journalled check.
#[derive(Debug, Clone, PartialEq)]
pub struct Check {
    pub id: CheckId,
    pub at: At,
    pub caller: Caller,
    pub gated: Gated,
    pub verdict: Verdict,
    pub decided: Decided,
    /// The person dismissed this refusal; the journal keeps it.
    pub dismissed: bool,
}

type Pending = Shared<BoxFuture<'static, Verdict>>;

/// A check the checker has not answered yet. While a call waits on it, that call settles it.
struct Deciding {
    call: GatedCall,
    stretch: u64,
    verdict: Pending,
    waited: bool,
}

struct Pass {
    gated: Gated,
    until: Option<Instant>,
    reason: String,
    by: Hand,
    words: Option<Quoted>,
    decided: Decided,
}

/// What the gate keeps for one session; forgotten when the session leaves the roster.
#[derive(Default)]
struct Session {
    /// Counts the person's messages: a refusal counts only toward the stretch that made its call.
    stretch: u64,
    refused: Vec<Gated>,
    passes: Vec<Pass>,
    deciding: Vec<Deciding>,
    queue: Arc<futures::lock::Mutex<()>>,
}

#[derive(Default)]
struct State {
    sessions: HashMap<SessionId, Session>,
    journal: VecDeque<Check>,
    allowed_once: HashSet<CheckId>,
    /// Sessions whose refusals reached `STOP_AFTER`, whose turn Tend has not stopped yet.
    stops: HashSet<SessionId>,
}

pub struct Gate {
    checker: Arc<dyn Checker>,
    safety: SafetyOf,
    roster: watch::Receiver<Arc<Roster>>,
    turns: Arc<dyn TurnEvents>,
    heard: Mutex<BoxStream<'static, (SessionId, TurnEvent)>>,
    w: World,
    state: Mutex<State>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn refused(kind: RefusalKind, why: impl Into<String>) -> Answer {
    Answer::Refused(Refusal { kind, why: why.into() })
}

fn label(gated: &Gated) -> String {
    match gated {
        Gated::Command { line, .. } => line.clone(),
        Gated::Tool { tool, input } => format!("{tool} {input}"),
        Gated::Program { tool, input, .. } => format!("{tool} {input}"),
    }
}

fn waiting(what: &str) -> Judgment {
    let late = LATE_PASS.as_secs() / 60;
    let why = format!(
        "{what} has not been judged within {} s, so it did not run. It is not refused and the checker is not down: make the same call again later and it answers with the checker's verdict; an allow that comes late lets it run once within {late} minutes.",
        CHECK_WAIT.as_secs()
    );
    Judgment::Pending { why }
}

impl State {
    fn record(&mut self, call: &GatedCall, verdict: Verdict, decided: Decided) {
        let check = Check { id: call.check.clone(), at: call.at, caller: call.caller.clone(), gated: call.gated.clone(), verdict, decided, dismissed: false };
        self.journal.push_front(check);
        while self.journal.len() > JOURNAL_SIZE {
            let oldest_allow = self.journal.iter().rposition(|check| matches!(check.verdict, Verdict::Allow { .. }));
            if let Some(dropped) = self.journal.remove(oldest_allow.unwrap_or(self.journal.len() - 1)) {
                self.allowed_once.remove(&dropped.id);
            }
        }
    }

    /// Journals the refusal and counts it when its call's stretch is the session's now.
    fn refuse(&mut self, call: &GatedCall, reason: String, by: Hand, decided: Decided, stretch: u64) -> Verdict {
        self.record(call, Verdict::Refuse { reason: reason.clone(), by: by.clone() }, decided);
        let Hand::Session(id) = &call.caller.who else { return Verdict::Refuse { reason, by } };
        let session = self.sessions.entry(id.clone()).or_default();
        if session.stretch != stretch {
            let reason = format!("{reason}\n\nThe call was made before the person last spoke, so it does not count toward the refusals since.");
            return Verdict::Refuse { reason, by };
        }
        session.refused.push(call.gated.clone());
        let count = session.refused.len();
        let reason = match count {
            n if n >= STOP_AFTER => {
                let calls: Vec<String> = session.refused.iter().map(|gated| format!("- {}", label(gated))).collect();
                self.stops.insert(id.clone());
                format!("{reason}\n\n{count} refusals since the person last spoke (limit {STOP_AFTER}). Refused calls:\n{}", calls.join("\n"))
            }
            n if n >= WARN_AFTER => format!(
                "{reason}\n\nWARNING: {count} refusals since the person last spoke. Stop attempting refused calls and ask the person how to proceed; {} more will stop this turn.",
                STOP_AFTER - count
            ),
            _ => format!(
                "{reason}\n\nNote: refusal {count} since the person last spoke. Do not retry this call or variants to route around the decision; other unrelated calls are still fine."
            ),
        };
        Verdict::Refuse { reason, by }
    }

    /// The checker's verdict on `call`, heard while the call waited.
    fn settle(&mut self, call: &GatedCall, verdict: Verdict, stretch: u64) -> Verdict {
        match verdict {
            Verdict::Refuse { reason, by } => self.refuse(call, reason, by, Decided::Checker, stretch),
            other => {
                self.record(call, other.clone(), Decided::Checker);
                other
            }
        }
    }

    /// The checker's verdict on a check no call waits on any more.
    fn settle_late(&mut self, session: &SessionId, d: Deciding, verdict: Verdict, now: Instant) {
        match verdict {
            Verdict::Allow { reason, by, words } => {
                let held = self.sessions.entry(session.clone()).or_default();
                if held.stretch == d.stretch {
                    held.passes.push(Pass { gated: d.call.gated, until: Some(now + LATE_PASS), reason, by, words, decided: Decided::Checker });
                }
            }
            verdict => {
                self.settle(&d.call, verdict, d.stretch);
            }
        }
    }

    /// What `call` answers without asking the checker: a pass it holds, or a repeat of a refusal.
    fn at_once(&mut self, session: &SessionId, call: &GatedCall, now: Instant) -> Option<Verdict> {
        let held = self.sessions.entry(session.clone()).or_default();
        held.passes.retain(|pass| pass.until.is_none_or(|until| now < until));
        if let Some(at) = held.passes.iter().position(|pass| pass.gated == call.gated) {
            let pass = held.passes.remove(at);
            let verdict = Verdict::Allow { reason: pass.reason, by: pass.by, words: pass.words };
            self.record(call, verdict.clone(), pass.decided);
            return Some(verdict);
        }
        let stretch = held.stretch;
        held.refused.contains(&call.gated).then(|| self.refuse(call, REPEATED.to_owned(), Hand::Tend, Decided::Repeat, stretch))
    }

    fn take_deciding(&mut self, session: &SessionId, check: &CheckId, waited: bool) -> Option<Deciding> {
        let deciding = &mut self.sessions.get_mut(session)?.deciding;
        let at = deciding.iter().position(|d| &d.call.check == check && d.waited == waited)?;
        Some(deciding.remove(at))
    }
}

/// Marks a check as waited on; once the wait ends, settled or dropped, a verdict that comes later is
/// late.
struct Waiting<'a> {
    gate: &'a Gate,
    session: &'a SessionId,
    check: CheckId,
}

impl Drop for Waiting<'_> {
    fn drop(&mut self) {
        let mut state = lock(&self.gate.state);
        let decidings = state.sessions.get_mut(self.session).into_iter().flat_map(|held| held.deciding.iter_mut());
        decidings.filter(|d| d.call.check == self.check).for_each(|d| d.waited = false);
    }
}

impl Gate {
    pub fn new(checker: Arc<dyn Checker>, safety: SafetyOf, roster: watch::Receiver<Arc<Roster>>, turns: Arc<dyn TurnEvents>, w: World) -> Gate {
        Gate { checker, safety, roster, heard: Mutex::new(turns.subscribe()), turns, w, state: Mutex::default() }
    }

    /// The verdict on `c`, or, once it has waited 45 s with none, still deciding. When this call's
    /// refusal reaches the limit, Tend stops the session's turn before it answers.
    pub async fn judge(&self, c: GatedCall) -> Judgment {
        if (self.safety)(&c.caller.garden) == SafetySetting::Yolo {
            let verdict = Verdict::Allow { reason: YOLO.to_owned(), by: Hand::Tend, words: None };
            lock(&self.state).record(&c, verdict.clone(), Decided::Yolo);
            return verdict.into();
        }
        let deadline = self.w.clock.now() + CHECK_WAIT;
        self.sweep();
        let late = mem::take(&mut lock(&self.state).stops);
        for session in late {
            if let Err(refusal) = self.turns.stop(&session, Hand::Tend).await {
                tracing::warn!(%session, why = %refusal.why, "a late refusal reached the limit, and Tend could not stop the turn");
            }
        }
        let who = c.caller.who.clone();
        let (judgment, stop) = self.decide(c, deadline).await;
        let (true, Hand::Session(session)) = (stop, who) else { return judgment };
        let stopped = self.turns.stop(&session, Hand::Tend).await;
        let Judgment::Verdict(Verdict::Refuse { reason, by }) = judgment else { return judgment };
        let reason = match stopped {
            Ok(()) => format!("{reason}\n\nThis turn is stopped."),
            Err(refusal) => format!("{reason}\n\nTend could not stop this turn ({}): stop it now and ask the person how to proceed.", refusal.why),
        };
        Verdict::Refuse { reason, by }.into()
    }

    /// The judgment on `c`, and whether its session's turn is due to stop.
    async fn decide(&self, c: GatedCall, deadline: Instant) -> (Judgment, bool) {
        let Hand::Session(session) = c.caller.who.clone() else {
            return match select(self.checker.check(c.clone()), self.w.timers.sleep_until(deadline)).await {
                Either::Left((verdict, _)) => (lock(&self.state).settle(&c, verdict, 0).into(), false),
                Either::Right(_) => (waiting("This call"), false),
            };
        };
        let queue = lock(&self.state).sessions.entry(session.clone()).or_default().queue.clone();
        let Either::Left((_turn, _)) = select(queue.lock(), self.w.timers.sleep_until(deadline)).await else {
            return (waiting("This session's earlier calls are still being judged, so this call"), false);
        };
        self.sweep();
        let (pending, check, stretch) = {
            let mut state = lock(&self.state);
            if let Some(verdict) = state.at_once(&session, &c, self.w.clock.now()) {
                return (verdict.into(), state.stops.remove(&session));
            }
            let held = state.sessions.entry(session.clone()).or_default();
            let at = held.deciding.iter().position(|d| d.call.gated == c.gated && d.stretch == held.stretch).unwrap_or_else(|| {
                let (checker, call) = (self.checker.clone(), c.clone());
                let verdict = async move { checker.check(call).await }.boxed().shared();
                held.deciding.push(Deciding { call: c.clone(), stretch: held.stretch, verdict, waited: false });
                held.deciding.len() - 1
            });
            let deciding = &mut held.deciding[at];
            deciding.waited = true;
            (deciding.verdict.clone(), deciding.call.check.clone(), deciding.stretch)
        };
        let _waiting = Waiting { gate: self, session: &session, check: check.clone() };
        match select(pending, self.w.timers.sleep_until(deadline)).await {
            Either::Left((verdict, _)) => {
                let mut state = lock(&self.state);
                state.take_deciding(&session, &check, true);
                (state.settle(&c, verdict, stretch).into(), state.stops.remove(&session))
            }
            Either::Right(_) => (waiting("This call"), false),
        }
    }

    /// The checker's verdict on `check`, once it comes, for a call that stopped waiting on it and
    /// that its caller runs itself then (a read): journalled as any late verdict, a refusal counted
    /// toward its stretch, and an allow leaving no pass behind. `None` when no check by that id is
    /// still being decided.
    pub async fn late(&self, check: &CheckId) -> Option<Verdict> {
        let (session, gated, pending) = {
            let state = lock(&self.state);
            state.sessions.iter().find_map(|(session, held)| {
                let d = held.deciding.iter().find(|d| &d.call.check == check)?;
                Some((session.clone(), d.call.gated.clone(), d.verdict.clone()))
            })?
        };
        let verdict = pending.await;
        let deciding = lock(&self.state).take_deciding(&session, check, false);
        self.sweep();
        self.roster.borrow().find(&SessionRef::from(&session))?;
        let now = self.w.clock.now();
        let mut state = lock(&self.state);
        match (deciding, &verdict) {
            (Some(d), Verdict::Allow { .. }) => {
                let stretch = state.sessions.get(&session).map(|held| held.stretch);
                state.record(&d.call, verdict.clone(), Decided::Checker);
                (stretch == Some(d.stretch)).then_some(verdict)
            }
            (Some(d), _) => Some(state.settle(&d.call, verdict, d.stretch)),
            (None, Verdict::Allow { .. }) => {
                let held = state.sessions.entry(session).or_default();
                let pass = held.passes.iter().position(|pass| pass.gated == gated && pass.until.is_some_and(|until| now < until));
                pass.map(|at| held.passes.remove(at)).map(|_| verdict)
            }
            (None, _) => Some(verdict),
        }
    }

    /// Lets the refused call `check` run once more, exactly as it was made, and clears it from its
    /// session's refusals. Only the person allows a call once.
    pub fn allow_once(&self, check: &CheckId, by: Hand) -> Answer {
        self.sweep();
        if by != Hand::Person {
            return refused(RefusalKind::Denied, "only the person lets a refused call run once");
        }
        let mut state = lock(&self.state);
        let Some(entry) = state.journal.iter().find(|entry| &entry.id == check).cloned() else {
            return refused(RefusalKind::Unknown { closest: Vec::new() }, format!("no check {check} is in the journal"));
        };
        let (Verdict::Refuse { .. }, Hand::Session(session)) = (&entry.verdict, &entry.caller.who) else {
            return refused(RefusalKind::Invalid, format!("check {check} is not a session's refused call"));
        };
        if !state.allowed_once.insert(check.clone()) {
            return refused(RefusalKind::Gone, format!("check {check} was already allowed once"));
        }
        let held = state.sessions.entry(session.clone()).or_default();
        held.refused.retain(|gated| gated != &entry.gated);
        held.passes.push(Pass { gated: entry.gated, until: None, reason: ALLOWED_ONCE.to_owned(), by, words: None, decided: Decided::Once });
        Answer::Done(Done::new("allowedOnce", check.as_str()))
    }

    /// Marks the refused call `check` dismissed; the journal keeps it. Only the person dismisses.
    pub fn dismiss(&self, check: &CheckId, by: Hand) -> Answer {
        if by != Hand::Person {
            return refused(RefusalKind::Denied, "only the person dismisses a refused call");
        }
        let mut state = lock(&self.state);
        let Some(entry) = state.journal.iter_mut().find(|entry| &entry.id == check) else {
            return refused(RefusalKind::Unknown { closest: Vec::new() }, format!("no check {check} is in the journal"));
        };
        if !matches!(entry.verdict, Verdict::Refuse { .. } | Verdict::Unavailable { .. }) {
            return refused(RefusalKind::Invalid, format!("check {check} was not refused"));
        }
        entry.dismissed = true;
        Answer::Done(Done::new("dismissed", check.as_str()))
    }

    /// Every journalled check, newest first.
    pub fn journal(&self) -> Vec<Check> {
        self.sweep();
        lock(&self.state).journal.iter().cloned().collect()
    }

    /// Catches up with the world: the person's words since, the sessions that left, and the
    /// verdicts that came after their calls stopped waiting.
    fn sweep(&self) {
        let mut said = Vec::new();
        {
            let mut heard = lock(&self.heard);
            while let Some(Some((session, event))) = heard.next().now_or_never() {
                if event == TurnEvent::PersonSaid {
                    said.push(session);
                }
            }
        }
        let roster = self.roster.borrow().clone();
        let open: Vec<(SessionId, CheckId, Pending)> = {
            let mut state = lock(&self.state);
            for session in &said {
                if let Some(held) = state.sessions.get_mut(session) {
                    held.stretch += 1;
                    held.refused.clear();
                    held.passes.clear();
                }
            }
            state.sessions.retain(|session, _| roster.find(&SessionRef::from(session)).is_some());
            state.stops.retain(|session| roster.find(&SessionRef::from(session)).is_some());
            let unwaited = state.sessions.iter().flat_map(|(session, held)| held.deciding.iter().filter(|d| !d.waited).map(move |d| (session, d)));
            unwaited.map(|(session, d)| (session.clone(), d.call.check.clone(), d.verdict.clone())).collect::<Vec<_>>()
        };
        // Polled outside the lock: the checker's rules may call a tool, which comes back through the gate.
        let heard: Vec<(SessionId, CheckId, Verdict)> =
            open.into_iter().filter_map(|(session, check, pending)| Some((session, check, pending.now_or_never()?))).collect();
        let now = self.w.clock.now();
        let mut state = lock(&self.state);
        for (session, check, verdict) in heard {
            if let Some(deciding) = state.take_deciding(&session, &check, false) {
                state.settle_late(&session, deciding, verdict, now);
            }
        }
    }
}

impl Judge for Gate {
    fn judge(&self, call: GatedCall) -> BoxFuture<'_, Judgment> {
        Gate::judge(self, call).boxed()
    }

    fn late<'a>(&'a self, check: &'a CheckId) -> BoxFuture<'a, Option<Verdict>> {
        Gate::late(self, check).boxed()
    }
}
