// tend_transport.rs
//
// The single place that decides — and builds — *where* a tend command runs.
//
// Before this module every backend handler re-implemented the same branch:
//
//     if let Some(target) = ssh_target(request)? { /* build an ssh argv */ }
//     else { /* run the binary locally */ }
//
// plus its own private copies of `ssh_target`, `remote_state_dir`,
// `ssh_options`, `validate_ssh_option`, `validate_executable`, and
// `shell_quote`. That scattered the transport decision (and its security
// validation) across a dozen files.
//
// Here it lives once. A `Profile` is resolved from the request a single time
// (`resolve_profile`), and a `Transport` (`LocalTransport` or `SshTransport`)
// turns a transport-agnostic `ExecSpec` into the concrete OS command to spawn
// (`ExecPlan`). Handlers inject the transport and stop re-deriving it.
//
// SSH connections are multiplexed over ONE app-owned master per target
// (OpenSSH `ControlMaster`/`ControlPath`/`ControlPersist`): the master is
// opened when the user selects the profile, every later command rides the same
// socket (no re-auth), and the long-lived interactive session keeps it warm
// with `ServerAliveInterval`. `classify_ssh_error` turns the master's stderr
// into a clear, fail-fast reason (bad host key, auth, unreachable host).

use serde_json::{json, Value};

use crate::tend_util::{first_non_empty, has_parent_traversal};

/// OpenSSH options a request is allowed to pass through. Anything outside this
/// allowlist (and the app-owned `ControlMaster`/keepalive options we always
/// add) is rejected, so a malicious board echo cannot inject arbitrary ssh
/// behavior. Mirrors the old per-module `validate_ssh_option` allowlist.
const ALLOWED_SSH_OPTION_PREFIXES: &[&str] = &[
    "ConnectTimeout=",
    "ServerAliveInterval=",
    "ServerAliveCountMax=",
    "ExitOnForwardFailure=",
    "StrictHostKeyChecking=",
];

/// Keepalive + fail-fast tuning shared by the master and the interactive PTY,
/// so a dropped connection is noticed quickly instead of hanging a session.
const SERVER_ALIVE_INTERVAL: &str = "ServerAliveInterval=5";
const SERVER_ALIVE_COUNT_MAX: &str = "ServerAliveCountMax=3";
const CONNECT_TIMEOUT: &str = "ConnectTimeout=10";
/// Keep the master socket alive briefly after the last channel closes, so a
/// burst of board polls / file reads reuses one authenticated connection.
const CONTROL_PERSIST: &str = "ControlPersist=60";

#[derive(Debug, Clone, PartialEq)]
pub struct TransportError {
    pub code: String,
    pub message: String,
}

impl TransportError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

/// The resolved transport for a request. `Local` runs binaries directly on this
/// machine; `Ssh` runs them on a devbox over a multiplexed master connection.
#[derive(Debug, Clone, PartialEq)]
pub enum Profile {
    Local {
        /// Local contexts-state dir override (`stateDir`), when given.
        state_dir: Option<String>,
    },
    Ssh {
        target: String,
        /// Remote contexts-state dir (`PI_TEND_HOME` on the devbox).
        remote_state_dir: Option<String>,
        /// Allowlisted extra `-o` options (already validated).
        ssh_options: Vec<String>,
    },
}

impl Profile {
    pub fn is_remote(&self) -> bool {
        matches!(self, Profile::Ssh { .. })
    }
}

/// PATH a non-login ssh shell needs so user-installed binaries (`tend`,
/// `gh`, `git`, mux) resolve on the devbox — its profile is never sourced. The
/// safe-passthrough check in `build_remote_command` lets this flow through
/// unquoted so `$HOME`/`$PATH` expand remotely. Callers that target a
/// user-installed binary pass it as the first env entry via
/// `spec.env("PATH", REMOTE_USER_BIN_PATH)`.
pub const REMOTE_USER_BIN_PATH: &str = "$HOME/.local/bin:$PATH";

/// A transport-agnostic command: run `program args` (with `env`) in `cwd`.
/// `interactive` selects a PTY-bearing connection (`ssh -tt`) for long-lived
/// sessions vs. a plain one-shot (`ssh -T`).
#[derive(Debug, Clone, PartialEq)]
pub struct ExecSpec {
    pub program: String,
    pub args: Vec<String>,
    pub env: Vec<(String, String)>,
    pub cwd: Option<String>,
    pub interactive: bool,
}

impl ExecSpec {
    pub fn new(program: impl Into<String>, args: Vec<String>) -> Self {
        Self {
            program: program.into(),
            args,
            env: Vec::new(),
            cwd: None,
            interactive: false,
        }
    }

    pub fn env(mut self, key: impl Into<String>, value: impl Into<String>) -> Self {
        self.env.push((key.into(), value.into()));
        self
    }

    pub fn cwd(mut self, cwd: impl Into<String>) -> Self {
        self.cwd = Some(cwd.into());
        self
    }

    pub fn interactive(mut self, interactive: bool) -> Self {
        self.interactive = interactive;
        self
    }
}

/// The concrete OS command to spawn. For local this is the program itself with
/// process `env`/`cwd`; for ssh it is the `ssh` binary with the remote command
/// (and any env) folded into a single quoted argument, so `env`/`cwd` here are
/// empty/None and the caller spawns `ssh` from anywhere.
#[derive(Debug, Clone, PartialEq)]
pub struct ExecPlan {
    pub command: String,
    pub args: Vec<String>,
    pub env: Vec<(String, String)>,
    pub cwd: Option<String>,
}

/// Builds the concrete command for a logical `ExecSpec`. Implemented once per
/// profile kind; handlers depend on this trait, never on `if ssh`.
pub trait Transport {
    fn plan(&self, spec: &ExecSpec) -> Result<ExecPlan, TransportError>;
    fn is_remote(&self) -> bool;

    /// Argv that tears down this target's stale master (`ssh -O exit`), or `None`
    /// for a transport with no master to tear down (local). Used by the one-shot
    /// recovery wrapper (`run_recovered`) after a reconnectable failure.
    fn exit_argv(&self) -> Option<(String, Vec<String>)> {
        None
    }

    /// Argv that re-establishes this target's master (`ssh … target true`), or
    /// `None` for a transport with no master to re-establish (local). Used by the
    /// one-shot recovery wrapper (`run_recovered`) between teardown and retry.
    fn probe_argv(&self) -> Option<(String, Vec<String>)> {
        None
    }
}

/// Runs binaries directly on this machine.
pub struct LocalTransport;

impl Transport for LocalTransport {
    fn plan(&self, spec: &ExecSpec) -> Result<ExecPlan, TransportError> {
        validate_executable(&spec.program)?;
        Ok(ExecPlan {
            command: spec.program.clone(),
            args: spec.args.clone(),
            env: spec.env.clone(),
            cwd: spec.cwd.clone(),
        })
    }

    fn is_remote(&self) -> bool {
        false
    }
}

/// Runs binaries on a remote devbox over a multiplexed SSH master connection.
pub struct SshTransport {
    target: String,
    ssh_options: Vec<String>,
    ssh_command: String,
    control_path: String,
}

