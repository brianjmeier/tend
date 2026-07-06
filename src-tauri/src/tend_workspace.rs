use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::{json, Value};

use crate::tend_transport::{
    resolve_profile, run_recovered, transport_for, ExecSpec, ProcessRecoveryRunner, Profile,
    RecoveryError, RecoveryRunner, RunPlan, Transport, TransportError, REMOTE_USER_BIN_PATH,
};
use crate::tend_util::{first_non_empty, has_parent_traversal, normalize_path, string_field};

const DEFAULT_TEND_COMMAND: &str = "tend";

#[derive(Debug)]
pub struct WorkspaceError {
    pub code: String,
    pub message: String,
}

impl WorkspaceError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

pub fn prepare_working_context_session(request: &Value) -> Result<Value, WorkspaceError> {
    let context = require_context(request.get("context"))?;
    let repo_url = required_string(request, "repoUrl")?;
    let branch = normalize_branch(
        request
            .get("branch")
            .and_then(Value::as_str)
            .or_else(|| context.get("defaultBranch").and_then(Value::as_str)),
    )?;
    let session_key = normalize_session_key(
        request
            .get("sessionKey")
            .and_then(Value::as_str)
            .map(ToString::to_string)
            .unwrap_or_else(|| {
                default_manual_session_key(string_field(context, "id").unwrap(), &repo_url, &branch)
            }),
    )?;
    let state_dir = resolve_base_path(
        request
            .get("stateDir")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(default_state_dir),
        &std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")),
        "stateDir",
    )?;
    let workspace_base_dir = resolve_base_path(
        context
            .get("workspaceBaseDir")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| state_dir.join("workspaces").to_string_lossy().to_string()),
        &state_dir,
        "workspaceBaseDir",
    )?;
    let refresh_policy = normalize_refresh_policy(
        request
            .get("workspaceRefreshPolicy")
            .and_then(Value::as_str)
            .or_else(|| context.get("workspaceRefreshPolicy").and_then(Value::as_str)),
    )?;
    let forced = request
        .get("forceNew")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let session_id = session_id_for(
        string_field(context, "id").unwrap(),
        &session_key,
        forced,
        request.get("now"),
    );
    let workspace_path = contained_workspace_path(
        &workspace_base_dir,
        string_field(context, "id").unwrap(),
        &session_id,
    )?;
    let workspace = json!({
        "contextId": string_field(context, "id").unwrap(),
        "sessionId": session_id,
        "sessionKey": session_key,
        "branch": branch,
        "repoUrl": repo_url,
        "workspaceBaseDir": workspace_base_dir.to_string_lossy(),
        "workspacePath": workspace_path.to_string_lossy(),
        "workspaceIsolation": "shallow-clone",
        "workspaceRefreshPolicy": refresh_policy,
    });
    let refresh = request.get("refresh").cloned();
    let can_start_automatically = !refresh
        .as_ref()
        .and_then(|value| value.get("status"))
        .and_then(Value::as_str)
        .is_some_and(|status| status == "failed");

    let mut object = serde_json::Map::new();
    object.insert("context".to_string(), context.clone());
    object.insert("workspace".to_string(), workspace);
    object.insert(
        "canStartAutomatically".to_string(),
        Value::Bool(can_start_automatically),
    );
    if let Some(refresh) = refresh {
        object.insert("refresh".to_string(), refresh);
    }
    Ok(Value::Object(object))
}

pub fn start_working_context_session(request: &Value) -> Result<Value, WorkspaceError> {
    let spec = working_session_start_command(request)?;
    let mut runner = ProcessCommandRunner;
    start_working_context_session_with_runner(&spec, &mut runner)
}

fn start_working_context_session_with_runner(
    spec: &CommandSpec,
    runner: &mut impl CommandRunner,
) -> Result<Value, WorkspaceError> {
    let output = runner.run(spec).map_err(|message| {
        WorkspaceError::new(
            "WORKING_SESSION_START_FAILED",
            first_non_empty(&[message.as_str()])
                .unwrap_or("could not start working context session"),
        )
    })?;
    if !output.success {
        return Err(WorkspaceError::new(
            "WORKING_SESSION_START_FAILED",
            first_non_empty(&[output.stderr.as_str(), output.stdout.as_str()])
                .unwrap_or("working context session start failed"),
        ));
    }
    let parsed = serde_json::from_str::<Value>(&output.stdout).map_err(|error| {
        WorkspaceError::new(
            "INVALID_WORKING_SESSION_START",
            format!("tend enter JSON was invalid: {error}"),
        )
    })?;
    let session = parsed.get("session").ok_or_else(|| {
        WorkspaceError::new(
            "INVALID_WORKING_SESSION_START",
            "tend enter JSON must include a session",
        )
    })?;
    if string_field(session, "id").is_none() || string_field(session, "contextId").is_none() {
        return Err(WorkspaceError::new(
            "INVALID_WORKING_SESSION_START",
            "started session record is invalid",
        ));
    }
    Ok(parsed)
}

/// Create a new context as an editable code recipe and sync its board record, by
/// delegating to `tend scaffold <id>` (the same CLI the board already uses).
/// The renderer derives a storage-safe id from the user's context name; the CLI
/// syncs by default. The follow-up primed session is a separate
/// `tend_working_session_start` call — this command only creates the shell.
pub fn scaffold_context(request: &Value) -> Result<Value, WorkspaceError> {
    let spec = scaffold_context_command(request)?;
    let mut runner = ProcessCommandRunner;
    scaffold_context_with_runner(&spec, &mut runner)
}

