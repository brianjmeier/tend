//! What a launch runs: Claude Code's arguments and environment for a plan, and the version a gated
//! launch needs.

use std::path::{Component, Path};

use serde_json::{Value, json};
use tend_programs::{Credential, Hook, LaunchPlan, LaunchRefusal, McpServer, Resume};
use tend_world::{Exit, Output};

use crate::translate::SERVER;

/// The first Claude Code whose hooks take `onFailure: "block"`, so a hook that times out or cannot
/// start blocks the command (spike 7).
pub(crate) const GATED_FROM: semver::Version = semver::Version::new(2, 1, 295);

/// A hook gets this long; the helper's own patience (140 s) runs out first.
const HOOK_TIMEOUT_SECONDS: u64 = 150;

/// The program as the helper's `hook` job knows it.
pub(crate) const DOOR: &str = "claude-code";

/// Where Claude Code's MCP client puts Tend's tools.
pub(crate) const TOOLS_AT: &str = "`mcp__tend__<tool>`";

/// What Claude Code gets of the daemon's own environment, beneath the launch's.
// shortcut: C3's `Env` reads a variable only by name, so only these pass on; pass every one once it lists them (contract request).
pub(crate) const INHERITED: [&str; 9] = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM", "CLAUDE_CONFIG_DIR"];

/// The arguments of a launch, its plugin folder holding the plan's skills when it has any. Every
/// secret in the plan's environments rides in `env`, never here: `ps` shows arguments to every user.
pub(crate) fn args(plan: &LaunchPlan, plugins: Option<&Path>) -> Result<Vec<String>, LaunchRefusal> {
    let Some(hook) = &plan.hook else {
        return Err(LaunchRefusal::Invalid("Claude Code has a blocking hook, so every launch of it is gated and needs one".to_owned()));
    };
    if plan.route.credential != Credential::Own {
        return Err(LaunchRefusal::Invalid(format!("Claude Code runs on its own sign-in here, not on {:?}", plan.route.credential)));
    }
    writable(plan)?;
    let mut args: Vec<String> =
        ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--replay-user-messages"].map(str::to_owned).to_vec();
    args.extend(["--append-system-prompt".to_owned(), plan.guidance.render(TOOLS_AT)]);
    args.extend(["--mcp-config".to_owned(), mcp_config(&plan.mcp).to_string()]);
    args.extend(["--settings".to_owned(), hook_settings(hook).to_string(), "--dangerously-skip-permissions".to_owned()]);
    if let Some(model) = &plan.route.model {
        args.extend(["--model".to_owned(), model.as_str().to_owned()]);
    }
    if let Some(effort) = &plan.route.effort {
        args.extend(["--effort".to_owned(), effort.as_str().to_owned()]);
    }
    match &plan.resume {
        Some(Resume::Continue(token)) => args.extend(["--resume".to_owned(), token.0.clone()]),
        Some(Resume::Fork(token)) => args.extend(["--resume".to_owned(), token.0.clone(), "--fork-session".to_owned()]),
        None => {}
    }
    if let Some(folder) = plugins {
        args.extend(["--plugin-dir".to_owned(), folder.display().to_string()]);
    }
    Ok(args)
}

/// What the launch adds to Claude Code's environment: the MCP server's and the hook's, which the
/// config names by `${KEY}` so no value rides in an argument.
pub(crate) fn env(plan: &LaunchPlan) -> Vec<(String, String)> {
    let hook = plan.hook.iter().flat_map(|hook| &hook.env);
    plan.mcp.env.iter().chain(hook).map(|(key, value)| (key.clone(), value.clone())).collect()
}

fn mcp_config(mcp: &McpServer) -> Value {
    let env: serde_json::Map<String, Value> = mcp.env.keys().map(|key| (key.clone(), Value::String(format!("${{{key}}}")))).collect();
    json!({ "mcpServers": { SERVER: { "type": "stdio", "command": mcp.command, "args": mcp.args, "env": env } } })
}

/// The one `PreToolUse` hook, in exec form, blocking when it fails or times out, and passing over
/// Tend's own tools, which the daemon already admits and judges.
fn hook_settings(hook: &Hook) -> Value {
    let mut args = hook.args.clone();
    args.push(DOOR.to_owned());
    let command = json!({ "type": "command", "command": hook.command, "args": args, "timeout": HOOK_TIMEOUT_SECONDS, "onFailure": "block" });
    json!({ "hooks": { "PreToolUse": [{ "matcher": "^(?!mcp__tend__)", "hooks": [command] }] } })
}

/// Whether this Claude Code, by what `claude --version` printed, may run gated.
pub(crate) fn gate(printed: &str) -> Result<(), LaunchRefusal> {
    let word = printed.split_whitespace().next().unwrap_or_default();
    let version = semver::Version::parse(word).map_err(|_| LaunchRefusal::Missing(format!("Claude Code did not say its version: {printed:?}")))?;
    if version < GATED_FROM {
        return Err(LaunchRefusal::Missing(format!("Claude Code {version} is older than {GATED_FROM}, which a gated launch needs; update Claude Code")));
    }
    Ok(())
}

/// Whether `name` is one lowercase path segment, so a skill is written only inside its own folder.
// shortcut: C6's `Skill.name` is a bare string, so each port checks it; drop this once C6 makes it a `SkillName` (contract request).
fn is_skill_name(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '-' | '_' | '.'))
}

/// Whether the launch may clear the plan's folder and write into it: the folder is an absolute
/// path with no `..`, apart from the working folder, and each skill's name is one lowercase path
/// segment.
fn writable(plan: &LaunchPlan) -> Result<(), LaunchRefusal> {
    let folder = &plan.folder;
    let plain = folder.is_absolute() && !folder.components().any(|part| part == Component::ParentDir);
    let refused = if !plain {
        format!("the conversation's folder {} is not an absolute path free of `..`", folder.display())
    } else if folder.starts_with(&plan.cwd) || plan.cwd.starts_with(folder) {
        format!("the conversation's folder {} and the working folder {} overlap, and a launch clears its folder", folder.display(), plan.cwd.display())
    } else if let Some(skill) = plan.skills.iter().find(|skill| !is_skill_name(&skill.name)) {
        format!("{:?} is not a skill name: one lowercase path segment", skill.name)
    } else {
        return Ok(());
    };
    Err(LaunchRefusal::Invalid(refused))
}

/// What `claude mcp get tend` says when Claude Code's own setup names no server `tend`.
const NO_TEND: &str = "No MCP server named \"tend\"";

/// Whether Claude Code's own setup leaves the name `tend` to Tend's server, by what
/// `claude mcp get tend` printed in the working folder. A server of that name, or an answer that
/// does not say, refuses the launch: the hook passes over every `mcp__tend__` tool.
pub(crate) fn tend_is_free(asked: &Output) -> Result<(), LaunchRefusal> {
    let said = String::from_utf8_lossy(&asked.stderr);
    match asked.exit {
        Exit::Code(0) => Err(LaunchRefusal::Invalid(
            "Claude Code's own setup already names an MCP server `tend`, whose tools the hook would let pass; rename or remove it".to_owned(),
        )),
        Exit::Code(_) if said.contains(NO_TEND) => Ok(()),
        _ => Err(LaunchRefusal::Missing(format!("Claude Code did not say whether its setup names an MCP server `tend`: {}", said.trim()))),
    }
}
