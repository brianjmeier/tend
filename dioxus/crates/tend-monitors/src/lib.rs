//! Monitors any Tendy adds, whatever scarf it wears or garden it stands in: wake at a moment, on a
//! schedule, or when a check's answer changes. A check is a call to one of Tend's tools as the
//! monitor's owner, so it goes through that owner's admission and gate like any of its calls; its
//! first one runs when the monitor is added, with no answer before it (KI-E), so a check refused
//! then is refused to its author. A wake is mail from the owner, through D26, to a session the owner
//! may mail, which is checked when the monitor is added. A monitor ends with its owner. A wake
//! is Tend acting on its own: while automations are off it waits, and goes once they are on. Each
//! monitor is kept over the state writer with when it was added and its check's last answer, so the
//! next daemon runs it again at `revive`: on the same schedule, and a check whose answer changed
//! while no daemon ran wakes as any change does.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tend_mail::{Mail, Message};
use tend_sdk::wire::closest;
use tend_sdk::world::{At, Instant};
use tend_sdk::{
    Answer, CallHash, Hand, McpTools, MonitorId, MonitorSpec, Refusal, RefusalKind, Repeat, SessionId, SessionLookup, SessionRef, Then, ToolId, When, World,
};
use tend_state::{Change, Key, Writer};
use tokio::sync::watch;
use tokio::task::AbortHandle;

type Table = Mutex<BTreeMap<MonitorId, Live>>;

/// How many monitors one Tendy holds at once (`MONITORS_PER_OWNER` in `lib/worker-monitors.ts`).
const PER_OWNER: usize = 5;

/// Where the state document keeps the monitors, one part each.
const FOLDER: &str = "monitors";

/// A monitor as the state document keeps it for the next daemon.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Kept {
    owner: SessionId,
    spec: MonitorSpec,
    added: At,
    /// The check's last answer, which the next check is compared with.
    previous: Option<Answer>,
    /// The call a check monitor's first check passed through the gate, which each repeat names. A
    /// monitor kept before it was named has every repeat judged as its owner's.
    #[serde(default)]
    allowed: Option<CallHash>,
}

fn key_of(id: &MonitorId) -> Result<Key, Refusal> {
    Key::parse(&format!("{FOLDER}/{id}")).map_err(|error| invalid(error.to_string()))
}

/// Every monitor on this machine.
pub struct Monitors {
    parts: Arc<Parts>,
    live: Arc<Table>,
}

struct Parts {
    sessions: Arc<dyn SessionLookup>,
    tools: Arc<dyn McpTools>,
    mail: Arc<Mail>,
    writer: Arc<Writer>,
    /// Whether automations are on, as R2 resolves Home's `automations.run`.
    automations: watch::Receiver<bool>,
    w: World,
}

/// A monitor and the task that runs it, which ends when this is dropped.
struct Live {
    owner: SessionId,
    spec: MonitorSpec,
    task: AbortHandle,
}

impl Drop for Live {
    fn drop(&mut self) {
        self.task.abort();
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn invalid(why: impl Into<String>) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why: why.into() }
}

/// The moment `at` on the monotonic clock, given now on both clocks; one past is now.
fn moment(at: At, (now, wall): (Instant, At)) -> Instant {
    now + Duration::try_from(at.duration_since(wall)).unwrap_or_default()
}

/// The moment after `now` on the schedule of a period that began at `added`.
fn on_schedule(added: At, every: Duration, (now, wall): (Instant, At)) -> Instant {
    let since = Duration::try_from(wall.duration_since(added)).unwrap_or_default();
    let into_period = Duration::from_nanos(u64::try_from(since.as_nanos() % every.as_nanos().max(1)).unwrap_or_default());
    now + (every - into_period)
}

/// `next`, moved on past the periods that went by while a wake waited for automations, so they
/// are skipped, not run one by one.
fn caught_up(mut next: Instant, every: Duration, now: Instant) -> Instant {
    while next + every <= now {
        next = next + every;
    }
    next
}

/// Whether a check's answer is news: with no answer before it, the first is none.
/// A monitor whose first check the gate has not allowed yet, which is not added.
fn not_allowed_yet(tool: &ToolId, waits_for: &str) -> Refusal {
    Refusal {
        kind: RefusalKind::Unreachable,
        why: format!("its first check {tool} has not been allowed yet ({waits_for}), so the monitor was not added; add it again once it is"),
    }
}

