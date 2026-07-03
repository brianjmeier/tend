use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};

use crate::tend_extension::{
    ensure_extension, resolve_paths, LocalExtensionWriter, ProcessExtensionRunner,
    RemoteExtensionWriter,
};
use crate::tend_mux::resolve_mux;
use crate::tend_transport::{
    resolve_profile, transport_for, ExecPlan, ExecSpec, Profile, Transport, TransportError,
    REMOTE_USER_BIN_PATH,
};
use crate::tend_util::string_field;

pub const TEND_TERMINAL_OUTPUT: &str = "tend:session-terminal-output";
const MAX_TERMINAL_HISTORY_BYTES: usize = 512 * 1024;
const DEFAULT_COLS: u16 = 100;
const DEFAULT_ROWS: u16 = 28;
// Sessions render in an xterm.js terminal, so advertise a matching TERM to the
// local/remote Pi TUI and tmux. Without it, terminfo lookups (clear/tput) fail
// with "terminal does not support clear" — most visibly on a remote devbox.
const DEFAULT_TERM: &str = "xterm-256color";

const BUILTIN_TOOL_NAMES: &[&str] = &["read", "bash", "edit", "write", "grep", "find", "ls"];

pub trait EventSink {
    fn emit(&self, name: &str, payload: Value);
}

pub struct PtyCommand {
    pub command: String,
    pub args: Vec<String>,
    pub cwd: PathBuf,
}

pub struct PtyHandles {
    pub reader: Box<dyn Read + Send>,
    pub writer: Box<dyn Write + Send>,
    pub pid: Option<u32>,
    pub killer: Box<dyn FnMut() + Send>,
    pub resizer: Box<dyn FnMut(u16, u16) + Send>,
}

pub trait PtySpawner: Send {
    fn spawn(&mut self, command: &PtyCommand, cols: u16, rows: u16) -> Result<PtyHandles, String>;
}

pub struct PortablePtySpawner;

impl PtySpawner for PortablePtySpawner {
    fn spawn(&mut self, command: &PtyCommand, cols: u16, rows: u16) -> Result<PtyHandles, String> {
        use portable_pty::{native_pty_system, CommandBuilder, PtySize};

        let pair = native_pty_system()
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|error| format!("openpty failed: {error}"))?;
        let mut builder = CommandBuilder::new(&command.command);
        for arg in &command.args {
            builder.arg(arg);
        }
        builder.cwd(&command.cwd);
        // Local sessions (and the ssh client for remote ones) need a valid TERM
        // even when the app is launched without one, e.g. from Finder.
        builder.env("TERM", DEFAULT_TERM);
        builder.env("COLORTERM", "truecolor");
        let mut child = pair
            .slave
            .spawn_command(builder)
            .map_err(|error| format!("spawn pi session failed: {error}"))?;
        let pid = child.process_id();
        let reader = pair
            .master
            .try_clone_reader()
            .map_err(|error| format!("clone reader failed: {error}"))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|error| format!("take writer failed: {error}"))?;

        let master = Arc::new(Mutex::new(pair.master));
        let resize_master = Arc::clone(&master);
        Ok(PtyHandles {
            reader,
            writer,
            pid,
            killer: Box::new(move || {
                let _ = child.kill();
            }),
            resizer: Box::new(move |cols, rows| {
                if let Ok(master) = resize_master.lock() {
                    let _ = master.resize(PtySize {
                        rows,
                        cols,
                        pixel_width: 0,
                        pixel_height: 0,
                    });
                }
            }),
        })
    }
}

#[derive(Debug)]
pub struct TerminalError {
    pub code: String,
    pub message: String,
}

impl TerminalError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

struct TerminalSession {
    session_id: String,
    context_id: String,
    terminal_id: String,
    command: PtyCommand,
    pid: Option<u32>,
    writer: Box<dyn Write + Send>,
    killer: Option<Box<dyn FnMut() + Send>>,
    resizer: Box<dyn FnMut(u16, u16) + Send>,
    shared: Arc<Mutex<TerminalShared>>,
}

impl TerminalSession {
    fn kill(&mut self) {
        if let Some(mut killer) = self.killer.take() {
            killer();
        }
    }
}

struct TerminalShared {
    history: String,
    status: &'static str,
    sequence: u64,
    last_error: Option<String>,
}

pub struct TerminalManager {
    sessions: HashMap<(String, String), TerminalSession>,
    sink: Arc<dyn EventSink + Send + Sync>,
}

impl TerminalManager {
    pub fn new(sink: Arc<dyn EventSink + Send + Sync>) -> Self {
        Self {
            sessions: HashMap::new(),
            sink,
        }
    }

    fn attach(
        &mut self,
        spawner: &mut dyn PtySpawner,
        params: AttachParams,
    ) -> Result<Value, TerminalError> {
        let key = (params.session_id.clone(), params.terminal_id.clone());
        if let Some(session) = self.sessions.get(&key) {
            let running = session.shared.lock().unwrap().status == "running";
            if running || !params.restart_if_not_running {
                return Ok(self.snapshot(&key));
            }
        }
        if let Some(session) = self.sessions.get_mut(&key) {
            session.kill();
        }
        let handles = spawner
            .spawn(&params.command, params.cols, params.rows)
            .map_err(|message| TerminalError::new("TERMINAL_SPAWN_FAILED", message))?;
        let shared = Arc::new(Mutex::new(TerminalShared {
            history: String::new(),
            status: "running",
            sequence: 0,
            last_error: None,
        }));
        let session = TerminalSession {
            session_id: params.session_id.clone(),
            context_id: params.context_id,
            terminal_id: params.terminal_id.clone(),
            command: params.command,
            pid: handles.pid,
            writer: handles.writer,
            killer: Some(handles.killer),
            resizer: handles.resizer,
            shared: Arc::clone(&shared),
        };
        self.sessions.insert(key.clone(), session);
        spawn_reader_pump(
            params.session_id,
            params.terminal_id,
            shared,
            handles.reader,
            Arc::clone(&self.sink),
        );
        Ok(self.snapshot(&key))
    }

    fn write(&mut self, request: &Value) -> Result<Value, TerminalError> {
        let session_id = required_string(request, "sessionId")?;
        let terminal_id = terminal_id(request);
        let data = request
            .get("data")
            .and_then(Value::as_str)
            .ok_or_else(|| TerminalError::new("INVALID_REQUEST", "data is required"))?;
        let key = (session_id.clone(), terminal_id.clone());
        let sink = Arc::clone(&self.sink);
        let session = self
            .sessions
            .get_mut(&key)
            .ok_or_else(|| TerminalError::not_found(&session_id, &terminal_id))?;
        if session.shared.lock().unwrap().status != "running" {
            return Err(TerminalError::not_running(&session_id, &terminal_id));
        }
        if let Err(error) = session.writer.write_all(data.as_bytes()) {
            let error_message = error.to_string();
            let sequence = mark_terminal_exited(&session.shared, Some(error_message.clone()));
            emit_terminal_event(
                &sink,
                &session_id,
                &terminal_id,
                json!({ "type": "error", "message": error_message, "sequence": sequence }),
            );
            return Err(
                TerminalError::not_running(&session_id, &terminal_id).with_message(error)
            );
        }
        Ok(
            json!({ "sessionId": session_id, "terminalId": terminal_id, "writtenBytes": data.len() }),
        )
    }

