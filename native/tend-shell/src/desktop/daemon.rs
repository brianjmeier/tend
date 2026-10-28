use crate::desktop::daemon_identity::{HealthResponse, has_valid_health_identity, health_build_id};
use crate::desktop::issue::Issue;
use std::{
    fs::File,
    path::Path,
    process::{Child, Command as StdCommand, Stdio},
    sync::Mutex,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};

use crate::desktop::{
    daemon_log,
    daemon_restart::{RestartDecision, RestartPolicy},
    settings::TendSettings,
    uds::{DaemonMethod, DaemonRequest, RoundTripFailure, round_trip_classified},
    wire_vocabulary,
};

const DAEMON_UNAVAILABLE_MESSAGE: &str = "The Tend daemon is unavailable.";
pub(crate) const DAEMON_CRASHED_MESSAGE: &str =
    "The Tend daemon stopped twice within a minute and was not restarted. Read daemon.log in its state directory (tend diagnose), then Retry.";
const STARTUP_GRACE: Duration = Duration::from_secs(3);
pub(crate) const DAEMON_PATH: &str =
    "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum BuildVerdict {
    Match,
    Mismatch,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum SocketProbe {
    Connected(BuildVerdict),
    Refused,
    Ambiguous,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum EnsureAction {
    Join,
    Replace,
    Spawn,
    WaitForSpawn,
    Fail,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub(crate) enum DaemonOwner {
    #[default]
    Unknown,
    Shell,
    LaunchAgent,
}

fn ensure_action(
    probe: SocketProbe,
    elapsed_since_spawn: Option<Duration>,
    replace_attempted: bool,
    spawn_in_progress: bool,
) -> EnsureAction {
    let within_grace = elapsed_since_spawn.is_some_and(|elapsed| elapsed < STARTUP_GRACE);
    match probe {
        SocketProbe::Connected(BuildVerdict::Match) => EnsureAction::Join,
        SocketProbe::Connected(BuildVerdict::Mismatch) if within_grace || replace_attempted => {
            EnsureAction::Join
        }
        SocketProbe::Connected(BuildVerdict::Mismatch) => EnsureAction::Replace,
        SocketProbe::Refused if within_grace || spawn_in_progress => EnsureAction::WaitForSpawn,
        SocketProbe::Refused => EnsureAction::Spawn,
        SocketProbe::Ambiguous => EnsureAction::Fail,
    }
}

pub type DaemonIssue = Issue;

const fn daemon_unavailable() -> DaemonIssue {
    Issue::new("daemon-unavailable", DAEMON_UNAVAILABLE_MESSAGE)
}

const fn daemon_crashed() -> DaemonIssue {
    Issue::new("daemon-crashed", DAEMON_CRASHED_MESSAGE)
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DaemonStatus {
    Joined,
    Spawned,
    Restarted,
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

    fn restarted() -> Self {
        Self {
            status: DaemonStatus::Restarted,
            issue: None,
        }
    }

    fn unavailable() -> Self {
        Self {
            status: DaemonStatus::Unavailable,
            issue: Some(daemon_unavailable()),
        }
    }

    fn crashed() -> Self {
        Self {
            status: DaemonStatus::Unavailable,
            issue: Some(daemon_crashed()),
        }
    }
}

#[derive(Debug, Default)]
struct EnsureState {
    owner: DaemonOwner,
    last_spawn_attempt: Option<Instant>,
    spawned_child: Option<Child>,
    replace_attempted: bool,
    shutdown_started: bool,
    shutdown_complete: bool,
    confirmed: bool,
    restarts: RestartPolicy,
}

#[derive(Debug, Default)]
pub struct DaemonCoordinator {
    state: Mutex<EnsureState>,
}

fn build_verdict(response: &HealthResponse) -> BuildVerdict {
    match health_build_id(response) {
        Some(build_id) if build_id == wire_vocabulary::tend_build_id() => BuildVerdict::Match,
        _ => BuildVerdict::Mismatch,
    }
}

pub(crate) fn probe_tend_health(path: &Path) -> SocketProbe {
    let request = DaemonRequest {
        method: DaemonMethod::Get,
        path: "/v1/health".into(),
        body: None,
        diagnostics: Default::default(),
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
                    }) =>
        {
            match serde_json::from_slice::<HealthResponse>(&response.body) {
                Ok(health) if has_valid_health_identity(&health) => {
                    SocketProbe::Connected(build_verdict(&health))
                }
                _ => SocketProbe::Ambiguous,
            }
        }
        Ok(_) => SocketProbe::Ambiguous,
        Err(RoundTripFailure::Refused(_)) => SocketProbe::Refused,
        Err(
            RoundTripFailure::InvalidRequest
            | RoundTripFailure::Unconnected(_)
            | RoundTripFailure::TimedOut
            | RoundTripFailure::Unavailable,
        ) => SocketProbe::Ambiguous,
    }
}

pub fn daemon_arguments(
    socket_path: &Path,
    settings: &TendSettings,
    linux_runtime_path: &Path,
    linux_daemon_bundle_path: &Path,
    linux_artifact_descriptor_path: &Path,
    native_stations_path: &Path,
    supervising_pid: Option<u32>,
) -> Vec<String> {
    let mut arguments = vec![
        "--socket-path".into(),
        socket_path.to_string_lossy().into_owned(),
        "--stations-directory".into(),
        settings.stations_directory.clone(),
        "--linux-runtime-path".into(),
        linux_runtime_path.to_string_lossy().into_owned(),
        "--linux-daemon-bundle-path".into(),
        linux_daemon_bundle_path.to_string_lossy().into_owned(),
        "--linux-artifact-descriptor-path".into(),
        linux_artifact_descriptor_path
            .to_string_lossy()
            .into_owned(),
        "--native-stations-directory".into(),
        native_stations_path.to_string_lossy().into_owned(),
    ];
    if let Some(heartbeat) = settings.heartbeat {
        if let Some(interval) = heartbeat.interval_ms {
            arguments.extend(["--heartbeat-interval-ms".into(), interval.to_string()]);
        }
        if let Some(misses) = heartbeat.misses_before_dead {
            arguments.extend(["--heartbeat-misses".into(), misses.to_string()]);
        }
    }
    for root in &settings.carry_roots {
        arguments.extend(["--carry-root".into(), root.clone()]);
    }
    if let Some(pid) = supervising_pid {
        arguments.extend(["--supervising-pid".into(), pid.to_string()]);
    }
    arguments
}

pub fn sidecar_path() -> Result<std::path::PathBuf, ()> {
    std::env::current_exe()
        .map_err(|_| ())?
        .parent()
        .map(|directory| directory.join("tend-daemon"))
        .ok_or(())
}

pub(crate) fn daemon_command(program: &Path, arguments: Vec<String>, log: Option<File>) -> StdCommand {
    let mut command = StdCommand::new(program);
    command.args(arguments).env("PATH", DAEMON_PATH);
    command.stdin(Stdio::null());
    match log.and_then(|file| file.try_clone().ok().map(|second| (file, second))) {
        Some((stdout, stderr)) => {
            command.stdout(Stdio::from(stdout)).stderr(Stdio::from(stderr));
        }
        None => {
            command.stdout(Stdio::null()).stderr(Stdio::null());
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;

        command.process_group(0);
    }
    command
}

const RETIREMENT_POLL_INTERVAL: Duration = Duration::from_millis(100);
const RETIREMENT_TERM_GRACE: Duration = Duration::from_millis(1_500);
const RETIREMENT_KILL_GRACE: Duration = Duration::from_millis(500);
const SHUTDOWN_TERM_GRACE: Duration = Duration::from_secs(6);

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct DaemonLock {
    version: u8,
    pid: i32,
    uid: u32,
}

pub(crate) fn current_uid() -> u32 {
    unsafe { libc::getuid() }
}

fn signal_process(pid: i32, signal: i32) -> Result<(), i32> {
    let outcome = unsafe { libc::kill(pid, signal) };
    if outcome == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error().raw_os_error().unwrap_or(0))
    }
}

