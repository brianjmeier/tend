use serde_json::{json, Value};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::tend_transport::{shell_quote, ssh_options, transport_for, ExecSpec, Profile, TransportError};
use crate::tend_util::{first_non_empty, has_parent_traversal, normalize_path, remote_posix_join, string_field};

const DEFAULT_MAX_BYTES: usize = 64 * 1024;
const MAX_PREVIEW_BYTES: usize = 1024 * 1024;
const DEFAULT_LIST_LIMIT: usize = 80;
const MAX_LIST_LIMIT: usize = 500;
const DEFAULT_MAX_SCAN: usize = 2_000;
const MAX_SCAN_ENTRIES: usize = 20_000;
const REMOTE_MARKER: &str = "__TEND_FILE_PREVIEW__";
const SKIP_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    ".next",
    "build",
    ".turbo",
];

#[derive(Debug)]
pub struct FileError {
    pub code: String,
    pub message: String,
}

impl FileError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

struct FilePreviewBytes {
    target_path: String,
    size_bytes: u64,
    bytes: Vec<u8>,
}

#[derive(Clone, Debug)]
struct FileListEntry {
    relative_path: String,
    kind: String,
    size_bytes: Option<u64>,
}

struct FileListResult {
    entries: Vec<FileListEntry>,
    scanned_entries: usize,
    truncated: bool,
}

pub fn preview_session_file(request: &Value) -> Result<Value, FileError> {
    let session = require_session(request.get("session"))?;
    let workspace_path = require_workspace_path(
        request
            .get("workspacePath")
            .and_then(Value::as_str)
            .or_else(|| session.get("workspacePath").and_then(Value::as_str)),
    )?;
    let relative_path = workspace_relative_file(
        request
            .get("relativePath")
            .and_then(Value::as_str)
            .or_else(|| request.get("path").and_then(Value::as_str)),
    )?;
    let max_bytes = max_preview_bytes(request.get("maxBytes"))?;
    let preview = if let Some(target) = ssh_target(request, session)? {
        read_remote_file_preview(request, &target, &workspace_path, &relative_path, max_bytes)?
    } else {
        read_local_file_preview(&workspace_path, &relative_path, max_bytes)?
    };
    Ok(file_preview_value(
        session,
        &workspace_path,
        &relative_path,
        preview,
        max_bytes,
        timestamp(request.get("generatedAt")),
    ))
}

pub fn preview_authorized_session_file(
    request: &Value,
    state: &Value,
) -> Result<Value, FileError> {
    let request = focused_session_request(request, state)?;
    preview_session_file(&request)
}

pub fn list_session_files(request: &Value) -> Result<Value, FileError> {
    let session = require_session(request.get("session"))?;
    let workspace_path = require_workspace_path(
        request
            .get("workspacePath")
            .and_then(Value::as_str)
            .or_else(|| session.get("workspacePath").and_then(Value::as_str)),
    )?;
    let directory = workspace_relative_dir(
        request
            .get("path")
            .and_then(Value::as_str)
            .or_else(|| request.get("directory").and_then(Value::as_str)),
    )?;
    let query = search_query(request.get("query").and_then(Value::as_str))?;
    let limit = list_limit(request.get("limit"))?;
    let max_scan = max_scan_entries(request.get("maxScan"), limit)?;
    let result = if let Some(target) = ssh_target(request, session)? {
        read_remote_file_list(
            request,
            &target,
            &workspace_path,
            &directory,
            &query,
            limit,
            max_scan,
        )?
    } else {
        read_local_file_list(&workspace_path, &directory, &query, limit, max_scan)?
    };
    Ok(file_list_value(
        session,
        &workspace_path,
        &directory,
        &query,
        limit,
        max_scan,
        result,
        timestamp(request.get("generatedAt")),
    ))
}

pub fn list_authorized_session_files(
    request: &Value,
    state: &Value,
) -> Result<Value, FileError> {
    let request = focused_session_request(request, state)?;
    list_session_files(&request)
}

fn read_local_file_preview(
    workspace_path: &str,
    relative_path: &str,
    max_bytes: usize,
) -> Result<FilePreviewBytes, FileError> {
    let workspace = local_workspace_directory(workspace_path)?;
    reject_symlink_parents(&workspace, relative_path)?;
    let target = contained_workspace_path(&workspace, relative_path)?;
    let metadata = fs::symlink_metadata(&target).map_err(|_| {
        FileError::new(
            "FILE_NOT_FOUND",
            format!("Workspace file not found: {relative_path}"),
        )
    })?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err(FileError::new(
            "INVALID_FILE_PATH",
            "Workspace file must be a regular file",
        ));
    }
    let mut file = fs::File::open(&target).map_err(|error| {
        FileError::new(
            "FILE_PREVIEW_FAILED",
            format!("Could not open workspace file: {error}"),
        )
    })?;
    let mut bytes = Vec::with_capacity(max_bytes.min(64 * 1024));
    file.by_ref()
        .take(max_bytes as u64)
        .read_to_end(&mut bytes)
        .map_err(|error| {
            FileError::new(
                "FILE_PREVIEW_FAILED",
                format!("Could not read workspace file: {error}"),
            )
        })?;
    Ok(FilePreviewBytes {
        target_path: target.to_string_lossy().to_string(),
        size_bytes: metadata.len(),
        bytes,
    })
}

fn read_local_file_list(
    workspace_path: &str,
    directory: &str,
    query: &str,
    limit: usize,
    max_scan: usize,
) -> Result<FileListResult, FileError> {
    let workspace = local_workspace_directory(workspace_path)?;
    let target = local_directory_target(&workspace, directory)?;
    if query.is_empty() {
        list_local_directory(&workspace, &target, limit, max_scan)
    } else {
        search_local_directory(&workspace, &target, query, limit, max_scan)
    }
}

