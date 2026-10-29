//! The Claude Code adapter of `Program`: `claude -p` speaking `stream-json` on its standard input
//! and output, launched from the person's own Claude Code setup, which it reads and never writes.
//! Tend's guidance is appended to its system prompt; the helper is its one MCP server (`tend`) and,
//! in exec form with `onFailure: "block"`, its one `PreToolUse` hook, which passes over Tend's own
//! tools. Skills go into the conversation's folder as a plugin the launch names.

mod launch;
mod live;
mod translate;

use std::path::{Path, PathBuf};
use std::process::Stdio;

use futures::FutureExt;
use tend_programs::{BoxFuture, Capabilities, LaunchPlan, LaunchRefusal, Launched, Program, ProgramEvent, ProgramName, Running, Skill, World};
use tend_world::Bytes;

use crate::launch::TOOLS_AT;

/// The program on the daemon's `PATH`, as the person installed it.
const EXECUTABLE: &str = "claude";

pub struct ClaudeCode {
    world: World,
}

/// Claude Code, on `w`'s files.
pub fn program(w: World) -> ClaudeCode {
    ClaudeCode { world: w }
}

impl ClaudeCode {
    /// Writes the skills as a plugin in the conversation's folder, and answers that folder.
    async fn plugin(&self, plan: &LaunchPlan) -> Result<Option<PathBuf>, LaunchRefusal> {
        if plan.skills.is_empty() {
            return Ok(None);
        }
        // shortcut: the plan names no folder of the conversation's own, so the plugin goes under its working folder; a contract request asks C6 for one.
        let folder = plan.cwd.join(".tend").join("claude-code");
        let manifest = (folder.join(".claude-plugin/plugin.json"), r#"{"name":"tend"}"#.to_owned());
        let skills = plan.skills.iter().map(|Skill { name, body }| (folder.join("skills").join(name).join("SKILL.md"), body.clone()));
        for (path, body) in std::iter::once(manifest).chain(skills) {
            let written = self.world.files.write_atomic(&path, Bytes::from(body)).await;
            written.map_err(|error| LaunchRefusal::Missing(format!("the skills could not be written to {}: {error}", path.display())))?;
        }
        Ok(Some(folder))
    }
}

/// What `claude --version` printed.
async fn version(cwd: &Path) -> Result<String, LaunchRefusal> {
    let printed = tokio::process::Command::new(EXECUTABLE).arg("--version").current_dir(cwd).output().await;
    let printed = printed.map_err(|error| LaunchRefusal::Missing(format!("Claude Code is not installed where the daemon finds it: {error}")))?;
    Ok(String::from_utf8_lossy(&printed.stdout).into_owned())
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
            launch::gate(&version(&plan.cwd).await?)?;
            let plugins = self.plugin(&plan).await?;
            let args = launch::args(&plan, plugins.as_deref())?;
            let mut child = tokio::process::Command::new(EXECUTABLE)
                .args(args)
                .current_dir(&plan.cwd)
                .envs(launch::env(&plan))
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .kill_on_drop(true)
                .spawn()
                .map_err(|error| LaunchRefusal::Missing(format!("Claude Code would not start: {error}")))?;
            let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else {
                return Err(LaunchRefusal::Missing("Claude Code started without its pipes".to_owned()));
            };
            let launched = Launched { guidance: plan.guidance.render(TOOLS_AT), tools_at: TOOLS_AT.to_owned(), mcp: plan.mcp, hook: plan.hook };
            let ended = async move { child.wait().await.ok().and_then(|status| status.code()) }.boxed();
            Ok(Box::new(live::Live::start(launched, input, output, ended)) as Box<dyn Running>)
        }
        .boxed()
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        translate::translate(message)
    }
}

#[cfg(test)]
mod tests;
