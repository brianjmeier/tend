//! The memory floor: a start goes ahead only while the machine keeps at least the floor free after
//! it, counting what admitted starts will take until their work runs (a minute at most), read from
//! the memory the machine really has free. Starts wait in one line, those something waits on first,
//! then the person's, then automatic ones; a smaller start behind a head that does not fit goes by,
//! for `HEAD_PATIENCE` at most. An agent start asks what its program was seen to hold.

use std::collections::{BTreeMap, BTreeSet};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};
use std::time::Duration;

use tend_wire::r#gen::types::{FloorSource, MemoryFacts};
use tend_world::{Command, Exit, Instant, World};
use tokio::sync::Notify;

/// What an admitted start is counted as taking at most, when its work never says it runs.
pub const ADMITTED_SETTLE: Duration = Duration::from_secs(60);
/// How long a head that does not fit lets smaller starts behind it go first.
pub const HEAD_PATIENCE: Duration = Duration::from_secs(120);
/// How often a waiting start reads the machine's memory again.
pub const WAITING_RECHECK: Duration = Duration::from_secs(5);
/// How long after its start an agent's program is measured.
pub const START_SAMPLE: Duration = Duration::from_secs(30);
/// What an agent start asks while its program was never measured.
pub const CONVERSATION_START_BYTES: u64 = 1 << 30;
/// The least an agent start asks, however little its program was seen to hold.
pub const START_FLOOR_BYTES: u64 = 256 << 20;
const START_SAMPLES_KEPT: usize = 20;
/// The owner every agent start waits in the line as.
const AGENT_STARTS: &str = "agent starts";

/// The machine's memory as last read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MemoryReading {
    pub total_bytes: u64,
    pub available_bytes: u64,
}

/// Who a start is for, most urgent first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum StartedBy {
    /// Something already running waits on it.
    Blocking,
    Person,
    Automatic,
}

/// One start's ask, asked again by its owner until it is admitted.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MemoryAsk {
    pub owner: String,
    pub key: String,
    pub bytes: u64,
    pub by: StartedBy,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Admission {
    Admitted,
    /// `ahead` starts go before it.
    Waiting {
        ahead: usize,
    },
}

/// The floor when the person set none: a quarter of the machine's memory.
pub fn derived_floor(total_bytes: u64) -> u64 {
    total_bytes / 4
}

/// Linux: `MemAvailable`, what the kernel says new work can have without swapping. macOS: the
/// system-wide free percentage its memory pressure is judged by, which counts compressible and
/// purgeable memory as free the way `MemAvailable` counts reclaimable cache.
///
/// # Errors
/// Neither reads, in words.
pub async fn read_memory(w: &World) -> Result<MemoryReading, String> {
    match w.files.read(Path::new("/proc/meminfo")).await {
        Ok(text) => of_meminfo(&String::from_utf8_lossy(&text)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            let asked = Command::new("/usr/sbin/sysctl", "/").args(["-n", "kern.memorystatus_level", "hw.memsize"]);
            let out = w.processes.run(asked).await;
            if out.exit != Exit::Code(0) {
                return Err(format!("sysctl kern.memorystatus_level ended {:?}", out.exit));
            }
            of_memory_level(&String::from_utf8_lossy(&out.stdout))
        }
        Err(error) => Err(format!("/proc/meminfo could not be read: {error}")),
    }
}

fn of_meminfo(text: &str) -> Result<MemoryReading, String> {
    let field = |name: &str| {
        let line = text.lines().find_map(|line| line.strip_prefix(name)?.strip_prefix(':'));
        line.and_then(|rest| rest.trim().strip_suffix(" kB")?.trim().parse::<u64>().ok()).map(|kib| kib * 1024).ok_or(format!("/proc/meminfo has no {name}"))
    };
    Ok(MemoryReading { total_bytes: field("MemTotal")?, available_bytes: field("MemAvailable")? })
}

fn of_memory_level(text: &str) -> Result<MemoryReading, String> {
    let mut lines = text.lines().map(str::trim);
    let level = lines.next().and_then(|level| level.parse::<u64>().ok()).filter(|level| *level <= 100);
    let total = lines.next().and_then(|total| total.parse::<u64>().ok());
    match (level, total) {
        (Some(level), Some(total_bytes)) => Ok(MemoryReading { total_bytes, available_bytes: total_bytes.saturating_mul(level) / 100 }),
        _ => Err(format!("sysctl read {:?}, not a free percentage and a memory size", text.trim())),
    }
}

