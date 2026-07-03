use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{json, Map, Value};

use crate::tend_transport::{
    resolve_profile, run_recovered, transport_for, ExecSpec, ProcessRecoveryRunner, RecoveryError,
    RunPlan, Transport, TransportError, REMOTE_USER_BIN_PATH,
};
use crate::tend_util::{first_non_empty, has_parent_traversal, normalize_path, string_field};

#[derive(Debug)]
pub struct StateError {
    pub code: String,
    pub message: String,
}

impl StateError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

pub fn load_tend_app_state(request: &Value) -> Result<Value, StateError> {
    let state = load_context_board_state(request)?;
    app_state_from_board_state(state)
}

fn app_state_from_board_state(state: Value) -> Result<Value, StateError> {
    let sessions = flatten_sessions(&state);
    let monitors = flatten_monitors(&state);
    let focused_session = state
        .get("focus")
        .and_then(|focus| focus.get("sessionId"))
        .and_then(Value::as_str)
        .and_then(|id| {
            sessions
                .iter()
                .find(|session| string_field(session, "id") == Some(id))
        })
        .cloned();
    let background_sessions = sessions
        .iter()
        .filter(|session| string_field(session, "status") == Some("running"))
        .count();

    let mut object = state.as_object().cloned().unwrap_or_default();
    if let Some(session) = focused_session.as_ref() {
        object.insert("focusedSession".to_string(), session.clone());
    }
    let mut summary = Map::new();
    summary.insert(
        "contexts".to_string(),
        json!(state
            .get("contexts")
            .and_then(Value::as_array)
            .map_or(0, Vec::len)),
    );
    summary.insert("sessions".to_string(), json!(sessions.len()));
    summary.insert("monitors".to_string(), json!(monitors.len()));
    summary.insert(
        "runningSchedulers".to_string(),
        json!(monitors
            .iter()
            .filter(|monitor| {
                monitor
                    .get("scheduler")
                    .and_then(|scheduler| string_field(scheduler, "status"))
                    == Some("running")
            })
            .count()),
    );
    summary.insert("backgroundSessions".to_string(), json!(background_sessions));
    if let Some(focused_session_id) = focused_session
        .as_ref()
        .and_then(|session| string_field(session, "id"))
    {
        summary.insert(
            "focusedSessionId".to_string(),
            Value::String(focused_session_id.to_string()),
        );
    }
    object.insert("summary".to_string(), Value::Object(summary));
    Ok(Value::Object(object))
}

fn load_context_board_state(request: &Value) -> Result<Value, StateError> {
    if let Some(target) = ssh_target(request)? {
        return load_remote_context_board_state(request, &target);
    }

    let state_dir = resolve_state_dir(request)?;
    let contexts = list_records(&state_dir.join("contexts"), |record| {
        string_field(record, "kind") == Some("context")
    });
    let inboxes = list_records(&state_dir.join("inboxes"), |record| {
        string_field(record, "kind") == Some("inbox")
    });
    let monitors = list_records(&state_dir.join("monitors"), |record| {
        string_field(record, "kind") == Some("monitor")
    });
    let schedulers = list_records(&state_dir.join("scheduler"), |record| {
        string_field(record, "monitorId").is_some()
    });
    let mut sessions = list_records(&state_dir.join("sessions"), is_session_record);
    sessions.sort_by(compare_updated_desc);
    sessions.truncate(positive_limit(request.get("sessionLimit"), 50));

    let focus = read_json(&state_dir.join("focus.json")).unwrap_or_else(|| json!({}));
    let event_limit = positive_limit(request.get("eventLimit"), 25);
    let inboxes_by_id: BTreeMap<String, Value> = inboxes
        .into_iter()
        .filter_map(|inbox| {
            let id = string_field(&inbox, "id")?.to_string();
            Some((id, inbox))
        })
        .collect();
    let schedulers_by_monitor: BTreeMap<String, Value> = schedulers
        .into_iter()
        .filter_map(|scheduler| {
            let id = string_field(&scheduler, "monitorId")?.to_string();
            Some((id, scheduler))
        })
        .collect();
    let monitors_by_context = group_records_by_field(monitors, "contextId");
    let sessions_by_context = group_sessions_by_context(sessions);

    let mut contexts = contexts;
    contexts.sort_by(compare_name_or_id);
    let contexts = contexts
        .into_iter()
        .map(|context| {
            let context_id = string_field(&context, "id").unwrap_or_default().to_string();
            let mut object = context.as_object().cloned().unwrap_or_default();
            object.insert(
                "sessions".to_string(),
                Value::Array(
                    sessions_by_context
                        .get(&context_id)
                        .cloned()
                        .unwrap_or_default(),
                ),
            );
            object.insert(
                "boardSections".to_string(),
                Value::Array(board_sections_for_context(
                    &state_dir,
                    &context,
                    &inboxes_by_id,
                    event_limit,
                )),
            );
            object.insert(
                "monitors".to_string(),
                Value::Array(monitor_summaries_for_context(
                    &state_dir,
                    monitors_by_context
                        .get(&context_id)
                        .cloned()
                        .unwrap_or_default(),
                    &inboxes_by_id,
                    &schedulers_by_monitor,
                )),
            );
            // A UI Context holds UI Elements (not sessions): agent contexts "draw" into
            // it by emitting events to its draw inbox. Aggregate those into uiElements,
            // newest-wins per elementId, so a redraw replaces (never stacks) its prior
            // version. Static UI Contexts that seed uiElements inline are left as-is.
            if string_field(&context, "contextKind") == Some("ui") {
                object.insert(
                    "uiElements".to_string(),
                    Value::Array(ui_elements_for_context(&state_dir, &context, event_limit)),
                );
            }
            Value::Object(object)
        })
        .collect::<Vec<_>>();

    let mut focus_object = Map::new();
    if let Some(session_id) = string_field(&focus, "sessionId") {
        focus_object.insert(
            "sessionId".to_string(),
            Value::String(session_id.to_string()),
        );
    }
    if let Some(updated_at) = string_field(&focus, "updatedAt") {
        focus_object.insert(
            "updatedAt".to_string(),
            Value::String(updated_at.to_string()),
        );
    }

    Ok(json!({
        "stateDir": state_dir.to_string_lossy(),
        "focus": Value::Object(focus_object),
        "contexts": contexts,
    }))
}

