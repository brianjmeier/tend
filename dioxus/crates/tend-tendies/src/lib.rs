//! Code Tendies: a code-only scarf's rules running as a Tendy on this machine, through D3's
//! runtime, as `Hand::Tendy(id)`, so its asks are its own. A Tendy hears `Started` when it
//! starts, a `Tick` on the one cadence D24 keeps for every Tendy, each roster change while it runs
//! as `SessionChanged` (never one it missed), the person's presses and the answers to its asks. A
//! run that fails is a warning in its log and an outage while failures last, never a restart; a
//! run that crashes gets one restart, with the same id and its scarf's store, and a second crash
//! stops the Tendy for good, as the person's stop does. Which Tendies run here, and which stopped,
//! is kept over the state writer, so the daemon after a handover revives the same ones.

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::future::{join_all, pending};
use futures::stream::FuturesUnordered;
use futures::{FutureExt, StreamExt};
use serde::{Deserialize, Serialize};
use tend_runtime::Runtime;
use tend_sdk::wire::{ActionId, Answered, AskId, At, CodeTendy, GardenId, ScarfId, TendyId, TendyState, closest};
use tend_sdk::world::Instant;
use tend_sdk::{
    Answer, Caller, Done, Event, EventKind, Hand, MachineId, Outcome, Refusal, RefusalKind, Roster, RuleId, ScarfBook, SessionId, Value, WorkState, World,
};
use tend_state::{Change, Key, Writer};
use tokio::sync::{Notify, watch};

/// The part of the state document that records the Tendies run here.
const KEPT: &str = "tendies";
/// What R2 hands the Tendies: the runtime that runs their rules, the scarves it compiled, D11's
/// roster (loaded before any Tendy starts), this machine, the cadence every Tendy ticks on, and the state writer that keeps which Tendies run.
pub struct Parts {
    pub world: World,
    pub writer: Arc<Writer>,
    pub runtime: Runtime,
    pub book: Arc<dyn ScarfBook>,
    pub roster: watch::Receiver<Arc<Roster>>,
    pub machine: MachineId,
    pub every: Duration,
    /// The scarves whose Tendies stand in `home` from a daemon's first boot on.
    pub standing: Vec<ScarfId>,
    pub home: GardenId,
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
    garden: GardenId,
    next_tick: Instant,
    restarted: bool,
    restarting: Option<At>,
    stopped: Option<At>,
    /// Each open ask and when it was raised.
    asks: BTreeMap<AskId, At>,
    /// The last failure's why, when failures began, and how many runs have failed since.
    outage: Option<(String, At, u32)>,
    /// The rules whose last run failed: the outage lasts until each has run again without failing.
    failing: BTreeSet<RuleId>,
    // shortcut: the log keeps every row for the Tendy's life (settled runs write none); cap it once a Tendy fails for weeks.
    log: Vec<LogRow>,
}

/// A Tendy as the state document keeps it for the next daemon.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Kept {
    scarf: ScarfId,
    garden: GardenId,
    stopped: Option<At>,
}

type Record = BTreeMap<TendyId, Kept>;

impl Tendy {
    fn new(scarf: ScarfId, garden: GardenId, next_tick: Instant, stopped: Option<At>, first: LogRow) -> Tendy {
        Tendy {
            scarf,
            garden,
            next_tick,
            restarted: false,
            restarting: None,
            stopped,
            asks: BTreeMap::new(),
            outage: None,
            failing: BTreeSet::new(),
            log: vec![first],
        }
    }

    fn note(&mut self, at: At, kind: LogKind, words: String) {
        self.log.push(LogRow { at, kind, words });
    }

    /// Stopped, else Restarting, else waiting on its oldest open ask, else Outage, else Working.
    fn state(&self) -> TendyState {
        let oldest = self.asks.iter().min_by_key(|(_, since)| **since);
        match (&self.stopped, &self.restarting, oldest, &self.outage) {
            (Some(since), ..) => TendyState::Stopped { since: *since },
            (None, Some(since), ..) => TendyState::Restarting { since: *since },
            (None, None, Some((ask, since)), _) => TendyState::WaitingOnYou { ask: ask.clone(), since: *since },
            (None, None, None, Some((cause, since, failed))) => TendyState::Outage { cause: cause.clone(), since: *since, failed: *failed },
            (None, None, None, None) => TendyState::Working { word: "working".to_owned() },
        }
    }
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
    writer: Arc<Writer>,
    runtime: Runtime,
    book: Arc<dyn ScarfBook>,
    roster: watch::Receiver<Arc<Roster>>,
    machine: MachineId,
    every: Duration,
    standing: Vec<ScarfId>,
    home: GardenId,
    tendies: Mutex<BTreeMap<TendyId, Tendy>>,
    started: Notify,
}