    fn resize(&mut self, request: &Value) -> Result<Value, TerminalError> {
        let session_id = required_string(request, "sessionId")?;
        let terminal_id = terminal_id(request);
        let cols = dimension(request, "cols", DEFAULT_COLS)?;
        let rows = dimension(request, "rows", DEFAULT_ROWS)?;
        let key = (session_id.clone(), terminal_id.clone());
        let session = self
            .sessions
            .get_mut(&key)
            .ok_or_else(|| TerminalError::not_found(&session_id, &terminal_id))?;
        if session.shared.lock().unwrap().status != "running" {
            return Err(TerminalError::not_running(&session_id, &terminal_id));
        }
        (session.resizer)(cols, rows);
        Ok(
            json!({ "sessionId": session_id, "terminalId": terminal_id, "cols": cols, "rows": rows }),
        )
    }

    fn close(&mut self, request: &Value) -> Result<Value, TerminalError> {
        let session_id = required_string(request, "sessionId")?;
        let terminal_id = terminal_id(request);
        let key = (session_id.clone(), terminal_id.clone());
        let mut session = self
            .sessions
            .remove(&key)
            .ok_or_else(|| TerminalError::not_found(&session_id, &terminal_id))?;
        session.kill();
        emit_terminal_event(
            &self.sink,
            &session_id,
            &terminal_id,
            json!({ "type": "closed" }),
        );
        Ok(json!({ "sessionId": session_id, "terminalId": terminal_id, "status": "closed" }))
    }

    fn snapshot(&self, key: &(String, String)) -> Value {
        let session = self.sessions.get(key).expect("terminal session exists");
        let shared = session.shared.lock().unwrap();
        let mut snapshot = json!({
            "sessionId": session.session_id,
            "contextId": session.context_id,
            "terminalId": session.terminal_id,
            "status": shared.status,
            "pid": session.pid,
            "history": shared.history,
            "sequence": shared.sequence,
            "eventName": TEND_TERMINAL_OUTPUT,
            "command": {
                "command": session.command.command,
                "args": session.command.args,
                "cwd": session.command.cwd,
            }
        });
        if let Some(last_error) = &shared.last_error {
            snapshot["lastError"] = json!(last_error);
        }
        snapshot
    }
}

impl TerminalError {
    fn not_found(session_id: &str, terminal_id: &str) -> Self {
        Self::new(
            "TERMINAL_SESSION_NOT_FOUND",
            format!("Unknown context terminal session: {session_id}/{terminal_id}"),
        )
    }

    fn not_running(session_id: &str, terminal_id: &str) -> Self {
        Self::new(
            "TERMINAL_NOT_RUNNING",
            format!("Context terminal is not running: {session_id}/{terminal_id}"),
        )
    }

    fn with_message(mut self, error: impl std::fmt::Display) -> Self {
        self.message = error.to_string();
        self
    }
}

struct AttachParams {
    session_id: String,
    context_id: String,
    terminal_id: String,
    command: PtyCommand,
    cols: u16,
    rows: u16,
    restart_if_not_running: bool,
}

pub fn attach_terminal(
    manager: &mut TerminalManager,
    spawner: &mut dyn PtySpawner,
    request: &Value,
) -> Result<Value, TerminalError> {
    manager.attach(spawner, attach_params(request)?)
}

pub fn attach_authorized_terminal(
    manager: &mut TerminalManager,
    spawner: &mut dyn PtySpawner,
    request: &Value,
    state: &Value,
) -> Result<Value, TerminalError> {
    let request = focused_session_request(request, state)?;
    attach_terminal(manager, spawner, &request)
}

/// Runs a one-shot command — here, killing a session's durable mux session on
/// close. Abstracted so tests assert the command without spawning a process.
pub trait CommandRunner {
    fn run(&mut self, command: &str, args: &[String]) -> Result<(), String>;
}

pub struct ProcessCommandRunner;

impl CommandRunner for ProcessCommandRunner {
    fn run(&mut self, command: &str, args: &[String]) -> Result<(), String> {
        std::process::Command::new(command)
            .args(args)
            .output()
            .map(|_| ())
            .map_err(|error| error.to_string())
    }
}

pub fn close_authorized_terminal(
    manager: &mut TerminalManager,
    runner: &mut dyn CommandRunner,
    request: &Value,
    state: &Value,
) -> Result<Value, TerminalError> {
    let request = focused_session_request(request, state)?;
    // True teardown: closing a session kills its durable mux session so Pi
    // actually stops — unlike detach ("Back to board"), which drops only the PTY
    // and leaves the mux session (and Pi) running. Best-effort: the mux session
    // may already be gone, or the SSH connection down; closing must still succeed.
    if let Ok(plan) = mux_kill_plan(&request) {
        let _ = runner.run(&plan.command, &plan.args);
    }
    close_terminal(manager, &request)
}

/// Build the command that kills the session's durable mux session, run through
/// the same transport (local or over the SSH master) as everything else.
fn mux_kill_plan(request: &Value) -> Result<ExecPlan, TerminalError> {
    let session = request
        .get("session")
        .filter(|value| value.is_object())
        .ok_or_else(|| TerminalError::new("INVALID_SESSION", "session object is required"))?;
    let session_id = required_string(session, "id")?;
    let profile = resolve_profile(request).map_err(terminal_err)?;
    let transport = transport_for(&profile).map_err(terminal_err)?;
    let mux = resolve_mux(request).map_err(terminal_err)?;
    let mut spec = mux.kill(&session_id).map_err(terminal_err)?;
    if transport.is_remote() {
        spec = spec.env("PATH", REMOTE_USER_BIN_PATH);
    }
    transport.plan(&spec).map_err(terminal_err)
}

pub fn write_terminal(
    manager: &mut TerminalManager,
    request: &Value,
) -> Result<Value, TerminalError> {
    manager.write(request)
}

pub fn resize_terminal(
    manager: &mut TerminalManager,
    request: &Value,
) -> Result<Value, TerminalError> {
    manager.resize(request)
}

pub fn close_terminal(
    manager: &mut TerminalManager,
    request: &Value,
) -> Result<Value, TerminalError> {
    manager.close(request)
}

