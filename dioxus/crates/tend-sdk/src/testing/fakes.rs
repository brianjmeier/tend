//! A fake of each port that crosses daemon modules. Each answers what its test set and records what
//! it was asked.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::channel::oneshot;
use futures::future::{pending, ready};
use serde_json::Value;
use tend_wire::next::{Answer, CheckId, Hand, Refusal, RefusalKind, SessionId, closest};
use tokio::sync::watch;

use super::lock;
use crate::{
    Admit, Admitted, BoxFuture, Brief, Call, Caller, Checker, GatedCall, Judge, Judgment, McpTools, MonitorId, MonitorSpec, Roster, RosterEntry, Said,
    SessionLookup, SessionRef, Told, ToolId, ToolListing, Verb, Verbs, Verdict, Words,
};

/// The roster a test writes: every watcher sees each change.
#[derive(Clone)]
pub struct FakeRoster {
    roster: Arc<watch::Sender<Arc<Roster>>>,
    /// The sessions `remove` ended, as the roster listed them.
    ended: Arc<Mutex<Roster>>,
}

impl FakeRoster {
    pub fn new(entries: Vec<RosterEntry>) -> FakeRoster {
        FakeRoster { roster: Arc::new(watch::Sender::new(Arc::new(Roster { entries }))), ended: Arc::default() }
    }

    /// Adds the session, or replaces the one with its id.
    pub fn put(&self, entry: RosterEntry) {
        self.roster.send_modify(|roster| {
            let mut entries: Vec<RosterEntry> = roster.entries.iter().filter(|kept| kept.id != entry.id).cloned().collect();
            entries.push(entry);
            *roster = Arc::new(Roster { entries });
        });
    }

    /// Ends the session: the roster lists it no more, and the lookup answers that it ended.
    pub fn remove(&self, id: &SessionId) {
        self.roster.send_modify(|roster| {
            let (ended, entries) = roster.entries.iter().cloned().partition(|kept| &kept.id == id);
            lock(&self.ended).entries.extend(ended);
            *roster = Arc::new(Roster { entries });
        });
    }

    pub fn roster(&self) -> Arc<Roster> {
        self.roster.borrow().clone()
    }

    pub fn watch(&self) -> watch::Receiver<Arc<Roster>> {
        self.roster.subscribe()
    }

    /// `Ok` while the roster lists `session`: one `remove` ended is refused `Gone`, and one it never
    /// listed `Unknown`, naming the closest it lists (KI-A).
    pub(super) fn live(&self, session: &SessionId) -> Result<(), Refusal> {
        let roster = self.roster();
        if roster.get(session).is_some() {
            Ok(())
        } else if lock(&self.ended).get(session).is_some() {
            Err(Refusal { kind: RefusalKind::Gone, why: format!("{session} has ended") })
        } else {
            let closest = closest(session.as_str(), roster.entries.iter().map(|entry| entry.id.as_str()));
            Err(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no session {session} is on the roster") })
        }
    }
}

/// Finds sessions in a `FakeRoster`, keeping every reference it was asked about.
pub struct FakeLookup {
    roster: FakeRoster,
    asked: Mutex<Vec<SessionRef>>,
}

impl FakeLookup {
    pub fn new(roster: FakeRoster) -> FakeLookup {
        FakeLookup { roster, asked: Mutex::default() }
    }

    pub fn asked(&self) -> Vec<SessionRef> {
        lock(&self.asked).clone()
    }
}

impl SessionLookup for FakeLookup {
    fn find(&self, r: &SessionRef) -> Option<RosterEntry> {
        lock(&self.asked).push(r.clone());
        self.roster.roster().find(r).cloned()
    }

    fn watch(&self) -> watch::Receiver<Arc<Roster>> {
        self.roster.watch()
    }

    fn ended(&self, r: &SessionRef) -> bool {
        lock(&self.asked).push(r.clone());
        self.roster.roster().find(r).is_none() && lock(&self.roster.ended).find(r).is_some()
    }
}

/// What each session on a `FakeRoster` was told, as a test says it.
pub struct FakeWords {
    roster: FakeRoster,
    told: Mutex<BTreeMap<SessionId, Told>>,
}

impl FakeWords {
    pub fn new(roster: FakeRoster) -> FakeWords {
        FakeWords { roster, told: Mutex::default() }
    }

    /// The person types `said` in `session`, after every line before it.
    pub fn say(&self, session: &SessionId, said: Said) {
        lock(&self.told).entry(session.clone()).or_default().said.push(said);
    }

    /// `session` was started with `brief`.
    pub(super) fn brief(&self, session: &SessionId, brief: Brief) {
        lock(&self.told).entry(session.clone()).or_default().brief = Some(brief);
    }
}

impl Words for FakeWords {
    fn told(&self, session: &SessionId) -> BoxFuture<'_, Result<Told, Refusal>> {
        let told = self.roster.live(session).map(|()| lock(&self.told).get(session).cloned().unwrap_or_default());
        ready(told).boxed()
    }
}