fn daemon_lock_path(socket_path: &Path) -> std::path::PathBuf {
    let mut path = socket_path.as_os_str().to_owned();
    path.push(".lock");
    std::path::PathBuf::from(path)
}

fn daemon_lock_pid(socket_path: &Path) -> Option<i32> {
    let source = std::fs::read_to_string(daemon_lock_path(socket_path)).ok()?;
    let lock: DaemonLock = serde_json::from_str(&source).ok()?;
    (lock.version == 1 && lock.pid > 0 && lock.uid == current_uid()).then_some(lock.pid)
}

pub(crate) fn daemon_lock_is_live(socket_path: &Path) -> bool {
    let Some(pid) = daemon_lock_pid(socket_path) else {
        return false;
    };
    match signal_process(pid, 0) {
        Ok(()) => true,
        Err(code) => code != libc::ESRCH,
    }
}

fn daemon_still_answers(socket_path: &Path) -> bool {
    matches!(probe_tend_health(socket_path), SocketProbe::Connected(_))
}

fn wait_for_retirement(socket_path: &Path, grace: Duration) -> bool {
    let deadline = Instant::now() + grace;
    loop {
        std::thread::sleep(RETIREMENT_POLL_INTERVAL);
        if !daemon_still_answers(socket_path) {
            return true;
        }
        if Instant::now() >= deadline {
            return false;
        }
    }
}

fn retire_daemon(socket_path: &Path) -> bool {
    let Some(pid) = daemon_lock_pid(socket_path) else {
        return false;
    };
    match climb_retirement(
        &[(libc::SIGTERM, Some(RETIREMENT_TERM_GRACE)), (libc::SIGKILL, Some(RETIREMENT_KILL_GRACE))],
        |signal| signal_process(pid, signal),
        |grace| wait_for_retirement(socket_path, grace),
    ) {
        Climb::Exited => true,
        Climb::Gone => !daemon_still_answers(socket_path),
        Climb::Survived | Climb::Refused => false,
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Climb {
    Exited,
    Survived,
    Gone,
    Refused,
}

fn climb_retirement(
    rungs: &[(i32, Option<Duration>)],
    mut signal: impl FnMut(i32) -> Result<(), i32>,
    mut exited: impl FnMut(Duration) -> bool,
) -> Climb {
    for (number, grace) in rungs {
        match signal(*number) {
            Ok(()) => {}
            Err(code) if code == libc::ESRCH => return Climb::Gone,
            Err(_) => return Climb::Refused,
        }
        if let Some(grace) = grace
            && exited(*grace)
        {
            return Climb::Exited;
        }
    }
    Climb::Survived
}

fn climb_shutdown_retirement(signal: impl FnMut(i32) -> Result<(), i32>, exited: impl FnMut(Duration) -> bool) -> Climb {
    climb_retirement(&[(libc::SIGTERM, Some(SHUTDOWN_TERM_GRACE)), (libc::SIGKILL, Some(RETIREMENT_KILL_GRACE))], signal, exited)
}

fn retire_daemon_on_shutdown(child: Option<&mut Child>, socket_path: &Path) -> Climb {
    if let Some(child) = child {
        if matches!(child.try_wait(), Ok(Some(_))) { return Climb::Exited; }
        let Ok(pid) = i32::try_from(child.id()) else { return Climb::Refused; };
        if pid <= 0 { return Climb::Refused; }
        return climb_shutdown_retirement(
            |signal| signal_process(pid, signal),
            |grace| wait_for_child_exit(child, grace),
        );
    }
    if !daemon_still_answers(socket_path) { return Climb::Gone; }
    let Some(pid) = daemon_lock_pid(socket_path) else { return Climb::Refused; };
    climb_shutdown_retirement(
        |signal| signal_process(pid, signal),
        |grace| wait_for_retirement(socket_path, grace),
    )
}

fn retire_daemon_for_owner(owner: DaemonOwner, child: Option<&mut Child>, socket_path: &Path) -> Option<Climb> {
    (owner == DaemonOwner::Shell).then(|| retire_daemon_on_shutdown(child, socket_path))
}

fn wait_for_child_exit(child: &mut Child, grace: Duration) -> bool {
    let deadline = Instant::now() + grace;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return true,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(RETIREMENT_POLL_INTERVAL),
            Ok(None) | Err(_) => return false,
        }
    }
}