fn local_directory_target(
    workspace_root: &Path,
    directory: &str,
) -> Result<PathBuf, FileError> {
    if directory.is_empty() {
        return Ok(workspace_root.to_path_buf());
    }
    reject_symlink_parents(workspace_root, directory)?;
    let target = contained_workspace_path(workspace_root, directory)?;
    let metadata = fs::symlink_metadata(&target).map_err(|_| {
        FileError::new(
            "FILE_NOT_FOUND",
            format!("Workspace directory not found: {directory}"),
        )
    })?;
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err(FileError::new(
            "INVALID_FILE_PATH",
            "Workspace path must be a real directory",
        ));
    }
    Ok(target)
}

fn list_local_directory(
    workspace_root: &Path,
    target: &Path,
    limit: usize,
    max_scan: usize,
) -> Result<FileListResult, FileError> {
    let mut entries = Vec::new();
    let mut scanned_entries = 0usize;
    let mut truncated = false;
    for entry in fs::read_dir(target).map_err(|error| {
        FileError::new(
            "FILE_LIST_FAILED",
            format!("Could not read workspace directory: {error}"),
        )
    })? {
        if scanned_entries >= max_scan {
            truncated = true;
            break;
        }
        let entry = entry.map_err(|error| {
            FileError::new(
                "FILE_LIST_FAILED",
                format!("Could not read workspace directory entry: {error}"),
            )
        })?;
        scanned_entries += 1;
        if let Some(file_entry) = local_file_entry(workspace_root, entry.path())? {
            entries.push(file_entry);
        }
    }
    entries.sort_by(|left, right| {
        entry_sort_key(left)
            .cmp(&entry_sort_key(right))
            .then_with(|| left.relative_path.cmp(&right.relative_path))
    });
    if entries.len() > limit {
        entries.truncate(limit);
        truncated = true;
    }
    Ok(FileListResult {
        entries,
        scanned_entries,
        truncated,
    })
}

fn search_local_directory(
    workspace_root: &Path,
    target: &Path,
    query: &str,
    limit: usize,
    max_scan: usize,
) -> Result<FileListResult, FileError> {
    let needle = query.to_lowercase();
    let mut stack = vec![target.to_path_buf()];
    let mut entries = Vec::new();
    let mut scanned_entries = 0usize;
    let mut truncated = false;

    while let Some(directory) = stack.pop() {
        let mut children = fs::read_dir(&directory)
            .map_err(|error| {
                FileError::new(
                    "FILE_LIST_FAILED",
                    format!("Could not read workspace directory: {error}"),
                )
            })?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| {
                FileError::new(
                    "FILE_LIST_FAILED",
                    format!("Could not read workspace directory entry: {error}"),
                )
            })?;
        children.sort_by_key(|entry| entry.path());
        for entry in children.into_iter().rev() {
            if scanned_entries >= max_scan {
                truncated = true;
                stack.clear();
                break;
            }
            scanned_entries += 1;
            let path = entry.path();
            let Some(file_entry) = local_file_entry(workspace_root, path.clone())? else {
                continue;
            };
            if file_entry.kind == "directory" {
                stack.push(path);
            }
            if file_entry.relative_path.to_lowercase().contains(&needle) {
                entries.push(file_entry);
            }
        }
    }
    entries.sort_by(|left, right| {
        entry_sort_key(left)
            .cmp(&entry_sort_key(right))
            .then_with(|| left.relative_path.cmp(&right.relative_path))
    });
    if entries.len() > limit {
        entries.truncate(limit);
        truncated = true;
    }
    Ok(FileListResult {
        entries,
        scanned_entries,
        truncated,
    })
}

fn local_file_entry(
    workspace_root: &Path,
    path: PathBuf,
) -> Result<Option<FileListEntry>, FileError> {
    let metadata = fs::symlink_metadata(&path).map_err(|error| {
        FileError::new(
            "FILE_LIST_FAILED",
            format!("Could not inspect workspace entry: {error}"),
        )
    })?;
    if metadata.file_type().is_symlink() {
        return Ok(None);
    }
    let is_dir = metadata.is_dir();
    let is_file = metadata.is_file();
    if !is_dir && !is_file {
        return Ok(None);
    }
    let relative_path = workspace_relative_from_path(workspace_root, &path)?;
    if relative_path
        .split('/')
        .last()
        .is_some_and(|name| is_dir && should_skip_dir(name))
    {
        return Ok(None);
    }
    Ok(Some(FileListEntry {
        relative_path,
        kind: if is_dir { "directory" } else { "file" }.to_string(),
        size_bytes: if is_file { Some(metadata.len()) } else { None },
    }))
}

fn read_remote_file_preview(
    request: &Value,
    target: &str,
    workspace_path: &str,
    relative_path: &str,
    max_bytes: usize,
) -> Result<FilePreviewBytes, FileError> {
    let workspace = remote_workspace_path(workspace_path)?;
    let (command, args) =
        remote_file_preview_command(request, target, &workspace, relative_path, max_bytes)?;
    let output = Command::new(&command)
        .args(&args)
        .output()
        .map_err(|error| {
            FileError::new(
                "FILE_PREVIEW_FAILED",
                format!("Could not run remote file preview command: {error}"),
            )
        })?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        return Err(FileError::new(
            "FILE_PREVIEW_FAILED",
            first_non_empty(&[stderr.as_str(), stdout.as_str()])
                .unwrap_or("remote file preview failed"),
        ));
    }
    let mut preview = parse_remote_preview_stdout(output.stdout, max_bytes)?;
    preview.target_path = remote_posix_join(&workspace, relative_path);
    Ok(preview)
}

fn read_remote_file_list(
    request: &Value,
    target: &str,
    workspace_path: &str,
    directory: &str,
    query: &str,
    limit: usize,
    max_scan: usize,
) -> Result<FileListResult, FileError> {
    let workspace = remote_workspace_path(workspace_path)?;
    let recursive = !query.is_empty();
    let (command, args) =
        remote_file_list_command(request, target, &workspace, directory, recursive, max_scan)?;
    let output = Command::new(&command)
        .args(&args)
        .output()
        .map_err(|error| {
            FileError::new(
                "FILE_LIST_FAILED",
                format!("Could not run remote file list command: {error}"),
            )
        })?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        return Err(FileError::new(
            "FILE_LIST_FAILED",
            first_non_empty(&[stderr.as_str(), stdout.as_str()])
                .unwrap_or("remote file list failed"),
        ));
    }
    parse_remote_file_list_stdout(output.stdout, query, limit, max_scan)
}

