//! Code Tendies: a code-only scarf's rules running as a Tendy on this machine, through D3's
//! runtime, as `Hand::Tendy(id)`, so its asks are its own. A Tendy hears `Started` when it
//! starts, a `Tick` on the one cadence D24 keeps for every Tendy, each roster change while it runs
//! as `SessionChanged` (never one it missed), the person's presses and the answers to its asks. A
//! run that fails is a warning in its log and an outage while failures last, never a restart; a
//! run that crashes gets one restart, with the same id and its scarf's store, and a second crash
//! stops the Tendy for good.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::FutureExt;
use futures::future::{join_all, pending};
use tend_runtime::Runtime;
use tend_sdk::wire::{ActionId, Answered, AskId, At, GardenId, ScarfId, TendyId, TendyState, closest};
use tend_sdk::world::Instant;
use tend_sdk::{
    Answer, Caller, Done, Event, EventKind, Hand, MachineId, Outcome, Refusal, RefusalKind, Roster, RuleId, ScarfBook, SessionId, Value, WorkState, World,
};
use tokio::sync::{Notify, watch};

/// What R2 hands the Tendies: the runtime that runs their rules, the scarves it compiled, D11's
/// roster (loaded before any Tendy starts), this machine, Home's garden, which every code Tendy
/// runs in, and the cadence every Tendy ticks on.
pub struct Parts {
    pub world: World,
    pub runtime: Runtime,
    pub book: Arc<dyn ScarfBook>,
    pub roster: watch::Receiver<Arc<Roster>>,
    pub machine: MachineId,
    pub home: GardenId,
    pub every: Duration,
}

/// How many rows of a Tendy's log a reader has already read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cursor(pub usize);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LogKind {
    Did,
    Warning,
    Fault,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LogRow {
    pub at: At,
    pub kind: LogKind,
    pub words: String,
}

struct Tendy {
    scarf: ScarfId,
    next_tick: Instant,
    restarted: bool,
    restarting: Option<At>,
    stopped: Option<At>,
    waiting: Option<(AskId, At)>,
    /// The last failure's why, when failures began, and how many runs have failed since.
    outage: Option<(String, At, u32)>,
    // shortcut: the log keeps every row for the Tendy's life (settled runs write none); cap it once a Tendy fails for weeks.
    log: Vec<LogRow>,
}

impl Tendy {
    fn note(&mut self, at: At, kind: LogKind, words: String) {
        self.log.push(LogRow { at, kind, words });
    }
}

// shortcut: D3 ends a panicking rule run as a refusal like any other, so a crash is told by its
// words; upgrade once C5's `Outcome` tells a crash apart (contract request).
fn crashed(refusal: &Refusal) -> bool {
    refusal.kind == RefusalKind::Unreachable && refusal.why.contains(" panicked: ")
}

fn states(roster: &Roster) -> BTreeMap<SessionId, WorkState> {
    roster.entries.iter().map(|entry| (entry.id.clone(), entry.state.clone())).collect()
}

/// What changed from `seen` to `now`: each session whose state is new, then each that left, as
/// done.
fn changes(seen: &BTreeMap<SessionId, WorkState>, now: &BTreeMap<SessionId, WorkState>) -> Vec<Event> {
    let changed = now.iter().filter(|(id, state)| seen.get(*id) != Some(*state)).map(|(id, state)| (id, state.clone()));
    let left = seen.keys().filter(|id| !now.contains_key(*id)).map(|id| (id, WorkState::Done { handed_to: None }));
    changed.chain(left).map(|(session, state)| Event::SessionChanged { session: session.clone(), state }).collect()
}

pub struct Tendies {
    w: World,
    runtime: Runtime,
    book: Arc<dyn ScarfBook>,
    roster: watch::Receiver<Arc<Roster>>,
    machine: MachineId,
    home: GardenId,
    every: Duration,
    tendies: Mutex<BTreeMap<TendyId, Tendy>>,
    started: Notify,
}

impl Tendies {
    pub fn new(parts: Parts) -> Tendies {
        let Parts { world, runtime, book, roster, machine, home, every } = parts;
        Tendies { w: world, runtime, book, roster, machine, home, every, tendies: Mutex::default(), started: Notify::new() }
    }

    fn lock(&self) -> MutexGuard<'_, BTreeMap<TendyId, Tendy>> {
        self.tendies.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn note(&self, t: &TendyId, kind: LogKind, words: String) {
        let at = self.w.clock.wall();
        if let Some(tendy) = self.lock().get_mut(t) {
            tendy.note(at, kind, words);
        }
    }

