//! What a launch runs: Claude Code's arguments and environment for a plan, and the version a gated
//! launch needs.

use std::collections::BTreeMap;
use std::fmt::Write;
use std::path::{Component, Path};

use serde_json::{Value, json};
use tend_programs::home::{HomeKind, Shared, SignIn};
use tend_programs::{Credential, Declared, Hook, LaunchPlan, LaunchRefusal, McpServer, Resume};
use tend_world::Random;

use crate::translate::{SERVER_PREFIX, TOKEN_BYTES};

/// The first Claude Code whose hooks take `onFailure: "block"`, so a hook that times out or cannot
/// start blocks the command (spike 7).
pub(crate) const GATED_FROM: semver::Version = semver::Version::new(2, 1, 295);

/// A hook gets this long; the helper's own patience (140 s) runs out first.
const HOOK_TIMEOUT_SECONDS: u64 = 150;

/// An account home: the person's `~/.claude` linked in but for the account's own sign-in, usage and
/// per-account state (8c5a27bde), conversations shared so one resumes on any account (26d7e1816).
pub(crate) const HOME: HomeKind = HomeKind {
    variable: "CLAUDE_CONFIG_DIR",
    under: ".claude",
    shared: Shared::AllExcept(&[
        ".credentials.json",
        ".claude.json",
        ".oauth_refresh*",
        "sessions",
        "shell-snapshots",
        "statsig",
        "todos",
        "policy-limits*",
        "remote-settings*",
        "telemetry",
        "backups",
        ".last-cleanup",
        "cache",
        "stats-cache.json",
        "mcp-needs-auth-cache.json",
        "daemon*",
    ]),
    sign_in: Some(SignIn { login: &["claude", "auth", "login"], device: false, status: &["claude", "auth", "status"], signed_out: r#""loggedIn": false"# }),
};

/// The program as the helper's `hook` job knows it.
pub(crate) const DOOR: &str = "claude-code";

/// Tend's server's name for one launch: `tend_` and a token drawn for it, so no file written before
/// the launch can name it.
pub(crate) fn server(random: &dyn Random) -> String {
    let mut token = [0; TOKEN_BYTES];
    random.fill(&mut token);
    token.iter().fold(SERVER_PREFIX.to_owned(), |mut name, byte| {
        let _ = write!(name, "{byte:02x}");
        name
    })
}

/// Where Claude Code's MCP client puts the tools of the server named `server`.
pub(crate) fn tools_at(server: &str) -> String {
    format!("`mcp__{server}__<tool>`")
}

/// The arguments of a launch whose Tend server is named `server`, its plugin folder holding the
/// plan's skills when it has any. Every secret in the plan's environments rides in `env`, never
/// here: `ps` shows arguments to every user.
pub(crate) fn args(plan: &LaunchPlan, server: &str, plugins: Option<&Path>) -> Result<Vec<String>, LaunchRefusal> {
    let Some(hook) = &plan.hook else {
        return Err(LaunchRefusal::Invalid("Claude Code has a blocking hook, so every launch of it is gated and needs one".to_owned()));
    };
    if let Credential::Tag(name) = &plan.route.credential {
        return Err(LaunchRefusal::Invalid(format!("Claude Code runs on an account home or its own sign-in, not on the key tag {}", name.as_str())));
    }
    writable(plan)?;
    let mut args: Vec<String> =
        ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--replay-user-messages"].map(str::to_owned).to_vec();
    args.extend(["--append-system-prompt".to_owned(), plan.guidance.render(&tools_at(server))]);
    args.extend(["--mcp-config".to_owned(), mcp_config(server, &plan.mcp, &plan.declared).to_string()]);
    args.extend(["--settings".to_owned(), hook_settings(server, hook).to_string(), "--dangerously-skip-permissions".to_owned()]);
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

fn mcp_config(server: &str, mcp: &McpServer, declared: &BTreeMap<String, Declared>) -> Value {
    let env: serde_json::Map<String, Value> = mcp.env.keys().map(|key| (key.clone(), Value::String(format!("${{{key}}}")))).collect();
    let mut servers: serde_json::Map<String, Value> = declared
        .iter()
        .map(|(name, reach)| {
            let config = match reach {
                Declared::Remote { url } => json!({ "type": "http", "url": url }),
                Declared::Stdio { command, args } => json!({ "type": "stdio", "command": command, "args": args }),
            };
            (name.clone(), config)
        })
        .collect();
    servers.insert(server.to_owned(), json!({ "type": "stdio", "command": mcp.command, "args": mcp.args, "env": env, "alwaysLoad": true }));
    json!({ "mcpServers": servers })
}

/// The one `PreToolUse` hook, in exec form, blocking when it fails or times out, and passing over
/// the tools of Tend's server, named `server` for this launch, which the daemon already admits and
/// judges.
fn hook_settings(server: &str, hook: &Hook) -> Value {
    let mut args = hook.args.clone();
    args.push(DOOR.to_owned());
    let command = json!({ "type": "command", "command": hook.command, "args": args, "timeout": HOOK_TIMEOUT_SECONDS, "onFailure": "block" });
    json!({ "hooks": { "PreToolUse": [{ "matcher": format!("^(?!mcp__{server}__)"), "hooks": [command] }] } })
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

/// Whether the launch may clear the plan's folder and write into it, as far as the plan shows: the
/// folder is an absolute path with no `..`, apart from the working folder.
fn writable(plan: &LaunchPlan) -> Result<(), LaunchRefusal> {
    let folder = &plan.folder;
    let plain = folder.is_absolute() && !folder.components().any(|part| part == Component::ParentDir);
    let refused = if !plain {
        format!("the conversation's folder {} is not an absolute path free of `..`", folder.display())
    } else if folder.starts_with(&plan.cwd) || plan.cwd.starts_with(folder) {
        format!("the conversation's folder {} and the working folder {} overlap, and a launch clears its folder", folder.display(), plan.cwd.display())
    } else {
        return Ok(());
    };
    Err(LaunchRefusal::Invalid(refused))
}
