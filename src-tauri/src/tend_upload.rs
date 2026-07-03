use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde_json::{json, Value};

use crate::tend_transport::{shell_quote, ssh_options, transport_for, ExecSpec, Profile, TransportError};
use crate::tend_util::{first_non_empty, has_parent_traversal, normalize_path, remote_posix_join, string_field};

const DEFAULT_UPLOAD_DIR: &str = "uploads";

#[derive(Debug)]
pub struct UploadError {
    pub code: String,
    pub message: String,
}

impl UploadError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

pub fn prepare_session_file_upload(request: &Value) -> Result<Value, UploadError> {
    let session = require_session(request.get("session"))?;
    let workspace_path = request
        .get("workspacePath")
        .and_then(Value::as_str)
        .or_else(|| session.get("workspacePath").and_then(Value::as_str));
    let workspace_root = real_directory(workspace_path, "workspacePath")?;
    let source_path = source_file(request.get("localPath").and_then(Value::as_str))?;
    let upload_dir = workspace_relative_dir(
        request
            .get("targetDir")
            .and_then(Value::as_str)
            .unwrap_or(DEFAULT_UPLOAD_DIR),
    )?;
    reject_existing_symlink_parents(&workspace_root, &upload_dir)?;
    let timestamp = timestamp_part(request.get("now"));
    let name = safe_basename(
        source_path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("upload"),
    );
    let relative_path =
        unique_upload_relative_path(&workspace_root, &upload_dir, &format!("{timestamp}-{name}"))?;
    let target_path = contained_workspace_path(&workspace_root, &relative_path)?;

    Ok(json!({
        "workspacePath": workspace_root.to_string_lossy(),
        "localPath": source_path.to_string_lossy(),
        "relativePath": relative_path,
        "targetPath": target_path.to_string_lossy(),
        "composerReference": {
            "path": relative_path,
            "source": "upload"
        }
    }))
}

pub fn prepare_authorized_session_file_upload(
    request: &Value,
    state: &Value,
) -> Result<Value, UploadError> {
    let request = focused_session_request(request, state)?;
    prepare_session_file_upload(&request)
}

pub fn transfer_session_file_upload(request: &Value) -> Result<Value, UploadError> {
    let spec = remote_upload_plan(request)?;
    let mut runner = SshUploadRunner;
    transfer_session_file_upload_with_runner(&spec, &mut runner)
}

pub fn transfer_authorized_session_file_upload(
    request: &Value,
    state: &Value,
) -> Result<Value, UploadError> {
    let request = focused_session_request(request, state)?;
    transfer_session_file_upload(&request)
}

#[cfg(test)]
fn transfer_authorized_session_file_upload_with_runner(
    request: &Value,
    state: &Value,
    runner: &mut impl UploadRunner,
) -> Result<Value, UploadError> {
    let request = focused_session_request(request, state)?;
    let spec = remote_upload_plan(&request)?;
    transfer_session_file_upload_with_runner(&spec, runner)
}

fn transfer_session_file_upload_with_runner(
    spec: &RemoteUploadSpec,
    runner: &mut impl UploadRunner,
) -> Result<Value, UploadError> {
    runner.upload(spec).map_err(|message| {
        UploadError::new(
            "REMOTE_UPLOAD_FAILED",
            first_non_empty(&[message.as_str()]).unwrap_or("remote upload failed"),
        )
    })?;
    Ok(json!({
        "workspacePath": &spec.workspace_path,
        "localPath": spec.local_path.to_string_lossy(),
        "relativePath": &spec.relative_path,
        "targetPath": &spec.remote_target,
        "transport": {
            "kind": "ssh",
            "target": &spec.target
        },
        "composerReference": {
            "path": &spec.relative_path,
            "source": "upload"
        },
        "uploaded": true
    }))
}

#[derive(Clone, Debug)]
struct RemoteUploadSpec {
    ssh_command: String,
    ssh_args: Vec<String>,
    target: String,
    workspace_path: String,
    local_path: PathBuf,
    relative_path: String,
    remote_target: String,
}

trait UploadRunner {
    fn upload(&mut self, spec: &RemoteUploadSpec) -> Result<(), String>;
}

