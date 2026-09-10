//! Who a daemon says it is on `/v1/health`, and the one Rust reader of it.
//! `packages/protocol/src/daemon-identity.ts` is the TypeScript side of the
//! same table; both are pinned to `build-identity-cases.json`, and the
//! status sentences below to `wire-vocabulary.ts` (tests in `daemon.rs`).
//! `daemon.rs` decides what to do with an identity — join, replace, wait —
//! and never re-reads the fields itself.
use serde::{Deserialize, Serialize};

/// A missing legacy identity field is allowed, but a field that is present has
/// to be a JSON string. Serde's ordinary `Option<String>` also maps `null` to
/// `None`, erasing the wire distinction TypeScript correctly rejects.
#[derive(Debug, Default)]
pub(crate) struct StrictOptionalString(Option<String>);

impl<'de> Deserialize<'de> for StrictOptionalString {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        String::deserialize(deserializer).map(|value| Self(Some(value)))
    }
}

impl StrictOptionalString {
    pub(crate) fn as_deref(&self) -> Option<&str> {
        self.0.as_deref()
    }
}

/* `deny_unknown_fields` makes these two structs a schema in the strongest
sense: a field the daemon gains and Rust does not know about is not ignored,
it fails the whole decode — `probe_tend_health` answers `Ambiguous`, the
ensure loop refuses to join, and Tend reports its own healthy daemon as
unavailable. No fixture in this file can catch that, because every fixture
here is hand-written to match. `wire-contracts.test.ts` compares these field
lists against the keys a real running daemon answers with. */
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct AvailableHealth {
    protocol_version: u8,
    daemon_instance_id: String,
    /// Absent on a daemon built before the fingerprint existed. That is skew,
    /// and skew is the renderer's to name — so it must decode and join here, or
    /// the renderer never receives a `hello` to name it from.
    #[serde(default)]
    build_id: StrictOptionalString,
    #[serde(default)]
    artifact_generation: StrictOptionalString,
    status: AvailableHealthStatus,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum AvailableHealthStatus {
    Starting,
    Ready,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct UnavailableHealth {
    protocol_version: u8,
    daemon_instance_id: String,
    #[serde(default)]
    build_id: StrictOptionalString,
    #[serde(default)]
    artifact_generation: StrictOptionalString,
    status: UnavailableHealthStatus,
    issue: HealthIssue,
}

#[derive(Debug, Deserialize)]
pub(crate) enum UnavailableHealthStatus {
    #[serde(rename = "unavailable")]
    Unavailable,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct HealthIssue {
    code: HealthIssueCode,
    message: String,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum HealthIssueCode {
    ContextsUnavailable,
    DaemonUnavailable,
    RegistryUnavailable,
}

/// The one place Rust spells the daemon's status sentences.
///
/// These bytes are a copy. `packages/protocol/src/wire-vocabulary.ts` owns
/// `DAEMON_STATUS_ISSUE_WIRE_MESSAGES`, and the shell accepts a running-but-
/// degraded daemon as a valid identity only when the sentence it sends matches
/// the pairing below exactly. Reword either side alone and the shell stops
/// being able to tell a live-but-degraded daemon from a stale socket — silently,
/// because no Rust build reads the TypeScript and no TypeScript build reads
/// this. `the_daemon_status_sentences_match_the_shared_wire_vocabulary` reads
/// the TypeScript table and compares it to this array, so the copy cannot drift
/// without a gate naming the other side.
pub(crate) const HEALTH_ISSUE_WIRE_MESSAGES: [(HealthIssueCode, &str); 3] = [
    (
        HealthIssueCode::ContextsUnavailable,
        "The contexts directory is unavailable.",
    ),
    (
        HealthIssueCode::DaemonUnavailable,
        "The Tend daemon is unavailable.",
    ),
    (
        HealthIssueCode::RegistryUnavailable,
        "The session registry is unavailable.",
    ),
];

#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub(crate) enum HealthResponse {
    Available(AvailableHealth),
    Unavailable(UnavailableHealth),
}

/* Shape, not equality. Equality is a separate question with a separate answer —
`build_verdict` below — and the two must not collapse into one: a value that
fails *this* check is a daemon talking nonsense, which is never joinable,
while a well-formed value that simply is not ours is a Tend of another build,
which is joinable and replaceable. The probe still reports every well-shaped
daemon as `Connected`, skew and all, because refusing to connect would leave
the renderer unable to read a `hello` and name what is wrong. */
pub(crate) fn is_build_identity(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || "._+-".contains(character))
        && value
            .chars()
            .next()
            .is_some_and(|first| first.is_ascii_alphanumeric())
}

pub(crate) fn is_artifact_generation(value: &str) -> bool {
    value.len() == 64
        && value
            .chars()
            .all(|character| character.is_ascii_hexdigit() && !character.is_ascii_uppercase())
}

pub(crate) fn has_valid_health_identity(response: &HealthResponse) -> bool {
    let (protocol_version, daemon_instance_id, build_id, artifact_generation, issue_is_valid) =
        match response {
            HealthResponse::Available(health) => {
                /* `status` is read by serde, not by us, and that is the whole point:
                with `deny_unknown_fields` an unrecognised status fails the decode,
                which is how a non-Tend socket answering plausible JSON becomes
                `Ambiguous` instead of `Connected`. Deleting the field to quiet
                this line would silently widen what counts as a valid daemon, and
                no test would catch it because every fixture supplies a valid
                status. It looks like dead weight; it is a shape guard. */
                let _ = &health.status;
                (
                    health.protocol_version,
                    health.daemon_instance_id.as_str(),
                    health.build_id.as_deref(),
                    health.artifact_generation.as_deref(),
                    true,
                )
            }
            HealthResponse::Unavailable(health) => {
                let _ = &health.status;
                let issue_is_valid = HEALTH_ISSUE_WIRE_MESSAGES.iter().any(|(code, message)| {
                    *code == health.issue.code && *message == health.issue.message
                });
                (
                    health.protocol_version,
                    health.daemon_instance_id.as_str(),
                    health.build_id.as_deref(),
                    health.artifact_generation.as_deref(),
                    issue_is_valid,
                )
            }
        };
    protocol_version == 1
        && issue_is_valid
        // Absent is allowed — an old daemon that names no build is still a Tend
        // daemon, and the renderer is what says so. Present-but-malformed is
        // not: that is a daemon talking nonsense.
        && build_id.is_none_or(is_build_identity)
        && artifact_generation.is_none_or(is_artifact_generation)
        && !daemon_instance_id.is_empty()
        && daemon_instance_id.trim() == daemon_instance_id
}

pub(crate) fn health_build_id(response: &HealthResponse) -> Option<&str> {
    match response {
        HealthResponse::Available(health) => health.build_id.as_deref(),
        HealthResponse::Unavailable(health) => health.build_id.as_deref(),
    }
}

