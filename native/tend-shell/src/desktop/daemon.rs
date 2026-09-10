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
/// The stay-down sentence. It names the log because the log is the answer:
/// the daemon wrote why it left before it left.
pub(crate) const DAEMON_CRASHED_MESSAGE: &str =
    "The Tend daemon stopped twice within a minute and was not restarted. Read daemon.log in its state directory (tend diagnose), then Retry.";
const STARTUP_GRACE: Duration = Duration::from_secs(3);
pub(crate) const DAEMON_PATH: &str =
    "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

/// Whether the daemon on the other end of the socket was built from this Tend.
///
/// A daemon that names no build at all is `Mismatch`, not a third case: one too
/// old to say which Tend it is is precisely the one to replace.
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

/// What a bootstrap does about whatever is on the socket.
///
/// The one interesting row is `Connected(Mismatch)`: a daemon left running by a
/// previous install answers protocol 1, passes every identity check, and then
/// speaks a wire this build was not made for. Adopting it is how an upgrade
/// used to silently lose whatever the new build added, so it gets replaced —
/// but only ever *once*. Two guards make that true, and both exist because the
/// alternative is a kill loop:
///
/// - inside the spawn grace, the daemon answering may still be the one we just
///   started, or the old one on its way out;
/// - while the exact child this shell spawned is still alive, a refused socket
///   means startup is still in flight, however long reconciliation takes;
/// - the daemon publishes its private PID lock before slow reconciliation, so
///   a new shell can recognize that same in-flight startup across app restarts;
/// - after a replace has already been attempted for this mismatch, the retire
///   did not take (a daemon that will not die, an old build respawned by
///   something else), and killing it again on every ensure would be worse than
///   adopting it. The renderer already names the skew and asks for the one
///   thing that fixes it.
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

    fn crashed() -> Self {
        Self {
            code: "daemon-crashed",
            message: DAEMON_CRASHED_MESSAGE,
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DaemonStatus {
    Joined,
    Spawned,
    /// Spawned again after the previous daemon exited on its own — the
    /// renderer says so in its connection status.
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
            issue: Some(DaemonIssue::unavailable()),
        }
    }

    fn crashed() -> Self {
        Self {
            status: DaemonStatus::Unavailable,
            issue: Some(DaemonIssue::crashed()),
        }
    }
}

#[derive(Debug, Default)]
struct EnsureState {
    owner: DaemonOwner,
    last_spawn_attempt: Option<Instant>,
    /// Retained only until matching health proves the detached daemon ready.
    spawned_child: Option<Child>,
    /// Set when a mismatched daemon has already been retired once, cleared only
    /// by a join against a matching build. One flag is the whole difference
    /// between replacing an outdated daemon and killing a daemon repeatedly.
    replace_attempted: bool,
    /// Exit reaches both `ExitRequested` and `Exit`; the first owns retirement
    /// so the second never signals a pid a daemon has released.
    shutdown_started: bool,
    /// A matching daemon answered health while this shell owned it. A refused
    /// socket after that is an exit nobody asked for, not a first start.
    confirmed: bool,
    /// Whether, and how soon, an unexpected exit is answered with a respawn.
    restarts: RestartPolicy,
}

#[derive(Debug, Default)]
pub struct DaemonCoordinator {
    state: Mutex<EnsureState>,
}

/// A missing legacy identity field is allowed, but a field that is present has
/// to be a JSON string. Serde's ordinary `Option<String>` also maps `null` to
/// `None`, erasing the wire distinction TypeScript correctly rejects.
#[derive(Debug, Default)]
struct StrictOptionalString(Option<String>);

impl<'de> Deserialize<'de> for StrictOptionalString {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        String::deserialize(deserializer).map(|value| Self(Some(value)))
    }
}