struct SshUploadRunner;

impl UploadRunner for SshUploadRunner {
    fn upload(&mut self, spec: &RemoteUploadSpec) -> Result<(), String> {
        let mut child = Command::new(&spec.ssh_command)
            .args(&spec.ssh_args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| format!("Could not start remote upload command: {error}"))?;

        let mut write_error = None;
        if let Some(mut stdin) = child.stdin.take() {
            let mut source = fs::File::open(&spec.local_path)
                .map_err(|error| format!("Could not read source file: {error}"))?;
            if let Err(error) = std::io::copy(&mut source, &mut stdin) {
                write_error = Some(error.to_string());
            }
            let _ = stdin.flush();
        } else {
            write_error = Some("remote upload stdin is unavailable".to_string());
        }

        let output = child
            .wait_with_output()
            .map_err(|error| format!("Remote upload command failed: {error}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            return Err(first_non_empty(&[
                stderr.as_str(),
                stdout.as_str(),
                write_error.as_deref().unwrap_or_default(),
            ])
            .unwrap_or("remote upload command failed")
            .to_string());
        }
        if let Some(error) = write_error {
            return Err(error);
        }
        Ok(())
    }
}

fn remote_upload_plan(request: &Value) -> Result<RemoteUploadSpec, UploadError> {
    let session = require_session(request.get("session"))?;
    let workspace_path = remote_workspace_path(request, session)?;
    let local_path = source_file(request.get("localPath").and_then(Value::as_str))?;
    let upload_dir = workspace_relative_dir(
        request
            .get("targetDir")
            .and_then(Value::as_str)
            .unwrap_or(DEFAULT_UPLOAD_DIR),
    )?;
    let timestamp = timestamp_part(request.get("now"));
    let name = safe_basename(
        local_path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("upload"),
    );
    let relative_path = posix_join(&upload_dir, &format!("{timestamp}-{name}"));
    let remote_target = remote_posix_join(&workspace_path, &relative_path);
    let target = ssh_target(request, session)?;
    let (ssh_command, ssh_args) = remote_upload_command(
        request,
        &target,
        &workspace_path,
        &upload_dir,
        &remote_target,
    )?;

    Ok(RemoteUploadSpec {
        ssh_command,
        ssh_args,
        target,
        workspace_path,
        local_path,
        relative_path,
        remote_target,
    })
}

fn focused_session_request(request: &Value, state: &Value) -> Result<Value, UploadError> {
    crate::tend_authz::focused_session_request(
        request,
        state,
        &[],
        &["uploadTransport", "terminalTransport"],
    )
    .map_err(|error| UploadError::new(error.code, error.message))
}

fn require_session(value: Option<&Value>) -> Result<&Value, UploadError> {
    let session = value.ok_or_else(|| {
        UploadError::new("INVALID_SESSION", "Context session record is invalid")
    })?;
    if string_field(session, "id").is_none() || string_field(session, "contextId").is_none() {
        return Err(UploadError::new(
            "INVALID_SESSION",
            "Context session record is invalid",
        ));
    }
    Ok(session)
}

fn remote_workspace_path(request: &Value, session: &Value) -> Result<String, UploadError> {
    let raw = request
        .get("workspacePath")
        .and_then(Value::as_str)
        .or_else(|| session.get("workspacePath").and_then(Value::as_str))
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| UploadError::new("INVALID_WORKSPACE", "workspacePath is required"))?;
    if raw.contains('\n') || raw.contains('\r') {
        return Err(UploadError::new(
            "INVALID_WORKSPACE",
            "workspacePath cannot contain newlines",
        ));
    }
    if !raw.starts_with('/') || has_parent_traversal(&raw.replace('\\', "/")) {
        return Err(UploadError::new(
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

fn source_file(value: Option<&str>) -> Result<PathBuf, UploadError> {
    let raw = value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| UploadError::new("INVALID_SOURCE_FILE", "localPath is required"))?;
    let file = absolutize(raw);
    let metadata = symlink_metadata(
        &file,
        "SOURCE_FILE_NOT_FOUND",
        format!("Source file not found: {}", file.to_string_lossy()),
    )?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err(UploadError::new(
            "INVALID_SOURCE_FILE",
            "Source must be a regular file",
        ));
    }
    Ok(file)
}

fn real_directory(value: Option<&str>, field: &str) -> Result<PathBuf, UploadError> {
    let raw = value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            UploadError::new("INVALID_WORKSPACE", format!("{field} is required"))
        })?;
    let directory = absolutize(raw);
    let metadata = symlink_metadata(
        &directory,
        "INVALID_WORKSPACE",
        format!(
            "Workspace directory not found: {}",
            directory.to_string_lossy()
        ),
    )?;
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err(UploadError::new(
            "INVALID_WORKSPACE",
            "Workspace must be a real directory",
        ));
    }
    Ok(directory)
}