pub fn move_context_session(request: &Value) -> Result<Value, WorkspaceError> {
    let spec = move_context_session_command(request)?;
    let transport = transport_for_request(request)?;
    let mut runner = ProcessRecoveryRunner;
    run_tend_json_command(
        &spec,
        transport.as_ref(),
        &mut runner,
        "SESSION_MOVE_FAILED",
        "context session move failed",
    )
}

pub fn run_monitor_runtime(request: &Value) -> Result<Value, WorkspaceError> {
    let spec = monitor_runtime_command(request)?;
    let transport = transport_for_request(request)?;
    let mut runner = ProcessRecoveryRunner;
    run_tend_json_command(
        &spec,
        transport.as_ref(),
        &mut runner,
        "MONITOR_RUNTIME_FAILED",
        "monitor runtime action failed",
    )
}

/// Stop (or archive) a session straight from the board, without entering it.
/// Rides the same `tend` CLI one-shot as session move: `tend close <id>` kills
/// the session's process group and marks the record closed; `archive: true`
/// runs `tend archive <id>` instead (dismisses an already-terminal session).
pub fn close_context_session(request: &Value) -> Result<Value, WorkspaceError> {
    let spec = close_context_session_command(request)?;
    let transport = transport_for_request(request)?;
    let mut runner = ProcessRecoveryRunner;
    run_tend_json_command(
        &spec,
        transport.as_ref(),
        &mut runner,
        "SESSION_CLOSE_FAILED",
        "context session close failed",
    )
}

/// Resolve the request's transport so a one-shot `tend` command can be driven
/// through `run_recovered` (the transport supplies the reconnect argv). Mirrors
/// the resolution `context_command_spec` does when building the command.
fn transport_for_request(request: &Value) -> Result<Box<dyn Transport>, WorkspaceError> {
    let profile = resolve_profile(request).map_err(ws_err)?;
    transport_for(&profile).map_err(ws_err)
}

fn scaffold_context_with_runner(
    spec: &CommandSpec,
    runner: &mut impl CommandRunner,
) -> Result<Value, WorkspaceError> {
    let output = runner.run(spec).map_err(|message| {
        WorkspaceError::new(
            "SCAFFOLD_FAILED",
            first_non_empty(&[message.as_str()]).unwrap_or("could not scaffold context"),
        )
    })?;
    if !output.success {
        return Err(WorkspaceError::new(
            "SCAFFOLD_FAILED",
            first_non_empty(&[output.stderr.as_str(), output.stdout.as_str()])
                .unwrap_or("context scaffold failed"),
        ));
    }
    // `tend scaffold` prints a JSON result ({ id, file, ... }); pass it through
    // when parseable, else return the raw output so the caller still sees success.
    Ok(serde_json::from_str::<Value>(output.stdout.trim())
        .unwrap_or_else(|_| json!({ "output": output.stdout.trim() })))
}

fn run_tend_json_command(
    spec: &CommandSpec,
    transport: &dyn Transport,
    runner: &mut dyn RecoveryRunner,
    code: &str,
    fallback: &str,
) -> Result<Value, WorkspaceError> {
    // Drive the one-shot through the shared reconnect wrapper: a dropped SSH master
    // is torn down + re-probed + retried once and, if unrecoverable, surfaces its
    // classified SSH_* code to the renderer; a spawn failure or a plain command
    // failure keeps this call site's own code (today's shape).
    let plan = RunPlan::new(spec.command.clone(), spec.args.clone()).with_env(spec.envs.clone());
    let output = run_recovered(&plan, transport, runner).map_err(|error| match error {
        RecoveryError::Spawn(message) => WorkspaceError::new(
            code,
            first_non_empty(&[message.as_str()]).unwrap_or(fallback),
        ),
        RecoveryError::Ssh(err) => WorkspaceError::new(&err.code, err.message),
    })?;
    if !output.success {
        return Err(WorkspaceError::new(
            code,
            first_non_empty(&[output.stderr.as_str(), output.stdout.as_str()]).unwrap_or(fallback),
        ));
    }
    let trimmed = output.stdout.trim();
    if trimmed.is_empty() {
        return Ok(json!({}));
    }
    Ok(serde_json::from_str::<Value>(trimmed).unwrap_or_else(|_| json!({ "output": trimmed })))
}

fn scaffold_context_command(request: &Value) -> Result<CommandSpec, WorkspaceError> {
    // The CLI requires an already storage-safe id; the renderer derives the slug
    // from the context name and surfaces it before submit.
    let context_id =
        optional_plain_arg(request.get("id").and_then(Value::as_str)).ok_or_else(|| {
            WorkspaceError::new("INVALID_REQUEST", "a storage-safe context id is required")
        })?;
    let mut context_args = vec!["scaffold".to_string(), context_id];
    push_optional_arg(&mut context_args, "--name", request, "name")?;
    push_optional_arg(&mut context_args, "--description", request, "description")?;
    push_optional_arg(&mut context_args, "--branch", request, "branch")?;
    push_optional_arg(&mut context_args, "--model", request, "model")?;
    push_optional_arg(&mut context_args, "--thinking", request, "thinking")?;
    // sessionStartPolicy maps to the CLI's --manual / --automatic flags.
    match request
        .get("sessionStartPolicy")
        .and_then(Value::as_str)
        .map(str::trim)
    {
        Some("automatic") => context_args.push("--automatic".to_string()),
        Some("manual") => context_args.push("--manual".to_string()),
        _ => {}
    }
    if request
        .get("force")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        context_args.push("--force".to_string());
    }

    context_command_spec(request, context_args)
}

