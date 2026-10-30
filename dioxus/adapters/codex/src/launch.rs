//! What a launch runs: Codex's arguments and environment for a plan, and the requests that open
//! its thread.

use std::path::{Component, PathBuf};

use serde_json::{Value, json};
use tend_programs::{Credential, LaunchPlan, LaunchRefusal, Resume};

use crate::translate::SERVER;

/// Where Codex's MCP client puts Tend's tools.
pub(crate) const TOOLS_AT: &str = "`mcp__tend__<tool>`";

/// The program as the helper's `hook` job knows it.
pub(crate) const DOOR: &str = "codex";

/// What Codex, and the hook that answers its asks, get of the daemon's own environment, beneath
/// the launch's.
// shortcut: C3's `Env` reads a variable only by name, so only these pass on; pass every one once it lists them (contract request).
pub(crate) const INHERITED: [&str; 9] = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM", "CODEX_HOME"];

/// Codex asks before every command it does not know to be safe, and runs in a read-only sandbox, as
/// today's gated Codex does (spike 7).
const GATED: [&str; 4] = ["-c", "approval_policy=\"untrusted\"", "-c", "sandbox_mode=\"read-only\""];

/// Why the plan cannot launch Codex, before anything is written or run.
pub(crate) fn refused(plan: &LaunchPlan) -> Option<LaunchRefusal> {
    if plan.hook.is_none() {
        return Some(LaunchRefusal::Invalid("Codex is gated by its own asks, so every launch needs the hook that answers them".to_owned()));
    }
    if let Some(Resume::Fork(_)) = &plan.resume {
        return Some(LaunchRefusal::Invalid("Codex does not fork a conversation here".to_owned()));
    }
    match &plan.route.credential {
        Credential::Own => writable(plan).err(),
        other => Some(LaunchRefusal::Invalid(format!("Codex runs on its own sign-in here, not on {other:?}"))),
    }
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

/// The arguments of a launch. The helper's environment is named by its keys only, which Codex
/// passes on from its own: `ps` shows arguments to every user.
pub(crate) fn args(plan: &LaunchPlan) -> Vec<String> {
    let key = format!("mcp_servers.{SERVER}");
    let keys: Vec<&String> = plan.mcp.env.keys().collect();
    let mut args = vec!["app-server".to_owned()];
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