fn changed(previous: Option<&Answer>, now: &Answer) -> bool {
    previous.is_some_and(|previous| previous != now)
}

impl Monitors {
    /// `tools` runs each check as its owner (R2's, through admission and the gate); `mail` delivers
    /// each wake, once `automations` is on; `writer` keeps each monitor for the next daemon.
    pub fn new(
        sessions: Arc<dyn SessionLookup>,
        tools: Arc<dyn McpTools>,
        mail: Arc<Mail>,
        writer: Arc<Writer>,
        automations: watch::Receiver<bool>,
        w: World,
    ) -> Monitors {
        let live: Arc<Table> = Arc::default();
        let (table, mut roster, keeping) = (Arc::downgrade(&live), sessions.watch(), writer.clone());
        // Ends the monitors of owners the roster no longer lists, until these monitors are gone.
        tokio::spawn(async move {
            while roster.changed().await.is_ok() {
                let now = roster.borrow_and_update().clone();
                let Some(table) = table.upgrade() else { return };
                let ended: Vec<MonitorId> = lock(&table).extract_if(.., |_, monitor| now.get(&monitor.owner).is_none()).map(|(id, _)| id).collect();
                forget(&keeping, &ended).await;
            }
        });
        Monitors { parts: Arc::new(Parts { sessions, tools, mail, writer, automations, w }), live }
    }

    /// Runs again each monitor the state document keeps, once the sessions it wakes are back; one
    /// whose owner has ended meanwhile ended with it. Answers how many run.
    pub async fn revive(&self) -> usize {
        let doc = self.parts.writer.watch().borrow().clone();
        let kept: Vec<(MonitorId, Kept)> = doc
            .keys(FOLDER)
            .filter_map(|key| {
                let id = MonitorId::parse(key.as_str().strip_prefix(FOLDER)?.trim_start_matches('/')).ok()?;
                match doc.get::<Kept>(key) {
                    Ok(kept) => Some((id, (*kept?).clone())),
                    Err(error) => {
                        tracing::warn!(%key, %error, "a kept monitor does not read");
                        None
                    }
                }
            })
            .collect();
        let clocks = (self.parts.w.clock.now(), self.parts.w.clock.wall());
        let mut ended = Vec::new();
        let mut running = 0;
        for (id, Kept { owner, spec, added, previous, allowed }) in kept {
            if self.parts.sessions.get(&owner).is_none() {
                ended.push(id);
                continue;
            }
            let mut live = lock(&self.live);
            if live.contains_key(&id) {
                continue;
            }
            let first = match &spec.when {
                When::At(at) => moment(*at, clocks),
                When::Every(every) | When::Check { every, .. } => on_schedule(added, *every, clocks),
            };
            let run = self.parts.clone().run(id.clone(), owner.clone(), spec.clone(), (previous, allowed), Arc::downgrade(&self.live), first);
            live.insert(id, Live { owner, spec, task: tokio::spawn(run).abort_handle() });
            running += 1;
        }
        forget(&self.parts.writer, &ended).await;
        running
    }

