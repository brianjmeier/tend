// tend_feedback.rs — the feedback spine (`tend_session_feedback`), Spec A of
// docs/review-surfaces-plan.md.
//
// One command, one ledger format, one delivery path for both review surfaces
// (code-review line comments and doc-block comments/answers/checklist toggles).
// Feedback is durable-first, prompt-second: the full payload is persisted to the
// session workspace `.pi/review-feedback/` (mirroring `.pi/review-decisions/`
// with the same symlink guards + remote stdin streaming), and the RPC prompt is
// a one-line pointer delivered through the one-shot `tend send` CLI. Delivery
// failure is NOT a command failure — the ledger is the source of truth.
//
// Authorization, persistence, and transport plumbing are reused/mirrored from
// tend_review.rs and tend_workspace.rs verbatim: the security boundary
// (canonical rebind, forged-input discard, symlink guards) is not re-derived.

use serde_json::{json, Map, Value};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::tend_transport::{
    resolve_profile, run_recovered, shell_quote, transport_for, ExecSpec, Profile,
    ProcessRecoveryRunner, RecoveryError, RecoveryRunner, RunPlan, TransportError,
    REMOTE_USER_BIN_PATH,
};
use crate::tend_util::{first_non_empty, has_parent_traversal, normalize_path, string_field};

const DEFAULT_TEND_COMMAND: &str = "tend";
const MAX_ITEMS: usize = 200;
const MIN_ITEMS: usize = 1;
const MAX_ITEM_TEXT: usize = 10_000;
const MAX_PAYLOAD_BYTES: usize = 256 * 1024;
const MAX_SEGMENT_BYTES: u64 = 1_000_000;

const ALLOWED_SOURCES: &[&str] = &["code-review", "doc", "ask"];
const ALLOWED_KINDS: &[&str] = &["comment", "answer", "check"];

#[derive(Debug)]
pub struct FeedbackError {
    pub code: String,
    pub message: String,
}

impl FeedbackError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

/// Authorize + persist + deliver, driving the real process runner. The Tauri
/// dispatch arm calls this.
pub fn post_authorized_session_feedback(
    request: &Value,
    state: &Value,
) -> Result<Value, FeedbackError> {
    let request = focused_session_request(request, state)?;
    let mut runner = ProcessRecoveryRunner;
    post_session_feedback(&request, &mut runner)
}

/// The command body, with the delivery runner injected so tests can script a
/// send failure without spawning a process. Order matters (Spec A):
/// 1. session/workspace/transport are already canonical (caller ran authz).
/// 2. validate the feedback payload (counts, text length, total bytes, enums).
/// 3. persist the ledger record (local or remote stdin-stream).
/// 4. deliver the one-line prompt via `tend send` — best effort.
/// 5. respond `{ recordPath, delivered, deliveryError? }`.
/// 6. fail-soft append a `feedback_posted` journal line (LOCAL profile only).
pub fn post_session_feedback(
    request: &Value,
    runner: &mut dyn RecoveryRunner,
) -> Result<Value, FeedbackError> {
    let session = require_session(request.get("session"))?;
    let session_id = string_field(session, "id").unwrap();
    let context_id = string_field(session, "contextId").unwrap();
    let workspace_path = require_workspace_path(
        session
            .get("workspacePath")
            .and_then(Value::as_str)
            .or_else(|| request.get("workspacePath").and_then(Value::as_str)),
    )?;

    let feedback = require_feedback(request.get("feedback"))?;
    let source = normalize_source(feedback.get("source").and_then(Value::as_str))?;
    let items = validate_items(feedback.get("items"))?;
    let item_count = items.len();

    let posted_at = timestamp(request.get("postedAt"));
    let file_name = feedback_file_name(&session_id, &posted_at, item_count);

    // Canonical ledger record: the request's `feedback` block plus the trusted
    // identity/kind/timestamp. `sessionId`/`contextId`/`workspacePath` come from
    // the canonical session, never the request.
    let record = json!({
        "kind": "tend-review-feedback",
        "sessionId": session_id,
        "contextId": context_id,
        "workspacePath": workspace_path,
        "source": source,
        "postedAt": posted_at,
        "feedback": feedback,
    });

    // Guard the total serialized payload after assembling the record so an
    // oversized ledger can never be written or streamed.
    let body = serde_json::to_string_pretty(&record).map_err(|error| {
        FeedbackError::new(
            "FEEDBACK_WRITE_FAILED",
            format!("Could not serialize feedback record: {error}"),
        )
    })?;
    if body.len() > MAX_PAYLOAD_BYTES {
        return Err(FeedbackError::new(
            "FEEDBACK_PAYLOAD_TOO_LARGE",
            format!(
                "feedback payload is {} bytes; limit is {} bytes",
                body.len(),
                MAX_PAYLOAD_BYTES
            ),
        ));
    }

    let record_path = persist_feedback_record(request, &workspace_path, &file_name, &body)?;

    // Delivery is best-effort: a dead session or a failed send must not fail the
    // command — the ledger is already the source of truth.
    let relative = format!(".pi/review-feedback/{file_name}");
    let line = delivery_line(item_count, &relative);
    let delivery = deliver_feedback_prompt(request, &session_id, &line, runner);

    // Fail-soft journal append (LOCAL profile only). Remote journal writes belong
    // to the devbox runtime; skip silently on remote. A journal write failure
    // never fails the command.
    append_feedback_journal(
        request,
        &session_id,
        &context_id,
        &source,
        item_count,
        &relative,
        &posted_at,
    );

    // Fail-soft `ask_answered` emits (LOCAL profile only), one per distinct answered
    // block, so the Rail can clear the matching waiting asks. Same guarantees as the
    // feedback_posted append: journal is a delta stream, never fails the command.
    append_ask_answered_journal(request, &session_id, &context_id, &items, &posted_at);

    let mut response = Map::new();
    response.insert("recordPath".to_string(), Value::String(record_path));
    match delivery {
        Ok(()) => {
            response.insert("delivered".to_string(), Value::Bool(true));
        }
        Err(message) => {
            response.insert("delivered".to_string(), Value::Bool(false));
            response.insert("deliveryError".to_string(), Value::String(message));
        }
    }
    Ok(Value::Object(response))
}

