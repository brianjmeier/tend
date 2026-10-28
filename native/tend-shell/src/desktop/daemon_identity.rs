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

pub(crate) fn decode_health(body: &[u8]) -> Result<HealthResponse, String> {
    serde_json::from_slice::<HealthResponse>(body).map_err(|untagged| {
        let unavailable = serde_json::from_slice::<serde_json::Value>(body)
            .is_ok_and(|value| value.get("status").is_some_and(|status| status == "unavailable"));
        let named = if unavailable {
            serde_json::from_slice::<UnavailableHealth>(body).err()
        } else {
            serde_json::from_slice::<AvailableHealth>(body).err()
        };
        named.unwrap_or(untagged).to_string()
    })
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
    rejected_health_identity(response).is_none()
}

pub(crate) fn rejected_health_identity(response: &HealthResponse) -> Option<(&'static str, String)> {
    let (protocol_version, daemon_instance_id, build_id, artifact_generation, issue) = match response {
        HealthResponse::Available(health) => {
            let _ = &health.status;
            (
                health.protocol_version,
                health.daemon_instance_id.as_str(),
                health.build_id.as_deref(),
                health.artifact_generation.as_deref(),
                None,
            )
        }
        HealthResponse::Unavailable(health) => {
            let _ = &health.status;
            (
                health.protocol_version,
                health.daemon_instance_id.as_str(),
                health.build_id.as_deref(),
                health.artifact_generation.as_deref(),
                Some(&health.issue),
            )
        }
    };
    if protocol_version != 1 {
        return Some(("protocolVersion", protocol_version.to_string()));
    }
    if let Some(issue) = issue.filter(|issue| {
        !HEALTH_ISSUE_WIRE_MESSAGES.iter().any(|(code, message)| *code == issue.code && *message == issue.message)
    }) {
        return Some(("issue", issue.message.clone()));
    }
    if let Some(build_id) = build_id.filter(|build_id| !is_build_identity(build_id)) {
        return Some(("buildId", build_id.to_owned()));
    }
    if let Some(generation) = artifact_generation.filter(|generation| !is_artifact_generation(generation)) {
        return Some(("artifactGeneration", generation.to_owned()));
    }
    if daemon_instance_id.is_empty() || daemon_instance_id.trim() != daemon_instance_id {
        return Some(("daemonInstanceId", daemon_instance_id.to_owned()));
    }
    None
}

pub(crate) fn health_build_id(response: &HealthResponse) -> Option<&str> {
    match response {
        HealthResponse::Available(health) => health.build_id.as_deref(),
        HealthResponse::Unavailable(health) => health.build_id.as_deref(),
    }
}