fn workspace_relative_dir(value: &str) -> Result<String, UploadError> {
    let raw = value.trim().replace('\\', "/");
    if raw.is_empty() {
        return Err(UploadError::new(
            "INVALID_TARGET_DIR",
            "targetDir must be a workspace-relative directory",
        ));
    }
    if raw.contains("zellij-drop") {
        return Err(UploadError::new(
            "INVALID_TARGET_DIR",
            "Uploads must target the session workspace, not zellij drop directories",
        ));
    }
    if raw.starts_with('/') || has_parent_traversal(&raw) {
        return Err(UploadError::new(
            "WORKSPACE_PATH_ESCAPE",
            "targetDir must stay inside the workspace",
        ));
    }
    let parts = raw
        .split('/')
        .filter(|part| !part.is_empty() && *part != ".")
        .collect::<Vec<_>>();
    if parts.is_empty() {
        return Err(UploadError::new(
            "INVALID_TARGET_DIR",
            "targetDir must name a workspace directory",
        ));
    }
    Ok(parts.join("/"))
}

fn reject_existing_symlink_parents(
    workspace_root: &Path,
    upload_dir: &str,
) -> Result<(), UploadError> {
    let mut current = workspace_root.to_path_buf();
    for part in upload_dir.split('/') {
        current = current.join(part);
        let Ok(metadata) = fs::symlink_metadata(&current) else {
            continue;
        };
        if metadata.file_type().is_symlink() || !metadata.is_dir() {
            return Err(UploadError::new(
                "WORKSPACE_PATH_ESCAPE",
                "Upload path must not traverse symbolic links",
            ));
        }
    }
    Ok(())
}

fn unique_upload_relative_path(
    workspace_root: &Path,
    upload_dir: &str,
    filename: &str,
) -> Result<String, UploadError> {
    let mut candidate = posix_join(upload_dir, filename);
    let mut counter = 2;
    while path_exists(&contained_workspace_path(workspace_root, &candidate)?) {
        assert_safe_target(&contained_workspace_path(workspace_root, &candidate)?)?;
        let (stem, ext) = split_extension(filename);
        candidate = posix_join(upload_dir, &format!("{stem}-{counter}{ext}"));
        counter += 1;
    }
    Ok(candidate)
}

fn contained_workspace_path(
    workspace_root: &Path,
    relative_path: &str,
) -> Result<PathBuf, UploadError> {
    let target = normalize_path(
        &relative_path
            .split('/')
            .fold(workspace_root.to_path_buf(), |path, part| path.join(part)),
    );
    let relative = target.strip_prefix(workspace_root).map_err(|_| {
        UploadError::new(
            "WORKSPACE_PATH_ESCAPE",
            "Upload target must stay inside the workspace",
        )
    })?;
    if relative.as_os_str().is_empty() {
        return Err(UploadError::new(
            "WORKSPACE_PATH_ESCAPE",
            "Upload target must stay inside the workspace",
        ));
    }
    Ok(target)
}

fn assert_safe_target(target: &Path) -> Result<(), UploadError> {
    let Ok(metadata) = fs::symlink_metadata(target) else {
        return Ok(());
    };
    if metadata.file_type().is_symlink() || metadata.is_dir() {
        return Err(UploadError::new(
            "WORKSPACE_PATH_ESCAPE",
            "Upload target must not be a symbolic link or directory",
        ));
    }
    Ok(())
}

fn safe_basename(value: &str) -> String {
    let cleaned = value
        .trim()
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
    if cleaned.is_empty() {
        "upload".to_string()
    } else {
        cleaned
    }
}

