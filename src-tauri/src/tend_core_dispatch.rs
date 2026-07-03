// tend_core_dispatch.rs
//
// The generic pass-through that demotes native Rust command implementations
// (core-package-plan M4): `build.rs` bun-bundles the @tend/core dispatcher
// (`packages/core/src/tend-command-cli.mjs`) into a single self-contained
// `.mjs`, this module embeds it, installs it content-gated under
// `~/.pi/tend/bin/`, and runs `node <bundle> <command>` with the request JSON
// on stdin. The dispatcher prints the exact same IPC envelope the native
// handlers produce (`{ok:true,data}` / `{ok:false,code,message}`), so
// `dispatch_tend` can route a command here without the renderer noticing.
//
// Rust decides nothing on this path — core decides, this module executes.

use serde_json::Value;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// The @tend/core command dispatcher, bundled by `build.rs`.
pub const CORE_DISPATCH_BUNDLE: &str =
    include_str!(concat!(env!("OUT_DIR"), "/tend-command-cli.bundle.mjs"));

const BIN_SUBDIR: &str = "bin";
const BUNDLE_FILE: &str = "tend-command-cli.mjs";

#[derive(Debug)]
pub struct CoreDispatchError {
    pub code: String,
    pub message: String,
}

impl CoreDispatchError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

fn default_install_dir() -> Result<PathBuf, CoreDispatchError> {
    let home = std::env::var("HOME")
        .map_err(|_| CoreDispatchError::new("NO_HOME", "HOME is not set"))?;
    Ok(Path::new(&home).join(".pi").join("tend").join(BIN_SUBDIR))
}

/// Write the embedded dispatcher bundle into `dir` (content-gated: skip the
/// write when the on-disk copy already matches). Returns the bundle path.
pub fn ensure_core_dispatch_installed(dir: &Path) -> Result<PathBuf, CoreDispatchError> {
    let bundle_path = dir.join(BUNDLE_FILE);
    let current = std::fs::read_to_string(&bundle_path).unwrap_or_default();
    if current != CORE_DISPATCH_BUNDLE {
        std::fs::create_dir_all(dir).map_err(|error| {
            CoreDispatchError::new(
                "CORE_DISPATCH_INSTALL_FAILED",
                format!("Could not create {}: {error}", dir.display()),
            )
        })?;
        std::fs::write(&bundle_path, CORE_DISPATCH_BUNDLE).map_err(|error| {
            CoreDispatchError::new(
                "CORE_DISPATCH_INSTALL_FAILED",
                format!("Could not write {}: {error}", bundle_path.display()),
            )
        })?;
    }
    Ok(bundle_path)
}

/// Run one command through the @tend/core dispatcher and return the raw IPC
/// envelope it printed. `node` resolution matches the app's existing runtime
/// requirement (the `tend` CLI it already spawns is a `#!/usr/bin/env node`
/// script), so no new dependency is introduced.
pub fn dispatch_via_core(command: &str, request: &Value) -> Result<Value, CoreDispatchError> {
    let install_dir = default_install_dir()?;
    dispatch_via_core_at(&install_dir, command, request)
}

pub fn dispatch_via_core_at(
    install_dir: &Path,
    command: &str,
    request: &Value,
) -> Result<Value, CoreDispatchError> {
    let bundle_path = ensure_core_dispatch_installed(install_dir)?;

    let mut child = Command::new("node")
        .arg(&bundle_path)
        .arg(command)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| {
            CoreDispatchError::new(
                "CORE_DISPATCH_SPAWN_FAILED",
                format!("Could not run node for {command}: {error}"),
            )
        })?;

    let request_json = request.to_string();
    if let Some(stdin) = child.stdin.as_mut() {
        stdin.write_all(request_json.as_bytes()).map_err(|error| {
            CoreDispatchError::new(
                "CORE_DISPATCH_IO_FAILED",
                format!("Could not send request to core dispatcher: {error}"),
            )
        })?;
    }
    drop(child.stdin.take());

    let output = child.wait_with_output().map_err(|error| {
        CoreDispatchError::new(
            "CORE_DISPATCH_IO_FAILED",
            format!("Could not read core dispatcher output: {error}"),
        )
    })?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let envelope_line = stdout
        .lines()
        .rev()
        .find(|line| !line.trim().is_empty())
        .unwrap_or_default();
    match serde_json::from_str::<Value>(envelope_line) {
        Ok(envelope) if envelope.get("ok").is_some() => Ok(envelope),
        _ => {
            let stderr = String::from_utf8_lossy(&output.stderr);
            Err(CoreDispatchError::new(
                "CORE_DISPATCH_BAD_ENVELOPE",
                format!(
                    "core dispatcher for {command} produced no IPC envelope (exit {:?}); stderr: {}",
                    output.status.code(),
                    stderr.trim(),
                ),
            ))
        }
    }
}