fn load_remote_context_board_state(
    request: &Value,
    target: &str,
) -> Result<Value, StateError> {
    let remote_state_dir = remote_state_dir(request)?;
    let (transport, plan) =
        remote_board_command(request, target, remote_state_dir.as_deref())?;
    // One-shot over the SSH master with a single automatic reconnect: if the
    // master dropped (sleep/network blip) the wrapper tears the stale socket down,
    // re-probes, and retries once. An unrecoverable drop reaches the renderer as a
    // classified SSH_* code; everything else keeps the REMOTE_BOARD_FAILED shape.
    let mut runner = ProcessRecoveryRunner;
    let output = run_recovered(&plan, transport.as_ref(), &mut runner).map_err(|error| {
        match error {
            RecoveryError::Spawn(message) => StateError::new(
                "REMOTE_BOARD_FAILED",
                format!("Could not run remote tend board command: {message}"),
            ),
            RecoveryError::Ssh(err) => StateError::new(&err.code, err.message),
        }
    })?;
    if !output.success {
        let stderr = output.stderr.trim();
        let stdout = output.stdout.trim();
        return Err(StateError::new(
            "REMOTE_BOARD_FAILED",
            first_non_empty(&[stderr, stdout]).unwrap_or("remote tend board command failed"),
        ));
    }
    remote_board_state_from_cli_json(&output.stdout, target, remote_state_dir.as_deref())
}

fn remote_board_state_from_cli_json(
    raw: &str,
    target: &str,
    remote_state_dir: Option<&str>,
) -> Result<Value, StateError> {
    let parsed = serde_json::from_str::<Value>(raw).map_err(|error| {
        StateError::new(
            "REMOTE_BOARD_INVALID_JSON",
            format!("Remote tend board JSON was invalid: {error}"),
        )
    })?;
    let rows = parsed
        .get("contexts")
        .and_then(Value::as_array)
        .ok_or_else(|| {
            StateError::new(
                "REMOTE_BOARD_INVALID_JSON",
                "Remote tend board JSON must include contexts",
            )
        })?;
    let sessions = parsed
        .get("sessions")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let focused_session_id = rows
        .iter()
        .find_map(|row| string_field(row, "focusedSessionId").map(ToString::to_string))
        .or_else(|| {
            sessions
                .iter()
                .find(|session| string_field(session, "status") == Some("focused"))
                .and_then(|session| string_field(session, "id"))
                .map(ToString::to_string)
        });
    let contexts = rows
        .iter()
        .filter_map(|row| {
            let mut object = row.as_object().cloned()?;
            let context_id = object.get("id").and_then(Value::as_str)?.to_string();
            let row_sessions = object
                .remove("sessionRows")
                .and_then(|value| value.as_array().cloned())
                .unwrap_or_else(|| {
                    sessions
                        .iter()
                        .filter(|session| {
                            string_field(session, "contextId") == Some(context_id.as_str())
                        })
                        .cloned()
                        .collect()
                });
            object.insert("sessions".to_string(), Value::Array(row_sessions));
            Some(Value::Object(object))
        })
        .collect::<Vec<_>>();

    let mut focus = Map::new();
    if let Some(session_id) = focused_session_id {
        focus.insert("sessionId".to_string(), Value::String(session_id));
    }

    Ok(json!({
        "stateDir": remote_state_dir.unwrap_or("~/.pi/tend"),
        "transport": { "kind": "ssh", "target": target },
        "focus": Value::Object(focus),
        "contexts": contexts,
    }))
}

