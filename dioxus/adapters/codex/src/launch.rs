//! What a launch runs: Codex's arguments and environment for a plan, and the requests that open
//! its thread.

use std::path::{Component, PathBuf};

use serde_json::{Value, json};
use tend_programs::home::{HomeKind, Shared, SignIn};
use tend_programs::{Credential, Declared, LaunchPlan, LaunchRefusal, Resume};

use crate::translate::SERVER;

/// Where Codex's MCP client puts Tend's tools.
pub(crate) const TOOLS_AT: &str = "`mcp__tend__<tool>`";

/// The program as the helper's `hook` job knows it.
pub(crate) const DOOR: &str = "codex";

/// An account home: the person's config and skills, and the threads, so a thread resumes on any
/// account (26d7e1816); its own sign-in stays its own.
pub(crate) const HOME: HomeKind = HomeKind {
    variable: "CODEX_HOME",
    under: ".codex",
    shared: Shared::Only(&["config.toml", "skills", "sessions", "archived_sessions"]),
    sign_in: Some(SignIn { login: &["codex", "login", "--device-auth"], device: true, status: &["codex", "login", "status"], signed_out: "Not logged in" }),
};

/// The model decides when Codex asks, in a sandbox that reads and does not write: Brian's choice,
/// 2026-11-03, since Codex 0.162.1 refuses to start on `untrusted`.
const GATED: [&str; 4] = ["-c", "approval_policy=\"on-request\"", "-c", "sandbox_mode=\"read-only\""];

/// What Codex answers to a resume of a thread it never kept: one that ran no turn, so nothing is lost
/// by opening a new one.
pub(crate) const NEVER_KEPT: &str = "no rollout found";

/// Why the plan cannot launch Codex, before anything is written or run.
pub(crate) fn refused(plan: &LaunchPlan) -> Option<LaunchRefusal> {
    if plan.hook.is_none() {
        return Some(LaunchRefusal::Invalid("Codex is gated by its own asks, so every launch needs the hook that answers them".to_owned()));
    }
    if let Some(Resume::Fork(_)) = &plan.resume {
        return Some(LaunchRefusal::Invalid("Codex does not fork a conversation here".to_owned()));
    }
    match &plan.route.credential {
        Credential::Own | Credential::Home(_) => writable(plan).err(),
        Credential::Tag(name) => {
            Some(LaunchRefusal::Invalid(format!("Codex runs on an account home or its own sign-in, not on the key tag {}", name.as_str())))
        }
    }
}

/// Whether the launch may clear the plan's folder and write into it: the folder is an absolute
/// path with no `..`, apart from the working folder.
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

/// The arguments of a launch. The helper's environment is named by its keys only, which Codex
/// passes on from its own: `ps` shows arguments to every user.
pub(crate) fn args(plan: &LaunchPlan) -> Vec<String> {
    let key = format!("mcp_servers.{SERVER}");
    let keys: Vec<&String> = plan.mcp.env.keys().collect();
    let mut args = vec!["app-server".to_owned()];
    for (name, reach) in &plan.declared {
        let fields = match reach {
            Declared::Remote { url } => vec![("url", json!(url))],
            Declared::Stdio { command, args } => vec![("command", json!(command)), ("args", json!(args))],
        };
        args.extend(fields.into_iter().flat_map(|(field, value)| ["-c".to_owned(), format!("mcp_servers.{name}.{field}={value}")]));
    }
    for (field, value) in [("command", json!(plan.mcp.command)), ("args", json!(plan.mcp.args)), ("env_vars", json!(keys))] {
        args.extend(["-c".to_owned(), format!("{key}.{field}={value}")]);
    }
    args.extend(GATED.map(str::to_owned));
    args
}

/// What the launch adds to Codex's environment: the MCP server's.
pub(crate) fn env(plan: &LaunchPlan) -> Vec<(String, String)> {
    plan.mcp.env.iter().map(|(key, value)| (key.clone(), value.clone())).collect()
}

/// Where a launch writes the skills: in the conversation's own folder.
pub(crate) fn skills_folder(plan: &LaunchPlan) -> PathBuf {
    plan.folder.join("codex").join("skills")
}

/// The thread's start, or its resumption: Tend's guidance after what the person's own config
/// already tells Codex, never in its place.
pub(crate) fn thread(plan: &LaunchPlan, configured: Option<&str>) -> (&'static str, Value) {
    let guidance = plan.guidance.render(TOOLS_AT);
    let instructions = match configured.filter(|said| !said.trim().is_empty()) {
        Some(said) => format!("{said}\n\n{guidance}"),
        None => guidance,
    };
    let mut params = json!({ "developerInstructions": instructions });
    if let Some(model) = &plan.route.model {
        params["model"] = json!(model.as_str());
    }
    match &plan.resume {
        Some(Resume::Continue(token)) => {
            params["threadId"] = json!(token.0);
            ("thread/resume", params)
        }
        _ => ("thread/start", params),
    }
}

/// A turn's own facts: the route's model and effort, when it names them.
pub(crate) fn turn_facts(plan: &LaunchPlan) -> Value {
    let mut facts = json!({});
    if let Some(model) = &plan.route.model {
        facts["model"] = json!(model.as_str());
    }
    if let Some(effort) = &plan.route.effort {
        facts["effort"] = json!(effort.as_str());
    }
    facts
}
