use std::collections::BTreeMap;

use serde_json::{json, Map, Value};

use crate::tend_util::string_field;

#[derive(Debug)]
pub struct SessionError {
    pub code: String,
    pub message: String,
}

impl SessionError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

pub fn enter_context_session(request: &Value) -> Result<Value, SessionError> {
    let state = require_state(request.get("state"))?;
    let session_id = required_string(request, "sessionId")?;
    let sessions = flatten_sessions(state);
    let target = sessions
        .iter()
        .find(|session| string_field(session, "id") == Some(session_id.as_str()))
        .ok_or_else(|| {
            SessionError::new(
                "SESSION_NOT_FOUND",
                format!("Context session not found: {session_id}"),
            )
        })?;
    require_attachable(target)?;

    let now = timestamp(request.get("now"));
    let previous_focus_id = state
        .get("focus")
        .and_then(|focus| string_field(focus, "sessionId"));
    let alive_pids = alive_pids(request.get("alivePids"));
    let next_sessions = sessions
        .into_iter()
        .map(|session| {
            if string_field(&session, "id") == Some(session_id.as_str()) {
                let mut object = session.as_object().cloned().unwrap_or_default();
                object.insert("status".to_string(), Value::String("focused".to_string()));
                object.insert("lastFocusedAt".to_string(), Value::String(now.clone()));
                object.insert("updatedAt".to_string(), Value::String(now.clone()));
                return Value::Object(object);
            }
            if previous_focus_id.is_some_and(|id| string_field(&session, "id") == Some(id))
                && string_field(&session, "status") == Some("focused")
            {
                let mut object = session.as_object().cloned().unwrap_or_default();
                object.insert(
                    "status".to_string(),
                    Value::String(if pid_alive(&session, &alive_pids) {
                        "running".to_string()
                    } else {
                        "waiting".to_string()
                    }),
                );
                object.insert("updatedAt".to_string(), Value::String(now.clone()));
                return Value::Object(object);
            }
            session
        })
        .collect::<Vec<_>>();
    let session = next_sessions
        .iter()
        .find(|session| string_field(session, "id") == Some(session_id.as_str()))
        .cloned()
        .unwrap_or_else(|| json!({}));
    let focus = json!({ "sessionId": session_id, "updatedAt": now });
    let contexts = replace_board_sessions(state, &next_sessions);

    Ok(json!({
        "focus": focus,
        "session": session,
        "sessions": next_sessions,
        "contexts": contexts,
    }))
}

pub fn detach_context_session(request: &Value) -> Result<Value, SessionError> {
    let state = require_state(request.get("state"))?;
    let session_id = required_string(request, "sessionId")?;
    let session = find_session(state, &session_id)?;
    require_attachable(&session)?;

    let now = timestamp(request.get("now"));
    let background = request
        .get("background")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    let prompt = request
        .get("prompt")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty());

    let mut next_object = session.as_object().cloned().unwrap_or_default();
    next_object.insert("status".to_string(), Value::String("running".to_string()));
    if let Some(pid) = background
        .get("pid")
        .and_then(Value::as_i64)
        .or_else(|| session.get("pid").and_then(Value::as_i64))
    {
        next_object.insert("pid".to_string(), json!(pid));
    }
    if let Some(rpc) = merged_rpc(&session, &background) {
        next_object.insert("rpc".to_string(), rpc);
    }
    if let Some(started_at) = background
        .get("startedAt")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .or_else(|| string_field(&session, "lastStartedAt"))
    {
        next_object.insert(
            "lastStartedAt".to_string(),
            Value::String(started_at.to_string()),
        );
    }
    if let Some(prompt) = prompt.or_else(|| string_field(&session, "lastPrompt")) {
        next_object.insert("lastPrompt".to_string(), Value::String(prompt.to_string()));
    }
    next_object.remove("lastError");
    next_object.insert("updatedAt".to_string(), Value::String(now.clone()));

    let next_session = Value::Object(next_object);
    let sessions = replace_session(flatten_sessions(state), &next_session)?;
    let focus = clear_focused_session(state.get("focus"), &session_id, &now);
    let contexts = replace_board_sessions(state, &sessions);

    Ok(json!({
        "focus": focus,
        "session": next_session,
        "shouldKeepProcessRunning": true,
        "sessions": sessions,
        "contexts": contexts,
    }))
}

