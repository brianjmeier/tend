//! Shared authorization for session-scoped context commands.
//!
//! Several command modules (`tend_terminal`, `tend_review`,
//! `tend_upload`, `tend_file`) must re-bind an incoming request to a
//! canonical session record before acting on it: a renderer can ask to operate on
//! any session that EXISTS in the trusted backend `state`, but the workspace path,
//! ssh target/options and transport are resolved from that trusted record, never
//! from the request. This module owns that strip-and-rebind so the security-critical
//! logic lives in one place; each caller maps [`AuthzError`] into its own module
//! error type, preserving existing error codes.
//!
//! Which session the window is "attached"/"focused" on is a LOCAL, per-window
//! concern (the renderer owns it), so this authority does NOT require the request
//! to target a single backend-tracked focused session — only that the session is
//! real (in the board). That keeps the model identical for local and remote (ssh)
//! sessions, whose focus would otherwise live on the devbox.

use serde_json::Value;

use crate::tend_util::string_field;

/// Error raised while authorizing a session-scoped request. Callers map the
/// `code`/`message` into their own module error type so error codes stay stable.
pub struct AuthzError {
    pub code: &'static str,
    pub message: String,
}

impl AuthzError {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

/// Re-bind a session-scoped request to its canonical session record.
///
/// Strips caller-forged `workspacePath`/`sshTarget`/`sshOptions`/`transport`
/// (plus any `extra_removed_fields`, e.g. review's `gitCommand`), looks the
/// requested session up in the trusted board (rejecting `SESSION_NOT_FOUND` if it
/// isn't there), then re-attaches the trusted session record and transport from
/// `state`. `transport_fields` names the session-level transport objects to prefer
/// (e.g. `["terminalTransport"]`) before falling back to the top-level
/// `state.transport`. Attachment is a local, per-window concern, so this does NOT
/// require the session to be the one backend state marks "focused".
pub fn focused_session_request(
    request: &Value,
    state: &Value,
    extra_removed_fields: &[&str],
    transport_fields: &[&str],
) -> Result<Value, AuthzError> {
    let session_id = request
        .get("sessionId")
        .and_then(Value::as_str)
        .or_else(|| {
            request
                .get("session")
                .and_then(|session| string_field(session, "id"))
        })
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| AuthzError::new("INVALID_SESSION", "sessionId is required"))?;
    // Attachment is a local, per-window concern — the window decides which session it
    // shows — so any session that EXISTS in the trusted, backend-loaded board may be
    // operated on. We re-bind it to that canonical record below (stripping caller-forged
    // workspace/transport), which is the actual security boundary. We deliberately do
    // NOT require it to be the single "focused" session: that old model could not work
    // for remote sessions, whose focus lives on the devbox and is never set by merely
    // attaching. A session absent from the board is rejected as SESSION_NOT_FOUND.
    let session = find_state_session(state, session_id)?;
    let mut object = request.as_object().cloned().unwrap_or_default();
    object.remove("workspacePath");
    object.remove("sshTarget");
    object.remove("sshOptions");
    object.remove("transport");
    for field in extra_removed_fields {
        object.remove(*field);
    }
    object.insert("session".to_string(), session.clone());
    if let Some(transport) = canonical_transport(state, &session, transport_fields) {
        object.insert("transport".to_string(), transport);
    }
    Ok(Value::Object(object))
}

fn find_state_session(state: &Value, session_id: &str) -> Result<Value, AuthzError> {
    flatten_state_sessions(state)
        .into_iter()
        .find(|session| string_field(session, "id") == Some(session_id))
        .cloned()
        .ok_or_else(|| {
            AuthzError::new(
                "SESSION_NOT_FOUND",
                format!("Context session not found: {session_id}"),
            )
        })
}

fn flatten_state_sessions(state: &Value) -> Vec<&Value> {
    state
        .get("contexts")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .flat_map(|context| {
            context
                .get("sessions")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
        })
        .collect()
}

fn canonical_transport(state: &Value, session: &Value, session_fields: &[&str]) -> Option<Value> {
    session_fields
        .iter()
        .find_map(|field| session.get(*field).filter(|value| value.is_object()).cloned())
        .or_else(|| {
            state
                .get("transport")
                .filter(|value| value.is_object())
                .cloned()
        })
}