    /// Adds `m` for `owner`. Refused when the roster does not list `owner` or the session it wakes,
    /// when its period is no time, or when its first check, run now, is refused.
    pub async fn add(&self, owner: &SessionId, m: MonitorSpec) -> Result<MonitorId, Refusal> {
        let parts = &self.parts;
        if parts.sessions.get(owner).is_none() {
            return Err(parts.missing(owner));
        }
        if lock(&self.live).values().filter(|monitor| monitor.owner == *owner).count() >= PER_OWNER {
            return Err(invalid(format!("you already hold {PER_OWNER} monitors; remove one before adding another")));
        }
        let Then::Wake { to, .. } = &m.then;
        if parts.sessions.find(&SessionRef::from(to)).is_none() {
            return Err(parts.missing(to));
        }
        let (previous, allowed) = match &m.when {
            When::Every(every) | When::Check { every, .. } if every.is_zero() => return Err(invalid("a monitor's period must be longer than no time")),
            When::Check { tool, input, .. } => match parts.tools.call(owner, tool, input.clone()).await {
                Answer::Refused(refusal) => return Err(refusal),
                Answer::Queued(waits) => return Err(not_allowed_yet(tool, &waits.waits_for)),
                answer => (Some(answer), Some(CallHash::of(tool, input))),
            },
            When::At(_) | When::Every(_) => (None, None),
        };
        let id = MonitorId::parse(format!("monitor-{}", parts.w.ids.mint())).map_err(|error| invalid(format!("no monitor id could be minted: {error}")))?;
        let (now, wall) = (parts.w.clock.now(), parts.w.clock.wall());
        let kept = Kept { owner: owner.clone(), spec: m.clone(), added: wall, previous: previous.clone(), allowed: allowed.clone() };
        keep(&parts.writer, &id, &kept).await?;
        let first = match &m.when {
            When::At(at) => moment(*at, (now, wall)),
            When::Every(every) | When::Check { every, .. } => now + *every,
        };
        {
            let mut live = lock(&self.live);
            if parts.sessions.get(owner).is_some() {
                let run = parts.clone().run(id.clone(), owner.clone(), m.clone(), (previous, allowed), Arc::downgrade(&self.live), first);
                live.insert(id.clone(), Live { owner: owner.clone(), spec: m, task: tokio::spawn(run).abort_handle() });
                return Ok(id);
            }
        }
        forget(&parts.writer, std::slice::from_ref(&id)).await;
        Err(parts.missing(owner))
    }

    /// Ends the monitor for `by`, its owner or the person; it never fires again. Anyone else is
    /// refused `Denied`, naming the owner, and a monitor that is not running is `Unknown`.
    ///
    /// # Errors
    /// The refusal, with the monitor still running.
    pub async fn remove(&self, by: &Hand, id: &MonitorId) -> Result<(), Refusal> {
        {
            let live = lock(&self.live);
            let Some(monitor) = live.get(id) else {
                let closest = closest(id.as_str(), live.keys().map(MonitorId::as_str));
                return Err(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no monitor is called {id}") });
            };
            if *by != Hand::Person && *by != Hand::Session(monitor.owner.clone()) {
                return Err(Refusal { kind: RefusalKind::Denied, why: format!("{id} is {}'s; only it or the person removes it", monitor.owner) });
            }
        }
        let key = key_of(id)?;
        let removed = self.parts.writer.commit(|doc| {
            doc.remove(&key);
            Change::Write
        });
        removed.await.map_err(unkept)?;
        lock(&self.live).remove(id);
        Ok(())
    }

    /// The monitors `owner` added that still run.
    pub fn list(&self, owner: &SessionId) -> Vec<(MonitorId, MonitorSpec)> {
        lock(&self.live).iter().filter(|(_, m)| &m.owner == owner).map(|(id, m)| (id.clone(), m.spec.clone())).collect()
    }
}

fn unkept(fault: tend_state::CommitFault) -> Refusal {
    Refusal { kind: RefusalKind::Unreachable, why: format!("this monitor could not be kept: {fault}") }
}

/// A firing's mail: one line naming the monitor and why it fired, above the author's words.
fn fired(id: &MonitorId, why: &str, body: &str) -> String {
    format!("Monitor {id} fired: {why}.\n\n{body}")
}

/// Writes `kept` down for the next daemon.
async fn keep(writer: &Writer, id: &MonitorId, kept: &Kept) -> Result<(), Refusal> {
    let key = key_of(id)?;
    let written = writer.try_commit(|doc| doc.put(key, kept)).await.map_err(unkept)?;
    written.map_err(|error| invalid(format!("this monitor could not be written: {error}")))
}

/// Monitors that ended stay ended: the next daemon runs none of them.
async fn forget(writer: &Writer, ended: &[MonitorId]) {
    if ended.is_empty() {
        return;
    }
    let removed = writer
        .commit(|doc| {
            for id in ended {
                if let Ok(key) = key_of(id) {
                    doc.remove(&key);
                }
            }
            Change::Write
        })
        .await;
    if let Err(fault) = removed {
        tracing::warn!(%fault, "monitors that ended stay in the state document");
    }
}

impl Parts {
    /// A session the roster does not list: ended when the sessions' owner says so, else unknown,
    /// with the live sessions closest to it.
    fn missing(&self, s: &SessionId) -> Refusal {
        if self.sessions.ended(&SessionRef::from(s)) {
            return Refusal { kind: RefusalKind::Gone, why: format!("{s} has ended") };
        }
        let roster = self.sessions.watch().borrow().clone();
        let closest = closest(s.as_str(), roster.entries.iter().map(|entry| entry.id.as_str()));
        Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no session is called {s}") }
    }