impl SshTransport {
    /// Build from a resolved profile. `ssh_command` is the `ssh` binary
    /// (overridable via `PI_TEND_SSH` for tests); `control_path` is the
    /// app-owned master socket all commands to this target share.
    pub fn new(
        target: String,
        ssh_options: Vec<String>,
        ssh_command: String,
        control_path: String,
    ) -> Self {
        Self {
            target,
            ssh_options,
            ssh_command,
            control_path,
        }
    }

    /// `-o` flags every ssh invocation to this target carries: reuse the master
    /// socket (creating it lazily if the app's hasn't opened yet), plus the
    /// shared keepalive/timeout tuning and the request's allowlisted options.
    fn shared_options(&self) -> Vec<String> {
        let mut options = vec![
            "-o".to_string(),
            format!("ControlPath={}", self.control_path),
            "-o".to_string(),
            "ControlMaster=auto".to_string(),
            "-o".to_string(),
            CONTROL_PERSIST.to_string(),
            "-o".to_string(),
            SERVER_ALIVE_INTERVAL.to_string(),
            "-o".to_string(),
            SERVER_ALIVE_COUNT_MAX.to_string(),
            "-o".to_string(),
            CONNECT_TIMEOUT.to_string(),
        ];
        for option in &self.ssh_options {
            options.push("-o".to_string());
            options.push(option.clone());
        }
        options
    }

    /// A cheap connectivity probe run when the user selects the profile: open
    /// (or reuse) the master and run `true` on the devbox. Exits 0 if the host
    /// is reachable and authenticated; otherwise its stderr feeds
    /// `classify_ssh_error` for a fail-fast, human-readable reason (#2). Because
    /// it goes through the same `ControlMaster=auto`/`ControlPersist` options, a
    /// successful probe leaves a warm master for the first real command.
    pub fn probe_command(&self) -> (String, Vec<String>) {
        let mut args = vec!["-T".to_string()];
        args.extend(self.shared_options());
        args.push(self.target.clone());
        args.push("true".to_string());
        (self.ssh_command.clone(), args)
    }

    /// Ask ssh whether the app-owned master for this target is alive
    /// (`ssh -O check`). Runs no remote command — it queries the control socket
    /// only. Exits 0 when the master is live, non-zero (with a "control socket"
    /// style stderr) when it is missing or half-dead. Uses the same master
    /// options/target as every other invocation so it inspects *our* socket.
    ///
    /// A health primitive kept alongside `exit_command`: the reconnect loop
    /// (`run_recovered`) recovers blindly (exit + probe + retry) rather than
    /// checking first, so this is currently exercised only by tests and reserved
    /// for callers that want to probe master liveness without side effects.
    #[allow(dead_code)]
    pub fn check_command(&self) -> (String, Vec<String>) {
        let mut args = self.shared_options();
        args.push("-O".to_string());
        args.push("check".to_string());
        args.push(self.target.clone());
        (self.ssh_command.clone(), args)
    }

    /// Best-effort teardown of a stale master (`ssh -O exit`): tells the running
    /// master to close and unlink its control socket so the next command opens a
    /// fresh connection instead of reusing a dead one. Runs no remote command.
    /// Callers treat a non-zero exit as harmless (there may be nothing to close).
    pub fn exit_command(&self) -> (String, Vec<String>) {
        let mut args = self.shared_options();
        args.push("-O".to_string());
        args.push("exit".to_string());
        args.push(self.target.clone());
        (self.ssh_command.clone(), args)
    }

}

impl Transport for SshTransport {
    fn plan(&self, spec: &ExecSpec) -> Result<ExecPlan, TransportError> {
        validate_executable(&spec.program)?;
        let remote_command = build_remote_command(spec)?;
        // `-tt` forces a PTY for the interactive session so the remote program
        // (a Pi TUI, a mux attach) sees a real terminal; `-T` disables it for
        // one-shots so their stdout is clean, capturable bytes.
        let tty_flag = if spec.interactive { "-tt" } else { "-T" };
        let mut args = vec![tty_flag.to_string()];
        args.extend(self.shared_options());
        args.push(self.target.clone());
        args.push(remote_command);
        Ok(ExecPlan {
            command: self.ssh_command.clone(),
            args,
            env: Vec::new(),
            cwd: None,
        })
    }

    fn is_remote(&self) -> bool {
        true
    }

    fn exit_argv(&self) -> Option<(String, Vec<String>)> {
        Some(self.exit_command())
    }

    fn probe_argv(&self) -> Option<(String, Vec<String>)> {
        Some(self.probe_command())
    }
}

/// Fold an `ExecSpec` into the single `sh -c`-style string ssh runs remotely:
/// `cd <cwd> && KEY=val … program arg …`, every part shell-quoted. A
/// non-interactive login shell over ssh does not load the user profile, so the
/// caller is expected to prepend any `PATH=…` it needs via `spec.env`.
fn build_remote_command(spec: &ExecSpec) -> Result<String, TransportError> {
    let mut pieces: Vec<String> = Vec::new();
    if let Some(cwd) = &spec.cwd {
        reject_control_chars(cwd, "cwd")?;
        pieces.push(format!("cd {}", shell_quote(cwd)));
    }
    let mut command = String::new();
    for (key, value) in &spec.env {
        reject_control_chars(key, "env key")?;
        reject_control_chars(value, "env value")?;
        // A leading `~` must be expanded by the REMOTE shell. If we passed it
        // quoted (`'~/.pi/tend'`) the shell would not tilde-expand it and the
        // value would be treated as a relative dir named `~`, resolved against the
        // ssh login cwd — e.g. PI_TEND_HOME=~/.pi/tend turning into
        // `<cwd>/~/.pi/tend`. Rewrite it to `$HOME/…` so it flows through the
        // unquoted passthrough below and expands to an absolute path.
        let value = expand_leading_tilde(value);
        // PATH-style values are intentionally passed unquoted when they look
        // like a safe assignment (e.g. PATH="$HOME/.local/bin:$PATH"); other
        // values are quoted. We quote the value but keep `$HOME`/`$PATH`
        // expansion by not quoting bare env-reference assignments.
        if is_safe_env_passthrough(&value) {
            command.push_str(&format!("{key}={value} "));
        } else {
            command.push_str(&format!("{key}={} ", shell_quote(&value)));
        }
    }
    command.push_str(&shell_quote(&spec.program));
    for arg in &spec.args {
        reject_control_chars(arg, "arg")?;
        command.push(' ');
        command.push_str(&shell_quote(arg));
    }
    pieces.push(command);
    Ok(pieces.join(" && "))
}

/// Rewrite a leading `~`/`~/` to `$HOME`/`$HOME/` so the remote shell expands it
/// to an absolute path. A bare `~` inside a quoted assignment is NOT tilde-expanded
/// by the shell and becomes a literal relative path component, so any remote value
/// derived from a `~`-relative state dir (e.g. `PI_TEND_HOME=~/.pi/tend`) must
/// be normalized here before it is inlined into the remote command.
fn expand_leading_tilde(value: &str) -> String {
    if value == "~" {
        "$HOME".to_string()
    } else if let Some(rest) = value.strip_prefix("~/") {
        format!("$HOME/{rest}")
    } else {
        value.to_string()
    }
}