fn close_context_session_command(request: &Value) -> Result<CommandSpec, WorkspaceError> {
    let session_id = optional_plain_arg(
        request
            .get("sessionId")
            .and_then(Value::as_str)
            .or_else(|| request.get("id").and_then(Value::as_str)),
    )
    .ok_or_else(|| WorkspaceError::new("INVALID_REQUEST", "sessionId is required"))?;
    // `tend close` stops a live session (kills its process group); `tend archive`
    // dismisses one that already ended. Both print JSON without a --json flag.
    let action = if request.get("archive").and_then(Value::as_bool).unwrap_or(false) {
        "archive"
    } else {
        "close"
    };
    context_command_spec(request, vec![action.to_string(), session_id])
}

fn move_context_session_command(request: &Value) -> Result<CommandSpec, WorkspaceError> {
    let session_id = optional_plain_arg(
        request
            .get("sessionId")
            .and_then(Value::as_str)
            .or_else(|| request.get("id").and_then(Value::as_str)),
    )
    .ok_or_else(|| WorkspaceError::new("INVALID_REQUEST", "sessionId is required"))?;
    let context_id = optional_plain_arg(
        request
            .get("contextId")
            .and_then(Value::as_str)
            .or_else(|| request.get("targetContextId").and_then(Value::as_str)),
    )
    .ok_or_else(|| WorkspaceError::new("INVALID_REQUEST", "contextId is required"))?;
    context_command_spec(
        request,
        vec![
            "move".to_string(),
            session_id,
            context_id,
            "--json".to_string(),
        ],
    )
}

fn monitor_runtime_command(request: &Value) -> Result<CommandSpec, WorkspaceError> {
    let action = request
        .get("action")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("status");
    let action = match action {
        "status" | "start" | "stop" | "tick" | "dispatch" | "watch" => action.to_string(),
        _ => {
            return Err(WorkspaceError::new(
                "INVALID_MONITOR_ACTION",
                "monitor action must be status, start, stop, tick, dispatch, or watch",
            ))
        }
    };
    let mut context_args = vec!["monitor".to_string(), action.clone()];
    if action != "status" {
        let monitor_id = optional_plain_arg(
            request
                .get("monitorId")
                .and_then(Value::as_str)
                .or_else(|| request.get("id").and_then(Value::as_str)),
        )
        .ok_or_else(|| WorkspaceError::new("INVALID_REQUEST", "monitorId is required"))?;
        context_args.push(monitor_id);
    } else if let Some(monitor_id) = optional_plain_arg(
        request
            .get("monitorId")
            .and_then(Value::as_str)
            .or_else(|| request.get("id").and_then(Value::as_str)),
    ) {
        context_args.push(monitor_id);
    }
    if action == "start" {
        if let Some(interval_ms) = request.get("intervalMs").and_then(Value::as_u64) {
            context_args.push("--interval-ms".to_string());
            context_args.push(interval_ms.to_string());
        }
    }
    if action == "dispatch"
        && request
            .get("deliver")
            .and_then(Value::as_bool)
            .unwrap_or(false)
    {
        context_args.push("--deliver".to_string());
    }
    if action == "watch" {
        // Opt-in PR watching: the FULL replacement list of PR numbers. "none" is
        // the empty-list sentinel (an empty csv token would be dropped by the
        // slash tokenizer downstream). Mirrors monitorRuntimeArgv in
        // packages/core/src/tend-cli-delegate.mjs.
        let watched: Vec<String> = request
            .get("watchedPrs")
            .and_then(Value::as_array)
            .ok_or_else(|| {
                WorkspaceError::new(
                    "INVALID_REQUEST",
                    "watch requires watchedPrs (an array of PR numbers; [] watches none)",
                )
            })?
            .iter()
            .filter_map(Value::as_u64)
            .filter(|pr| *pr > 0)
            .map(|pr| pr.to_string())
            .collect();
        context_args.push("--watched-prs".to_string());
        context_args.push(if watched.is_empty() {
            "none".to_string()
        } else {
            watched.join(",")
        });
    }
    if request
        .get("force")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        context_args.push("--force".to_string());
    }
    context_command_spec(request, context_args)
}

#[derive(Clone, Debug)]
struct CommandSpec {
    command: String,
    args: Vec<String>,
    envs: Vec<(String, String)>,
}

#[derive(Clone, Debug)]
struct CommandOutput {
    success: bool,
    stdout: String,
    stderr: String,
}

trait CommandRunner {
    fn run(&mut self, spec: &CommandSpec) -> Result<CommandOutput, String>;
}

struct ProcessCommandRunner;

impl CommandRunner for ProcessCommandRunner {
    fn run(&mut self, spec: &CommandSpec) -> Result<CommandOutput, String> {
        let output = Command::new(&spec.command)
            .args(&spec.args)
            .envs(spec.envs.iter().map(|(key, value)| (key, value)))
            .output()
            .map_err(|error| format!("Could not run tend command: {error}"))?;
        Ok(CommandOutput {
            success: output.status.success(),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        })
    }
}

