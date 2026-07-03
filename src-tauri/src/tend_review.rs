use serde_json::{json, Value};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::tend_transport::{
    resolve_profile, shell_quote, transport_for, ExecSpec, TransportError, REMOTE_USER_BIN_PATH,
};
use crate::tend_util::{first_non_empty, has_parent_traversal, normalize_path, string_field};

const DEFAULT_TRUNCATE_BYTES: usize = 512 * 1024;
const DEFAULT_GIT_COMMAND: &str = "git";

#[derive(Debug)]
pub struct ReviewError {
    pub code: String,
    pub message: String,
}

impl ReviewError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

#[derive(Clone, Debug)]
struct DiffFile {
    old_path: Option<String>,
    new_path: Option<String>,
    additions: usize,
    deletions: usize,
    is_binary: bool,
    is_new: bool,
    is_deleted: bool,
    rename_from: Option<String>,
    rename_to: Option<String>,
}

pub fn prepare_session_review(request: &Value) -> Result<Value, ReviewError> {
    let session = require_session(request.get("session"))?;
    let workspace_path = require_workspace_path(
        request
            .get("workspacePath")
            .and_then(Value::as_str)
            .or_else(|| session.get("workspacePath").and_then(Value::as_str)),
    )?;
    let base_ref = optional_base_ref(request.get("baseRef").and_then(Value::as_str))?;
    let commands = plan_review_diff_commands(&workspace_path, base_ref.as_deref());
    let preview =
        build_session_diff_preview(session, &workspace_path, base_ref.as_deref(), request)?;
    Ok(json!({
        "commands": commands,
        "preview": preview
    }))
}

pub fn prepare_authorized_session_review(
    request: &Value,
    state: &Value,
) -> Result<Value, ReviewError> {
    let request = focused_session_request(request, state)?;
    prepare_session_review(&request)
}

pub fn snapshot_session_review(request: &Value) -> Result<Value, ReviewError> {
    let session = require_session(request.get("session"))?;
    let workspace_path = require_workspace_path(
        request
            .get("workspacePath")
            .and_then(Value::as_str)
            .or_else(|| session.get("workspacePath").and_then(Value::as_str)),
    )?;
    let base_ref = optional_base_ref(request.get("baseRef").and_then(Value::as_str))?;
    let working_diff = read_diff_source(request, &workspace_path, "HEAD")?;
    let range_diff = if let Some(base_ref) = base_ref.as_deref() {
        read_diff_source(request, &workspace_path, &format!("{base_ref}...HEAD"))?
    } else {
        String::new()
    };
    let mut preview_request = request.clone();
    let object = preview_request.as_object_mut().ok_or_else(|| {
        ReviewError::new(
            "INVALID_REQUEST",
            "review snapshot request must be an object",
        )
    })?;
    object.insert("workingDiff".to_string(), Value::String(working_diff));
    if base_ref.is_some() {
        object.insert("rangeDiff".to_string(), Value::String(range_diff));
    }
    let commands = plan_review_diff_commands(&workspace_path, base_ref.as_deref());
    let preview = build_session_diff_preview(
        session,
        &workspace_path,
        base_ref.as_deref(),
        &preview_request,
    )?;
    Ok(json!({
        "commands": commands,
        "preview": preview
    }))
}

pub fn snapshot_authorized_session_review(
    request: &Value,
    state: &Value,
) -> Result<Value, ReviewError> {
    let request = focused_session_request(request, state)?;
    snapshot_session_review(&request)
}

pub fn decide_session_review(request: &Value) -> Result<Value, ReviewError> {
    let session = require_session(request.get("session"))?;
    let workspace_path = require_workspace_path(
        request
            .get("workspacePath")
            .and_then(Value::as_str)
            .or_else(|| session.get("workspacePath").and_then(Value::as_str)),
    )?;
    let decision = normalize_decision(request.get("decision").and_then(Value::as_str))?;
    let expected_hash =
        required_diff_hash(request.get("expectedDiffHash").and_then(Value::as_str))?;
    let source_id = optional_source_id(request.get("sourceId").and_then(Value::as_str))?;
    let snapshot = snapshot_session_review(request)?;
    let preview = snapshot.get("preview").ok_or_else(|| {
        ReviewError::new(
            "INVALID_REVIEW_PREVIEW",
            "review snapshot did not include a preview",
        )
    })?;
    let source = preview_source(preview, &source_id)?;
    let current_hash = string_field(source, "diffHash").ok_or_else(|| {
        ReviewError::new(
            "INVALID_REVIEW_PREVIEW",
            "review source did not include a diff hash",
        )
    })?;
    if current_hash != expected_hash {
        return Err(ReviewError::new(
            "STALE_REVIEW_DIFF",
            format!("Current {source_id} diff hash is {current_hash}, expected {expected_hash}"),
        ));
    }

    let decided_at = timestamp(request.get("decidedAt"));
    let file_name = decision_file_name(
        string_field(session, "id").unwrap(),
        &source_id,
        &decision,
        current_hash,
        &decided_at,
    );
    let record = json!({
        "kind": "contexts-review-decision",
        "sessionId": string_field(session, "id").unwrap(),
        "contextId": string_field(session, "contextId").unwrap(),
        "workspacePath": workspace_path,
        "decision": decision,
        "sourceId": source_id,
        "expectedDiffHash": expected_hash,
        "diffHash": current_hash,
        "decidedAt": decided_at,
        "previewGeneratedAt": string_field(preview, "generatedAt"),
        "totals": source.get("totals").cloned().unwrap_or_else(|| json!({})),
        "files": source.get("files").cloned().unwrap_or_else(|| json!([])),
    });
    let record_path = persist_decision_record(request, &workspace_path, &file_name, &record)?;
    let restored = if decision == "reject" {
        restore_workspace_to_head(request, &workspace_path)?;
        true
    } else {
        false
    };

    Ok(json!({
        "decision": record,
        "recordPath": record_path,
        "restored": restored,
        "preview": preview
    }))
}

