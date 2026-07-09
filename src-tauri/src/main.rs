use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager};

mod tend_authz;
mod tend_core_dispatch;
mod tend_env;
mod tend_extension;
mod tend_feedback;
mod tend_file;
mod tend_intent;
mod tend_journal;
mod tend_models;
mod tend_mux;
mod tend_name;
mod tend_pr;
mod tend_provision;
mod tend_rename;
mod tend_review;
mod tend_serve;
mod tend_session;
mod tend_ssh;
mod tend_state;
mod tend_terminal;
mod tend_transport;
mod tend_upload;
mod tend_util;
mod tend_workspace;

#[derive(Clone, Debug, Deserialize)]
pub struct DispatchRequest {
    command: String,
    #[serde(default)]
    request: Value,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(untagged)]
pub enum IpcResult {
    Success {
        ok: bool,
        data: Value,
    },
    Error {
        ok: bool,
        code: String,
        message: String,
    },
}

#[derive(Clone)]
struct AppHandleSink(tauri::AppHandle);

impl tend_terminal::EventSink for AppHandleSink {
    fn emit(&self, name: &str, payload: Value) {
        let _ = self.0.emit(name, payload);
    }
}

pub struct TerminalManagerState(pub Arc<Mutex<tend_terminal::TerminalManager>>);

/// Owns the single desktop journal-tail thread (re-subscribing replaces it).
/// Shares the same EventSink as the terminal manager so the push feed's records
/// event rides the exact seam terminal output does.
pub struct JournalTailState(pub Arc<tend_journal::JournalTailManager>);

#[tauri::command]
fn backend_status() -> &'static str {
    "tend-tauri-ready"
}

#[tauri::command]
fn tend_command_names() -> IpcResult {
    ipc_success(json!([
        { "name": "tend_board_get", "kind": "read" },
        { "name": "tend_session_enter", "kind": "write-state" },
        { "name": "tend_session_detach", "kind": "write-state" },
        { "name": "tend_session_move", "kind": "write-state" },
        { "name": "tend_session_close", "kind": "write-remote" },
        { "name": "tend_working_session_prepare", "kind": "plan" },
        { "name": "tend_working_session_start", "kind": "write-remote" },
        { "name": "tend_monitor_runtime", "kind": "write-remote" },
        { "name": "tend_scaffold", "kind": "write-remote" },
        { "name": "tend_models", "kind": "read" },
        { "name": "tend_execute_intent", "kind": "write-state" },
        { "name": "tend_list_prs", "kind": "read" },
        { "name": "tend_ssh_hosts", "kind": "read" },
        { "name": "tend_ssh_connect", "kind": "read" },
        { "name": "tend_provision_remote", "kind": "write-remote" },
        { "name": "tend_session_suggest_name", "kind": "read" },
        { "name": "tend_session_rename", "kind": "write-state" },
        { "name": "tend_session_review_prepare", "kind": "plan" },
        { "name": "tend_session_review_snapshot", "kind": "read-workspace" },
        { "name": "tend_session_review_decide", "kind": "write-workspace" },
        { "name": "tend_session_upload_prepare", "kind": "plan" },
        { "name": "tend_session_upload_transfer", "kind": "write-remote" },
        { "name": "tend_session_files_list", "kind": "read-workspace" },
        { "name": "tend_session_file_preview", "kind": "read-workspace" },
        { "name": "tend_session_terminal_plan", "kind": "session" },
        { "name": "tend_session_terminal_attach", "kind": "session" },
        { "name": "tend_session_terminal_write", "kind": "session" },
        { "name": "tend_session_terminal_resize", "kind": "session" },
        { "name": "tend_session_terminal_close", "kind": "session" },
        { "name": "tend_journal_get", "kind": "read" },
        { "name": "tend_journal_subscribe", "kind": "read" },
        { "name": "tend_journal_unsubscribe", "kind": "read" },
        { "name": "tend_session_feedback", "kind": "write-remote" }
    ]))
}

#[tauri::command]
fn tend_dispatch(
    request: DispatchRequest,
    terminal_state: tauri::State<'_, TerminalManagerState>,
    journal_tail_state: tauri::State<'_, JournalTailState>,
) -> IpcResult {
    dispatch_tend(&request, &terminal_state, &journal_tail_state)
}