fn working_session_start_command(
    request: &Value,
) -> Result<CommandSpec, WorkspaceError> {
    let context_id = optional_plain_arg(request.get("contextId").and_then(Value::as_str))
        .unwrap_or_else(|| "working".to_string());
    // A session may be started from a branch (working context) or a PR (reviewers
    // context). When no branch is given, fall back to the chosen PR's head ref so a
    // PR-input context can hand us `headRefName` instead of an explicit branch.
    let branch = normalize_branch(
        request
            .get("branch")
            .and_then(Value::as_str)
            .or_else(|| request.get("headRefName").and_then(Value::as_str)),
    )?;
    let mut context_args = vec![
        "enter".to_string(),
        context_id,
        branch,
        "--start".to_string(),
    ];
    if request
        .get("forceNew")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        context_args.push("--fresh".to_string());
    }
    push_optional_arg(&mut context_args, "--name", request, "name")?;
    push_optional_arg(&mut context_args, "--prompt", request, "prompt")?;
    push_optional_arg(&mut context_args, "--model", request, "model")?;
    push_optional_arg(&mut context_args, "--thinking", request, "thinking")?;
    push_optional_arg(&mut context_args, "--repo-url", request, "repoUrl")?;
    push_optional_arg(&mut context_args, "--cwd", request, "cwd")?;
    push_optional_arg(
        &mut context_args,
        "--refresh",
        request,
        "workspaceRefreshPolicy",
    )?;
    if let Some(tools) = csv_array(request.get("allowedTools"), "allowedTools")? {
        context_args.push("--tools".to_string());
        context_args.push(tools);
    }
    if let Some(permissions) = request.get("permissions").and_then(Value::as_object) {
        if let Some(allow) = csv_array(permissions.get("allow"), "permissions.allow")? {
            context_args.push("--allow".to_string());
            context_args.push(allow);
        }
        if let Some(deny) = csv_array(permissions.get("deny"), "permissions.deny")? {
            context_args.push("--deny".to_string());
            context_args.push(deny);
        }
    }

    context_command_spec(request, context_args)
}

/// Build the spec to run `tend <args>` through the resolved transport — local
/// (the binary directly, with `PI_TEND_HOME` in the process env) or remote
/// (the same command over the SSH master, env inlined). One path, no `if ssh`,
/// and the SSH plumbing (master reuse, keepalive, option allowlist) lives in the
/// transport, not here.
fn context_command_spec(
    request: &Value,
    context_args: Vec<String>,
) -> Result<CommandSpec, WorkspaceError> {
    let contexts = std::env::var("PI_TEND_BOARD_COMMAND")
        .unwrap_or_else(|_| DEFAULT_TEND_COMMAND.to_string());
    let contexts = contexts.trim().to_string();
    let profile = resolve_profile(request).map_err(ws_err)?;
    let transport = transport_for(&profile).map_err(ws_err)?;
    let mut spec = ExecSpec::new(contexts, context_args);
    if transport.is_remote() {
        // Non-login ssh shell: put the user's local bin on PATH so `tend`
        // resolves on the devbox.
        spec = spec.env("PATH", REMOTE_USER_BIN_PATH);
    }
    if let Some(dir) = profile_home(&profile) {
        spec = spec.env("PI_TEND_HOME", dir);
    }
    let plan = transport.plan(&spec).map_err(ws_err)?;
    Ok(CommandSpec {
        command: plan.command,
        args: plan.args,
        envs: plan.env,
    })
}

/// The contexts-state dir to expose as `PI_TEND_HOME`: the local override or
/// the remote state dir, whichever the profile carries.
fn profile_home(profile: &Profile) -> Option<String> {
    match profile {
        Profile::Local { state_dir } => state_dir.clone(),
        Profile::Ssh {
            remote_state_dir, ..
        } => remote_state_dir.clone(),
    }
}

fn ws_err(error: TransportError) -> WorkspaceError {
    WorkspaceError::new(&error.code, error.message)
}

fn require_context(value: Option<&Value>) -> Result<&Value, WorkspaceError> {
    let context = value.ok_or_else(|| {
        WorkspaceError::new("INVALID_CONTEXT", "Context record with an id is required")
    })?;
    if string_field(context, "id").is_none() {
        return Err(WorkspaceError::new(
            "INVALID_CONTEXT",
            "Context record with an id is required",
        ));
    }
    Ok(context)
}

fn required_string(request: &Value, field: &str) -> Result<String, WorkspaceError> {
    request
        .get(field)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .ok_or_else(|| WorkspaceError::new("INVALID_REQUEST", format!("{field} is required")))
}

fn optional_plain_arg(value: Option<&str>) -> Option<String> {
    let value = value.map(str::trim).filter(|value| !value.is_empty())?;
    if value.starts_with('-') || value.contains('\n') || value.contains('\r') {
        return None;
    }
    Some(value.to_string())
}

fn push_optional_arg(
    args: &mut Vec<String>,
    flag: &str,
    request: &Value,
    field: &str,
) -> Result<(), WorkspaceError> {
    let Some(value) = request
        .get(field)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return Ok(());
    };
    if value.contains('\n') || value.contains('\r') {
        return Err(WorkspaceError::new(
            "INVALID_REQUEST",
            format!("{field} cannot contain newlines"),
        ));
    }
    // Reject a leading '-' so an untrusted value (e.g. an context name typed as
    // "--force") cannot be re-parsed as a flag by the downstream `tend` CLI —
    // the same guard optional_plain_arg already applies to positional args.
    if value.starts_with('-') {
        return Err(WorkspaceError::new(
            "INVALID_REQUEST",
            format!("{field} cannot start with '-'"),
        ));
    }
    args.push(flag.to_string());
    args.push(value.to_string());
    Ok(())
}