pub(crate) fn state_directory_of(socket_path: &Path) -> &Path {
    socket_path.parent().unwrap_or(socket_path)
}

fn spawn_daemon(arguments: Vec<String>, state_directory: &Path) -> Result<Child, ()> {
    let log = daemon_log::open_daemon_log(state_directory).ok();
    let mut command = daemon_command(&sidecar_path()?, arguments, log);
    command.spawn().map_err(|_| ())
}

impl DaemonCoordinator {
    pub fn shutdown(&self, socket_path: &Path) {
        let mut state = match self.state.lock() {
            Ok(guard) => guard,
            Err(_) => return,
        };
        if state.shutdown_complete { return; }
        state.shutdown_started = true;
        let outcome = retire_daemon_for_owner(state.owner, state.spawned_child.as_mut(), socket_path);
        if matches!(outcome, Some(Climb::Refused | Climb::Survived)) {
            daemon_log::note(state_directory_of(socket_path), "error", &format!("Daemon retirement did not complete during shutdown: {outcome:?}. Its owned child remains available for retry."));
        } else {
            state.shutdown_complete = true;
            state.spawned_child = None;
        }
    }

    pub fn ensure(
        &self,
        owner: DaemonOwner,
        socket_path: &Path,
        settings: &TendSettings,
        linux_runtime_path: &Path,
        linux_daemon_bundle_path: &Path,
        linux_artifact_descriptor_path: &Path,
        native_stations_path: &Path,
    ) -> DaemonBootstrap {
        let mut state = match self.state.lock() {
            Ok(guard) => guard,
            Err(_) => return DaemonBootstrap::unavailable(),
        };
        if state.shutdown_started {
            return DaemonBootstrap::unavailable();
        }
        state.owner = owner;
        let state_directory = state_directory_of(socket_path);
        let mut exited: Option<String> = None;
        let spawn_in_progress = match state.spawned_child.as_mut() {
            None => false,
            Some(child) => match child.try_wait() {
                Ok(None) => true,
                Ok(Some(status)) => {
                    state.spawned_child = None;
                    state.last_spawn_attempt = None;
                    exited = Some(format!("the spawned daemon exited with {status}"));
                    false
                }
                Err(_) => return DaemonBootstrap::unavailable(),
            },
        };
        let elapsed = state.last_spawn_attempt.as_ref().map(Instant::elapsed);
        let probe = probe_tend_health(socket_path);
        let spawn_in_progress = spawn_in_progress
            || (probe == SocketProbe::Refused && daemon_lock_is_live(socket_path));
        if probe == SocketProbe::Refused && !spawn_in_progress && state.confirmed {
            state.confirmed = false;
            exited.get_or_insert_with(|| "the daemon stopped answering its socket".to_owned());
        }
        match ensure_action(probe, elapsed, state.replace_attempted, spawn_in_progress) {
            EnsureAction::Join => {
                if probe == SocketProbe::Connected(BuildVerdict::Match) {
                    state.last_spawn_attempt = None;
                    state.spawned_child = None;
                    state.replace_attempted = false;
                    state.confirmed = owner == DaemonOwner::Shell;
                }
                DaemonBootstrap::joined()
            }
            EnsureAction::WaitForSpawn => DaemonBootstrap::spawned(),
            action @ (EnsureAction::Replace | EnsureAction::Spawn) => {
                if action == EnsureAction::Replace {
                    state.replace_attempted = true;
                    if !retire_daemon(socket_path) {
                        return DaemonBootstrap::joined();
                    }
                }
                if owner == DaemonOwner::LaunchAgent {
                    state.last_spawn_attempt = Some(Instant::now());
                    state.spawned_child = None;
                    return DaemonBootstrap::spawned();
                }
                let now = Instant::now();
                let restarted = match exited {
                    None if state.restarts.is_down(now) => {
                        return DaemonBootstrap::crashed();
                    }
                    None => false,
                    Some(reason) => match state.restarts.record_exit(now) {
                        RestartDecision::Restart { delay, attempt } => {
                            daemon_log::note(
                                state_directory,
                                "warn",
                                &format!(
                                    "{reason}; restarting it (restart {attempt}{})",
                                    if delay.is_zero() {
                                        String::new()
                                    } else {
                                        format!(", after {} ms", delay.as_millis())
                                    }
                                ),
                            );
                            std::thread::sleep(delay);
                            true
                        }
                        RestartDecision::StayDown { exits } => {
                            daemon_log::note(
                                state_directory,
                                "error",
                                &format!(
                                    "{reason}; that is exit {exits} within a minute, so it stays down until Retry"
                                ),
                            );
                            return DaemonBootstrap::crashed();
                        }
                    },
                };
                let arguments = daemon_arguments(
                    socket_path,
                    settings,
                    linux_runtime_path,
                    linux_daemon_bundle_path,
                    linux_artifact_descriptor_path,
                    native_stations_path,
                    Some(std::process::id()),
                );
                let child = match spawn_daemon(arguments, state_directory) {
                    Ok(child) => child,
                    Err(()) => return DaemonBootstrap::unavailable(),
                };
                state.last_spawn_attempt = Some(Instant::now());
                state.spawned_child = Some(child);
                if restarted {
                    DaemonBootstrap::restarted()
                } else {
                    DaemonBootstrap::spawned()
                }
            }
            EnsureAction::Fail => DaemonBootstrap::unavailable(),
        }
    }

