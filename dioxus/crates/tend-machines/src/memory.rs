//! The memory floor: a start goes ahead only while the machine keeps at least the floor free after
//! it, counting what starts admitted in the last minute will take before the machine shows it.
//! Starts wait in one line, the person's and those something waits on ahead of automatic ones.

use std::time::Duration;

use tend_wire::r#gen::types::{FloorSource, MemoryFacts};
use tend_world::Instant;

/// What an admitted start is counted as taking until the machine shows it itself.
pub const ADMITTED_SETTLE: Duration = Duration::from_secs(60);
/// How long a head that does not fit lets smaller starts behind it go first.
pub const HEAD_PATIENCE: Duration = Duration::from_secs(120);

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

struct Waiter {
    id: (String, String),
    bytes: u64,
    by: StartedBy,
}

#[derive(Default)]
pub(crate) struct Line {
    waiting: Vec<Waiter>,
    reserved: Vec<(u64, Instant)>,
    head_skipped: Option<((String, String), Instant)>,
    pub(crate) floor: Option<u64>,
}

impl Line {
    pub(crate) fn admit(&mut self, ask: MemoryAsk, reading: Option<MemoryReading>, now: Instant) -> Admission {
        let id = (ask.owner, ask.key);
        if !self.waiting.iter().any(|waiter| waiter.id == id) {
            let at = self.waiting.iter().position(|other| other.by > ask.by).unwrap_or(self.waiting.len());
            self.waiting.insert(at, Waiter { id: id.clone(), bytes: ask.bytes, by: ask.by });
        }
        self.reserved.retain(|(_, until)| *until > now);
        self.pass(reading, now);
        match self.waiting.iter().position(|waiter| waiter.id == id) {
            None => Admission::Admitted,
            Some(ahead) => Admission::Waiting { ahead },
        }
    }

    pub(crate) fn facts(&mut self, reading: MemoryReading, now: Instant) -> MemoryFacts {
        self.reserved.retain(|(_, until)| *until > now);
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
            reserved_bytes: self.reserved.iter().map(|(bytes, _)| bytes).sum::<u64>().into(),
        }
    }

    pub(crate) fn withdraw(&mut self, owner: &str, key: &str) {
        self.waiting.retain(|waiter| waiter.id.0 != owner || waiter.id.1 != key);
    }

    fn fits(&self, bytes: u64, reading: Option<MemoryReading>) -> bool {
        let Some(reading) = reading else { return true };
        let floor = self.floor.unwrap_or_else(|| derived_floor(reading.total_bytes));
        let reserved: u64 = self.reserved.iter().map(|(bytes, _)| bytes).sum();
        reading.available_bytes.checked_sub(reserved.saturating_add(bytes)).is_some_and(|left| left >= floor)
    }

    fn take(&mut self, at: usize, now: Instant) {
        let waiter = self.waiting.remove(at);
        self.reserved.push((waiter.bytes, now + ADMITTED_SETTLE));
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