fn remote_file_preview_command(
    request: &Value,
    target: &str,
    workspace_path: &str,
    relative_path: &str,
    max_bytes: usize,
) -> Result<(String, Vec<String>), FileError> {
    let mut checks = remote_parent_paths(relative_path)
        .into_iter()
        .map(|path| format!("test ! -L {}", shell_quote(&path)))
        .collect::<Vec<_>>();
    checks.push(format!("test -f {}", shell_quote(relative_path)));
    checks.push(format!("test ! -L {}", shell_quote(relative_path)));
    let remote = format!(
        "cd {workspace} && {checks} && bytes=$(wc -c < {file}) && printf '{marker}%s\\n' \"$bytes\" && head -c {max} {file}",
        workspace = shell_quote(workspace_path),
        checks = checks.join(" && "),
        file = shell_quote(relative_path),
        marker = REMOTE_MARKER,
        max = max_bytes,
    );
    remote_shell_command(request, target, remote)
}

fn remote_file_list_command(
    request: &Value,
    target: &str,
    workspace_path: &str,
    directory: &str,
    recursive: bool,
    max_scan: usize,
) -> Result<(String, Vec<String>), FileError> {
    let start = if directory.is_empty() {
        ".".to_string()
    } else {
        format!("./{}", directory.trim_matches('/'))
    };
    let mut checks = remote_parent_paths(directory)
        .into_iter()
        .map(|path| format!("test ! -L {}", shell_quote(&path)))
        .collect::<Vec<_>>();
    if !directory.is_empty() {
        checks.push(format!("test -d {}", shell_quote(directory)));
        checks.push(format!("test ! -L {}", shell_quote(directory)));
    }
    let checks = if checks.is_empty() {
        "test -d .".to_string()
    } else {
        checks.join(" && ")
    };
    let max_depth = if recursive { "" } else { " -maxdepth 1" };
    let prune = SKIP_DIRS
        .iter()
        .map(|name| format!("-name {}", shell_quote(name)))
        .collect::<Vec<_>>()
        .join(" -o ");
    let remote = format!(
        "cd {workspace} && {checks} && find {start} -mindepth 1{max_depth} \\( -type d \\( {prune} \\) -prune \\) -o \\( \\( -type f -o -type d \\) -printf '%y\\t%s\\t%p\\n' \\) | head -n {head_limit}",
        workspace = shell_quote(workspace_path),
        checks = checks,
        start = shell_quote(&start),
        max_depth = max_depth,
        prune = prune,
        head_limit = max_scan.saturating_add(1),
    );
    remote_shell_command(request, target, remote)
}

/// Wrap a remote shell pipeline as `ssh … 'sh -c <pipeline>'` over the SSH
/// master. The pipeline (with its symlink/traversal guards and `cd`) is built by
/// the caller; here the transport supplies the ssh argv — master reuse,
/// keepalive, and the allowlisted options — so file.rs no longer assembles any.
/// `target` is resolved session-aware by the caller (it can live on the session
/// record), so we build the Ssh profile directly rather than re-parsing it.
fn remote_shell_command(
    request: &Value,
    target: &str,
    remote: String,
) -> Result<(String, Vec<String>), FileError> {
    let profile = Profile::Ssh {
        target: target.to_string(),
        remote_state_dir: None,
        ssh_options: ssh_options(request).map_err(file_err)?,
    };
    let transport = transport_for(&profile).map_err(file_err)?;
    let plan = transport
        .plan(&ExecSpec::new("sh", vec!["-c".to_string(), remote]))
        .map_err(file_err)?;
    Ok((plan.command, plan.args))
}

fn file_err(error: TransportError) -> FileError {
    FileError::new(&error.code, error.message)
}

fn parse_remote_preview_stdout(
    stdout: Vec<u8>,
    max_bytes: usize,
) -> Result<FilePreviewBytes, FileError> {
    let newline = stdout
        .iter()
        .position(|byte| *byte == b'\n')
        .ok_or_else(|| {
            FileError::new(
                "FILE_PREVIEW_FAILED",
                "remote file preview did not include metadata",
            )
        })?;
    let header = std::str::from_utf8(&stdout[..newline]).map_err(|_| {
        FileError::new(
            "FILE_PREVIEW_FAILED",
            "remote file preview metadata was not UTF-8",
        )
    })?;
    let size = header
        .strip_prefix(REMOTE_MARKER)
        .and_then(|value| value.trim().parse::<u64>().ok())
        .ok_or_else(|| {
            FileError::new(
                "FILE_PREVIEW_FAILED",
                "remote file preview metadata was invalid",
            )
        })?;
    let mut bytes = stdout[newline + 1..].to_vec();
    bytes.truncate(max_bytes);
    Ok(FilePreviewBytes {
        target_path: String::new(),
        size_bytes: size,
        bytes,
    })
}

fn parse_remote_file_list_stdout(
    stdout: Vec<u8>,
    query: &str,
    limit: usize,
    max_scan: usize,
) -> Result<FileListResult, FileError> {
    let output = String::from_utf8(stdout).map_err(|_| {
        FileError::new("FILE_LIST_FAILED", "remote file list output was not UTF-8")
    })?;
    let needle = query.to_lowercase();
    let mut entries = Vec::new();
    let mut scanned_entries = 0usize;
    let mut truncated = false;
    for line in output.lines() {
        if line.trim().is_empty() {
            continue;
        }
        scanned_entries += 1;
        if scanned_entries > max_scan {
            truncated = true;
            break;
        }
        let Some(entry) = remote_file_entry_from_line(line)? else {
            continue;
        };
        if !needle.is_empty() && !entry.relative_path.to_lowercase().contains(&needle) {
            continue;
        }
        entries.push(entry);
    }
    entries.sort_by(|left, right| {
        entry_sort_key(left)
            .cmp(&entry_sort_key(right))
            .then_with(|| left.relative_path.cmp(&right.relative_path))
    });
    if entries.len() > limit {
        entries.truncate(limit);
        truncated = true;
    }
    Ok(FileListResult {
        entries,
        scanned_entries,
        truncated,
    })
}