pub fn decide_authorized_session_review(
    request: &Value,
    state: &Value,
) -> Result<Value, ReviewError> {
    let request = focused_session_request(request, state)?;
    decide_session_review(&request)
}

fn plan_review_diff_commands(workspace_path: &str, base_ref: Option<&str>) -> Vec<Value> {
    let mut commands = vec![json!({
        "id": "working-tree",
        "cwd": workspace_path,
        "args": ["diff", "HEAD"]
    })];
    if let Some(base_ref) = base_ref {
        commands.push(json!({
            "id": "branch-range",
            "cwd": workspace_path,
            "args": ["diff", format!("{base_ref}...HEAD")]
        }));
    }
    commands
}

fn read_diff_source(
    request: &Value,
    workspace_path: &str,
    revision: &str,
) -> Result<String, ReviewError> {
    let (command, args) = if is_remote_request(request)? {
        remote_git_diff_command(request, workspace_path, revision)?
    } else {
        local_git_diff_command(request, workspace_path, revision)?
    };
    run_diff_command(command, args)
}

fn restore_workspace_to_head(
    request: &Value,
    workspace_path: &str,
) -> Result<(), ReviewError> {
    let (command, args) = if is_remote_request(request)? {
        remote_git_restore_command(request, workspace_path)?
    } else {
        local_git_restore_command(request, workspace_path)?
    };
    run_status_command(command, args, "REVIEW_RESTORE_FAILED")
}

fn local_git_diff_command(
    request: &Value,
    workspace_path: &str,
    revision: &str,
) -> Result<(String, Vec<String>), ReviewError> {
    let git = git_command(request)?;
    let workspace = local_workspace_directory(workspace_path)?;
    Ok((
        git,
        vec![
            "-C".to_string(),
            workspace.to_string_lossy().to_string(),
            "diff".to_string(),
            revision.to_string(),
        ],
    ))
}

fn remote_git_diff_command(
    request: &Value,
    workspace_path: &str,
    revision: &str,
) -> Result<(String, Vec<String>), ReviewError> {
    let workspace = remote_workspace_path(workspace_path)?;
    remote_git_command(
        request,
        &workspace,
        vec!["diff".to_string(), revision.to_string()],
    )
}

/// Build `git <args>` to run in the remote workspace over the SSH master. The
/// master reuse, keepalive, and option allowlist live in the transport, so this
/// no longer assembles any ssh argv itself.
fn remote_git_command(
    request: &Value,
    workspace: &str,
    git_args: Vec<String>,
) -> Result<(String, Vec<String>), ReviewError> {
    let git = git_command(request)?;
    let profile = resolve_profile(request).map_err(review_err)?;
    let transport = transport_for(&profile).map_err(review_err)?;
    let spec = ExecSpec::new(git, git_args)
        .cwd(workspace.to_string())
        .env("PATH", REMOTE_USER_BIN_PATH);
    let plan = transport.plan(&spec).map_err(review_err)?;
    Ok((plan.command, plan.args))
}

fn is_remote_request(request: &Value) -> Result<bool, ReviewError> {
    Ok(resolve_profile(request).map_err(review_err)?.is_remote())
}

fn review_err(error: TransportError) -> ReviewError {
    ReviewError::new(&error.code, error.message)
}

fn local_git_restore_command(
    request: &Value,
    workspace_path: &str,
) -> Result<(String, Vec<String>), ReviewError> {
    let git = git_command(request)?;
    let workspace = local_workspace_directory(workspace_path)?;
    Ok((
        git,
        vec![
            "-C".to_string(),
            workspace.to_string_lossy().to_string(),
            "restore".to_string(),
            "--source=HEAD".to_string(),
            "--staged".to_string(),
            "--worktree".to_string(),
            ".".to_string(),
        ],
    ))
}

fn remote_git_restore_command(
    request: &Value,
    workspace_path: &str,
) -> Result<(String, Vec<String>), ReviewError> {
    let workspace = remote_workspace_path(workspace_path)?;
    remote_git_command(
        request,
        &workspace,
        vec![
            "restore".to_string(),
            "--source=HEAD".to_string(),
            "--staged".to_string(),
            "--worktree".to_string(),
            ".".to_string(),
        ],
    )
}

fn run_diff_command(command: String, args: Vec<String>) -> Result<String, ReviewError> {
    let output = Command::new(&command)
        .args(&args)
        .output()
        .map_err(|error| {
            ReviewError::new(
                "REVIEW_DIFF_FAILED",
                format!("Could not run git diff command: {error}"),
            )
        })?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        return Err(ReviewError::new(
            "REVIEW_DIFF_FAILED",
            first_non_empty(&[stderr.as_str(), stdout.as_str()])
                .unwrap_or("git diff command failed"),
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

fn run_status_command(
    command: String,
    args: Vec<String>,
    code: &str,
) -> Result<(), ReviewError> {
    let output = Command::new(&command)
        .args(&args)
        .output()
        .map_err(|error| ReviewError::new(code, format!("Could not run command: {error}")))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        return Err(ReviewError::new(
            code,
            first_non_empty(&[stderr.as_str(), stdout.as_str()]).unwrap_or("command failed"),
        ));
    }
    Ok(())
}

fn build_session_diff_preview(
    session: &Value,
    workspace_path: &str,
    base_ref: Option<&str>,
    request: &Value,
) -> Result<Value, ReviewError> {
    let generated_at = timestamp(request.get("generatedAt"));
    let truncate_bytes = normalize_truncate_bytes(request.get("truncateBytes"))?;
    let mut sources = vec![build_diff_source(DiffSourceInput {
        id: "working-tree",
        kind: "working-tree",
        title: "Working tree",
        base_ref: "HEAD",
        head_ref: "WORKTREE",
        diff: request
            .get("workingDiff")
            .and_then(Value::as_str)
            .unwrap_or_default(),
        truncate_bytes,
    })?];
    if let Some(base_ref) = base_ref {
        sources.push(build_diff_source(DiffSourceInput {
            id: "branch-range",
            kind: "branch-range",
            title: &format!("vs {base_ref}"),
            base_ref,
            head_ref: "HEAD",
            diff: request
                .get("rangeDiff")
                .and_then(Value::as_str)
                .unwrap_or_default(),
            truncate_bytes,
        })?);
    }
    Ok(json!({
        "sessionId": string_field(session, "id").unwrap(),
        "contextId": string_field(session, "contextId").unwrap(),
        "workspacePath": workspace_path,
        "generatedAt": generated_at,
        "sources": sources,
    }))
}

fn preview_source<'a>(preview: &'a Value, source_id: &str) -> Result<&'a Value, ReviewError> {
    preview
        .get("sources")
        .and_then(Value::as_array)
        .and_then(|sources| {
            sources
                .iter()
                .find(|source| string_field(source, "id") == Some(source_id))
        })
        .ok_or_else(|| {
            ReviewError::new(
                "REVIEW_SOURCE_NOT_FOUND",
                format!("review source not found: {source_id}"),
            )
        })
}