    pub fn forgive(&self) {
        if let Ok(mut state) = self.state.lock() {
            state.restarts.forgive();
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::let_underscore_must_use, reason = "fixture cleanup, reaping and channel sends in tests are best effort")]
    use std::{
        io::{Read, Write},
        os::unix::{net::UnixListener, process::ExitStatusExt},
        path::Path,
        process::Command as StdCommand,
        time::Duration,
    };

    use super::{
        BuildVerdict, DAEMON_PATH, EnsureAction, SocketProbe,
        daemon_arguments, daemon_command, ensure_action, probe_tend_health,
    };
    use crate::desktop::{settings::TendSettings, wire_vocabulary};

    #[test]
    fn shutdown_observes_both_signal_outcomes_with_bounded_waits() {
        let mut signals = Vec::new();
        let mut waits = Vec::new();
        let outcome = super::climb_shutdown_retirement(
            |signal| { signals.push(signal); Ok(()) },
            |grace| { waits.push(grace); false },
        );
        assert_eq!(outcome, super::Climb::Survived);
        assert_eq!(signals, vec![libc::SIGTERM, libc::SIGKILL]);
        assert_eq!(waits, vec![super::SHUTDOWN_TERM_GRACE, super::RETIREMENT_KILL_GRACE]);
        assert_eq!(super::climb_shutdown_retirement(|_| Err(libc::EPERM), |_| panic!("a refused signal must not wait")), super::Climb::Refused);
    }

    #[test]
    fn the_retire_ladder_reads_a_departure_between_rungs_as_gone() {
        use super::{Climb, climb_retirement};
        let rungs = [(libc::SIGTERM, Some(Duration::from_millis(1))), (libc::SIGKILL, Some(Duration::from_millis(1)))];

        let mut sent = Vec::new();
        let gone_between = climb_retirement(
            &rungs,
            |signal| { sent.push(signal); if signal == libc::SIGKILL { Err(libc::ESRCH) } else { Ok(()) } },
            |_| false,
        );
        assert_eq!(gone_between, Climb::Gone);
        assert_eq!(sent, vec![libc::SIGTERM, libc::SIGKILL]);

        assert_eq!(climb_retirement(&rungs, |_| Err(libc::ESRCH), |_| false), Climb::Gone);
        assert_eq!(climb_retirement(&rungs, |_| Err(libc::EPERM), |_| false), Climb::Refused);
        assert_eq!(climb_retirement(&rungs, |_| Ok(()), |_| false), Climb::Survived);

        let mut waited = Vec::new();
        let exited_in_term = climb_retirement(&rungs, |_| Ok(()), |grace| { waited.push(grace); true });
        assert_eq!(exited_in_term, Climb::Exited);
        assert_eq!(waited, vec![Duration::from_millis(1)]);

        let mut waits = 0;
        let unwaited_kill = climb_retirement(
            &[(libc::SIGTERM, Some(Duration::from_millis(1))), (libc::SIGKILL, None)],
            |_| Ok(()),
            |_| { waits += 1; false },
        );
        assert_eq!(unwaited_kill, Climb::Survived);
        assert_eq!(waits, 1);
    }

    #[test]
    fn the_daemon_status_sentences_match_the_shared_wire_vocabulary() {
        let shared = wire_vocabulary::daemon_status_issue_wire_messages();
        let ours: Vec<(String, String)> = crate::desktop::daemon_identity::HEALTH_ISSUE_WIRE_MESSAGES
            .iter()
            .map(|(code, message)| {
                let encoded = serde_json::to_string(code).expect("serialize health issue code");
                (encoded.trim_matches('"').to_owned(), (*message).to_owned())
            })
            .collect();

        assert_eq!(
            ours, shared,
            "native/tend-shell/src/desktop/daemon.rs and packages/protocol/src/wire-vocabulary.ts disagree about the daemon's \
             status sentences. has_valid_health_identity compares (code, message) PAIRS byte for \
             byte, so whichever side was reworded alone has to be brought back into line — a \
             mismatch makes probe_tend_health answer Ambiguous for a daemon that is running and \
             honestly unavailable, and Tend can no longer tell it from a stale socket."
        );
    }

    #[test]
    fn the_shell_and_the_wire_agree_about_which_build_this_is() {
        assert_eq!(
            wire_vocabulary::tend_build_version(),
            env!("CARGO_PKG_VERSION"),
            "packages/protocol/src/wire-vocabulary.ts's TEND_BUILD_VERSION and native/tend-shell/Cargo.toml's version have \
             drifted. wire-contracts.test.ts pins TEND_BUILD_VERSION to tauri.conf.json and this pins \
             it to the crate — the three are one ring, and a build whose daemon and shell \
             disagree about which build it is either replaces every daemon it meets or none."
        );
    }

    #[test]
    fn a_second_bootstrap_does_not_spawn_during_the_startup_grace_period() {
        assert_eq!(
            ensure_action(
                SocketProbe::Refused,
                Some(Duration::from_millis(20)),
                false,
                false,
            ),
            EnsureAction::WaitForSpawn
        );
        assert_eq!(
            ensure_action(
                SocketProbe::Connected(BuildVerdict::Match),
                Some(Duration::from_millis(20)),
                false,
                false,
            ),
            EnsureAction::Join
        );
    }