/// Build `tend board --json` to run on the devbox through the SSH transport.
/// `target` is ignored — the transport re-resolves it from the request — and the
/// master/keepalive/option-allowlist plumbing now lives there (and reads
/// `sshOptions` from both the flat and nested `transport` shapes). Returns the
/// transport alongside the plan so the caller can drive it through
/// `run_recovered` (the transport supplies the teardown/probe argv for reconnect).
fn remote_board_command(
    request: &Value,
    _target: &str,
    remote_state_dir: Option<&str>,
) -> Result<(Box<dyn Transport>, RunPlan), StateError> {
    let contexts =
        std::env::var("PI_TEND_BOARD_COMMAND").unwrap_or_else(|_| "tend".to_string());
    let contexts = contexts.trim().to_string();
    let profile = resolve_profile(request).map_err(state_err)?;
    let transport = transport_for(&profile).map_err(state_err)?;
    let mut spec = ExecSpec::new(contexts, vec!["board".to_string(), "--json".to_string()])
        .env("PATH", REMOTE_USER_BIN_PATH);
    if let Some(dir) = remote_state_dir {
        spec = spec.env("PI_TEND_HOME", dir.to_string());
    }
    let plan = transport.plan(&spec).map_err(state_err)?;
    Ok((transport, RunPlan::new(plan.command, plan.args)))
}

fn state_err(error: TransportError) -> StateError {
    StateError::new(&error.code, error.message)
}

pub fn resolve_state_dir(request: &Value) -> Result<PathBuf, StateError> {
    let raw = request
        .get("stateDir")
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .map(str::trim)
        .map(ToString::to_string)
        .unwrap_or_else(default_state_dir);
    if has_parent_traversal(&raw) {
        return Err(StateError::new(
            "STATE_DIR_ESCAPE",
            "Pi context state directory must not contain parent traversal",
        ));
    }
    let base = request
        .get("baseDir")
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let absolute = if Path::new(&raw).is_absolute() {
        PathBuf::from(raw)
    } else {
        base.join(raw)
    };
    let normalized = normalize_path(&absolute);
    if !normalized.is_absolute() {
        return Err(StateError::new(
            "INVALID_STATE_DIR",
            "Pi context state directory must resolve to an absolute path",
        ));
    }
    Ok(normalized)
}

fn ssh_target(request: &Value) -> Result<Option<String>, StateError> {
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
        return Err(StateError::new(
            "INVALID_SSH_TARGET",
            "sshTarget must be a plain host or user@host",
        ));
    }
    Ok(Some(target.to_string()))
}

fn remote_state_dir(request: &Value) -> Result<Option<String>, StateError> {
    // Deliberately NO fallback to `stateDir` (the LOCAL machine's dir) — see
    // tend_transport::remote_state_dir. Absent means the devbox default.
    let raw = request
        .get("remoteStateDir")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let Some(raw) = raw else {
        return Ok(None);
    };
    if raw.contains('\n') || raw.contains('\r') {
        return Err(StateError::new(
            "INVALID_REMOTE_STATE_DIR",
            "remoteStateDir cannot contain newlines",
        ));
    }
    if has_parent_traversal(raw) {
        return Err(StateError::new(
            "REMOTE_STATE_DIR_ESCAPE",
            "remoteStateDir must not contain parent traversal",
        ));
    }
    Ok(Some(raw.to_string()))
}

fn default_state_dir() -> String {
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home)
        .join(".pi")
        .join("tend")
        .to_string_lossy()
        .to_string()
}

// Collect the UI Elements for a UI Context. Static contexts seed `uiElements` inline
// and are honored as authored. Otherwise agents draw by emitting events to the
// context's draw inbox (`drawInbox`, defaulting to the context id); each event carries
// `{ elementId, sourceContext, html, data }`. Newest event per elementId wins (a
// redraw replaces its prior version), capped at `event_limit` distinct elements.
fn ui_elements_for_context(state_dir: &Path, context: &Value, event_limit: usize) -> Vec<Value> {
    if let Some(seed) = context.get("uiElements").and_then(Value::as_array) {
        return seed.clone();
    }
    let Some(draw_inbox) = string_field(context, "drawInbox").or_else(|| string_field(context, "id"))
    else {
        return Vec::new();
    };
    let dir = state_dir.join("events").join(storage_name(draw_inbox));
    let mut events = list_records(&dir, |record| {
        string_field(record, "inboxId") == Some(draw_inbox)
    });
    events.sort_by(compare_updated_desc);

    let mut seen = BTreeSet::new();
    let mut elements = Vec::new();
    for event in events {
        let element_id = string_field(&event, "elementId").or_else(|| string_field(&event, "id"));
        // Collapse by elementId, keeping the newest (already sorted desc). An event
        // with no id can't collapse, so it stands on its own.
        if let Some(id) = element_id {
            if !seen.insert(id.to_string()) {
                continue;
            }
        }
        let mut element = Map::new();
        if let Some(id) = element_id {
            element.insert("id".to_string(), Value::String(id.to_string()));
        }
        if let Some(source) = string_field(&event, "sourceContext") {
            element.insert(
                "sourceContext".to_string(),
                Value::String(source.to_string()),
            );
        }
        if let Some(html) = event.get("html") {
            element.insert("html".to_string(), html.clone());
        }
        if let Some(data) = event.get("data") {
            element.insert("data".to_string(), data.clone());
        }
        elements.push(Value::Object(element));
        if elements.len() >= event_limit {
            break;
        }
    }
    elements
}