/// True for env values we let the remote shell expand, e.g.
/// `"$HOME/.local/bin:$PATH"` — a constrained pattern of shell var refs and
/// path-safe characters, never spaces or command substitution.
fn is_safe_env_passthrough(value: &str) -> bool {
    !value.is_empty()
        && value.contains('$')
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "$_/:.\"{}".contains(c))
}

/// Resolve the request's transport once. Reads `sshTarget` (or the nested
/// `transport.target`), `remoteStateDir`/`stateDir`, and `sshOptions` (flat or
/// nested under `transport`), validating each. Anything without an ssh target
/// resolves to `Local` — the zero-config default.
pub fn resolve_profile(request: &Value) -> Result<Profile, TransportError> {
    match ssh_target(request)? {
        Some(target) => Ok(Profile::Ssh {
            target,
            remote_state_dir: remote_state_dir(request)?,
            ssh_options: ssh_options(request)?,
        }),
        None => Ok(Profile::Local {
            state_dir: optional_trimmed(request.get("stateDir")),
        }),
    }
}

/// Build the concrete transport object for a resolved profile. `ssh_command`
/// comes from `PI_TEND_SSH` (default `ssh`); the control-socket path is
/// derived from the target so all commands to it multiplex over one master.
pub fn transport_for(profile: &Profile) -> Result<Box<dyn Transport>, TransportError> {
    match profile {
        Profile::Local { .. } => Ok(Box::new(LocalTransport)),
        Profile::Ssh {
            target,
            ssh_options,
            ..
        } => {
            let ssh_command = ssh_command();
            validate_executable(&ssh_command)?;
            Ok(Box::new(SshTransport::new(
                target.clone(),
                ssh_options.clone(),
                ssh_command,
                control_path_for(target),
            )))
        }
    }
}

/// Output of running a probe command: success + captured stderr.
pub struct ProbeOutput {
    pub success: bool,
    pub stderr: String,
}

/// Runs the connectivity probe. Abstracted so tests can assert the argv and
/// inject success/failure without spawning ssh.
pub trait ProbeRunner {
    fn run(&mut self, command: &str, args: &[String]) -> Result<ProbeOutput, String>;
}

/// Real runner: spawn the probe and capture its status + stderr.
pub struct ProcessProbeRunner;

impl ProbeRunner for ProcessProbeRunner {
    fn run(&mut self, command: &str, args: &[String]) -> Result<ProbeOutput, String> {
        let output = std::process::Command::new(command)
            .args(args)
            .output()
            .map_err(|error| format!("could not run ssh probe: {error}"))?;
        Ok(ProbeOutput {
            success: output.status.success(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        })
    }
}

/// A concrete process to run (`command args…` with `env`) that the recovery
/// wrapper drives. The one-shot exec plan, the master teardown (`ssh -O exit`),
/// and the re-probe are all just `RunPlan`s, so the recovery loop treats them
/// uniformly. `env` is inlined into the remote command for the SSH path (so it's
/// empty there) and carries `PI_TEND_HOME` for a local one-shot; the ssh control
/// commands (exit/probe) carry no env.
#[derive(Debug, Clone, PartialEq)]
pub struct RunPlan {
    pub command: String,
    pub args: Vec<String>,
    pub env: Vec<(String, String)>,
}

impl RunPlan {
    pub fn new(command: impl Into<String>, args: Vec<String>) -> Self {
        Self {
            command: command.into(),
            args,
            env: Vec::new(),
        }
    }

