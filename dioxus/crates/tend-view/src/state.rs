//! A work state as a face shows it, and the attention a set of states rolls up to.

use std::time::Duration;

use crate::{Dot, Pose, Resolved, WorkState};

/// The one place a state becomes a dot, a pose and a plain word.
pub fn resolve(state: &WorkState) -> Resolved {
    let (dot, pose, word) = match state {
        WorkState::Working { verb } => (Dot::None, Pose::Working, verb.clone()),
        WorkState::Stalled { silent_for } => (Dot::Stall, Pose::Quiet, format!("silent {}", span(*silent_for))),
        WorkState::WaitingOnYou { .. } => (Dot::You, Pose::Attentive, "waiting on you".to_owned()),
        WorkState::Done { handed_to: Some(role) } => (Dot::None, Pose::Presenting, format!("handed to {role}")),
        WorkState::Done { handed_to: None } => (Dot::None, Pose::Presenting, "done".to_owned()),
        WorkState::Waits { for_step } => (Dot::None, Pose::Quiet, format!("waits for {for_step}")),
        WorkState::Idle => (Dot::None, Pose::Quiet, "idle".to_owned()),
        WorkState::StoppedByDaemon => (Dot::None, Pose::Quiet, "interrupted by a restart".to_owned()),
    };
    Resolved { dot, pose, word }
}

/// A stretch of time in the words a board uses: minutes under an hour, then whole hours.
pub(crate) fn span(time: Duration) -> String {
    let minutes = time.as_secs() / 60;
    if minutes < 60 { format!("{minutes} min") } else { format!("{} h", minutes / 60) }
}

/// How many cells are working, stalled or waiting on the person. A garden rolls up its agents'
/// cells; Home rolls up every agent's, and counts only the working ones.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Attention {
    pub working: u32,
    pub stalled: u32,
    pub waiting: u32,
}

impl Attention {
    /// Red when anything stalled, amber when anything waits on the person.
    pub fn dot(&self) -> Dot {
        if self.stalled > 0 {
            Dot::Stall
        } else if self.waiting > 0 {
            Dot::You
        } else {
            Dot::None
        }
    }
}

pub fn roll_up(cells: &[WorkState]) -> Attention {
    cells.iter().fold(Attention::default(), |mut attention, cell| {
        match cell {
            WorkState::Working { .. } => attention.working += 1,
            WorkState::Stalled { .. } => attention.stalled += 1,
            WorkState::WaitingOnYou { .. } => attention.waiting += 1,
            WorkState::Done { .. } | WorkState::Waits { .. } | WorkState::Idle | WorkState::StoppedByDaemon => {}
        }
        attention
    })
}