/// Persist the focus pointer to `<stateDir>/focus.json` after a local enter or
/// detach, so a subsequent `tend_board_get` (e.g. Refresh) reflects the real
/// focus instead of re-reading a stale file and snapping back into the session.
/// Remote (SSH) focus is owned by the tend CLI on the devbox, so this is a
/// no-op for remote transport. The state dir is resolved exactly as `board_get`
/// resolves it (same traversal guard), so the write targets the file the board reads.
fn persist_focus_local(request: &serde_json::Value, result: &serde_json::Value) {
    if request.get("transport").is_some() || request.get("sshTarget").is_some() {
        return;
    }
    let Some(focus) = result.get("focus") else {
        return;
    };
    let Ok(state_dir) = tend_state::resolve_state_dir(request) else {
        return;
    };
    let Ok(bytes) = serde_json::to_vec_pretty(focus) else {
        return;
    };
    let tmp = state_dir.join("focus.json.tmp");
    if std::fs::write(&tmp, &bytes).is_ok() {
        let _ = std::fs::rename(&tmp, state_dir.join("focus.json"));
    }
}

/// Commands whose implementation lives in @tend/core (real Node handlers,
/// not stubs). Local requests route through the generic core pass-through;
/// remote (SSH) legs stay native until the transport stack is ported —
/// see docs/core-package-plan.md M4.
const CORE_ROUTED_COMMANDS: [&str; 23] = [
    "tend_board_get",
    "tend_session_enter",
    "tend_session_detach",
    "tend_session_move",
    "tend_working_session_prepare",
    "tend_session_review_prepare",
    "tend_session_upload_prepare",
    "tend_journal_get",
    // M4b: the local leg of these four `tend`-shelling commands is handled by
    // @tend/core; the remote (SSH) leg stays native via `request_is_remote`
    // and the per-command `if` blocks below.
    "tend_session_close",
    "tend_working_session_start",
    "tend_monitor_runtime",
    "tend_scaffold",
    // M4c: five commands with no prior Node handler, now implemented in
    // @tend/core. Local requests route through the core pass-through; remote
    // legs stay native (guarded by `request_is_remote` and the per-command `if`
    // blocks below).
    "tend_models",
    "tend_execute_intent",
    "tend_list_prs",
    "tend_session_suggest_name",
    "tend_session_rename",
    // M4d/M4e: the local leg of these six session-scoped commands is handled by
    // @tend/core (it loads the trusted board state itself and runs the ported
    // tend_authz rebind). Remote (SSH) legs stay native via `request_is_remote`
    // and the per-command `if` blocks below.
    "tend_session_review_snapshot",
    "tend_session_review_decide",
    "tend_session_upload_transfer",
    "tend_session_files_list",
    "tend_session_file_preview",
    "tend_session_feedback",
];