fn timestamp_part(value: Option<&Value>) -> String {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| "now".to_string())
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-') {
                ch
            } else {
                '-'
            }
        })
        .collect()
}

fn split_extension(filename: &str) -> (String, String) {
    if let Some(index) = filename.rfind('.') {
        if index > 0 {
            return (filename[..index].to_string(), filename[index..].to_string());
        }
    }
    (filename.to_string(), String::new())
}

fn posix_join(left: &str, right: &str) -> String {
    format!("{}/{}", left.trim_matches('/'), right.trim_matches('/'))
}

fn absolutize(raw: &str) -> PathBuf {
    let path = PathBuf::from(raw);
    if path.is_absolute() {
        normalize_path(&path)
    } else {
        normalize_path(
            &std::env::current_dir()
                .unwrap_or_else(|_| PathBuf::from("."))
                .join(path),
        )
    }
}

fn path_exists(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok()
}

fn ssh_target(request: &Value, session: &Value) -> Result<String, UploadError> {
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
            session
                .get("terminalTransport")
                .and_then(|transport| transport.get("target"))
                .and_then(Value::as_str)
        })
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            UploadError::new(
                "INVALID_SSH_TARGET",
                "sshTarget is required for remote uploads",
            )
        })?;
    if target.starts_with('-') || target.contains('\n') || target.contains('\r') {
        return Err(UploadError::new(
            "INVALID_SSH_TARGET",
            "sshTarget must be a plain host or user@host",
        ));
    }
    Ok(target.to_string())
}

fn remote_upload_command(
    request: &Value,
    target: &str,
    workspace_path: &str,
    upload_dir: &str,
    remote_target: &str,
) -> Result<(String, Vec<String>), UploadError> {
    let remote_parent = remote_posix_join(workspace_path, upload_dir);
    let parent_checks = remote_parent_paths(workspace_path, upload_dir)
        .into_iter()
        .map(|path| format!("test ! -L {}", shell_quote(&path)))
        .collect::<Vec<_>>()
        .join(" && ");
    // Symlink guards + no-clobber check + `cat >` run as one `sh -c` whose stdin
    // (the file bytes) the runner streams in. The ssh argv — master reuse,
    // keepalive, allowlisted options — is built by the transport; `target` is
    // resolved session-aware by the caller, so we build the Ssh profile directly.
    let remote = format!(
        "{checks} && mkdir -p {parent} && {checks} && test ! -e {target} && cat > {target}",
        checks = parent_checks,
        parent = shell_quote(&remote_parent),
        target = shell_quote(remote_target),
    );
    let profile = Profile::Ssh {
        target: target.to_string(),
        remote_state_dir: None,
        ssh_options: ssh_options(request).map_err(upload_err)?,
    };
    let transport = transport_for(&profile).map_err(upload_err)?;
    let plan = transport
        .plan(&ExecSpec::new("sh", vec!["-c".to_string(), remote]))
        .map_err(upload_err)?;
    Ok((plan.command, plan.args))
}

fn upload_err(error: TransportError) -> UploadError {
    UploadError::new(&error.code, error.message)
}


fn remote_parent_paths(workspace_path: &str, upload_dir: &str) -> Vec<String> {
    let mut current = workspace_path.to_string();
    let mut paths = Vec::new();
    for part in upload_dir.split('/').filter(|part| !part.is_empty()) {
        current = remote_posix_join(&current, part);
        paths.push(current.clone());
    }
    paths
}

