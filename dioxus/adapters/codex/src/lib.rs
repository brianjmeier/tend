//! The Codex adapter of `Program`: `codex app-server` speaking JSON-RPC on its standard input and
//! output, launched from the person's own Codex setup, which it reads and never writes. Tend's
//! guidance follows the person's own developer instructions on the thread it opens; the helper is
//! its one MCP server (`tend`), named in `-c` overrides. Codex has no blocking hook: it is gated
//! through its own approval asks (`approval_policy = "on-request"`), each answered by the plan's
//! hook, and it never lists its tools again, so its caller relaunches it when they change
//! (spike 7).

mod catalog;
mod input;
mod launch;
mod live;
mod translate;

use std::path::PathBuf;

use futures::FutureExt;
use tend_programs::calls::{self, CallKind, OwnCall, Reading};
use tend_programs::home;
use tend_programs::{BoxFuture, Capabilities, LaunchPlan, LaunchRefusal, Launched, Program, ProgramEvent, ProgramName, Running, Skill, World};
use tend_world::Bytes;

use crate::launch::TOOLS_AT;
use crate::live::{Live, Opening, command};

/// The program on the daemon's `PATH`, as the person installed it.
const EXECUTABLE: &str = "codex";

pub struct Codex {
    world: World,
    homes: PathBuf,
}

/// Codex, on `w`'s clock, environment, files and processes.
pub fn program(w: World, homes: PathBuf) -> Codex {
    Codex { world: w, homes }
}

impl Codex {
    /// Clears the conversation's folder, writes the skills into it, and answers their folder.
    async fn skills(&self, plan: &LaunchPlan) -> Result<Option<String>, LaunchRefusal> {
        let cleared = self.world.files.remove(&plan.folder).await;
        cleared.map_err(|error| LaunchRefusal::Missing(format!("the conversation's folder {} could not be cleared: {error}", plan.folder.display())))?;
        if plan.skills.is_empty() {
            return Ok(None);
        }
        let folder = launch::skills_folder(plan);
        for Skill { name, body } in &plan.skills {
            let path = folder.join(name.as_str()).join("SKILL.md");
            let written = self.world.files.write_atomic(&path, Bytes::from(body.clone())).await;
            written.map_err(|error| LaunchRefusal::Missing(format!("the skills could not be written to {}: {error}", path.display())))?;
        }
        Ok(Some(folder.display().to_string()))
    }
}

impl Program for Codex {
    fn home(&self) -> Option<&'static tend_programs::home::HomeKind> {
        Some(&launch::HOME)
    }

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
            let home = home::prepare(&launch::HOME, &plan.route.credential, &self.homes, &self.world).await?;
            let mut env = launch::env(&plan);
            env.extend(home.as_ref().map(home::Home::env));
            let started = command(&self.world, EXECUTABLE, launch::args(&plan), &plan.cwd, env);
            let piped = self.world.processes.pipe(started).await;
            let piped = piped.map_err(|fault| LaunchRefusal::Missing(format!("Codex would not start: {fault:?}")))?;
            let launched = Launched { guidance: plan.guidance.render(TOOLS_AT), tools_at: TOOLS_AT.to_owned(), mcp: plan.mcp.clone(), hook: plan.hook.clone() };
            let opening = Opening { launched: ProgramEvent::Launched(launched), skills, plan };
            Ok(Box::new(Live::open(opening, piped, self.world.clone()).await?) as Box<dyn Running>)
        }
        .boxed()
    }

    fn models(&self, cwd: PathBuf) -> BoxFuture<'_, Result<Vec<tend_programs::ModelId>, String>> {
        catalog::models(&self.world, cwd).boxed()
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        translate::translate(message)
    }

    /// Codex's asks as `live` hands them to the hook: a command as `shell`, and a file change as
    /// `apply_patch`, an edit of its path when it changes one file, else judged whole.
    fn own_call(&self, tool: &str, input: &serde_json::Value) -> Option<OwnCall> {
        let one = match input["changes"].as_array().map(Vec::as_slice) {
            Some([change]) => change["path"].as_str(),
            _ => None,
        };
        Some(match (tool, one) {
            ("apply_patch", Some(path)) => OwnCall::Tool { kind: CallKind::Edit, subject: Some(path.to_owned()) },
            _ => calls::read(&[("shell", Reading::Shell { field: "command" })], tool, input),
        })
    }
}

#[cfg(test)]
mod tests;