fn require_state(value: Option<&Value>) -> Result<&Value, SessionError> {
    let state = value.ok_or_else(|| {
        SessionError::new("INVALID_STATE", "Context app state with contexts is required")
    })?;
    if !state.get("contexts").is_some_and(Value::is_array) {
        return Err(SessionError::new(
            "INVALID_STATE",
            "Context app state with contexts is required",
        ));
    }
    Ok(state)
}

fn required_string(request: &Value, field: &str) -> Result<String, SessionError> {
    request
        .get(field)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .ok_or_else(|| SessionError::new("INVALID_REQUEST", format!("{field} is required")))
}

fn require_attachable(session: &Value) -> Result<(), SessionError> {
    if string_field(session, "piSessionFile").is_none() {
        let id = string_field(session, "id").unwrap_or("unknown");
        return Err(SessionError::new(
            "SESSION_NOT_ATTACHABLE",
            format!("Context session {id} has no Pi session file"),
        ));
    }
    Ok(())
}

fn find_session(state: &Value, session_id: &str) -> Result<Value, SessionError> {
    flatten_sessions(state)
        .into_iter()
        .find(|session| string_field(session, "id") == Some(session_id))
        .ok_or_else(|| {
            SessionError::new(
                "SESSION_NOT_FOUND",
                format!("Context session not found: {session_id}"),
            )
        })
}

fn flatten_sessions(state: &Value) -> Vec<Value> {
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
        .cloned()
        .collect()
}

fn replace_session(
    sessions: Vec<Value>,
    updated: &Value,
) -> Result<Vec<Value>, SessionError> {
    let updated_id = string_field(updated, "id").unwrap_or_default();
    let mut replaced = false;
    let next = sessions
        .into_iter()
        .map(|session| {
            if string_field(&session, "id") == Some(updated_id) {
                replaced = true;
                updated.clone()
            } else {
                session
            }
        })
        .collect::<Vec<_>>();
    if !replaced {
        return Err(SessionError::new(
            "SESSION_NOT_FOUND",
            format!("Context session not found: {updated_id}"),
        ));
    }
    Ok(next)
}

fn replace_board_sessions(state: &Value, sessions: &[Value]) -> Vec<Value> {
    let mut by_context: BTreeMap<String, Vec<Value>> = BTreeMap::new();
    for session in sessions {
        if let Some(context_id) = string_field(session, "contextId") {
            by_context
                .entry(context_id.to_string())
                .or_default()
                .push(session.clone());
        }
    }
    state
        .get("contexts")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|context| {
            let context_id = string_field(context, "id").unwrap_or_default();
            let mut object = context.as_object().cloned().unwrap_or_default();
            object.insert(
                "sessions".to_string(),
                Value::Array(by_context.get(context_id).cloned().unwrap_or_default()),
            );
            Value::Object(object)
        })
        .collect()
}

fn clear_focused_session(focus: Option<&Value>, session_id: &str, now: &str) -> Value {
    let current_id = focus.and_then(|value| string_field(value, "sessionId"));
    if current_id == Some(session_id) {
        return json!({ "updatedAt": now });
    }
    let mut object = Map::new();
    if let Some(id) = current_id {
        object.insert("sessionId".to_string(), Value::String(id.to_string()));
    }
    if let Some(updated_at) = focus.and_then(|value| string_field(value, "updatedAt")) {
        object.insert(
            "updatedAt".to_string(),
            Value::String(updated_at.to_string()),
        );
    }
    Value::Object(object)
}

fn merged_rpc(session: &Value, background: &Map<String, Value>) -> Option<Value> {
    let base = session.get("rpc").and_then(Value::as_object);
    let override_rpc = background.get("rpc").and_then(Value::as_object);
    match (base, override_rpc) {
        (None, None) => None,
        (base, override_rpc) => {
            let mut object = base.cloned().unwrap_or_default();
            if let Some(override_rpc) = override_rpc {
                for (key, value) in override_rpc {
                    object.insert(key.clone(), value.clone());
                }
            }
            Some(Value::Object(object))
        }
    }
}

fn alive_pids(value: Option<&Value>) -> Vec<i64> {
    value
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_i64)
        .collect()
}

