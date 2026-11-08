//! The Claude Code adapter of `Program`: `claude -p` speaking `stream-json` on its standard input and
//! output, launched from the person's own Claude Code setup, which it reads and never writes.
//! Tend's guidance is appended to its system prompt; the helper is its one MCP server, named
//! `tend_<token>` afresh each launch, and, in exec form with `onFailure: "block"`, its one
//! `PreToolUse` hook, which passes over exactly that server's tools. Skills go into the
//! conversation's folder as a plugin the launch names.

mod catalog;
mod input;
mod launch;
mod live;
mod translate;

use std::path::PathBuf;

use futures::FutureExt;
use serde_json::{Map, Value, json};
use tend_programs::calls::{self, CallKind, OwnCall, Reading};
use tend_programs::home;
use tend_programs::{BoxFuture, Capabilities, LaunchPlan, LaunchRefusal, Launched, Program, ProgramEvent, ProgramName, Running, Skill, World};
use tend_world::{Bytes, Command, Exit};

/// The program on the daemon's `PATH`, as the person installed it.
const EXECUTABLE: &str = "claude";
/// Claude Code's state file: in its home when the home variable names one, else beside it in the
/// person's home folder.
const STATE: &str = ".claude.json";

pub struct ClaudeCode {
    world: World,
    homes: PathBuf,
}

/// Claude Code, on `w`'s environment, files and processes, its account homes inside `homes`.
pub fn program(w: World, homes: PathBuf) -> ClaudeCode {
    ClaudeCode { world: w, homes }
}

impl ClaudeCode {
    /// Clears the conversation's folder, writes the skills into it as a plugin, and answers the
    /// plugin's folder.
    async fn plugin(&self, plan: &LaunchPlan) -> Result<Option<PathBuf>, LaunchRefusal> {
        let cleared = self.world.files.remove(&plan.folder).await;
        cleared.map_err(|error| LaunchRefusal::Missing(format!("the conversation's folder {} could not be cleared: {error}", plan.folder.display())))?;
        if plan.skills.is_empty() {
            return Ok(None);
        }
        let folder = plan.folder.join("claude-code");
        let manifest = (folder.join(".claude-plugin/plugin.json"), r#"{"name":"tend"}"#.to_owned());
        let skills = plan.skills.iter().map(|Skill { name, body }| (folder.join("skills").join(name.as_str()).join("SKILL.md"), body.clone()));
        for (path, body) in std::iter::once(manifest).chain(skills) {
            let written = self.world.files.write_atomic(&path, Bytes::from(body)).await;
            written.map_err(|error| LaunchRefusal::Missing(format!("the skills could not be written to {}: {error}", path.display())))?;
        }
        Ok(Some(folder))
    }

    /// The account home the plan's credential names, made ready, with the person's MCP servers
    /// merged into its own state over the account's: the variable that points Claude Code at it.
    async fn home(&self, plan: &LaunchPlan) -> Result<Option<(String, String)>, LaunchRefusal> {
        let Some(home) = home::prepare(&launch::HOME, &plan.route.credential, &self.homes, &self.world).await? else { return Ok(None) };
        let primary = if home.named { home.primary.join(STATE) } else { home.primary.with_file_name(STATE) };
        let read = |bytes: Bytes| serde_json::from_slice::<Map<String, Value>>(&bytes).ok();
        let servers = self.world.files.read(&primary).await.ok().and_then(read).and_then(|mut state| state.remove("mcpServers"));
        if let Some(Value::Object(servers)) = servers {
            let own = home.path.join(STATE);
            let mut state = self.world.files.read(&own).await.ok().and_then(read).unwrap_or_default();
            let before = state.clone();
            if let Value::Object(merged) = state.entry("mcpServers").or_insert_with(|| json!({})) {
                merged.extend(servers);
            }
            if state != before {
                let written = self.world.files.write_private(&own, Bytes::from(Value::Object(state).to_string())).await;
                written.map_err(|error| LaunchRefusal::Missing(format!("the account home's {} could not be written: {error}", own.display())))?;
            }
        }
        Ok(Some(home.env()))
    }

    /// Claude Code in the plan's working folder, on the daemon's environment with the plan's over it,
    /// in the account home `home` names.
    fn command(&self, plan: &LaunchPlan, args: Vec<String>, home: Option<&(String, String)>) -> Command {
        let mut env = self.world.env.vars();
        env.extend(launch::env(plan));
        env.extend(home.cloned());
        let env = env.into_iter().collect();
        Command { program: EXECUTABLE.into(), args, cwd: plan.cwd.clone(), env, stdin: Bytes::new() }
    }

    /// What `claude --version` printed.
    async fn version(&self, plan: &LaunchPlan) -> Result<String, LaunchRefusal> {
        let printed = self.world.processes.run(self.command(plan, vec!["--version".to_owned()], None)).await;
        if let Exit::NotStarted(why) = printed.exit {
            return Err(LaunchRefusal::Missing(format!("Claude Code is not installed where the daemon finds it: {why}")));
        }
        Ok(String::from_utf8_lossy(&printed.stdout).into_owned())
    }
}

impl Program for ClaudeCode {
    fn home(&self) -> Option<&'static tend_programs::home::HomeKind> {
        Some(&launch::HOME)
    }