    #[test]
    fn a_live_spawn_is_not_duplicated_after_the_time_grace() {
        assert_eq!(
            ensure_action(
                SocketProbe::Refused,
                Some(Duration::from_secs(30)),
                false,
                true,
            ),
            EnsureAction::WaitForSpawn,
        );
        assert_eq!(
            ensure_action(
                SocketProbe::Refused,
                Some(Duration::from_secs(30)),
                false,
                false,
            ),
            EnsureAction::Spawn,
        );
    }

    #[test]
    fn a_launch_agent_owner_waits_for_its_service_instead_of_spawning_a_competitor() {
        let directory = fixture_directory("launch-agent-startup");
        let socket_path = directory.join("tend.sock");
        let coordinator = super::DaemonCoordinator::default();
        let settings = TendSettings {
            appearance: Default::default(),
            stations_directory: directory.join("stations").to_string_lossy().into_owned(),
            heartbeat: None,
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
            carry_roots: Vec::new(),
        };

        let outcome = coordinator.ensure(
            super::DaemonOwner::LaunchAgent,
            &socket_path,
            &settings,
            Path::new("/runtime/bun.gz"),
            Path::new("/runtime/daemon.mjs"),
            Path::new("/runtime/artifact.json"),
            Path::new("/runtime/tend-station-sources/native"),
        );

        assert_eq!(outcome.status, super::DaemonStatus::Spawned);
        let state = coordinator.state.lock().expect("inspect coordinator state");
        assert_eq!(state.owner, super::DaemonOwner::LaunchAgent);
        assert!(
            state.spawned_child.is_none(),
            "the shell spawned a second daemon while launchd owned startup",
        );

        std::fs::remove_dir_all(directory).expect("remove startup fixture");
    }

    #[test]
    fn a_coordinator_that_began_shutdown_refuses_later_ensure_work() {
        let directory = fixture_directory("ensure-after-shutdown");
        let socket_path = directory.join("tend.sock");
        let coordinator = super::DaemonCoordinator::default();
        coordinator.shutdown(&socket_path);
        let settings = TendSettings {
            appearance: Default::default(),
            stations_directory: directory.join("stations").to_string_lossy().into_owned(),
            heartbeat: None,
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
            carry_roots: Vec::new(),
        };

        let outcome = coordinator.ensure(
            super::DaemonOwner::Shell,
            &socket_path,
            &settings,
            Path::new("/runtime/bun.gz"),
            Path::new("/runtime/daemon.mjs"),
            Path::new("/runtime/artifact.json"),
            Path::new("/runtime/tend-station-sources/native"),
        );

        assert_eq!(outcome.status, super::DaemonStatus::Unavailable);
        let state = coordinator.state.lock().expect("inspect coordinator state");
        assert_eq!(state.owner, super::DaemonOwner::Unknown);
        assert!(state.spawned_child.is_none());
        assert!(state.last_spawn_attempt.is_none());

        std::fs::remove_dir_all(directory).expect("remove shutdown fixture");
    }

    #[test]
    fn a_daemon_that_exits_twice_in_a_minute_stays_down_until_retry() {
        let directory = fixture_directory("respawn-policy");
        let socket_path = directory.join("tend.sock");
        let log_path = directory.join("daemon.log");
        let coordinator = super::DaemonCoordinator::default();
        let settings = TendSettings {
            appearance: Default::default(),
            stations_directory: directory.join("stations").to_string_lossy().into_owned(),
            heartbeat: None,
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
            carry_roots: Vec::new(),
        };
        let ensure = || {
            coordinator.ensure(
                super::DaemonOwner::Shell,
                &socket_path,
                &settings,
                Path::new("/runtime/bun.gz"),
                Path::new("/runtime/daemon.mjs"),
                Path::new("/runtime/artifact.json"),
                Path::new("/runtime/tend-station-sources/native"),
            )
        };
        let confirm = || {
            coordinator.state.lock().expect("coordinator state").confirmed = true;
        };

        let first = ensure();
        assert_eq!(first.status, super::DaemonStatus::Unavailable);
        assert_eq!(first.issue.map(|issue| issue.code), Some("daemon-unavailable"));
        assert!(
            std::fs::read_to_string(&log_path).is_ok_and(|log| !log.contains("shell:")),
            "a first spawn was logged as a restart, or the child was spawned without its log"
        );

        confirm();
        let restarted = ensure();
        assert_eq!(restarted.issue.map(|issue| issue.code), Some("daemon-unavailable"));
        let log = std::fs::read_to_string(&log_path).expect("the shell noted the restart");
        assert!(
            log.contains("shell: the daemon stopped answering its socket; restarting it (restart 1)"),
            "{log}"
        );

        confirm();
        let down = ensure();
        assert_eq!(down.status, super::DaemonStatus::Unavailable);
        assert_eq!(down.issue.as_ref().map(|issue| issue.code), Some("daemon-crashed"));
        assert_eq!(down.issue.map(|issue| issue.message), Some(super::DAEMON_CRASHED_MESSAGE));
        let log = std::fs::read_to_string(&log_path).expect("the shell noted the stay-down");
        assert!(log.contains("that is exit 2 within a minute, so it stays down until Retry"), "{log}");

        assert_eq!(ensure().issue.map(|issue| issue.code), Some("daemon-crashed"));

        coordinator.forgive();
        assert_eq!(ensure().issue.map(|issue| issue.code), Some("daemon-unavailable"));

        std::fs::remove_dir_all(directory).expect("remove respawn fixture");
    }

    #[test]
    fn a_live_pid_lock_marks_cross_process_startup() {
        let directory = fixture_directory("live-cross-process-startup");
        let socket_path = directory.join("tend.sock");
        write_daemon_lock(&socket_path, &owned_lock(std::process::id()));

        assert!(super::daemon_lock_is_live(&socket_path));
        std::fs::remove_dir_all(directory).expect("remove startup fixture");
    }