// --- validation --------------------------------------------------------------

fn require_feedback(value: Option<&Value>) -> Result<Value, FeedbackError> {
    let feedback = value
        .filter(|value| value.is_object())
        .ok_or_else(|| FeedbackError::new("INVALID_FEEDBACK", "feedback object is required"))?;
    Ok(feedback.clone())
}

fn normalize_source(value: Option<&str>) -> Result<String, FeedbackError> {
    let source = value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| FeedbackError::new("INVALID_FEEDBACK_SOURCE", "feedback.source is required"))?;
    if !ALLOWED_SOURCES.contains(&source) {
        return Err(FeedbackError::new(
            "INVALID_FEEDBACK_SOURCE",
            format!(
                "feedback.source must be one of {}",
                ALLOWED_SOURCES.join(", ")
            ),
        ));
    }
    Ok(source.to_string())
}

fn validate_items(value: Option<&Value>) -> Result<Vec<Value>, FeedbackError> {
    let items = value
        .and_then(Value::as_array)
        .ok_or_else(|| FeedbackError::new("INVALID_FEEDBACK_ITEMS", "feedback.items must be an array"))?;
    if items.len() < MIN_ITEMS || items.len() > MAX_ITEMS {
        return Err(FeedbackError::new(
            "INVALID_FEEDBACK_ITEMS",
            format!(
                "feedback.items must hold between {MIN_ITEMS} and {MAX_ITEMS} items (got {})",
                items.len()
            ),
        ));
    }
    for item in items {
        let kind = item
            .get("kind")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| {
                FeedbackError::new("INVALID_FEEDBACK_ITEM_KIND", "feedback item kind is required")
            })?;
        if !ALLOWED_KINDS.contains(&kind) {
            return Err(FeedbackError::new(
                "INVALID_FEEDBACK_ITEM_KIND",
                format!("feedback item kind must be one of {}", ALLOWED_KINDS.join(", ")),
            ));
        }
        // Bound the free text on both the comment body and any freeform answer.
        // Anchors are structural DATA ONLY — never interpreted, never dereferenced
        // as paths — so nothing here reads item.anchor beyond leaving it intact.
        if let Some(text) = item.get("text").and_then(Value::as_str) {
            if text.len() > MAX_ITEM_TEXT {
                return Err(too_long_error());
            }
        }
        if let Some(freeform) = item
            .get("answer")
            .and_then(|answer| answer.get("freeform"))
            .and_then(Value::as_str)
        {
            if freeform.len() > MAX_ITEM_TEXT {
                return Err(too_long_error());
            }
        }
    }
    Ok(items.to_vec())
}

fn too_long_error() -> FeedbackError {
    FeedbackError::new(
        "FEEDBACK_ITEM_TOO_LONG",
        format!("feedback item text must be at most {MAX_ITEM_TEXT} characters"),
    )
}

// --- delivery ----------------------------------------------------------------

/// The one-line pointer the agent receives. Anchors reference file:line ranges in
/// the working diff and block ids in published review docs.
fn delivery_line(item_count: usize, relative_path: &str) -> String {
    format!(
        "Human review feedback ({item_count} items) recorded at {relative_path}. Read it now and address each item; anchors reference file:line ranges in your working diff and block ids in your published review docs. Republish affected docs marking addressed items."
    )
}

/// Deliver the prompt through the one-shot `tend send <sessionId> <line>` CLI via
/// the same transport + recovery wrapper every other remote command uses. Returns
/// `Err(message)` (never a command failure) when the send could not be delivered.
fn deliver_feedback_prompt(
    request: &Value,
    session_id: &str,
    line: &str,
    runner: &mut dyn RecoveryRunner,
) -> Result<(), String> {
    let profile = resolve_profile(request).map_err(|error| error.message)?;
    let transport = transport_for(&profile).map_err(|error| error.message)?;
    let program = std::env::var("PI_TEND_BOARD_COMMAND")
        .unwrap_or_else(|_| DEFAULT_TEND_COMMAND.to_string())
        .trim()
        .to_string();
    let mut spec = ExecSpec::new(
        program,
        vec!["send".to_string(), session_id.to_string(), line.to_string()],
    );
    if transport.is_remote() {
        spec = spec.env("PATH", REMOTE_USER_BIN_PATH);
    }
    if let Some(dir) = profile_home(&profile) {
        spec = spec.env("PI_TEND_HOME", dir);
    }
    let plan = transport.plan(&spec).map_err(|error| error.message)?;
    let plan = RunPlan::new(plan.command, plan.args).with_env(plan.env);
    let output = run_recovered(&plan, transport.as_ref(), runner).map_err(|error| match error {
        RecoveryError::Spawn(message) => message,
        RecoveryError::Ssh(err) => err.message,
    })?;
    if !output.success {
        return Err(first_non_empty(&[output.stderr.trim(), output.stdout.trim()])
            .unwrap_or("tend send failed")
            .to_string());
    }
    Ok(())
}

// --- persistence (mirrors tend_review.rs) ------------------------------------

fn persist_feedback_record(
    request: &Value,
    workspace_path: &str,
    file_name: &str,
    body: &str,
) -> Result<String, FeedbackError> {
    if is_remote_request(request)? {
        return persist_remote_feedback_record(request, workspace_path, file_name, body);
    }
    persist_local_feedback_record(workspace_path, file_name, body)
}

