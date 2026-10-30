//! The Claude Code adapter of `Program`: `claude -p` speaking `stream-json` on its standard input and
//! output, launched from the person's own Claude Code setup, which it reads and never writes.
//! Tend's guidance is appended to its system prompt; the helper is its one MCP server (`tend`) and,
//! in exec form with `onFailure: "block"`, its one `PreToolUse` hook, which passes over Tend's own
//! tools. Skills go into the conversation's folder as a plugin the launch names.

mod launch;
mod live;
mod translate;

use std::path::PathBuf;

use futures::FutureExt;
use tend_programs::{BoxFuture, Capabilities, LaunchPlan, LaunchRefusal, Launched, Program, ProgramEvent, ProgramName, Running, Skill, World};
use tend_world::{Bytes, Command, Exit};

use crate::launch::TOOLS_AT;
use crate::translate::SERVER;

/// The program on the daemon's `PATH`, as the person installed it.
const EXECUTABLE: &str = "claude";

pub struct ClaudeCode {
    world: World,
}

/// Claude Code, on `w`'s environment, files and processes.
pub fn program(w: World) -> ClaudeCode {
    ClaudeCode { world: w }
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
        let skills = plan.skills.iter().map(|Skill { name, body }| (folder.join("skills").join(name).join("SKILL.md"), body.clone()));
        for (path, body) in std::iter::once(manifest).chain(skills) {
            let written = self.world.files.write_atomic(&path, Bytes::from(body)).await;
            written.map_err(|error| LaunchRefusal::Missing(format!("the skills could not be written to {}: {error}", path.display())))?;
        }
        Ok(Some(folder))
    }

    /// Claude Code in the plan's working folder, on the daemon's environment with the plan's over it.
    fn command(&self, plan: &LaunchPlan, args: Vec<String>) -> Command {
        let inherited = launch::INHERITED.iter().filter_map(|key| self.world.env.var(key).map(|value| ((*key).to_owned(), value)));
        let env = inherited.chain(launch::env(plan)).collect();
        Command { program: EXECUTABLE.into(), args, cwd: plan.cwd.clone(), env, stdin: Bytes::new() }
    }

    /// What `claude --version` printed.
    async fn version(&self, plan: &LaunchPlan) -> Result<String, LaunchRefusal> {
        let printed = self.world.processes.run(self.command(plan, vec!["--version".to_owned()])).await;
        if let Exit::NotStarted(why) = printed.exit {
            return Err(LaunchRefusal::Missing(format!("Claude Code is not installed where the daemon finds it: {why}")));
        }
        Ok(String::from_utf8_lossy(&printed.stdout).into_owned())
    }
}

impl Program for ClaudeCode {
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
            launch::args(&plan, None)?;
            launch::gate(&self.version(&plan).await?)?;
            launch::tend_is_free(&self.world.processes.run(self.command(&plan, ["mcp", "get", SERVER].map(str::to_owned).to_vec())).await)?;
            let plugins = self.plugin(&plan).await?;
            let args = launch::args(&plan, plugins.as_deref())?;
            let piped = self.world.processes.pipe(self.command(&plan, args)).await;
            let piped = piped.map_err(|fault| LaunchRefusal::Missing(format!("Claude Code would not start: {fault:?}")))?;
            let launched = Launched { guidance: plan.guidance.render(TOOLS_AT), tools_at: TOOLS_AT.to_owned(), mcp: plan.mcp, hook: plan.hook };
            Ok(Box::new(live::Live::start(launched, piped)) as Box<dyn Running>)
        }
        .boxed()
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        translate::translate(message)
    }
}

#[cfg(test)]
mod tests;