    #[test]
    fn only_refused_or_missing_sockets_are_spawned_over() {
        assert_eq!(
            ensure_action(SocketProbe::Refused, None, false, false),
            EnsureAction::Spawn
        );
        assert_eq!(
            ensure_action(SocketProbe::Ambiguous, None, false, false),
            EnsureAction::Fail
        );
    }

    #[test]
    fn a_daemon_of_another_build_is_replaced_once_and_then_adopted() {
        assert_eq!(
            ensure_action(
                SocketProbe::Connected(BuildVerdict::Mismatch),
                None,
                false,
                false,
            ),
            EnsureAction::Replace,
        );
        assert_eq!(
            ensure_action(
                SocketProbe::Connected(BuildVerdict::Mismatch),
                None,
                true,
                false,
            ),
            EnsureAction::Join,
        );
        assert_eq!(
            ensure_action(
                SocketProbe::Connected(BuildVerdict::Mismatch),
                Some(Duration::from_millis(20)),
                false,
                false,
            ),
            EnsureAction::Join,
        );
        assert_eq!(
            ensure_action(
                SocketProbe::Connected(BuildVerdict::Mismatch),
                Some(Duration::from_secs(30)),
                false,
                false,
            ),
            EnsureAction::Replace,
        );
        assert_eq!(
            ensure_action(
                SocketProbe::Connected(BuildVerdict::Match),
                None,
                true,
                false,
            ),
            EnsureAction::Join,
        );
    }

    #[test]
    fn restarting_public_versions_does_not_adopt_the_previous_release() {
        let previous: super::HealthResponse = serde_json::from_str(
            r#"{"protocolVersion":1,"daemonInstanceId":"previous-release","buildId":"0.1.96","status":"ready"}"#,
        ).unwrap();
        assert!(super::has_valid_health_identity(&previous));
        let verdict = super::build_verdict(&previous);
        assert_eq!(verdict, BuildVerdict::Mismatch);
        assert_eq!(ensure_action(SocketProbe::Connected(verdict), None, false, false), EnsureAction::Replace);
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

    #[test]
    fn health_accepts_the_optional_private_artifact_generation() {
        let health = serde_json::from_str::<super::HealthResponse>(
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"0.1.7","artifactGeneration":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","status":"ready"}"#,
        )
        .expect("decode health carrying its deployment generation");
        assert!(super::has_valid_health_identity(&health));

        let absent = serde_json::from_str::<super::HealthResponse>(
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"0.1.7","status":"ready"}"#,
        )
        .expect("legacy health without a deployment generation remains decodable");
        assert!(super::has_valid_health_identity(&absent));

        let malformed = serde_json::from_str::<super::HealthResponse>(
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"0.1.7","artifactGeneration":"not-a-generation","status":"ready"}"#,
        )
        .expect("generation shape is an identity decision, not a serde accident");
        assert!(!super::has_valid_health_identity(&malformed));

