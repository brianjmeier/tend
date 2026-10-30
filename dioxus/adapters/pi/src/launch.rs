//! What a launch runs: Pi's arguments and environment for a plan, and the small add-on it loads by
//! absolute path, which names the helper as Pi's MCP server and holds every other tool call on the
//! helper's hook.

use std::path::{Component, PathBuf};

use serde_json::json;
use tend_programs::{Credential, Hook, LaunchPlan, LaunchRefusal, McpServer};

use crate::translate::{GATE_SAYS, SERVER, TOOL_PREFIX};

/// The program as the helper's `hook` job knows it.
pub(crate) const DOOR: &str = "pi";

/// Where Pi's MCP client puts Tend's tools.
pub(crate) const TOOLS_AT: &str = "`mcp__tend__<tool>`";

/// How long the add-on waits on the hook before it blocks the call; the helper's own patience
/// (140 s) runs out first. Pi waits on a handler for ever.
pub(crate) const PATIENCE_MS: u64 = 150_000;

/// What Pi gets of the daemon's own environment, beneath the launch's.
// shortcut: C3's `Env` reads a variable only by name, so only these pass on; pass every one once it lists them (contract request).
pub(crate) const INHERITED: [&str; 9] = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM", "PI_CODING_AGENT_DIR"];

/// Where Pi reads which LiteLLM key tag a launch runs on.
pub(crate) const TAG_VARIABLE: &str = "LITELLM_KEY_TAG";

/// What a launch writes before Pi starts, under the conversation's folder.
pub(crate) struct Prepared {
    pub(crate) extension: PathBuf,
    pub(crate) skills: Vec<PathBuf>,
    /// The session Pi opens, or creates when it has none by that id.
    pub(crate) session: String,
}

/// The plan's hook, or why the plan cannot launch Pi, before anything is written or run.
pub(crate) fn hook_of(plan: &LaunchPlan) -> Result<&Hook, LaunchRefusal> {
    let Some(hook) = &plan.hook else {
        return Err(LaunchRefusal::Invalid("Pi has a blocking hook, so every launch of it is gated and needs one".to_owned()));
    };
    if let Credential::Home(name) = &plan.route.credential {
        return Err(LaunchRefusal::Invalid(format!("Pi runs on a key tag or its own sign-in, not on the home {}", name.as_str())));
    }
    writable(plan)?;
    Ok(hook)
}

/// Whether `name` is one lowercase path segment, so a skill is written only inside its own folder.
// shortcut: C6's `Skill.name` is a bare string, so each port checks it; drop this once C6 makes it a `SkillName` (contract request).
fn is_skill_name(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '-' | '_' | '.'))
}

/// Whether the launch may clear the plan's folder and write into it: the folder is an absolute
/// path with no `..` (Pi loads the add-on by absolute path), apart from the working folder, and
/// each skill's name is one lowercase path segment.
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

/// The arguments of a launch. Every secret in the plan's environments rides in `env`, never here:
/// `ps` shows arguments to every user.
pub(crate) fn args(plan: &LaunchPlan, prepared: &Prepared) -> Vec<String> {
    let mut args: Vec<String> = ["--mode", "rpc"].map(str::to_owned).to_vec();
    args.extend(["--append-system-prompt".to_owned(), plan.guidance.render(TOOLS_AT)]);
    args.extend(["--extension".to_owned(), prepared.extension.display().to_string()]);
    for folder in &prepared.skills {
        args.extend(["--skill".to_owned(), folder.display().to_string()]);
    }
    if let Some(model) = &plan.route.model {
        args.extend(["--model".to_owned(), model.as_str().to_owned()]);
    }
    if let Some(effort) = &plan.route.effort {
        args.extend(["--thinking".to_owned(), effort.as_str().to_owned()]);
    }
    if let Some(tend_programs::Resume::Fork(token)) = &plan.resume {
        args.extend(["--fork".to_owned(), token.0.clone()]);
    }
    args.extend(["--session-id".to_owned(), prepared.session.clone()]);
    args
}

