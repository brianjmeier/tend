//! States a person sees: what an agent is doing, how a machine link is, and what holds an update.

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
    /// The daemon stopped it, as a restart does, and has not revived it yet: never a rest the
    /// agent came to, its failure or its work done (KI-8).
    StoppedByDaemon,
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

impl LinkState {
    /// Whether the machine's daemon runs: it answers, slowly or busy among it.
    pub fn runs(&self) -> bool {
        matches!(self, LinkState::Connected | LinkState::Slow | LinkState::DevboxBusy)
    }
}

/// One line of the daemon's update hold, which only the person's app takes: how many sessions this
/// daemon runs still work, at once and each time that changes, until none does; then `Held`, and
/// no turn starts until the app lets the hold go. Tagged from outside, since serde lets a unit
/// variant tagged inside (`{"hold": "held"}`) carry fields it does not name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum HoldLine {
    Waiting { working: u32 },
    Held,
}