    /// Attach process env (used for a *local* one-shot's `PI_TEND_HOME`).
    pub fn with_env(mut self, env: Vec<(String, String)>) -> Self {
        self.env = env;
        self
    }
}

/// The captured result of running a `RunPlan`: exit success plus stdout/stderr.
/// Carries stdout (unlike `ProbeOutput`) because a successful one-shot's stdout
/// is the payload the caller parses.
#[derive(Debug, Clone, PartialEq)]
pub struct RunOutput {
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
}

/// Runs a `RunPlan`. Abstracted so the recovery loop can be driven by a scripted
/// fake in tests without spawning ssh, and so both one-shot call sites share one
/// recovery implementation.
pub trait RecoveryRunner {
    fn run(&mut self, plan: &RunPlan) -> Result<RunOutput, String>;
}

/// Real runner: spawn the plan and capture status + stdout + stderr.
pub struct ProcessRecoveryRunner;

impl RecoveryRunner for ProcessRecoveryRunner {
    fn run(&mut self, plan: &RunPlan) -> Result<RunOutput, String> {
        let output = std::process::Command::new(&plan.command)
            .args(&plan.args)
            .envs(plan.env.iter().map(|(key, value)| (key, value)))
            .output()
            .map_err(|error| format!("could not run command: {error}"))?;
        Ok(RunOutput {
            success: output.status.success(),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        })
    }
}

/// How `run_recovered` can fail. Kept distinct so the two one-shot call sites
/// preserve today's error envelope: a `Spawn` failure (the process could not even
/// be launched) is reported under the caller's own code, exactly as before, while
/// a `Ssh` failure carries a classified reconnect code (`SSH_DISCONNECTED` etc.)
/// that must reach the renderer verbatim.
#[derive(Debug, Clone, PartialEq)]
pub enum RecoveryError {
    /// The runner could not launch the process; the caller maps this to its own
    /// code (`REMOTE_BOARD_FAILED`, `MONITOR_RUNTIME_FAILED`, …) as it did before.
    Spawn(String),
    /// A reconnectable ssh failure that recovery could not rescue; surface the
    /// classified `SSH_*` code and message as-is.
    Ssh(TransportError),
}

/// Run a one-shot exec plan with exactly one automatic recovery attempt when a
/// *reconnectable* ssh failure (a dropped master) is detected.
///
/// The happy path is one `runner.run(plan)`. Its result is returned as
/// `Ok(output)` in every case *except* a reconnectable ssh failure the wrapper
/// could not rescue — so a plain success, a `tend` business error, an
/// auth/host-key failure, and a local command all flow back to the caller as
/// `Ok(output)`, and the caller keeps formatting non-success output under its own
/// error code (today's shape; no regression for local/business errors).
///
/// Only when the failure classifies as reconnectable (`is_reconnectable`) *and*
/// the transport is remote does the wrapper act: it tears down the (stale) master
/// (`ssh -O exit`, best-effort), re-runs the connectivity probe to re-establish it
/// (bounded by `ConnectTimeout`), and — if the probe succeeds — runs the original
/// plan exactly once more. If the retry succeeds its output is returned as `Ok`.
/// If recovery cannot rescue it (probe fails, or the retry still drops) the
/// classified ssh error is returned as `Err(RecoveryError::Ssh)`, so a dropped
/// master surfaces to the renderer as `SSH_DISCONNECTED` / `SSH_UNREACHABLE` /
/// `SSH_CONNECT_FAILED` with the original failing stderr preserved in the message.
///
/// Recovery only fires when `exit_argv`/`probe_argv` are present (remote
/// transports); their absence is treated as "nothing to recover".
pub fn run_recovered(
    plan: &RunPlan,
    transport: &dyn Transport,
    runner: &mut dyn RecoveryRunner,
) -> Result<RunOutput, RecoveryError> {
    let output = runner.run(plan).map_err(RecoveryError::Spawn)?;
    if output.success {
        return Ok(output);
    }
    let classified = classify_ssh_error(&output.stderr);
    // Not a recoverable drop (auth/host-key/business error, or local): hand the
    // failing output back so the caller reports it under its own code, unchanged.
    if !transport.is_remote() || !is_reconnectable(&classified.code) {
        return Ok(output);
    }
    let (Some(exit), Some(probe)) = (transport.exit_argv(), transport.probe_argv()) else {
        return Ok(output);
    };
    // Preserve the original failing stderr in the surfaced message so logs/renderer
    // still see the concrete cause behind the reconnect.
    let disconnected = RecoveryError::Ssh(TransportError::new(
        &classified.code,
        format!("{} ({})", classified.message, output.stderr.trim()),
    ));
    // Best-effort teardown of the stale socket — a non-zero exit just means there
    // was nothing to close, so we ignore its result and re-probe regardless.
    let _ = runner.run(&RunPlan::new(exit.0, exit.1));
    let probe_output = runner
        .run(&RunPlan::new(probe.0, probe.1))
        .map_err(RecoveryError::Spawn)?;
    if !probe_output.success {
        return Err(RecoveryError::Ssh(classify_ssh_error(&probe_output.stderr)));
    }
    let retry = runner.run(plan).map_err(RecoveryError::Spawn)?;
    if retry.success {
        Ok(retry)
    } else if is_reconnectable(&classify_ssh_error(&retry.stderr).code) {
        // Still a disconnect after one clean retry — give up and surface it.
        Err(disconnected)
    } else {
        // The retry connected but the command failed for another reason: hand it
        // back so the caller reports it under its own code.
        Ok(retry)
    }
}

/// Verify a profile is usable, returning a UI-friendly status. Local is always
/// connected; SSH runs the probe and, on failure, maps stderr to a clear reason
/// (bad host key / auth / unreachable) via `classify_ssh_error`. The renderer
/// calls this when the user selects/adds a remote profile so problems surface at
/// selection time, not on the first board poll. A successful probe also warms
/// the master connection that every later command reuses.
pub fn connect_profile(
    request: &Value,
    runner: &mut impl ProbeRunner,
) -> Result<Value, TransportError> {
    let Profile::Ssh {
        target, ssh_options, ..
    } = resolve_profile(request)?
    else {
        return Ok(json!({ "connected": true, "kind": "local" }));
    };
    let ssh_binary = ssh_command();
    validate_executable(&ssh_binary)?;
    let ssh = SshTransport::new(
        target.clone(),
        ssh_options,
        ssh_binary,
        control_path_for(&target),
    );
    let (command, args) = ssh.probe_command();
    let output = runner
        .run(&command, &args)
        .map_err(|message| TransportError::new("SSH_PROBE_FAILED", message))?;
    if output.success {
        Ok(json!({ "connected": true, "kind": "ssh", "target": target }))
    } else {
        Err(classify_ssh_error(&output.stderr))
    }
}

/// The `ssh` binary to invoke (overridable for tests via `PI_TEND_SSH`).
pub fn ssh_command() -> String {
    std::env::var("PI_TEND_SSH")
        .unwrap_or_else(|_| "ssh".to_string())
        .trim()
        .to_string()
}

/// Where control sockets live. We deliberately avoid `std::env::temp_dir()`:
/// on macOS that's `$TMPDIR` (`/var/folders/…/T/`, ~49 chars), which alone eats
/// most of the `sun_path` budget (see `control_path_for`). Instead we root them
/// in a short, per-user directory:
///   * `$XDG_RUNTIME_DIR/pi-contexts-ssh` when set (Linux/systemd convention —
///     already per-user and short, e.g. `/run/user/1000`)
///   * otherwise `/tmp/pi-contexts-<user>` — short and local, namespaced per user
///     so two accounts on one host don't collide on a shared directory.
fn control_socket_dir() -> std::path::PathBuf {
    if let Some(xdg) = std::env::var_os("XDG_RUNTIME_DIR").filter(|v| !v.is_empty()) {
        return std::path::PathBuf::from(xdg).join("pi-contexts-ssh");
    }
    if cfg!(unix) {
        // Keep the user tag bounded and filename-safe (alnum, capped), falling
        // back to a hash of $HOME so the dir is still per-user when $USER is unset.
        let user: String = std::env::var("USER")
            .unwrap_or_default()
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .take(16)
            .collect();
        let tag = if user.is_empty() {
            short_hash(&std::env::var("HOME").unwrap_or_default())
        } else {
            user
        };
        return std::path::PathBuf::from("/tmp").join(format!("pi-contexts-{tag}"));
    }
    std::env::temp_dir().join("pi-contexts-ssh")
}

/// A stable, short control-socket path for a target. A Unix domain socket path
/// can't exceed `sun_path` (104 bytes on macOS, 108 on Linux), and ssh binds the
/// master atomically at `<path>.XXXXXXXXXXXXXXXX` — a ~17-char temp suffix — so
/// the real budget is the cap *minus that suffix*. We hash the target into a
/// short filename and root it in a short per-user dir (`control_socket_dir`) so
/// even a long target/hostname stays well under the limit.
pub fn control_path_for(target: &str) -> String {
    let dir = control_socket_dir();
    let _ = std::fs::create_dir_all(&dir);
    #[cfg(unix)]
    {
        // 0700: the socket dir is per-user; under shared /tmp this keeps other
        // accounts out (ssh also refuses control sockets in world-writable dirs).
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
    }
    let path = dir
        .join(format!("cm-{}.sock", short_hash(target)))
        .to_string_lossy()
        .to_string();
    // Catch a regression here (e.g. a longer base dir) loudly in dev/tests rather
    // than as ssh's cryptic "too long for Unix domain socket" at connect time.
    // 104 is the conservative (macOS) cap; 18 covers ssh's bind-time suffix + slack.
    debug_assert!(
        path.len() + 18 <= 104,
        "control socket path is {} chars, too long for sun_path: {path}",
        path.len()
    );
    path
}

/// Map an ssh failure's stderr to a clear, fail-fast reason. Used when opening
/// the master on profile select (finding #2) so the user sees "host key
/// changed" / "authentication failed" instead of a cryptic exit, and by
/// command execution when a connection drops mid-flight.
///
/// Ordering matters: auth/host-key/unknown-host are checked *before* the
/// disconnect and unreachable buckets, because a dead-master stderr can also
/// mention e.g. "permission denied" and those failures are not fixable by a
/// blind retry — we must not misclassify them as reconnectable. The connect-time
/// unreachable phrases ("connection timed out") are matched before the broader
/// `SSH_DISCONNECTED` patterns ("timed out") so an initial-connect timeout keeps
/// its own message; both are reconnectable, so this only affects wording.
pub fn classify_ssh_error(stderr: &str) -> TransportError {
    let lower = stderr.to_lowercase();
    if lower.contains("host key verification failed") || lower.contains("remote host identification has changed") {
        return TransportError::new(
            "SSH_HOST_KEY",
            "SSH host key verification failed. Connect to this host once manually (ssh <host>) to trust or update its key, then retry.",
        );
    }
    if lower.contains("permission denied") || lower.contains("authentication failed") {
        return TransportError::new(
            "SSH_AUTH",
            "SSH authentication failed for this host. Check your key/agent and that the account has access.",
        );
    }
    if lower.contains("could not resolve hostname") || lower.contains("name or service not known") {
        return TransportError::new(
            "SSH_UNKNOWN_HOST",
            "Could not resolve the SSH host. Check the target or your ~/.ssh/config alias.",
        );
    }
    if lower.contains("connection refused")
        || lower.contains("connection timed out")
        || lower.contains("operation timed out")
        || lower.contains("no route to host")
    {
        return TransportError::new(
            "SSH_UNREACHABLE",
            "Could not reach the SSH host (connection refused or timed out).",
        );
    }
    // A previously-live master died mid-flight (network drop, laptop sleep): the
    // multiplexed control socket is stale, so the next one-shot fails with a mux
    // or transport-level error rather than an auth/connect error. Classify these
    // as a reconnectable disconnect so the recovery wrapper can tear down the
    // stale socket and re-probe (see `run_recovered` / `is_reconnectable`).
    if lower.contains("mux_client")
        || lower.contains("control socket")
        || lower.contains("controlsocket")
        || lower.contains("broken pipe")
        || lower.contains("connection reset")
        || lower.contains("timed out")
        || lower.contains("connection closed by remote host")
    {
        return TransportError::new("SSH_DISCONNECTED", "Remote connection lost.");
    }
    let detail = first_non_empty(&[stderr.trim()]).unwrap_or("ssh connection failed");
    TransportError::new("SSH_CONNECT_FAILED", detail)
}

/// True when a classified ssh failure can plausibly be fixed by tearing down the
/// stale master and re-probing once: a dropped master (`SSH_DISCONNECTED`), an
/// unreachable host that may have just come back (`SSH_UNREACHABLE`), or a
/// generic connect failure (`SSH_CONNECT_FAILED`). Auth/host-key/unknown-host are
/// deliberately excluded — a retry can't fix them and hammering the host is
/// harmful.
pub fn is_reconnectable(code: &str) -> bool {
    matches!(
        code,
        "SSH_DISCONNECTED" | "SSH_UNREACHABLE" | "SSH_CONNECT_FAILED"
    )
}

// --- shared validation + quoting (was duplicated across every module) -------

/// Validate an `sshTarget`: a plain host or `user@host`, never an option flag.
fn ssh_target(request: &Value) -> Result<Option<String>, TransportError> {
    let target = request
        .get("sshTarget")
        .and_then(Value::as_str)
        .or_else(|| {
            request
                .get("transport")
                .and_then(|transport| transport.get("target"))
                .and_then(Value::as_str)
        })
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let Some(target) = target else {
        return Ok(None);
    };
    if target.starts_with('-') || target.contains('\n') || target.contains('\r') {
        return Err(TransportError::new(
            "INVALID_SSH_TARGET",
            "sshTarget must be a plain host or user@host",
        ));
    }
    Ok(Some(target.to_string()))
}

/// Resolve the remote contexts-state dir from `remoteStateDir` (falling back to
/// `stateDir`), rejecting newlines and parent traversal.
fn remote_state_dir(request: &Value) -> Result<Option<String>, TransportError> {
    // Deliberately NO fallback to `stateDir`: that field is the LOCAL machine's
    // resolved dir, and shipping it as the remote PI_TEND_HOME makes the devbox
    // mkdir a foreign path (/Users/... on Linux → EACCES). Absent remoteStateDir
    // means the devbox's own ~/.pi/tend default.
    let raw = request
        .get("remoteStateDir")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let Some(raw) = raw else {
        return Ok(None);
    };
    if raw.contains('\n') || raw.contains('\r') {
        return Err(TransportError::new(
            "INVALID_REMOTE_STATE_DIR",
            "remoteStateDir cannot contain newlines",
        ));
    }
    if has_parent_traversal(raw) {
        return Err(TransportError::new(
            "REMOTE_STATE_DIR_ESCAPE",
            "remoteStateDir must not contain parent traversal",
        ));
    }
    Ok(Some(raw.to_string()))
}

/// Read + validate `sshOptions` (flat, or nested under `transport`). This is
/// the consistency fix (finding #3): one reader both shapes feed into. Public so
/// the session-aware modules (file/upload) that resolve their own target can
/// still reuse the one allowlisted option parser.
pub fn ssh_options(request: &Value) -> Result<Vec<String>, TransportError> {
    let options = request
        .get("sshOptions")
        .and_then(Value::as_array)
        .or_else(|| {
            request
                .get("transport")
                .and_then(|transport| transport.get("sshOptions"))
                .and_then(Value::as_array)
        });
    let Some(options) = options else {
        return Ok(Vec::new());
    };
    let mut result = Vec::with_capacity(options.len());
    for option in options {
        let option = option.as_str().ok_or_else(|| {
            TransportError::new("INVALID_SSH_OPTION", "sshOptions must be strings")
        })?;
        validate_ssh_option(option)?;
        result.push(option.to_string());
    }
    Ok(result)
}

fn validate_ssh_option(value: &str) -> Result<(), TransportError> {
    if value.trim().is_empty()
        || value.starts_with('-')
        || value.contains('\n')
        || value.contains('\r')
    {
        return Err(TransportError::new(
            "INVALID_SSH_OPTION",
            "sshOptions entries must be OpenSSH option assignments",
        ));
    }
    if !ALLOWED_SSH_OPTION_PREFIXES
        .iter()
        .any(|prefix| value.starts_with(prefix))
    {
        return Err(TransportError::new(
            "INVALID_SSH_OPTION",
            format!(
                "sshOptions entry {value:?} is not in the allowlist ({})",
                ALLOWED_SSH_OPTION_PREFIXES.join(", ")
            ),
        ));
    }
    Ok(())
}

pub fn validate_executable(value: &str) -> Result<(), TransportError> {
    if value.is_empty() || value.starts_with('-') || value.contains('\n') || value.contains('\r') {
        return Err(TransportError::new(
            "INVALID_EXECUTABLE",
            "executable override must be a plain executable path or name",
        ));
    }
    Ok(())
}

/// POSIX single-quote a value for safe interpolation into a remote shell line.
pub fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

/// Quote each token and join with spaces — a single shell-command string safe
/// to hand to `tmux new-session [shell-command]` or `sh -c`.
pub fn shell_join(tokens: &[String]) -> String {
    tokens
        .iter()
        .map(|token| shell_quote(token))
        .collect::<Vec<_>>()
        .join(" ")
}

fn reject_control_chars(value: &str, field: &str) -> Result<(), TransportError> {
    if value.contains('\n') || value.contains('\r') {
        return Err(TransportError::new(
            "INVALID_COMMAND",
            format!("{field} cannot contain newlines"),
        ));
    }
    Ok(())
}

fn optional_trimmed(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
}

/// FNV-1a, hex — a short, stable filename component for the control socket.
fn short_hash(value: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in value.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn resolves_local_profile_by_default() {
        assert_eq!(
            resolve_profile(&json!({})).unwrap(),
            Profile::Local { state_dir: None }
        );
        assert_eq!(
            resolve_profile(&json!({ "stateDir": "/srv/contexts" })).unwrap(),
            Profile::Local {
                state_dir: Some("/srv/contexts".to_string())
            }
        );
    }

    #[test]
    fn resolves_ssh_profile_from_flat_and_nested_shapes() {
        let flat = resolve_profile(&json!({
            "sshTarget": "devbox",
            "remoteStateDir": "~/.pi/tend",
            "sshOptions": ["ConnectTimeout=10"],
        }))
        .unwrap();
        assert_eq!(
            flat,
            Profile::Ssh {
                target: "devbox".to_string(),
                remote_state_dir: Some("~/.pi/tend".to_string()),
                ssh_options: vec!["ConnectTimeout=10".to_string()],
            }
        );

        // The nested `transport` echo (board state) resolves identically — the
        // consistency fix: sshOptions are read from either shape.
        let nested = resolve_profile(&json!({
            "transport": {
                "kind": "ssh",
                "target": "devbox",
                "sshOptions": ["ServerAliveInterval=5"],
            }
        }))
        .unwrap();
        assert_eq!(
            nested,
            Profile::Ssh {
                target: "devbox".to_string(),
                remote_state_dir: None,
                ssh_options: vec!["ServerAliveInterval=5".to_string()],
            }
        );
    }

    #[test]
    fn rejects_unsafe_targets_options_and_state_dirs() {
        assert_eq!(
            resolve_profile(&json!({ "sshTarget": "-oProxyCommand=evil" }))
                .unwrap_err()
                .code,
            "INVALID_SSH_TARGET"
        );
        assert_eq!(
            resolve_profile(&json!({ "sshTarget": "devbox", "sshOptions": ["LocalForward=1"] }))
                .unwrap_err()
                .code,
            "INVALID_SSH_OPTION"
        );
        assert_eq!(
            resolve_profile(&json!({ "sshTarget": "devbox", "remoteStateDir": "../etc" }))
                .unwrap_err()
                .code,
            "REMOTE_STATE_DIR_ESCAPE"
        );
    }

    #[test]
    fn local_plan_runs_program_directly() {
        let plan = LocalTransport
            .plan(
                &ExecSpec::new("tend", vec!["board".into(), "--json".into()])
                    .env("PI_TEND_HOME", "/srv/contexts")
                    .cwd("/work"),
            )
            .unwrap();
        assert_eq!(plan.command, "tend");
        assert_eq!(plan.args, vec!["board", "--json"]);
        assert_eq!(plan.env, vec![("PI_TEND_HOME".to_string(), "/srv/contexts".to_string())]);
        assert_eq!(plan.cwd.as_deref(), Some("/work"));
    }

    #[test]
    fn ssh_plan_wraps_command_with_master_keepalive_and_tty() {
        let transport = SshTransport::new(
            "devbox".to_string(),
            vec!["StrictHostKeyChecking=accept-new".to_string()],
            "ssh".to_string(),
            "/tmp/cm.sock".to_string(),
        );

        // One-shot: -T, control-socket reuse, keepalive, allowlisted option.
        let one_shot = transport
            .plan(
                &ExecSpec::new("tend", vec!["board".into(), "--json".into()])
                    .env("PI_TEND_HOME", "~/.pi/tend")
                    .cwd("/work"),
            )
            .unwrap();
        assert_eq!(one_shot.command, "ssh");
        let joined = one_shot.args.join(" ");
        assert!(joined.contains("-T"), "one-shot uses -T: {joined}");
        assert!(joined.contains("ControlPath=/tmp/cm.sock"));
        assert!(joined.contains("ControlMaster=auto"));
        assert!(joined.contains("ControlPersist=60"));
        assert!(joined.contains("ServerAliveInterval=5"));
        assert!(joined.contains("StrictHostKeyChecking=accept-new"));
        // Target then the single remote-command argument come last.
        assert_eq!(one_shot.args[one_shot.args.len() - 2], "devbox");
        let remote = one_shot.args.last().unwrap();
        assert!(remote.starts_with("cd '/work' && PI_TEND_HOME="));
        assert!(remote.contains("'tend' 'board' '--json'"));
        assert!(remote.ends_with("'--json'"));
        // env is inlined into the remote string, not the process env.
        assert!(one_shot.env.is_empty());

        // Interactive: -tt for a real PTY (the long-lived Pi/mux session).
        let interactive = transport
            .plan(&ExecSpec::new("pi", vec!["--session".into()]).interactive(true))
            .unwrap();
        assert!(interactive.args.join(" ").contains("-tt"));
    }

    #[test]
    fn remote_env_leading_tilde_expands_to_home_unquoted() {
        // A `~`-relative remote state dir must reach the remote shell as $HOME so it
        // resolves to an absolute path. Quoted (`'~/.pi/tend'`) it would be a
        // literal relative dir and the remote `tend` CLI would mkdir it under the
        // ssh login cwd — the REMOTE_BOARD_FAILED / EACCES `<cwd>/~/.pi/...` bug.
        let transport = SshTransport::new(
            "devbox".to_string(),
            Vec::new(),
            "ssh".to_string(),
            "/tmp/cm.sock".to_string(),
        );
        let plan = transport
            .plan(
                &ExecSpec::new("tend", vec!["board".into(), "--json".into()])
                    .env("PI_TEND_HOME", "~/.pi/tend"),
            )
            .unwrap();
        let remote = plan.args.last().unwrap();
        assert!(
            remote.contains("PI_TEND_HOME=$HOME/.pi/tend "),
            "tilde must expand to an unquoted $HOME path; got: {remote}"
        );
        assert!(
            !remote.contains("PI_TEND_HOME='~"),
            "tilde must not be passed quoted/literal; got: {remote}"
        );
    }

    #[test]
    fn probe_command_uses_master_options_target_and_true() {
        let transport = SshTransport::new(
            "devbox".to_string(),
            Vec::new(),
            "ssh".to_string(),
            "/tmp/cm.sock".to_string(),
        );
        let (cmd, args) = transport.probe_command();
        assert_eq!(cmd, "ssh");
        assert_eq!(args[0], "-T");
        assert!(args.iter().any(|a| a == "ControlPath=/tmp/cm.sock"));
        assert!(args.iter().any(|a| a == "ControlMaster=auto"));
        assert_eq!(args[args.len() - 2], "devbox");
        assert_eq!(args.last().unwrap(), "true");
    }

    #[test]
    fn check_and_exit_commands_query_our_master_with_no_remote_command() {
        let transport = SshTransport::new(
            "devbox".to_string(),
            Vec::new(),
            "ssh".to_string(),
            "/tmp/cm.sock".to_string(),
        );

        // `-O check`: same master options + target, `-O check` last, no remote cmd.
        let (cmd, args) = transport.check_command();
        assert_eq!(cmd, "ssh");
        assert!(args.iter().any(|a| a == "ControlPath=/tmp/cm.sock"));
        assert!(args.iter().any(|a| a == "ControlMaster=auto"));
        assert_eq!(args[args.len() - 3], "-O");
        assert_eq!(args[args.len() - 2], "check");
        assert_eq!(args.last().unwrap(), "devbox");

        // `-O exit`: identical shape but the `exit` control command.
        let (cmd, args) = transport.exit_command();
        assert_eq!(cmd, "ssh");
        assert!(args.iter().any(|a| a == "ControlPath=/tmp/cm.sock"));
        assert_eq!(args[args.len() - 3], "-O");
        assert_eq!(args[args.len() - 2], "exit");
        assert_eq!(args.last().unwrap(), "devbox");

        // The trait surface used by the recovery wrapper mirrors these.
        assert_eq!(transport.exit_argv(), Some(transport.exit_command()));
        assert_eq!(transport.probe_argv(), Some(transport.probe_command()));
        assert_eq!(LocalTransport.exit_argv(), None);
        assert_eq!(LocalTransport.probe_argv(), None);
    }

    #[test]
    fn control_path_stays_within_sun_path_budget() {
        // A pathological target must still produce a socket path that, once ssh
        // appends its ~17-char bind-time suffix, fits the sun_path cap (104 on
        // macOS). Regression guard for "too long for Unix domain socket".
        let target = "averylongusername@a-really-long-remote-hostname.internal.corp.example.com:2222";
        let path = control_path_for(target);
        assert!(
            path.len() + 18 <= 104,
            "control socket path is {} chars, too long for sun_path: {path}",
            path.len()
        );
        assert!(path.contains("cm-"), "expected hashed leaf: {path}");
        assert!(path.ends_with(".sock"), "expected .sock leaf: {path}");
        // Stable: same target -> same path (so -O check / -O exit find the master).
        assert_eq!(path, control_path_for(target));
    }

    #[test]
    fn classifies_ssh_errors_into_actionable_reasons() {
        assert_eq!(
            classify_ssh_error("Host key verification failed.").code,
            "SSH_HOST_KEY"
        );
        assert_eq!(
            classify_ssh_error("brian@devbox: Permission denied (publickey).").code,
            "SSH_AUTH"
        );
        assert_eq!(
            classify_ssh_error("ssh: Could not resolve hostname devbox").code,
            "SSH_UNKNOWN_HOST"
        );
        assert_eq!(
            classify_ssh_error("connect to host devbox port 22: Connection refused").code,
            "SSH_UNREACHABLE"
        );
        assert_eq!(classify_ssh_error("weird boom").code, "SSH_CONNECT_FAILED");
    }

    #[test]
    fn classifies_dead_master_stderr_as_reconnectable_disconnect() {
        for stderr in [
            "mux_client_request_session: session open refused by peer",
            "Control socket connect(/tmp/cm.sock): No such file or directory",
            "ControlSocket /tmp/cm.sock already exists, disabling multiplexing",
            "client_loop: send disconnect: Broken pipe",
            "Connection reset by peer",
            "client_loop: timed out waiting for reply",
            "Connection closed by remote host",
        ] {
            let error = classify_ssh_error(stderr);
            assert_eq!(
                error.code, "SSH_DISCONNECTED",
                "expected SSH_DISCONNECTED for stderr: {stderr}"
            );
            assert_eq!(error.message, "Remote connection lost.");
        }

        // Auth/host-key still win even when a disconnect phrase co-occurs — a blind
        // retry must never be attempted for those.
        assert_eq!(
            classify_ssh_error("Permission denied (publickey). Connection closed by remote host").code,
            "SSH_AUTH"
        );
        assert_eq!(
            classify_ssh_error(
                "Host key verification failed. client_loop: send disconnect: Broken pipe"
            )
            .code,
            "SSH_HOST_KEY"
        );
        // A connect-time timeout keeps its own unreachable message.
        assert_eq!(
            classify_ssh_error("ssh: connect to host devbox port 22: Connection timed out").code,
            "SSH_UNREACHABLE"
        );
    }

    #[test]
    fn is_reconnectable_only_for_transient_transport_failures() {
        assert!(is_reconnectable("SSH_DISCONNECTED"));
        assert!(is_reconnectable("SSH_UNREACHABLE"));
        assert!(is_reconnectable("SSH_CONNECT_FAILED"));
        // Retrying can't fix these, and hammering the host is harmful.
        assert!(!is_reconnectable("SSH_AUTH"));
        assert!(!is_reconnectable("SSH_HOST_KEY"));
        assert!(!is_reconnectable("SSH_UNKNOWN_HOST"));
        assert!(!is_reconnectable("REMOTE_BOARD_FAILED"));
        assert!(!is_reconnectable(""));
    }

    struct FakeProbe {
        success: bool,
        stderr: String,
        seen: Vec<(String, Vec<String>)>,
    }

    impl ProbeRunner for FakeProbe {
        fn run(&mut self, command: &str, args: &[String]) -> Result<ProbeOutput, String> {
            self.seen.push((command.to_string(), args.to_vec()));
            Ok(ProbeOutput {
                success: self.success,
                stderr: self.stderr.clone(),
            })
        }
    }

    #[test]
    fn connect_local_profile_is_always_connected_without_probing() {
        let mut probe = FakeProbe { success: false, stderr: String::new(), seen: Vec::new() };
        let status = connect_profile(&json!({}), &mut probe).unwrap();
        assert_eq!(status["connected"], true);
        assert_eq!(status["kind"], "local");
        assert!(probe.seen.is_empty(), "local must not run an ssh probe");
    }

    #[test]
    fn connect_ssh_profile_probes_with_master_options_and_true() {
        let mut probe = FakeProbe { success: true, stderr: String::new(), seen: Vec::new() };
        let status = connect_profile(
            &json!({ "sshTarget": "devbox", "sshOptions": ["ConnectTimeout=5"] }),
            &mut probe,
        )
        .unwrap();
        assert_eq!(status["connected"], true);
        assert_eq!(status["target"], "devbox");
        let (command, args) = &probe.seen[0];
        assert_eq!(command, "ssh");
        assert!(args.iter().any(|a| a.contains("ControlPath=")));
        assert!(args.iter().any(|a| a == "ConnectTimeout=5"));
        assert_eq!(args[args.len() - 2], "devbox");
        assert_eq!(args.last().unwrap(), "true");
    }

    #[test]
    fn connect_ssh_failure_is_classified_for_the_user() {
        let mut probe = FakeProbe {
            success: false,
            stderr: "Host key verification failed.".to_string(),
            seen: Vec::new(),
        };
        let error = connect_profile(&json!({ "sshTarget": "devbox" }), &mut probe).unwrap_err();
        assert_eq!(error.code, "SSH_HOST_KEY");
    }

    #[test]
    fn safe_env_passthrough_only_for_var_references() {
        assert!(is_safe_env_passthrough("$HOME/.local/bin:$PATH"));
        assert!(!is_safe_env_passthrough("/plain/path"));
        assert!(!is_safe_env_passthrough("$(rm -rf /)"));
        assert!(!is_safe_env_passthrough("a b"));
    }

    /// A `RecoveryRunner` that returns a queued sequence of outputs (one per call)
    /// and records the plans it saw, so `run_recovered`'s ordering and retry count
    /// can be asserted without spawning ssh.
    struct ScriptedRunner {
        outputs: std::collections::VecDeque<RunOutput>,
        seen: Vec<RunPlan>,
    }

    impl ScriptedRunner {
        fn new(outputs: Vec<RunOutput>) -> Self {
            Self {
                outputs: outputs.into(),
                seen: Vec::new(),
            }
        }
    }

    impl RecoveryRunner for ScriptedRunner {
        fn run(&mut self, plan: &RunPlan) -> Result<RunOutput, String> {
            self.seen.push(plan.clone());
            Ok(self
                .outputs
                .pop_front()
                .expect("scripted runner ran out of outputs"))
        }
    }

    fn ok_output(stdout: &str) -> RunOutput {
        RunOutput {
            success: true,
            stdout: stdout.to_string(),
            stderr: String::new(),
        }
    }

    fn fail_output(stderr: &str) -> RunOutput {
        RunOutput {
            success: false,
            stdout: String::new(),
            stderr: stderr.to_string(),
        }
    }

    fn remote_transport() -> SshTransport {
        SshTransport::new(
            "devbox".to_string(),
            Vec::new(),
            "ssh".to_string(),
            "/tmp/cm.sock".to_string(),
        )
    }

    fn board_plan() -> RunPlan {
        RunPlan::new("ssh", vec!["-T".to_string(), "devbox".to_string(), "tend board".to_string()])
    }

    #[test]
    fn run_recovered_does_not_retry_auth_failures() {
        // (a) A non-reconnectable failure (auth) runs the plan exactly once and
        // hands the failing output straight back — no teardown, probe, or retry.
        let transport = remote_transport();
        let mut runner =
            ScriptedRunner::new(vec![fail_output("Permission denied (publickey).")]);
        let plan = board_plan();

        let output = run_recovered(&plan, &transport, &mut runner).expect("returns Ok output");
        assert!(!output.success);
        assert_eq!(runner.seen, vec![plan], "auth failure must not attempt recovery");
    }

    #[test]
    fn run_recovered_reconnects_once_on_dropped_master_then_succeeds() {
        // (b) A dropped-master failure triggers exactly [exit, probe, original] and
        // then succeeds on the single retry.
        let transport = remote_transport();
        let mut runner = ScriptedRunner::new(vec![
            fail_output("mux_client_request_session: session open refused by peer"),
            ok_output(""),         // exit (teardown) — best-effort
            ok_output(""),         // probe — master re-established
            ok_output("{\"ok\":true}"), // retry — success
        ]);
        let plan = board_plan();

        let output = run_recovered(&plan, &transport, &mut runner).expect("retry succeeds");
        assert!(output.success);
        assert_eq!(output.stdout, "{\"ok\":true}");
        assert_eq!(runner.seen.len(), 4, "exactly one exit + probe + retry");
        assert_eq!(runner.seen[0], plan);
        assert_eq!(runner.seen[1], RunPlan::new(transport.exit_command().0, transport.exit_command().1));
        assert_eq!(runner.seen[2], RunPlan::new(transport.probe_command().0, transport.probe_command().1));
        assert_eq!(runner.seen[3], plan, "retry re-runs the original plan verbatim");
    }

    #[test]
    fn run_recovered_short_circuits_when_reprobe_fails() {
        // (c) If the re-probe cannot re-establish the master, give up with the
        // probe's classified code — never run the retry.
        let transport = remote_transport();
        let mut runner = ScriptedRunner::new(vec![
            fail_output("client_loop: send disconnect: Broken pipe"),
            ok_output(""), // exit
            fail_output("connect to host devbox port 22: Connection refused"), // probe fails
        ]);
        let plan = board_plan();

        let error = run_recovered(&plan, &transport, &mut runner).expect_err("probe failure surfaces");
        match error {
            RecoveryError::Ssh(err) => assert_eq!(err.code, "SSH_UNREACHABLE"),
            other => panic!("expected classified Ssh error, got {other:?}"),
        }
        assert_eq!(runner.seen.len(), 3, "stops after the failed probe, no retry");
    }

    #[test]
    fn run_recovered_returns_ok_when_retry_succeeds_and_surfaces_still_dropped() {
        // (d) A clean retry success returns Ok; and if the retry still drops, the
        // classified SSH_DISCONNECTED reaches the caller with the original stderr.
        let transport = remote_transport();

        // Retry succeeds -> Ok.
        let mut ok_runner = ScriptedRunner::new(vec![
            fail_output("Connection reset by peer"),
            ok_output(""),          // exit
            ok_output(""),          // probe
            ok_output("done"),      // retry succeeds
        ]);
        let ok = run_recovered(&board_plan(), &transport, &mut ok_runner).expect("retry ok");
        assert!(ok.success);
        assert_eq!(ok.stdout, "done");

        // Retry still drops -> Err(Ssh) with SSH_DISCONNECTED and original stderr.
        let mut drop_runner = ScriptedRunner::new(vec![
            fail_output("mux_client_request_session: session open refused"),
            ok_output(""),          // exit
            ok_output(""),          // probe
            fail_output("mux_client_request_session: session open refused again"), // retry drops
        ]);
        let error = run_recovered(&board_plan(), &transport, &mut drop_runner)
            .expect_err("still-dropped surfaces");
        match error {
            RecoveryError::Ssh(err) => {
                assert_eq!(err.code, "SSH_DISCONNECTED");
                // Original failing stderr is preserved in the surfaced message.
                assert!(
                    err.message.contains("session open refused"),
                    "original stderr must be preserved: {}",
                    err.message
                );
            }
            other => panic!("expected classified Ssh error, got {other:?}"),
        }
    }

    #[test]
    fn run_recovered_never_recovers_a_local_transport() {
        // Local has no master to recover: even a disconnect-looking stderr just
        // hands the failing output back (the caller reports its own code).
        let mut runner = ScriptedRunner::new(vec![fail_output("Broken pipe")]);
        let plan = RunPlan::new("tend", vec!["move".to_string()])
            .with_env(vec![("PI_TEND_HOME".to_string(), "/srv".to_string())]);

        let output = run_recovered(&plan, &LocalTransport, &mut runner).expect("returns Ok output");
        assert!(!output.success);
        assert_eq!(runner.seen, vec![plan], "local runs once, no recovery");
    }
}