pub fn dispatch_tend(
    request: &DispatchRequest,
    terminal_state: &TerminalManagerState,
    journal_tail_state: &JournalTailState,
) -> IpcResult {
    // M4 pass-through: core-implemented commands go to the @tend/core
    // dispatcher. `persist_focus_local` side effects are preserved for the
    // two focus-mutating commands, matching the native path exactly.
    if CORE_ROUTED_COMMANDS.contains(&request.command.as_str())
        && !tend_core_dispatch::request_is_remote(&request.request)
    {
        return match tend_core_dispatch::dispatch_via_core(&request.command, &request.request) {
            Ok(envelope) => {
                if envelope.get("ok") == Some(&Value::Bool(true)) {
                    let data = envelope.get("data").cloned().unwrap_or(Value::Null);
                    if request.command == "tend_session_enter"
                        || request.command == "tend_session_detach"
                    {
                        persist_focus_local(&request.request, &data);
                    }
                    ipc_success(data)
                } else {
                    ipc_error(
                        envelope
                            .get("code")
                            .and_then(Value::as_str)
                            .unwrap_or("TEND_COMMAND_FAILED"),
                        envelope
                            .get("message")
                            .and_then(Value::as_str)
                            .unwrap_or("Tend command failed"),
                    )
                }
            }
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_board_get" {
        return match tend_state::load_tend_app_state(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_enter" {
        return match tend_session::enter_context_session(&request.request) {
            Ok(value) => {
                persist_focus_local(&request.request, &value);
                ipc_success(value)
            }
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_detach" {
        return match tend_session::detach_context_session(&request.request) {
            Ok(value) => {
                persist_focus_local(&request.request, &value);
                ipc_success(value)
            }
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_move" {
        return match tend_workspace::move_context_session(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_close" {
        return match tend_workspace::close_context_session(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_working_session_prepare" {
        return match tend_workspace::prepare_working_context_session(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_working_session_start" {
        return match tend_workspace::start_working_context_session(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_monitor_runtime" {
        return match tend_workspace::run_monitor_runtime(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_scaffold" {
        return match tend_workspace::scaffold_context(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_models" {
        return match tend_models::list_models(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_execute_intent" {
        return match tend_intent::execute_intent(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_list_prs" {
        return match tend_pr::list_context_prs(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_journal_get" {
        return match tend_journal::journal_get(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_journal_subscribe" {
        return match tend_journal::journal_subscribe(&journal_tail_state.0, &request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_journal_unsubscribe" {
        return match tend_journal::journal_unsubscribe(&journal_tail_state.0, &request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_suggest_name" {
        return match tend_name::suggest_session_name(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_ssh_hosts" {
        return match tend_ssh::ssh_hosts(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_ssh_connect" {
        // Fail-fast connectivity probe when a remote profile is selected: warms
        // the SSH master and surfaces host-key/auth errors with a clear reason.
        let mut runner = tend_transport::ProcessProbeRunner;
        return match tend_transport::connect_profile(&request.request, &mut runner) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_provision_remote" {
        // Explicit "Set up remote": push the embedded tend CLI onto the request's
        // SSH remote and migrate any old islands state, over the same transport the
        // board uses.
        let mut runner = tend_provision::ProcessProvisionRunner;
        return match tend_provision::provision_remote(&request.request, &mut runner) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_rename" {
        return match tend_rename::rename_session(&request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_upload_prepare" {
        let state = match tend_state::load_tend_app_state(&request.request) {
            Ok(value) => value,
            Err(error) => return ipc_error(&error.code, &error.message),
        };
        return match tend_upload::prepare_authorized_session_file_upload(
            &request.request,
            &state,
        ) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_upload_transfer" {
        let state = match tend_state::load_tend_app_state(&request.request) {
            Ok(value) => value,
            Err(error) => return ipc_error(&error.code, &error.message),
        };
        return match tend_upload::transfer_authorized_session_file_upload(
            &request.request,
            &state,
        ) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_file_preview" {
        let state = match tend_state::load_tend_app_state(&request.request) {
            Ok(value) => value,
            Err(error) => return ipc_error(&error.code, &error.message),
        };
        return match tend_file::preview_authorized_session_file(&request.request, &state) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_files_list" {
        let state = match tend_state::load_tend_app_state(&request.request) {
            Ok(value) => value,
            Err(error) => return ipc_error(&error.code, &error.message),
        };
        return match tend_file::list_authorized_session_files(&request.request, &state) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_review_prepare" {
        let state = match tend_state::load_tend_app_state(&request.request) {
            Ok(value) => value,
            Err(error) => return ipc_error(&error.code, &error.message),
        };
        return match tend_review::prepare_authorized_session_review(&request.request, &state) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_review_snapshot" {
        let state = match tend_state::load_tend_app_state(&request.request) {
            Ok(value) => value,
            Err(error) => return ipc_error(&error.code, &error.message),
        };
        return match tend_review::snapshot_authorized_session_review(&request.request, &state) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_review_decide" {
        let state = match tend_state::load_tend_app_state(&request.request) {
            Ok(value) => value,
            Err(error) => return ipc_error(&error.code, &error.message),
        };
        return match tend_review::decide_authorized_session_review(&request.request, &state) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_feedback" {
        let state = match tend_state::load_tend_app_state(&request.request) {
            Ok(value) => value,
            Err(error) => return ipc_error(&error.code, &error.message),
        };
        return match tend_feedback::post_authorized_session_feedback(&request.request, &state) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_terminal_attach" {
        // Terminal rule (core-package-plan M4): core decides, Rust executes.
        // For local requests the authorized attach request is computed by
        // @tend/core (tend_session_terminal_plan); this arm only spawns the
        // PTY it is handed. Remote attaches keep the native authz path until
        // the transport stack ports.
        if !tend_core_dispatch::request_is_remote(&request.request) {
            let plan = match tend_core_dispatch::dispatch_via_core(
                "tend_session_terminal_plan",
                &request.request,
            ) {
                Ok(envelope) if envelope.get("ok") == Some(&Value::Bool(true)) => {
                    envelope.get("data").cloned().unwrap_or(Value::Null)
                }
                Ok(envelope) => {
                    return ipc_error(
                        envelope
                            .get("code")
                            .and_then(Value::as_str)
                            .unwrap_or("TEND_COMMAND_FAILED"),
                        envelope
                            .get("message")
                            .and_then(Value::as_str)
                            .unwrap_or("terminal attach plan failed"),
                    )
                }
                Err(error) => return ipc_error(&error.code, &error.message),
            };
            let mut manager = terminal_state
                .0
                .lock()
                .unwrap_or_else(|poison| poison.into_inner());
            let mut spawner = tend_terminal::PortablePtySpawner;
            return match tend_terminal::attach_terminal(&mut manager, &mut spawner, &plan) {
                Ok(value) => ipc_success(value),
                Err(error) => ipc_error(&error.code, &error.message),
            };
        }
        let state = match tend_state::load_tend_app_state(&request.request) {
            Ok(value) => value,
            Err(error) => return ipc_error(&error.code, &error.message),
        };
        let mut manager = terminal_state
            .0
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        let mut spawner = tend_terminal::PortablePtySpawner;
        return match tend_terminal::attach_authorized_terminal(
            &mut manager,
            &mut spawner,
            &request.request,
            &state,
        ) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_terminal_write" {
        let mut manager = terminal_state
            .0
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        return match tend_terminal::write_terminal(&mut manager, &request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_terminal_resize" {
        let mut manager = terminal_state
            .0
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        return match tend_terminal::resize_terminal(&mut manager, &request.request) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    if request.command == "tend_session_terminal_close" {
        let state = match tend_state::load_tend_app_state(&request.request) {
            Ok(value) => value,
            Err(error) => return ipc_error(&error.code, &error.message),
        };
        let mut manager = terminal_state
            .0
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        let mut runner = tend_terminal::ProcessCommandRunner;
        return match tend_terminal::close_authorized_terminal(
            &mut manager,
            &mut runner,
            &request.request,
            &state,
        ) {
            Ok(value) => ipc_success(value),
            Err(error) => ipc_error(&error.code, &error.message),
        };
    }
    ipc_error(
        "UNKNOWN_COMMAND",
        &format!("Unknown tend command: {}", request.command),
    )
}

fn ipc_success(data: Value) -> IpcResult {
    IpcResult::Success { ok: true, data }
}

fn ipc_error(code: &str, message: &str) -> IpcResult {
    IpcResult::Error {
        ok: false,
        code: code.to_string(),
        message: message.to_string(),
    }
}

fn main() {
    // Finder launches inherit launchd's bare PATH — adopt the login shell's
    // PATH first so node/pi/gh spawns resolve like they do from a terminal.
    tend_env::adopt_login_shell_path();
    let mut args = std::env::args().skip(1);
    if matches!(args.next().as_deref(), Some("serve")) {
        let addr = args.next();
        tend_serve::run_serve(addr).expect("tend serve failed");
        return;
    }

    tauri::Builder::default()
        .setup(|app| {
            let sink: Arc<dyn tend_terminal::EventSink + Send + Sync> =
                Arc::new(AppHandleSink(app.handle().clone()));
            app.manage(TerminalManagerState(Arc::new(Mutex::new(
                tend_terminal::TerminalManager::new(Arc::clone(&sink)),
            ))));
            // The journal tail rides the same AppHandle emit seam as terminal output.
            app.manage(JournalTailState(Arc::new(
                tend_journal::JournalTailManager::new(sink),
            )));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            backend_status,
            tend_command_names,
            tend_dispatch
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Tend Tauri shell");
}

#[cfg(test)]
mod focus_persist_tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    struct NoopSink;
    impl tend_terminal::EventSink for NoopSink {
        fn emit(&self, _name: &str, _payload: Value) {}
    }

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("contexts-focus-{tag}-{nanos}"));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn persist_focus_local_writes_cleared_focus_for_local_transport() {
        let dir = temp_dir("local");
        let request = json!({ "stateDir": dir.to_string_lossy() });
        // A detach result clears the focused session.
        let result = json!({ "focus": { "sessionId": Value::Null, "updatedAt": "2026-06-23T00:00:00.000Z" } });
        persist_focus_local(&request, &result);

        let written: Value =
            serde_json::from_slice(&std::fs::read(dir.join("focus.json")).unwrap()).unwrap();
        assert_eq!(written["sessionId"], Value::Null);

        // A subsequent board load over the same state dir must NOT report a focus.
        let board = tend_state::load_tend_app_state(&request).expect("board loads");
        assert!(board.get("focusedSession").is_none() || board["focusedSession"].is_null());
    }

    #[test]
    fn persist_focus_local_is_a_noop_for_remote_transport() {
        let dir = temp_dir("remote");
        let request = json!({ "stateDir": dir.to_string_lossy(), "sshTarget": "devbox" });
        let result =
            json!({ "focus": { "sessionId": "work-1", "updatedAt": "2026-06-23T00:00:00.000Z" } });
        persist_focus_local(&request, &result);
        assert!(
            !dir.join("focus.json").exists(),
            "remote focus must not be written locally"
        );
    }

    #[test]
    fn dispatch_routes_generation_scoped_journal_unsubscribe() {
        let sink: Arc<dyn tend_terminal::EventSink + Send + Sync> = Arc::new(NoopSink);
        let terminal_state = TerminalManagerState(Arc::new(Mutex::new(
            tend_terminal::TerminalManager::new(Arc::clone(&sink)),
        )));
        let journal_state = JournalTailState(Arc::new(tend_journal::JournalTailManager::new(sink)));

        let result = dispatch_tend(
            &DispatchRequest {
                command: "tend_journal_unsubscribe".to_string(),
                request: json!({ "subscriptionId": 1 }),
            },
            &terminal_state,
            &journal_state,
        );

        match result {
            IpcResult::Success { ok, data } => {
                assert!(ok);
                assert_eq!(data["unsubscribed"], false);
            }
            IpcResult::Error { code, .. } => panic!("unsubscribe dispatch failed: {code}"),
        }
    }
}