    /// Starts a Tendy wearing the code-only `scarf` on this machine, and answers once its rules
    /// have heard `Started`.
    ///
    /// # Errors
    /// `Invalid` for another machine (its own daemon starts it) or a scarf agents wear; `Unknown`
    /// for a scarf the registry lacks.
    pub async fn start(&self, scarf: &ScarfId, on: &MachineId) -> Result<TendyId, Refusal> {
        let refused = |kind: RefusalKind, why: String| Err(Refusal { kind, why });
        if *on != self.machine {
            return refused(RefusalKind::Invalid, format!("this daemon runs Tendies on {}, not on {on}", self.machine));
        }
        match self.book.scarf(scarf) {
            None => return refused(RefusalKind::Unknown { closest: Vec::new() }, format!("no scarf {scarf} is compiled in")),
            Some(worn) if !worn.code_only => return refused(RefusalKind::Invalid, format!("{scarf} is worn by agents: start it as a session")),
            Some(_) => {}
        }
        let id = TendyId::parse(format!("t-{}", self.w.ids.mint().as_str())).map_err(|error| Refusal { kind: RefusalKind::Invalid, why: error.to_string() })?;
        let tendy = Tendy {
            scarf: scarf.clone(),
            next_tick: self.w.clock.now() + self.every,
            restarted: false,
            restarting: None,
            stopped: None,
            waiting: None,
            outage: None,
            log: Vec::new(),
        };
        self.lock().insert(id.clone(), tendy);
        self.note(&id, LogKind::Did, format!("started, wearing {scarf}"));
        self.started.notify_one();
        self.deliver(&id, Event::Started).await;
        Ok(id)
    }

    /// The Tendy's state, none for a Tendy this daemon never started.
    pub fn state(&self, t: &TendyId) -> Option<TendyState> {
        let tendies = self.lock();
        let tendy = tendies.get(t)?;
        Some(match (&tendy.stopped, &tendy.restarting, &tendy.waiting, &tendy.outage) {
            (Some(since), ..) => TendyState::Stopped { since: *since },
            (None, Some(since), ..) => TendyState::Restarting { since: *since },
            (None, None, Some((ask, since)), _) => TendyState::WaitingOnYou { ask: ask.clone(), since: *since },
            (None, None, None, Some((cause, since, failed))) => TendyState::Outage { cause: cause.clone(), since: *since, failed: *failed },
            (None, None, None, None) => TendyState::Working { word: "working".to_owned() },
        })
    }

    /// The Tendy's log rows past the first `from`, oldest first.
    pub fn log(&self, t: &TendyId, from: Cursor) -> Vec<LogRow> {
        self.lock().get(t).and_then(|tendy| tendy.log.get(from.0..)).map(<[LogRow]>::to_vec).unwrap_or_default()
    }