fn file_preview_value(
    session: &Value,
    workspace_path: &str,
    relative_path: &str,
    preview: FilePreviewBytes,
    max_bytes: usize,
    generated_at: String,
) -> Value {
    let (is_binary, content) = preview_content(&preview.bytes);
    json!({
        "sessionId": string_field(session, "id").unwrap(),
        "contextId": string_field(session, "contextId").unwrap(),
        "workspacePath": workspace_path,
        "relativePath": relative_path,
        "targetPath": preview.target_path,
        "generatedAt": generated_at,
        "sizeBytes": preview.size_bytes,
        "previewBytes": preview.bytes.len(),
        "maxBytes": max_bytes,
        "truncated": preview.size_bytes > max_bytes as u64,
        "isBinary": is_binary,
        "content": content,
    })
}

fn file_list_value(
    session: &Value,
    workspace_path: &str,
    directory: &str,
    query: &str,
    limit: usize,
    max_scan: usize,
    result: FileListResult,
    generated_at: String,
) -> Value {
    json!({
        "sessionId": string_field(session, "id").unwrap(),
        "contextId": string_field(session, "contextId").unwrap(),
        "workspacePath": workspace_path,
        "path": directory,
        "query": query,
        "mode": if query.is_empty() { "browse" } else { "search" },
        "generatedAt": generated_at,
        "limit": limit,
        "maxScan": max_scan,
        "scannedEntries": result.scanned_entries,
        "truncated": result.truncated,
        "entries": result.entries.into_iter().map(file_entry_value).collect::<Vec<_>>(),
    })
}

fn file_entry_value(entry: FileListEntry) -> Value {
    let name = entry
        .relative_path
        .rsplit('/')
        .next()
        .unwrap_or(&entry.relative_path)
        .to_string();
    let parent_path = parent_relative_path(&entry.relative_path);
    json!({
        "kind": entry.kind,
        "relativePath": entry.relative_path,
        "name": name,
        "parentPath": parent_path,
        "sizeBytes": entry.size_bytes,
    })
}

fn focused_session_request(request: &Value, state: &Value) -> Result<Value, FileError> {
    // File commands honor the focused session's `terminalTransport` like
    // terminal/upload do (falling back to the top-level `state.transport`), so a
    // remote session reads/lists files over the same connection it runs on.
    crate::tend_authz::focused_session_request(
        request,
        state,
        &[],
        &["terminalTransport"],
    )
    .map_err(|error| FileError::new(error.code, error.message))
}

fn preview_content(bytes: &[u8]) -> (bool, String) {
    if bytes.iter().any(|byte| *byte == 0) {
        return (true, String::new());
    }
    (false, String::from_utf8_lossy(bytes).to_string())
}

fn require_session(value: Option<&Value>) -> Result<&Value, FileError> {
    let session = value.ok_or_else(|| {
        FileError::new("INVALID_SESSION", "Context session record is invalid")
    })?;
    if string_field(session, "id").is_none() || string_field(session, "contextId").is_none() {
        return Err(FileError::new(
            "INVALID_SESSION",
            "Context session record is invalid",
        ));
    }
    Ok(session)
}

fn require_workspace_path(value: Option<&str>) -> Result<String, FileError> {
    let path = value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| FileError::new("INVALID_WORKSPACE", "workspacePath is required"))?;
    if path.contains('\0') {
        return Err(FileError::new(
            "INVALID_WORKSPACE",
            "workspacePath must not contain null bytes",
        ));
    }
    Ok(path.to_string())
}

fn workspace_relative_file(value: Option<&str>) -> Result<String, FileError> {
    let raw = value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| FileError::new("INVALID_FILE_PATH", "relativePath is required"))?;
    if raw.contains('\0') || raw.contains('\n') || raw.contains('\r') {
        return Err(FileError::new(
            "INVALID_FILE_PATH",
            "relativePath must be a single workspace-relative path",
        ));
    }
    let raw = raw.replace('\\', "/");
    if raw.starts_with('/') || has_parent_traversal(&raw) {
        return Err(FileError::new(
            "WORKSPACE_PATH_ESCAPE",
            "relativePath must stay inside the workspace",
        ));
    }
    let parts = raw
        .split('/')
        .filter(|part| !part.is_empty() && *part != ".")
        .collect::<Vec<_>>();
    if parts.is_empty() {
        return Err(FileError::new(
            "INVALID_FILE_PATH",
            "relativePath must name a workspace file",
        ));
    }
    Ok(parts.join("/"))
}

fn workspace_relative_dir(value: Option<&str>) -> Result<String, FileError> {
    let raw = value.unwrap_or("").trim();
    if raw.is_empty() || raw == "." {
        return Ok(String::new());
    }
    if raw.contains('\0') || raw.contains('\n') || raw.contains('\r') {
        return Err(FileError::new(
            "INVALID_FILE_PATH",
            "path must be a single workspace-relative directory",
        ));
    }
    let raw = raw.replace('\\', "/");
    if raw.starts_with('/') || has_parent_traversal(&raw) {
        return Err(FileError::new(
            "WORKSPACE_PATH_ESCAPE",
            "path must stay inside the workspace",
        ));
    }
    let parts = raw
        .split('/')
        .filter(|part| !part.is_empty() && *part != ".")
        .collect::<Vec<_>>();
    Ok(parts.join("/"))
}