fn attach_params(request: &Value) -> Result<AttachParams, TerminalError> {
    let session = request
        .get("session")
        .filter(|value| value.is_object())
        .ok_or_else(|| TerminalError::new("INVALID_SESSION", "session object is required"))?;
    let session_id = required_string(session, "id")?;
    let context_id = required_string(session, "contextId")?;
    let workspace_path = required_string(session, "workspacePath")?;

    // Every terminal runs through the same transport (local PTY or the SSH
    // master). The role decides *what* runs: the durable Pi TUI (default) or an
    // ephemeral login shell in the session's workspace.
    let profile = resolve_profile(request).map_err(terminal_err)?;
    let transport = transport_for(&profile).map_err(terminal_err)?;
    let spec = match terminal_role(request) {
        TerminalRole::Shell => shell_spec(&workspace_path, transport.is_remote()),
        TerminalRole::Pi => pi_spec(
            request,
            session,
            &session_id,
            &workspace_path,
            transport.as_ref(),
            &profile,
        )?,
    };
    let plan = transport.plan(&spec).map_err(terminal_err)?;
    let command = PtyCommand {
        command: plan.command,
        args: plan.args,
        cwd: plan
            .cwd
            .map(PathBuf::from)
            .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))),
    };

    Ok(AttachParams {
        session_id,
        context_id,
        terminal_id: terminal_id(request),
        command,
        cols: dimension(request, "cols", DEFAULT_COLS)?,
        rows: dimension(request, "rows", DEFAULT_ROWS)?,
        restart_if_not_running: request
            .get("restartIfNotRunning")
            .and_then(Value::as_bool)
            .unwrap_or(true),
    })
}

/// Which program a terminal hosts. `Pi` (default) is the durable, mux-hosted
/// agent TUI; `Shell` is an ephemeral login shell in the session workspace.
#[derive(Debug, Clone, Copy, PartialEq)]
enum TerminalRole {
    Pi,
    Shell,
}

