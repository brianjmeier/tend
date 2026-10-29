//! States a person sees: what an agent is doing, and how a machine link is.

use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::{AskId, At, RoleName};

/// What an agent is doing. `fill` resolves it once to a dot, a pose and a plain word; no
/// component picks its own colour or word. `Waits` and `Idle` are plan grid words.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase", rename_all_fields = "camelCase", deny_unknown_fields)]
pub enum WorkState {
    Working {
        verb: String,
    },
    Stalled {
        #[serde(with = "super::ms")]
        silent_for: Duration,
    },
    WaitingOnYou {
        ask: AskId,
        since: At,
    },
    Done {
        handed_to: Option<RoleName>,
    },
    Waits {
        for_step: String,
    },
    Idle,
}

/// A machine link as the person sees it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "link", rename_all = "camelCase", deny_unknown_fields)]
pub enum LinkState {
    Connected,
    Slow,
    DevboxBusy,
    SignedOut,
    Updating,
    Down { since: At },
}