fn symlink_metadata(
    path: &Path,
    code: &str,
    message: impl Into<String>,
) -> Result<fs::Metadata, UploadError> {
    fs::symlink_metadata(path).map_err(|_| UploadError::new(code, message))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;
    use std::time::{SystemTime, UNIX_EPOCH};

    const NOW: &str = "2026-06-16T12:00:00.000Z";

    #[test]
    fn plans_upload_with_inert_workspace_relative_path_and_composer_reference() {
        let root = temp_root("basic");
        let workspace = root.join("workspace");
        let source = root.join("source payload.bin");
        fs::create_dir_all(&workspace).unwrap();
        fs::write(&source, [0, 1, 2, 255]).unwrap();

        let plan = prepare_session_file_upload(&json!({
            "session": session(&workspace),
            "localPath": source,
            "now": NOW
        }))
        .expect("plan succeeds");

        assert_eq!(
            plan["relativePath"],
            "uploads/2026-06-16T12-00-00.000Z-source-payload.bin"
        );
        assert_eq!(
            plan["composerReference"],
            json!({
                "path": "uploads/2026-06-16T12-00-00.000Z-source-payload.bin",
                "source": "upload"
            })
        );
        assert_eq!(plan["workspacePath"], workspace.to_string_lossy().as_ref());
        assert_eq!(plan["localPath"], source.to_string_lossy().as_ref());
    }

    #[test]
    fn uses_collision_safe_filenames() {
        let root = temp_root("collision");
        let workspace = root.join("workspace");
        let source = root.join("payload.txt");
        fs::create_dir_all(workspace.join("uploads")).unwrap();
        fs::write(&source, "new").unwrap();
        fs::write(
            workspace
                .join("uploads")
                .join("2026-06-16T12-00-00.000Z-payload.txt"),
            "old",
        )
        .unwrap();

        let plan = prepare_session_file_upload(&json!({
            "session": session(&workspace),
            "localPath": source,
            "now": NOW
        }))
        .expect("plan succeeds");

        assert_eq!(
            plan["relativePath"],
            "uploads/2026-06-16T12-00-00.000Z-payload-2.txt"
        );
    }

    #[test]
    fn rejects_traversal_absolute_targets_and_zellij_drop_dirs() {
        let root = temp_root("target");
        let workspace = root.join("workspace");
        let source = root.join("payload.txt");
        fs::create_dir_all(&workspace).unwrap();
        fs::write(&source, "payload").unwrap();

        let traversal = prepare_session_file_upload(&json!({
            "session": session(&workspace),
            "localPath": source,
            "targetDir": "../outside",
            "now": NOW
        }))
        .expect_err("traversal rejected");
        assert_eq!(traversal.code, "WORKSPACE_PATH_ESCAPE");

        let absolute = prepare_session_file_upload(&json!({
            "session": session(&workspace),
            "localPath": source,
            "targetDir": "/tmp/outside",
            "now": NOW
        }))
        .expect_err("absolute target rejected");
        assert_eq!(absolute.code, "WORKSPACE_PATH_ESCAPE");

        let zellij = prepare_session_file_upload(&json!({
            "session": session(&workspace),
            "localPath": source,
            "targetDir": ".local/share/zellij-drop",
            "now": NOW
        }))
        .expect_err("zellij target rejected");
        assert_eq!(zellij.code, "INVALID_TARGET_DIR");
    }

    #[test]
    fn rejects_symlink_workspace_source_parent_and_target() {
        let root = temp_root("symlink");
        let workspace = root.join("workspace");
        let workspace_link = root.join("workspace-link");
        let outside = root.join("outside");
        let source = root.join("payload.txt");
        fs::create_dir_all(&workspace).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(&source, "payload").unwrap();
        symlink(&workspace, &workspace_link).unwrap();

        let bad_workspace = prepare_session_file_upload(&json!({
            "session": session(&workspace_link),
            "localPath": source,
            "now": NOW
        }))
        .expect_err("symlink workspace rejected");
        assert_eq!(bad_workspace.code, "INVALID_WORKSPACE");

        let source_link = root.join("source-link.txt");
        symlink(&source, &source_link).unwrap();
        let bad_source = prepare_session_file_upload(&json!({
            "session": session(&workspace),
            "localPath": source_link,
            "now": NOW
        }))
        .expect_err("symlink source rejected");
        assert_eq!(bad_source.code, "INVALID_SOURCE_FILE");

        symlink(&outside, workspace.join("uploads")).unwrap();
        let bad_parent = prepare_session_file_upload(&json!({
            "session": session(&workspace),
            "localPath": source,
            "now": NOW
        }))
        .expect_err("symlink parent rejected");
        assert_eq!(bad_parent.code, "WORKSPACE_PATH_ESCAPE");

        fs::remove_file(workspace.join("uploads")).unwrap();
        fs::create_dir_all(workspace.join("uploads")).unwrap();
        symlink(
            outside.join("payload.txt"),
            workspace
                .join("uploads")
                .join("2026-06-16T12-00-00.000Z-payload.txt"),
        )
        .unwrap();
        let bad_target = prepare_session_file_upload(&json!({
            "session": session(&workspace),
            "localPath": source,
            "now": NOW
        }))
        .expect_err("symlink target rejected");
        assert_eq!(bad_target.code, "WORKSPACE_PATH_ESCAPE");
    }

    #[test]
    fn transfers_upload_to_remote_session_with_ssh_stdin() {
        let root = temp_root("remote-basic");
        let source = root.join("source payload.bin");
        fs::write(&source, [0, 1, 2, 255]).unwrap();
        let mut runner = FakeUploadRunner::default();
        let spec = remote_upload_plan(&json!({
            "session": remote_session(),
            "localPath": source,
            "now": NOW,
            "transport": {
                "target": "devbox",
                "sshOptions": ["ConnectTimeout=5"]
            }
        }))
        .expect("plan succeeds");

        let result = transfer_session_file_upload_with_runner(&spec, &mut runner)
            .expect("transfer succeeds");

        assert_eq!(
            result["relativePath"],
            "uploads/2026-06-16T12-00-00.000Z-source-payload.bin"
        );
        assert_eq!(
            result["targetPath"],
            "/srv/pi/workspaces/work-1/uploads/2026-06-16T12-00-00.000Z-source-payload.bin"
        );
        assert_eq!(
            result["transport"],
            json!({ "kind": "ssh", "target": "devbox" })
        );
        assert_eq!(runner.uploads.len(), 1);
        let uploaded = &runner.uploads[0];
        assert_eq!(uploaded.target, "devbox");
        assert_eq!(uploaded.ssh_command, "ssh");
        assert_eq!(uploaded.ssh_args[0], "-T");
        assert!(uploaded.ssh_args.iter().any(|a| a.contains("ControlPath=")), "args: {:?}", uploaded.ssh_args);
        assert!(uploaded.ssh_args.iter().any(|a| a == "ConnectTimeout=5"));
        assert_eq!(uploaded.ssh_args[uploaded.ssh_args.len() - 2], "devbox");
        // mkdir/no-clobber/cat run as `sh -c …`; the path text survives the quoting.
        let remote = uploaded.ssh_args.last().unwrap();
        assert!(remote.starts_with("'sh' '-c'"), "remote: {remote}");
        assert!(remote.contains("mkdir -p"));
        assert!(remote.contains("/srv/pi/workspaces/work-1/uploads"));
        assert!(remote.contains("cat >"));
    }

    #[test]
    fn remote_transfer_rejects_missing_target_unsafe_workspace_and_unsafe_options() {
        let root = temp_root("remote-reject");
        let source = root.join("payload.txt");
        fs::write(&source, "payload").unwrap();

        let missing_target = remote_upload_plan(&json!({
            "session": remote_session(),
            "localPath": source,
            "now": NOW
        }))
        .expect_err("ssh target required");
        assert_eq!(missing_target.code, "INVALID_SSH_TARGET");

        let bad_workspace = remote_upload_plan(&json!({
            "session": {
                "id": "work-1",
                "contextId": "working",
                "workspacePath": "../escape"
            },
            "localPath": source,
            "sshTarget": "devbox",
            "now": NOW
        }))
        .expect_err("workspace traversal rejected");
        assert_eq!(bad_workspace.code, "WORKSPACE_PATH_ESCAPE");

        let bad_option = remote_upload_plan(&json!({
            "session": remote_session(),
            "localPath": source,
            "sshTarget": "devbox",
            "sshOptions": ["ProxyCommand=sh -c nope"],
            "now": NOW
        }))
        .expect_err("unsafe ssh option rejected");
        assert_eq!(bad_option.code, "INVALID_SSH_OPTION");
    }

    #[test]
    fn authorized_upload_prepare_ignores_forged_renderer_workspace() {
        let root = temp_root("authorized-local");
        let workspace = root.join("workspace");
        let forged_workspace = root.join("forged");
        let source = root.join("payload.txt");
        fs::create_dir_all(&workspace).unwrap();
        fs::create_dir_all(&forged_workspace).unwrap();
        fs::write(&source, "payload").unwrap();
        let state = app_state(session(&workspace), "work-1", None);

        let plan = prepare_authorized_session_file_upload(
            &json!({
                "sessionId": "work-1",
                "session": session(&forged_workspace),
                "workspacePath": forged_workspace,
                "localPath": source,
                "now": NOW,
                "sshOptions": ["ProxyCommand=evil"]
            }),
            &state,
        )
        .expect("authorized upload plan succeeds");

        assert_eq!(plan["workspacePath"], workspace.to_string_lossy().as_ref());
        assert!(plan["targetPath"]
            .as_str()
            .unwrap()
            .starts_with(workspace.to_string_lossy().as_ref()));
    }

    #[test]
    fn authorized_upload_transfer_uses_canonical_remote_session_and_transport() {
        let root = temp_root("authorized-remote");
        let source = root.join("payload.txt");
        fs::write(&source, "payload").unwrap();
        let state = app_state(
            remote_session(),
            "work-1",
            Some(json!({
                "kind": "ssh",
                "target": "devbox",
                "sshOptions": ["ConnectTimeout=5"]
            })),
        );
        let mut runner = FakeUploadRunner::default();

        let result = transfer_authorized_session_file_upload_with_runner(
            &json!({
                "sessionId": "work-1",
                "session": {
                    "id": "work-1",
                    "contextId": "working",
                    "workspacePath": "/tmp/forged"
                },
                "workspacePath": "/tmp/forged",
                "localPath": source,
                "now": NOW,
                "sshTarget": "evilbox",
                "transport": {
                    "kind": "ssh",
                    "target": "evilbox",
                    "sshOptions": ["ProxyCommand=sh -c evil"]
                }
            }),
            &state,
            &mut runner,
        )
        .expect("authorized transfer succeeds");

        assert_eq!(result["workspacePath"], "/srv/pi/workspaces/work-1");
        assert_eq!(
            result["transport"],
            json!({ "kind": "ssh", "target": "devbox" })
        );
        assert_eq!(runner.uploads.len(), 1);
        let spec = &runner.uploads[0];
        assert_eq!(spec.target, "devbox");
        assert_eq!(spec.workspace_path, "/srv/pi/workspaces/work-1");
        // Canonical transport's allowlisted option is carried; the forged
        // evilbox/ProxyCommand never reach the argv.
        assert!(spec.ssh_args.iter().any(|a| a == "ConnectTimeout=5"));
        assert!(!spec.ssh_args.iter().any(|arg| arg.contains("evilbox")));
        assert!(!spec.ssh_args.iter().any(|arg| arg.contains("ProxyCommand")));
    }

    #[test]
    fn authorized_upload_rejects_non_focused_sessions() {
        let root = temp_root("authorized-focus");
        let workspace = root.join("workspace");
        let source = root.join("payload.txt");
        fs::create_dir_all(&workspace).unwrap();
        fs::write(&source, "payload").unwrap();
        let state = app_state(session(&workspace), "work-1", None);

        let err = prepare_authorized_session_file_upload(
            &json!({
                "sessionId": "other-session",
                "localPath": source,
                "now": NOW
            }),
            &state,
        )
        .expect_err("a session not in the board is rejected");
        assert_eq!(err.code, "SESSION_NOT_FOUND");
    }

    #[derive(Default)]
    struct FakeUploadRunner {
        uploads: Vec<RemoteUploadSpec>,
    }

    impl UploadRunner for FakeUploadRunner {
        fn upload(&mut self, spec: &RemoteUploadSpec) -> Result<(), String> {
            self.uploads.push(spec.clone());
            Ok(())
        }
    }

    fn session(workspace: &Path) -> Value {
        json!({
            "id": "work-1",
            "contextId": "working",
            "workspacePath": workspace
        })
    }

    fn remote_session() -> Value {
        json!({
            "id": "work-1",
            "contextId": "working",
            "workspacePath": "/srv/pi/workspaces/work-1"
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

    fn temp_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "pi-contexts-upload-{name}-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&root).unwrap();
        root
    }
}
