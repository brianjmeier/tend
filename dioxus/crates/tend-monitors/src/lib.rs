//! Monitors any Tendy adds, whatever scarf it wears or garden it stands in: wake at a moment, on a
//! schedule, or when a check's answer changes. A check is a call to one of Tend's tools as the
//! monitor's owner, so it goes through that owner's admission and gate like any of its calls; its
//! first one runs when the monitor is added, with no answer before it (KI-E), so a check refused
//! then is refused to its author. A wake is mail from the owner, through D26, to a session the owner
//! may mail, which is checked when the monitor is added. A monitor ends with its owner. A wake
//! is Tend acting on its own: while automations are off it waits, and goes once they are on.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};
use std::time::Duration;

use tend_mail::{Mail, Message};
use tend_sdk::wire::closest;
use tend_sdk::world::{At, Instant};
use tend_sdk::{Answer, Hand, McpTools, MonitorId, MonitorSpec, Refusal, RefusalKind, SessionId, SessionLookup, SessionRef, Then, When, World};
use tokio::sync::watch;
use tokio::task::AbortHandle;

/// shortcut: monitors live in memory, so a daemon restart drops them; keep them beside the owner's
/// record when D32's revive must bring them back.
type Table = Mutex<BTreeMap<MonitorId, Live>>;

/// Every monitor on this machine.
pub struct Monitors {
    parts: Arc<Parts>,
    live: Arc<Table>,
}

struct Parts {
    sessions: Arc<dyn SessionLookup>,
    tools: Arc<dyn McpTools>,
    mail: Arc<Mail>,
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

/// `next`, moved on past the periods that went by while a wake waited for automations, so they
/// are skipped, not run one by one.
fn caught_up(mut next: Instant, every: Duration, now: Instant) -> Instant {
    while next + every <= now {
        next = next + every;
    }
    next
}

/// Whether a check's answer is news: with no answer before it, the first is none.
fn changed(previous: Option<&Answer>, now: &Answer) -> bool {
    previous.is_some_and(|previous| previous != now)
}

impl Monitors {
    /// `tools` runs each check as its owner (R2's, through admission and the gate); `mail` delivers
    /// each wake, once `automations` is on.
    pub fn new(sessions: Arc<dyn SessionLookup>, tools: Arc<dyn McpTools>, mail: Arc<Mail>, automations: watch::Receiver<bool>, w: World) -> Monitors {
        let live: Arc<Table> = Arc::default();
        let (table, mut roster) = (Arc::downgrade(&live), sessions.watch());
        // Ends the monitors of owners the roster no longer lists, until these monitors are gone.
        tokio::spawn(async move {
            while roster.changed().await.is_ok() {
                let now = roster.borrow_and_update().clone();
                let Some(table) = table.upgrade() else { return };
                lock(&table).retain(|_, monitor| now.get(&monitor.owner).is_some());
            }
        });
        Monitors { parts: Arc::new(Parts { sessions, tools, mail, automations, w }), live }
    }

    /// Adds `m` for `owner`. Refused when the roster does not list `owner` or the session it wakes,
    /// when its period is no time, or when its first check, run now, is refused.
    pub async fn add(&self, owner: &SessionId, m: MonitorSpec) -> Result<MonitorId, Refusal> {
        let parts = &self.parts;
        if parts.sessions.get(owner).is_none() {
            return Err(parts.missing(owner));
        }
        let Then::Wake { to, .. } = &m.then;
        if parts.sessions.find(&SessionRef::from(to)).is_none() {
            return Err(parts.missing(to));
        }
        let previous = match &m.when {
            When::Every(every) | When::Check { every, .. } if every.is_zero() => return Err(invalid("a monitor's period must be longer than no time")),
            When::Check { tool, input, .. } => match parts.tools.call(owner, tool, input.clone()).await {
                Answer::Refused(refusal) => return Err(refusal),
                answer => Some(answer),
            },
            When::At(_) | When::Every(_) => None,
        };
        let id = MonitorId::parse(format!("monitor-{}", parts.w.ids.mint())).map_err(|error| invalid(format!("no monitor id could be minted: {error}")))?;
        let mut live = lock(&self.live);
        if parts.sessions.get(owner).is_none() {
            return Err(parts.missing(owner));
        }
        let run = parts.clone().run(id.clone(), owner.clone(), m.clone(), previous, Arc::downgrade(&self.live), (parts.w.clock.now(), parts.w.clock.wall()));
        live.insert(id.clone(), Live { owner: owner.clone(), spec: m, task: tokio::spawn(run).abort_handle() });
        Ok(id)
    }

    /// Ends the monitor for `by`, its owner or the person; it never fires again. Anyone else is
    /// refused `Denied`, naming the owner, and a monitor that is not running is `Unknown`.
    ///
    /// # Errors
    /// The refusal, with the monitor still running.
    pub fn remove(&self, by: &Hand, id: &MonitorId) -> Result<(), Refusal> {
        let mut live = lock(&self.live);
        let Some(monitor) = live.get(id) else {
            let closest = closest(id.as_str(), live.keys().map(MonitorId::as_str));
            return Err(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no monitor is called {id}") });
        };
        if *by != Hand::Person && *by != Hand::Session(monitor.owner.clone()) {
            return Err(Refusal { kind: RefusalKind::Denied, why: format!("{id} is {}'s; only it or the person removes it", monitor.owner) });
        }
        live.remove(id);
        Ok(())
    }

    /// The monitors `owner` added that still run.
    pub fn list(&self, owner: &SessionId) -> Vec<(MonitorId, MonitorSpec)> {
        lock(&self.live).iter().filter(|(_, m)| &m.owner == owner).map(|(id, m)| (id.clone(), m.spec.clone())).collect()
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

    /// Runs the monitor from `added`, the moment it was added on both clocks, until it ends.
    async fn run(
        self: Arc<Parts>,
        id: MonitorId,
        owner: SessionId,
        spec: MonitorSpec,
        mut previous: Option<Answer>,
        table: Weak<Table>,
        (added, wall): (Instant, At),
    ) {
        let MonitorSpec { when, then: Then::Wake { to, body } } = spec;
        let timers = &self.w.timers;
        let mut next = added;
        match when {
            When::At(at) => {
                timers.sleep_until(added + Duration::try_from(at.duration_since(wall)).unwrap_or_default()).await;
                self.wake(&id, &owner, &to, &body).await;
            }
            When::Every(every) => loop {
                next = next + every;
                timers.sleep_until(next).await;
                if !self.wake(&id, &owner, &to, &body).await {
                    break;
                }
                next = caught_up(next, every, self.w.clock.now());
            },
            When::Check { every, tool, input } => {
                let mut told = false;
                loop {
                    next = next + every;
                    timers.sleep_until(next).await;
                    match self.tools.call(&owner, &tool, input.clone()).await {
                        Answer::Refused(refusal) if !told => {
                            told = true;
                            self.tell(&owner, &format!("Monitor {id}'s check {tool} was refused: {}.", refusal.why)).await;
                        }
                        Answer::Refused(_) => {}
                        answer => {
                            told = false;
                            if changed(previous.as_ref(), &answer) && !self.wake(&id, &owner, &to, &body).await {
                                break;
                            }
                            next = caught_up(next, every, self.w.clock.now());
                            previous = Some(answer);
                        }
                    }
                }
            }
        }
        if let Some(table) = table.upgrade() {
            lock(&table).remove(&id);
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
