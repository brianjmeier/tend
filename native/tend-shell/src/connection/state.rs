use std::time::Duration;

use serde::{Deserialize, Serialize};

/// Why the last attempt on a peer failed, when the state names one.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum FailureReason {
    Transport,
    Backpressure,
    Deadline,
    Refused,
    Skew,
    AuthRequired,
    SlowProxy,
    Local,
    DaemonNotRunning,
}

impl FailureReason {
    fn clause(self) -> &'static str {
        match self {
            FailureReason::Transport => "the connection dropped",
            FailureReason::Backpressure => "the stream is busy; retrying",
            FailureReason::Deadline => "the connection went silent past its deadline",
            FailureReason::Refused => "the daemon refused the connection",
            FailureReason::Skew => "the daemon is another Tend build",
            FailureReason::AuthRequired => "SSH credentials need interactive reauthentication",
            FailureReason::SlowProxy => "the IAP proxy took too long to connect",
            FailureReason::Local => "this side failed before reaching it",
            FailureReason::DaemonNotRunning => "no Tend daemon is running there",
        }
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum ConnectionState {
    Connected,
    HeartbeatMissed { missed: u32, of: u32 },
    Reconnecting {
        attempt: u32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        reason: Option<FailureReason>,
    },
    ReconnectFailed { attempt: u32, reason: FailureReason },
    Exhausted {
        attempts: u32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        reason: Option<FailureReason>,
    },
    DaemonNotRunning,
}

/// A record that decoded but says something the union forbids.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct MalformedState;

impl ConnectionState {
    /// The typed state from its wire record, refusing what TypeScript refuses.
    pub fn decode(value: &serde_json::Value) -> Result<ConnectionState, MalformedState> {
        let state: ConnectionState = serde_json::from_value(value.clone()).map_err(|_| MalformedState)?;
        /* serde's `deny_unknown_fields` does not reach a tagged enum's unit
           variants, and TypeScript refuses a stray key on every kind. */
        let allowed: &[&str] = match &state {
            ConnectionState::Connected | ConnectionState::DaemonNotRunning => &[],
            ConnectionState::HeartbeatMissed { .. } => &["missed", "of"],
            ConnectionState::Reconnecting { .. } | ConnectionState::ReconnectFailed { .. } => &["attempt", "reason"],
            ConnectionState::Exhausted { .. } => &["attempts", "reason"],
        };
        let object = value.as_object().ok_or(MalformedState)?;
        if object.keys().any(|key| key != "kind" && !allowed.contains(&key.as_str())) {
            return Err(MalformedState);
        }
        let sound = match &state {
            ConnectionState::Connected | ConnectionState::DaemonNotRunning => true,
            ConnectionState::HeartbeatMissed { missed, of } => *missed >= 1 && *missed < *of,
            ConnectionState::Reconnecting { attempt, .. } | ConnectionState::ReconnectFailed { attempt, .. } => {
                *attempt >= 1
            }
            ConnectionState::Exhausted { attempts, .. } => *attempts >= 1,
        };
        if sound { Ok(state) } else { Err(MalformedState) }
    }

    /// The sentence a status shows for this state, about `subject`.
    pub fn describe(&self, subject: &str) -> String {
        if self.needs_sign_in() {
            return format!("{subject} needs you to sign in again.");
        }
        match self {
            ConnectionState::Connected => format!("{subject} is connected."),
            ConnectionState::HeartbeatMissed { missed, of } => format!("{subject} missed {missed} of {of} heartbeats."),
            ConnectionState::Reconnecting { attempt, reason } => {
                let progress = if *attempt > 1 { format!(" Reconnecting, attempt {attempt}") } else { String::new() };
                let why = match reason {
                    None => String::new(),
                    Some(reason) if progress.is_empty() => format!(" Reconnecting ({})", reason.clause()),
                    Some(reason) => format!(" ({})", reason.clause()),
                };
                let tail = if progress.is_empty() && why.is_empty() { String::new() } else { format!("{progress}{why}.") };
                format!("{subject} is unreachable.{tail}")
            }
            ConnectionState::ReconnectFailed { attempt, reason } => {
                format!("{subject} is unreachable. Reconnect attempt {attempt} failed: {}.", reason.clause())
            }
            ConnectionState::Exhausted { attempts, reason } => {
                let why = reason.map(|reason| format!(" Last failure: {}.", reason.clause())).unwrap_or_default();
                format!("{subject} is still unreachable after {attempts} reconnect attempts; Tend keeps trying.{why}")
            }
            ConnectionState::DaemonNotRunning => format!("{subject} answers, but no Tend daemon is running there."),
        }
    }

    fn needs_sign_in(&self) -> bool {
        matches!(
            self,
            ConnectionState::Reconnecting { reason: Some(FailureReason::AuthRequired), .. }
                | ConnectionState::ReconnectFailed { reason: FailureReason::AuthRequired, .. }
                | ConnectionState::Exhausted { reason: Some(FailureReason::AuthRequired), .. }
        )
    }

    /// Whether the peer is not to be relied on right now.
    pub fn is_disconnected(&self) -> bool {
        !matches!(self, ConnectionState::Connected | ConnectionState::HeartbeatMissed { .. })
    }
}

/// A probe every `interval`; dead only after `misses_before_dead` unanswered
/// ones — `HEARTBEAT_INTERVAL_MS` and `HEARTBEAT_MISSES_BEFORE_DEAD` in
/// `connection-state.ts`.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct HeartbeatPolicy {
    pub interval: Duration,
    pub misses_before_dead: u32,
}

impl HeartbeatPolicy {
    pub const DEFAULT: HeartbeatPolicy = HeartbeatPolicy { interval: Duration::from_secs(5), misses_before_dead: 4 };

    /// Silence the policy tolerates before a line is declared dead.
    pub fn dead_after(&self) -> Duration {
        self.interval * self.misses_before_dead
    }
}

impl Default for HeartbeatPolicy {
    fn default() -> Self {
        Self::DEFAULT
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CASES: &str = include_str!("../../../../packages/protocol/src/connection-state-cases.json");

    #[test]
    fn every_case_decodes_encodes_and_describes_as_the_table_says() {
        let table: serde_json::Value = serde_json::from_str(CASES).expect("the cases table is JSON");
        let rows = table["cases"].as_array().expect("cases rows");
        assert!(rows.len() >= 10);
        for row in rows {
            let name = row["name"].as_str().expect("name");
            let state = ConnectionState::decode(&row["json"]).unwrap_or_else(|_| panic!("{name}: refused"));
            assert_eq!(serde_json::to_value(&state).expect("serializes"), row["json"], "{name}: encodes back");
            assert_eq!(state.describe(row["subject"].as_str().expect("subject")), row["sentence"].as_str().expect("sentence"), "{name}");
        }
        for row in table["refused"].as_array().expect("refused rows") {
            assert_eq!(ConnectionState::decode(&row["json"]), Err(MalformedState), "{}", row["name"]);
        }
    }

    #[test]
    fn the_default_policy_is_five_seconds_and_four_misses() {
        assert_eq!(HeartbeatPolicy::DEFAULT.dead_after(), Duration::from_secs(20));
        assert!(ConnectionState::Reconnecting { attempt: 1, reason: None }.is_disconnected());
        assert!(!ConnectionState::HeartbeatMissed { missed: 1, of: 4 }.is_disconnected());
    }
}