/// Admits every call but those to a tool it was told to refuse, as its caller wears now, keeping
/// every call it was asked.
#[derive(Default)]
pub struct FakeAdmit {
    refusals: Mutex<BTreeMap<ToolId, Refusal>>,
    wearing: Mutex<HashMap<Hand, Caller>>,
    asked: Mutex<Vec<Call>>,
}

impl FakeAdmit {
    /// Every later call to `tool` is refused with `refusal`.
    pub fn refuse(&self, tool: ToolId, refusal: Refusal) {
        lock(&self.refusals).insert(tool, refusal);
    }

    /// Every later call from `caller.who` is admitted as `caller`, whatever scarf and garden the
    /// call carries: the session changed scarf since its program last listed its tools.
    pub fn wears(&self, caller: Caller) {
        lock(&self.wearing).insert(caller.who.clone(), caller);
    }

    pub fn asked(&self) -> Vec<Call> {
        lock(&self.asked).clone()
    }
}

impl Admit for FakeAdmit {
    fn admit(&self, call: &Call) -> Result<Admitted, Refusal> {
        lock(&self.asked).push(call.clone());
        match lock(&self.refusals).get(&call.tool) {
            Some(refusal) => Err(refusal.clone()),
            None => Ok(Admitted { caller: lock(&self.wearing).get(&call.caller.who).unwrap_or(&call.caller).clone() }),
        }
    }
}

/// Answers every gated call with one answer (a judge's judgment, a checker's verdict), never, or
/// once the test answers its check, keeping every call it was asked.
struct Verdicts<T> {
    answers: Answers<T>,
    asked: Mutex<Vec<GatedCall>>,
}

enum Answers<T> {
    Every(T),
    Never,
    Held(Mutex<BTreeMap<CheckId, oneshot::Sender<T>>>),
}

impl<T: Clone + From<Verdict> + Send + 'static> Verdicts<T> {
    fn new(answers: Answers<T>) -> Verdicts<T> {
        Verdicts { answers, asked: Mutex::default() }
    }

    fn answer(&self, call: GatedCall) -> BoxFuture<'_, T> {
        let check = call.check.clone();
        lock(&self.asked).push(call);
        match &self.answers {
            Answers::Every(verdict) => ready(verdict.clone()).boxed(),
            Answers::Never => pending().boxed(),
            Answers::Held(waiting) => {
                let (tell, told) = oneshot::channel();
                lock(waiting).insert(check, tell);
                told.map(|told| told.unwrap_or_else(|_| Verdict::Unavailable { why: "the test never answered".to_owned() }.into())).boxed()
            }
        }
    }

    /// Hands `verdict` to the held call on `check`, and answers whether one still waited on it.
    fn settle(&self, check: &CheckId, verdict: T) -> bool {
        match &self.answers {
            Answers::Held(waiting) => lock(waiting).remove(check).is_some_and(|tell| tell.send(verdict).is_ok()),
            Answers::Every(_) | Answers::Never => false,
        }
    }

    fn asked(&self) -> Vec<GatedCall> {
        lock(&self.asked).clone()
    }
}

/// The gate as the runtime sees it.
pub struct FakeJudge {
    verdicts: Verdicts<Judgment>,
    late: Option<Verdict>,
}

impl FakeJudge {
    pub fn answering(judgment: impl Into<Judgment>) -> FakeJudge {
        FakeJudge { verdicts: Verdicts::new(Answers::Every(judgment.into())), late: None }
    }

    /// A gate that never answers, for the deadline its caller keeps.
    pub fn silent() -> FakeJudge {
        FakeJudge { verdicts: Verdicts::new(Answers::Never), late: None }
    }

    /// A gate whose every call waits until the test answers its check.
    pub fn held() -> FakeJudge {
        FakeJudge { verdicts: Verdicts::new(Answers::Held(Mutex::default())), late: None }
    }

    /// This gate, whose checker gives `verdict` late on every check it was asked.
    pub fn late(self, verdict: Verdict) -> FakeJudge {
        FakeJudge { late: Some(verdict), ..self }
    }

    /// Answers the held call on `check`, and says whether one still waited on it: a call dropped
    /// first, or never made, hears nothing.
    pub fn answer(&self, check: &CheckId, judgment: impl Into<Judgment>) -> bool {
        self.verdicts.settle(check, judgment.into())
    }

    pub fn asked(&self) -> Vec<GatedCall> {
        self.verdicts.asked()
    }
}

impl Judge for FakeJudge {
    fn judge(&self, call: GatedCall) -> BoxFuture<'_, Judgment> {
        self.verdicts.answer(call)
    }

    fn late<'a>(&'a self, check: &'a CheckId) -> BoxFuture<'a, Option<Verdict>> {
        let asked = self.verdicts.asked().iter().any(|call| &call.check == check);
        ready(self.late.clone().filter(|_| asked)).boxed()
    }
}

/// The scarf that answers the gate's judge event, as the gate sees it.
pub struct FakeChecker {
    verdicts: Verdicts<Verdict>,
}