struct DiffSourceInput<'a> {
    id: &'a str,
    kind: &'a str,
    title: &'a str,
    base_ref: &'a str,
    head_ref: &'a str,
    diff: &'a str,
    truncate_bytes: usize,
}

fn build_diff_source(input: DiffSourceInput<'_>) -> Result<Value, ReviewError> {
    let diff_bytes = input.diff.as_bytes();
    let truncated = diff_bytes.len() > input.truncate_bytes;
    let diff = if truncated {
        String::from_utf8_lossy(&diff_bytes[..input.truncate_bytes]).to_string()
    } else {
        input.diff.to_string()
    };
    let files = parse_unified_diff(&diff)
        .into_iter()
        .map(summarize_file)
        .collect::<Vec<_>>();
    let totals = files.iter().fold(
        json!({ "files": 0, "additions": 0, "deletions": 0, "binaryFiles": 0 }),
        |mut totals, file| {
            totals["files"] = json!(totals["files"].as_u64().unwrap_or(0) + 1);
            totals["additions"] = json!(
                totals["additions"].as_u64().unwrap_or(0)
                    + file.get("additions").and_then(Value::as_u64).unwrap_or(0)
            );
            totals["deletions"] = json!(
                totals["deletions"].as_u64().unwrap_or(0)
                    + file.get("deletions").and_then(Value::as_u64).unwrap_or(0)
            );
            if file
                .get("isBinary")
                .and_then(Value::as_bool)
                .unwrap_or(false)
            {
                totals["binaryFiles"] = json!(totals["binaryFiles"].as_u64().unwrap_or(0) + 1);
            }
            totals
        },
    );

    Ok(json!({
        "id": input.id,
        "kind": input.kind,
        "title": input.title,
        "baseRef": input.base_ref,
        "headRef": input.head_ref,
        "diff": diff,
        "diffHash": hash_diff(&diff),
        "truncated": truncated,
        "files": files,
        "totals": totals,
    }))
}

fn parse_unified_diff(text: &str) -> Vec<DiffFile> {
    if text.trim().is_empty() {
        return Vec::new();
    }
    let mut files: Vec<DiffFile> = Vec::new();
    let mut current: Option<DiffFile> = None;

    for line in text.split('\n') {
        if line.starts_with("diff --git ") {
            if let Some(file) = current.take() {
                files.push(file);
            }
            let (old_path, new_path) = parse_git_header_paths(line);
            current = Some(DiffFile {
                old_path,
                new_path,
                additions: 0,
                deletions: 0,
                is_binary: false,
                is_new: false,
                is_deleted: false,
                rename_from: None,
                rename_to: None,
            });
            continue;
        }

        let Some(file) = current.as_mut() else {
            continue;
        };

        if line.starts_with("new file mode ") {
            file.is_new = true;
            continue;
        }
        if line.starts_with("deleted file mode ") {
            file.is_deleted = true;
            continue;
        }
        if let Some(rename_from) = line.strip_prefix("rename from ") {
            file.rename_from = Some(rename_from.trim().to_string());
            continue;
        }
        if let Some(rename_to) = line.strip_prefix("rename to ") {
            file.rename_to = Some(rename_to.trim().to_string());
            continue;
        }
        if let Some(old_path) = line.strip_prefix("--- ") {
            file.old_path = strip_path_prefix(old_path);
            file.is_deleted = file.old_path.is_some() && file.new_path.is_none();
            continue;
        }
        if let Some(new_path) = line.strip_prefix("+++ ") {
            file.new_path = strip_path_prefix(new_path);
            file.is_new = file.old_path.is_none() && file.new_path.is_some();
            continue;
        }
        if line.starts_with("Binary files") || line.starts_with("GIT binary patch") {
            file.is_binary = true;
            continue;
        }
        if line.starts_with("+++") || line.starts_with("---") {
            continue;
        }
        if line.starts_with('+') {
            file.additions += 1;
            continue;
        }
        if line.starts_with('-') {
            file.deletions += 1;
        }
    }

    if let Some(file) = current {
        files.push(file);
    }
    files
}

fn summarize_file(file: DiffFile) -> Value {
    let old_path = file.old_path.or(file.rename_from);
    let new_path = file.new_path.or(file.rename_to);
    let path = new_path
        .clone()
        .or_else(|| old_path.clone())
        .unwrap_or_else(|| "unknown".to_string());
    let status = if file.is_new || old_path.is_none() {
        "added"
    } else if file.is_deleted || new_path.is_none() {
        "deleted"
    } else if old_path != new_path {
        "renamed"
    } else if file.is_binary {
        "binary"
    } else {
        "modified"
    };
    json!({
        "path": path,
        "oldPath": old_path,
        "newPath": new_path,
        "status": status,
        "additions": file.additions,
        "deletions": file.deletions,
        "isBinary": file.is_binary,
    })
}

fn parse_git_header_paths(line: &str) -> (Option<String>, Option<String>) {
    let body = line.trim_start_matches("diff --git ");
    let Some(marker) = body.find(" b/") else {
        return (None, None);
    };
    (
        strip_path_prefix(&body[..marker]),
        strip_path_prefix(&body[marker + 1..]),
    )
}