impl StrictOptionalString {
    fn as_deref(&self) -> Option<&str> {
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
struct AvailableHealth {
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
enum AvailableHealthStatus {
    Starting,
    Ready,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct UnavailableHealth {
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
/// These bytes are a copy. `packages/protocol/src/wire-vocabulary.ts` owns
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

/* Shape, not equality. Equality is a separate question with a separate answer —
`build_verdict` below — and the two must not collapse into one: a value that
fails *this* check is a daemon talking nonsense, which is never joinable,
while a well-formed value that simply is not ours is a Tend of another build,
which is joinable and replaceable. The probe still reports every well-shaped
daemon as `Connected`, skew and all, because refusing to connect would leave
the renderer unable to read a `hello` and name what is wrong. */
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

fn is_artifact_generation(value: &str) -> bool {
    value.len() == 64
        && value
            .chars()
            .all(|character| character.is_ascii_hexdigit() && !character.is_ascii_uppercase())
}

fn has_valid_health_identity(response: &HealthResponse) -> bool {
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

fn health_build_id(response: &HealthResponse) -> Option<&str> {
    match response {
        HealthResponse::Available(health) => health.build_id.as_deref(),
        HealthResponse::Unavailable(health) => health.build_id.as_deref(),
    }
}

/// Whether this daemon was built from the same Tend as the shell asking.
///
/// The shell reads its own answer out of `packages/protocol/src/wire-vocabulary.ts`, the same
/// constant the daemon stamps on `/v1/health`, so the comparison is between two
/// copies of one value rather than between two independent guesses.
///
/// A daemon that names no build is `Mismatch`. It is not merely unknown: the
/// field predates nothing this build understands, so a daemon still lacking it
/// is older than the fingerprint itself and is the clearest case there is for
/// replacing.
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
        Err(RoundTripFailure::Refused) => SocketProbe::Refused,
        Err(RoundTripFailure::InvalidRequest | RoundTripFailure::Unavailable) => {
            SocketProbe::Ambiguous
        }
    }
}

/// The daemon's whole command line: where to listen, where the contexts are,
/// and, for a shell-spawned local daemon, who supervises it. Everything else —
/// the state directory included — the daemon derives from the socket path
/// itself, so there is no repository and no registry to name here.
pub fn daemon_arguments(
    socket_path: &Path,
    settings: &TendSettings,
    linux_runtime_path: &Path,
    linux_daemon_bundle_path: &Path,
    linux_artifact_descriptor_path: &Path,
    supervising_pid: Option<u32>,
) -> Vec<String> {
    let mut arguments = vec![
        "--socket-path".into(),
        socket_path.to_string_lossy().into_owned(),
        "--contexts-directory".into(),
        settings.contexts_directory.clone(),
        "--linux-runtime-path".into(),
        linux_runtime_path.to_string_lossy().into_owned(),
        "--linux-daemon-bundle-path".into(),
        linux_daemon_bundle_path.to_string_lossy().into_owned(),
        "--linux-artifact-descriptor-path".into(),
        linux_artifact_descriptor_path
            .to_string_lossy()
            .into_owned(),
    ];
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

/// The daemon's command line with its stdio settled: stdin closed, stdout and
/// stderr on the log when the shell could open one. A daemon without a log
/// still runs — silently, as every build before this one did — because a
/// full disk must not be the reason Tend has no daemon at all.
pub(crate) fn daemon_command(program: &Path, arguments: Vec<String>, log: Option<File>) -> StdCommand {
    // Tauri places an `externalBin` beside the application executable and
    // strips its target-triple suffix. Resolve exactly that packaged location
    // in Rust so no shell command is ever exposed to the webview.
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

/// The pid lock the daemon writes beside its socket, as this side reads it.
///
/// `deny_unknown_fields` with every field required is the strict half of the
/// bargain: this document is the only reason the shell ever signals a pid, so a
/// file that is *nearly* the lock — a truncated write, a different program's
/// json, a future version's shape — has to fail the decode rather than yield a
/// number to kill. `src/daemon-host.ts`'s `lockDocument` reads it just as
/// strictly from the other side.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct DaemonLock {
    version: u8,
    pid: i32,
    uid: u32,
}

/* The only place this crate leaves safe Rust. Both calls take scalars, touch no
memory this process owns, and cannot corrupt anything — the risk in signalling
a pid is entirely about *which* pid, which is `daemon_lock_pid`'s business,
not this paragraph's. */
pub(crate) fn current_uid() -> u32 {
    // SAFETY: `getuid` reads a process attribute, takes no arguments and has no
    // failure mode.
    unsafe { libc::getuid() }
}

fn signal_process(pid: i32, signal: i32) -> Result<(), i32> {
    // SAFETY: `kill` takes two scalars. `pid` is checked strictly positive
    // before it reaches here, so this can never address a process *group* —
    // both `kill(0, …)` and `kill(-n, …)` do, and either would signal Tend
    // itself.
    let outcome = unsafe { libc::kill(pid, signal) };
    if outcome == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error().raw_os_error().unwrap_or(0))
    }
}

fn daemon_lock_path(socket_path: &Path) -> std::path::PathBuf {
    // The daemon appends `.lock` to the socket *path*, so this is a suffix and
    // not an extension: `with_extension` would turn `tend.sock` into `tend.lock`
    // and read a file nothing writes.
    let mut path = socket_path.as_os_str().to_owned();
    path.push(".lock");
    std::path::PathBuf::from(path)
}

/// The pid to retire, or `None` when this lock cannot be trusted to name one.
///
/// **The pid-reuse window is real and unclosable from here.** Between the daemon
/// writing this file and the shell reading it, that daemon can die and the
/// kernel can hand its number to an unrelated process. Before health exists the
/// number is used only for signal 0, making ambiguity a conservative wait. A
/// destructive signal remains gated on a valid Tend health response from the
/// socket beside the lock. The daemon also unlinks its own lock on ordinary
/// shutdown and the recorded uid must be ours, keeping the residual risk inside
/// one user's processes.
fn daemon_lock_pid(socket_path: &Path) -> Option<i32> {
    let source = std::fs::read_to_string(daemon_lock_path(socket_path)).ok()?;
    let lock: DaemonLock = serde_json::from_str(&source).ok()?;
    (lock.version == 1 && lock.pid > 0 && lock.uid == current_uid()).then_some(lock.pid)
}

/// A live lock beside a refused socket is non-destructive evidence that a
/// daemon is still starting. Ambiguous signal failures are treated as live:
/// waiting can inconvenience the user, while spawning could duplicate an
/// owner we have not disproved.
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

/// Ends the daemon holding `socket_path`, answering whether the socket is now
/// free for a new one.
///
/// The socket, not the process table, is the verdict: this returns true when
/// nothing answers a health probe there any more. A daemon that will not go
/// answers `false`, and the caller adopts it exactly as every build before this
/// one did — an outdated daemon named on screen is a worse day than a good one,
/// but a kill loop is worse than both.
///
/// Retirement is deliberately the same event as a daemon crash, which the system
/// already survives: sessions are terminal server processes rather than daemon
/// children, and the daemon's state is on disk for the next one's reconcile to
/// re-adopt.
fn retire_daemon(socket_path: &Path) -> bool {
    let Some(pid) = daemon_lock_pid(socket_path) else {
        return false;
    };
    for (signal, grace) in [
        (libc::SIGTERM, RETIREMENT_TERM_GRACE),
        (libc::SIGKILL, RETIREMENT_KILL_GRACE),
    ] {
        match signal_process(pid, signal) {
            Ok(()) => {}
            /* Already gone, so there is nothing left to escalate to — but the
            socket still decides. A lock naming a dead pid beside a socket
            something else is answering is not a retirement, it is a stranger,
            and spawning over it is the exact accident this function exists to
            prevent. */
            Err(code) if code == libc::ESRCH => return !daemon_still_answers(socket_path),
            Err(_) => return false,
        }
        if wait_for_retirement(socket_path, grace) {
            return true;
        }
    }
    false
}

/// Retire the daemon this shell leaves behind when the app itself exits.
///
/// Unlike upgrade retirement, this has no safe adopt fallback: Tend's sessions
/// survive a daemon crash already, while a shell that exits and leaves its
/// daemon makes the next app silently join code from a past install. A child
/// handle names the exact process this shell spawned. Once readiness released
/// that handle, the strict lock plus a valid health response are the only
/// authority to signal an adopted daemon.
fn retire_daemon_on_shutdown(child: Option<&mut Child>, socket_path: &Path) {
    if let Some(child) = child {
        if matches!(child.try_wait(), Ok(Some(_))) {
            return;
        }
        let Ok(pid) = i32::try_from(child.id()) else {
            return;
        };
        if pid <= 0 {
            return;
        }
        match signal_process(pid, libc::SIGTERM) {
            Ok(()) if wait_for_child_exit(child, SHUTDOWN_TERM_GRACE) => return,
            Ok(()) => {}
            Err(_) => return,
        }
        if signal_process(pid, libc::SIGKILL).is_ok() {
            #[allow(clippy::let_underscore_must_use, reason = "reaping after SIGKILL; the exit status is not the question")]
            let _ = child.wait();
        }
        return;
    }

    /* The valid health response is the destructive-signal gate. The lock is
    still the only document permitted to name the pid, and the socket stays
    the exit verdict as it does for the upgrade-retire path above. */
    if !daemon_still_answers(socket_path) {
        return;
    }
    let Some(pid) = daemon_lock_pid(socket_path) else {
        return;
    };
    match signal_process(pid, libc::SIGTERM) {
        Ok(()) if wait_for_retirement(socket_path, SHUTDOWN_TERM_GRACE) => return,
        Ok(()) => {}
        Err(_) => return,
    }
    #[allow(clippy::let_underscore_must_use, reason = "a process already gone is the goal; retirement is proven by the lock afterwards, not by this signal")]
    let _ = signal_process(pid, libc::SIGKILL);
}

fn retire_daemon_for_owner(owner: DaemonOwner, child: Option<&mut Child>, socket_path: &Path) {
    if owner == DaemonOwner::Shell {
        retire_daemon_on_shutdown(child, socket_path);
    }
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

/// Where a daemon keeps its state: beside its socket, as the daemon itself
/// derives it from `--socket-path`.
pub(crate) fn state_directory_of(socket_path: &Path) -> &Path {
    socket_path.parent().unwrap_or(socket_path)
}

fn spawn_daemon(arguments: Vec<String>, state_directory: &Path) -> Result<Child, ()> {
    let log = daemon_log::open_daemon_log(state_directory).ok();
    let mut command = daemon_command(&sidecar_path()?, arguments, log);
    // Retaining this handle distinguishes a slow startup from a dead child.
    // `Child` has no kill-on-drop behavior, so releasing it after matching
    // health still leaves the detached daemon running.
    command.spawn().map_err(|_| ())
}

impl DaemonCoordinator {
    /// The shell, not a hidden main window, owns its local daemon's lifetime.
    /// The exit callback is synchronous so shutdown has its bounded drain
    /// before Tauri takes the process away from the sidecar's supervisor watch.
    pub fn shutdown(&self, socket_path: &Path) {
        let mut state = match self.state.lock() {
            Ok(guard) => guard,
            Err(_) => return,
        };
        if state.shutdown_started {
            return;
        }
        state.shutdown_started = true;
        retire_daemon_for_owner(state.owner, state.spawned_child.as_mut(), socket_path);
        state.spawned_child = None;
    }

    pub fn ensure(
        &self,
        owner: DaemonOwner,
        socket_path: &Path,
        settings: &TendSettings,
        linux_runtime_path: &Path,
        linux_daemon_bundle_path: &Path,
        linux_artifact_descriptor_path: &Path,
    ) -> DaemonBootstrap {
        /* Held across the retirement too, which can take a couple of seconds.
        That is the point: two bootstraps racing here would otherwise both
        read the same mismatch and both signal the same pid, and the second
        one would be aiming at a number the kernel may already have given
        away. */
        let mut state = match self.state.lock() {
            Ok(guard) => guard,
            Err(_) => return DaemonBootstrap::unavailable(),
        };
        if state.shutdown_started {
            return DaemonBootstrap::unavailable();
        }
        state.owner = owner;
        let state_directory = state_directory_of(socket_path);
        /* A child that exited before it ever answered health is an exit too:
        a daemon that dies at boot every time would otherwise be started
        again on every bootstrap the renderer makes. */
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
                /* Only a matching build clears the bookkeeping. Clearing it on
                an adopted mismatch would make the very next ensure read a
                fresh mismatch and retire again, forever. */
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
                        // It would not go. Adopt it as every build before this
                        // one did, and let the renderer name the skew.
                        return DaemonBootstrap::joined();
                    }
                }
                if owner == DaemonOwner::LaunchAgent {
                    // Activation was already handed to launchd before ensure.
                    // A refused socket here is startup in flight; spawning a
                    // child from the shell would create a competing owner —
                    // and launchd's KeepAlive owns the respawn.
                    state.last_spawn_attempt = Some(Instant::now());
                    state.spawned_child = None;
                    return DaemonBootstrap::spawned();
                }
                /* Respawn policy: only an exit nobody asked for consults it.
                A first spawn, and a spawn after an upgrade retirement, is
                not a restart. */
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

    /// A person pressed Retry: whatever the daemon did lately is forgiven and
    /// the next ensure may spawn it again.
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
        BuildVerdict, DAEMON_PATH, EnsureAction, HEALTH_ISSUE_WIRE_MESSAGES, SocketProbe,
        daemon_arguments, daemon_command, ensure_action, probe_tend_health,
    };
    use crate::desktop::{settings::TendSettings, wire_vocabulary};

    /// The shell's copy of the daemon-status sentences must stay byte-identical
    /// to the TypeScript table that owns them. `include_str!` is what makes this
    /// a ratchet rather than a comment: editing `packages/protocol/src/wire-vocabulary.ts` forces
    /// this crate to rebuild, so the comparison cannot go stale.
    #[test]
    fn the_daemon_status_sentences_match_the_shared_wire_vocabulary() {
        let shared = wire_vocabulary::daemon_status_issue_wire_messages();
        let ours: Vec<(String, String)> = HEALTH_ISSUE_WIRE_MESSAGES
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

    /// The shell's own build id has to be the one the daemon stamps, or every
    /// verdict below is answered against the wrong number: pin it low and no
    /// daemon ever matches (the shell retires each one it starts); pin it high
    /// and the outdated daemon this whole ticket is about reads as current.
    #[test]
    fn the_shell_and_the_wire_agree_about_which_build_this_is() {
        assert_eq!(
            wire_vocabulary::tend_build_id(),
            env!("CARGO_PKG_VERSION"),
            "packages/protocol/src/wire-vocabulary.ts's TEND_BUILD_ID and native/tend-shell/Cargo.toml's version have \
             drifted. wire-contracts.test.ts pins TEND_BUILD_ID to tauri.conf.json and this pins \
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
            contexts_directory: directory.join("contexts").to_string_lossy().into_owned(),
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
        };

        let outcome = coordinator.ensure(
            super::DaemonOwner::LaunchAgent,
            &socket_path,
            &settings,
            Path::new("/runtime/bun.gz"),
            Path::new("/runtime/daemon.mjs"),
            Path::new("/runtime/artifact.json"),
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
            contexts_directory: directory.join("contexts").to_string_lossy().into_owned(),
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
        };

        let outcome = coordinator.ensure(
            super::DaemonOwner::Shell,
            &socket_path,
            &settings,
            Path::new("/runtime/bun.gz"),
            Path::new("/runtime/daemon.mjs"),
            Path::new("/runtime/artifact.json"),
        );

        assert_eq!(outcome.status, super::DaemonStatus::Unavailable);
        let state = coordinator.state.lock().expect("inspect coordinator state");
        assert_eq!(state.owner, super::DaemonOwner::Unknown);
        assert!(state.spawned_child.is_none());
        assert!(state.last_spawn_attempt.is_none());

        std::fs::remove_dir_all(directory).expect("remove shutdown fixture");
    }

    /// The respawn rule, driven through `ensure` itself: a confirmed daemon
    /// whose socket refuses is an exit nobody asked for. The first one is
    /// restarted (the spawn itself fails here — no sidecar sits beside the
    /// test binary — which is why the log line, not the status, proves the
    /// attempt); the second inside the window stays down with the crash
    /// issue, and stays down on later automatic bootstraps, until Retry.
    #[test]
    fn a_daemon_that_exits_twice_in_a_minute_stays_down_until_retry() {
        let directory = fixture_directory("respawn-policy");
        let socket_path = directory.join("tend.sock");
        let log_path = directory.join("daemon.log");
        let coordinator = super::DaemonCoordinator::default();
        let settings = TendSettings {
            appearance: Default::default(),
            contexts_directory: directory.join("contexts").to_string_lossy().into_owned(),
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
        };
        let ensure = || {
            coordinator.ensure(
                super::DaemonOwner::Shell,
                &socket_path,
                &settings,
                Path::new("/runtime/bun.gz"),
                Path::new("/runtime/daemon.mjs"),
                Path::new("/runtime/artifact.json"),
            )
        };
        let confirm = || {
            coordinator.state.lock().expect("coordinator state").confirmed = true;
        };

        // A first start is not a restart: nothing is noted in the log.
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

        // Automatic recovery keeps asking; the answer keeps being the reason.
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

    /// The upgrade, as a table. A daemon of another build is replaced once and
    /// then adopted — the second row is what keeps "replace the old daemon"
    /// from becoming "kill the daemon on every bootstrap forever", which is the
    /// failure this exchange is one flag away from at all times.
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
        // Inside the grace window the daemon answering may be the one we just
        // started or the one on its way out, and neither is worth a signal.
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
        // A matching build is joined whatever the bookkeeping says.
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

    /// An absent build id is legacy skew and remains valid; a present malformed
    /// build id is nonsense and fails identity validation. Rust's half of the
    /// shared verdict table ensures both languages make that distinction alike.
    /// Whichever gate a person runs,
    /// changing one implementation without the other goes red naming the
    /// language they did not touch.
    #[test]
    fn rust_returns_the_shared_tables_verdict_for_every_case() {
        for (value, accepted) in wire_vocabulary::build_identity_cases() {
            assert_eq!(
                super::is_build_identity(&value),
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
                super::is_artifact_generation(&value),
                accepted,
                "packages/protocol/src/build-identity-cases.json and the TypeScript/Rust artifact-generation decoders disagree about {value:?}"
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

    fn fixture_directory(name: &str) -> std::path::PathBuf {
        let directory =
            std::env::temp_dir().join(format!("tend-native-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).expect("create fixture directory");
        directory
    }

    /// A socket that answers exactly one health probe with `body`.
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

    /// The pid of a process that has run and been reaped: a number nothing is
    /// listening on, which `kill` answers `ESRCH` for.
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

    /// The verdict is computed against the build id the shell reads out of the
    /// TypeScript, so this fixture answers with whatever this build actually
    /// is rather than a literal that would go stale on the next bump.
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

        // Still a valid Tend identity — it joins — but a daemon too old to say
        // which Tend it is is the clearest case there is for replacing.
        assert_eq!(
            probe_a_daemon_answering(
                "verdict-unnamed",
                r#"{"protocolVersion":1,"daemonInstanceId":"daemon-1","status":"ready"}"#,
            ),
            SocketProbe::Connected(BuildVerdict::Mismatch),
        );
    }

    /// Every way a lock can fail to name a pid, proven end to end: with the
    /// socket absent, `retire_daemon` answers true the moment it signals
    /// anything at all, so a `false` here can only mean the document was
    /// refused before any signal left the process.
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

    /// `kill(0, …)` signals this process's whole group and `kill(-n, …)` signals
    /// another one — either would have Tend TERM the terminal that started it,
    /// and `kill(-1, …)` reaches every process the user owns. So this rule is
    /// pinned one layer below `retire_daemon`, where a regression cannot deliver
    /// the signal the test is checking for.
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

    /// A lock left behind by a daemon that is already gone: nothing to signal,
    /// nothing answering the socket, so the socket is free.
    #[test]
    fn a_lock_naming_a_dead_process_leaves_the_socket_free() {
        let directory = fixture_directory("retire-dead-pid");
        let socket_path = directory.join("tend.sock");
        write_daemon_lock(&socket_path, &owned_lock(reaped_pid()));

        assert!(super::retire_daemon(&socket_path));

        std::fs::remove_dir_all(directory).expect("remove retirement fixture");
    }

    /// The one test a fake cannot stand in for: a real process, a real signal.
    /// A mocked `kill` proves the call was made and nothing about it landing,
    /// and "the TERM landed" is the entire claim this ticket makes to whoever
    /// installs a new build.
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

    /// The adopt-as-today fallback. The socket, not the process table, is the
    /// verdict: something is still answering health there, so spawning a second
    /// daemon over it would be worse than living with the skew the renderer is
    /// already naming on screen.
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

    /// The shell's paths and supervisor pid are the daemon's entire local
    /// command line. A flag added here is a flag the daemon has to be taught
    /// to refuse or obey — the command line is a wire contract like any other.
    #[test]
    fn the_daemon_is_started_with_exactly_its_stable_paths() {
        let settings = TendSettings {
            appearance: Default::default(),
            contexts_directory: "/contexts".into(),
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
        };

        assert_eq!(
            daemon_arguments(
                Path::new("/runtime/tend.sock"),
                &settings,
                Path::new("/Applications/Tend.app/Contents/Resources/tend-bun-linux-x64.gz"),
                Path::new("/Applications/Tend.app/Contents/Resources/tend-daemon-linux-x64.mjs"),
                Path::new("/Applications/Tend.app/Contents/Resources/tend-linux-x64.artifact.json"),
                Some(4242),
            ),
            vec![
                "--socket-path",
                "/runtime/tend.sock",
                "--contexts-directory",
                "/contexts",
                "--linux-runtime-path",
                "/Applications/Tend.app/Contents/Resources/tend-bun-linux-x64.gz",
                "--linux-daemon-bundle-path",
                "/Applications/Tend.app/Contents/Resources/tend-daemon-linux-x64.mjs",
                "--linux-artifact-descriptor-path",
                "/Applications/Tend.app/Contents/Resources/tend-linux-x64.artifact.json",
                "--supervising-pid",
                "4242",
            ]
        );
    }

    /// A login agent outlives the shell that writes its plist, so a supervisor
    /// pid there would be a dead process number that shuts the daemon down at
    /// launch. The direct-spawn ratchet above owns the opposite contract.
    #[test]
    fn an_unsupervised_daemon_receives_no_shell_pid() {
        let settings = TendSettings {
            appearance: Default::default(),
            contexts_directory: "/contexts".into(),
            repository_path: None,
            context_order: Default::default(),
            board_enabled: None,
        };

        assert!(
            !daemon_arguments(
                Path::new("/runtime/tend.sock"),
                &settings,
                Path::new("/runtime/bun.gz"),
                Path::new("/runtime/daemon.mjs"),
                Path::new("/runtime/artifact.json"),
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
