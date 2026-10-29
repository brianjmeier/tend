//! The Codex adapter of `Program`: `codex app-server` speaking JSON-RPC on its standard input and
//! output, launched from the person's own Codex setup, which it reads and never writes. Tend's
//! guidance follows the person's own developer instructions on the thread it opens; the helper is
//! its one MCP server (`tend`), named in `-c` overrides. Codex has no blocking hook: it is gated
//! through its own approval asks (`approval_policy = "untrusted"`), and it never lists its tools
//! again, so its caller relaunches it when they change (spike 7).

mod launch;
mod live;
mod translate;

use std::process::Stdio;

use futures::FutureExt;
use tend_programs::{BoxFuture, Capabilities, LaunchPlan, LaunchRefusal, Launched, Program, ProgramEvent, ProgramName, Running, Skill, World};
use tend_world::Bytes;

use crate::launch::TOOLS_AT;
use crate::live::{Live, Opening};

/// The program on the daemon's `PATH`, as the person installed it.
const EXECUTABLE: &str = "codex";

pub struct Codex {
    world: World,
}

/// Codex, on `w`'s files.
pub fn program(w: World) -> Codex {
    Codex { world: w }
}

impl Codex {
    /// Writes the skills into the conversation's folder, and answers that folder.
    async fn skills(&self, plan: &LaunchPlan) -> Result<Option<String>, LaunchRefusal> {
        if plan.skills.is_empty() {
            return Ok(None);
        }
        let folder = launch::skills_folder(&plan.cwd);
        for Skill { name, body } in &plan.skills {
            let path = folder.join(name).join("SKILL.md");
            let written = self.world.files.write_atomic(&path, Bytes::from(body.clone())).await;
            written.map_err(|error| LaunchRefusal::Missing(format!("the skills could not be written to {}: {error}", path.display())))?;
        }
        Ok(Some(folder.display().to_string()))
    }
}

impl Program for Codex {
    fn name(&self) -> ProgramName {
        ProgramName::parse("codex").unwrap_or_else(|_| unreachable!("a literal that passes the id grammar"))
    }

    /// Spike 7 at 0.16x: no blocking hook, its own approval asks, a steer into the running turn, and
    /// no second listing of its tools.
    fn can(&self) -> Capabilities {
        Capabilities { steer: true, queue: false, follow_up: false, own_approval_asks: true, blocking_hook: false, tools_list_changed: false, fork: false }
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async move {
            if let Some(refusal) = launch::refused(&plan) {
                return Err(refusal);
            }
            let skills = self.skills(&plan).await?;
            let mut child = tokio::process::Command::new(EXECUTABLE)
                .args(launch::args(&plan))
                .current_dir(&plan.cwd)
                .envs(launch::env(&plan))
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .kill_on_drop(true)
                .spawn()
                .map_err(|error| LaunchRefusal::Missing(format!("Codex would not start: {error}")))?;
            let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else {
                return Err(LaunchRefusal::Missing("Codex started without its pipes".to_owned()));
            };
            let launched = Launched { guidance: plan.guidance.render(TOOLS_AT), tools_at: TOOLS_AT.to_owned(), mcp: plan.mcp.clone(), hook: None };
            let opening = Opening { launched: ProgramEvent::Launched(launched), skills, plan };
            let ended = async move { child.wait().await.ok().and_then(|status| status.code()) }.boxed();
            Ok(Box::new(Live::open(opening, input, output, ended).await?) as Box<dyn Running>)
        }
        .boxed()
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        translate::translate(message)
    }
}

#[cfg(test)]
mod tests;