    /// The person presses `b` on the Tendy's board: its rules hear it as the person's, and the
    /// answer says how they ended (a failure first, then a park).
    pub async fn press(&self, t: &TendyId, b: &ActionId) -> Answer {
        let known = {
            let tendies = self.lock();
            match tendies.get(t) {
                None => {
                    let closest = closest(t.as_str(), tendies.keys().map(TendyId::as_str));
                    Err(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no Tendy {t} runs here") })
                }
                Some(tendy) if tendy.stopped.is_some() => Err(Refusal { kind: RefusalKind::Gone, why: format!("{t} has stopped") }),
                Some(_) => Ok(()),
            }
        };
        if let Err(refusal) = known {
            return Answer::Refused(refusal);
        }
        self.note(t, LogKind::Did, format!("you pressed {b}"));
        let outcomes = self.deliver(t, Event::Pressed { action: b.clone(), input: Value::Null, by: Hand::Person }).await;
        if outcomes.is_empty() {
            return Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: format!("no rule of {t} answers {b}") });
        }
        let mut answer = Answer::Done(Done::new("pressed", b.as_str()));
        for (_, outcome) in outcomes {
            match outcome {
                Outcome::Failed(refusal) => return Answer::Refused(refusal),
                Outcome::Parked(condition) => answer = Answer::Queued(condition),
                Outcome::Settled => {}
            }
        }
        answer
    }

    /// The Tendy raised `ask` (R2 tells it, as D27 raises a Tendy's ask): it waits on the person.
    pub fn asked(&self, t: &TendyId, ask: AskId) {
        let at = self.w.clock.wall();
        if let Some(tendy) = self.lock().get_mut(t) {
            tendy.note(at, LogKind::Did, format!("asks you ({ask})"));
            tendy.waiting = Some((ask, at));
        }
    }

    /// The person answered one of the Tendy's asks (R2 wires it from D27): its rules hear it.
    pub async fn answered(&self, t: &TendyId, a: Answered) {
        if let Some(tendy) = self.lock().get_mut(t)
            && tendy.waiting.as_ref().is_some_and(|(ask, _)| *ask == a.ask)
        {
            tendy.waiting = None;
        }
        self.note(t, LogKind::Did, format!("you answered {}", a.ask));
        self.deliver(t, Event::Answered(a)).await;
    }

    /// The Tendy as its rules run: none once it has stopped.
    fn caller(&self, t: &TendyId) -> Option<Caller> {
        let tendies = self.lock();
        let tendy = tendies.get(t).filter(|tendy| tendy.stopped.is_none())?;
        Some(Caller { who: Hand::Tendy(t.clone()), scarf: tendy.scarf.clone(), garden: self.home.clone() })
    }

    /// Runs the Tendy's rules that wake on `e`, and keeps what their ends say of its health.
    async fn deliver(&self, t: &TendyId, e: Event) -> Vec<(RuleId, Outcome)> {
        let Some(caller) = self.caller(t) else { return Vec::new() };
        let kind = e.kind();
        let outcomes = self.runtime.emit(&caller, e).await;
        if let Some(crash) = self.heard(t, kind, &outcomes) {
            self.crashed(t, crash).await;
        }
        outcomes
    }

    /// Writes each failure into the Tendy's log and its outage; a run that ends without failing
    /// ends the outage. Answers the words of a run that crashed, if one did.
    fn heard(&self, t: &TendyId, kind: EventKind, outcomes: &[(RuleId, Outcome)]) -> Option<String> {
        let now = self.w.clock.wall();
        let mut tendies = self.lock();
        let tendy = tendies.get_mut(t)?;
        if kind == EventKind::Started {
            tendy.restarting = None;
        }
        let mut crash = None;
        for (rule, outcome) in outcomes {
            match outcome {
                Outcome::Failed(refusal) if crashed(refusal) => crash = Some(format!("{rule} crashed on {kind:?}: {}", refusal.why)),
                Outcome::Failed(refusal) => {
                    tendy.note(now, LogKind::Warning, format!("{rule} failed on {kind:?}: {}", refusal.why));
                    let (since, failed) = tendy.outage.take().map_or((now, 0), |(_, since, failed)| (since, failed));
                    tendy.outage = Some((refusal.why.clone(), since, failed.saturating_add(1)));
                }
                Outcome::Settled | Outcome::Parked(_) => {}
            }
        }
        if !outcomes.is_empty() && !outcomes.iter().any(|(_, outcome)| matches!(outcome, Outcome::Failed(_))) {
            tendy.outage = None;
        }
        crash
    }

    /// A crash: the Tendy's one restart, as the same Tendy, else it stops for good.
    async fn crashed(&self, t: &TendyId, crash: String) {
        let now = self.w.clock.wall();
        let restart = {
            let mut tendies = self.lock();
            let Some(tendy) = tendies.get_mut(t) else { return };
            if tendy.restarted {
                tendy.note(now, LogKind::Fault, format!("{crash}; stopped, as it had already started again once"));
                (tendy.stopped, tendy.restarting) = (Some(now), None);
                false
            } else {
                tendy.note(now, LogKind::Fault, format!("{crash}; starting it again, once"));
                (tendy.restarted, tendy.restarting) = (true, Some(now));
                true
            }
        };
        if restart {
            Box::pin(self.deliver(t, Event::Started)).await;
        }
    }

    /// Hands every running Tendy `e`.
    async fn to_all(&self, e: Event) {
        let ids: Vec<TendyId> = self.lock().keys().cloned().collect();
        join_all(ids.iter().map(|t| self.deliver(t, e.clone()))).await;
    }

    /// Ticks every running Tendy whose tick is due, and sets its next one a cadence on.
    async fn tick(&self) {
        let now = self.w.clock.now();
        let due: Vec<TendyId> = self
            .lock()
            .iter_mut()
            .filter(|(_, tendy)| tendy.stopped.is_none() && tendy.next_tick <= now)
            .map(|(id, tendy)| {
                tendy.next_tick = now + self.every;
                id.clone()
            })
            .collect();
        let at = self.w.clock.wall();
        join_all(due.iter().map(|t| self.deliver(t, Event::Tick { at }))).await;
    }

    /// The one loop R2 spawns: each Tendy's ticks, and each roster change from now on, to every
    /// running Tendy.
    pub async fn run(&self) {
        let mut roster = self.roster.clone();
        let mut seen = states(&roster.borrow_and_update());
        let mut listening = true;
        loop {
            let next = self.lock().values().filter(|tendy| tendy.stopped.is_none()).map(|tendy| tendy.next_tick).min();
            let tick = match next {
                Some(at) => self.w.timers.sleep_until(at).left_future(),
                None => pending().right_future(),
            };
            tokio::select! {
                () = tick => self.tick().await,
                changed = roster.changed(), if listening => match changed {
                    Ok(()) => {
                        let now = states(&roster.borrow_and_update());
                        for e in changes(&seen, &now) {
                            self.to_all(e).await;
                        }
                        seen = now;
                    }
                    Err(_) => listening = false,
                },
                () = self.started.notified() => {}
            }
        }
    }
}