/// What process `pid` holds resident: `VmRSS` on Linux, `ps -o rss=` on macOS; none once it is gone.
async fn resident(w: &World, pid: u32) -> Option<u64> {
    match w.files.read(&PathBuf::from(format!("/proc/{pid}/status"))).await {
        Ok(status) => String::from_utf8_lossy(&status).lines().find_map(|line| line.strip_prefix("VmRSS:")).and_then(kib),
        Err(_) => {
            let out = w.processes.run(Command::new("/bin/ps", "/").args(["-o", "rss=", "-p", &pid.to_string()])).await;
            (out.exit == Exit::Code(0)).then(|| String::from_utf8_lossy(&out.stdout).into_owned()).as_deref().and_then(kib)
        }
    }
}

fn kib(text: &str) -> Option<u64> {
    text.trim().trim_end_matches("kB").trim().parse::<u64>().ok().map(|kib| kib * 1024)
}

/// The share of samples at or below what it answers.
fn percentile(samples: &[u64], share: f64) -> u64 {
    let mut sorted = samples.to_vec();
    sorted.sort_unstable();
    #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, clippy::cast_precision_loss, reason = "at most START_SAMPLES_KEPT samples")]
    let at = ((share * sorted.len() as f64).ceil() as usize).saturating_sub(1);
    sorted.get(at).copied().unwrap_or_default()
}

type Holder = (String, String);

struct Waiter {
    id: Holder,
    bytes: u64,
    by: StartedBy,
}

struct Reservation {
    id: Holder,
    bytes: u64,
    until: Instant,
}

#[derive(Default)]
pub(crate) struct Line {
    waiting: Vec<Waiter>,
    /// Admitted in another start's pass, until their own ask hears it.
    granted: BTreeSet<Holder>,
    reserved: Vec<Reservation>,
    /// Agent starts marked to go ahead before they joined the line.
    marked_ahead: BTreeSet<String>,
    head_skipped: Option<(Holder, Instant)>,
    floor: Option<u64>,
}

impl Line {
    fn admit(&mut self, ask: MemoryAsk, reading: Option<MemoryReading>, now: Instant) -> Admission {
        let id = (ask.owner, ask.key);
        if !self.granted.contains(&id) && !self.waiting.iter().any(|waiter| waiter.id == id) {
            let ahead = id.0 == AGENT_STARTS && self.marked_ahead.remove(&id.1);
            self.enqueue(Waiter { by: if ahead { StartedBy::Blocking } else { ask.by }, id: id.clone(), bytes: ask.bytes });
        }
        self.reserved.retain(|reservation| reservation.until > now);
        self.pass(reading, now);
        match self.granted.remove(&id) {
            true => Admission::Admitted,
            false => Admission::Waiting { ahead: self.waiting.iter().position(|waiter| waiter.id == id).unwrap_or_default() },
        }
    }

    fn enqueue(&mut self, waiter: Waiter) {
        let at = self.waiting.iter().position(|other| other.by > waiter.by).unwrap_or(self.waiting.len());
        self.waiting.insert(at, waiter);
    }

    fn ahead(&mut self, key: &str) {
        match self.waiting.iter().position(|waiter| waiter.id.0 == AGENT_STARTS && waiter.id.1 == key) {
            Some(at) => {
                let waiter = self.waiting.remove(at);
                self.enqueue(Waiter { by: StartedBy::Blocking, ..waiter });
            }
            None => {
                self.marked_ahead.insert(key.to_owned());
            }
        }
    }

    fn facts(&mut self, reading: MemoryReading, now: Instant) -> MemoryFacts {
        self.reserved.retain(|reservation| reservation.until > now);
        let (floor_bytes, floor) = match self.floor {
            Some(bytes) => (bytes, FloorSource::Set),
            None => (derived_floor(reading.total_bytes), FloorSource::Derived),
        };
        MemoryFacts {
            total_bytes: reading.total_bytes.into(),
            available_bytes: reading.available_bytes.into(),
            floor_bytes: floor_bytes.into(),
            floor,
            waiting: self.waiting.len().into(),
            reserved_bytes: self.reserved().into(),
        }
    }

    fn reserved(&self) -> u64 {
        self.reserved.iter().map(|reservation| reservation.bytes).sum()
    }