    fn name(&self) -> ProgramName {
        ProgramName::parse("claude-code").unwrap_or_else(|_| unreachable!("a literal that passes the id grammar"))
    }

    /// Spike 7 at 2.1.312: a fail-closed `PreToolUse` hook, tools listed again on `list_changed`,
    /// words steered into a running turn, and a fork of a resumed conversation.
    fn can(&self) -> Capabilities {
        Capabilities { steer: true, queue: false, follow_up: false, own_approval_asks: false, blocking_hook: true, tools_list_changed: true, fork: true }
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async move {
            let server = launch::server(self.world.random.as_ref());
            launch::args(&plan, &server, None)?;
            launch::gate(&self.version(&plan).await?)?;
            let plugins = self.plugin(&plan).await?;
            let home = self.home(&plan).await?;
            let args = launch::args(&plan, &server, plugins.as_deref())?;
            let piped = self.world.processes.pipe(self.command(&plan, args, home.as_ref())).await;
            let piped = piped.map_err(|fault| LaunchRefusal::Missing(format!("Claude Code would not start: {fault:?}")))?;
            let tools_at = launch::tools_at(&server);
            let launched = Launched { guidance: plan.guidance.render(&tools_at), tools_at, mcp: plan.mcp, hook: plan.hook };
            Ok(Box::new(live::Live::start(launched, piped)) as Box<dyn Running>)
        }
        .boxed()
    }

    fn models(&self, cwd: PathBuf) -> BoxFuture<'_, Result<Vec<tend_programs::ModelId>, String>> {
        catalog::models(&self.world, cwd).boxed()
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        translate::translate(message)
    }

    fn own_call(&self, tool: &str, input: &Value) -> Option<OwnCall> {
        Some(calls::read(CALLS, tool, input))
    }
}

/// How Claude Code's own tools read for the gate, as its `PreToolUse` hook names them.
const CALLS: &[(&str, Reading)] = &[
    ("Bash", Reading::Shell { field: "command" }),
    ("Edit", Reading::Call { kind: CallKind::Edit, field: "file_path", absent: None }),
    ("Write", Reading::Call { kind: CallKind::Edit, field: "file_path", absent: None }),
    ("MultiEdit", Reading::Call { kind: CallKind::Edit, field: "file_path", absent: None }),
    ("NotebookEdit", Reading::Call { kind: CallKind::Edit, field: "notebook_path", absent: None }),
    ("Read", Reading::Call { kind: CallKind::Read, field: "file_path", absent: None }),
    ("Grep", Reading::Call { kind: CallKind::Read, field: "path", absent: Some(".") }),
    ("Glob", Reading::Call { kind: CallKind::Read, field: "path", absent: Some(".") }),
    ("LS", Reading::Call { kind: CallKind::Read, field: "path", absent: Some(".") }),
    ("WebFetch", Reading::Call { kind: CallKind::Web, field: "url", absent: None }),
    ("WebSearch", Reading::Call { kind: CallKind::Web, field: "query", absent: None }),
];

#[cfg(test)]
mod tests;