fn search_query(value: Option<&str>) -> Result<String, FileError> {
    let query = value.unwrap_or("").trim();
    if query.contains('\0') || query.contains('\n') || query.contains('\r') {
        return Err(FileError::new(
            "INVALID_FILE_QUERY",
            "query must be a single line",
        ));
    }
    if query.chars().count() > 200 {
        return Err(FileError::new(
            "INVALID_FILE_QUERY",
            "query must be 200 characters or fewer",
        ));
    }
    Ok(query.to_string())
}

fn list_limit(value: Option<&Value>) -> Result<usize, FileError> {
    match value {
        None => Ok(DEFAULT_LIST_LIMIT),
        Some(value) => {
            let limit = value.as_u64().ok_or_else(|| {
                FileError::new("INVALID_LIST_LIMIT", "limit must be an integer")
            })?;
            if !(1..=MAX_LIST_LIMIT as u64).contains(&limit) {
                return Err(FileError::new(
                    "INVALID_LIST_LIMIT",
                    "limit must be between 1 and 500",
                ));
            }
            Ok(limit as usize)
        }
    }
}

fn max_scan_entries(value: Option<&Value>, limit: usize) -> Result<usize, FileError> {
    match value {
        None => Ok(DEFAULT_MAX_SCAN.max(limit)),
        Some(value) => {
            let max_scan = value.as_u64().ok_or_else(|| {
                FileError::new("INVALID_MAX_SCAN", "maxScan must be an integer")
            })?;
            if max_scan < limit as u64 || max_scan > MAX_SCAN_ENTRIES as u64 {
                return Err(FileError::new(
                    "INVALID_MAX_SCAN",
                    "maxScan must be at least limit and no more than 20000",
                ));
            }
            Ok(max_scan as usize)
        }
    }
}

fn max_preview_bytes(value: Option<&Value>) -> Result<usize, FileError> {
    match value {
        None => Ok(DEFAULT_MAX_BYTES),
        Some(value) => {
            let bytes = value.as_u64().ok_or_else(|| {
                FileError::new("INVALID_MAX_BYTES", "maxBytes must be an integer")
            })?;
            if !(1024..=MAX_PREVIEW_BYTES as u64).contains(&bytes) {
                return Err(FileError::new(
                    "INVALID_MAX_BYTES",
                    "maxBytes must be between 1024 and 1048576",
                ));
            }
            Ok(bytes as usize)
        }
    }
}

fn local_workspace_directory(value: &str) -> Result<PathBuf, FileError> {
    let path = PathBuf::from(value);
    let absolute = if path.is_absolute() {
        path
    } else {
        std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join(path)
    };
    let normalized = normalize_path(&absolute);
    let metadata = fs::symlink_metadata(&normalized).map_err(|_| {
        FileError::new(
            "INVALID_WORKSPACE",
            format!(
                "Workspace directory not found: {}",
                normalized.to_string_lossy()
            ),
        )
    })?;
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err(FileError::new(
            "INVALID_WORKSPACE",
            "Workspace must be a real directory",
        ));
    }
    Ok(normalized)
}

fn contained_workspace_path(
    workspace_root: &Path,
    relative_path: &str,
) -> Result<PathBuf, FileError> {
    let target = normalize_path(
        &relative_path
            .split('/')
            .fold(workspace_root.to_path_buf(), |path, part| path.join(part)),
    );
    let relative = target.strip_prefix(workspace_root).map_err(|_| {
        FileError::new(
            "WORKSPACE_PATH_ESCAPE",
            "relativePath must stay inside the workspace",
        )
    })?;
    if relative.as_os_str().is_empty() {
        return Err(FileError::new(
            "WORKSPACE_PATH_ESCAPE",
            "relativePath must stay inside the workspace",
        ));
    }
    Ok(target)
}

fn reject_symlink_parents(
    workspace_root: &Path,
    relative_path: &str,
) -> Result<(), FileError> {
    let mut current = workspace_root.to_path_buf();
    let parts = relative_path.split('/').collect::<Vec<_>>();
    for part in parts.iter().take(parts.len().saturating_sub(1)) {
        current = current.join(part);
        let Ok(metadata) = fs::symlink_metadata(&current) else {
            return Err(FileError::new(
                "FILE_NOT_FOUND",
                format!("Workspace file not found: {relative_path}"),
            ));
        };
        if metadata.file_type().is_symlink() || !metadata.is_dir() {
            return Err(FileError::new(
                "WORKSPACE_PATH_ESCAPE",
                "Workspace file path must not traverse symbolic links",
            ));
        }
    }
    Ok(())
}