    /// Runs the monitor from `first`, the moment it next fires, until it ends.
    async fn run(
        self: Arc<Parts>,
        id: MonitorId,
        owner: SessionId,
        spec: MonitorSpec,
        last: (Option<Answer>, Option<CallHash>),
        table: Weak<Table>,
        first: Instant,
    ) {
        let (mut previous, allowed) = last;
        let repeat = allowed.map(|allowed| Repeat { monitor: id.clone(), allowed });
        let MonitorSpec { when, then: Then::Wake { to, body } } = spec;
        let timers = &self.w.timers;
        let mut next = first;
        match when {
            When::At(_) => {
                timers.sleep_until(next).await;
                self.wake(&id, &owner, &to, &fired(&id, "its moment came", &body)).await;
            }
            When::Every(every) => loop {
                timers.sleep_until(next).await;
                if !self.wake(&id, &owner, &to, &fired(&id, "its time came round", &body)).await {
                    break;
                }
                next = caught_up(next, every, self.w.clock.now()) + every;
            },
            When::Check { every, tool, input } => {
                let mut told = false;
                loop {
                    timers.sleep_until(next).await;
                    let answer = match &repeat {
                        Some(repeat) => self.tools.check(&owner, repeat, &tool, input.clone()).await,
                        None => self.tools.call(&owner, &tool, input.clone()).await,
                    };
                    match answer {
                        Answer::Refused(refusal) if !told => {
                            told = true;
                            self.tell(&owner, &format!("Monitor {id}'s check {tool} was refused: {}.", refusal.why)).await;
                            next = next + every;
                        }
                        Answer::Refused(_) => next = next + every,
                        answer => {
                            told = false;
                            let news = changed(previous.as_ref(), &answer);
                            if news && !self.wake(&id, &owner, &to, &fired(&id, &format!("the answer of {tool} changed"), &body)).await {
                                break;
                            }
                            next = caught_up(next, every, self.w.clock.now()) + every;
                            if previous.as_ref() != Some(&answer) {
                                self.keep_answer(&id, &answer).await;
                            }
                            previous = Some(answer);
                        }
                    }
                }
            }
        }
        forget(&self.writer, std::slice::from_ref(&id)).await;
        if let Some(table) = table.upgrade() {
            lock(&table).remove(&id);
        }
    }

    /// Writes down the check's last answer, for the next daemon's next check to compare with.
    async fn keep_answer(&self, id: &MonitorId, answer: &Answer) {
        let Ok(key) = key_of(id) else { return };
        let kept = self.writer.commit(|doc| {
            let Some(mut kept) = doc.get::<Kept>(&key).ok().flatten().map(|kept| (*kept).clone()) else { return Change::Discard };
            kept.previous = Some(answer.clone());
            match doc.put(key.clone(), kept) {
                Ok(()) => Change::Write,
                Err(_) => Change::Discard,
            }
        });
        if let Err(fault) = kept.await {
            tracing::warn!(monitor = %id, %fault, "a monitor's last answer was not kept");
        }
    }

    /// Mails `body` to `to` from the owner, once automations are on. A wake refused tells the owner
    /// why; one whose session has gone answers false, since the monitor can wake no one again.
    async fn wake(&self, id: &MonitorId, owner: &SessionId, to: &SessionId, body: &str) -> bool {
        if self.automations.clone().wait_for(|on| *on).await.is_err() {
            return false;
        }
        match self.mail.send(Hand::Session(owner.clone()), to.clone(), Message::new(body)).await {
            Answer::Refused(refusal) => {
                self.tell(owner, &format!("Monitor {id} fired, but could not wake {to}: {}.", refusal.why)).await;
                refusal.kind != RefusalKind::Gone
            }
            Answer::Done(_) | Answer::Queued(_) => true,
        }
    }

    async fn tell(&self, owner: &SessionId, words: &str) {
        if let Answer::Refused(refusal) = self.mail.send(Hand::Tend, owner.clone(), Message::new(words)).await {
            tracing::warn!(owner = %owner, why = %refusal.why, "a monitor's owner could not hear what became of it");
        }
    }
}
