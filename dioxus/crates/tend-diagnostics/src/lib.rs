//! What the daemon tells about itself: log groups keyed by kind, reason and subject, reports and
//! their fold rule, one notifier deduped on subject and reason, the build's commit set, and a watch
//! that names what held the executor when a beat runs late or a minute ran hot.
//!
//! A refusal is logged by its type (`LogEntry::refused`), never sorted by its words: the words are
//! what a person reads, and two entries differing only in them land in one group.

mod reports;
mod work;

use std::collections::{BTreeMap, BTreeSet};
use std::io;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use tend_wire::next::{Refusal, RefusalKind};
use tend_world::{At, CommitId, World};
use tokio::sync::watch;

pub use reports::{Call, CallAnswer, Filed, Filer, Filing, Kept, Report};
use work::Load;
pub use work::{Cpu, ProcessCpu, Work};

const BEAT: Duration = Duration::from_millis(250);
/// A beat later than this names what held the executor.
const LATE: Duration = Duration::from_secs(1);
const WINDOW: Duration = Duration::from_secs(60);
/// A window whose CPU time is over this share of it names its most-called work.
const BUSY_SHARE: f64 = 0.5;

/// A refusal's type, as a log group keys it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum RefusedAs {
    Unknown,
    Unreachable,
    Gone,
    Denied,
    Invalid,
    Machine,
}

impl From<&RefusalKind> for RefusedAs {
    fn from(kind: &RefusalKind) -> RefusedAs {
        match kind {
            RefusalKind::Unknown { .. } => RefusedAs::Unknown,
            RefusalKind::Unreachable => RefusedAs::Unreachable,
            RefusalKind::Gone => RefusedAs::Gone,
            RefusalKind::Denied => RefusedAs::Denied,
            RefusalKind::Invalid => RefusedAs::Invalid,
            RefusalKind::Machine(_) => RefusedAs::Machine,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum LogKind {
    /// Something the daemon meant to do failed.
    Fault,
    /// A typed answer that something cannot be done: an answer, not a daemon error.
    Refused(RefusedAs),
    /// A beat ran more than a second late.
    Stall,
    /// A minute spent over half a core.
    Busy,
    /// Work a shutdown or a handover cut off: a warning, never an error.
    CutOff,
}

/// One thing to log. `reason` is a fixed name (a procedure, a step); what varies goes in `words`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LogEntry {
    pub kind: LogKind,
    pub reason: &'static str,
    pub subject: String,
    pub words: String,
}

impl LogEntry {
    pub fn refused(reason: &'static str, subject: &str, refusal: &Refusal) -> LogEntry {
        LogEntry { kind: LogKind::Refused((&refusal.kind).into()), reason, subject: subject.to_owned(), words: refusal.why.clone() }
    }
}

/// Every entry of one kind, reason and subject: how many, when first and last, the last words.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LogGroup {
    pub kind: LogKind,
    pub reason: &'static str,
    pub subject: String,
    pub count: u64,
    pub first: At,
    pub last: At,
    pub words: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Notice {
    /// A condition holds; raised once per subject and reason until it clears.
    Holds {
        subject: String,
        reason: &'static str,
        words: String,
    },
    Cleared {
        subject: String,
        reason: &'static str,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Notified {
    Raised,
    AlreadyRaised,
    Cleared,
    NotRaised,
}

/// A notice whose condition still holds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Raised {
    pub subject: String,
    pub reason: &'static str,
    pub words: String,
    pub since: At,
}

/// The running build: its head commit and every commit it contains.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BuildInfo {
    head: CommitId,
    commits: BTreeSet<CommitId>,
}

impl BuildInfo {
    pub fn new(head: CommitId, earlier: impl IntoIterator<Item = CommitId>) -> BuildInfo {
        let commits = earlier.into_iter().chain([head.clone()]).collect();
        BuildInfo { head, commits }
    }

    pub fn head(&self) -> &CommitId {
        &self.head
    }

