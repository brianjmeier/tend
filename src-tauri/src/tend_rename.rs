// tend_rename.rs
//
// `tend_session_rename` — atomically rewrite a session record's `name` field.
//
// This is the "agent gives it a better name" half of automatic session naming.
// A session is born with a placeholder creature name; once it has real context
// (a prompt), the renderer asks gemma for a better name and calls this command to
// persist it. The write is local-only and goes through the SAME state directory
// the board reads (`<stateDir>/sessions/<id>.json`), resolved with the same
// traversal guard as `board_get`, so the next render reflects the new name.
//
// Authority comes from disk, not the request: we locate the session file by
// matching the record's own `id` (filenames are slugs, not guaranteed to equal
// the id), load THAT record, set `name`, and write it back atomically via a
// temp-file + rename — the exact pattern `persist_focus_local` uses for
// `focus.json`. The request only supplies the id and the desired name; it can
// never inject other fields into the record. Remote (SSH) sessions are owned by
// the tend CLI on the devbox, so a transport/sshTarget request is a no-op
// rather than a spurious local write.

use std::fs;
use std::path::PathBuf;

use serde_json::{json, Value};

use crate::tend_state::resolve_state_dir;

/// A session name is a handful of words; cap it so a bad upstream value cannot
/// bloat the record.
const MAX_NAME_LEN: usize = 80;

#[derive(Debug)]
pub struct RenameError {
    pub code: String,
    pub message: String,
}

impl RenameError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

pub fn rename_session(request: &Value) -> Result<Value, RenameError> {
    // Remote sessions are owned by the tend CLI on the devbox; renaming is a
    // best-effort local convenience, so we decline (not fail) for remote.
    if request.get("transport").is_some() || request.get("sshTarget").is_some() {
        return Err(RenameError::new(
            "RENAME_NOT_LOCAL",
            "session rename is only supported for local sessions",
        ));
    }

    let session_id = required_string(request, "sessionId")?;
    let name = sanitize_name(required_string(request, "name")?);
    if name.is_empty() {
        return Err(RenameError::new(
            "INVALID_REQUEST",
            "name must contain at least one usable character",
        ));
    }

    let state_dir = resolve_state_dir(request)
        .map_err(|error| RenameError::new(&error.code, error.message))?;
    let sessions_dir = state_dir.join("sessions");

    let (path, mut record) = find_session_file(&sessions_dir, &session_id)?;
    let object = record.as_object_mut().ok_or_else(|| {
        RenameError::new("INVALID_SESSION_RECORD", "session record is not an object")
    })?;
    object.insert("name".to_string(), Value::String(name.clone()));

    write_atomic(&path, &record)?;

    Ok(json!({ "sessionId": session_id, "name": name }))
}

fn required_string(request: &Value, field: &str) -> Result<String, RenameError> {
    request
        .get(field)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .ok_or_else(|| RenameError::new("INVALID_REQUEST", format!("{field} is required")))
}

/// Trim to a single line and bound the length, so the stored name stays a clean
/// label regardless of what the model returned.
fn sanitize_name(value: String) -> String {
    value
        .lines()
        .next()
        .unwrap_or("")
        .trim()
        .chars()
        .take(MAX_NAME_LEN)
        .collect()
}

/// Locate the session JSON file whose record `id` matches `session_id`. The fast
/// path is `<id>.json`; otherwise we scan the directory (filenames are slugs and
/// are not guaranteed to equal the id) and match on the record's own id.
fn find_session_file(
    sessions_dir: &std::path::Path,
    session_id: &str,
) -> Result<(PathBuf, Value), RenameError> {
    let direct = sessions_dir.join(format!("{session_id}.json"));
    if let Some(record) = read_session_record(&direct, session_id) {
        return Ok((direct, record));
    }

    let entries = fs::read_dir(sessions_dir).map_err(|_| {
        RenameError::new(
            "SESSION_NOT_FOUND",
            format!("Context session not found: {session_id}"),
        )
    })?;
    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }
        if let Some(record) = read_session_record(&path, session_id) {
            return Ok((path, record));
        }
    }
    Err(RenameError::new(
        "SESSION_NOT_FOUND",
        format!("Context session not found: {session_id}"),
    ))
}