fn csv_array(value: Option<&Value>, field: &str) -> Result<Option<String>, WorkspaceError> {
    let Some(value) = value else {
        return Ok(None);
    };
    let values = value.as_array().ok_or_else(|| {
        WorkspaceError::new("INVALID_REQUEST", format!("{field} must be an array"))
    })?;
    let mut items = Vec::new();
    for value in values {
        let item = value
            .as_str()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| {
                WorkspaceError::new(
                    "INVALID_REQUEST",
                    format!("{field} entries must be strings"),
                )
            })?;
        if item.contains(',') || item.contains('\n') || item.contains('\r') {
            return Err(WorkspaceError::new(
                "INVALID_REQUEST",
                format!("{field} entries cannot contain commas or newlines"),
            ));
        }
        items.push(item.to_string());
    }
    Ok((!items.is_empty()).then(|| items.join(",")))
}

fn normalize_branch(value: Option<&str>) -> Result<String, WorkspaceError> {
    let branch = value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("main");
    if has_parent_traversal(branch) {
        return Err(WorkspaceError::new(
            "INVALID_BRANCH",
            "Branch must not contain parent traversal",
        ));
    }
    Ok(branch.to_string())
}

fn normalize_session_key(value: String) -> Result<String, WorkspaceError> {
    let key = value.trim();
    if key.is_empty() {
        return Err(WorkspaceError::new(
            "INVALID_REQUEST",
            "sessionKey is required",
        ));
    }
    if has_parent_traversal(key) {
        return Err(WorkspaceError::new(
            "INVALID_SESSION_KEY",
            "Session key must not contain parent traversal",
        ));
    }
    Ok(key.to_string())
}

fn normalize_refresh_policy(value: Option<&str>) -> Result<String, WorkspaceError> {
    match value.map(str::trim).filter(|value| !value.is_empty()) {
        None => Ok("clean-only".to_string()),
        Some("clean-only") => Ok("clean-only".to_string()),
        Some("never") => Ok("never".to_string()),
        Some(_) => Err(WorkspaceError::new(
            "INVALID_REFRESH_POLICY",
            "Workspace refresh policy must be clean-only or never",
        )),
    }
}

fn resolve_base_path(
    raw: String,
    base_dir: &Path,
    field: &str,
) -> Result<PathBuf, WorkspaceError> {
    if raw.trim().is_empty() {
        return Err(WorkspaceError::new(
            "INVALID_REQUEST",
            format!("{field} is required"),
        ));
    }
    if has_parent_traversal(&raw) {
        return Err(WorkspaceError::new(
            "WORKSPACE_PATH_ESCAPE",
            format!("{field} must not contain parent traversal"),
        ));
    }
    let path = if Path::new(&raw).is_absolute() {
        PathBuf::from(raw)
    } else {
        base_dir.join(raw)
    };
    Ok(normalize_path(&path))
}

fn contained_workspace_path(
    base_dir: &Path,
    context_id: &str,
    session_id: &str,
) -> Result<PathBuf, WorkspaceError> {
    let base = normalize_path(base_dir);
    let target = normalize_path(
        &base
            .join(safe_storage_name(context_id))
            .join(safe_storage_name(session_id)),
    );
    let relative = target.strip_prefix(&base).map_err(|_| {
        WorkspaceError::new(
            "WORKSPACE_PATH_ESCAPE",
            "Workspace path must stay under the workspace base directory",
        )
    })?;
    if relative.as_os_str().is_empty() {
        return Err(WorkspaceError::new(
            "WORKSPACE_PATH_ESCAPE",
            "Workspace path must stay under the workspace base directory",
        ));
    }
    Ok(target)
}

fn session_id_for(
    context_id: &str,
    session_key: &str,
    force_new: bool,
    now: Option<&Value>,
) -> String {
    let key = if force_new {
        format!("{session_key}:run-{}", timestamp_part(now))
    } else {
        session_key.to_string()
    };
    safe_storage_name(&format!("{context_id}-{key}"))
        .chars()
        .take(120)
        .collect()
}

fn default_manual_session_key(context_id: &str, repo_url: &str, branch: &str) -> String {
    format!("manual:{context_id}:{}:{branch}", hash_text(repo_url))
}

fn hash_text(value: &str) -> String {
    let mut hash = 2166136261u32;
    for byte in value.as_bytes() {
        hash ^= u32::from(*byte);
        hash = hash.wrapping_mul(16777619);
    }
    format!("{hash:x}")
}