/// True when the request addresses a remote transport (mirrors the
/// `sshTarget` / `transport.target` convention every native handler uses).
/// Remote legs stay native until the transport stack itself is ported —
/// mechanical migration scaffolding, tracked by the boundary allowlist.
pub fn request_is_remote(request: &Value) -> bool {
    request
        .get("sshTarget")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .is_some()
        || request
            .get("transport")
            .and_then(|transport| transport.get("target"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .is_some()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "tend-core-dispatch-{tag}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn installs_the_bundle_content_gated() {
        let dir = temp_dir("install");
        let path = ensure_core_dispatch_installed(&dir).expect("install");
        let written = std::fs::read_to_string(&path).expect("read bundle");
        assert_eq!(written, CORE_DISPATCH_BUNDLE);
        // Second call is a no-op (same content).
        let again = ensure_core_dispatch_installed(&dir).expect("reinstall");
        assert_eq!(again, path);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn unknown_command_round_trips_an_error_envelope() {
        let dir = temp_dir("unknown");
        let envelope = dispatch_via_core_at(&dir, "terrarium_habitat_run", &json!({}))
            .expect("dispatcher runs");
        assert_eq!(envelope.get("ok"), Some(&Value::Bool(false)));
        assert!(envelope.get("code").and_then(Value::as_str).is_some());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn board_get_round_trips_a_success_envelope_for_an_empty_state_dir() {
        let dir = temp_dir("board");
        let state_dir = dir.join("state");
        std::fs::create_dir_all(state_dir.join("contexts")).expect("state dir");
        let envelope = dispatch_via_core_at(
            &dir,
            "tend_board_get",
            &json!({ "stateDir": state_dir.to_string_lossy() }),
        )
        .expect("dispatcher runs");
        assert_eq!(
            envelope.get("ok"),
            Some(&Value::Bool(true)),
            "unexpected envelope: {envelope}"
        );
        assert!(envelope.get("data").is_some());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn board_get_matches_the_native_implementation_byte_for_byte() {
        // The equivalence lock for the M4 swap: same state dir, native Rust
        // loader vs @tend/core dispatcher, identical JSON out.
        let dir = temp_dir("parity");
        let state_dir = dir.join("state");
        std::fs::create_dir_all(state_dir.join("contexts").join("alpha")).expect("state dir");
        std::fs::write(
            state_dir.join("contexts").join("alpha").join("context.json"),
            r#"{"kind":"context","id":"alpha","name":"Alpha","createdAt":"2026-07-01T00:00:00.000Z"}"#,
        )
        .expect("context file");
        let request = json!({ "stateDir": state_dir.to_string_lossy() });

        let native = crate::tend_state::load_tend_app_state(&request).expect("native board");
        let envelope =
            dispatch_via_core_at(&dir, "tend_board_get", &request).expect("core board");
        assert_eq!(envelope.get("ok"), Some(&Value::Bool(true)));
        assert_eq!(
            envelope.get("data").expect("data"),
            &native,
            "core and native board_get diverged"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn terminal_plan_matches_the_native_authz_byte_for_byte() {
        // The terminal-rule equivalence lock: for the same state, the core
        // plan command returns exactly what the native authz rehydration
        // produced before the swap.
        let dir = temp_dir("terminal-plan");
        let state_dir = dir.join("state");
        std::fs::create_dir_all(state_dir.join("contexts")).expect("contexts dir");
        std::fs::create_dir_all(state_dir.join("sessions")).expect("sessions dir");
        std::fs::write(
            state_dir.join("contexts").join("alpha.json"),
            r#"{"kind":"context","id":"alpha","name":"Alpha","createdAt":"2026-07-01T00:00:00.000Z"}"#,
        )
        .expect("context file");
        std::fs::write(
            state_dir.join("sessions").join("sess-1.json"),
            r#"{"kind":"session","id":"sess-1","contextId":"alpha","name":"quirky-otter","status":"running","createdAt":"2026-07-01T00:00:00.000Z","updatedAt":"2026-07-01T00:00:00.000Z"}"#,
        )
        .expect("session file");
        let request = json!({
            "stateDir": state_dir.to_string_lossy(),
            "sessionId": "sess-1",
            "workspacePath": "/forged/elsewhere",
            "cols": 120,
            "rows": 40
        });

        let state = crate::tend_state::load_tend_app_state(&request).expect("state");
        let native = crate::tend_authz::focused_session_request(
            &request,
            &state,
            &[],
            &["terminalTransport"],
        )
        .unwrap_or_else(|error| panic!("native authz failed: {} {}", error.code, error.message));
        let envelope = dispatch_via_core_at(&dir, "tend_session_terminal_plan", &request)
            .expect("core plan");
        assert_eq!(
            envelope.get("ok"),
            Some(&Value::Bool(true)),
            "unexpected envelope: {envelope}"
        );
        assert_eq!(
            envelope.get("data").expect("data"),
            &native,
            "core terminal plan diverged from native authz"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn remote_requests_are_detected() {
        assert!(request_is_remote(&json!({ "sshTarget": "dev@box" })));
        assert!(request_is_remote(
            &json!({ "transport": { "target": "dev@box" } })
        ));
        assert!(!request_is_remote(&json!({ "sshTarget": "  " })));
        assert!(!request_is_remote(&json!({})));
    }
}