fn persist_local_feedback_record(
    workspace_path: &str,
    file_name: &str,
    body: &str,
) -> Result<String, FeedbackError> {
    let workspace = local_workspace_directory(workspace_path)?;
    let pi_dir = workspace.join(".pi");
    reject_symlink(&pi_dir)?;
    fs::create_dir_all(&pi_dir).map_err(|error| {
        FeedbackError::new(
            "FEEDBACK_WRITE_FAILED",
            format!("Could not create .pi directory: {error}"),
        )
    })?;
    let feedback_dir = pi_dir.join("review-feedback");
    reject_symlink(&feedback_dir)?;
    fs::create_dir_all(&feedback_dir).map_err(|error| {
        FeedbackError::new(
            "FEEDBACK_WRITE_FAILED",
            format!("Could not create review feedback directory: {error}"),
        )
    })?;
    let path = feedback_dir.join(file_name);
    fs::write(&path, format!("{body}\n")).map_err(|error| {
        FeedbackError::new(
            "FEEDBACK_WRITE_FAILED",
            format!("Could not write feedback record: {error}"),
        )
    })?;
    Ok(path.to_string_lossy().to_string())
}

fn persist_remote_feedback_record(
    request: &Value,
    workspace_path: &str,
    file_name: &str,
    body: &str,
) -> Result<String, FeedbackError> {
    let workspace = remote_workspace_path(workspace_path)?;
    let remote_path = format!("{workspace}/.pi/review-feedback/{file_name}");
    // Same guard-mkdir-`cat >` shell pipeline tend_review uses, run as a single
    // `sh -c` whose stdin (the record body) the transport streams in.
    let guard = format!(
        "if [ -L .pi ]; then exit 12; fi && mkdir -p .pi/review-feedback && if [ -L .pi/review-feedback ]; then exit 13; fi && cat > {}",
        shell_quote(&format!(".pi/review-feedback/{file_name}")),
    );
    let profile = resolve_profile(request).map_err(feedback_transport_err)?;
    let transport = transport_for(&profile).map_err(feedback_transport_err)?;
    let spec = ExecSpec::new("sh", vec!["-c".to_string(), guard]).cwd(workspace.clone());
    let plan = transport.plan(&spec).map_err(feedback_transport_err)?;
    run_stdin_command(plan.command, plan.args, format!("{body}\n"), "FEEDBACK_WRITE_FAILED")?;
    Ok(remote_path)
}

fn run_stdin_command(
    command: String,
    args: Vec<String>,
    stdin: String,
    code: &str,
) -> Result<(), FeedbackError> {
    let mut child = Command::new(&command)
        .args(&args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| FeedbackError::new(code, format!("Could not run command: {error}")))?;
    if let Some(mut child_stdin) = child.stdin.take() {
        child_stdin.write_all(stdin.as_bytes()).map_err(|error| {
            FeedbackError::new(code, format!("Could not write command stdin: {error}"))
        })?;
    }
    let output = child
        .wait_with_output()
        .map_err(|error| FeedbackError::new(code, format!("Command failed: {error}")))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        return Err(FeedbackError::new(
            code,
            first_non_empty(&[stderr.as_str(), stdout.as_str()]).unwrap_or("command failed"),
        ));
    }
    Ok(())
}

// --- journal (fail-soft, LOCAL only) -----------------------------------------

/// Append a `feedback_posted` event line to `<state_dir>/journal`, LOCAL profile
/// only. Remote journal writes belong to the devbox runtime, so a remote profile
/// skips silently. Every failure is swallowed: the journal is a delta stream, not
/// the source of truth, so a write miss must never fail the command.
fn append_feedback_journal(
    request: &Value,
    session_id: &str,
    context_id: &str,
    source: &str,
    item_count: usize,
    relative_path: &str,
    posted_at: &str,
) {
    let Ok(profile) = resolve_profile(request) else {
        return;
    };
    if profile.is_remote() {
        return;
    }
    let Some(dir) = local_journal_dir(request, &profile) else {
        return;
    };
    // { v, id, ts, class, kind, actor, sessionId, contextId, data } — field ORDER
    // does not matter for readers (validateRecord is order-agnostic; only golden
    // vectors pin order, and this is not one).
    let record = json!({
        "v": 1,
        "id": journal_record_id(),
        "ts": posted_at,
        "class": "event",
        "kind": "feedback_posted",
        "actor": { "type": "user" },
        "sessionId": session_id,
        "contextId": context_id,
        "data": {
            "source": source,
            "items": item_count,
            "recordPath": relative_path,
        },
    });
    let _ = append_journal_line(&dir, &record);
}