fn remote_workspace_path(value: &str) -> Result<String, FileError> {
    let raw = value.trim();
    if raw.contains('\n') || raw.contains('\r') {
        return Err(FileError::new(
            "INVALID_WORKSPACE",
            "workspacePath cannot contain newlines",
        ));
    }
    if !raw.starts_with('/') || has_parent_traversal(&raw.replace('\\', "/")) {
        return Err(FileError::new(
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

fn ssh_target(request: &Value, session: &Value) -> Result<Option<String>, FileError> {
    let target = request
        .get("sshTarget")
        .and_then(Value::as_str)
        .or_else(|| session.get("sshTarget").and_then(Value::as_str))
        .or_else(|| {
            request
                .get("transport")
                .and_then(|transport| transport.get("target"))
                .and_then(Value::as_str)
        })
        .or_else(|| {
            request
                .get("transport")
                .and_then(|transport| transport.get("sshTarget"))
                .and_then(Value::as_str)
        })
        .or_else(|| {
            session
                .get("terminalTransport")
                .and_then(|transport| transport.get("target"))
                .and_then(Value::as_str)
        })
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let Some(target) = target else {
        return Ok(None);
    };
    if target.starts_with('-') || target.contains('\n') || target.contains('\r') {
        return Err(FileError::new(
            "INVALID_SSH_TARGET",
            "sshTarget must be a plain host or user@host",
        ));
    }
    Ok(Some(target.to_string()))
}

fn remote_file_entry_from_line(line: &str) -> Result<Option<FileListEntry>, FileError> {
    let mut parts = line.splitn(3, '\t');
    let kind = parts.next().unwrap_or_default();
    let size = parts.next().unwrap_or_default();
    let path = parts.next().unwrap_or_default();
    let relative_path = normalize_remote_find_path(path)?;
    if relative_path.is_empty() {
        return Ok(None);
    }
    let kind = match kind {
        "d" => "directory",
        "f" => "file",
        _ => return Ok(None),
    };
    if kind == "directory" && relative_path.split('/').last().is_some_and(should_skip_dir) {
        return Ok(None);
    }
    Ok(Some(FileListEntry {
        relative_path,
        kind: kind.to_string(),
        size_bytes: if kind == "file" {
            Some(size.parse::<u64>().map_err(|_| {
                FileError::new("FILE_LIST_FAILED", "remote file list size was invalid")
            })?)
        } else {
            None
        },
    }))
}

fn normalize_remote_find_path(path: &str) -> Result<String, FileError> {
    if path.contains('\0') || path.contains('\n') || path.contains('\r') {
        return Err(FileError::new(
            "FILE_LIST_FAILED",
            "remote file list path was invalid",
        ));
    }
    let trimmed = path.trim();
    let path = trimmed
        .strip_prefix("./")
        .unwrap_or(trimmed)
        .trim_matches('/');
    if path.is_empty() || path == "." {
        return Ok(String::new());
    }
    if path.starts_with('/') || has_parent_traversal(path) {
        return Err(FileError::new(
            "WORKSPACE_PATH_ESCAPE",
            "remote file list path escaped the workspace",
        ));
    }
    Ok(path.to_string())
}

fn workspace_relative_from_path(
    workspace_root: &Path,
    path: &Path,
) -> Result<String, FileError> {
    let relative = path.strip_prefix(workspace_root).map_err(|_| {
        FileError::new(
            "WORKSPACE_PATH_ESCAPE",
            "Workspace entry must stay inside the workspace",
        )
    })?;
    let parts = relative
        .components()
        .filter_map(|component| match component {
            std::path::Component::Normal(value) => Some(value.to_string_lossy().to_string()),
            _ => None,
        })
        .collect::<Vec<_>>();
    if parts.is_empty() {
        return Err(FileError::new(
            "WORKSPACE_PATH_ESCAPE",
            "Workspace entry must stay inside the workspace",
        ));
    }
    Ok(parts.join("/"))
}

fn should_skip_dir(name: &str) -> bool {
    SKIP_DIRS.contains(&name)
}

fn entry_sort_key(entry: &FileListEntry) -> (u8, String) {
    (
        if entry.kind == "directory" { 0 } else { 1 },
        entry.relative_path.to_lowercase(),
    )
}

fn parent_relative_path(relative_path: &str) -> Value {
    match relative_path.rfind('/') {
        Some(index) => Value::String(relative_path[..index].to_string()),
        None => Value::Null,
    }
}

fn remote_parent_paths(relative_path: &str) -> Vec<String> {
    let mut paths = Vec::new();
    let mut current = String::new();
    let parts = relative_path.split('/').collect::<Vec<_>>();
    for part in parts.iter().take(parts.len().saturating_sub(1)) {
        current = if current.is_empty() {
            part.to_string()
        } else {
            format!("{current}/{part}")
        };
        paths.push(current.clone());
    }
    paths
}

fn timestamp(value: Option<&Value>) -> String {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| "now".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn normalize_remote_find_path_rejects_backslash_traversal() {
        // The remote file-list path is not backslash-normalized before the
        // traversal check, so the guard itself must treat `\` as a separator.
        let error = normalize_remote_find_path("..\\secret").expect_err("must reject");
        assert_eq!(error.code, "WORKSPACE_PATH_ESCAPE");
        let nested = normalize_remote_find_path("src\\..\\..\\secret").expect_err("must reject");
        assert_eq!(nested.code, "WORKSPACE_PATH_ESCAPE");
    }

    #[test]
    fn previews_workspace_relative_text_files() {
        let root = temp_root("text");
        let workspace = root.join("workspace");
        fs::create_dir_all(workspace.join("src")).unwrap();
        fs::write(workspace.join("src").join("app.ts"), "one\ntwo\n").unwrap();

        let preview = preview_session_file(&json!({
            "session": session(&workspace),
            "relativePath": "src/app.ts",
            "generatedAt": "2026-06-17T00:00:00.000Z"
        }))
        .expect("preview succeeds");

        assert_eq!(preview["relativePath"], "src/app.ts");
        assert_eq!(preview["content"], "one\ntwo\n");
        assert_eq!(preview["isBinary"], false);
        assert_eq!(preview["truncated"], false);
        assert_eq!(preview["sizeBytes"], 8);
        assert_eq!(preview["generatedAt"], "2026-06-17T00:00:00.000Z");
    }

    #[test]
    fn truncates_large_text_previews() {
        let root = temp_root("truncate");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        fs::write(workspace.join("large.txt"), "a".repeat(2048)).unwrap();

        let preview = preview_session_file(&json!({
            "session": session(&workspace),
            "relativePath": "large.txt",
            "maxBytes": 1024
        }))
        .expect("preview succeeds");

        assert_eq!(preview["content"].as_str().unwrap().len(), 1024);
        assert_eq!(preview["previewBytes"], 1024);
        assert_eq!(preview["truncated"], true);
    }

    #[test]
    fn detects_binary_files_without_returning_content() {
        let root = temp_root("binary");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        fs::write(workspace.join("image.bin"), [0, 1, 2, 3]).unwrap();

        let preview = preview_session_file(&json!({
            "session": session(&workspace),
            "relativePath": "image.bin"
        }))
        .expect("preview succeeds");

        assert_eq!(preview["isBinary"], true);
        assert_eq!(preview["content"], "");
        assert_eq!(preview["previewBytes"], 4);
    }

    #[test]
    fn lists_and_searches_workspace_files_without_noise_dirs() {
        let root = temp_root("list");
        let workspace = root.join("workspace");
        fs::create_dir_all(workspace.join("src").join("components")).unwrap();
        fs::create_dir_all(workspace.join("node_modules").join("pkg")).unwrap();
        fs::write(workspace.join("README.md"), "hello").unwrap();
        fs::write(workspace.join("src").join("app.ts"), "app").unwrap();
        fs::write(
            workspace.join("src").join("components").join("Button.tsx"),
            "button",
        )
        .unwrap();
        fs::write(
            workspace.join("node_modules").join("pkg").join("app.js"),
            "noise",
        )
        .unwrap();

        let browsed = list_session_files(&json!({
            "session": session(&workspace),
            "generatedAt": "2026-06-17T00:00:00.000Z"
        }))
        .expect("browse succeeds");
        assert_eq!(browsed["mode"], "browse");
        assert_eq!(browsed["path"], "");
        assert_eq!(browsed["generatedAt"], "2026-06-17T00:00:00.000Z");
        let browsed_paths = entry_paths(&browsed);
        assert!(
            browsed_paths.contains(&"src".to_string()),
            "got: {browsed_paths:?}"
        );
        assert!(
            browsed_paths.contains(&"README.md".to_string()),
            "got: {browsed_paths:?}"
        );
        assert!(
            !browsed_paths
                .iter()
                .any(|path| path.contains("node_modules")),
            "noise dirs should be skipped: {browsed_paths:?}"
        );

        let searched = list_session_files(&json!({
            "session": session(&workspace),
            "query": "APP",
            "limit": 10,
            "maxScan": 20
        }))
        .expect("search succeeds");
        assert_eq!(searched["mode"], "search");
        let searched_paths = entry_paths(&searched);
        assert!(
            searched_paths.contains(&"src/app.ts".to_string()),
            "got: {searched_paths:?}"
        );
        assert!(
            !searched_paths
                .iter()
                .any(|path| path.contains("node_modules")),
            "noise dirs should be skipped: {searched_paths:?}"
        );
        assert_eq!(searched["truncated"], false);
    }

    #[test]
    fn file_list_respects_limit_and_rejects_unsafe_paths() {
        let root = temp_root("list-unsafe");
        let workspace = root.join("workspace");
        let outside = root.join("outside");
        fs::create_dir_all(&workspace).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("secret.txt"), "secret").unwrap();
        symlink(&outside, workspace.join("linked")).unwrap();
        for index in 0..5 {
            fs::write(workspace.join(format!("match-{index}.txt")), "x").unwrap();
        }

        let limited = list_session_files(&json!({
            "session": session(&workspace),
            "query": "match",
            "limit": 2,
            "maxScan": 20
        }))
        .expect("search succeeds");
        assert_eq!(limited["entries"].as_array().unwrap().len(), 2);
        assert_eq!(limited["truncated"], true);

        let traversal = list_session_files(&json!({
            "session": session(&workspace),
            "path": "../outside"
        }))
        .expect_err("traversal rejected");
        assert_eq!(traversal.code, "WORKSPACE_PATH_ESCAPE");

        let symlink = list_session_files(&json!({
            "session": session(&workspace),
            "path": "linked"
        }))
        .expect_err("symlink rejected");
        assert_eq!(symlink.code, "INVALID_FILE_PATH");
    }

    #[test]
    fn authorized_file_request_prefers_session_terminal_transport() {
        // File ops should ride the focused session's terminalTransport, not the
        // top-level state.transport, matching terminal/upload.
        let mut state = app_state(Path::new("/ws"), "work-1");
        state["transport"] = json!({ "kind": "Local" });
        state["contexts"][0]["sessions"][0]["terminalTransport"] =
            json!({ "kind": "Ssh", "target": "devbox" });

        let authorized = focused_session_request(
            &json!({ "sessionId": "work-1", "relativePath": "a.txt" }),
            &state,
        )
        .expect("request is authorized");
        assert_eq!(
            authorized["transport"],
            json!({ "kind": "Ssh", "target": "devbox" })
        );
    }

    #[test]
    fn authorized_file_commands_ignore_forged_renderer_workspace() {
        let root = temp_root("authorized");
        let workspace = root.join("workspace");
        let forged_workspace = root.join("forged");
        fs::create_dir_all(&workspace).unwrap();
        fs::create_dir_all(&forged_workspace).unwrap();
        fs::write(workspace.join("allowed.txt"), "allowed").unwrap();
        fs::write(forged_workspace.join("secret.txt"), "secret").unwrap();

        let state = app_state(&workspace, "work-1");
        let forged_request = json!({
            "sessionId": "work-1",
            "session": {
                "id": "work-1",
                "contextId": "working",
                "workspacePath": forged_workspace
            },
            "workspacePath": forged_workspace,
            "sshOptions": ["ProxyCommand=evil"],
            "relativePath": "secret.txt"
        });
        let authorized_request =
            focused_session_request(&forged_request, &state).expect("request is authorized");
        assert!(authorized_request.get("sshOptions").is_none());
        assert_eq!(
            authorized_request["session"]["workspacePath"],
            workspace.to_string_lossy().to_string()
        );

        let preview = preview_authorized_session_file(&forged_request, &state)
            .expect_err("forged workspace is ignored");
        assert_eq!(preview.code, "FILE_NOT_FOUND");

        let listed = list_authorized_session_files(
            &json!({
                "sessionId": "work-1",
                "session": {
                    "id": "work-1",
                    "contextId": "working",
                    "workspacePath": forged_workspace
                },
                "workspacePath": forged_workspace,
                "query": "secret"
            }),
            &state,
        )
        .expect("canonical workspace is searched");
        assert_eq!(entry_paths(&listed), Vec::<String>::new());

        let allowed = preview_authorized_session_file(
            &json!({
                "sessionId": "work-1",
                "workspacePath": forged_workspace,
                "relativePath": "allowed.txt"
            }),
            &state,
        )
        .expect("canonical focused workspace is used");
        assert_eq!(allowed["content"], "allowed");
        assert_eq!(
            allowed["workspacePath"],
            workspace.to_string_lossy().to_string()
        );
    }

    #[test]
    fn authorized_file_commands_require_the_focused_session() {
        let root = temp_root("authorized-focus");
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        fs::write(workspace.join("allowed.txt"), "allowed").unwrap();
        let state = app_state(&workspace, "work-1");

        let err = preview_authorized_session_file(
            &json!({
                "sessionId": "other-session",
                "relativePath": "allowed.txt"
            }),
            &state,
        )
        .expect_err("a session not in the board is rejected");
        assert_eq!(err.code, "SESSION_NOT_FOUND");
    }

    #[test]
    fn rejects_traversal_symlinks_and_missing_files() {
        let root = temp_root("unsafe");
        let workspace = root.join("workspace");
        let outside = root.join("outside");
        fs::create_dir_all(&workspace).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("secret.txt"), "secret").unwrap();
        symlink(&outside, workspace.join("linked")).unwrap();

        let traversal = preview_session_file(&json!({
            "session": session(&workspace),
            "relativePath": "../outside/secret.txt"
        }))
        .expect_err("traversal rejected");
        assert_eq!(traversal.code, "WORKSPACE_PATH_ESCAPE");

        let linked = preview_session_file(&json!({
            "session": session(&workspace),
            "relativePath": "linked/secret.txt"
        }))
        .expect_err("symlink rejected");
        assert_eq!(linked.code, "WORKSPACE_PATH_ESCAPE");

        let missing = preview_session_file(&json!({
            "session": session(&workspace),
            "relativePath": "missing.txt"
        }))
        .expect_err("missing rejected");
        assert_eq!(missing.code, "FILE_NOT_FOUND");
    }

    #[test]
    fn builds_remote_file_list_command_with_bounded_find() {
        let (command, args) = remote_file_list_command(
            &json!({
                "sshOptions": ["ConnectTimeout=5"]
            }),
            "devbox",
            "/srv/pi/workspaces/work-1",
            "src",
            false,
            50,
        )
        .expect("command builds");

        assert_eq!(command, "ssh");
        assert_eq!(args[0], "-T");
        assert!(args.iter().any(|a| a.contains("ControlPath=")), "args: {args:?}");
        assert!(args.iter().any(|a| a == "ConnectTimeout=5"));
        assert_eq!(args[args.len() - 2], "devbox");
        // The guard+find pipeline runs as `sh -c …` over the master; its text
        // survives the sh-c quoting (only quote chars are escaped).
        let remote = args.last().unwrap();
        assert!(remote.starts_with("'sh' '-c'"), "remote: {remote}");
        assert!(remote.contains("/srv/pi/workspaces/work-1"));
        assert!(remote.contains("test -d"));
        assert!(remote.contains("test ! -L"));
        assert!(remote.contains("-mindepth 1 -maxdepth 1"));
        assert!(remote.contains("head -n 51"));
        assert!(remote.contains("node_modules"));
    }

    #[test]
    fn parses_remote_file_list_output_and_filters_query() {
        let parsed = parse_remote_file_list_stdout(
            b"d\t0\t./src\nf\t12\t./src/app.ts\nf\t4\t./README.md\n".to_vec(),
            "app",
            10,
            20,
        )
        .expect("remote list parses");
        let paths = parsed
            .entries
            .iter()
            .map(|entry| entry.relative_path.clone())
            .collect::<Vec<_>>();
        assert_eq!(paths, vec!["src/app.ts"]);
        assert_eq!(parsed.scanned_entries, 3);
        assert!(!parsed.truncated);
    }

    #[test]
    fn builds_remote_preview_command_with_symlink_guards() {
        let (command, args) = remote_file_preview_command(
            &json!({
                "sshOptions": ["ConnectTimeout=5"]
            }),
            "devbox",
            "/srv/pi/workspaces/work-1",
            "src/app.ts",
            2048,
        )
        .expect("command builds");

        assert_eq!(command, "ssh");
        assert_eq!(args[0], "-T");
        assert!(args.iter().any(|a| a.contains("ControlPath=")), "args: {args:?}");
        assert!(args.iter().any(|a| a == "ConnectTimeout=5"));
        assert_eq!(args[args.len() - 2], "devbox");
        let remote = args.last().unwrap();
        assert!(remote.starts_with("'sh' '-c'"), "remote: {remote}");
        assert!(remote.contains("/srv/pi/workspaces/work-1"));
        assert!(remote.contains("test ! -L"));
        assert!(remote.contains("test -f"));
        assert!(remote.contains("head -c 2048"));
        assert!(remote.contains("app.ts"));
        assert!(remote.contains("__TEND_FILE_PREVIEW__"));
    }

    #[test]
    fn parses_remote_preview_metadata_and_content() {
        let parsed =
            parse_remote_preview_stdout(b"__TEND_FILE_PREVIEW__12\nhello world!".to_vec(), 5)
                .expect("remote preview parses");

        assert_eq!(parsed.size_bytes, 12);
        assert_eq!(parsed.bytes, b"hello");
    }

    fn session(workspace: &Path) -> Value {
        json!({
            "id": "work-1",
            "contextId": "working",
            "workspacePath": workspace
        })
    }

    fn app_state(workspace: &Path, session_id: &str) -> Value {
        json!({
            "focus": { "sessionId": session_id },
            "contexts": [
                {
                    "id": "working",
                    "sessions": [
                        {
                            "id": session_id,
                            "contextId": "working",
                            "workspacePath": workspace
                        }
                    ]
                }
            ]
        })
    }

    fn entry_paths(value: &Value) -> Vec<String> {
        value["entries"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|entry| entry["relativePath"].as_str().map(str::to_string))
            .collect()
    }

    fn temp_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "pi-contexts-file-{name}-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&root).unwrap();
        root
    }
}