fn strip_path_prefix(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed == "/dev/null" {
        return None;
    }
    Some(
        trimmed
            .strip_prefix("a/")
            .or_else(|| trimmed.strip_prefix("b/"))
            .unwrap_or(trimmed)
            .to_string(),
    )
}

fn normalize_decision(value: Option<&str>) -> Result<String, ReviewError> {
    let decision = value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| ReviewError::new("INVALID_REVIEW_DECISION", "decision is required"))?;
    match decision {
        "approve" | "reject" => Ok(decision.to_string()),
        _ => Err(ReviewError::new(
            "INVALID_REVIEW_DECISION",
            "decision must be approve or reject",
        )),
    }
}

fn required_diff_hash(value: Option<&str>) -> Result<String, ReviewError> {
    let hash = value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            ReviewError::new("INVALID_DIFF_HASH", "expectedDiffHash is required")
        })?;
    if hash.len() != 16 || !hash.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return Err(ReviewError::new(
            "INVALID_DIFF_HASH",
            "expectedDiffHash must be a 16 character hex hash",
        ));
    }
    Ok(hash.to_string())
}

fn optional_source_id(value: Option<&str>) -> Result<String, ReviewError> {
    let source = value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("working-tree");
    if source.starts_with('-')
        || source.contains('/')
        || source.contains('\\')
        || source.contains('\n')
        || source.contains('\r')
    {
        return Err(ReviewError::new(
            "INVALID_REVIEW_SOURCE",
            "sourceId must be a plain review source id",
        ));
    }
    Ok(source.to_string())
}

fn optional_base_ref(value: Option<&str>) -> Result<Option<String>, ReviewError> {
    let Some(raw) = value.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    if raw.starts_with('-')
        || raw.contains("..")
        || raw.chars().any(|ch| {
            ch.is_whitespace()
                || matches!(ch, '~' | '^' | ':' | '?' | '*' | '[' | '\\')
                || ch.is_control()
        })
    {
        return Err(ReviewError::new(
            "INVALID_BASE_REF",
            "Base ref is not safe for git diff",
        ));
    }
    Ok(Some(raw.to_string()))
}

fn persist_decision_record(
    request: &Value,
    workspace_path: &str,
    file_name: &str,
    record: &Value,
) -> Result<String, ReviewError> {
    if is_remote_request(request)? {
        return persist_remote_decision_record(request, workspace_path, file_name, record);
    }
    persist_local_decision_record(workspace_path, file_name, record)
}

fn persist_local_decision_record(
    workspace_path: &str,
    file_name: &str,
    record: &Value,
) -> Result<String, ReviewError> {
    let workspace = local_workspace_directory(workspace_path)?;
    let pi_dir = workspace.join(".pi");
    reject_symlink(&pi_dir)?;
    fs::create_dir_all(&pi_dir).map_err(|error| {
        ReviewError::new(
            "REVIEW_DECISION_WRITE_FAILED",
            format!("Could not create .pi directory: {error}"),
        )
    })?;
    let decision_dir = pi_dir.join("review-decisions");
    reject_symlink(&decision_dir)?;
    fs::create_dir_all(&decision_dir).map_err(|error| {
        ReviewError::new(
            "REVIEW_DECISION_WRITE_FAILED",
            format!("Could not create review decision directory: {error}"),
        )
    })?;
    let path = decision_dir.join(file_name);
    let body = serde_json::to_string_pretty(record).map_err(|error| {
        ReviewError::new(
            "REVIEW_DECISION_WRITE_FAILED",
            format!("Could not serialize review decision: {error}"),
        )
    })?;
    fs::write(&path, format!("{body}\n")).map_err(|error| {
        ReviewError::new(
            "REVIEW_DECISION_WRITE_FAILED",
            format!("Could not write review decision: {error}"),
        )
    })?;
    Ok(path.to_string_lossy().to_string())
}

fn persist_remote_decision_record(
    request: &Value,
    workspace_path: &str,
    file_name: &str,
    record: &Value,
) -> Result<String, ReviewError> {
    let workspace = remote_workspace_path(workspace_path)?;
    let remote_path = format!("{workspace}/.pi/review-decisions/{file_name}");
    // The symlink guards + mkdir + `cat >` are a shell pipeline, so they run as
    // a single `sh -c` whose stdin (the record body) the transport streams in.
    // Same safety checks as before; the ssh argv is built by the transport.
    let guard = format!(
        "if [ -L .pi ]; then exit 12; fi && mkdir -p .pi/review-decisions && if [ -L .pi/review-decisions ]; then exit 13; fi && cat > {}",
        shell_quote(&format!(".pi/review-decisions/{file_name}")),
    );
    let profile = resolve_profile(request).map_err(review_err)?;
    let transport = transport_for(&profile).map_err(review_err)?;
    let spec = ExecSpec::new("sh", vec!["-c".to_string(), guard]).cwd(workspace.clone());
    let plan = transport.plan(&spec).map_err(review_err)?;
    let body = serde_json::to_string_pretty(record).map_err(|error| {
        ReviewError::new(
            "REVIEW_DECISION_WRITE_FAILED",
            format!("Could not serialize review decision: {error}"),
        )
    })?;
    run_stdin_command(
        plan.command,
        plan.args,
        format!("{body}\n"),
        "REVIEW_DECISION_WRITE_FAILED",
    )?;
    Ok(remote_path)
}

fn run_stdin_command(
    command: String,
    args: Vec<String>,
    stdin: String,
    code: &str,
) -> Result<(), ReviewError> {
    let mut child = Command::new(&command)
        .args(&args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| ReviewError::new(code, format!("Could not run command: {error}")))?;
    if let Some(mut child_stdin) = child.stdin.take() {
        child_stdin.write_all(stdin.as_bytes()).map_err(|error| {
            ReviewError::new(code, format!("Could not write command stdin: {error}"))
        })?;
    }
    let output = child
        .wait_with_output()
        .map_err(|error| ReviewError::new(code, format!("Command failed: {error}")))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        return Err(ReviewError::new(
            code,
            first_non_empty(&[stderr.as_str(), stdout.as_str()]).unwrap_or("command failed"),
        ));
    }
    Ok(())
}