/// Append one `ask_answered` event per DISTINCT answered block, LOCAL profile only.
/// An ask is answered when the feedback carries a `docId` AND an item whose kind is
/// `answer` with `anchor.blockId`. The askId mirrors the review_doc tool's
/// `ask_posted` convention (`"<docId>#<blockId>"`), which app/rail-groups.js matches
/// to clear waiting asks. Fail-soft throughout: same delta-stream guarantees as the
/// feedback_posted append — a remote profile or any write miss never fails the command.
fn append_ask_answered_journal(
    request: &Value,
    session_id: &str,
    context_id: &str,
    items: &[Value],
    posted_at: &str,
) {
    let Some(doc_id) = string_field(request.get("feedback").unwrap_or(&Value::Null), "docId") else {
        return;
    };

    // Collect distinct answered block ids in first-seen order.
    let mut block_ids: Vec<String> = Vec::new();
    for item in items {
        let is_answer = item.get("kind").and_then(Value::as_str).map(str::trim) == Some("answer");
        if !is_answer {
            continue;
        }
        let Some(block_id) = item
            .get("anchor")
            .and_then(|anchor| anchor.get("blockId"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
        else {
            continue;
        };
        if !block_ids.iter().any(|seen| seen == block_id) {
            block_ids.push(block_id.to_string());
        }
    }
    if block_ids.is_empty() {
        return;
    }

    let Ok(profile) = resolve_profile(request) else {
        return;
    };
    if profile.is_remote() {
        return;
    }
    let Some(dir) = local_journal_dir(request, &profile) else {
        return;
    };

    for block_id in &block_ids {
        let record = json!({
            "v": 1,
            "id": journal_record_id(),
            "ts": posted_at,
            "class": "event",
            "kind": "ask_answered",
            "actor": { "type": "user" },
            "sessionId": session_id,
            "contextId": context_id,
            "data": {
                "askId": format!("{doc_id}#{block_id}"),
                "docId": doc_id,
            },
        });
        let _ = append_journal_line(&dir, &record);
    }
}

/// The `<state_dir>/journal` dir for a LOCAL profile: the `stateDir` request field
/// (mirroring tend_state::resolve_state_dir), else `<HOME>/.pi/tend`. `stateDir`
/// is NOT stripped by the authz rebind, so it is safe to read here.
fn local_journal_dir(request: &Value, profile: &Profile) -> Option<PathBuf> {
    let state_dir = match profile {
        Profile::Local { state_dir } => state_dir.clone(),
        Profile::Ssh { .. } => return None,
    };
    let raw = state_dir
        .or_else(|| {
            request
                .get("stateDir")
                .and_then(Value::as_str)
                .filter(|value| !value.trim().is_empty())
                .map(|value| value.trim().to_string())
        })
        .unwrap_or_else(default_state_dir);
    if has_parent_traversal(&raw) {
        return None;
    }
    let path = PathBuf::from(&raw);
    let absolute = if path.is_absolute() {
        path
    } else {
        std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join(path)
    };
    Some(normalize_path(&absolute).join("journal"))
}

/// A single write_all of one JSON line to the newest `seg-NNNNNN.jsonl`, creating
/// `seg-000001` if none exists, with the same soft 1MB size-rotation journal-core
/// uses. Minimal by design — the runtime owns the rich append path.
fn append_journal_line(dir: &Path, record: &Value) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    let segments = list_journal_segments(dir);
    let mut segment = segments.last().copied().unwrap_or(1);
    if let Some(&latest) = segments.last() {
        let size = fs::metadata(journal_segment_path(dir, latest))
            .map(|meta| meta.len())
            .unwrap_or(0);
        if size >= MAX_SEGMENT_BYTES {
            segment = latest + 1;
        }
    }
    let line = format!("{}\n", serde_json::to_string(record).unwrap_or_default());
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(journal_segment_path(dir, segment))?;
    file.write_all(line.as_bytes())
}

fn list_journal_segments(dir: &Path) -> Vec<u64> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut numbers: Vec<u64> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| journal_segment_number(&entry.file_name().to_string_lossy()))
        .collect();
    numbers.sort_unstable();
    numbers
}

/// Matches journal-core's `^seg-(\d{6})\.jsonl$` exactly.
fn journal_segment_number(name: &str) -> Option<u64> {
    let digits = name.strip_prefix("seg-")?.strip_suffix(".jsonl")?;
    if digits.len() != 6 || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    digits.parse::<u64>().ok()
}

fn journal_segment_path(dir: &Path, segment: u64) -> PathBuf {
    dir.join(format!("seg-{segment:06}.jsonl"))
}

/// `j_<ts36>_<pid36>_<n36>`, mirroring journal-core's newRecordId scheme.
fn journal_record_id() -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let n = COUNTER.fetch_add(1, Ordering::SeqCst) + 1;
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0);
    format!(
        "j_{}_{}_{}",
        radix36(ts),
        radix36(std::process::id() as u64),
        radix36(n)
    )
}

fn radix36(mut value: u64) -> String {
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if value == 0 {
        return "0".to_string();
    }
    let mut buf = Vec::new();
    while value > 0 {
        buf.push(DIGITS[(value % 36) as usize]);
        value /= 36;
    }
    buf.reverse();
    String::from_utf8(buf).unwrap_or_default()
}

// --- shared helpers (mirror tend_review.rs / tend_workspace.rs) ---------------

fn feedback_file_name(session_id: &str, posted_at: &str, item_count: usize) -> String {
    format!(
        "{}-{}-{}items.json",
        safe_component(session_id),
        safe_component(posted_at),
        item_count
    )
}

fn safe_component(value: &str) -> String {
    let sanitized = value
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.') {
                ch.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .to_string();
    if sanitized.is_empty() {
        "value".to_string()
    } else {
        sanitized
    }
}

fn reject_symlink(path: &Path) -> Result<(), FeedbackError> {
    let Ok(metadata) = fs::symlink_metadata(path) else {
        return Ok(());
    };
    if metadata.file_type().is_symlink() {
        return Err(FeedbackError::new(
            "FEEDBACK_STORE_UNSAFE",
            "review feedback store must not be a symlink",
        ));
    }
    Ok(())
}

fn is_remote_request(request: &Value) -> Result<bool, FeedbackError> {
    Ok(resolve_profile(request)
        .map_err(feedback_transport_err)?
        .is_remote())
}

fn feedback_transport_err(error: TransportError) -> FeedbackError {
    FeedbackError::new(&error.code, error.message)
}

fn profile_home(profile: &Profile) -> Option<String> {
    match profile {
        Profile::Local { state_dir } => state_dir.clone(),
        Profile::Ssh {
            remote_state_dir, ..
        } => remote_state_dir.clone(),
    }
}

fn require_workspace_path(value: Option<&str>) -> Result<String, FeedbackError> {
    let path = value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| FeedbackError::new("INVALID_REQUEST", "workspacePath is required"))?;
    if path.contains('\0') {
        return Err(FeedbackError::new(
            "INVALID_WORKSPACE_PATH",
            "workspacePath must not contain null bytes",
        ));
    }
    Ok(path.to_string())
}