impl FakeChecker {
    pub fn answering(verdict: Verdict) -> FakeChecker {
        FakeChecker { verdicts: Verdicts::new(Answers::Every(verdict)) }
    }

    /// A checker that never answers, for the deadline the gate keeps.
    pub fn silent() -> FakeChecker {
        FakeChecker { verdicts: Verdicts::new(Answers::Never) }
    }

    /// A checker whose every call waits until the test answers its check, as a reviewer's late
    /// verdict would.
    pub fn held() -> FakeChecker {
        FakeChecker { verdicts: Verdicts::new(Answers::Held(Mutex::default())) }
    }

    /// Answers the held call on `check`, and says whether one still waited on it: a call dropped
    /// first, or never made, hears nothing.
    pub fn answer(&self, check: &CheckId, verdict: Verdict) -> bool {
        self.verdicts.settle(check, verdict)
    }

    pub fn asked(&self) -> Vec<GatedCall> {
        self.verdicts.asked()
    }
}

impl Checker for FakeChecker {
    fn check(&self, call: GatedCall) -> BoxFuture<'_, Verdict> {
        self.verdicts.answer(call)
    }
}

/// One call MCP made: who called, which tool, with what.
#[derive(Debug, Clone, PartialEq)]
pub struct McpCall {
    pub caller: SessionId,
    pub tool: ToolId,
    pub input: Value,
}

/// Lists the same tools to every caller and answers each tool as told, keeping who listed and
/// every call.
pub struct FakeMcpTools {
    tools: ToolListing,
    answers: Mutex<BTreeMap<ToolId, Answer>>,
    listed: Mutex<Vec<SessionId>>,
    called: Mutex<Vec<McpCall>>,
    repeated: Mutex<Vec<MonitorId>>,
}

impl FakeMcpTools {
    pub fn new(tools: ToolListing) -> FakeMcpTools {
        FakeMcpTools { tools, answers: Mutex::default(), listed: Mutex::default(), called: Mutex::default(), repeated: Mutex::default() }
    }

    /// The monitor behind each call that was a monitor repeating its check, in order.
    pub fn repeated(&self) -> Vec<MonitorId> {
        lock(&self.repeated).clone()
    }

    /// Every later call to `tool` answers `answer`.
    pub fn answer(&self, tool: ToolId, answer: Answer) {
        lock(&self.answers).insert(tool, answer);
    }

    pub fn listed(&self) -> Vec<SessionId> {
        lock(&self.listed).clone()
    }

    pub fn called(&self) -> Vec<McpCall> {
        lock(&self.called).clone()
    }
}

impl McpTools for FakeMcpTools {
    fn list(&self, caller: &SessionId) -> ToolListing {
        lock(&self.listed).push(caller.clone());
        self.tools.clone()
    }

    fn call(&self, caller: &SessionId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        lock(&self.called).push(McpCall { caller: caller.clone(), tool: tool.clone(), input });
        let listed = self.tools.tools.iter().any(|listed| &listed.id == tool);
        let answer = match (lock(&self.answers).get(tool).cloned(), listed) {
            (Some(answer), _) => answer,
            (None, true) => Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: format!("nothing answers {tool} yet") }),
            (None, false) => {
                let closest = self.tools.tools.iter().map(|listed| listed.id.to_string()).collect();
                Answer::Refused(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no tool is called {tool}") })
            }
        };
        ready(answer).boxed()
    }

    fn check(&self, caller: &SessionId, monitor: &MonitorId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        lock(&self.repeated).push(monitor.clone());
        self.call(caller, tool, input)
    }
}

/// Answers every verb with one answer, keeping each verb with the caller it was for, and lists each
/// hand the monitors its test gave it.
pub struct FakeVerbs {
    answer: Answer,
    asked: Mutex<Vec<(Caller, Verb)>>,
    monitors: Mutex<HashMap<Hand, Vec<(MonitorId, MonitorSpec)>>>,
}

impl FakeVerbs {
    pub fn answering(answer: Answer) -> FakeVerbs {
        FakeVerbs { answer, asked: Mutex::default(), monitors: Mutex::default() }
    }

    pub fn asked(&self) -> Vec<(Caller, Verb)> {
        lock(&self.asked).clone()
    }

    /// Every later read of `who`'s monitors lists `monitors`.
    pub fn lists(&self, who: Hand, monitors: Vec<(MonitorId, MonitorSpec)>) {
        lock(&self.monitors).insert(who, monitors);
    }
}

impl Verbs for FakeVerbs {
    fn act<'a>(&'a self, caller: &'a Caller, verb: Verb) -> BoxFuture<'a, Answer> {
        lock(&self.asked).push((caller.clone(), verb));
        ready(self.answer.clone()).boxed()
    }

    fn monitors(&self, caller: &Caller) -> Vec<(MonitorId, MonitorSpec)> {
        lock(&self.monitors).get(&caller.who).cloned().unwrap_or_default()
    }
}