fn reject_symlink(path: &Path) -> Result<(), ReviewError> {
    let Ok(metadata) = fs::symlink_metadata(path) else {
        return Ok(());
    };
    if metadata.file_type().is_symlink() {
        return Err(ReviewError::new(
            "REVIEW_DECISION_STORE_UNSAFE",
            "review decision store must not be a symlink",
        ));
    }
    Ok(())
}

fn decision_file_name(
    session_id: &str,
    source_id: &str,
    decision: &str,
    diff_hash: &str,
    decided_at: &str,
) -> String {
    format!(
        "{}-{}-{}-{}-{}.json",
        safe_component(session_id),
        safe_component(source_id),
        safe_component(decision),
        safe_component(diff_hash),
        safe_component(decided_at),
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

fn normalize_truncate_bytes(value: Option<&Value>) -> Result<usize, ReviewError> {
    match value {
        None => Ok(DEFAULT_TRUNCATE_BYTES),
        Some(value) => value
            .as_u64()
            .filter(|number| *number >= 1024)
            .map(|number| number as usize)
            .ok_or_else(|| {
                ReviewError::new(
                    "INVALID_TRUNCATE_BYTES",
                    "truncateBytes must be an integer >= 1024",
                )
            }),
    }
}

fn require_workspace_path(value: Option<&str>) -> Result<String, ReviewError> {
    let path = value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| ReviewError::new("INVALID_REQUEST", "workspacePath is required"))?;
    if path.contains('\0') {
        return Err(ReviewError::new(
            "INVALID_WORKSPACE_PATH",
            "workspacePath must not contain null bytes",
        ));
    }
    Ok(path.to_string())
}

fn local_workspace_directory(value: &str) -> Result<PathBuf, ReviewError> {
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
        ReviewError::new(
            "INVALID_WORKSPACE",
            format!(
                "Workspace directory not found: {}",
                normalized.to_string_lossy()
            ),
        )
    })?;
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err(ReviewError::new(
            "INVALID_WORKSPACE",
            "Workspace must be a real directory",
        ));
    }
    Ok(normalized)
}