fn monitor_summaries_for_context(
    state_dir: &Path,
    mut monitors: Vec<Value>,
    inboxes_by_id: &BTreeMap<String, Value>,
    schedulers_by_monitor: &BTreeMap<String, Value>,
) -> Vec<Value> {
    monitors.sort_by(compare_name_or_id);
    monitors
        .into_iter()
        .map(|monitor| {
            let monitor_id = string_field(&monitor, "id").unwrap_or_default().to_string();
            let context_id = string_field(&monitor, "contextId")
                .unwrap_or_default()
                .to_string();
            let inbox_id = monitor_inbox_id(&monitor);
            let scheduler = schedulers_by_monitor.get(&monitor_id);
            let mut object = Map::new();
            object.insert("id".to_string(), Value::String(monitor_id.clone()));
            object.insert(
                "name".to_string(),
                Value::String(
                    string_field(&monitor, "name")
                        .unwrap_or(monitor_id.as_str())
                        .to_string(),
                ),
            );
            object.insert("contextId".to_string(), Value::String(context_id));
            insert_string_field(&mut object, "sourceType", &monitor);
            insert_string_field(&mut object, "sourceId", &monitor);
            object.insert("inboxId".to_string(), Value::String(inbox_id.clone()));
            object.insert(
                "enabled".to_string(),
                Value::Bool(
                    monitor
                        .get("enabled")
                        .and_then(Value::as_bool)
                        .unwrap_or(true),
                ),
            );
            insert_cloned_field(&mut object, "intervalMs", &monitor);
            insert_cloned_field(&mut object, "lastTickAt", &monitor);
            insert_cloned_field(&mut object, "lastRunId", &monitor);
            object.insert(
                "routeCount".to_string(),
                json!(monitor
                    .get("routes")
                    .and_then(Value::as_array)
                    .map_or(0, Vec::len)),
            );
            if let Some(inbox) = inboxes_by_id.get(&inbox_id) {
                object.insert("inbox".to_string(), inbox.clone());
            }
            object.insert("events".to_string(), inbox_event_counts(state_dir, &inbox_id));
            object.insert(
                "scheduler".to_string(),
                scheduler_summary_for_monitor(state_dir, &monitor, scheduler),
            );
            insert_cloned_field(&mut object, "updatedAt", &monitor);
            Value::Object(object)
        })
        .collect()
}

fn scheduler_summary_for_monitor(
    state_dir: &Path,
    monitor: &Value,
    scheduler: Option<&Value>,
) -> Value {
    let monitor_id = string_field(monitor, "id").unwrap_or_default();
    let inbox_id = monitor_inbox_id(monitor);
    let mut object = Map::new();
    object.insert("monitorId".to_string(), Value::String(monitor_id.to_string()));
    object.insert(
        "status".to_string(),
        Value::String(
            scheduler
                .and_then(|record| string_field(record, "status"))
                .unwrap_or("stopped")
                .to_string(),
        ),
    );
    insert_scheduler_or_monitor_field(&mut object, "intervalMs", scheduler, monitor);
    insert_scheduler_or_monitor_field(&mut object, "lastTickAt", scheduler, monitor);
    if let Some(record) = scheduler {
        insert_cloned_field(&mut object, "nextTickAt", record);
        insert_cloned_field(&mut object, "consecutiveFailures", record);
        insert_cloned_field(&mut object, "backoffMs", record);
        insert_cloned_field(&mut object, "lastError", record);
        insert_cloned_field(&mut object, "lastSkipAt", record);
        insert_cloned_field(&mut object, "lastSkipReason", record);
        insert_cloned_field(&mut object, "updatedAt", record);
    }
    object
        .entry("consecutiveFailures".to_string())
        .or_insert_with(|| json!(0));
    object
        .entry("backoffMs".to_string())
        .or_insert_with(|| json!(0));
    object.insert(
        "locked".to_string(),
        Value::Bool(scheduler.and_then(|record| record.get("lock")).is_some()),
    );
    object.insert(
        "circuit".to_string(),
        scheduler
            .and_then(|record| record.get("circuit"))
            .cloned()
            .unwrap_or_else(|| json!({ "state": "closed", "consecutiveFailures": 0 })),
    );
    object.insert(
        "deadLetters".to_string(),
        json!(count_dead_letters(state_dir, &inbox_id)),
    );
    Value::Object(object)
}

fn inbox_event_counts(state_dir: &Path, inbox_id: &str) -> Value {
    let dir = state_dir.join("events").join(storage_name(inbox_id));
    let events = list_records(&dir, |record| {
        string_field(record, "inboxId") == Some(inbox_id)
    });
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    for event in events {
        let status = string_field(&event, "status").unwrap_or("pending");
        *counts.entry(status.to_string()).or_default() += 1;
    }
    let open = counts.get("pending").copied().unwrap_or(0)
        + counts.get("routed").copied().unwrap_or(0)
        + counts.get("failed").copied().unwrap_or(0);
    let mut object = Map::new();
    for (status, count) in counts {
        object.insert(status, json!(count));
    }
    object.insert("open".to_string(), json!(open));
    object.insert(
        "deadLetters".to_string(),
        json!(count_dead_letters(state_dir, inbox_id)),
    );
    Value::Object(object)
}