    fn withdraw(&mut self, id: &Holder) {
        self.waiting.retain(|waiter| waiter.id != *id);
        self.granted.remove(id);
    }

    fn settle(&mut self, id: &Holder) {
        self.reserved.retain(|reservation| reservation.id != *id);
    }

    fn fits(&self, bytes: u64, reading: Option<MemoryReading>) -> bool {
        let Some(reading) = reading else { return true };
        let floor = self.floor.unwrap_or_else(|| derived_floor(reading.total_bytes));
        reading.available_bytes.checked_sub(self.reserved().saturating_add(bytes)).is_some_and(|left| left >= floor)
    }

    fn take(&mut self, at: usize, now: Instant) {
        let waiter = self.waiting.remove(at);
        self.reserved.push(Reservation { id: waiter.id.clone(), bytes: waiter.bytes, until: now + ADMITTED_SETTLE });
        self.granted.insert(waiter.id);
    }

    /// Admits every start that fits, the head first; a head that does not fit lets a later one that
    /// does go by, for `HEAD_PATIENCE` at most.
    fn pass(&mut self, reading: Option<MemoryReading>, now: Instant) {
        while let Some(head) = self.waiting.first() {
            if self.fits(head.bytes, reading) {
                if self.head_skipped.as_ref().is_some_and(|(id, _)| *id == head.id) {
                    self.head_skipped = None;
                }
                self.take(0, now);
                continue;
            }
            let since = match &self.head_skipped {
                Some((id, since)) if *id == head.id => *since,
                _ => now,
            };
            if now.since(since) >= HEAD_PATIENCE {
                break;
            }
            let Some(later) = self.waiting.iter().skip(1).position(|waiter| self.fits(waiter.bytes, reading)) else { break };
            self.head_skipped = Some((head.id.clone(), since));
            self.take(later + 1, now);
        }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// This machine's memory line, read through the world on every pass.
pub(crate) struct Memory {
    w: World,
    line: Mutex<Line>,
    /// Woken when the line may admit what it held back: a reservation settled, a start left, the
    /// floor moved, or a pass admitted another start.
    changed: Notify,
    /// What each program was seen to hold, newest last.
    seen: Mutex<BTreeMap<String, Vec<u64>>>,
    unreadable: AtomicBool,
}

impl Memory {
    pub(crate) fn new(w: World) -> Arc<Memory> {
        Arc::new(Memory { w, line: Mutex::default(), changed: Notify::new(), seen: Mutex::default(), unreadable: AtomicBool::new(false) })
    }

    /// The machine's memory now; none while it cannot be read, and then no start waits for memory.
    async fn read(&self) -> Option<MemoryReading> {
        let read = read_memory(&self.w).await;
        let unreadable = read.is_err();
        if self.unreadable.swap(unreadable, Ordering::SeqCst) != unreadable {
            match &read {
                Err(why) => tracing::warn!(why, "the machine's memory could not be read, so starts are not waiting for memory"),
                Ok(_) => tracing::info!("the machine's memory reads again; starts wait for memory again"),
            }
        }
        read.ok()
    }

    pub(crate) async fn admit(&self, ask: MemoryAsk) -> Admission {
        let reading = self.read().await;
        let mut line = lock(&self.line);
        let admission = line.admit(ask, reading, self.w.clock.now());
        if !line.granted.is_empty() {
            self.changed.notify_waiters();
        }
        admission
    }

    pub(crate) fn withdraw(&self, owner: &str, key: &str) {
        lock(&self.line).withdraw(&(owner.to_owned(), key.to_owned()));
        self.changed.notify_waiters();
    }

    pub(crate) fn settle(&self, owner: &str, key: &str) {
        lock(&self.line).settle(&(owner.to_owned(), key.to_owned()));
        self.changed.notify_waiters();
    }

    pub(crate) fn ahead(&self, key: &str) {
        lock(&self.line).ahead(key);
        self.changed.notify_waiters();
    }

    pub(crate) fn set_floor(&self, bytes: Option<u64>) {
        lock(&self.line).floor = bytes;
        self.changed.notify_waiters();
    }

    pub(crate) async fn facts(&self) -> Option<MemoryFacts> {
        let reading = self.read().await?;
        Some(lock(&self.line).facts(reading, self.w.clock.now()))
    }

    /// What an agent start of `program` asks: the 90th percentile of what it was seen to hold, at
    /// least `START_FLOOR_BYTES`, or `CONVERSATION_START_BYTES` before it was ever measured.
    pub(crate) fn bytes_of(&self, program: &str) -> u64 {
        match lock(&self.seen).get(program).filter(|seen| !seen.is_empty()) {
            Some(seen) => percentile(seen, 0.9).max(START_FLOOR_BYTES),
            None => CONVERSATION_START_BYTES,
        }
    }

    pub(crate) async fn wait(self: &Arc<Self>, key: &str, program: &str, by: StartedBy, on_waiting: impl FnOnce()) -> AgentAdmitted {
        let ask = MemoryAsk { owner: AGENT_STARTS.to_owned(), key: key.to_owned(), bytes: self.bytes_of(program), by };
        let mut in_line = InLine { memory: self, key, left: false };
        let mut on_waiting = Some(on_waiting);
        loop {
            let changed = self.changed.notified();
            tokio::pin!(changed);
            changed.as_mut().enable();
            if self.admit(ask.clone()).await == Admission::Admitted {
                break;
            }
            if let Some(told) = on_waiting.take() {
                told();
            }
            let recheck = self.w.timers.sleep_until(self.w.clock.now() + WAITING_RECHECK);
            tokio::select! {
                () = changed => {}
                () = recheck => {}
            }
        }
        in_line.left = true;
        AgentAdmitted { memory: Arc::downgrade(self), key: key.to_owned(), program: program.to_owned() }
    }

    fn sampled(&self, program: String, bytes: u64) {
        let mut seen = lock(&self.seen);
        let held = seen.entry(program).or_default();
        held.push(bytes);
        let over = held.len().saturating_sub(START_SAMPLES_KEPT);
        held.drain(..over);
    }
}

/// An agent start waiting in the line, which leaves it when the start is given up.
struct InLine<'a> {
    memory: &'a Memory,
    key: &'a str,
    /// Admitted: it left the line by going ahead.
    left: bool,
}

impl Drop for InLine<'_> {
    fn drop(&mut self) {
        if !self.left {
            self.memory.withdraw(AGENT_STARTS, self.key);
        }
    }
}

