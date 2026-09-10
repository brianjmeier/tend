//! Whether the shell brings a daemon back after it exited on its own.
//!
//! The rule is short so a person can predict it. A daemon that goes away
//! unexpectedly is respawned, after a delay that grows with how often that
//! has happened lately and never exceeds two seconds. A daemon that exits
//! twice inside one minute is not respawned: something is wrong every time
//! it starts, and a third start would only write the same failure into the
//! log again. It stays down with a reason on screen until a person retries
//! (which forgives everything) or the minute has passed with nothing new.
//!
//! Sessions survive all of this: they live in the terminal, not the daemon.

use std::time::{Duration, Instant};

/// Two exits inside this window and the daemon stays down.
pub(crate) const RESTART_WINDOW: Duration = Duration::from_secs(60);
/// How long an exit counts toward the backoff ladder.
const RESTART_MEMORY: Duration = Duration::from_secs(10 * 60);
/// The delay before the n-th respawn within the memory; the last entry bounds it.
const RESTART_DELAYS: [Duration; 3] = [
    Duration::ZERO,
    Duration::from_secs(1),
    Duration::from_secs(2),
];

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum RestartDecision {
    /// Spawn again after `delay`; `attempt` counts respawns within the memory.
    Restart { delay: Duration, attempt: usize },
    /// Do not spawn; the daemon exited `exits` times within the window.
    StayDown { exits: usize },
}

#[derive(Debug, Default)]
pub(crate) struct RestartPolicy {
    exits: Vec<Instant>,
    down_since: Option<Instant>,
}

impl RestartPolicy {
    /// The daemon went away without being asked. Answers what to do now.
    pub(crate) fn record_exit(&mut self, now: Instant) -> RestartDecision {
        self.exits.push(now);
        self.exits
            .retain(|exit| now.saturating_duration_since(*exit) <= RESTART_MEMORY);
        let in_window = self
            .exits
            .iter()
            .filter(|exit| now.saturating_duration_since(**exit) <= RESTART_WINDOW)
            .count();
        if in_window >= 2 {
            self.down_since = Some(now);
            return RestartDecision::StayDown { exits: in_window };
        }
        let attempt = self.exits.len();
        let delay = RESTART_DELAYS[(attempt - 1).min(RESTART_DELAYS.len() - 1)];
        RestartDecision::Restart { delay, attempt }
    }

    /// Whether a stay-down verdict still stands: until a person forgives it
    /// or a quiet window has passed since the last exit.
    pub(crate) fn is_down(&mut self, now: Instant) -> bool {
        match self.down_since {
            Some(since) if now.saturating_duration_since(since) <= RESTART_WINDOW => true,
            Some(_) => {
                self.down_since = None;
                false
            }
            None => false,
        }
    }

    /// A person asked for a retry: the past is forgiven, the next exit is a first.
    pub(crate) fn forgive(&mut self) {
        self.exits.clear();
        self.down_since = None;
    }
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::{RESTART_WINDOW, RestartDecision, RestartPolicy};

    #[test]
    fn the_first_exit_restarts_at_once_and_a_second_inside_the_window_stays_down() {
        let mut policy = RestartPolicy::default();
        let start = Instant::now();
        assert_eq!(
            policy.record_exit(start),
            RestartDecision::Restart { delay: Duration::ZERO, attempt: 1 }
        );
        assert!(!policy.is_down(start));
        assert_eq!(
            policy.record_exit(start + Duration::from_secs(30)),
            RestartDecision::StayDown { exits: 2 }
        );
        assert!(policy.is_down(start + Duration::from_secs(31)));
        // A third exit inside the window changes nothing.
        assert_eq!(
            policy.record_exit(start + Duration::from_secs(40)),
            RestartDecision::StayDown { exits: 3 }
        );
    }

    #[test]
    fn exits_spaced_wider_than_the_window_back_off_up_to_the_bound() {
        let mut policy = RestartPolicy::default();
        let start = Instant::now();
        let mut at = start;
        let mut delays = Vec::new();
        for _ in 0..5 {
            match policy.record_exit(at) {
                RestartDecision::Restart { delay, .. } => delays.push(delay),
                other => panic!("stayed down on spaced exits: {other:?}"),
            }
            at += RESTART_WINDOW + Duration::from_secs(1);
        }
        assert_eq!(
            delays,
            vec![
                Duration::ZERO,
                Duration::from_secs(1),
                Duration::from_secs(2),
                Duration::from_secs(2),
                Duration::from_secs(2),
            ]
        );
        // Beyond the memory, an exit is a first again.
        assert_eq!(
            policy.record_exit(at + Duration::from_secs(20 * 60)),
            RestartDecision::Restart { delay: Duration::ZERO, attempt: 1 }
        );
    }

    #[test]
    fn a_stay_down_lifts_after_a_quiet_window_or_when_a_person_forgives_it() {
        let mut policy = RestartPolicy::default();
        let start = Instant::now();
        policy.record_exit(start);
        policy.record_exit(start + Duration::from_secs(1));
        assert!(policy.is_down(start + Duration::from_secs(2)));
        assert!(!policy.is_down(start + Duration::from_secs(62)));

        let mut forgiven = RestartPolicy::default();
        forgiven.record_exit(start);
        forgiven.record_exit(start + Duration::from_secs(1));
        assert!(forgiven.is_down(start + Duration::from_secs(2)));
        forgiven.forgive();
        assert!(!forgiven.is_down(start + Duration::from_secs(2)));
        assert_eq!(
            forgiven.record_exit(start + Duration::from_secs(3)),
            RestartDecision::Restart { delay: Duration::ZERO, attempt: 1 }
        );
    }
}