        for body in [
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":null,"status":"ready"}"#,
            r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"0.1.7","artifactGeneration":null,"status":"ready"}"#,
        ] {
            assert!(
                serde_json::from_str::<super::HealthResponse>(body).is_err(),
                "a present null identity field must not collapse into absence: {body}"
            );
        }
    }

    #[test]
    fn rust_returns_the_shared_tables_verdict_for_every_case() {
        for (value, accepted) in wire_vocabulary::build_identity_cases() {
            assert_eq!(
                crate::desktop::daemon_identity::is_build_identity(&value),
                accepted,
                "packages/protocol/src/build-identity-cases.json and native/tend-shell/src/desktop/daemon.rs disagree \
                 about {value:?}. The TypeScript side of this rule lives in \
                 packages/protocol/src/wire-vocabulary.ts as `isBuildIdentity`; the two decide \
                 whether the shell joins a daemon and whether the renderer calls \
                 its hello corrupt, so they have to answer alike."
            );
        }
        for (value, accepted) in wire_vocabulary::artifact_generation_cases() {
            assert_eq!(
                crate::desktop::daemon_identity::is_artifact_generation(&value),
                accepted,
                "packages/protocol/src/build-identity-cases.json and the TypeScript/Rust artifact-generation decoders disagree about {value:?}"
            );
        }
    }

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

    fn fixture_directory(name: &str) -> std::path::PathBuf {
        let directory =
            std::env::temp_dir().join(format!("tend-native-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).expect("create fixture directory");
        directory
    }

    fn probe_a_daemon_answering(name: &str, body: &str) -> SocketProbe {
        let directory = fixture_directory(name);
        let socket_path = directory.join("tend.sock");
        let listener = UnixListener::bind(&socket_path).expect("bind socket fixture");
        let body = body.to_owned();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept health probe");
            let mut request = [0_u8; 1024];
            let _ = stream.read(&mut request).expect("read health probe");
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len(),
            )
            .expect("write health response");
        });

        let probe = probe_tend_health(&socket_path);

        server.join().expect("join health fixture");
        std::fs::remove_dir_all(directory).expect("remove health fixture");
        probe
    }

    fn reaped_pid() -> u32 {
        let mut child = StdCommand::new("sleep")
            .arg("0")
            .spawn()
            .expect("spawn a short-lived process");
        child.wait().expect("reap the short-lived process");
        child.id()
    }

    fn write_daemon_lock(socket_path: &Path, document: &str) {
        std::fs::write(super::daemon_lock_path(socket_path), document).expect("write daemon lock");
    }

    fn owned_lock(pid: u32) -> String {
        format!(
            r#"{{"version":1,"pid":{pid},"uid":{}}}"#,
            super::current_uid()
        )
    }

    fn wait_for_exit(child: &mut std::process::Child) -> std::process::ExitStatus {
        for _ in 0..100 {
            if let Some(status) = child.try_wait().expect("wait on retirement target") {
                return status;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        panic!("the retirement target outlived its signal");
    }

    #[test]
    fn a_daemon_of_this_build_matches_and_every_other_answer_is_skew() {
        let ours = format!(
            r#"{{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"{}","status":"ready"}}"#,
            wire_vocabulary::tend_build_id(),
        );
        assert_eq!(
            probe_a_daemon_answering("verdict-ours", &ours),
            SocketProbe::Connected(BuildVerdict::Match),
        );

        assert_eq!(
            probe_a_daemon_answering(
                "verdict-other",
                r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"9.9.9-other","status":"ready"}"#,
            ),
            SocketProbe::Connected(BuildVerdict::Mismatch),
            "a well-formed build id that is not ours is another Tend, and joining it is how an \
             upgrade silently loses whatever the new build added",
        );

        assert_eq!(
            probe_a_daemon_answering(
                "verdict-unnamed",
                r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","status":"ready"}"#,
            ),
            SocketProbe::Connected(BuildVerdict::Mismatch),
        );
    }

    #[test]
    fn a_lock_that_is_not_exactly_this_daemons_is_never_signalled() {
        let directory = fixture_directory("retire-refused-locks");
        let socket_path = directory.join("tend.sock");
        let pid = reaped_pid();
        let uid = super::current_uid();

        assert!(
            !super::retire_daemon(&socket_path),
            "retired a socket with no lock beside it at all",
        );

        for document in [
            "not json at all".to_owned(),
            format!(r#"{{"version":1,"pid":{pid},"uid":{uid},"extra":true}}"#),
            format!(r#"{{"version":2,"pid":{pid},"uid":{uid}}}"#),
            format!(r#"{{"version":1,"pid":{pid}}}"#),
            format!(r#"{{"version":1,"pid":"{pid}","uid":{uid}}}"#),
            format!(
                r#"{{"version":1,"pid":{pid},"uid":{}}}"#,
                uid.wrapping_add(1)
            ),
        ] {
            write_daemon_lock(&socket_path, &document);
            assert!(
                !super::retire_daemon(&socket_path),
                "signalled a pid named by {document}",
            );
        }

        std::fs::remove_dir_all(directory).expect("remove retirement fixture");
    }

    #[test]
    fn a_lock_naming_a_process_group_never_becomes_a_pid() {
        let directory = fixture_directory("retire-group-pids");
        let socket_path = directory.join("tend.sock");
        let uid = super::current_uid();

        for pid in ["0", "-1", "-4242"] {
            write_daemon_lock(
                &socket_path,
                &format!(r#"{{"version":1,"pid":{pid},"uid":{uid}}}"#),
            );
            assert_eq!(
                super::daemon_lock_pid(&socket_path),
                None,
                "accepted {pid} as a pid to signal",
            );
        }

        std::fs::remove_dir_all(directory).expect("remove retirement fixture");
    }

    #[test]
    fn a_lock_naming_a_dead_process_leaves_the_socket_free() {
        let directory = fixture_directory("retire-dead-pid");
        let socket_path = directory.join("tend.sock");
        write_daemon_lock(&socket_path, &owned_lock(reaped_pid()));

        assert!(super::retire_daemon(&socket_path));

        std::fs::remove_dir_all(directory).expect("remove retirement fixture");
    }

    #[test]
    fn retiring_a_daemon_lands_a_term_on_the_pid_its_lock_names() {
        let directory = fixture_directory("retire-live-target");
        let socket_path = directory.join("tend.sock");
        let mut target = StdCommand::new("sleep")
            .arg("30")
            .spawn()
            .expect("spawn retirement target");
        write_daemon_lock(&socket_path, &owned_lock(target.id()));

        assert!(super::retire_daemon(&socket_path));

        let status = wait_for_exit(&mut target);
        assert_eq!(
            status.signal(),
            Some(libc::SIGTERM),
            "the retirement target did not exit on the polite signal",
        );

        std::fs::remove_dir_all(directory).expect("remove retirement fixture");
    }

    #[test]
    fn a_launch_agent_owned_daemon_outlives_the_shell_that_bootstrapped_it() {
        let mut target = StdCommand::new("sleep")
            .arg("30")
            .spawn()
            .expect("spawn launch-agent-owned target");

        super::retire_daemon_for_owner(
            super::DaemonOwner::LaunchAgent,
            Some(&mut target),
            Path::new("/a/socket-the-launch-agent-owns.sock"),
        );

        assert!(
            target
                .try_wait()
                .expect("inspect launch-agent-owned target")
                .is_none(),
            "closing the Tend shell retired a daemon owned by macOS",
        );

        target.kill().expect("clean up launch-agent-owned target");
        target.wait().expect("reap launch-agent-owned target");
    }

    #[test]
    fn a_shell_owned_daemon_is_retired_when_its_shell_exits() {
        let mut target = StdCommand::new("sleep")
            .arg("30")
            .spawn()
            .expect("spawn shell-owned target");

        super::retire_daemon_for_owner(
            super::DaemonOwner::Shell,
            Some(&mut target),
            Path::new("/a/socket-the-shell-owns.sock"),
        );

        let status = target
            .try_wait()
            .expect("inspect shell-owned target")
            .expect("shell-owned daemon outlived its shell");
        assert_eq!(
            status.signal(),
            Some(libc::SIGTERM),
            "the shell-owned daemon did not exit on the polite signal",
        );
    }

    #[test]
    fn a_socket_that_keeps_answering_refuses_to_be_retired() {
        let directory = fixture_directory("retire-stubborn");
        let socket_path = directory.join("tend.sock");
        let listener = UnixListener::bind(&socket_path).expect("bind socket fixture");
        listener
            .set_nonblocking(true)
            .expect("poll the socket fixture");
        let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let server_stop = std::sync::Arc::clone(&stop);
        let body = format!(
            r#"{{"protocolVersion":1,"daemonInstanceId":"daemon-1","buildId":"{}","status":"ready"}}"#,
            wire_vocabulary::tend_build_id(),
        );
        let server = std::thread::spawn(move || {
            while !server_stop.load(std::sync::atomic::Ordering::Relaxed) {
                match listener.accept() {
                    Ok((mut stream, _)) => {
                        let mut request = [0_u8; 1024];
                        let _ = stream.read(&mut request);
                        let _ = write!(
                            stream,
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len(),
                        );
                    }
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(10));
                    }
                    Err(_) => break,
                }
            }
        });
        let mut target = StdCommand::new("sleep")
            .arg("30")
            .spawn()
            .expect("spawn retirement target");
        write_daemon_lock(&socket_path, &owned_lock(target.id()));

        assert!(!super::retire_daemon(&socket_path));

        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        server.join().expect("join socket fixture");
        let _ = target.kill();
        let _ = target.wait();
        std::fs::remove_dir_all(directory).expect("remove retirement fixture");
    }

    #[test]
    fn the_daemon_is_started_with_exactly_its_stable_paths() {
        let settings = TendSettings {
            appearance: Default::default(),
            stations_directory: "/stations".into(),
            heartbeat: None,
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
            carry_roots: Vec::new(),
        };
        let artifact_descriptor =
            "/Applications/Tend.app/Contents/Resources/tend-linux-x64.artifact.json";
        let native_stations =
            "/Applications/Tend.app/Contents/Resources/tend-station-sources/native";
        let arguments = |supervising_pid: Option<u32>| {
            daemon_arguments(
                Path::new("/runtime/tend.sock"),
                &settings,
                Path::new("/Applications/Tend.app/Contents/Resources/tend-bun-linux-x64.gz"),
                Path::new("/Applications/Tend.app/Contents/Resources/tend-daemon-linux-x64.mjs"),
                Path::new(artifact_descriptor),
                Path::new(native_stations),
                supervising_pid,
            )
        };

        let fresh = arguments(Some(4242));
        assert_eq!(
            fresh,
            vec![
                "--socket-path",
                "/runtime/tend.sock",
                "--stations-directory",
                "/stations",
                "--linux-runtime-path",
                "/Applications/Tend.app/Contents/Resources/tend-bun-linux-x64.gz",
                "--linux-daemon-bundle-path",
                "/Applications/Tend.app/Contents/Resources/tend-daemon-linux-x64.mjs",
                "--linux-artifact-descriptor-path",
                artifact_descriptor,
                "--native-stations-directory",
                native_stations,
                "--supervising-pid",
                "4242",
            ]
        );

        let descriptor_at = fresh
            .iter()
            .position(|argument| argument == "--linux-artifact-descriptor-path")
            .expect("the artifact descriptor flag");
        assert_eq!(
            fresh[descriptor_at..descriptor_at + 4],
            [
                "--linux-artifact-descriptor-path",
                artifact_descriptor,
                "--native-stations-directory",
                native_stations,
            ]
        );
        assert_eq!(
            fresh
                .iter()
                .filter(|argument| *argument == "--native-stations-directory")
                .count(),
            1
        );
    }

    #[test]
    fn a_configured_heartbeat_rides_the_daemons_argv() {
        let settings = TendSettings {
            appearance: Default::default(),
            stations_directory: "/stations".into(),
            heartbeat: Some(crate::desktop::settings::HeartbeatSettings { interval_ms: Some(10_000), misses_before_dead: Some(6) }),
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
            carry_roots: Vec::new(),
        };
        let arguments = daemon_arguments(
            Path::new("/runtime/tend.sock"),
            &settings,
            Path::new("/runtime/bun.gz"),
            Path::new("/runtime/daemon.mjs"),
            Path::new("/runtime/artifact.json"),
            Path::new("/runtime/tend-station-sources/native"),
            None,
        );
        let at = arguments.iter().position(|argument| argument == "--heartbeat-interval-ms").expect("the interval flag");
        assert_eq!(&arguments[at..at + 4], ["--heartbeat-interval-ms", "10000", "--heartbeat-misses", "6"]);
    }

    #[test]
    fn each_carry_root_rides_the_daemons_argv() {
        let settings = TendSettings {
            carry_roots: vec!["/Users/me/setup".into(), "/Users/me/notes".into()],
            ..TendSettings::defaults(Path::new("/home/x"))
        };
        let arguments = daemon_arguments(
            Path::new("/runtime/tend.sock"),
            &settings,
            Path::new("/runtime/bun.gz"),
            Path::new("/runtime/daemon.mjs"),
            Path::new("/runtime/artifact.json"),
            Path::new("/runtime/tend-station-sources/native"),
            None,
        );
        let at = arguments.iter().position(|argument| argument == "--carry-root").expect("the carry root flag");
        assert_eq!(&arguments[at..], ["--carry-root", "/Users/me/setup", "--carry-root", "/Users/me/notes"]);
    }

    #[test]
    fn an_unsupervised_daemon_receives_no_shell_pid() {
        let settings = TendSettings {
            appearance: Default::default(),
            stations_directory: "/stations".into(),
            heartbeat: None,
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
            carry_roots: Vec::new(),
        };

        assert!(
            !daemon_arguments(
                Path::new("/runtime/tend.sock"),
                &settings,
                Path::new("/runtime/bun.gz"),
                Path::new("/runtime/daemon.mjs"),
                Path::new("/runtime/artifact.json"),
                Path::new("/runtime/tend-station-sources/native"),
                None,
            )
            .contains(&"--supervising-pid".to_owned())
        );
    }

    #[test]
    fn direct_daemon_spawn_has_a_deterministic_tool_path() {
        let command = daemon_command(Path::new("/Applications/Tend/tend-daemon"), Vec::new(), None);
        let path = command
            .get_envs()
            .find(|(key, _)| *key == "PATH")
            .and_then(|(_, value)| value)
            .expect("daemon PATH");

        assert_eq!(path, DAEMON_PATH);
    }
}