/// An admitted agent start. Its reservation ends once its program runs (`running`), or when it is
/// dropped, as a start that never came up is.
pub struct AgentAdmitted {
    memory: Weak<Memory>,
    key: String,
    program: String,
}

impl AgentAdmitted {
    /// The program is up as process `pid`: what it holds `START_SAMPLE` later sizes its next start.
    pub fn running(self, pid: Option<u32>) {
        let (Some(memory), Some(pid)) = (self.memory.upgrade(), pid) else { return };
        let (weak, program) = (self.memory.clone(), self.program.clone());
        let at = memory.w.clock.now() + START_SAMPLE;
        let slept = memory.w.timers.sleep_until(at);
        tokio::spawn(async move {
            slept.await;
            let Some(memory) = weak.upgrade() else { return };
            match resident(&memory.w, pid).await {
                Some(bytes) if bytes > 0 => memory.sampled(program, bytes),
                _ => tracing::debug!(pid, program, "a started program was gone before it was measured"),
            }
        });
    }
}

impl Drop for AgentAdmitted {
    fn drop(&mut self) {
        if let Some(memory) = self.memory.upgrade() {
            memory.settle(AGENT_STARTS, &self.key);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn meminfo_reads_what_the_kernel_says_new_work_can_have() {
        let text = "MemTotal:       16384000 kB\nMemFree:          100 kB\nMemAvailable:    8192000 kB\n";
        assert_eq!(of_meminfo(text), Ok(MemoryReading { total_bytes: 16_384_000 * 1024, available_bytes: 8_192_000 * 1024 }));
        assert!(of_meminfo("MemTotal: 1 kB\n").is_err());
    }

    #[test]
    fn the_macos_level_is_the_free_share_of_the_machines_memory() {
        assert_eq!(of_memory_level("40\n17179869184\n"), Ok(MemoryReading { total_bytes: 17_179_869_184, available_bytes: 17_179_869_184 * 40 / 100 }));
        assert!(of_memory_level("140\n17179869184\n").is_err());
    }

    #[test]
    fn the_percentile_is_the_sample_at_or_above_that_share() {
        assert_eq!(percentile(&[5, 1, 4, 2, 3, 6, 7, 8, 9, 10], 0.9), 9);
        assert_eq!(percentile(&[3], 0.9), 3);
    }
}