fn count_dead_letters(state_dir: &Path, inbox_id: &str) -> usize {
    let dir = state_dir.join("dead-letter").join(storage_name(inbox_id));
    list_records(&dir, |record| {
        string_field(record, "inboxId") == Some(inbox_id)
    })
    .len()
}

fn monitor_inbox_id(monitor: &Value) -> String {
    if let Some(inbox_id) = string_field(monitor, "inboxId") {
        return inbox_id.to_string();
    }
    if let Some(context_id) = string_field(monitor, "contextId") {
        return format!("{context_id}-inbox");
    }
    "inbox".to_string()
}

fn insert_string_field(object: &mut Map<String, Value>, field: &str, source: &Value) {
    if let Some(value) = string_field(source, field) {
        object.insert(field.to_string(), Value::String(value.to_string()));
    }
}

fn insert_cloned_field(object: &mut Map<String, Value>, field: &str, source: &Value) {
    if let Some(value) = source.get(field) {
        object.insert(field.to_string(), value.clone());
    }
}

fn insert_scheduler_or_monitor_field(
    object: &mut Map<String, Value>,
    field: &str,
    scheduler: Option<&Value>,
    monitor: &Value,
) {
    if let Some(value) = scheduler
        .and_then(|record| record.get(field))
        .or_else(|| monitor.get(field))
    {
        object.insert(field.to_string(), value.clone());
    }
}

fn board_sections_for_context(
    state_dir: &Path,
    context: &Value,
    inboxes_by_id: &BTreeMap<String, Value>,
    event_limit: usize,
) -> Vec<Value> {
    context
        .get("board")
        .and_then(|board| board.get("sections"))
        .and_then(Value::as_array)
        .map(|sections| {
            sections
                .iter()
                .map(|section| {
                    board_section_for_config(state_dir, section, inboxes_by_id, event_limit)
                })
                .collect()
        })
        .unwrap_or_default()
}

