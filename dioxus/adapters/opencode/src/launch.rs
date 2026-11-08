//! What a launch runs: OpenCode's arguments and environment for a plan, the config it layers over
//! the person's own through `OPENCODE_CONFIG_CONTENT`, and the small plugin that config names by
//! absolute path, which holds every call but Tend's own on the helper's hook.

use std::fmt::Write;
use std::path::{Component, PathBuf};

use serde_json::{Value, json};
use tend_programs::{Credential, Declared, Hook, LaunchPlan, LaunchRefusal, McpServer};
use tend_world::Random;

use crate::translate::{GATE_SAYS, SERVER_PREFIX, TOKEN_BYTES};

/// The program as the helper's `hook` job knows it.
pub(crate) const DOOR: &str = "opencode";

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

/// Where OpenCode's MCP client puts the tools of the server named `server`.
pub(crate) fn tools_at(server: &str) -> String {
    format!("`{server}_<tool>`")
}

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
    writable(plan)?;
    Ok(hook)
}

/// Whether the launch may clear the plan's folder and write into it: the folder is an absolute
/// path with no `..` (OpenCode loads the plugin by absolute path), apart from the working folder.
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

/// What a launch writes before OpenCode starts, under the conversation's folder.
pub(crate) struct Written {
    pub(crate) plugin: PathBuf,
    pub(crate) guidance: PathBuf,
    pub(crate) skills: Option<PathBuf>,
}

/// Where a launch writes the plugin, the guidance and the skills.
pub(crate) fn folder(plan: &LaunchPlan) -> PathBuf {
    plan.folder.join("opencode")
}

/// Appends `value` to the array `config[key]`, starting one when there is none.
fn append(config: &mut Value, key: &str, value: Value) {
    match config[key].as_array_mut() {
        Some(values) => values.push(value),
        None => config[key] = json!([value]),
    }
}

/// The config OpenCode layers over the person's own files: whatever the daemon's own
/// `OPENCODE_CONFIG_CONTENT` (`theirs`) says, with Tend's plugin, its guidance among the
/// instructions and its skills after theirs, and the route's model.
pub(crate) fn config(plan: &LaunchPlan, written: &Written, theirs: Option<&str>) -> Result<Value, LaunchRefusal> {
    let mut config = match theirs.map(serde_json::from_str::<Value>) {
        None => json!({}),
        Some(Ok(theirs @ Value::Object(_))) => theirs,
        Some(_) => return Err(LaunchRefusal::Invalid(format!("the daemon's {CONFIG_VARIABLE} is not a JSON object Tend can layer its own over"))),
    };
    append(&mut config, "plugin", json!(written.plugin));
    append(&mut config, "instructions", json!(written.guidance));
    if let Some(skills) = &written.skills {
        if !config["skills"].is_object() {
            config["skills"] = json!({});
        }
        append(&mut config["skills"], "paths", json!(skills));
    }
    if let Some(model) = &plan.route.model {
        config["model"] = json!(model.as_str());
    }
    if !plan.declared.is_empty() {
        let mut mcp: serde_json::Map<String, Value> = plan
            .declared
            .iter()
            .map(|(name, reach)| {
                let config = match reach {
                    Declared::Remote { url } => json!({ "type": "remote", "url": url }),
                    Declared::Stdio { command, args } => json!({ "type": "local", "command": std::iter::once(command).chain(args).collect::<Vec<_>>() }),
                };
                (name.clone(), config)
            })
            .collect();
        mcp.extend(config["mcp"].as_object().cloned().unwrap_or_default());
        config["mcp"] = Value::Object(mcp);
    }
    Ok(config)
}

/// The arguments of a launch: none but the protocol.
pub(crate) fn args() -> Vec<String> {
    vec!["acp".to_owned()]
}

/// What the launch adds to OpenCode's environment: its layered config, and the hook's environment,
/// which the plugin's hook inherits.
pub(crate) fn env(plan: &LaunchPlan, config: &Value) -> Vec<(String, String)> {
    let hook = plan.hook.iter().flat_map(|hook| &hook.env).map(|(key, value)| (key.clone(), value.clone()));
    hook.chain([(CONFIG_VARIABLE.to_owned(), config.to_string())]).collect()
}

/// The helper as ACP's one MCP server for the session, named `server`, its environment sent over
/// OpenCode's standard input, never an argument.
pub(crate) fn mcp_servers(mcp: &McpServer, server: &str) -> Value {
    let env: Vec<Value> = mcp.env.iter().map(|(name, value)| json!({ "name": name, "value": value })).collect();
    json!([{ "name": server, "command": mcp.command, "args": mcp.args, "env": env }])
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

/// The plugin's source for this helper's hook, skipping the tools of the server named `server`. It
/// names no secret: the hook inherits OpenCode's environment.
pub(crate) fn plugin(hook: &Hook, server: &str) -> String {
    let mut hook_args = hook.args.clone();
    hook_args.push(DOOR.to_owned());
    [
        ("__HOOK__", json!({ "command": hook.command, "args": hook_args })),
        ("__OWN_TOOLS__", json!(format!("{server}_"))),
        ("__GATE_SAYS__", json!(GATE_SAYS)),
        ("__PATIENCE_MS__", json!(PATIENCE_MS)),
    ]
    .iter()
    .fold(PLUGIN.to_owned(), |source, (mark, value)| source.replace(mark, &value.to_string()))
}