fn read_session_record(path: &std::path::Path, session_id: &str) -> Option<Value> {
    let bytes = fs::read(path).ok()?;
    let value = serde_json::from_slice::<Value>(&bytes).ok()?;
    let matches = value
        .get("id")
        .and_then(Value::as_str)
        .map(str::trim)
        .is_some_and(|id| id == session_id);
    matches.then_some(value)
}

/// Temp-file + rename, mirroring `persist_focus_local`: the reader never sees a
/// half-written record.
fn write_atomic(path: &std::path::Path, record: &Value) -> Result<(), RenameError> {
    let bytes = serde_json::to_vec_pretty(record).map_err(|error| {
        RenameError::new("RENAME_SERIALIZE_FAILED", error.to_string())
    })?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, &bytes)
        .map_err(|error| RenameError::new("RENAME_WRITE_FAILED", error.to_string()))?;
    fs::rename(&tmp, path)
        .map_err(|error| RenameError::new("RENAME_WRITE_FAILED", error.to_string()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_state_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("contexts-rename-{tag}-{nanos}"));
        fs::create_dir_all(dir.join("sessions")).unwrap();
        dir
    }

    fn write_session(dir: &std::path::Path, file: &str, record: Value) {
        fs::write(
            dir.join("sessions").join(file),
            format!("{}\n", serde_json::to_string_pretty(&record).unwrap()),
        )
        .unwrap();
    }

    #[test]
    fn renames_session_by_matching_record_id() {
        let dir = temp_state_dir("match");
        write_session(
            &dir,
            "work-1.json",
            json!({
                "id": "work-1",
                "contextId": "working",
                "name": "griffin",
                "status": "running"
            }),
        );

        let result = rename_session(&json!({
            "stateDir": dir.to_string_lossy(),
            "sessionId": "work-1",
            "name": "rls-policy-review"
        }))
        .expect("rename succeeds");
        assert_eq!(result["name"], "rls-policy-review");

        let stored: Value = serde_json::from_slice(
            &fs::read(dir.join("sessions").join("work-1.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(stored["name"], "rls-policy-review");
        // Other fields are preserved.
        assert_eq!(stored["contextId"], "working");
        assert_eq!(stored["status"], "running");
    }

    #[test]
    fn finds_session_when_filename_is_not_the_id() {
        let dir = temp_state_dir("slug");
        write_session(
            &dir,
            "working-manual-abc.json",
            json!({ "id": "work-7", "contextId": "working", "name": "phoenix" }),
        );

        let result = rename_session(&json!({
            "stateDir": dir.to_string_lossy(),
            "sessionId": "work-7",
            "name": "auth-flow"
        }))
        .expect("rename succeeds via scan");
        assert_eq!(result["name"], "auth-flow");

        let stored: Value = serde_json::from_slice(
            &fs::read(dir.join("sessions").join("working-manual-abc.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(stored["name"], "auth-flow");
    }

    #[test]
    fn sanitizes_and_bounds_the_name() {
        let dir = temp_state_dir("sanitize");
        write_session(
            &dir,
            "s.json",
            json!({ "id": "s", "contextId": "working" }),
        );
        let long = "x".repeat(200);
        let result = rename_session(&json!({
            "stateDir": dir.to_string_lossy(),
            "sessionId": "s",
            "name": format!("  first-line\nsecond {long}")
        }))
        .expect("rename succeeds");
        assert_eq!(result["name"], "first-line");
    }

    #[test]
    fn missing_session_is_an_error() {
        let dir = temp_state_dir("missing");
        let err = rename_session(&json!({
            "stateDir": dir.to_string_lossy(),
            "sessionId": "nope",
            "name": "whatever"
        }))
        .expect_err("missing session rejected");
        assert_eq!(err.code, "SESSION_NOT_FOUND");
    }

    #[test]
    fn remote_transport_is_declined() {
        let err = rename_session(&json!({
            "sessionId": "work-1",
            "name": "x",
            "sshTarget": "devbox"
        }))
        .expect_err("remote rename declined");
        assert_eq!(err.code, "RENAME_NOT_LOCAL");
    }

    #[test]
    fn blank_name_is_rejected() {
        let dir = temp_state_dir("blank");
        write_session(&dir, "s.json", json!({ "id": "s", "contextId": "working" }));
        let err = rename_session(&json!({
            "stateDir": dir.to_string_lossy(),
            "sessionId": "s",
            "name": "   "
        }))
        .expect_err("blank name rejected");
        assert_eq!(err.code, "INVALID_REQUEST");
    }
}
