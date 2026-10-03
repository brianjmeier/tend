
use std::time::{Duration, Instant};

pub(crate) const RESTART_WINDOW: Duration = Duration::from_secs(60);
const RESTART_MEMORY: Duration = Duration::from_secs(10 * 60);
const RESTART_DELAYS: [Duration; 3] = [
    Duration::ZERO,
    Duration::from_secs(1),
    Duration::from_secs(2),
];

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum RestartDecision {
    Restart { delay: Duration, attempt: usize },
    StayDown { exits: usize },
}

#[derive(Debug, Default)]
pub(crate) struct RestartPolicy {
    exits: Vec<Instant>,
    down_since: Option<Instant>,
}

impl RestartPolicy {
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
