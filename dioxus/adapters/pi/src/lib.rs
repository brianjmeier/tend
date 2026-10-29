//! The Pi adapter of `Program`: `pi --mode rpc` speaking JSON lines on its standard input and
//! output, launched from the person's own Pi setup, which it reads and never writes. Tend's guidance
//! is appended to its system prompt; a small add-on the launch loads by absolute path names the
//! helper as its one MCP server (`tend`) and holds every other tool call on the helper's hook,
//! blocking on a refusal, a failure or its own timer. Skills go into the conversation's folder.

mod launch;
mod live;
mod translate;

use std::path::PathBuf;
use std::process::Stdio;

use futures::FutureExt;
use tend_programs::{
    BoxFuture, Capabilities, LaunchPlan, LaunchRefusal, Launched, Program, ProgramEvent, ProgramName, Resume, ResumeToken, Running, Skill, World,
};
use tend_world::Bytes;

use crate::launch::{Prepared, TOOLS_AT};

/// The program on the daemon's `PATH`, as the person installed it.
const EXECUTABLE: &str = "pi";

pub struct Pi {
    world: World,
}

/// Pi, on `w`'s files and ids.
pub fn program(w: World) -> Pi {
    Pi { world: w }
}

impl Pi {
    async fn write(&self, path: PathBuf, body: String) -> Result<PathBuf, LaunchRefusal> {
        let written = self.world.files.write_atomic(&path, Bytes::from(body)).await;
        written.map_err(|error| LaunchRefusal::Missing(format!("Pi's launch could not write {}: {error}", path.display())))?;
        Ok(path)
    }

    /// Writes the add-on and the skills into the conversation's folder, and names the session.
    async fn prepare(&self, plan: &LaunchPlan) -> Result<Prepared, LaunchRefusal> {
        let hook = launch::hook_of(plan)?;
        let folder = launch::folder(&plan.cwd);
        let extension = self.write(folder.join("tend.ts"), launch::add_on(&plan.mcp, hook)).await?;
        let mut skills = Vec::new();
        for Skill { name, body } in &plan.skills {
            let skill = folder.join("skills").join(name);
            self.write(skill.join("SKILL.md"), body.clone()).await?;
            skills.push(skill);
        }
        let session = match &plan.resume {
            Some(Resume::Continue(token)) => token.0.clone(),
            Some(Resume::Fork(_)) | None => self.world.ids.mint().as_str().to_owned(),
        };
        Ok(Prepared { extension, skills, session })
    }
}

impl Program for Pi {
    fn name(&self) -> ProgramName {
        ProgramName::parse("pi").unwrap_or_else(|_| unreachable!("a literal that passes the id grammar"))
    }

    /// Spike 7 at Pi 1.0: an add-on's `tool_call` handler holds every call until it answers and
    /// blocks when it fails, MCP tools are listed again when a server's list changes, words steer
    /// a running turn or follow it, and a session forks into a new one.
    fn can(&self) -> Capabilities {
        Capabilities { steer: true, queue: false, follow_up: true, own_approval_asks: false, blocking_hook: true, tools_list_changed: true, fork: true }
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async move {
            let prepared = self.prepare(&plan).await?;
            let mut child = tokio::process::Command::new(EXECUTABLE)
                .args(launch::args(&plan, &prepared))
                .current_dir(&plan.cwd)
                .envs(launch::env(&plan))
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .kill_on_drop(true)
                .spawn()
                .map_err(|error| LaunchRefusal::Missing(format!("Pi would not start: {error}")))?;
            let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else {
                return Err(LaunchRefusal::Missing("Pi started without its pipes".to_owned()));
            };
            let launched = Launched { guidance: plan.guidance.render(TOOLS_AT), tools_at: TOOLS_AT.to_owned(), mcp: plan.mcp, hook: plan.hook };
            let opening = vec![ProgramEvent::Launched(launched), ProgramEvent::Resumable(ResumeToken(prepared.session))];
            let ended = async move { child.wait().await.ok().and_then(|status| status.code()) }.boxed();
            Ok(Box::new(live::Live::start(opening, input, output, ended)) as Box<dyn Running>)
        }
        .boxed()
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        translate::translate(message)
    }
}

#[cfg(test)]
mod tests;
