//! What the daemon is doing: calls and rule runs in flight, and the per-minute tally of how often
//! each ran, who called it and how many disk reads it caused.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt::Write as _;
use std::time::Duration;

/// The process's CPU time so far.
pub trait Cpu: Send + Sync {
    fn used(&self) -> Duration;
}

/// The real process's CPU clock.
#[derive(Debug, Clone, Copy, Default)]
pub struct ProcessCpu;

impl Cpu for ProcessCpu {
    fn used(&self) -> Duration {
        let t = rustix::time::clock_gettime(rustix::time::ClockId::ProcessCPUTime);
        Duration::new(u64::try_from(t.tv_sec).unwrap_or(0), u32::try_from(t.tv_nsec).unwrap_or(0))
    }
}

/// A call to a procedure, or a rule run, and who it ran for.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Work {
    name: String,
    by: String,
}

impl Work {
    pub fn call(procedure: &str, by: &str) -> Work {
        Work { name: procedure.to_owned(), by: by.to_owned() }
    }

    pub fn rule(rule: &str, by: &str) -> Work {
        Work { name: format!("rule {rule}"), by: by.to_owned() }
    }
}

#[derive(Default)]
struct Tally {
    calls: u64,
    callers: BTreeSet<String>,
    reads: u64,
}

#[derive(Default)]
pub(crate) struct Load {
    next: u64,
    running: HashMap<u64, Work>,
    /// Work that ended since the last beat, so a stall names what held the executor.
    ended: Vec<Work>,
    tallies: BTreeMap<String, Tally>,
}

impl Load {
    pub(crate) fn begin(&mut self, work: Work) -> u64 {
        let tally = self.tallies.entry(work.name.clone()).or_default();
        tally.calls += 1;
        tally.callers.insert(work.by.clone());
        self.next += 1;
        self.running.insert(self.next, work);
        self.next
    }

    pub(crate) fn read(&mut self, id: u64) {
        if let Some(work) = self.running.get(&id) {
            self.tallies.entry(work.name.clone()).or_default().reads += 1;
        }
    }

    pub(crate) fn end(&mut self, id: u64) {
        self.ended.extend(self.running.remove(&id));
    }

    /// Names everything in flight since the last beat, and starts the next beat.
    pub(crate) fn held(&mut self) -> String {
        let mut named: Vec<String> = self.running.values().chain(&self.ended).map(|w| format!("{} (by {})", w.name, w.by)).collect();
        named.sort();
        named.dedup();
        self.ended.clear();
        if named.is_empty() { "nothing named".to_owned() } else { named.join(", ") }
    }

    /// The five most-called names this window, and starts the next window.
    pub(crate) fn most_called(&mut self) -> String {
        let mut tallies: Vec<(String, Tally)> = std::mem::take(&mut self.tallies).into_iter().collect();
        tallies.sort_by(|a, b| b.1.calls.cmp(&a.1.calls).then_with(|| a.0.cmp(&b.0)));
        let mut line = String::new();
        for (name, t) in tallies.iter().take(5) {
            let callers = t.callers.iter().map(String::as_str).collect::<Vec<_>>().join(", ");
            let _ = write!(line, "{}{name} ×{} by {callers} ({} disk reads)", if line.is_empty() { "" } else { "; " }, t.calls, t.reads);
        }
        if line.is_empty() { "no call ran".to_owned() } else { line }
    }
}