    /// Whether this build holds `commit`, so a change landed in it is installed.
    pub fn contains(&self, commit: &CommitId) -> bool {
        self.commits.contains(commit)
    }
}

type GroupKey = (LogKind, &'static str, String);

struct Inner {
    world: World,
    cpu: Arc<dyn Cpu>,
    build: BuildInfo,
    dir: PathBuf,
    groups: Mutex<BTreeMap<GroupKey, LogGroup>>,
    load: Mutex<Load>,
    reports: Mutex<Vec<Kept>>,
    /// Files one report at a time, so two never take one number.
    filing: tokio::sync::Mutex<()>,
    notices: watch::Sender<Arc<Vec<Raised>>>,
}

#[derive(Clone)]
pub struct Diagnostics(Arc<Inner>);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// A call or rule run in flight; dropping it ends it.
pub struct Running {
    diagnostics: Diagnostics,
    id: u64,
}

impl Running {
    /// Counts one disk read this work caused.
    pub fn read(&self) {
        lock(&self.diagnostics.0.load).read(self.id);
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        lock(&self.diagnostics.0.load).end(self.id);
    }
}

impl Diagnostics {
    /// Reads the reports kept in `dir`; one that does not read back is dropped and logged.
    pub async fn open(dir: PathBuf, world: World, cpu: Arc<dyn Cpu>, build: BuildInfo) -> io::Result<Diagnostics> {
        let (kept, dropped) = reports::load(world.files.as_ref(), &dir).await?;
        let d = Diagnostics(Arc::new(Inner {
            world,
            cpu,
            build,
            dir,
            groups: Mutex::default(),
            load: Mutex::default(),
            reports: Mutex::new(kept),
            filing: tokio::sync::Mutex::new(()),
            notices: watch::channel(Arc::default()).0,
        }));
        for (path, why) in dropped {
            d.log(LogEntry {
                kind: LogKind::Fault,
                reason: "reports.load",
                subject: path.display().to_string(),
                words: format!("a report that does not read back was dropped: {why}"),
            });
        }
        Ok(d)
    }

    pub fn log(&self, e: LogEntry) {
        let at = self.0.world.clock.wall();
        tracing::warn!(kind = ?e.kind, reason = e.reason, subject = %e.subject, "{}", e.words);
        let mut groups = lock(&self.0.groups);
        let group = groups.entry((e.kind, e.reason, e.subject.clone())).or_insert_with(|| LogGroup {
            kind: e.kind,
            reason: e.reason,
            subject: e.subject,
            count: 0,
            first: at,
            last: at,
            words: String::new(),
        });
        group.count += 1;
        group.last = at;
        group.words = e.words;
    }

    pub fn groups(&self) -> Vec<LogGroup> {
        lock(&self.0.groups).values().cloned().collect()
    }

    /// Files a report, joining an earlier one that names the same failure.
    pub async fn file(&self, r: Report) -> io::Result<Filed> {
        let _turn = self.0.filing.lock().await;
        let mut next = lock(&self.0.reports).clone();
        let (filed, report) = reports::file(&mut next, r, self.0.world.clock.wall(), self.0.build.head.as_str());
        reports::write(self.0.world.files.as_ref(), &self.0.dir, &report).await?;
        *lock(&self.0.reports) = next;
        Ok(filed)
    }

    pub fn reports(&self) -> Vec<Kept> {
        lock(&self.0.reports).clone()
    }

    /// The one notifier: a condition is raised once per subject and reason, whoever raises it,
    /// and its clearing wakes the watchers once.
    pub fn notify(&self, n: Notice) -> Notified {
        let since = self.0.world.clock.wall();
        let mut notified = Notified::NotRaised;
        self.0.notices.send_if_modified(|open| {
            let (Notice::Holds { subject, reason, .. } | Notice::Cleared { subject, reason }) = &n;
            let at = open.iter().position(|r| r.subject == *subject && r.reason == *reason);
            notified = match (n, at) {
                (Notice::Holds { .. }, Some(_)) => Notified::AlreadyRaised,
                (Notice::Holds { subject, reason, words }, None) => {
                    Arc::make_mut(open).push(Raised { subject, reason, words, since });
                    Notified::Raised
                }
                (Notice::Cleared { .. }, Some(i)) => {
                    Arc::make_mut(open).remove(i);
                    Notified::Cleared
                }
                (Notice::Cleared { .. }, None) => Notified::NotRaised,
            };
            matches!(notified, Notified::Raised | Notified::Cleared)
        });
        notified
    }

    /// The notices whose conditions hold, as of each change.
    pub fn notices(&self) -> watch::Receiver<Arc<Vec<Raised>>> {
        self.0.notices.subscribe()
    }

    pub fn build(&self) -> &BuildInfo {
        &self.0.build
    }

    pub fn begin(&self, work: Work) -> Running {
        let id = lock(&self.0.load).begin(work);
        Running { diagnostics: self.clone(), id }
    }

    /// Beats every 250 ms until dropped. A beat more than a second late logs how late and what
    /// was in flight; each minute over half a core logs its five most-called procedures and rules.
    pub async fn watch(self) {
        let (clock, timers) = (self.0.world.clock.clone(), self.0.world.timers.clone());
        let mut armed = clock.now();
        let (mut window_at, mut window_cpu) = (armed, self.0.cpu.used());
        loop {
            timers.sleep_until(armed + BEAT).await;
            let now = clock.now();
            let late = now.since(armed + BEAT);
            let held = lock(&self.0.load).held();
            if late > LATE {
                self.log(LogEntry {
                    kind: LogKind::Stall,
                    reason: "beat",
                    subject: "executor".to_owned(),
                    words: format!("a beat ran {} ms late while {held} ran", late.as_millis()),
                });
            }
            if now.since(window_at) >= WINDOW {
                let used = self.0.cpu.used();
                let busy = used.saturating_sub(window_cpu).as_secs_f64() / now.since(window_at).as_secs_f64();
                let most = lock(&self.0.load).most_called();
                if busy > BUSY_SHARE {
                    let words = format!("busy {:.0}% of the last {} s; most called: {most}", busy * 100.0, now.since(window_at).as_secs());
                    self.log(LogEntry { kind: LogKind::Busy, reason: "window", subject: "executor".to_owned(), words });
                }
                (window_at, window_cpu) = (now, used);
            }
            armed = now;
        }
    }
}