/// What the launch adds to Pi's environment: the MCP server's and the hook's, which the add-on reads
/// from its own, and the key tag a `tag` credential names.
pub(crate) fn env(plan: &LaunchPlan) -> Vec<(String, String)> {
    let hook = plan.hook.iter().flat_map(|hook| &hook.env);
    let mut env: Vec<(String, String)> = plan.mcp.env.iter().chain(hook).map(|(key, value)| (key.clone(), value.clone())).collect();
    if let Credential::Tag(name) = &plan.route.credential {
        env.push((TAG_VARIABLE.to_owned(), name.as_str().to_owned()));
    }
    env
}

/// Where a launch writes the add-on and the skills: in the conversation's own folder.
pub(crate) fn folder(plan: &LaunchPlan) -> PathBuf {
    plan.folder.join("pi")
}

const ADD_ON: &str = r#"// Tend's add-on for this Pi, written by Tend for one launch. It names the helper as Pi's one MCP
// server and holds every other tool call on the helper's hook; it carries no tools of its own.
import { spawn } from "node:child_process"

const MCP = __MCP__
const HOOK = __HOOK__
const SERVER = __SERVER__
const OWN_TOOLS = __OWN_TOOLS__
const GATE_SAYS = __GATE_SAYS__
const PATIENCE_MS = __PATIENCE_MS__

export default function (pi: any) {
  const env = Object.fromEntries(MCP.env.map((key: string) => [key, process.env[key] ?? ""]))
  pi.registerMcpServer(SERVER, { command: MCP.command, args: MCP.args, env, exposure: "direct" })
  pi.on("tool_call", async (event: any, ctx: any) => {
    if (String(event.toolName).startsWith(OWN_TOOLS)) return undefined
    const refused = await ask({ tool_name: event.toolName, tool_input: event.input, cwd: ctx.cwd })
    return refused === undefined ? undefined : { block: true, reason: `${GATE_SAYS}: ${refused}` }
  })
}

function ask(question: unknown): Promise<string | undefined> {
  return new Promise((answer) => {
    let said = ""
    let complained = ""
    let settled = false
    const settle = (refused: string | undefined) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      answer(refused)
    }
    const child = spawn(HOOK.command, HOOK.args, { stdio: ["pipe", "pipe", "pipe"] })
    const timer = setTimeout(() => {
      child.kill("SIGKILL")
      settle("the gate did not answer in time")
    }, PATIENCE_MS)
    child.stdout.on("data", (chunk: Buffer) => { said += chunk })
    child.stderr.on("data", (chunk: Buffer) => { complained += chunk })
    child.stdin.on("error", () => {})
    child.on("error", (error: Error) => settle(`the gate could not be asked: ${error.message}`))
    child.on("close", (code: number | null) => settle(code === 0 ? deniedIn(said) : complained.trim() || `the gate could not be asked (exit ${code})`))
    child.stdin.end(JSON.stringify(question))
  })
}

function deniedIn(said: string): string | undefined {
  if (said.trim() === "") return undefined
  try {
    const decision = JSON.parse(said)?.hookSpecificOutput
    if (decision?.permissionDecision === "allow") return undefined
    return String(decision?.permissionDecisionReason ?? "the gate refused")
  } catch {
    return "the gate answered in words Tend cannot read"
  }
}
"#;

/// The add-on's source for this helper. It names the MCP environment's keys and reads their values
/// from Pi's own environment, so no secret is written to a file.
pub(crate) fn add_on(mcp: &McpServer, hook: &Hook) -> String {
    let mut hook_args = hook.args.clone();
    hook_args.push(DOOR.to_owned());
    let keys: Vec<&String> = mcp.env.keys().collect();
    [
        ("__MCP__", json!({ "command": mcp.command, "args": mcp.args, "env": keys })),
        ("__HOOK__", json!({ "command": hook.command, "args": hook_args })),
        ("__SERVER__", json!(SERVER)),
        ("__OWN_TOOLS__", json!(TOOL_PREFIX)),
        ("__GATE_SAYS__", json!(GATE_SAYS)),
        ("__PATIENCE_MS__", json!(PATIENCE_MS)),
    ]
    .iter()
    .fold(ADD_ON.to_owned(), |source, (mark, value)| source.replace(mark, &value.to_string()))
}
