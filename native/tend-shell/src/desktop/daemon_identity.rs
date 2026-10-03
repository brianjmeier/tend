use serde::{Deserialize, Serialize};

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

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct AvailableHealth {
    protocol_version: u8,
    daemon_instance_id: String,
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

