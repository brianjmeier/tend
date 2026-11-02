//! The fake garden every tool and scarf is tested in, the scenarios every garden passes, a fake of
//! each shared port, fixture tools and scarves, and the recorder that writes replay fixtures during
//! a run against the real service.

pub mod contract;
mod fakes;
pub mod fixture;
mod garden;
mod inputs;
mod recorder;

use std::str::FromStr;
use std::sync::{Mutex, MutexGuard, PoisonError};

use tend_wire::next::IdError;

pub use fakes::{FakeAdmit, FakeChecker, FakeJudge, FakeLookup, FakeMcpTools, FakeRoster, FakeVerbs, FakeWords, McpCall};
pub use garden::{Drawn, Garden, HandedOff, Mailed, Record, Rendered, Squashed, Started};
pub use inputs::{Input, input, input_mismatches, no_input};
pub use recorder::{Exchange, Fixture, FixtureFault, Recorder};
pub use tend_world::{FakeWorld, ManualClock};

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The id `text` spells; a test's literal that is no id is a bug in the test.
fn id<T: FromStr<Err = IdError>>(text: &str) -> T {
    text.parse().unwrap_or_else(|error| panic!("{error}"))
}