fn local_workspace_directory(value: &str) -> Result<PathBuf, FeedbackError> {
    let path = PathBuf::from(value);
    let absolute = if path.is_absolute() {
        path
    } else {
        std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join(path)
    };
    let normalized = normalize_path(&absolute);
    let metadata = std::fs::symlink_metadata(&normalized).map_err(|_| {
        FeedbackError::new(
            "INVALID_WORKSPACE",
            format!(
                "Workspace directory not found: {}",
                normalized.to_string_lossy()
            ),
        )
    })?;
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err(FeedbackError::new(
            "INVALID_WORKSPACE",
            "Workspace must be a real directory",
        ));
    }
    Ok(normalized)
}

fn remote_workspace_path(value: &str) -> Result<String, FeedbackError> {
    let raw = value.trim();
    if raw.contains('\n') || raw.contains('\r') {
        return Err(FeedbackError::new(
            "INVALID_WORKSPACE_PATH",
            "workspacePath cannot contain newlines",
        ));
    }
    if !raw.starts_with('/') || has_parent_traversal(&raw.replace('\\', "/")) {
        return Err(FeedbackError::new(
            "WORKSPACE_PATH_ESCAPE",
            "remote workspacePath must be an absolute path without parent traversal",
        ));
    }
    Ok(if raw == "/" {
        raw.to_string()
    } else {
        raw.trim_end_matches('/').to_string()
    })
}

fn require_session(value: Option<&Value>) -> Result<&Value, FeedbackError> {
    let session = value
        .ok_or_else(|| FeedbackError::new("INVALID_SESSION", "Context session record is invalid"))?;
    if string_field(session, "id").is_none() || string_field(session, "contextId").is_none() {
        return Err(FeedbackError::new(
            "INVALID_SESSION",
            "Context session record is invalid",
        ));
    }
    Ok(session)
}

fn focused_session_request(request: &Value, state: &Value) -> Result<Value, FeedbackError> {
    crate::tend_authz::focused_session_request(
        request,
        state,
        &[],
        &["reviewTransport", "terminalTransport"],
    )
    .map_err(|error| FeedbackError::new(error.code, error.message))
}

