//! The Pi adapter of `Program`: `pi --mode rpc` speaking JSON lines on its standard input and
//! output, launched from the person's own Pi setup, which it reads and never writes. Tend's guidance
//! is appended to its system prompt; a small add-on the launch loads by absolute path names the
//! helper as its one MCP server (`tend`) and holds every other tool call on the helper's hook,
//! blocking on a refusal, a failure or its own timer. Skills go into the conversation's folder.

pub mod catalog;
mod input;
mod launch;
mod live;
mod translate;

use std::path::PathBuf;

use futures::FutureExt;
use tend_programs::calls::{self, CallKind, OwnCall, Reading};
use tend_programs::home;
use tend_programs::{
    BoxFuture, Capabilities, LaunchPlan, LaunchRefusal, Launched, Program, ProgramEvent, ProgramName, Resume, ResumeToken, Running, Skill, World,
};
use tend_world::{Bytes, Command};

use crate::launch::{Prepared, TOOLS_AT};

/// The program on the daemon's `PATH`, as the person installed it.
pub(crate) const EXECUTABLE: &str = "pi";

pub struct Pi {
    world: World,
    homes: PathBuf,
}

/// Pi, on `w`'s environment, files, ids and processes, its account homes inside `homes`.
pub fn program(w: World, homes: PathBuf) -> Pi {
    Pi { world: w, homes }
}

impl Pi {
    async fn write(&self, path: PathBuf, body: String) -> Result<PathBuf, LaunchRefusal> {
        let written = self.world.files.write_atomic(&path, Bytes::from(body)).await;
        written.map_err(|error| LaunchRefusal::Missing(format!("Pi's launch could not write {}: {error}", path.display())))?;
        Ok(path)
    }

    /// Clears the conversation's folder, writes the add-on and the skills into it, and names the
    /// session.
    async fn prepare(&self, plan: &LaunchPlan) -> Result<Prepared, LaunchRefusal> {
        let hook = launch::hook_of(plan)?;
        let cleared = self.world.files.remove(&plan.folder).await;
        cleared.map_err(|error| LaunchRefusal::Missing(format!("the conversation's folder {} could not be cleared: {error}", plan.folder.display())))?;
        let folder = launch::folder(plan);
        let extension = self.write(folder.join("tend.ts"), launch::add_on(&plan.mcp, hook, &plan.declared)).await?;
        let mut skills = Vec::new();
        for Skill { name, body } in &plan.skills {
            let skill = folder.join("skills").join(name.as_str());
            self.write(skill.join("SKILL.md"), body.clone()).await?;
            skills.push(skill);
        }
        let session = match &plan.resume {
            Some(Resume::Continue(token)) => token.0.clone(),
            Some(Resume::Fork(_)) | None => self.world.ids.mint().as_str().to_owned(),
        };
        let home = home::prepare(&launch::HOME, &plan.route.credential, &self.homes, &self.world).await?.as_ref().map(home::Home::env);
        Ok(Prepared { extension, skills, session, home })
    }

    /// Pi in the plan's working folder, on the daemon's environment with the plan's over it; only the
    /// plan names a key tag.
    fn command(&self, plan: &LaunchPlan, prepared: &Prepared) -> Command {
        let mut env = self.world.env.vars();
        env.remove(launch::TAG_VARIABLE);
        env.extend(launch::env(plan));
        env.extend(prepared.home.clone());
        let env = env.into_iter().collect();
        Command { program: EXECUTABLE.into(), args: launch::args(plan, prepared), cwd: plan.cwd.clone(), env, stdin: Bytes::new() }
    }
}

impl Program for Pi {
    fn home(&self) -> Option<&'static tend_programs::home::HomeKind> {
        Some(&launch::HOME)
    }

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
            let piped = self.world.processes.pipe(self.command(&plan, &prepared)).await;
            let piped = piped.map_err(|fault| LaunchRefusal::Missing(format!("Pi would not start: {fault:?}")))?;
            let launched = Launched { guidance: plan.guidance.render(TOOLS_AT), tools_at: TOOLS_AT.to_owned(), mcp: plan.mcp, hook: plan.hook };
            let opening = vec![ProgramEvent::Launched(launched), ProgramEvent::Resumable(ResumeToken(prepared.session))];
            Ok(Box::new(live::Live::start(opening, piped)) as Box<dyn Running>)
        }
        .boxed()
    }

    fn models(&self, cwd: PathBuf) -> BoxFuture<'_, Result<Vec<tend_programs::ModelId>, String>> {
        catalog::models(&self.world, cwd).boxed()
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        translate::translate(message)
    }

    fn own_call(&self, tool: &str, input: &serde_json::Value) -> Option<OwnCall> {
        Some(calls::read(CALLS, tool, input))
    }
}

/// How Pi's own tools read for the gate, as its extension names them.
const CALLS: &[(&str, Reading)] = &[
    ("bash", Reading::Shell { field: "command" }),
    ("edit", Reading::Call { kind: CallKind::Edit, field: "path", absent: None }),
    ("write", Reading::Call { kind: CallKind::Edit, field: "path", absent: None }),
    ("read", Reading::Call { kind: CallKind::Read, field: "path", absent: None }),
    ("grep", Reading::Call { kind: CallKind::Read, field: "path", absent: Some(".") }),
    ("find", Reading::Call { kind: CallKind::Read, field: "path", absent: Some(".") }),
    ("ls", Reading::Call { kind: CallKind::Read, field: "path", absent: Some(".") }),
];

#[cfg(test)]
mod tests;