fn safe_storage_name(value: &str) -> String {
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

fn default_state_dir() -> String {
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home)
        .join(".pi")
        .join("tend")
        .to_string_lossy()
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: &str = "2026-06-16T00:00:00.000Z";

    #[test]
    fn manual_working_session_defaults_to_main_and_shallow_clone_workspace() {
        let result = prepare_working_context_session(&json!({
            "context": { "id": "working", "defaultBranch": "main" },
            "repoUrl": "git@github.com:example/repo.git",
            "stateDir": "/tmp/pi-contexts-state",
            "now": NOW
        }))
        .expect("prepare succeeds");

        assert_eq!(result["workspace"]["contextId"], "working");
        assert_eq!(result["workspace"]["branch"], "main");
        assert_eq!(result["workspace"]["workspaceIsolation"], "shallow-clone");
        assert_eq!(result["workspace"]["workspaceRefreshPolicy"], "clean-only");
        assert_eq!(
            result["workspace"]["sessionKey"],
            "manual:working:c41cff18:main"
        );
        assert_eq!(result["canStartAutomatically"], true);
        assert!(result["workspace"]["workspacePath"]
            .as_str()
            .unwrap()
            .starts_with("/tmp/pi-contexts-state/workspaces/working/"));
    }

    #[test]
    fn explicit_branch_policy_and_force_new_session_are_honored() {
        let result = prepare_working_context_session(&json!({
            "context": { "id": "reviewers", "workspaceRefreshPolicy": "never" },
            "repoUrl": "git@example.com:repo.git",
            "branch": "feature/contexts",
            "sessionKey": "manual-review",
            "stateDir": "/tmp/pi-contexts-state",
            "forceNew": true,
            "now": NOW
        }))
        .expect("prepare succeeds");

        assert_eq!(result["workspace"]["branch"], "feature/contexts");
        assert_eq!(result["workspace"]["workspaceRefreshPolicy"], "never");
        assert!(result["workspace"]["sessionId"]
            .as_str()
            .unwrap()
            .contains("manual-review-run-2026-06-16t00-00-00.000z"));
    }

    #[test]
    fn failed_refresh_blocks_automatic_start() {
        let result = prepare_working_context_session(&json!({
            "context": { "id": "working" },
            "repoUrl": "git@example.com:repo.git",
            "stateDir": "/tmp/pi-contexts-state",
            "refresh": { "status": "failed", "reason": "origin mismatch" }
        }))
        .expect("prepare succeeds");

        assert_eq!(result["canStartAutomatically"], false);
        assert_eq!(result["refresh"]["reason"], "origin mismatch");
    }

    #[test]
    fn starts_working_session_by_delegating_to_tend_cli() {
        let spec = working_session_start_command(&json!({
            "branch": "feature/contexts",
            "prompt": "start here",
            "model": "openai/gpt-5.5",
            "thinking": "high",
            "allowedTools": ["tend", "tool_code"],
            "forceNew": true,
        }))
        .expect("command builds");

        assert_eq!(spec.command, "tend");
        assert_eq!(
            spec.args,
            vec![
                "enter",
                "working",
                "feature/contexts",
                "--start",
                "--fresh",
                "--prompt",
                "start here",
                "--model",
                "openai/gpt-5.5",
                "--thinking",
                "high",
                "--tools",
                "tend,tool_code",
            ]
        );

        let mut runner = FakeCommandRunner {
            output: CommandOutput {
                success: true,
                stdout: json!({
                    "session": {
                        "id": "working-manual",
                        "contextId": "working",
                        "status": "running",
                        "workspacePath": "/tmp/work",
                        "piSessionFile": "/tmp/session.json"
                    },
                    "reused": false,
                    "context": { "id": "working" }
                })
                .to_string(),
                stderr: String::new(),
            },
            seen: Vec::new(),
        };

        let result =
            start_working_context_session_with_runner(&spec, &mut runner).expect("session starts");
        assert_eq!(result["session"]["id"], "working-manual");
        assert_eq!(runner.seen.len(), 1);
        assert_eq!(runner.seen[0].args, spec.args);
    }

    #[test]
    fn scaffolds_a_new_context_by_delegating_to_tend_cli() {
        let spec = scaffold_context_command(&json!({
            "id": "nightly-deploy",
            "name": "Nightly Deploy",
            "description": "Ship main every night",
            "sessionStartPolicy": "automatic",
        }))
        .expect("command builds");

        assert_eq!(spec.command, "tend");
        assert_eq!(
            spec.args,
            vec![
                "scaffold",
                "nightly-deploy",
                "--name",
                "Nightly Deploy",
                "--description",
                "Ship main every night",
                "--automatic",
            ]
        );

        let mut runner = FakeCommandRunner {
            output: CommandOutput {
                success: true,
                stdout: json!({ "id": "nightly-deploy", "file": "/x/nightly-deploy.mjs" })
                    .to_string(),
                stderr: String::new(),
            },
            seen: Vec::new(),
        };
        let result = scaffold_context_with_runner(&spec, &mut runner).expect("scaffold succeeds");
        assert_eq!(result["id"], "nightly-deploy");
        assert_eq!(result["file"], "/x/nightly-deploy.mjs");
        assert_eq!(runner.seen[0].args, spec.args);
    }

    #[test]
    fn scaffold_requires_a_storage_safe_id() {
        let error = scaffold_context_command(&json!({ "name": "No Id" })).unwrap_err();
        assert_eq!(error.code, "INVALID_REQUEST");
    }

    #[test]
    fn scaffold_rejects_flag_like_values() {
        // A flag-like --name value (e.g. an context named "--force") must be rejected,
        // not handed to the downstream CLI where it would re-parse as a real flag.
        let error = scaffold_context_command(&json!({ "id": "x", "name": "--force" })).unwrap_err();
        assert_eq!(error.code, "INVALID_REQUEST");
    }

    #[test]
    fn pr_input_session_derives_branch_from_head_ref_when_no_branch_given() {
        let spec = working_session_start_command(&json!({
            "contextId": "reviewers",
            "headRefName": "fix/rls",
        }))
        .expect("command builds");

        assert_eq!(spec.args, vec!["enter", "reviewers", "fix/rls", "--start"]);

        // An explicit branch still wins over the PR head ref.
        let explicit = working_session_start_command(&json!({
            "contextId": "reviewers",
            "branch": "feature/x",
            "headRefName": "fix/rls",
        }))
        .expect("command builds");
        assert_eq!(explicit.args[2], "feature/x");
    }

    #[test]
    fn session_name_is_threaded_to_the_cli_as_name_flag() {
        let spec = working_session_start_command(&json!({
            "contextId": "working",
            "branch": "main",
            "name": "rls-policy-review",
        }))
        .expect("command builds");

        assert_eq!(
            spec.args,
            vec![
                "enter",
                "working",
                "main",
                "--start",
                "--name",
                "rls-policy-review",
            ]
        );

        // No name supplied -> no --name flag at all.
        let without = working_session_start_command(&json!({
            "contextId": "working",
            "branch": "main",
        }))
        .expect("command builds");
        assert!(!without.args.iter().any(|arg| arg == "--name"));
    }

    #[test]
    fn builds_remote_tend_command_with_state_and_safe_options() {
        let spec = working_session_start_command(&json!({
            "branch": "main",
            "prompt": "hello remote",
            "transport": {
                "target": "devbox",
                "sshOptions": ["ConnectTimeout=5"]
            },
            "remoteStateDir": "/srv/pi/tend"
        }))
        .expect("remote command builds");

        assert_eq!(spec.command, "ssh");
        assert_eq!(spec.args[0], "-T"); // non-interactive one-shot
                                        // Master reuse + keepalive now come from the transport, in one place.
        assert!(
            spec.args.iter().any(|a| a.contains("ControlPath=")),
            "args: {:?}",
            spec.args
        );
        assert!(spec.args.iter().any(|a| a == "ControlMaster=auto"));
        assert!(spec.args.iter().any(|a| a == "ServerAliveInterval=5"));
        // The request's allowlisted option is carried through.
        assert!(spec.args.iter().any(|a| a == "ConnectTimeout=5"));
        assert_eq!(spec.args[spec.args.len() - 2], "devbox");
        // PATH is bare so the remote shell expands it; PI_TEND_HOME is quoted.
        assert_eq!(
            spec.args.last().unwrap(),
            "PATH=$HOME/.local/bin:$PATH PI_TEND_HOME='/srv/pi/tend' 'tend' 'enter' 'working' 'main' '--start' '--prompt' 'hello remote'"
        );

        let bad_option = working_session_start_command(&json!({
            "transport": { "target": "devbox", "sshOptions": ["ProxyCommand=nope"] }
        }))
        .expect_err("unsafe option rejected");
        assert_eq!(bad_option.code, "INVALID_SSH_OPTION");
    }

    #[test]
    fn close_command_stops_or_archives_a_session_via_the_tend_cli() {
        let closed = close_context_session_command(&json!({
            "sessionId": "babysit-pr-2721",
            "stateDir": "/tmp/pi-contexts-state"
        }))
        .expect("close command builds");
        assert_eq!(closed.command, "tend");
        assert_eq!(closed.args, vec!["close", "babysit-pr-2721"]);
        assert_eq!(
            closed.envs,
            vec![(
                "PI_TEND_HOME".to_string(),
                "/tmp/pi-contexts-state".to_string()
            )]
        );

        // archive: true dismisses an already-terminal session instead.
        let archived = close_context_session_command(&json!({
            "sessionId": "babysit-pr-2603",
            "archive": true
        }))
        .expect("archive command builds");
        assert_eq!(archived.args, vec!["archive", "babysit-pr-2603"]);

        let missing = close_context_session_command(&json!({ "archive": true }))
            .expect_err("session id required");
        assert_eq!(missing.code, "INVALID_REQUEST");

        // Option-shaped and unsafe ids never reach the CLI argv.
        let unsafe_id = close_context_session_command(&json!({ "sessionId": "--force" }))
            .expect_err("option-shaped id rejects");
        assert_eq!(unsafe_id.code, "INVALID_REQUEST");
    }

    #[test]
    fn move_and_monitor_runtime_commands_delegate_to_the_shared_tend_cli() {
        let moved = move_context_session_command(&json!({
            "sessionId": "work-1",
            "contextId": "reviewers",
            "stateDir": "/tmp/pi-contexts-state"
        }))
        .expect("move command builds");
        assert_eq!(moved.command, "tend");
        assert_eq!(moved.args, vec!["move", "work-1", "reviewers", "--json"]);
        assert_eq!(
            moved.envs,
            vec![(
                "PI_TEND_HOME".to_string(),
                "/tmp/pi-contexts-state".to_string()
            )]
        );

        let start = monitor_runtime_command(&json!({
            "action": "start",
            "id": "review-monitor",
            "intervalMs": 120000,
            "stateDir": "/tmp/pi-contexts-state"
        }))
        .expect("start command builds");
        assert_eq!(
            start.args,
            vec![
                "monitor",
                "start",
                "review-monitor",
                "--interval-ms",
                "120000",
            ]
        );
        assert_eq!(
            start.envs,
            vec![(
                "PI_TEND_HOME".to_string(),
                "/tmp/pi-contexts-state".to_string()
            )]
        );

        let dispatch = monitor_runtime_command(&json!({
            "action": "dispatch",
            "monitorId": "review-monitor",
            "deliver": true,
            "force": true
        }))
        .expect("dispatch command builds");
        assert_eq!(
            dispatch.args,
            vec![
                "monitor",
                "dispatch",
                "review-monitor",
                "--deliver",
                "--force"
            ]
        );

        let status =
            monitor_runtime_command(&json!({ "action": "status" })).expect("status command builds");
        assert_eq!(status.args, vec!["monitor", "status"]);

        let bad_action = monitor_runtime_command(&json!({ "action": "delete" }))
            .expect_err("unknown action rejects");
        assert_eq!(bad_action.code, "INVALID_MONITOR_ACTION");

        let missing_monitor =
            monitor_runtime_command(&json!({ "action": "tick" })).expect_err("monitor id required");
        assert_eq!(missing_monitor.code, "INVALID_REQUEST");

        // Opt-in PR watching: full replacement list; [] rides the none sentinel;
        // a missing list is invalid. Mirrors tend-cli-delegate.mjs.
        let watch = monitor_runtime_command(&json!({
            "action": "watch",
            "monitorId": "babysit-prs-github-prs",
            "watchedPrs": [2531, 2500]
        }))
        .expect("watch command builds");
        assert_eq!(
            watch.args,
            vec![
                "monitor",
                "watch",
                "babysit-prs-github-prs",
                "--watched-prs",
                "2531,2500"
            ]
        );
        let watch_none = monitor_runtime_command(&json!({
            "action": "watch",
            "monitorId": "babysit-prs-github-prs",
            "watchedPrs": []
        }))
        .expect("empty watch command builds");
        assert_eq!(
            watch_none.args,
            vec![
                "monitor",
                "watch",
                "babysit-prs-github-prs",
                "--watched-prs",
                "none"
            ]
        );
        let watch_missing = monitor_runtime_command(&json!({
            "action": "watch",
            "monitorId": "babysit-prs-github-prs"
        }))
        .expect_err("watch requires watchedPrs");
        assert_eq!(watch_missing.code, "INVALID_REQUEST");
    }

    #[test]
    fn move_and_monitor_runtime_commands_share_the_remote_ssh_transport() {
        let moved = move_context_session_command(&json!({
            "sessionId": "work-1",
            "contextId": "reviewers",
            "transport": {
                "target": "devbox",
                "sshOptions": ["ConnectTimeout=5"]
            },
            "remoteStateDir": "/srv/pi/tend"
        }))
        .expect("remote move command builds");
        assert_eq!(moved.command, "ssh");
        assert_eq!(moved.args[0], "-T");
        assert!(moved.args.iter().any(|arg| arg == "ConnectTimeout=5"));
        assert_eq!(moved.args[moved.args.len() - 2], "devbox");
        assert_eq!(
            moved.args.last().unwrap(),
            "PATH=$HOME/.local/bin:$PATH PI_TEND_HOME='/srv/pi/tend' 'tend' 'move' 'work-1' 'reviewers' '--json'"
        );

        let monitor = monitor_runtime_command(&json!({
            "action": "dispatch",
            "monitorId": "review-monitor",
            "force": true,
            "sshTarget": "devbox",
            "remoteStateDir": "~/.pi/tend"
        }))
        .expect("remote monitor command builds");
        assert_eq!(monitor.command, "ssh");
        assert_eq!(monitor.args[monitor.args.len() - 2], "devbox");
        assert_eq!(
            monitor.args.last().unwrap(),
            "PATH=$HOME/.local/bin:$PATH PI_TEND_HOME=$HOME/.pi/tend 'tend' 'monitor' 'dispatch' 'review-monitor' '--force'"
        );

        let bad_option = monitor_runtime_command(&json!({
            "action": "stop",
            "id": "review-monitor",
            "transport": { "target": "devbox", "sshOptions": ["ProxyCommand=nope"] }
        }))
        .expect_err("unsafe option rejected");
        assert_eq!(bad_option.code, "INVALID_SSH_OPTION");
    }

    #[test]
    fn start_rejects_invalid_cli_results() {
        let spec = CommandSpec {
            command: "tend".to_string(),
            args: vec![
                "enter".to_string(),
                "working".to_string(),
                "main".to_string(),
            ],
            envs: Vec::new(),
        };
        let mut runner = FakeCommandRunner {
            output: CommandOutput {
                success: true,
                stdout: "{}".to_string(),
                stderr: String::new(),
            },
            seen: Vec::new(),
        };

        let err = start_working_context_session_with_runner(&spec, &mut runner)
            .expect_err("missing session rejected");
        assert_eq!(err.code, "INVALID_WORKING_SESSION_START");
    }

    #[test]
    fn rejects_traversal_and_invalid_refresh_policy() {
        let bad_branch = prepare_working_context_session(&json!({
            "context": { "id": "working" },
            "repoUrl": "git@example.com:repo.git",
            "branch": "../main"
        }))
        .expect_err("branch traversal should reject");
        assert_eq!(bad_branch.code, "INVALID_BRANCH");

        let bad_base = prepare_working_context_session(&json!({
            "context": { "id": "working", "workspaceBaseDir": "../escape" },
            "repoUrl": "git@example.com:repo.git"
        }))
        .expect_err("base traversal should reject");
        assert_eq!(bad_base.code, "WORKSPACE_PATH_ESCAPE");

        let bad_policy = prepare_working_context_session(&json!({
            "context": { "id": "working" },
            "repoUrl": "git@example.com:repo.git",
            "workspaceRefreshPolicy": "always"
        }))
        .expect_err("bad policy should reject");
        assert_eq!(bad_policy.code, "INVALID_REFRESH_POLICY");
    }

    #[derive(Clone)]
    struct FakeCommandRunner {
        output: CommandOutput,
        seen: Vec<CommandSpec>,
    }

    impl CommandRunner for FakeCommandRunner {
        fn run(&mut self, spec: &CommandSpec) -> Result<CommandOutput, String> {
            self.seen.push(spec.clone());
            Ok(self.output.clone())
        }
    }

    // -----------------------------------------------------------------------
    // FNV-32 golden-vector parity test (M2)
    // -----------------------------------------------------------------------

    #[test]
    fn fnv32_hash_text_matches_golden_vectors() {
        // Read the shared fixture from packages/core/src/fnv-golden-vectors.json (one level up
        // from src-tauri/).
        use std::fs;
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
        let vectors = fixture["fnv32"]
            .as_array()
            .expect("fnv32 array must exist in fixture");
        for entry in vectors {
            let input = entry["input"].as_str().expect("input must be a string");
            let expected = entry["hex"].as_str().expect("hex must be a string");
            let actual = hash_text(input);
            assert_eq!(
                actual, expected,
                "FNV-32 mismatch for input {:?}: got {}, expected {}",
                input, actual, expected
            );
        }
    }
}