fn pid_alive(session: &Value, alive_pids: &[i64]) -> bool {
    session
        .get("pid")
        .and_then(Value::as_i64)
        .is_some_and(|pid| alive_pids.contains(&pid))
}

fn timestamp(value: Option<&Value>) -> String {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|duration| format!("{}Z", duration.as_secs()))
                .unwrap_or_else(|_| "0Z".to_string())
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: &str = "2026-06-16T00:00:00.000Z";

    #[test]
    fn enter_focuses_target_and_demotes_previous_focused_session() {
        let state = fixture_state();
        let result = enter_context_session(&json!({
            "state": state,
            "sessionId": "work-1",
            "alivePids": [42],
            "now": NOW
        }))
        .expect("enter succeeds");

        assert_eq!(result["focus"]["sessionId"], "work-1");
        assert_eq!(result["session"]["status"], "focused");
        assert_eq!(result["session"]["lastFocusedAt"], NOW);
        assert_eq!(
            result["sessions"]
                .as_array()
                .unwrap()
                .iter()
                .find(|session| session["id"] == "review-1")
                .unwrap()["status"],
            "running"
        );
        assert_eq!(result["contexts"][0]["sessions"][0]["id"], "work-1");
    }

    #[test]
    fn enter_demotes_stale_previous_focus_to_waiting() {
        let result = enter_context_session(&json!({
            "state": fixture_state(),
            "sessionId": "work-1",
            "alivePids": [],
            "now": NOW
        }))
        .expect("enter succeeds");

        assert_eq!(
            result["sessions"]
                .as_array()
                .unwrap()
                .iter()
                .find(|session| session["id"] == "review-1")
                .unwrap()["status"],
            "waiting"
        );
    }

    #[test]
    fn detach_keeps_process_running_and_clears_focus() {
        let result = detach_context_session(&json!({
            "state": fixture_state(),
            "sessionId": "review-1",
            "background": {
                "pid": 99,
                "rpc": { "socket": "review.sock" },
                "startedAt": NOW
            },
            "prompt": "keep reviewing",
            "now": NOW
        }))
        .expect("detach succeeds");

        assert_eq!(result["focus"]["sessionId"], Value::Null);
        assert_eq!(result["focus"]["updatedAt"], NOW);
        assert_eq!(result["session"]["status"], "running");
        assert_eq!(result["session"]["pid"], 99);
        assert_eq!(result["session"]["rpc"]["socket"], "review.sock");
        assert_eq!(result["session"]["lastStartedAt"], NOW);
        assert_eq!(result["session"]["lastPrompt"], "keep reviewing");
        assert_eq!(result["session"]["lastError"], Value::Null);
        assert_eq!(result["shouldKeepProcessRunning"], true);
    }

    #[test]
    fn attachable_sessions_must_have_pi_session_files() {
        let mut state = fixture_state();
        state["contexts"][0]["sessions"][0]
            .as_object_mut()
            .unwrap()
            .remove("piSessionFile");
        let err = enter_context_session(&json!({
            "state": state,
            "sessionId": "work-1",
            "now": NOW
        }))
        .expect_err("missing session file should reject");
        assert_eq!(err.code, "SESSION_NOT_ATTACHABLE");
    }

    fn fixture_state() -> Value {
        json!({
            "focus": { "sessionId": "review-1", "updatedAt": "2026-06-15T00:00:00.000Z" },
            "contexts": [
                {
                    "id": "working",
                    "name": "Working Context",
                    "sessions": [
                        {
                            "id": "work-1",
                            "contextId": "working",
                            "status": "waiting",
                            "piSessionFile": "/tmp/work-1.json",
                            "updatedAt": "2026-06-14T00:00:00.000Z"
                        }
                    ]
                },
                {
                    "id": "reviewers",
                    "name": "Reviewers Context",
                    "sessions": [
                        {
                            "id": "review-1",
                            "contextId": "reviewers",
                            "status": "focused",
                            "pid": 42,
                            "piSessionFile": "/tmp/review-1.json",
                            "rpc": { "existing": true },
                            "lastError": "old error",
                            "updatedAt": "2026-06-15T00:00:00.000Z"
                        }
                    ]
                }
            ]
        })
    }
}
