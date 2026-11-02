//! The one transition table: which event may move a session from which state, and where to. A pair
//! it does not list is refused, so nothing is accepted while a session is archived.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tend_wire::next::RoleName;

/// Where a session stands. `StoppedByDaemon` is the daemon's doing, never the agent's failure.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SessionState {
    Resting,
    Working,
    Stalled,
    HandedOff,
    StoppedByDaemon,
    Archived,
}

/// What moves a session, as `Sessions::apply` takes it. Ending is `Sessions::end`'s alone.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    TurnStarted,
    TurnEnded,
    /// The running turn's program has said nothing for this long.
    Stalled {
        silent_for: Duration,
    },
    /// A stalled turn's program spoke again.
    Spoke,
    HandedOff {
        to: RoleName,
    },
    DaemonStopped,
    Revived,
}

/// An event by its name in the table.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EventKind {
    TurnStarted,
    TurnEnded,
    Stalled,
    Spoke,
    HandedOff,
    DaemonStopped,
    Revived,
    Ended,
}

impl Event {
    pub fn kind(&self) -> EventKind {
        match self {
            Event::TurnStarted => EventKind::TurnStarted,
            Event::TurnEnded => EventKind::TurnEnded,
            Event::Stalled { .. } => EventKind::Stalled,
            Event::Spoke => EventKind::Spoke,
            Event::HandedOff { .. } => EventKind::HandedOff,
            Event::DaemonStopped => EventKind::DaemonStopped,
            Event::Revived => EventKind::Revived,
        }
    }
}

use EventKind as E;
use SessionState as S;

/// Every legal move: from, event, to.
pub const TABLE: &[(SessionState, EventKind, SessionState)] = &[
    (S::Resting, E::TurnStarted, S::Working),
    (S::HandedOff, E::TurnStarted, S::Working),
    (S::Working, E::TurnEnded, S::Resting),
    (S::Stalled, E::TurnEnded, S::Resting),
    (S::Working, E::Stalled, S::Stalled),
    (S::Stalled, E::Stalled, S::Stalled),
    (S::Stalled, E::Spoke, S::Working),
    (S::Resting, E::HandedOff, S::HandedOff),
    (S::Working, E::HandedOff, S::HandedOff),
    (S::Stalled, E::HandedOff, S::HandedOff),
    (S::Resting, E::DaemonStopped, S::StoppedByDaemon),
    (S::Working, E::DaemonStopped, S::StoppedByDaemon),
    (S::Stalled, E::DaemonStopped, S::StoppedByDaemon),
    (S::HandedOff, E::DaemonStopped, S::StoppedByDaemon),
    (S::StoppedByDaemon, E::Revived, S::Resting),
    (S::StoppedByDaemon, E::Revived, S::HandedOff),
    (S::StoppedByDaemon, E::TurnStarted, S::Working),
    (S::Resting, E::Ended, S::Archived),
    (S::Working, E::Ended, S::Archived),
    (S::Stalled, E::Ended, S::Archived),
    (S::HandedOff, E::Ended, S::Archived),
    (S::StoppedByDaemon, E::Ended, S::Archived),
];

/// Where `event` moves a session in `from`, if the table lets it: of the moves it lets, the one
/// back to `stopped_from` when there is one, else the first.
pub(crate) fn next(from: SessionState, event: EventKind, stopped_from: Option<SessionState>) -> Option<SessionState> {
    let moves = || TABLE.iter().filter(move |(at, by, _)| *at == from && *by == event).map(|(.., to)| *to);
    moves().find(|to| Some(*to) == stopped_from).or_else(|| moves().next())
}

/// Whether `event` lands a session on `state`, whatever state it moves from.
pub(crate) fn lands(event: EventKind, state: SessionState) -> bool {
    TABLE.iter().any(|(_, by, to)| *by == event && *to == state)
}

/// The lifecycle diagram, drawn from the table, as `lifecycle.md` holds it.
pub fn lifecycle() -> String {
    let mut drawn = String::from("```mermaid\nstateDiagram-v2\n    [*] --> Resting: spawn\n");
    for (from, event, to) in TABLE {
        drawn.push_str(&format!("    {from:?} --> {to:?}: {event:?}\n"));
    }
    drawn.push_str("    Archived --> [*]: sweep\n```\n");
    drawn
}
