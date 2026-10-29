//! What a launch runs: OpenCode's arguments and environment for a plan, the config it layers over
//! the person's own through `OPENCODE_CONFIG_CONTENT`, and the small plugin that config names by
//! absolute path, which holds every call but Tend's own on the helper's hook.

use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use tend_programs::{Credential, Hook, LaunchPlan, LaunchRefusal, McpServer};

use crate::translate::{GATE_SAYS, SERVER, TOOL_PREFIX};

/// The program as the helper's `hook` job knows it.
pub(crate) const DOOR: &str = "opencode";

/// Where OpenCode's MCP client puts Tend's tools.
pub(crate) const TOOLS_AT: &str = "`tend_<tool>`";

/// How long the plugin waits on the hook before it rejects the call; the helper's own patience
/// (140 s) runs out first. OpenCode waits on a plugin for ever.
pub(crate) const PATIENCE_MS: u64 = 150_000;

/// Where OpenCode reads config layered over the person's own files, which it never writes.
pub(crate) const CONFIG_VARIABLE: &str = "OPENCODE_CONFIG_CONTENT";

/// The plan's hook, or why the plan cannot launch OpenCode, before anything is written or run.
pub(crate) fn hook_of(plan: &LaunchPlan) -> Result<&Hook, LaunchRefusal> {
    let Some(hook) = &plan.hook else {
        return Err(LaunchRefusal::Invalid("OpenCode has a blocking hook, so every launch of it is gated and needs one".to_owned()));
    };
    if plan.route.credential != Credential::Own {
        return Err(LaunchRefusal::Invalid(format!("OpenCode runs on its own sign-in here, not on {:?}", plan.route.credential)));
    }
    if !plan.cwd.is_absolute() {
        return Err(LaunchRefusal::Invalid(format!("OpenCode loads Tend's plugin by absolute path, and {} is not one", plan.cwd.display())));
    }
    Ok(hook)
}

/// What a launch writes before OpenCode starts, under the conversation's folder.
pub(crate) struct Written {
    pub(crate) plugin: PathBuf,
    pub(crate) guidance: PathBuf,
    pub(crate) skills: Option<PathBuf>,
}

/// Where a launch writes the plugin, the guidance and the skills.
pub(crate) fn folder(cwd: &Path) -> PathBuf {
    // shortcut: the plan names no folder of the conversation's own, so OpenCode's files go under its working folder; a contract request asks C6 for one.
    cwd.join(".tend").join("opencode")
}

/// The config OpenCode layers over the person's own: Tend's plugin, its guidance among the
/// instructions, its skills, and the route's model.
// shortcut: an `OPENCODE_CONFIG_CONTENT` already in the daemon's environment is replaced, not layered; read it through the world once C3 gives adapters the environment.
pub(crate) fn config(plan: &LaunchPlan, written: &Written) -> Value {
    let mut config = json!({ "plugin": [written.plugin.display().to_string()], "instructions": [written.guidance.display().to_string()] });
    if let Some(skills) = &written.skills {
        config["skills"] = json!({ "paths": [skills.display().to_string()] });
    }
    if let Some(model) = &plan.route.model {
        config["model"] = json!(model.as_str());
    }
    config
}

/// The arguments of a launch: none but the protocol.
pub(crate) fn args() -> Vec<String> {
    vec!["acp".to_owned()]
}

/// What the launch adds to OpenCode's environment: its layered config, and the hook's environment,
/// which the plugin's hook inherits.
pub(crate) fn env(plan: &LaunchPlan, written: &Written) -> Vec<(String, String)> {
    let hook = plan.hook.iter().flat_map(|hook| &hook.env).map(|(key, value)| (key.clone(), value.clone()));
    hook.chain([(CONFIG_VARIABLE.to_owned(), config(plan, written).to_string())]).collect()
}

/// The helper as ACP's one MCP server for the session, its environment sent over OpenCode's
/// standard input, never an argument.
pub(crate) fn mcp_servers(mcp: &McpServer) -> Value {
    let env: Vec<Value> = mcp.env.iter().map(|(name, value)| json!({ "name": name, "value": value })).collect();
    json!([{ "name": SERVER, "command": mcp.command, "args": mcp.args, "env": env }])
}

const PLUGIN: &str = r#"// Tend's plugin for this OpenCode, written by Tend for one launch. It holds every tool call but
// Tend's own on the helper's hook; it carries no tools of its own.
import { spawn } from "node:child_process"

const HOOK = __HOOK__
const OWN_TOOLS = __OWN_TOOLS__
const GATE_SAYS = __GATE_SAYS__
const PATIENCE_MS = __PATIENCE_MS__

export const TendGate = async ({ directory }: any) => ({
  "tool.execute.before": async (input: any, output: any) => {
    if (String(input.tool).startsWith(OWN_TOOLS)) return
    const refused = await ask({ tool_name: input.tool, tool_input: output.args, cwd: directory })
    if (refused !== undefined) throw new Error(`${GATE_SAYS}: ${refused}`)
  },
})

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

/// The plugin's source for this helper's hook. It names no secret: the hook inherits OpenCode's
/// environment.
pub(crate) fn plugin(hook: &Hook) -> String {
    let mut hook_args = hook.args.clone();
    hook_args.push(DOOR.to_owned());
    [
        ("__HOOK__", json!({ "command": hook.command, "args": hook_args })),
        ("__OWN_TOOLS__", json!(TOOL_PREFIX)),
        ("__GATE_SAYS__", json!(GATE_SAYS)),
        ("__PATIENCE_MS__", json!(PATIENCE_MS)),
    ]
    .iter()
    .fold(PLUGIN.to_owned(), |source, (mark, value)| source.replace(mark, &value.to_string()))
}