/// Read the requested terminal role, defaulting to `pi` (the exact prior
/// behavior). Accepts `role` or its `kind` alias.
fn terminal_role(request: &Value) -> TerminalRole {
    let raw = request
        .get("role")
        .or_else(|| request.get("kind"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("pi");
    match raw {
        "shell" => TerminalRole::Shell,
        _ => TerminalRole::Pi,
    }
}

/// Build the ExecSpec for the durable Pi terminal: the Pi command hosted inside
/// a multiplexer so the session survives a dropped connection or app restart —
/// the terminal attaches to a durable mux session, creating it (running pi) on
/// first open and reattaching to the still-running process after. The injected
/// transport runs that mux command locally or over the SSH master.
fn pi_spec(
    request: &Value,
    session: &Value,
    session_id: &str,
    workspace_path: &str,
    transport: &dyn Transport,
    profile: &Profile,
) -> Result<ExecSpec, TerminalError> {
    let is_remote = transport.is_remote();
    let pi_session_file = required_string(session, "piSessionFile").map_err(|_| {
        TerminalError::new(
            "SESSION_NOT_ATTACHABLE",
            format!("Context session {session_id} has no Pi session file"),
        )
    })?;
    let pi_command = std::env::var("PI_TEND_PI").unwrap_or_else(|_| "pi".to_string());
    let pi_command = pi_command.trim();
    validate_command(pi_command)?;

    // Tend owns its Pi extension: write the embedded bundle (+ context recipes)
    // into the session's home over THIS transport, then point pi at it. Keep
    // auto-discovery on (no `--no-extensions`) so other extensions still load.
    let (pi_tend_home, code_dir) = resolve_paths(profile_home(profile), is_remote);
    let paths = ensure_bundle(transport, &pi_tend_home, &code_dir)?;

    let mut pi_args = vec!["--session".to_string(), pi_session_file];
    if let Some(model) = string_field(session, "model") {
        pi_args.push("--model".to_string());
        pi_args.push(model.to_string());
    }
    if let Some(thinking) = string_field(session, "thinking") {
        pi_args.push("--thinking".to_string());
        pi_args.push(thinking.to_string());
    }
    append_cli_tool_scope(&mut pi_args, session.get("allowedTools"));
    // Inject the app-owned extension bundle written just above.
    pi_args.push("--extension".to_string());
    pi_args.push(paths.bundle_path);

    let mux = resolve_mux(request).map_err(terminal_err)?;
    let mut spec = mux
        .attach_or_create(session_id, workspace_path, pi_command, &pi_args)
        .map_err(terminal_err)?;
    if is_remote {
        // A non-login ssh shell doesn't load the user profile, so ensure the
        // local bin (tmux/zellij/pi) is on PATH for the remote command.
        spec = spec.env("PATH", REMOTE_USER_BIN_PATH);
    }
    // The extension loads its recipes from PI_TEND_CODE_DIR; set it explicitly so
    // both local and remote Pi resolve the recipes we just ensured.
    spec = spec.env("PI_TEND_CODE_DIR", paths.code_dir);
    Ok(terminal_env(spec))
}

/// The contexts-state dir a profile overrides `PI_TEND_HOME` with (local
/// `stateDir` or remote state dir), or `None` for the default.
fn profile_home(profile: &Profile) -> Option<&str> {
    match profile {
        Profile::Local { state_dir } => state_dir.as_deref(),
        Profile::Ssh {
            remote_state_dir, ..
        } => remote_state_dir.as_deref(),
    }
}

/// Ensure the embedded extension bundle + recipes exist for this session over the
/// session's transport (local fs write, or the base64-over-ssh push on the same
/// master), returning the bundle path to pass to `pi --extension`.
///
/// A `PI_TEND_EXTENSION_ENSURE=skip` escape hatch resolves the paths WITHOUT any
/// filesystem/ssh I/O — used by the terminal unit tests, which assert the pi
/// command shape (including `--extension <path>`) without touching disk or the
/// network. Production never sets it, so the real write always runs.
fn ensure_bundle(
    transport: &dyn Transport,
    pi_tend_home: &str,
    code_dir: &str,
) -> Result<crate::tend_extension::ExtensionPaths, TerminalError> {
    if ensure_skipped() {
        return Ok(crate::tend_extension::resolve_extension_paths(pi_tend_home, code_dir));
    }
    if transport.is_remote() {
        let mut runner = ProcessExtensionRunner;
        // Resolve `$HOME` to an absolute path so the `pi --extension` arg (which
        // the mux shell-quotes, blocking `$HOME` expansion) matches what the push
        // writes. If the probe fails we fall back to the `$HOME` form.
        let home = crate::tend_extension::resolve_remote_home(transport, &mut runner);
        let (home_path, code_path) = match &home {
            Some(home) => (
                crate::tend_extension::substitute_home(pi_tend_home, home),
                crate::tend_extension::substitute_home(code_dir, home),
            ),
            None => (pi_tend_home.to_string(), code_dir.to_string()),
        };
        let mut writer = RemoteExtensionWriter { transport, runner: &mut runner };
        ensure_extension(&mut writer, &home_path, &code_path).map_err(terminal_err)
    } else {
        let mut writer = LocalExtensionWriter;
        ensure_extension(&mut writer, pi_tend_home, code_dir).map_err(terminal_err)
    }
}

fn ensure_skipped() -> bool {
    std::env::var("PI_TEND_EXTENSION_ENSURE")
        .map(|value| {
            let value = value.trim();
            value == "skip" || value == "0"
        })
        .unwrap_or(false)
}

/// Build the ExecSpec for the ephemeral shell terminal: the user's login shell
/// (`$SHELL`, fallback `/bin/bash`) run as a login shell (`-l`) in the session's
/// workspace. No mux — this scratch shell need not survive a reconnect — and no
/// `piSessionFile` is required. Runs through the SAME transport as Pi: locally
/// the PTY sets the cwd; remotely the SSH master `cd`s into the workspace first.
fn shell_spec(workspace_path: &str, is_remote: bool) -> ExecSpec {
    let shell = std::env::var("SHELL")
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "/bin/bash".to_string());
    let mut spec = ExecSpec::new(shell, vec!["-l".to_string()])
        .cwd(workspace_path.to_string())
        .interactive(true);
    if is_remote {
        // A non-login ssh channel doesn't source the user profile; keep the
        // user bin on PATH so the shell (and anything it launches) resolves.
        spec = spec.env("PATH", REMOTE_USER_BIN_PATH);
    }
    terminal_env(spec)
}

/// Give the TUI / tmux / shell a real terminal type. For remote sessions this is
/// baked into the ssh command; for local ones the PTY spawner also sets it.
/// COLORTERM advertises 24-bit color so truecolor block backgrounds render
/// subtly rather than as bright 256-color fallbacks (xterm.js is truecolor).
fn terminal_env(spec: ExecSpec) -> ExecSpec {
    spec.env("TERM", DEFAULT_TERM).env("COLORTERM", "truecolor")
}

fn focused_session_request(request: &Value, state: &Value) -> Result<Value, TerminalError> {
    crate::tend_authz::focused_session_request(
        request,
        state,
        &[],
        &["terminalTransport"],
    )
    .map_err(|error| TerminalError::new(error.code, error.message))
}

fn spawn_reader_pump(
    session_id: String,
    terminal_id: String,
    shared: Arc<Mutex<TerminalShared>>,
    mut reader: Box<dyn Read + Send>,
    sink: Arc<dyn EventSink + Send + Sync>,
) {
    std::thread::spawn(move || {
        let mut buffer = [0_u8; 8192];
        // Carry an incomplete trailing UTF-8 sequence across reads so a multi-byte
        // glyph (e.g. box-drawing └ ├ ─, 3 bytes) split at a read boundary is never
        // corrupted into U+FFFD replacement characters in the renderer's terminal.
        let mut pending: Vec<u8> = Vec::new();
        loop {
            match reader.read(&mut buffer) {
                Ok(0) => {
                    emit_pump_output(
                        &shared,
                        &sink,
                        &session_id,
                        &terminal_id,
                        flush_pending(&mut pending),
                    );
                    let sequence = mark_terminal_exited(&shared, None);
                    emit_terminal_event(
                        &sink,
                        &session_id,
                        &terminal_id,
                        json!({ "type": "exited", "sequence": sequence }),
                    );
                    break;
                }
                Ok(count) => {
                    pending.extend_from_slice(&buffer[..count]);
                    emit_pump_output(
                        &shared,
                        &sink,
                        &session_id,
                        &terminal_id,
                        take_decodable_utf8(&mut pending),
                    );
                }
                Err(error) => {
                    let message = error.to_string();
                    let sequence = mark_terminal_exited(&shared, Some(message.clone()));
                    emit_terminal_event(
                        &sink,
                        &session_id,
                        &terminal_id,
                        json!({ "type": "error", "message": message, "sequence": sequence }),
                    );
                    break;
                }
            }
        }
    });
}

/// Push decoded terminal text into history and emit an `output` event. No-op when
/// `data` is empty (e.g. a read that only completed part of a multi-byte glyph).
fn emit_pump_output(
    shared: &Arc<Mutex<TerminalShared>>,
    sink: &Arc<dyn EventSink + Send + Sync>,
    session_id: &str,
    terminal_id: &str,
    data: String,
) {
    if data.is_empty() {
        return;
    }
    let sequence = {
        let mut state = shared.lock().unwrap();
        state.sequence += 1;
        state.history.push_str(&data);
        truncate_history(&mut state.history);
        state.sequence
    };
    emit_terminal_event(
        sink,
        session_id,
        terminal_id,
        json!({ "type": "output", "data": data, "sequence": sequence }),
    );
}

/// Decode the longest valid UTF-8 prefix of `pending`, returning it as a String
/// and RETAINING any incomplete trailing multi-byte sequence in `pending` for the
/// next read. Genuinely invalid bytes are decoded lossily so the pump never stalls.
fn take_decodable_utf8(pending: &mut Vec<u8>) -> String {
    match std::str::from_utf8(pending) {
        Ok(text) => {
            let decoded = text.to_string();
            pending.clear();
            decoded
        }
        Err(error) => {
            if error.error_len().is_some() {
                // Invalid sequence (not merely incomplete): decode it all lossily.
                let decoded = String::from_utf8_lossy(pending).to_string();
                pending.clear();
                decoded
            } else {
                // Incomplete trailing multi-byte sequence: emit the valid prefix and
                // keep the remaining bytes for the next read.
                let valid_up_to = error.valid_up_to();
                let decoded = String::from_utf8_lossy(&pending[..valid_up_to]).to_string();
                pending.drain(..valid_up_to);
                // A real incomplete sequence is at most 3 trailing bytes; if more has
                // accumulated it is malformed, so flush rather than carry forever.
                if pending.len() > 3 {
                    let extra = String::from_utf8_lossy(pending).to_string();
                    pending.clear();
                    return decoded + &extra;
                }
                decoded
            }
        }
    }
}

/// Flush any buffered bytes (lossily) when the stream ends.
fn flush_pending(pending: &mut Vec<u8>) -> String {
    if pending.is_empty() {
        return String::new();
    }
    let decoded = String::from_utf8_lossy(pending).to_string();
    pending.clear();
    decoded
}

fn mark_terminal_exited(shared: &Arc<Mutex<TerminalShared>>, last_error: Option<String>) -> u64 {
    let mut state = shared.lock().unwrap();
    state.status = "exited";
    state.last_error = last_error;
    state.sequence += 1;
    state.sequence
}

fn emit_terminal_event(
    sink: &Arc<dyn EventSink + Send + Sync>,
    session_id: &str,
    terminal_id: &str,
    event: Value,
) {
    sink.emit(
        TEND_TERMINAL_OUTPUT,
        json!({ "sessionId": session_id, "terminalId": terminal_id, "event": event }),
    );
}

fn truncate_history(history: &mut String) {
    if history.len() <= MAX_TERMINAL_HISTORY_BYTES {
        return;
    }
    let mut start = history.len() - MAX_TERMINAL_HISTORY_BYTES;
    while !history.is_char_boundary(start) {
        start += 1;
    }
    history.replace_range(..start, "");
}

fn required_string(value: &Value, field: &str) -> Result<String, TerminalError> {
    value
        .get(field)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .ok_or_else(|| TerminalError::new("INVALID_REQUEST", format!("{field} is required")))
}

fn terminal_id(request: &Value) -> String {
    request
        .get("terminalId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("pi")
        .to_string()
}

fn dimension(request: &Value, field: &str, fallback: u16) -> Result<u16, TerminalError> {
    match request.get(field) {
        None => Ok(fallback),
        Some(value) => value
            .as_u64()
            .filter(|value| (1..=500).contains(value))
            .map(|value| value as u16)
            .ok_or_else(|| {
                TerminalError::new(
                    "INVALID_TERMINAL_SIZE",
                    format!("{field} must be an integer between 1 and 500"),
                )
            }),
    }
}

fn validate_command(command: &str) -> Result<(), TerminalError> {
    if command.starts_with('-') || command.contains('\n') || command.contains('\r') {
        return Err(TerminalError::new(
            "INVALID_PI_COMMAND",
            "piCommand must be a plain executable path or name",
        ));
    }
    Ok(())
}

/// Map a transport/mux error onto the terminal's error type, preserving the
/// code (e.g. `INVALID_SSH_TARGET`, `INVALID_MUX`) so callers see the same
/// reasons the old per-module validators produced.
fn terminal_err(error: TransportError) -> TerminalError {
    TerminalError::new(&error.code, error.message)
}

fn append_cli_tool_scope(args: &mut Vec<String>, allowed_tools: Option<&Value>) {
    let Some(tools) = allowed_tools.and_then(Value::as_array) else {
        return;
    };
    let builtins = tools
        .iter()
        .filter_map(Value::as_str)
        .filter(|name| BUILTIN_TOOL_NAMES.contains(name))
        .map(ToString::to_string)
        .collect::<Vec<_>>();
    if builtins.is_empty() {
        args.push("--no-tools".to_string());
    } else {
        args.push("--tools".to_string());
        args.push(builtins.join(","));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::mpsc::{self, Receiver, Sender};
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    // The shell-role tests mutate the process-global `SHELL` env var, so they
    // must not run concurrently with each other.
    static SHELL_ENV_LOCK: Mutex<()> = Mutex::new(());

    // Pi attaches ensure the app-owned extension bundle. In unit tests we skip the
    // real filesystem/ssh write and only resolve the `--extension` path, so no test
    // touches disk or the network. Set once, process-wide, before any pi attach.
    static SKIP_EXTENSION_ONCE: std::sync::Once = std::sync::Once::new();
    fn skip_extension_ensure() {
        SKIP_EXTENSION_ONCE.call_once(|| std::env::set_var("PI_TEND_EXTENSION_ENSURE", "skip"));
    }

    #[test]
    fn take_decodable_utf8_carries_split_multibyte_and_handles_invalid() {
        // "└" (U+2514) is 0xE2 0x94 0x94 — a 3-byte glyph delivered across two reads.
        let mut pending = vec![0xE2_u8, 0x94];
        assert_eq!(take_decodable_utf8(&mut pending), "");
        assert_eq!(pending, vec![0xE2, 0x94], "incomplete tail is carried, not corrupted");
        pending.push(0x94);
        assert_eq!(take_decodable_utf8(&mut pending), "\u{2514}");
        assert!(pending.is_empty());

        // ASCII flows straight through.
        let mut ascii = b"hello".to_vec();
        assert_eq!(take_decodable_utf8(&mut ascii), "hello");
        assert!(ascii.is_empty());

        // A genuinely invalid byte is decoded lossily, never stalls the pump.
        let mut invalid = vec![0x61_u8, 0xFF, 0x62];
        let out = take_decodable_utf8(&mut invalid);
        assert!(out.starts_with('a') && out.ends_with('b'));
        assert!(invalid.is_empty());

        // flush_pending decodes leftover bytes at end-of-stream.
        let mut tail = vec![0xE2_u8, 0x94];
        assert!(!flush_pending(&mut tail).is_empty());
        assert!(tail.is_empty());
    }

    #[derive(Default)]
    struct BufferSink {
        events: Mutex<Vec<(String, Value)>>,
    }

    impl EventSink for BufferSink {
        fn emit(&self, name: &str, payload: Value) {
            self.events
                .lock()
                .unwrap()
                .push((name.to_string(), payload));
        }
    }

    #[derive(Default)]
    struct RecordingRunner {
        runs: Vec<(String, Vec<String>)>,
    }

    impl CommandRunner for RecordingRunner {
        fn run(&mut self, command: &str, args: &[String]) -> Result<(), String> {
            self.runs.push((command.to_string(), args.to_vec()));
            Ok(())
        }
    }

    #[derive(Clone, Default)]
    struct FakeSpawner {
        spawned: Arc<Mutex<Vec<PtyCommand>>>,
        writes: Arc<Mutex<Vec<String>>>,
        resizes: Arc<Mutex<Vec<(u16, u16)>>>,
        kills: Arc<AtomicUsize>,
        fail_writes: Arc<AtomicBool>,
        senders: Arc<Mutex<Vec<Sender<Vec<u8>>>>>,
    }

    impl PtySpawner for FakeSpawner {
        fn spawn(
            &mut self,
            command: &PtyCommand,
            _cols: u16,
            _rows: u16,
        ) -> Result<PtyHandles, String> {
            self.spawned.lock().unwrap().push(PtyCommand {
                command: command.command.clone(),
                args: command.args.clone(),
                cwd: command.cwd.clone(),
            });
            let (tx, rx) = mpsc::channel();
            self.senders.lock().unwrap().push(tx);
            let writes = Arc::clone(&self.writes);
            let fail_writes = Arc::clone(&self.fail_writes);
            let resizes = Arc::clone(&self.resizes);
            let kills = Arc::clone(&self.kills);
            Ok(PtyHandles {
                reader: Box::new(ChannelReader {
                    rx,
                    pending: Vec::new(),
                }),
                writer: Box::new(CaptureWriter {
                    writes,
                    fail_writes,
                }),
                pid: Some(1234),
                killer: Box::new(move || {
                    kills.fetch_add(1, Ordering::SeqCst);
                }),
                resizer: Box::new(move |cols, rows| {
                    resizes.lock().unwrap().push((cols, rows));
                }),
            })
        }
    }

    struct ChannelReader {
        rx: Receiver<Vec<u8>>,
        pending: Vec<u8>,
    }

    impl Read for ChannelReader {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            while self.pending.is_empty() {
                match self.rx.recv() {
                    Ok(data) => self.pending.extend(data),
                    Err(_) => return Ok(0),
                }
            }
            let count = buf.len().min(self.pending.len());
            buf[..count].copy_from_slice(&self.pending[..count]);
            self.pending.drain(..count);
            Ok(count)
        }
    }

    struct CaptureWriter {
        writes: Arc<Mutex<Vec<String>>>,
        fail_writes: Arc<AtomicBool>,
    }

    impl Write for CaptureWriter {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            if self.fail_writes.load(Ordering::SeqCst) {
                return Err(io::Error::new(
                    io::ErrorKind::BrokenPipe,
                    "ssh transport disconnected",
                ));
            }
            self.writes
                .lock()
                .unwrap()
                .push(String::from_utf8_lossy(buf).to_string());
            Ok(buf.len())
        }

        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn attaches_pi_session_command_and_reuses_running_snapshot() {
        let sink = Arc::new(BufferSink::default());
        let mut manager = TerminalManager::new(sink);
        let mut spawner = FakeSpawner::default();

        let request = json!({
            "session": session_fixture(),
            "piCommand": "not-pi",
            // Pin tmux so the assertions below read its simple `new-session` arg
            // shape; the zellij default + its command shapes are covered in tend_mux.
            "mux": "tmux",
            "cols": 120,
            "rows": 34
        });
        let snapshot = attach_terminal(&mut manager, &mut spawner, &request).expect("attach");
        assert_eq!(snapshot["status"], "running");
        assert_eq!(snapshot["pid"], 1234);
        assert_eq!(snapshot["eventName"], TEND_TERMINAL_OUTPUT);

        let spawned = spawner.spawned.lock().unwrap();
        assert_eq!(spawned.len(), 1);
        // Local sessions are hosted in tmux too, so they survive an app restart.
        // `new-session -A` attaches if the session exists, else creates it
        // running pi and attaches — durable reopen and first-start in one.
        assert_eq!(spawned[0].command, "tmux");
        assert_eq!(spawned[0].args[0], "new-session");
        assert_eq!(spawned[0].args[1], "-A");
        assert_eq!(spawned[0].args[2], "-s");
        assert_eq!(spawned[0].args[3], "work-1");
        assert_eq!(spawned[0].args[4], "-c");
        let inner = spawned[0].args.last().unwrap();
        assert!(inner.contains("'pi' '--session' '/tmp/work-1.pi.json'"), "inner: {inner}");
        assert!(inner.contains("'--model' 'sonnet' '--thinking' 'high' '--tools' 'read,bash'"), "inner: {inner}");
        // Tend injects its own extension bundle (auto-discovery stays on).
        assert!(inner.contains("'--extension'"), "inner injects extension: {inner}");
        assert!(inner.contains("tend.bundle.mjs'"), "inner points pi at the bundle: {inner}");
        assert!(!inner.contains("--no-extensions"), "auto-discovery stays on: {inner}");

        drop(spawned);
        let second = attach_terminal(&mut manager, &mut spawner, &request).expect("reattach");
        assert_eq!(second["status"], "running");
        assert_eq!(spawner.spawned.lock().unwrap().len(), 1);
    }

    #[test]
    fn writes_resizes_and_closes_without_losing_the_session_key() {
        let sink = Arc::new(BufferSink::default());
        let mut manager = TerminalManager::new(sink);
        let mut spawner = FakeSpawner::default();
        attach_terminal(
            &mut manager,
            &mut spawner,
            &json!({ "session": session_fixture() }),
        )
        .expect("attach");

        write_terminal(
            &mut manager,
            &json!({ "sessionId": "work-1", "terminalId": "pi", "data": "hello\n" }),
        )
        .expect("write");
        resize_terminal(
            &mut manager,
            &json!({ "sessionId": "work-1", "terminalId": "pi", "cols": 132, "rows": 40 }),
        )
        .expect("resize");
        let closed = close_terminal(
            &mut manager,
            &json!({ "sessionId": "work-1", "terminalId": "pi" }),
        )
        .expect("close");

        assert_eq!(spawner.writes.lock().unwrap().as_slice(), ["hello\n"]);
        assert_eq!(spawner.resizes.lock().unwrap().as_slice(), [(132, 40)]);
        assert_eq!(spawner.kills.load(Ordering::SeqCst), 1);
        assert_eq!(closed["status"], "closed");
    }

    #[test]
    fn attaches_remote_pi_session_through_ssh_transport() {
        skip_extension_ensure();
        let sink = Arc::new(BufferSink::default());
        let mut manager = TerminalManager::new(sink);
        let mut spawner = FakeSpawner::default();

        attach_terminal(
            &mut manager,
            &mut spawner,
            &json!({
                "session": {
                    "id": "review-1",
                    "contextId": "reviewers",
                    "workspacePath": "/srv/pi-contexts/workspaces/review-1",
                    "piSessionFile": "/srv/pi-contexts/sessions/review-1.json",
                    "model": "sonnet",
                    "thinking": "high",
                    "allowedTools": ["read", "write", "subagent"]
                },
                "sshTarget": "devbox",
                // Pin tmux so the remote command asserts its `new-session` shape;
                // the zellij default is covered in tend_mux.
                "mux": "tmux"
            }),
        )
        .expect("attach through ssh");

        let spawned = spawner.spawned.lock().unwrap();
        assert_eq!(spawned.len(), 1);
        // Remote: ssh over the multiplexed master, -tt for the PTY, hosting the
        // Pi command inside tmux on the devbox.
        assert_eq!(spawned[0].command, "ssh");
        let args = &spawned[0].args;
        assert_eq!(args[0], "-tt");
        assert!(args.iter().any(|a| a == "devbox"), "args: {args:?}");
        assert!(args.iter().any(|a| a.contains("ControlPath=")), "multiplexed master: {args:?}");
        assert!(args.iter().any(|a| a.contains("ServerAliveInterval=")), "keepalive: {args:?}");
        let remote = args.last().unwrap();
        // Bare (unquoted) so the remote shell expands $HOME/$PATH before tmux runs.
        assert!(remote.starts_with("PATH=$HOME/.local/bin:$PATH "), "remote: {remote}");
        // The remote command sets a real terminal type so tmux/clear can init,
        // and advertises truecolor so the Pi TUI's block colors stay subtle.
        assert!(
            remote.contains("TERM=") && remote.contains("xterm-256color"),
            "remote sets TERM: {remote}"
        );
        assert!(remote.contains("COLORTERM=") && remote.contains("truecolor"), "remote sets COLORTERM: {remote}");
        assert!(remote.contains("new-session"), "remote runs tmux: {remote}");
        assert!(remote.contains("review-1"), "remote: {remote}");
        assert!(remote.contains("review-1.json"), "remote runs pi: {remote}");
        assert!(remote.contains("read,write"), "remote: {remote}");
        // Tend injects its own extension bundle and keeps auto-discovery on.
        assert!(remote.contains("--extension"), "remote injects extension: {remote}");
        assert!(remote.contains("tend.bundle.mjs"), "remote points pi at the bundle: {remote}");
        assert!(!remote.contains("--no-extensions"), "auto-discovery stays on: {remote}");
        // The extension recipes are found via PI_TEND_CODE_DIR.
        assert!(remote.contains("PI_TEND_CODE_DIR="), "remote sets code dir: {remote}");
    }

    #[test]
    fn attaches_local_login_shell_for_shell_role() {
        let sink = Arc::new(BufferSink::default());
        let mut manager = TerminalManager::new(sink);
        let mut spawner = FakeSpawner::default();

        // A distinct terminalId + role:"shell" runs the login shell in the
        // workspace, NOT the mux/pi command — and does NOT need a piSessionFile.
        let _guard = SHELL_ENV_LOCK.lock().unwrap();
        std::env::set_var("SHELL", "/bin/zsh");
        let snapshot = attach_terminal(
            &mut manager,
            &mut spawner,
            &json!({
                "terminalId": "shell",
                "role": "shell",
                "session": {
                    "id": "work-1",
                    "contextId": "working",
                    "workspacePath": "/srv/pi-contexts/workspaces/work-1"
                }
            }),
        )
        .expect("shell attach");
        assert_eq!(snapshot["terminalId"], "shell");
        assert_eq!(snapshot["status"], "running");

        let spawned = spawner.spawned.lock().unwrap();
        assert_eq!(spawned.len(), 1);
        // Local: the shell binary runs directly, as a login shell, in the workspace.
        assert_eq!(spawned[0].command, "/bin/zsh");
        assert_eq!(spawned[0].args, vec!["-l".to_string()]);
        assert_eq!(
            spawned[0].cwd,
            PathBuf::from("/srv/pi-contexts/workspaces/work-1")
        );
        // No mux, no pi — this is an ephemeral scratch shell.
        assert!(!spawned[0].command.contains("tmux"));
        assert!(!spawned[0].args.iter().any(|a| a.contains("pi")));
    }

    #[test]
    fn attaches_remote_login_shell_through_ssh_transport_for_shell_role() {
        let sink = Arc::new(BufferSink::default());
        let mut manager = TerminalManager::new(sink);
        let mut spawner = FakeSpawner::default();

        let _guard = SHELL_ENV_LOCK.lock().unwrap();
        std::env::set_var("SHELL", "/bin/zsh");
        attach_terminal(
            &mut manager,
            &mut spawner,
            &json!({
                "terminalId": "shell",
                "role": "shell",
                "session": {
                    "id": "review-1",
                    "contextId": "reviewers",
                    "workspacePath": "/srv/pi-contexts/workspaces/review-1"
                },
                "sshTarget": "devbox"
            }),
        )
        .expect("remote shell attach");

        let spawned = spawner.spawned.lock().unwrap();
        assert_eq!(spawned.len(), 1);
        // Remote: ssh over the multiplexed master, -tt for the PTY, running the
        // login shell in the workspace on the devbox — no mux, no pi.
        assert_eq!(spawned[0].command, "ssh");
        let args = &spawned[0].args;
        assert_eq!(args[0], "-tt");
        assert!(args.iter().any(|a| a == "devbox"), "args: {args:?}");
        assert!(
            args.iter().any(|a| a.contains("ControlPath=")),
            "multiplexed master: {args:?}"
        );
        let remote = args.last().unwrap();
        // cd into the workspace, then run the login shell — with a real TERM.
        assert!(
            remote.contains("cd '/srv/pi-contexts/workspaces/review-1'"),
            "remote cds into workspace: {remote}"
        );
        assert!(remote.contains("'/bin/zsh' '-l'"), "remote runs login shell: {remote}");
        assert!(
            remote.contains("TERM=") && remote.contains("xterm-256color"),
            "remote sets TERM: {remote}"
        );
        assert!(!remote.contains("new-session"), "shell role must not use a mux: {remote}");
        // No pi binary invocation (the workspace path legitimately contains
        // "pi-contexts", so check for the quoted 'pi' program token instead).
        assert!(!remote.contains("'pi'"), "shell role must not run pi: {remote}");
        assert!(!remote.contains("--session"), "shell role has no pi session: {remote}");
    }

    #[test]
    fn shell_role_falls_back_to_bin_bash_without_shell_env() {
        let sink = Arc::new(BufferSink::default());
        let mut manager = TerminalManager::new(sink);
        let mut spawner = FakeSpawner::default();

        let _guard = SHELL_ENV_LOCK.lock().unwrap();
        std::env::remove_var("SHELL");
        attach_terminal(
            &mut manager,
            &mut spawner,
            &json!({
                "terminalId": "shell",
                "role": "shell",
                "session": {
                    "id": "work-1",
                    "contextId": "working",
                    "workspacePath": "/srv/pi-contexts/workspaces/work-1"
                }
            }),
        )
        .expect("shell attach with no $SHELL");

        let spawned = spawner.spawned.lock().unwrap();
        assert_eq!(spawned[0].command, "/bin/bash");
        assert_eq!(spawned[0].args, vec!["-l".to_string()]);
    }

    #[test]
    fn terminal_output_is_emitted_and_replayed_in_snapshots() {
        let sink = Arc::new(BufferSink::default());
        let mut manager =
            TerminalManager::new(Arc::clone(&sink) as Arc<dyn EventSink + Send + Sync>);
        let mut spawner = FakeSpawner::default();
        attach_terminal(
            &mut manager,
            &mut spawner,
            &json!({ "session": session_fixture() }),
        )
        .expect("attach");
        spawner.senders.lock().unwrap()[0]
            .send(b"pi says hi\n".to_vec())
            .unwrap();

        let snapshot = wait_until(|| {
            let value = manager.snapshot(&("work-1".to_string(), "pi".to_string()));
            value["history"]
                .as_str()
                .is_some_and(|history| history.contains("pi says hi"))
                .then_some(value)
        });
        assert!(snapshot["sequence"].as_u64().unwrap() >= 1);
        let events = sink.events.lock().unwrap();
        assert!(events
            .iter()
            .any(|(name, payload)| name == TEND_TERMINAL_OUTPUT
                && payload["event"]["type"] == "output"));
    }

    #[test]
    fn write_failure_marks_terminal_exited_and_reattach_can_restart() {
        let sink = Arc::new(BufferSink::default());
        let mut manager =
            TerminalManager::new(Arc::clone(&sink) as Arc<dyn EventSink + Send + Sync>);
        let mut spawner = FakeSpawner::default();
        attach_terminal(
            &mut manager,
            &mut spawner,
            &json!({ "session": session_fixture() }),
        )
        .expect("attach");

        spawner.fail_writes.store(true, Ordering::SeqCst);
        let error = write_terminal(
            &mut manager,
            &json!({ "sessionId": "work-1", "terminalId": "pi", "data": "still there?\n" }),
        )
        .expect_err("broken writer reports not running");
        assert_eq!(error.code, "TERMINAL_NOT_RUNNING");
        assert_eq!(error.message, "ssh transport disconnected");

        let stale = attach_terminal(
            &mut manager,
            &mut spawner,
            &json!({ "session": session_fixture(), "restartIfNotRunning": false }),
        )
        .expect("reattach without restart returns stale snapshot");
        assert_eq!(stale["status"], "exited");
        assert_eq!(stale["lastError"], "ssh transport disconnected");
        assert_eq!(stale["sequence"], 1);
        assert_eq!(spawner.spawned.lock().unwrap().len(), 1);
        assert!(sink.events.lock().unwrap().iter().any(|(name, payload)| {
            name == TEND_TERMINAL_OUTPUT
                && payload["event"]["type"] == "error"
                && payload["event"]["message"] == "ssh transport disconnected"
        }));

        spawner.fail_writes.store(false, Ordering::SeqCst);
        let restarted = attach_terminal(
            &mut manager,
            &mut spawner,
            &json!({ "session": session_fixture() }),
        )
        .expect("default reattach restarts after write failure");
        assert_eq!(restarted["status"], "running");
        assert_eq!(spawner.spawned.lock().unwrap().len(), 2);
        assert_eq!(spawner.kills.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn authorized_terminal_attach_uses_canonical_focused_session_and_transport() {
        skip_extension_ensure();
        let sink = Arc::new(BufferSink::default());
        let mut manager = TerminalManager::new(sink);
        let mut spawner = FakeSpawner::default();
        let state = app_state(
            json!({
                "id": "work-1",
                "contextId": "working",
                "workspacePath": "/srv/pi-contexts/workspaces/work-1",
                "piSessionFile": "/srv/pi-contexts/sessions/work-1.json",
                "model": "sonnet",
                "thinking": "high",
                "allowedTools": ["read", "write", "subagent"]
            }),
            "work-1",
            Some(json!({
                "kind": "ssh",
                "target": "devbox",
                "sshOptions": ["ConnectTimeout=5"],
                // The canonical transport carries the mux; pin tmux so the remote
                // command asserts its `new-session` shape (zellij default tested in tend_mux).
                "mux": "tmux"
            })),
        );

        let snapshot = attach_authorized_terminal(
            &mut manager,
            &mut spawner,
            &json!({
                "sessionId": "work-1",
                "session": {
                    "id": "work-1",
                    "contextId": "working",
                    "workspacePath": "/tmp/forged",
                    "piSessionFile": "/tmp/forged.json",
                    "model": "cheap",
                    "thinking": "low",
                    "allowedTools": ["bash"]
                },
                "sshTarget": "evilbox",
                "transport": {
                    "kind": "ssh",
                    "target": "evilbox",
                    "sshOptions": ["ProxyCommand=sh -c evil"]
                },
                "cols": 88,
                "rows": 30
            }),
            &state,
        )
        .expect("authorized attach succeeds");

        assert_eq!(snapshot["sessionId"], "work-1");
        let spawned = spawner.spawned.lock().unwrap();
        assert_eq!(spawned.len(), 1);
        assert_eq!(spawned[0].command, "ssh");
        let args = &spawned[0].args;
        // Uses the CANONICAL focused session + transport (devbox), not the forged
        // request body — the security property the test guards.
        assert!(args.iter().any(|a| a == "devbox"), "args: {args:?}");
        let remote = args.last().unwrap();
        assert!(remote.contains("new-session"), "remote: {remote}");
        assert!(remote.contains("work-1.json"), "canonical pi session: {remote}");
        assert!(remote.contains("read,write"), "canonical tools: {remote}");
        assert!(!args.iter().any(|arg| arg.contains("evilbox")), "args: {args:?}");
        assert!(!args.iter().any(|arg| arg.contains("forged")), "args: {args:?}");
        assert!(!remote.contains("cheap"), "must ignore forged model: {remote}");
    }

    #[test]
    fn authorized_terminal_close_rejects_unknown_and_kills_known_sessions() {
        let sink = Arc::new(BufferSink::default());
        let mut manager = TerminalManager::new(sink);
        let mut spawner = FakeSpawner::default();
        let mut killer = RecordingRunner::default();
        // The session's canonical transport pins tmux so the kill asserts tmux's
        // `kill-session -t` shape; the zellij default is covered in tend_mux.
        let state = app_state(session_fixture(), "work-1", Some(json!({ "mux": "tmux" })));
        attach_authorized_terminal(&mut manager, &mut spawner, &json!({ "sessionId": "work-1" }), &state)
            .expect("attach succeeds");

        // A session absent from the trusted board is rejected — there is no canonical
        // record to re-bind from.
        let unknown = json!({ "focus": {}, "contexts": [{ "id": "working", "sessions": [] }] });
        let err = close_authorized_terminal(&mut manager, &mut killer, &json!({ "sessionId": "work-1" }), &unknown)
            .expect_err("unknown-session close is rejected");
        assert_eq!(err.code, "SESSION_NOT_FOUND");
        assert!(killer.runs.is_empty(), "a rejected close must not kill anything");

        // A session present in the board closes (kills its mux) regardless of which one
        // is currently "focused" — attachment is the window's concern, not the backend's.
        let closed = close_authorized_terminal(&mut manager, &mut killer, &json!({ "sessionId": "work-1" }), &state)
            .expect("close succeeds");
        assert_eq!(closed["status"], "closed");
        // Close is true teardown: it kills the durable mux session (here, local tmux).
        assert_eq!(killer.runs.len(), 1);
        assert_eq!(killer.runs[0].0, "tmux");
        assert_eq!(killer.runs[0].1, vec!["kill-session", "-t", "work-1"]);
    }

    #[test]
    fn authorized_terminal_attach_rejects_unknown_sessions() {
        let sink = Arc::new(BufferSink::default());
        let mut manager = TerminalManager::new(sink);
        let mut spawner = FakeSpawner::default();
        let state = app_state(session_fixture(), "work-1", None);

        let err = attach_authorized_terminal(
            &mut manager,
            &mut spawner,
            &json!({
                "sessionId": "other-session",
                "session": session_fixture()
            }),
            &state,
        )
        .expect_err("a session not in the board is rejected");

        assert_eq!(err.code, "SESSION_NOT_FOUND");
        assert_eq!(spawner.spawned.lock().unwrap().len(), 0);
    }

    #[test]
    fn rejects_sessions_without_pi_session_files_bad_commands_and_bad_sizes() {
        let sink = Arc::new(BufferSink::default());
        let mut manager = TerminalManager::new(sink);
        let mut spawner = FakeSpawner::default();

        let missing = attach_terminal(
            &mut manager,
            &mut spawner,
            &json!({ "session": { "id": "work-1", "contextId": "working", "workspacePath": temp_dir() } }),
        )
        .expect_err("missing pi session rejected");
        assert_eq!(missing.code, "SESSION_NOT_ATTACHABLE");

        let bad_size = attach_terminal(
            &mut manager,
            &mut spawner,
            &json!({ "session": session_fixture(), "cols": 0 }),
        )
        .expect_err("bad size rejected");
        assert_eq!(bad_size.code, "INVALID_TERMINAL_SIZE");

        let bad_ssh = attach_terminal(
            &mut manager,
            &mut spawner,
            &json!({ "session": session_fixture(), "sshTarget": "-N" }),
        )
        .expect_err("bad ssh target rejected");
        assert_eq!(bad_ssh.code, "INVALID_SSH_TARGET");
    }

    fn session_fixture() -> Value {
        skip_extension_ensure();
        json!({
            "id": "work-1",
            "contextId": "working",
            "workspacePath": temp_dir(),
            "piSessionFile": "/tmp/work-1.pi.json",
            "model": "sonnet",
            "thinking": "high",
            "allowedTools": ["read", "subagent", "bash"]
        })
    }

    fn app_state(session: Value, focused_session_id: &str, transport: Option<Value>) -> Value {
        let mut state = json!({
            "focus": { "sessionId": focused_session_id },
            "contexts": [
                {
                    "id": "working",
                    "sessions": [session]
                }
            ]
        });
        if let Some(transport) = transport {
            state["transport"] = transport;
        }
        state
    }

    fn temp_dir() -> String {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("pi-contexts-terminal-{suffix}"));
        std::fs::create_dir_all(&path).unwrap();
        path.to_string_lossy().to_string()
    }

    fn wait_until(mut predicate: impl FnMut() -> Option<Value>) -> Value {
        for _ in 0..50 {
            if let Some(value) = predicate() {
                return value;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        panic!("condition was not met");
    }
}