fn board_section_for_config(
    state_dir: &Path,
    section: &Value,
    inboxes_by_id: &BTreeMap<String, Value>,
    event_limit: usize,
) -> Value {
    let inbox_id = string_field(section, "inboxId");
    let statuses = section
        .get("statuses")
        .and_then(Value::as_array)
        .map(|values| {
            values
                .iter()
                .filter_map(Value::as_str)
                .map(ToString::to_string)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let limit = positive_limit(section.get("limit"), event_limit);
    let events = inbox_id
        .map(|id| {
            let dir = state_dir.join("events").join(storage_name(id));
            let mut events = list_records(&dir, |record| {
                if string_field(record, "inboxId") != Some(id) {
                    return false;
                }
                statuses.is_empty()
                    || string_field(record, "status")
                        .is_some_and(|status| statuses.iter().any(|candidate| candidate == status))
            });
            events.sort_by(compare_updated_desc);
            events.truncate(limit);
            events
        })
        .unwrap_or_default();

    let mut object = Map::new();
    object.insert("config".to_string(), section.clone());
    if let Some(id) = inbox_id {
        if let Some(inbox) = inboxes_by_id.get(id) {
            object.insert("inbox".to_string(), inbox.clone());
        }
    }
    object.insert("events".to_string(), Value::Array(events));
    Value::Object(object)
}

fn list_records<F>(dir: &Path, predicate: F) -> Vec<Value>
where
    F: Fn(&Value) -> bool,
{
    let Ok(metadata) = fs::metadata(dir) else {
        return Vec::new();
    };
    if !metadata.is_dir() {
        return Vec::new();
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| path.extension().and_then(|ext| ext.to_str()) == Some("json"))
        .filter_map(|path| read_json(&path))
        .filter(|record| record.is_object() && predicate(record))
        .collect()
}

fn read_json(path: &Path) -> Option<Value> {
    let bytes = fs::read(path).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn is_session_record(record: &Value) -> bool {
    record.is_object()
        && string_field(record, "id").is_some()
        && string_field(record, "contextId").is_some()
}

fn group_sessions_by_context(sessions: Vec<Value>) -> BTreeMap<String, Vec<Value>> {
    group_records_by_field(sessions, "contextId")
}

fn group_records_by_field(records: Vec<Value>, field: &str) -> BTreeMap<String, Vec<Value>> {
    let mut groups: BTreeMap<String, Vec<Value>> = BTreeMap::new();
    for record in records {
        if let Some(context_id) = string_field(&record, field) {
            groups
                .entry(context_id.to_string())
                .or_default()
                .push(record);
        }
    }
    groups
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

fn flatten_monitors(state: &Value) -> Vec<Value> {
    state
        .get("contexts")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .flat_map(|context| {
            context
                .get("monitors")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
        })
        .cloned()
        .collect()
}

fn compare_name_or_id(left: &Value, right: &Value) -> std::cmp::Ordering {
    let left_key = string_field(left, "name")
        .or_else(|| string_field(left, "id"))
        .unwrap_or_default();
    let right_key = string_field(right, "name")
        .or_else(|| string_field(right, "id"))
        .unwrap_or_default();
    left_key.cmp(right_key)
}

fn compare_updated_desc(left: &Value, right: &Value) -> std::cmp::Ordering {
    let left_key = string_field(left, "updatedAt")
        .or_else(|| string_field(left, "createdAt"))
        .unwrap_or_default();
    let right_key = string_field(right, "updatedAt")
        .or_else(|| string_field(right, "createdAt"))
        .unwrap_or_default();
    right_key.cmp(left_key)
}

fn positive_limit(value: Option<&Value>, fallback: usize) -> usize {
    value
        .and_then(Value::as_u64)
        .filter(|number| *number > 0)
        .map(|number| number.min(500) as usize)
        .unwrap_or(fallback)
}

fn storage_name(value: &str) -> String {
    let cleaned = value
        .trim()
        .to_lowercase()
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-') {
                ch
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .to_string();
    let truncated = cleaned.chars().take(80).collect::<String>();
    if truncated.is_empty() {
        "record".to_string()
    } else {
        truncated
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    const NOW: &str = "2026-06-16T00:00:00.000Z";

    #[test]
    fn loads_app_board_state_with_focus_sections_and_summary() {
        let state_dir = make_state_fixture();
        let result =
            load_tend_app_state(&json!({ "stateDir": state_dir })).expect("state loads");

        assert_eq!(result["summary"]["contexts"], 2);
        assert_eq!(result["summary"]["sessions"], 3);
        assert_eq!(result["summary"]["monitors"], 1);
        assert_eq!(result["summary"]["runningSchedulers"], 1);
        assert_eq!(result["summary"]["backgroundSessions"], 1);
        assert_eq!(result["summary"]["focusedSessionId"], "review-1");
        assert_eq!(result["focusedSession"]["id"], "review-1");

        let contexts = result["contexts"].as_array().expect("contexts");
        assert_eq!(contexts[0]["id"], "reviewers");
        assert_eq!(contexts[0]["sessions"][0]["id"], "review-1");
        assert_eq!(contexts[0]["boardSections"][0]["inbox"]["id"], "review-inbox");
        assert_eq!(
            contexts[0]["boardSections"][0]["events"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(contexts[0]["monitors"][0]["id"], "review-monitor");
        assert_eq!(contexts[0]["monitors"][0]["inboxId"], "review-inbox");
        assert_eq!(contexts[0]["monitors"][0]["routeCount"], 1);
        assert_eq!(contexts[0]["monitors"][0]["events"]["ready"], 1);
        assert_eq!(contexts[0]["monitors"][0]["events"]["deadLetters"], 1);
        assert_eq!(contexts[0]["monitors"][0]["scheduler"]["status"], "running");
        assert_eq!(
            contexts[0]["monitors"][0]["scheduler"]["nextTickAt"],
            "2026-06-16T00:05:00.000Z"
        );
        assert_eq!(contexts[0]["monitors"][0]["scheduler"]["deadLetters"], 1);
        assert_eq!(contexts[1]["id"], "working");
    }

    #[test]
    fn applies_session_and_event_limits_before_grouping() {
        let state_dir = make_state_fixture();
        let result = load_tend_app_state(&json!({
            "stateDir": state_dir,
            "sessionLimit": 1,
            "eventLimit": 1
        }))
        .expect("state loads");

        assert_eq!(result["summary"]["sessions"], 1);
        assert_eq!(result["summary"]["focusedSessionId"], "review-1");
        assert_eq!(
            result["contexts"][0]["boardSections"][0]["events"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn rejects_parent_traversal_in_state_dir() {
        let err = load_tend_app_state(&json!({ "stateDir": "../contexts" }))
            .expect_err("must reject traversal");
        assert_eq!(err.code, "STATE_DIR_ESCAPE");
    }

    #[test]
    fn aggregates_ui_context_draw_events_collapsing_by_element_id() {
        let root = make_ui_context_fixture();
        let result = load_tend_app_state(&json!({ "stateDir": root })).expect("state loads");

        let context = &result["contexts"][0];
        assert_eq!(context["id"], "dashboard");
        let elements = context["uiElements"].as_array().expect("uiElements");
        // pr-481 was drawn twice; the newer draw replaces the older, leaving it + deploy.
        assert_eq!(elements.len(), 2);
        // Newest-first: pr-481 (NOW) ahead of deploy (older).
        assert_eq!(elements[0]["id"], "pr-481");
        assert_eq!(elements[0]["html"], "<p>new</p>");
        assert_eq!(elements[0]["data"]["pr"]["state"], "merged");
        assert_eq!(elements[0]["sourceContext"], "Reviewers");
        assert_eq!(elements[1]["id"], "deploy");
    }

    #[test]
    fn caps_ui_context_elements_at_event_limit() {
        let root = make_ui_context_fixture();
        let result = load_tend_app_state(&json!({ "stateDir": root, "eventLimit": 1 }))
            .expect("state loads");
        let elements = result["contexts"][0]["uiElements"]
            .as_array()
            .expect("uiElements");
        assert_eq!(elements.len(), 1);
        assert_eq!(elements[0]["id"], "pr-481");
    }

    #[test]
    fn honors_inline_seed_ui_elements_for_static_ui_contexts() {
        let root = std::env::temp_dir().join(format!(
            "pi-contexts-ui-seed-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(root.join("contexts")).unwrap();
        write_json(
            root.join("contexts").join("dashboard.json"),
            json!({
                "kind": "context",
                "contextKind": "ui",
                "id": "dashboard",
                "uiElements": [{ "id": "seeded", "html": "<p>seed</p>" }]
            }),
        );
        let result =
            load_tend_app_state(&json!({ "stateDir": root.to_string_lossy() })).expect("loads");
        let elements = result["contexts"][0]["uiElements"]
            .as_array()
            .expect("uiElements");
        assert_eq!(elements.len(), 1);
        assert_eq!(elements[0]["id"], "seeded");
    }

    fn make_ui_context_fixture() -> String {
        let root = std::env::temp_dir().join(format!(
            "pi-contexts-ui-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(root.join("contexts")).unwrap();
        fs::create_dir_all(root.join("events").join("dashboard")).unwrap();
        write_json(
            root.join("contexts").join("dashboard.json"),
            json!({
                "kind": "context",
                "contextKind": "ui",
                "id": "dashboard",
                "name": "Mission Control"
            }),
        );
        // Older draw of pr-481 — superseded by the newer one below.
        write_json(
            root.join("events").join("dashboard").join("evt-old.json"),
            json!({
                "id": "evt-old",
                "inboxId": "dashboard",
                "elementId": "pr-481",
                "sourceContext": "Reviewers",
                "html": "<p>old</p>",
                "data": { "pr": { "state": "open" } },
                "updatedAt": "2026-06-15T00:00:00.000Z"
            }),
        );
        // Newer draw of pr-481 — wins the collapse.
        write_json(
            root.join("events").join("dashboard").join("evt-new.json"),
            json!({
                "id": "evt-new",
                "inboxId": "dashboard",
                "elementId": "pr-481",
                "sourceContext": "Reviewers",
                "html": "<p>new</p>",
                "data": { "pr": { "state": "merged" } },
                "updatedAt": NOW
            }),
        );
        // A distinct element, drawn between the two pr-481 draws.
        write_json(
            root.join("events")
                .join("dashboard")
                .join("evt-deploy.json"),
            json!({
                "id": "evt-deploy",
                "inboxId": "dashboard",
                "elementId": "deploy",
                "sourceContext": "Working Context",
                "html": "<p>deploy</p>",
                "data": {},
                "updatedAt": "2026-06-15T12:00:00.000Z"
            }),
        );
        root.to_string_lossy().to_string()
    }

    #[test]
    fn adapts_remote_cli_board_json_into_app_state_shape() {
        let remote = remote_board_state_from_cli_json(
            &json!({
                "contexts": [
                    {
                        "id": "working",
                        "name": "Working Context",
                        "sessionRows": [
                            {
                                "id": "work-1",
                                "contextId": "working",
                                "status": "focused",
                                "workspacePath": "/srv/work",
                                "piSessionFile": "/srv/session.json"
                            }
                        ],
                        "boardSections": [
                            {
                                "id": "manual",
                                "title": "Manual",
                                "rows": [{ "id": "row-1", "title": "Ready" }]
                            }
                        ],
                        "focusedSessionId": "work-1"
                    }
                ],
                "sessions": []
            })
            .to_string(),
            "devbox",
            Some("/srv/pi/tend"),
        )
        .expect("remote board adapts");
        let result = app_state_from_board_state(remote).expect("app state enriches");

        assert_eq!(result["transport"]["target"], "devbox");
        assert_eq!(result["stateDir"], "/srv/pi/tend");
        assert_eq!(result["summary"]["contexts"], 1);
        assert_eq!(result["summary"]["sessions"], 1);
        assert_eq!(result["summary"]["focusedSessionId"], "work-1");
        assert_eq!(result["focusedSession"]["id"], "work-1");
        assert_eq!(result["contexts"][0]["sessions"][0]["id"], "work-1");
        assert_eq!(
            result["contexts"][0]["boardSections"][0]["rows"][0]["id"],
            "row-1"
        );
    }

    #[test]
    fn builds_ssh_board_command_and_rejects_unsafe_remote_inputs() {
        let (transport, plan) = remote_board_command(
            &json!({
                "sshTarget": "devbox",
                "remoteStateDir": "/srv/pi/tend",
                "sshOptions": ["ConnectTimeout=5"]
            }),
            "devbox",
            Some("/srv/pi/tend"),
        )
        .expect("command builds");

        assert!(transport.is_remote());
        let command = &plan.command;
        let args = &plan.args;
        assert_eq!(command, "ssh");
        assert_eq!(args[0], "-T");
        assert!(
            args.iter().any(|a| a.contains("ControlPath=")),
            "args: {args:?}"
        );
        assert!(args.iter().any(|a| a == "ConnectTimeout=5"));
        assert_eq!(args[args.len() - 2], "devbox");
        assert_eq!(
            args.last().unwrap(),
            "PATH=$HOME/.local/bin:$PATH PI_TEND_HOME='/srv/pi/tend' 'tend' 'board' '--json'"
        );

        let bad_target = ssh_target(&json!({ "sshTarget": "-N" })).expect_err("target rejects");
        assert_eq!(bad_target.code, "INVALID_SSH_TARGET");

        let bad_dir = remote_state_dir(&json!({ "remoteStateDir": "../contexts" }))
            .expect_err("remote traversal rejects");
        assert_eq!(bad_dir.code, "REMOTE_STATE_DIR_ESCAPE");

        // `.err()` drops the Ok tuple (which isn't Debug) so we can assert the code.
        let bad_option = remote_board_command(
            &json!({ "sshTarget": "devbox", "sshOptions": ["-oProxyCommand=evil"] }),
            "devbox",
            None,
        )
        .err()
        .expect("ssh option rejects");
        assert_eq!(bad_option.code, "INVALID_SSH_OPTION");

        let unsafe_option = remote_board_command(
            &json!({ "sshTarget": "devbox", "sshOptions": ["ProxyCommand=evil"] }),
            "devbox",
            None,
        )
        .err()
        .expect("proxy command rejects");
        assert_eq!(unsafe_option.code, "INVALID_SSH_OPTION");
    }

    fn make_state_fixture() -> String {
        let root = std::env::temp_dir().join(format!(
            "pi-contexts-rust-state-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(root.join("contexts")).unwrap();
        fs::create_dir_all(root.join("sessions")).unwrap();
        fs::create_dir_all(root.join("inboxes")).unwrap();
        fs::create_dir_all(root.join("monitors")).unwrap();
        fs::create_dir_all(root.join("scheduler")).unwrap();
        fs::create_dir_all(root.join("events").join("review-inbox")).unwrap();
        fs::create_dir_all(root.join("dead-letter").join("review-inbox")).unwrap();

        write_json(
            root.join("contexts").join("working.json"),
            json!({
                "kind": "context",
                "id": "working",
                "name": "Working Context"
            }),
        );
        write_json(
            root.join("contexts").join("reviewers.json"),
            json!({
                "kind": "context",
                "id": "reviewers",
                "name": "Reviewers Context",
                "board": {
                    "sections": [
                        { "id": "needs-review", "inboxId": "review-inbox", "statuses": ["ready"], "limit": 2 }
                    ]
                }
            }),
        );
        write_json(
            root.join("inboxes").join("review-inbox.json"),
            json!({
                "kind": "inbox",
                "id": "review-inbox",
                "name": "Review Inbox"
            }),
        );
        write_json(
            root.join("monitors").join("review-monitor.json"),
            json!({
                "kind": "monitor",
                "id": "review-monitor",
                "name": "Review Monitor",
                "contextId": "reviewers",
                "inboxId": "review-inbox",
                "enabled": true,
                "intervalMs": 300000,
                "routes": [{ "event": "new_reviewable_pr", "action": "context_session" }],
                "lastTickAt": "2026-06-16T00:00:00.000Z",
                "updatedAt": NOW
            }),
        );
        write_json(
            root.join("scheduler").join("review-monitor.json"),
            json!({
                "monitorId": "review-monitor",
                "status": "running",
                "intervalMs": 300000,
                "lastTickAt": "2026-06-16T00:00:00.000Z",
                "nextTickAt": "2026-06-16T00:05:00.000Z",
                "updatedAt": NOW
            }),
        );
        write_json(
            root.join("events").join("review-inbox").join("evt-1.json"),
            json!({
                "id": "evt-1",
                "inboxId": "review-inbox",
                "status": "ready",
                "updatedAt": NOW
            }),
        );
        write_json(
            root.join("events").join("review-inbox").join("evt-2.json"),
            json!({
                "id": "evt-2",
                "inboxId": "review-inbox",
                "status": "done",
                "updatedAt": "2026-06-15T00:00:00.000Z"
            }),
        );
        write_json(
            root.join("dead-letter")
                .join("review-inbox")
                .join("evt-dead.json"),
            json!({
                "id": "evt-dead",
                "inboxId": "review-inbox",
                "status": "dead_lettered",
                "updatedAt": "2026-06-15T00:00:00.000Z"
            }),
        );
        write_json(
            root.join("sessions").join("work-1.json"),
            json!({
                "id": "work-1",
                "contextId": "working",
                "status": "running",
                "updatedAt": "2026-06-14T00:00:00.000Z"
            }),
        );
        write_json(
            root.join("sessions").join("review-1.json"),
            json!({
                "id": "review-1",
                "contextId": "reviewers",
                "status": "focused",
                "pid": 42,
                "updatedAt": NOW
            }),
        );
        write_json(
            root.join("sessions").join("review-2.json"),
            json!({
                "id": "review-2",
                "contextId": "reviewers",
                "status": "waiting",
                "updatedAt": "2026-06-15T00:00:00.000Z"
            }),
        );
        write_json(
            root.join("focus.json"),
            json!({ "sessionId": "review-1", "updatedAt": NOW }),
        );
        root.to_string_lossy().to_string()
    }

    fn write_json(path: PathBuf, value: Value) {
        fs::write(
            path,
            format!("{}\n", serde_json::to_string_pretty(&value).unwrap()),
        )
        .unwrap();
    }
}
