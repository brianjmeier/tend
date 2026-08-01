use std::{
    path::Path,
    process::{Command as StdCommand, Stdio},
    sync::Mutex,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};

use crate::{
    settings::TendSettings,
    uds::{DaemonMethod, DaemonRequest, RoundTripFailure, round_trip_classified},
};

const DAEMON_UNAVAILABLE_MESSAGE: &str = "The Tend daemon is unavailable.";
const STARTUP_GRACE: Duration = Duration::from_secs(3);
pub(crate) const DAEMON_PATH: &str =
    "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum SocketProbe {
    Connected,
    Refused,
    Ambiguous,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum EnsureAction {
    Join,
    Spawn,
    WaitForSpawn,
    Fail,
}

fn ensure_action(probe: SocketProbe, elapsed_since_spawn: Option<Duration>) -> EnsureAction {
    match probe {
        SocketProbe::Connected => EnsureAction::Join,
        SocketProbe::Refused
            if elapsed_since_spawn.is_some_and(|elapsed| elapsed < STARTUP_GRACE) =>
        {
            EnsureAction::WaitForSpawn
        }
        SocketProbe::Refused => EnsureAction::Spawn,
        SocketProbe::Ambiguous => EnsureAction::Fail,
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DaemonIssue {
    pub code: &'static str,
    pub message: &'static str,
}

impl DaemonIssue {
    fn unavailable() -> Self {
        Self {
            code: "daemon-unavailable",
            message: DAEMON_UNAVAILABLE_MESSAGE,
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DaemonStatus {
    Joined,
    Spawned,
    Unavailable,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DaemonBootstrap {
    pub status: DaemonStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issue: Option<DaemonIssue>,
}

impl DaemonBootstrap {
    fn joined() -> Self {
        Self {
            status: DaemonStatus::Joined,
            issue: None,
        }
    }

    fn spawned() -> Self {
        Self {
            status: DaemonStatus::Spawned,
            issue: None,
        }
    }

    fn unavailable() -> Self {
        Self {
            status: DaemonStatus::Unavailable,
            issue: Some(DaemonIssue::unavailable()),
        }
    }
}

#[derive(Debug, Default)]
pub struct DaemonCoordinator {
    last_spawn_attempt: Mutex<Option<Instant>>,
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
struct AvailableHealth {
    protocol_version: u8,
    daemon_instance_id: String,
    /// Absent on a daemon built before the fingerprint existed. That is skew,
    /// and skew is the renderer's to name — so it must decode and join here, or
    /// the renderer never receives a `hello` to name it from.
    build_id: Option<String>,
    status: AvailableHealthStatus,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
enum AvailableHealthStatus {
    Starting,
    Ready,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct UnavailableHealth {
    protocol_version: u8,
    daemon_instance_id: String,
    build_id: Option<String>,
    status: UnavailableHealthStatus,
    issue: HealthIssue,
}

#[derive(Debug, Deserialize)]
enum UnavailableHealthStatus {
    #[serde(rename = "unavailable")]
    Unavailable,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct HealthIssue {
    code: HealthIssueCode,
    message: String,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum HealthIssueCode {
    ContextsUnavailable,
    DaemonUnavailable,
    RegistryUnavailable,
}

/// The one place Rust spells the daemon's status sentences.
///
/// These bytes are a copy. `src/wire-vocabulary.ts` owns
/// `DAEMON_STATUS_ISSUE_WIRE_MESSAGES`, and the shell accepts a running-but-
/// degraded daemon as a valid identity only when the sentence it sends matches
/// the pairing below exactly. Reword either side alone and the shell stops
/// being able to tell a live-but-degraded daemon from a stale socket — silently,
/// because no Rust build reads the TypeScript and no TypeScript build reads
/// this. `the_daemon_status_sentences_match_the_shared_wire_vocabulary` reads
/// the TypeScript table and compares it to this array, so the copy cannot drift
/// without a gate naming the other side.
const HEALTH_ISSUE_WIRE_MESSAGES: [(HealthIssueCode, &str); 3] = [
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
enum HealthResponse {
    Available(AvailableHealth),
    Unavailable(UnavailableHealth),
}

/* Shape only, never equality against the shell's own build. Which Tend a home
   runs is a question the renderer answers, because it is the side that can say
   so on screen and offer the fix; the shell only needs to know it is talking to
   something that is a Tend daemon at all. Comparing here as well would make the
   ensure loop refuse to join a skewed daemon, and then the renderer could never
   read a `hello` from it to name the skew. */
fn is_build_identity(value: &str) -> bool {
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

fn has_valid_health_identity(response: &HealthResponse) -> bool {
    let (protocol_version, daemon_instance_id, build_id, issue_is_valid) = match response {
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
                true,
            )
        }
        HealthResponse::Unavailable(health) => {
            let _ = &health.status;
            let issue_is_valid = HEALTH_ISSUE_WIRE_MESSAGES
                .iter()
                .any(|(code, message)| {
                    *code == health.issue.code && *message == health.issue.message
                });
            (
                health.protocol_version,
                health.daemon_instance_id.as_str(),
                health.build_id.as_deref(),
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
        && !daemon_instance_id.is_empty()
        && daemon_instance_id.trim() == daemon_instance_id
}

pub(crate) fn probe_tend_health(path: &Path) -> SocketProbe {
    let request = DaemonRequest {
        method: DaemonMethod::Get,
        path: "/v1/health".into(),
        body: None,
    };
    match round_trip_classified(path, &request, Duration::from_millis(250)) {
        Ok(response)
            if response.status == 200
                && response
                    .content_type
                    .as_deref()
                    .is_some_and(|content_type| {
                        content_type
                            .split(';')
                            .next()
                            .is_some_and(|value| value.trim() == "application/json")
                    })
                && serde_json::from_slice::<HealthResponse>(&response.body)
                    .is_ok_and(|health| has_valid_health_identity(&health)) =>
        {
            SocketProbe::Connected
        }
        Ok(_) => SocketProbe::Ambiguous,
        Err(RoundTripFailure::Refused) => SocketProbe::Refused,
        Err(RoundTripFailure::InvalidRequest | RoundTripFailure::Unavailable) => {
            SocketProbe::Ambiguous
        }
    }
}

pub fn daemon_arguments(
    socket_path: &Path,
    registry_path: &Path,
    settings: &TendSettings,
) -> Vec<String> {
    vec![
        "--socket-path".into(),
        socket_path.to_string_lossy().into_owned(),
        "--contexts-directory".into(),
        settings.contexts_directory.clone(),
        "--repository-path".into(),
        settings.repository_path.clone(),
        "--registry-path".into(),
        registry_path.to_string_lossy().into_owned(),
    ]
}

pub fn sidecar_path() -> Result<std::path::PathBuf, ()> {
    std::env::current_exe()
        .map_err(|_| ())?
        .parent()
        .map(|directory| directory.join("tend-daemon"))
        .ok_or(())
}

pub(crate) fn daemon_command(program: &Path, arguments: Vec<String>) -> StdCommand {
    // Tauri places an `externalBin` beside the application executable and
    // strips its target-triple suffix. Resolve exactly that packaged location
    // in Rust so no shell command is ever exposed to the webview.
    let mut command = StdCommand::new(program);
    command.args(arguments).env("PATH", DAEMON_PATH);
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;

        command.process_group(0);
    }
    command
}

fn spawn_daemon(arguments: Vec<String>) -> Result<(), ()> {
    let mut command = daemon_command(&sidecar_path()?, arguments);
    // `std::process::Child` has no kill-on-drop behavior. Dropping this handle
    // deliberately leaves the daemon in its own process group with no webview
    // or Tauri-owned pipes, so application exit cannot end its lifetime.
    command.spawn().map_err(|_| ())?;
    Ok(())
}

impl DaemonCoordinator {
    pub fn ensure(
        &self,
        socket_path: &Path,
        registry_path: &Path,
        settings: &TendSettings,
    ) -> DaemonBootstrap {
        let mut last_spawn_attempt = match self.last_spawn_attempt.lock() {
            Ok(guard) => guard,
            Err(_) => return DaemonBootstrap::unavailable(),
        };
        let elapsed = last_spawn_attempt.as_ref().map(Instant::elapsed);
        match ensure_action(probe_tend_health(socket_path), elapsed) {
            EnsureAction::Join => {
                *last_spawn_attempt = None;
                DaemonBootstrap::joined()
            }
            EnsureAction::WaitForSpawn => DaemonBootstrap::spawned(),
            EnsureAction::Spawn => {
                let arguments = daemon_arguments(socket_path, registry_path, settings);
                if spawn_daemon(arguments).is_err() {
                    return DaemonBootstrap::unavailable();
                }
                *last_spawn_attempt = Some(Instant::now());
                DaemonBootstrap::spawned()
            }
            EnsureAction::Fail => DaemonBootstrap::unavailable(),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{
        io::{Read, Write},
        os::unix::net::UnixListener,
        path::Path,
        time::Duration,
    };

    use super::{
        DAEMON_PATH, EnsureAction, HEALTH_ISSUE_WIRE_MESSAGES, SocketProbe, daemon_arguments,
        daemon_command, ensure_action, probe_tend_health,
    };
    use crate::{settings::TendSettings, wire_vocabulary};

    /// The shell's copy of the daemon-status sentences must stay byte-identical
    /// to the TypeScript table that owns them. `include_str!` is what makes this
    /// a ratchet rather than a comment: editing `src/wire-vocabulary.ts` forces
    /// this crate to rebuild, so the comparison cannot go stale.
    #[test]
    fn the_daemon_status_sentences_match_the_shared_wire_vocabulary() {
        let shared = wire_vocabulary::daemon_status_issue_wire_messages();
        let ours: Vec<(String, String)> = HEALTH_ISSUE_WIRE_MESSAGES
            .iter()
            .map(|(code, message)| {
                let encoded = serde_json::to_string(code).expect("serialize health issue code");
                (
                    encoded.trim_matches('"').to_owned(),
                    (*message).to_owned(),
                )
            })
            .collect();

        assert_eq!(
            ours, shared,
            "src-tauri/src/daemon.rs and src/wire-vocabulary.ts disagree about the daemon's \
             status sentences. has_valid_health_identity compares (code, message) PAIRS byte for \
             byte, so whichever side was reworded alone has to be brought back into line — a \
             mismatch makes probe_tend_health answer Ambiguous for a daemon that is running and \
             honestly unavailable, and Tend can no longer tell it from a stale socket."
        );
    }

    #[test]
    fn a_second_bootstrap_does_not_spawn_during_the_startup_grace_period() {
        assert_eq!(
            ensure_action(SocketProbe::Refused, Some(Duration::from_millis(20))),
            EnsureAction::WaitForSpawn
        );
        assert_eq!(
            ensure_action(SocketProbe::Connected, Some(Duration::from_millis(20))),
            EnsureAction::Join
        );
    }

    #[test]
    fn only_refused_or_missing_sockets_are_safe_to_replace() {
        assert_eq!(
            ensure_action(SocketProbe::Refused, None),
            EnsureAction::Spawn
        );
        assert_eq!(
            ensure_action(SocketProbe::Ambiguous, None),
            EnsureAction::Fail
        );
    }

    #[test]
    fn a_connectable_non_tend_socket_is_ambiguous() {
        let directory =
            std::env::temp_dir().join(format!("tend-native-wrong-health-{}", std::process::id(),));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).expect("create socket fixture");
        let socket_path = directory.join("tend.sock");
        let listener = UnixListener::bind(&socket_path).expect("bind socket fixture");
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept health probe");
            let mut request = [0_u8; 1024];
            let _ = stream.read(&mut request).expect("read health probe");
            let body = br#"{"protocolVersion":1,"daemonInstanceId":"not-tend","buildId":"0.1.0","status":"ready","extra":true}"#;
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len(),
            )
            .expect("write health headers");
            stream.write_all(body).expect("write health body");
        });

        assert_eq!(probe_tend_health(&socket_path), SocketProbe::Ambiguous);

        server.join().expect("join health fixture");
        std::fs::remove_dir_all(directory).expect("remove health fixture");
    }

    #[test]
    fn health_identity_requires_protocol_one_and_a_trimmed_nonempty_daemon_id() {
        for body in [
            r#"{"protocolVersion":2,"daemonInstanceId":"daemon-1","buildId":"0.1.0","status":"ready"}"#,
            r#"{"protocolVersion":1,"daemonInstanceId":"","buildId":"0.1.0","status":"ready"}"#,
            r#"{"protocolVersion":1,"daemonInstanceId":" daemon-1","buildId":"0.1.0","status":"ready"}"#,
        ] {
            let health = serde_json::from_str(body).expect("decode health shape");
            assert!(
                !super::has_valid_health_identity(&health),
                "accepted {body}"
            );
        }
        let valid = serde_json::from_str(
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"0.1.0","status":"starting"}"#,
        )
        .expect("decode valid health");
        assert!(super::has_valid_health_identity(&valid));
        let contexts_unavailable = serde_json::from_str(
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"0.1.0","status":"unavailable","issue":{"code":"contexts-unavailable","message":"The contexts directory is unavailable."}}"#,
        )
        .expect("decode contexts-unavailable health");
        assert!(super::has_valid_health_identity(&contexts_unavailable));
        let mismatched_safe_message = serde_json::from_str(
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"0.1.0","status":"unavailable","issue":{"code":"contexts-unavailable","message":"The Tend daemon is unavailable."}}"#,
        )
        .expect("decode structurally valid mismatched health");
        assert!(!super::has_valid_health_identity(&mismatched_safe_message));
    }

    /// A daemon that will not say which Tend it is cannot be one this shell
    /// knows how to talk to. The absent case is stricter than the malformed
    /// one on purpose: `build_id` is a required field, so a health body without
    /// it fails to decode at all, which `probe_tend_health` already reads as
    /// `Ambiguous`.
    /// Rust's half of the shared verdict table. Whichever gate a person runs,
    /// changing one implementation without the other goes red naming the
    /// language they did not touch.
    #[test]
    fn rust_returns_the_shared_tables_verdict_for_every_case() {
        for (value, accepted) in wire_vocabulary::build_identity_cases() {
            assert_eq!(
                super::is_build_identity(&value),
                accepted,
                "src/build-identity-cases.json and src-tauri/src/daemon.rs disagree \
                 about {value:?}. The TypeScript side of this rule lives in \
                 src/wire-vocabulary.ts as `isBuildIdentity`; the two decide \
                 whether the shell joins a daemon and whether the renderer calls \
                 its hello corrupt, so they have to answer alike."
            );
        }
    }

    /// A daemon too old to carry a build id is the *common* case of skew, not an
    /// exotic one: the daemon outlives the GUI and the shell joins any
    /// protocol-1 daemon it finds, so upgrading Tend while yesterday's daemon is
    /// still running is the ordinary upgrade path.
    ///
    /// It therefore has to decode and count as a valid identity. Refusing it
    /// here made `probe_tend_health` answer `Ambiguous`, the ensure loop refuse
    /// to join, and a healthy daemon get reported as unreachable — which is
    /// precisely the corpse-for-a-live-box failure the fingerprint exists to
    /// remove. Naming it as skew is the renderer's job, and the renderer never
    /// gets to see it unless the shell joins first.
    #[test]
    fn a_daemon_too_old_to_name_its_build_is_still_a_tend_daemon() {
        let health = serde_json::from_str::<super::HealthResponse>(
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","status":"ready"}"#,
        )
        .expect("a health body with no buildId must still decode");
        assert!(super::has_valid_health_identity(&health));
    }

    #[test]
    fn a_daemon_that_names_no_build_is_not_a_valid_tend_identity() {
        for body in [
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"","status":"ready"}"#,
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":" 0.1.0","status":"ready"}"#,
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"-0.1.0","status":"ready"}"#,
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"0.1.0 (dev)","status":"ready"}"#,
        ] {
            let health = serde_json::from_str(body).expect("decode health shape");
            assert!(
                !super::has_valid_health_identity(&health),
                "accepted {body}"
            );
        }
    }

    #[test]
    fn sidecar_receives_the_complete_configured_runtime_contract() {
        let settings = TendSettings {
            appearance: Default::default(),
            contexts_directory: "/contexts".into(),
            repository_path: "/repository".into(),
            remote_homes: Vec::new(),
            board_enabled: true,
        };

        assert_eq!(
            daemon_arguments(
                Path::new("/runtime/tend.sock"),
                Path::new("/data/session-registry.json"),
                &settings,
            ),
            vec![
                "--socket-path",
                "/runtime/tend.sock",
                "--contexts-directory",
                "/contexts",
                "--repository-path",
                "/repository",
                "--registry-path",
                "/data/session-registry.json",
            ]
        );
    }

    #[test]
    fn direct_daemon_spawn_has_a_deterministic_tool_path() {
        let command = daemon_command(Path::new("/Applications/Tend/tend-daemon"), Vec::new());
        let path = command
            .get_envs()
            .find(|(key, _)| *key == "PATH")
            .and_then(|(_, value)| value)
            .expect("daemon PATH");

        assert_eq!(path, DAEMON_PATH);
    }
}