fn remote_workspace_path(value: &str) -> Result<String, ReviewError> {
    let raw = value.trim();
    if raw.contains('\n') || raw.contains('\r') {
        return Err(ReviewError::new(
            "INVALID_WORKSPACE_PATH",
            "workspacePath cannot contain newlines",
        ));
    }
    if !raw.starts_with('/') || has_parent_traversal(&raw.replace('\\', "/")) {
        return Err(ReviewError::new(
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

fn require_session(value: Option<&Value>) -> Result<&Value, ReviewError> {
    let session = value.ok_or_else(|| {
        ReviewError::new("INVALID_SESSION", "Context session record is invalid")
    })?;
    if string_field(session, "id").is_none() || string_field(session, "contextId").is_none() {
        return Err(ReviewError::new(
            "INVALID_SESSION",
            "Context session record is invalid",
        ));
    }
    Ok(session)
}

fn focused_session_request(request: &Value, state: &Value) -> Result<Value, ReviewError> {
    crate::tend_authz::focused_session_request(
        request,
        state,
        &["gitCommand"],
        &["reviewTransport", "terminalTransport"],
    )
    .map_err(|error| ReviewError::new(error.code, error.message))
}

fn git_command(request: &Value) -> Result<String, ReviewError> {
    let command = request
        .get("gitCommand")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(DEFAULT_GIT_COMMAND);
    validate_executable(command, "INVALID_GIT_COMMAND")?;
    Ok(command.to_string())
}

fn validate_executable(value: &str, code: &str) -> Result<(), ReviewError> {
    if value.is_empty() || value.starts_with('-') || value.contains('\n') || value.contains('\r') {
        return Err(ReviewError::new(
            code,
            "executable override must be a plain executable path or name",
        ));
    }
    Ok(())
}

fn hash_diff(diff: &str) -> String {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    for byte in diff.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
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
    use std::fs;
    use std::path::Path;
    use std::process::Command;
    use std::time::{SystemTime, UNIX_EPOCH};

    const GENERATED_AT: &str = "2026-06-16T00:00:00.000Z";
    const SAMPLE_DIFF: &str = r#"diff --git a/src/app.js b/src/app.js
index 1111111..2222222 100644
--- a/src/app.js
+++ b/src/app.js
@@ -1,3 +1,4 @@
 import x from "x";
-const answer = 41;
+const answer = 42;
+const label = "tend";
 export { answer };
diff --git a/docs/old.md b/docs/new.md
similarity index 91%
rename from docs/old.md
rename to docs/new.md
--- a/docs/old.md
+++ b/docs/new.md
@@ -1 +1 @@
-Old
+New
diff --git a/assets/logo.png b/assets/logo.png
index 1111111..2222222 100644
Binary files a/assets/logo.png and b/assets/logo.png differ
diff --git a/src/new.js b/src/new.js
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/src/new.js
@@ -0,0 +1 @@
+export const created = true;
diff --git a/src/deleted.js b/src/deleted.js
deleted file mode 100644
index 4444444..0000000
--- a/src/deleted.js
+++ /dev/null
@@ -1 +0,0 @@
-export const removed = true;
"#;

    #[test]
    fn prepares_review_commands_and_summaries() {
        let result = prepare_session_review(&json!({
            "session": { "id": "review-1", "contextId": "reviewers", "workspacePath": "/tmp/review-1" },
            "baseRef": "origin/main",
            "workingDiff": SAMPLE_DIFF,
            "rangeDiff": "",
            "generatedAt": GENERATED_AT
        }))
        .expect("review prepares");

        assert_eq!(result["commands"][0]["args"], json!(["diff", "HEAD"]));
        assert_eq!(
            result["commands"][1]["args"],
            json!(["diff", "origin/main...HEAD"])
        );
        let preview = &result["preview"];
        assert_eq!(preview["sessionId"], "review-1");
        assert_eq!(preview["contextId"], "reviewers");
        assert_eq!(preview["workspacePath"], "/tmp/review-1");
        assert_eq!(preview["generatedAt"], GENERATED_AT);

        let working = &preview["sources"][0];
        assert_eq!(working["id"], "working-tree");
        assert_eq!(working["diffHash"].as_str().unwrap().len(), 16);
        assert_eq!(
            working["totals"],
            json!({ "files": 5, "additions": 4, "deletions": 3, "binaryFiles": 1 })
        );
        assert_eq!(
            working["files"]
                .as_array()
                .unwrap()
                .iter()
                .map(|file| (
                    file["path"].as_str().unwrap().to_string(),
                    file["status"].as_str().unwrap().to_string()
                ))
                .collect::<Vec<_>>(),
            vec![
                ("src/app.js".to_string(), "modified".to_string()),
                ("docs/new.md".to_string(), "renamed".to_string()),
                ("assets/logo.png".to_string(), "binary".to_string()),
                ("src/new.js".to_string(), "added".to_string()),
                ("src/deleted.js".to_string(), "deleted".to_string()),
            ]
        );
        assert_eq!(preview["sources"][1]["title"], "vs origin/main");
    }

    #[test]
    fn snapshots_local_workspace_diffs_from_git() {
        let root = temp_root("snapshot");
        init_repo(&root);
        fs::write(root.join("src.txt"), "one\ntwo\nthree\n").unwrap();
        run_git(&root, &["add", "src.txt"]);
        run_git(
            &root,
            &[
                "-c",
                "user.name=Tend Test",
                "-c",
                "user.email=contexts@example.test",
                "commit",
                "-m",
                "initial",
            ],
        );
        fs::write(root.join("src.txt"), "one\ntwo changed\nthree\nfour\n").unwrap();

        let result = snapshot_session_review(&json!({
            "session": { "id": "work-1", "contextId": "working", "workspacePath": root },
            "generatedAt": GENERATED_AT
        }))
        .expect("snapshot succeeds");

        let preview = &result["preview"];
        assert_eq!(preview["sessionId"], "work-1");
        assert_eq!(preview["workspacePath"], root.to_string_lossy().as_ref());
        let working = &preview["sources"][0];
        assert_eq!(
            working["totals"],
            json!({ "files": 1, "additions": 2, "deletions": 1, "binaryFiles": 0 })
        );
        assert_eq!(working["files"][0]["path"], "src.txt");
        assert!(working["diff"].as_str().unwrap().contains("two changed"));
    }

    #[test]
    fn review_snapshot_rejects_non_repo_workspaces_with_coded_error() {
        let root = temp_root("not-repo");
        let err = snapshot_session_review(&json!({
            "session": { "id": "work-1", "contextId": "working", "workspacePath": root },
            "generatedAt": GENERATED_AT
        }))
        .expect_err("non-repo rejected");

        assert_eq!(err.code, "REVIEW_DIFF_FAILED");
    }

    #[test]
    fn approve_records_decision_for_exact_diff_hash() {
        let root = temp_root("approve");
        init_repo(&root);
        fs::write(root.join("src.txt"), "one\ntwo\n").unwrap();
        run_git(&root, &["add", "src.txt"]);
        run_git(
            &root,
            &[
                "-c",
                "user.name=Tend Test",
                "-c",
                "user.email=contexts@example.test",
                "commit",
                "-m",
                "initial",
            ],
        );
        fs::write(root.join("src.txt"), "one\ntwo changed\n").unwrap();
        let session = json!({ "id": "work-1", "contextId": "working", "workspacePath": root });
        let snapshot = snapshot_session_review(&json!({
            "session": session,
            "generatedAt": GENERATED_AT
        }))
        .expect("snapshot succeeds");
        let hash = snapshot["preview"]["sources"][0]["diffHash"]
            .as_str()
            .unwrap();

        let decision = decide_session_review(&json!({
            "session": session,
            "expectedDiffHash": hash,
            "decision": "approve",
            "decidedAt": "2026-06-17T00:00:00.000Z"
        }))
        .expect("decision records");

        assert_eq!(decision["decision"]["decision"], "approve");
        assert_eq!(decision["decision"]["diffHash"], hash);
        assert_eq!(decision["restored"], false);
        assert!(Path::new(decision["recordPath"].as_str().unwrap()).exists());
        assert!(git_diff(&root).contains("two changed"));
    }

    #[test]
    fn reject_requires_fresh_hash_and_restores_tracked_changes() {
        let root = temp_root("reject");
        init_repo(&root);
        fs::write(root.join("src.txt"), "one\ntwo\n").unwrap();
        run_git(&root, &["add", "src.txt"]);
        run_git(
            &root,
            &[
                "-c",
                "user.name=Tend Test",
                "-c",
                "user.email=contexts@example.test",
                "commit",
                "-m",
                "initial",
            ],
        );
        fs::write(root.join("src.txt"), "one\ntwo changed\n").unwrap();
        let session = json!({ "id": "work-1", "contextId": "working", "workspacePath": root });

        let stale = decide_session_review(&json!({
            "session": session,
            "expectedDiffHash": "0000000000000000",
            "decision": "reject",
            "decidedAt": "2026-06-17T00:00:00.000Z"
        }))
        .expect_err("stale hash rejected");
        assert_eq!(stale.code, "STALE_REVIEW_DIFF");
        assert!(git_diff(&root).contains("two changed"));

        let snapshot = snapshot_session_review(&json!({
            "session": session,
            "generatedAt": GENERATED_AT
        }))
        .expect("snapshot succeeds");
        let hash = snapshot["preview"]["sources"][0]["diffHash"]
            .as_str()
            .unwrap();
        let decision = decide_session_review(&json!({
            "session": session,
            "expectedDiffHash": hash,
            "decision": "reject",
            "decidedAt": "2026-06-17T00:00:00.000Z"
        }))
        .expect("reject restores");

        assert_eq!(decision["decision"]["decision"], "reject");
        assert_eq!(decision["restored"], true);
        assert!(Path::new(decision["recordPath"].as_str().unwrap()).exists());
        assert_eq!(git_diff(&root), "");
        assert_eq!(
            fs::read_to_string(root.join("src.txt")).unwrap(),
            "one\ntwo\n"
        );
    }

    #[test]
    fn clean_approve_is_noop_with_decision_record() {
        let root = temp_root("clean-approve");
        init_repo(&root);
        fs::write(root.join("src.txt"), "one\n").unwrap();
        run_git(&root, &["add", "src.txt"]);
        run_git(
            &root,
            &[
                "-c",
                "user.name=Tend Test",
                "-c",
                "user.email=contexts@example.test",
                "commit",
                "-m",
                "initial",
            ],
        );
        let session = json!({ "id": "work-1", "contextId": "working", "workspacePath": root });

        let decision = decide_session_review(&json!({
            "session": session,
            "expectedDiffHash": "cbf29ce484222325",
            "decision": "approve",
            "decidedAt": "2026-06-17T00:00:00.000Z"
        }))
        .expect("clean approval records");

        assert_eq!(decision["decision"]["totals"]["files"], 0);
        assert_eq!(decision["restored"], false);
        assert!(Path::new(decision["recordPath"].as_str().unwrap()).exists());
        assert_eq!(git_diff(&root), "");
    }

    #[test]
    fn authorized_review_snapshot_ignores_forged_workspace_and_command_inputs() {
        let root = temp_root("authorized-snapshot");
        let workspace = root.join("workspace");
        let forged_workspace = root.join("forged");
        fs::create_dir_all(&workspace).unwrap();
        fs::create_dir_all(&forged_workspace).unwrap();
        init_repo(&workspace);
        fs::write(workspace.join("src.txt"), "one\n").unwrap();
        run_git(&workspace, &["add", "src.txt"]);
        run_git(
            &workspace,
            &[
                "-c",
                "user.name=Tend Test",
                "-c",
                "user.email=contexts@example.test",
                "commit",
                "-m",
                "initial",
            ],
        );
        fs::write(workspace.join("src.txt"), "one changed\n").unwrap();
        let state = app_state(session("work-1", "working", &workspace), "work-1", None);

        let snapshot = snapshot_authorized_session_review(
            &json!({
                "sessionId": "work-1",
                "session": session("work-1", "working", &forged_workspace),
                "workspacePath": forged_workspace,
                "gitCommand": "false",
                "sshTarget": "evilbox",
                "transport": {
                    "kind": "ssh",
                    "target": "evilbox",
                    "sshOptions": ["ProxyCommand=sh -c evil"]
                },
                "generatedAt": GENERATED_AT
            }),
            &state,
        )
        .expect("authorized snapshot uses canonical workspace");

        let preview = &snapshot["preview"];
        assert_eq!(
            preview["workspacePath"],
            workspace.to_string_lossy().as_ref()
        );
        assert!(preview["sources"][0]["diff"]
            .as_str()
            .unwrap()
            .contains("one changed"));
    }

    #[test]
    fn authorized_review_decision_records_against_canonical_focused_session() {
        let root = temp_root("authorized-decision");
        let workspace = root.join("workspace");
        let forged_workspace = root.join("forged");
        fs::create_dir_all(&workspace).unwrap();
        fs::create_dir_all(&forged_workspace).unwrap();
        init_repo(&workspace);
        fs::write(workspace.join("src.txt"), "one\n").unwrap();
        run_git(&workspace, &["add", "src.txt"]);
        run_git(
            &workspace,
            &[
                "-c",
                "user.name=Tend Test",
                "-c",
                "user.email=contexts@example.test",
                "commit",
                "-m",
                "initial",
            ],
        );
        fs::write(workspace.join("src.txt"), "one changed\n").unwrap();
        let state = app_state(session("work-1", "working", &workspace), "work-1", None);
        let snapshot = snapshot_authorized_session_review(
            &json!({
                "sessionId": "work-1",
                "generatedAt": GENERATED_AT
            }),
            &state,
        )
        .expect("snapshot succeeds");
        let hash = snapshot["preview"]["sources"][0]["diffHash"]
            .as_str()
            .unwrap();

        let decision = decide_authorized_session_review(
            &json!({
                "sessionId": "work-1",
                "session": session("work-1", "working", &forged_workspace),
                "workspacePath": forged_workspace,
                "expectedDiffHash": hash,
                "decision": "approve",
                "decidedAt": "2026-06-17T00:00:00.000Z"
            }),
            &state,
        )
        .expect("authorized decision records");

        assert_eq!(
            decision["decision"]["workspacePath"],
            workspace.to_string_lossy().as_ref()
        );
        assert!(Path::new(decision["recordPath"].as_str().unwrap()).starts_with(&workspace));
    }

    #[test]
    fn authorized_review_rejects_non_focused_sessions_and_strips_forged_transport() {
        let root = temp_root("authorized-focus");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        let state = app_state(
            session("work-1", "working", &workspace),
            "work-1",
            Some(json!({
                "kind": "ssh",
                "target": "devbox",
                "sshOptions": ["ConnectTimeout=5"]
            })),
        );

        let authorized = focused_session_request(
            &json!({
                "sessionId": "work-1",
                "session": session("work-1", "working", Path::new("/tmp/forged")),
                "workspacePath": "/tmp/forged",
                "sshTarget": "evilbox",
                "transport": {
                    "kind": "ssh",
                    "target": "evilbox",
                    "sshOptions": ["ProxyCommand=sh -c evil"]
                },
                "gitCommand": "false"
            }),
            &state,
        )
        .expect("focused request is authorized");
        assert_eq!(
            authorized["session"]["workspacePath"],
            workspace.to_string_lossy().as_ref()
        );
        assert_eq!(authorized["transport"]["target"], "devbox");
        assert!(authorized.get("sshTarget").is_none());
        assert!(authorized.get("gitCommand").is_none());

        let err = prepare_authorized_session_review(
            &json!({
                "sessionId": "other-session",
                "workingDiff": SAMPLE_DIFF
            }),
            &state,
        )
        .expect_err("a session not in the board is rejected");
        assert_eq!(err.code, "SESSION_NOT_FOUND");
    }

    #[test]
    fn builds_remote_git_diff_commands_with_safe_ssh_options() {
        let (command, args) = remote_git_diff_command(
            &json!({
                "transport": {
                    "target": "devbox",
                    "sshOptions": ["ConnectTimeout=5"]
                }
            }),
            "/srv/pi/workspaces/work-1",
            "origin/main...HEAD",
        )
        .expect("remote command");

        assert_eq!(command, "ssh");
        assert_eq!(args[0], "-T");
        assert!(args.iter().any(|a| a.contains("ControlPath=")), "args: {args:?}");
        assert!(args.iter().any(|a| a == "ConnectTimeout=5"));
        assert_eq!(args[args.len() - 2], "devbox");
        assert_eq!(
            args.last().unwrap(),
            "cd '/srv/pi/workspaces/work-1' && PATH=$HOME/.local/bin:$PATH 'git' 'diff' 'origin/main...HEAD'"
        );

        let bad_option = remote_git_diff_command(
            &json!({ "transport": { "target": "devbox", "sshOptions": ["ProxyCommand=sh -c nope"] } }),
            "/srv/pi/workspaces/work-1",
            "HEAD",
        )
        .expect_err("unsafe option rejected");
        assert_eq!(bad_option.code, "INVALID_SSH_OPTION");
    }

    #[test]
    fn keeps_clean_diffs_hashable_and_truncates_large_diffs() {
        let clean = build_diff_source(DiffSourceInput {
            id: "working-tree",
            kind: "working-tree",
            title: "Working tree",
            base_ref: "HEAD",
            head_ref: "WORKTREE",
            diff: "",
            truncate_bytes: DEFAULT_TRUNCATE_BYTES,
        })
        .expect("clean source");
        assert_eq!(clean["truncated"], false);
        assert_eq!(clean["diffHash"], "cbf29ce484222325");
        assert_eq!(
            clean["totals"],
            json!({ "files": 0, "additions": 0, "deletions": 0, "binaryFiles": 0 })
        );

        let large = format!("{SAMPLE_DIFF}\n{}", "x".repeat(2048));
        let truncated = build_diff_source(DiffSourceInput {
            id: "working-tree",
            kind: "working-tree",
            title: "Working tree",
            base_ref: "HEAD",
            head_ref: "WORKTREE",
            diff: &large,
            truncate_bytes: 1024,
        })
        .expect("truncated source");
        assert_eq!(truncated["truncated"], true);
        assert!(truncated["diff"].as_str().unwrap().len() <= 1024);
    }

    #[test]
    fn rejects_unsafe_base_refs_and_bad_truncate_sizes() {
        for base_ref in ["--output=/tmp/x", "main..evil", "main HEAD", "main~1"] {
            let err = prepare_session_review(&json!({
                "session": { "id": "review-1", "contextId": "reviewers", "workspacePath": "/tmp/review-1" },
                "baseRef": base_ref
            }))
            .expect_err("base ref rejected");
            assert_eq!(err.code, "INVALID_BASE_REF");
        }

        let bad_truncate = prepare_session_review(&json!({
            "session": { "id": "review-1", "contextId": "reviewers", "workspacePath": "/tmp/review-1" },
            "truncateBytes": 12
        }))
        .expect_err("truncate rejected");
        assert_eq!(bad_truncate.code, "INVALID_TRUNCATE_BYTES");
    }

    fn init_repo(path: &Path) {
        run_git(path, &["init"]);
    }

    fn run_git(path: &Path, args: &[&str]) {
        let output = Command::new("git")
            .current_dir(path)
            .args(args)
            .output()
            .expect("git command runs");
        assert!(
            output.status.success(),
            "git {:?} failed: {}{}",
            args,
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }

    fn git_diff(path: &Path) -> String {
        let output = Command::new("git")
            .current_dir(path)
            .args(["diff", "HEAD"])
            .output()
            .expect("git diff runs");
        assert!(
            output.status.success(),
            "git diff failed: {}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8_lossy(&output.stdout).to_string()
    }

    fn session(id: &str, context_id: &str, workspace: &Path) -> Value {
        json!({
            "id": id,
            "contextId": context_id,
            "workspacePath": workspace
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

    fn temp_root(name: &str) -> std::path::PathBuf {
        let root = std::env::temp_dir().join(format!(
            "pi-contexts-review-{name}-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&root).unwrap();
        root
    }

    // -----------------------------------------------------------------------
    // FNV-64 golden-vector parity test (M2)
    // -----------------------------------------------------------------------

    #[test]
    fn fnv64_hash_diff_matches_golden_vectors() {
        // Read the shared fixture from packages/core/src/fnv-golden-vectors.json (one level up
        // from src-tauri/).
        let manifest_dir = env!("CARGO_MANIFEST_DIR");
        let fixture_path = std::path::Path::new(manifest_dir)
            .parent()
            .expect("src-tauri has a parent")
            .join("packages")
            .join("core")
            .join("src")
            .join("fnv-golden-vectors.json");
        let fixture_text = fs::read_to_string(&fixture_path)
            .unwrap_or_else(|e| panic!("Could not read {}: {}", fixture_path.display(), e));
        let fixture: serde_json::Value = serde_json::from_str(&fixture_text)
            .expect("fnv-golden-vectors.json must be valid JSON");
        let vectors = fixture["fnv64"]
            .as_array()
            .expect("fnv64 array must exist in fixture");
        for entry in vectors {
            let input = entry["input"].as_str().expect("input must be a string");
            let expected = entry["hex"].as_str().expect("hex must be a string");
            let actual = hash_diff(input);
            assert_eq!(
                actual, expected,
                "FNV-64 mismatch for input {:?}: got {}, expected {}",
                input, actual, expected
            );
        }
    }
}
