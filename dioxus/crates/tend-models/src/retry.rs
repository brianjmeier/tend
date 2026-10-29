//! When a refused turn is asked again: by the failure's class, at most four times a turn.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tend_programs::{At, ModelRefusal};

/// A turn is asked again at most this often.
pub const RETRIES_PER_TURN: u32 = 4;

/// Sessions spent together wake spread over this long after their reset.
pub const JITTER: Duration = Duration::from_mins(2);

const OVERLOAD_FIRST: Duration = Duration::from_secs(15);
const SERVER_ERROR_FIRST: Duration = Duration::from_mins(1);
const RATE_LIMIT_HOLD: Duration = Duration::from_mins(5);

/// Randomness, injected: a duration below `bound`.
pub trait Dice: Send + Sync {
    fn below(&self, bound: Duration) -> Duration;
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Retry {
    At(At),
    /// Not retried, and why.
    Never(String),
}

fn after(at: At, by: Duration) -> At {
    at.checked_add(by).unwrap_or(At::MAX)
}

/// The retry a refusal earns after `retried` retries this turn, at `now`, `jitter` past a reset.
pub fn retry_of(refusal: &ModelRefusal, retried: u32, now: At, jitter: Duration) -> Retry {
    if retried >= RETRIES_PER_TURN {
        return Retry::Never(format!("it was asked again {RETRIES_PER_TURN} times this turn"));
    }
    let doubled = |first: Duration| after(now, first.saturating_mul(1 << retried));
    match refusal {
        ModelRefusal::Overloaded => Retry::At(doubled(OVERLOAD_FIRST)),
        ModelRefusal::ServerError => Retry::At(doubled(SERVER_ERROR_FIRST)),
        ModelRefusal::Spent { resets: Some(reset), .. } => Retry::At(after((*reset).max(now), jitter)),
        ModelRefusal::RateLimited { resets } => Retry::At(after(resets.unwrap_or(after(now, RATE_LIMIT_HOLD)).max(now), jitter)),
        ModelRefusal::Spent { resets: None, .. } => Retry::Never("the provider named no reset, so its ladder decides where it goes".to_owned()),
        ModelRefusal::SpendLimit => Retry::Never("a credit or spend limit never frees by itself".to_owned()),
        ModelRefusal::SignedOut => Retry::Never("it needs a sign-in".to_owned()),
        ModelRefusal::ContentRefused => Retry::Never("the model refused the request, so its ladder's refusal route decides".to_owned()),
    }
}

/// The last retry decision for a session, kept across restarts for its diagnostics.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RetryRecord {
    pub at: At,
    pub refusal: ModelRefusal,
    pub retried: u32,
    pub decision: Retry,
}