fn default_state_dir() -> String {
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home)
        .join(".pi")
        .join("tend")
        .to_string_lossy()
        .to_string()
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
    use crate::tend_transport::RunOutput;
    use std::time::{SystemTime, UNIX_EPOCH};

    const POSTED_AT: &str = "2026-06-18T00:00:00.000Z";

    /// A scripted send runner: records every plan it sees and returns a canned
    /// output, so tests observe the exact `tend send` argv without spawning.
    struct FakeSendRunner {
        output: RunOutput,
        seen: Vec<RunPlan>,
    }

    impl FakeSendRunner {
        fn ok() -> Self {
            Self {
                output: RunOutput {
                    success: true,
                    stdout: "{}".to_string(),
                    stderr: String::new(),
                },
                seen: Vec::new(),
            }
        }

        fn failing() -> Self {
            Self {
                output: RunOutput {
                    success: false,
                    stdout: String::new(),
                    stderr: "session is not alive".to_string(),
                },
                seen: Vec::new(),
            }
        }
    }

    impl RecoveryRunner for FakeSendRunner {
        fn run(&mut self, plan: &RunPlan) -> Result<RunOutput, String> {
            self.seen.push(plan.clone());
            Ok(self.output.clone())
        }
    }

    fn temp_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "tend-feedback-{name}-{}",
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
        ));
        fs::create_dir_all(&root).unwrap();
        root
    }

    fn session(id: &str, context_id: &str, workspace: &Path) -> Value {
        json!({ "id": id, "contextId": context_id, "workspacePath": workspace })
    }

    fn app_state(session: Value, focused_session_id: &str, transport: Option<Value>) -> Value {
        let mut state = json!({
            "focus": { "sessionId": focused_session_id },
            "contexts": [ { "id": "reviewers", "sessions": [session] } ]
        });
        if let Some(transport) = transport {
            state["transport"] = transport;
        }
        state
    }

    fn sample_feedback(item_count: usize) -> Value {
        let items: Vec<Value> = (0..item_count)
            .map(|n| {
                json!({
                    "id": format!("fb-{n}"),
                    "kind": "comment",
                    "anchor": { "file": "src/app.js", "side": "new", "lineStart": 10, "lineEnd": 12 },
                    "text": format!("comment {n}")
                })
            })
            .collect();
        json!({ "source": "code-review", "diffHash": "0123456789abcdef", "items": items })
    }

    fn feedback_request(session: Value, workspace: &Path, feedback: Value) -> Value {
        json!({
            "session": session,
            "workspacePath": workspace,
            "feedback": feedback,
            "postedAt": POSTED_AT
        })
    }

    fn read_journal_lines(state_dir: &Path) -> Vec<Value> {
        let dir = state_dir.join("journal");
        let mut records = Vec::new();
        if let Ok(entries) = fs::read_dir(&dir) {
            let mut names: Vec<String> = entries
                .filter_map(Result::ok)
                .map(|entry| entry.file_name().to_string_lossy().to_string())
                .collect();
            names.sort();
            for name in names {
                let text = fs::read_to_string(dir.join(&name)).unwrap_or_default();
                for line in text.lines() {
                    if line.trim().is_empty() {
                        continue;
                    }
                    if let Ok(value) = serde_json::from_str::<Value>(line) {
                        records.push(value);
                    }
                }
            }
        }
        records
    }

    #[test]
    fn persists_ledger_and_delivers_prompt_with_journal_line() {
        let root = temp_root("happy");
        let workspace = root.join("workspace");
        let state_dir = root.join("state");
        fs::create_dir_all(&workspace).unwrap();
        let request = json!({
            "session": session("work-1", "reviewers", &workspace),
            "workspacePath": workspace,
            "stateDir": state_dir,
            "feedback": sample_feedback(2),
            "postedAt": POSTED_AT
        });
        let mut runner = FakeSendRunner::ok();
        let result = post_session_feedback(&request, &mut runner).expect("feedback records");

        assert_eq!(result["delivered"], true);
        let record_path = result["recordPath"].as_str().unwrap();
        assert!(Path::new(record_path).exists());
        assert!(Path::new(record_path).starts_with(&workspace));
        assert!(record_path.ends_with("-2items.json"));
        assert!(record_path.contains("/.pi/review-feedback/"));

        // The ledger keeps the trusted identity and the feedback block verbatim.
        let stored: Value =
            serde_json::from_str(&fs::read_to_string(record_path).unwrap()).unwrap();
        assert_eq!(stored["kind"], "tend-review-feedback");
        assert_eq!(stored["sessionId"], "work-1");
        assert_eq!(stored["contextId"], "reviewers");
        assert_eq!(stored["source"], "code-review");
        assert_eq!(stored["feedback"]["items"].as_array().unwrap().len(), 2);

        // Journal gains exactly one feedback_posted event line.
        let records = read_journal_lines(&state_dir);
        assert_eq!(records.len(), 1);
        let entry = &records[0];
        assert_eq!(entry["v"], 1);
        assert_eq!(entry["class"], "event");
        assert_eq!(entry["kind"], "feedback_posted");
        assert_eq!(entry["actor"]["type"], "user");
        assert_eq!(entry["sessionId"], "work-1");
        assert_eq!(entry["data"]["source"], "code-review");
        assert_eq!(entry["data"]["items"], 2);
        assert_eq!(entry["data"]["recordPath"], ".pi/review-feedback/work-1-2026-06-18t00-00-00.000z-2items.json");
    }

    #[test]
    fn delivers_the_exact_send_argv_and_prompt_line() {
        let root = temp_root("argv");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        let request = feedback_request(
            session("work-1", "reviewers", &workspace),
            &workspace,
            sample_feedback(3),
        );
        let mut runner = FakeSendRunner::ok();
        post_session_feedback(&request, &mut runner).expect("feedback records");

        assert_eq!(runner.seen.len(), 1);
        let plan = &runner.seen[0];
        assert_eq!(plan.command, "tend");
        assert_eq!(plan.args[0], "send");
        assert_eq!(plan.args[1], "work-1");
        let line = &plan.args[2];
        assert_eq!(
            line,
            "Human review feedback (3 items) recorded at .pi/review-feedback/work-1-2026-06-18t00-00-00.000z-3items.json. Read it now and address each item; anchors reference file:line ranges in your working diff and block ids in your published review docs. Republish affected docs marking addressed items."
        );
    }

    #[test]
    fn delivery_failure_is_not_a_command_failure() {
        let root = temp_root("dead");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        let request = feedback_request(
            session("work-1", "reviewers", &workspace),
            &workspace,
            sample_feedback(1),
        );
        let mut runner = FakeSendRunner::failing();
        let result = post_session_feedback(&request, &mut runner).expect("ledger is source of truth");

        assert_eq!(result["delivered"], false);
        assert_eq!(result["deliveryError"], "session is not alive");
        // The ledger still landed even though the send failed.
        assert!(Path::new(result["recordPath"].as_str().unwrap()).exists());
    }

    #[test]
    fn journal_write_failure_does_not_fail_the_command() {
        // Point stateDir at a path whose parent is a FILE, so mkdir_all of the
        // journal dir fails — the command must still succeed.
        let root = temp_root("bad-journal");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        let blocker = root.join("blocker");
        fs::write(&blocker, "not a dir").unwrap();
        let request = json!({
            "session": session("work-1", "reviewers", &workspace),
            "workspacePath": workspace,
            "stateDir": blocker.join("state"),
            "feedback": sample_feedback(1),
            "postedAt": POSTED_AT
        });
        let mut runner = FakeSendRunner::ok();
        let result = post_session_feedback(&request, &mut runner).expect("command still succeeds");
        assert_eq!(result["delivered"], true);
        assert!(Path::new(result["recordPath"].as_str().unwrap()).exists());
    }

    #[test]
    fn oversized_item_count_and_text_and_bytes_are_coded_rejected() {
        let root = temp_root("oversize");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        let mut runner = FakeSendRunner::ok();

        // Too many items.
        let too_many = feedback_request(
            session("work-1", "reviewers", &workspace),
            &workspace,
            sample_feedback(MAX_ITEMS + 1),
        );
        let err = post_session_feedback(&too_many, &mut runner).expect_err("too many items");
        assert_eq!(err.code, "INVALID_FEEDBACK_ITEMS");

        // Zero items.
        let zero = feedback_request(
            session("work-1", "reviewers", &workspace),
            &workspace,
            sample_feedback(0),
        );
        let err = post_session_feedback(&zero, &mut runner).expect_err("zero items");
        assert_eq!(err.code, "INVALID_FEEDBACK_ITEMS");

        // Per-item text too long.
        let long_text = feedback_request(
            session("work-1", "reviewers", &workspace),
            &workspace,
            json!({
                "source": "doc",
                "items": [{ "id": "fb-1", "kind": "comment", "text": "x".repeat(MAX_ITEM_TEXT + 1) }]
            }),
        );
        let err = post_session_feedback(&long_text, &mut runner).expect_err("text too long");
        assert_eq!(err.code, "FEEDBACK_ITEM_TOO_LONG");

        // Total payload over 256 KB, assembled from many just-under-limit items.
        let big_items: Vec<Value> = (0..30)
            .map(|n| json!({ "id": format!("fb-{n}"), "kind": "comment", "text": "y".repeat(MAX_ITEM_TEXT) }))
            .collect();
        let big = feedback_request(
            session("work-1", "reviewers", &workspace),
            &workspace,
            json!({ "source": "doc", "items": big_items }),
        );
        let err = post_session_feedback(&big, &mut runner).expect_err("payload too large");
        assert_eq!(err.code, "FEEDBACK_PAYLOAD_TOO_LARGE");
    }

    #[test]
    fn bad_source_and_kind_are_coded_rejected() {
        let root = temp_root("enums");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        let mut runner = FakeSendRunner::ok();

        let bad_source = feedback_request(
            session("work-1", "reviewers", &workspace),
            &workspace,
            json!({ "source": "evil", "items": [{ "id": "fb-1", "kind": "comment", "text": "hi" }] }),
        );
        let err = post_session_feedback(&bad_source, &mut runner).expect_err("bad source");
        assert_eq!(err.code, "INVALID_FEEDBACK_SOURCE");

        let bad_kind = feedback_request(
            session("work-1", "reviewers", &workspace),
            &workspace,
            json!({ "source": "doc", "items": [{ "id": "fb-1", "kind": "exec", "text": "hi" }] }),
        );
        let err = post_session_feedback(&bad_kind, &mut runner).expect_err("bad kind");
        assert_eq!(err.code, "INVALID_FEEDBACK_ITEM_KIND");
    }

    #[test]
    fn authorized_feedback_ignores_forged_workspace_and_transport() {
        let root = temp_root("authorized");
        let workspace = root.join("workspace");
        let forged = root.join("forged");
        fs::create_dir_all(&workspace).unwrap();
        fs::create_dir_all(&forged).unwrap();
        let state = app_state(session("work-1", "reviewers", &workspace), "work-1", None);

        let request = json!({
            "sessionId": "work-1",
            "session": session("work-1", "reviewers", &forged),
            "workspacePath": forged,
            "sshTarget": "evilbox",
            "transport": { "kind": "ssh", "target": "evilbox", "sshOptions": ["ProxyCommand=sh -c evil"] },
            "feedback": sample_feedback(1),
            "postedAt": POSTED_AT
        });
        let authorized = focused_session_request(&request, &state).expect("authorized");
        // Forged workspace/transport were stripped; canonical session rebound.
        assert_eq!(
            authorized["session"]["workspacePath"],
            workspace.to_string_lossy().as_ref()
        );
        assert!(authorized.get("sshTarget").is_none());

        let mut runner = FakeSendRunner::ok();
        let result = post_session_feedback(&authorized, &mut runner).expect("records");
        assert!(Path::new(result["recordPath"].as_str().unwrap()).starts_with(&workspace));
    }

    #[test]
    fn non_focused_session_is_rejected() {
        let root = temp_root("nonfocus");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        let state = app_state(session("work-1", "reviewers", &workspace), "work-1", None);
        let err = post_authorized_session_feedback(
            &json!({ "sessionId": "ghost", "feedback": sample_feedback(1) }),
            &state,
        )
        .expect_err("unknown session rejected");
        assert_eq!(err.code, "SESSION_NOT_FOUND");
    }

    #[test]
    fn ledger_filename_is_sanitized_and_symlink_guarded() {
        let root = temp_root("symlink");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        // A hostile posted-at with slashes cannot escape the review-feedback dir.
        let request = json!({
            "session": session("work-1", "reviewers", &workspace),
            "workspacePath": workspace,
            "feedback": sample_feedback(1),
            "postedAt": "../../etc/passwd"
        });
        let mut runner = FakeSendRunner::ok();
        let result = post_session_feedback(&request, &mut runner).expect("records");
        let record_path = result["recordPath"].as_str().unwrap();
        assert!(Path::new(record_path).starts_with(workspace.join(".pi").join("review-feedback")));
        // safe_component drops every path separator (dots are kept but cannot
        // traverse without a separator), so the hostile posted-at collapses to a
        // single in-dir filename component — no escape.
        let file_name = Path::new(record_path).file_name().unwrap().to_string_lossy();
        assert!(!file_name.contains('/'));
        assert!(!file_name.contains('\\'));
        assert!(file_name.contains("etc-passwd"));
        // The ledger's parent is exactly the canonical review-feedback dir.
        assert_eq!(
            Path::new(record_path).parent().unwrap(),
            workspace.join(".pi").join("review-feedback")
        );

        // A symlinked .pi is refused.
        let workspace2 = root.join("workspace2");
        fs::create_dir_all(&workspace2).unwrap();
        let elsewhere = root.join("elsewhere");
        fs::create_dir_all(&elsewhere).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&elsewhere, workspace2.join(".pi")).unwrap();
        let request2 = feedback_request(
            session("work-2", "reviewers", &workspace2),
            &workspace2,
            sample_feedback(1),
        );
        #[cfg(unix)]
        {
            let err = post_session_feedback(&request2, &mut runner).expect_err("symlink refused");
            assert_eq!(err.code, "FEEDBACK_STORE_UNSAFE");
        }
    }

    #[test]
    fn remote_profile_streams_ledger_via_stdin_and_skips_local_journal() {
        // A remote profile builds the guard+cat `sh -c` pipeline the transport
        // streams the record into, and writes NO local journal line.
        let request = json!({
            "session": session("work-1", "reviewers", Path::new("/srv/pi/workspaces/work-1")),
            "workspacePath": "/srv/pi/workspaces/work-1",
            "sshTarget": "devbox",
            "remoteStateDir": "/srv/pi/tend",
            "transport": { "kind": "ssh", "target": "devbox", "sshOptions": ["ConnectTimeout=5"] },
            "feedback": sample_feedback(2),
            "postedAt": POSTED_AT
        });
        let profile = resolve_profile(&request).expect("remote profile");
        assert!(profile.is_remote());

        // The remote persist plan is a single `sh -c` folded over ssh, ending in
        // the guard + `cat >` into the canonical review-feedback path.
        let workspace = remote_workspace_path("/srv/pi/workspaces/work-1").unwrap();
        let file_name = feedback_file_name("work-1", POSTED_AT, 2);
        let guard = format!(
            "if [ -L .pi ]; then exit 12; fi && mkdir -p .pi/review-feedback && if [ -L .pi/review-feedback ]; then exit 13; fi && cat > {}",
            shell_quote(&format!(".pi/review-feedback/{file_name}")),
        );
        let transport = transport_for(&profile).unwrap();
        let spec = ExecSpec::new("sh", vec!["-c".to_string(), guard]).cwd(workspace);
        let plan = transport.plan(&spec).expect("plan builds");
        assert_eq!(plan.command, "ssh");
        // The whole `sh -c '<guard>'` folds into one ssh arg (inner quotes get
        // escaped), so assert the surviving structure: the guard's symlink checks,
        // mkdir of the canonical dir, and the sanitized ledger filename.
        let folded = plan.args.last().unwrap();
        assert!(folded.contains("mkdir -p .pi/review-feedback"));
        assert!(folded.contains("if [ -L .pi ]"));
        assert!(folded.contains("work-1-2026-06-18t00-00-00.000z-2items.json"));

        // No local journal write on remote: the dir resolver returns None.
        assert!(local_journal_dir(&request, &profile).is_none());
    }

    /// Doc feedback with `docId` and answer items carrying `anchor.blockId`.
    fn answer_feedback(doc_id: &str, blocks: &[&str]) -> Value {
        let items: Vec<Value> = blocks
            .iter()
            .enumerate()
            .map(|(n, block)| {
                json!({
                    "id": format!("fb-{n}"),
                    "kind": "answer",
                    "anchor": { "blockId": block },
                    "answer": { "freeform": format!("answer {n}") }
                })
            })
            .collect();
        json!({ "source": "doc", "docId": doc_id, "items": items })
    }

    #[test]
    fn answers_with_a_doc_id_emit_one_ask_answered_per_distinct_block() {
        let root = temp_root("ask-answered");
        let workspace = root.join("workspace");
        let state_dir = root.join("state");
        fs::create_dir_all(&workspace).unwrap();
        // Two distinct blocks plus a duplicate of the first → two ask_answered lines.
        let request = json!({
            "session": session("work-1", "reviewers", &workspace),
            "workspacePath": workspace,
            "stateDir": state_dir,
            "feedback": answer_feedback("doc-abc", &["blk-1", "blk-2", "blk-1"]),
            "postedAt": POSTED_AT
        });
        let mut runner = FakeSendRunner::ok();
        post_session_feedback(&request, &mut runner).expect("records");

        let records = read_journal_lines(&state_dir);
        // One feedback_posted plus two ask_answered (distinct blocks only).
        let asks: Vec<&Value> = records
            .iter()
            .filter(|r| r["kind"] == "ask_answered")
            .collect();
        assert_eq!(asks.len(), 2);
        for entry in &asks {
            assert_eq!(entry["v"], 1);
            assert_eq!(entry["class"], "event");
            assert_eq!(entry["actor"]["type"], "user");
            assert_eq!(entry["sessionId"], "work-1");
            assert_eq!(entry["contextId"], "reviewers");
            assert_eq!(entry["data"]["docId"], "doc-abc");
        }
        let ask_ids: Vec<&str> = asks
            .iter()
            .map(|r| r["data"]["askId"].as_str().unwrap())
            .collect();
        assert!(ask_ids.contains(&"doc-abc#blk-1"));
        assert!(ask_ids.contains(&"doc-abc#blk-2"));
    }

    #[test]
    fn comment_only_or_missing_doc_id_emits_no_ask_answered() {
        let root = temp_root("no-ask");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        let mut runner = FakeSendRunner::ok();

        // Comment-only feedback (no answer items): no ask_answered even with a docId.
        let comments_state = root.join("state-comments");
        let comments = json!({
            "session": session("work-1", "reviewers", &workspace),
            "workspacePath": workspace,
            "stateDir": comments_state,
            "feedback": json!({
                "source": "doc",
                "docId": "doc-abc",
                "items": [{ "id": "fb-1", "kind": "comment", "anchor": { "blockId": "blk-1" }, "text": "hi" }]
            }),
            "postedAt": POSTED_AT
        });
        post_session_feedback(&comments, &mut runner).expect("records");
        let records = read_journal_lines(&comments_state);
        assert!(records.iter().all(|r| r["kind"] != "ask_answered"));

        // Answers but NO docId: nothing to key an askId on → no ask_answered.
        let no_doc_state = root.join("state-nodoc");
        let no_doc = json!({
            "session": session("work-1", "reviewers", &workspace),
            "workspacePath": workspace,
            "stateDir": no_doc_state,
            "feedback": json!({
                "source": "doc",
                "items": [{ "id": "fb-1", "kind": "answer", "anchor": { "blockId": "blk-1" }, "answer": { "freeform": "a" } }]
            }),
            "postedAt": POSTED_AT
        });
        post_session_feedback(&no_doc, &mut runner).expect("records");
        let records = read_journal_lines(&no_doc_state);
        assert!(records.iter().all(|r| r["kind"] != "ask_answered"));
    }

    #[test]
    fn ask_answered_journal_failure_does_not_fail_the_command() {
        // stateDir under a FILE parent → journal dir mkdir fails; the command with
        // answer items must still succeed (ask_answered is fail-soft like the rest).
        let root = temp_root("ask-bad-journal");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        let blocker = root.join("blocker");
        fs::write(&blocker, "not a dir").unwrap();
        let request = json!({
            "session": session("work-1", "reviewers", &workspace),
            "workspacePath": workspace,
            "stateDir": blocker.join("state"),
            "feedback": answer_feedback("doc-abc", &["blk-1"]),
            "postedAt": POSTED_AT
        });
        let mut runner = FakeSendRunner::ok();
        let result = post_session_feedback(&request, &mut runner).expect("command still succeeds");
        assert_eq!(result["delivered"], true);
        assert!(Path::new(result["recordPath"].as_str().unwrap()).exists());
    }
}