impl Tendies {
    pub fn new(parts: Parts) -> Tendies {
        let Parts { world, writer, runtime, book, roster, machine, every, standing, home } = parts;
        Tendies { w: world, writer, runtime, book, roster, machine, every, standing, home, tendies: Mutex::default(), started: Notify::new() }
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

    /// Starts a Tendy wearing the code-only `scarf` in `garden` on this machine, and answers once
    /// its rules have heard `Started`; while one already runs wearing `scarf` there, answers that
    /// one, as D3 keeps one store per scarf in a garden.
    ///
    /// # Errors
    /// `Invalid` for another machine (its own daemon starts it) or a scarf agents wear; `Unknown`,
    /// with the closest, for a scarf the registry lacks.
    pub async fn start(&self, scarf: &ScarfId, garden: &GardenId, on: &MachineId) -> Result<TendyId, Refusal> {
        let refused = |kind: RefusalKind, why: String| Err(Refusal { kind, why });
        if *on != self.machine {
            return refused(RefusalKind::Invalid, format!("this daemon runs Tendies on {}, not on {on}", self.machine));
        }
        match self.book.scarf(scarf) {
            None => {
                let startable = self.book.scarves().into_iter().filter(|id| self.book.scarf(id).is_some_and(|worn| worn.code_only));
                let closest = closest(scarf.as_str(), startable.map(ScarfId::as_str));
                return refused(RefusalKind::Unknown { closest }, format!("no scarf {scarf} is compiled in"));
            }
            Some(worn) if !worn.code_only => return refused(RefusalKind::Invalid, format!("{scarf} is worn by agents: start it as a session")),
            Some(_) => {}
        }
        let id = {
            let mut tendies = self.lock();
            if let Some((running, _)) = tendies.iter().find(|(_, tendy)| tendy.scarf == *scarf && tendy.garden == *garden && tendy.stopped.is_none()) {
                return Ok(running.clone());
            }
            if let Some((stopped, tendy)) = tendies.iter_mut().find(|(_, tendy)| tendy.scarf == *scarf && tendy.garden == *garden) {
                let at = self.w.clock.wall();
                (tendy.stopped, tendy.restarted, tendy.next_tick) = (None, false, self.w.clock.now() + self.every);
                tendy.note(at, LogKind::Did, "started again".to_owned());
                stopped.clone()
            } else {
                let id = TendyId::parse(format!("t-{}", self.w.ids.mint().as_str()))
                    .map_err(|error| Refusal { kind: RefusalKind::Invalid, why: error.to_string() })?;
                let started = LogRow { at: self.w.clock.wall(), kind: LogKind::Did, words: format!("started, wearing {scarf}") };
                tendies.insert(id.clone(), Tendy::new(scarf.clone(), garden.clone(), self.w.clock.now() + self.every, None, started));
                id
            }
        };
        self.keep(&id, |record| {
            record.retain(|_, kept| kept.scarf != *scarf || kept.garden != *garden);
            record.insert(id.clone(), Kept { scarf: scarf.clone(), garden: garden.clone(), stopped: None });
        })
        .await;
        self.started.notify_one();
        self.deliver(&id, Event::Started).await;
        Ok(id)
    }

    /// The person stops the Tendy: its rules hear nothing more, and the daemon after a handover
    /// keeps it stopped.
    pub async fn stop(&self, t: &TendyId) -> Answer {
        let now = self.w.clock.wall();
        let stopped = {
            let mut tendies = self.lock();
            let closest = closest(t.as_str(), tendies.keys().map(TendyId::as_str));
            match tendies.get_mut(t) {
                None => Err(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no Tendy {t} runs here") }),
                Some(tendy) if tendy.stopped.is_some() => Err(Refusal { kind: RefusalKind::Gone, why: format!("{t} has stopped") }),
                Some(tendy) => {
                    tendy.note(now, LogKind::Did, "you stopped it".to_owned());
                    (tendy.stopped, tendy.restarting) = (Some(now), None);
                    Ok(())
                }
            }
        };
        if let Err(refusal) = stopped {
            return Answer::Refused(refusal);
        }
        self.keep_stopped(t, now).await;
        Answer::Done(Done::new("stopped", t.as_str()))
    }

    /// Ends Tendy `t` for good, as a garden's end ends its Tendies: its rules hear nothing more, and
    /// no later daemon brings it back. Answers whether it was here.
    pub async fn end(&self, t: &TendyId) -> bool {
        let ended = self.lock().remove(t).is_some();
        if ended {
            self.keep(t, |record| drop(record.remove(t))).await;
        }
        ended
    }

    /// Ends every Tendy in `garden` for good: its rules hear nothing more, and no later daemon or
    /// garden of that name brings it back. Answers which ended.
    pub async fn end_garden(&self, garden: &GardenId) -> Vec<TendyId> {
        let ended: Vec<TendyId> = {
            let mut tendies = self.lock();
            let ended = tendies.iter().filter(|(_, tendy)| tendy.garden == *garden).map(|(id, _)| id.clone()).collect();
            tendies.retain(|_, tendy| tendy.garden != *garden);
            ended
        };
        if let Some(any) = ended.first() {
            self.keep(any, |record| record.retain(|_, kept| kept.garden != *garden)).await;
        }
        ended
    }

    /// Brings back each Tendy the state document says ran here, as the same Tendy hearing
    /// `Started`, and lists each stopped one as stopped; one already here, or whose scarf is no
    /// longer a code-only scarf compiled in, is left out. Then each standing Tendy the document does
    /// not hold starts in Home, so one the person stopped stays stopped. Answers how many run again.
    pub async fn revive(&self) -> usize {
        let record: Record = Key::parse(KEPT)
            .ok()
            .and_then(|key| self.writer.watch().borrow().get::<Record>(&key).ok().flatten())
            .map(|record| (*record).clone())
            .unwrap_or_default();
        let (at, next_tick) = (self.w.clock.wall(), self.w.clock.now() + self.every);
        let absent: Vec<ScarfId> =
            self.standing.iter().filter(|scarf| !record.values().any(|kept| kept.scarf == **scarf && kept.garden == self.home)).cloned().collect();
        let again: Vec<TendyId> = {
            let mut tendies = self.lock();
            record
                .into_iter()
                .filter_map(|(id, Kept { scarf, garden, stopped })| {
                    if tendies.contains_key(&id) || !self.book.scarf(&scarf).is_some_and(|worn| worn.code_only) {
                        return None;
                    }
                    let words = match stopped {
                        Some(_) => format!("kept stopped, wearing {scarf}, across a handover"),
                        None => format!("started again, wearing {scarf}, after a handover"),
                    };
                    tendies.insert(id.clone(), Tendy::new(scarf, garden, next_tick, stopped, LogRow { at, kind: LogKind::Did, words }));
                    stopped.is_none().then_some(id)
                })
                .collect()
        };
        self.started.notify_one();
        join_all(again.iter().map(|t| self.deliver(t, Event::Started))).await;
        for scarf in absent {
            if let Err(refusal) = self.start(&scarf, &self.home, &self.machine).await {
                tracing::warn!(%scarf, why = %refusal.why, "a standing Tendy did not start");
            }
        }
        again.len()
    }

    /// Changes the state document's record of the Tendies in one commit; a commit that fails is a
    /// warning in `t`'s log.
    async fn keep(&self, t: &TendyId, f: impl FnOnce(&mut Record)) {
        let Ok(key) = Key::parse(KEPT) else { return };
        let mut failed = None;
        let committed = self
            .writer
            .commit(|doc| {
                let mut record: Record = doc.get::<Record>(&key).ok().flatten().map(|record| (*record).clone()).unwrap_or_default();
                f(&mut record);
                match doc.put(key, record) {
                    Ok(()) => Change::Write,
                    Err(error) => {
                        failed = Some(error.to_string());
                        Change::Discard
                    }
                }
            })
            .await;
        if let Some(why) = failed.or_else(|| committed.err().map(|fault| fault.to_string())) {
            self.note(t, LogKind::Warning, format!("not kept for the next daemon: {why}"));
        }
    }

    async fn keep_stopped(&self, t: &TendyId, at: At) {
        self.keep(t, |record| {
            if let Some(kept) = record.get_mut(t) {
                kept.stopped = Some(at);
            }
        })
        .await;
    }

    /// The Tendy's state, none for a Tendy this daemon never started.
    pub fn state(&self, t: &TendyId) -> Option<TendyState> {
        self.lock().get(t).map(Tendy::state)
    }

    /// Every Tendy this daemon started, stopped ones too, each named for the scarf it wears.
    pub fn list(&self) -> Vec<CodeTendy> {
        self.lock()
            .iter()
            // shortcut: named by the scarf's id, as no scarf declares a display name yet; take the scarf's own once C5's `Scarf` carries one.
            .map(|(id, tendy)| CodeTendy {
                id: id.clone(),
                name: tendy.scarf.to_string(),
                scarf: tendy.scarf.clone(),
                garden: tendy.garden.clone(),
                state: tendy.state(),
            })
            .collect()
    }

    /// The Tendy's log rows past the first `from`, oldest first.
    pub fn log(&self, t: &TendyId, from: Cursor) -> Vec<LogRow> {
        self.lock().get(t).and_then(|tendy| tendy.log.get(from.0..)).map(<[LogRow]>::to_vec).unwrap_or_default()
    }

    /// The person presses `b` on the Tendy's board with the `input` drawn for it: its rules hear it
    /// as the person's, and the answer says how they ended (a failure first, then a park).
    pub async fn press(&self, t: &TendyId, b: &ActionId, input: Value) -> Answer {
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
        let outcomes = self.deliver(t, Event::Pressed { action: b.clone(), input, by: Hand::Person }).await;
        if outcomes.is_empty() {
            return Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: format!("no rule of {t} answers {b}") });
        }
        let mut answer = Answer::Done(Done::new("pressed", b.as_str()));
        for (_, outcome) in outcomes {
            match outcome {
                Outcome::Failed(refusal) => return Answer::Refused(refusal),
                Outcome::Crashed(why) => return Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why }),
                Outcome::Parked(condition) => answer = Answer::Queued(condition),
                Outcome::Settled => {}
            }
        }
        answer
    }

    /// The Tendy raised `ask` (R2 tells it, as D27 raises a Tendy's ask): it waits on the person
    /// until each ask it raised is answered or withdrawn.
    pub fn asked(&self, t: &TendyId, ask: AskId) {
        let at = self.w.clock.wall();
        if let Some(tendy) = self.lock().get_mut(t) {
            tendy.note(at, LogKind::Did, format!("asks you ({ask})"));
            tendy.asks.insert(ask, at);
        }
    }

    /// The Tendy still waits on `ask`, raised at `since` before this daemon started (R2 tells it from
    /// the asks D27 kept, once it is revived).
    pub fn waits_on(&self, t: &TendyId, ask: AskId, since: At) {
        if let Some(tendy) = self.lock().get_mut(t) {
            tendy.asks.insert(ask, since);
        }
    }

    /// The Tendy withdrew `ask` (R2 tells it on D27's `Done`): it no longer waits on it.
    pub fn withdrawn(&self, t: &TendyId, ask: &AskId) {
        let at = self.w.clock.wall();
        if let Some(tendy) = self.lock().get_mut(t)
            && tendy.asks.remove(ask).is_some()
        {
            tendy.note(at, LogKind::Did, format!("withdrew {ask}"));
        }
    }

    /// The person answered one of the Tendy's asks (R2 wires it from D27): its rules hear it.
    pub async fn answered(&self, t: &TendyId, a: Answered) {
        let at = self.w.clock.wall();
        if let Some(tendy) = self.lock().get_mut(t) {
            tendy.asks.remove(&a.ask);
            tendy.note(at, LogKind::Did, format!("you answered {}", a.ask));
        }
        self.deliver(t, Event::Answered(a)).await;
    }

    /// The Tendy as its rules run: none once it has stopped.
    fn caller(&self, t: &TendyId) -> Option<Caller> {
        let tendies = self.lock();
        let tendy = tendies.get(t).filter(|tendy| tendy.stopped.is_none())?;
        Some(Caller { who: Hand::Tendy(t.clone()), scarf: tendy.scarf.clone(), garden: tendy.garden.clone() })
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

    /// Writes each failure into the Tendy's log and its outage; the outage ends once every rule
    /// that failed has run again without failing. Answers the words of a run that crashed, if one
    /// did.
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
                Outcome::Crashed(why) => crash = Some(format!("{rule} crashed on {kind:?}: {why}")),
                Outcome::Failed(refusal) => {
                    tendy.note(now, LogKind::Warning, format!("{rule} failed on {kind:?}: {}", refusal.why));
                    let (since, failed) = tendy.outage.take().map_or((now, 0), |(_, since, failed)| (since, failed));
                    tendy.outage = Some((refusal.why.clone(), since, failed.saturating_add(1)));
                    tendy.failing.insert(rule.clone());
                }
                Outcome::Settled | Outcome::Parked(_) => {
                    tendy.failing.remove(rule);
                }
            }
        }
        if tendy.failing.is_empty() {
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
        } else {
            self.keep_stopped(t, now).await;
        }
    }

    /// The running Tendies whose tick is due, each with its next one set a cadence on.
    fn due(&self) -> Vec<TendyId> {
        let now = self.w.clock.now();
        self.lock()
            .iter_mut()
            .filter(|(_, tendy)| tendy.stopped.is_none() && tendy.next_tick <= now)
            .map(|(id, tendy)| {
                tendy.next_tick = now + self.every;
                id.clone()
            })
            .collect()
    }

    /// The one loop R2 spawns: each Tendy's ticks, and each roster change from now on, to every
    /// running Tendy. Each Tendy hears what it hears in order, one event at a time, and apart from
    /// the others, so a run that waits on a slow machine holds up its own Tendy alone. A tick due
    /// while its Tendy still runs is skipped: the next one comes a cadence on.
    pub async fn run(&self) {
        let mut roster = self.roster.clone();
        let mut seen = states(&roster.borrow_and_update());
        let mut listening = true;
        let mut busy: BTreeMap<TendyId, VecDeque<Event>> = BTreeMap::new();
        let mut running = FuturesUnordered::new();
        let run_one = |t: TendyId, event: Event| async move {
            self.deliver(&t, event).await;
            t
        };
        loop {
            let next = self.lock().values().filter(|tendy| tendy.stopped.is_none()).map(|tendy| tendy.next_tick).min();
            let tick = match next {
                Some(at) => self.w.timers.sleep_until(at).left_future(),
                None => pending().right_future(),
            };
            tokio::select! {
                () = tick => {
                    let at = self.w.clock.wall();
                    for t in self.due() {
                        if !busy.contains_key(&t) {
                            busy.insert(t.clone(), VecDeque::new());
                            running.push(run_one(t, Event::Tick { at }));
                        }
                    }
                }
                changed = roster.changed(), if listening => match changed {
                    Ok(()) => {
                        let now = states(&roster.borrow_and_update());
                        let events = changes(&seen, &now);
                        seen = now;
                        let running_here: Vec<TendyId> = self.lock().iter().filter(|(_, tendy)| tendy.stopped.is_none()).map(|(id, _)| id.clone()).collect();
                        for t in running_here {
                            let mut events = events.iter().cloned();
                            match busy.get_mut(&t) {
                                Some(line) => line.extend(events),
                                None => {
                                    let Some(first) = events.next() else { continue };
                                    busy.insert(t.clone(), events.collect());
                                    running.push(run_one(t, first));
                                }
                            }
                        }
                    }
                    Err(_) => listening = false,
                },
                () = self.started.notified() => {}
                Some(t) = running.next() => {
                    match busy.get_mut(&t).and_then(VecDeque::pop_front) {
                        Some(event) => running.push(run_one(t, event)),
                        None => {
                            busy.remove(&t);
                        }
                    }
                }
            }
        }
    }
}
