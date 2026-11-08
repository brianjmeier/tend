//! The OpenCode adapter of `Program`: `opencode acp` speaking the Agent Client Protocol on its
//! standard input and output, launched from the person's own OpenCode setup, which it reads and
//! never writes. Tend's config is layered over it through `OPENCODE_CONFIG_CONTENT`: its guidance
//! among the instructions, its skills, and a small plugin by absolute path that holds every call but
//! Tend's own on the helper's hook, rejecting on a refusal, a failure or its own timer (spike 7). The
//! helper is the session's one MCP server, named `tend_<token>` afresh each launch.

mod catalog;
mod input;
mod launch;
mod live;
mod translate;

use std::path::PathBuf;

use futures::FutureExt;
use serde_json::Value;
use tend_programs::calls::{self, CallKind, OwnCall, Reading};
use tend_programs::{BoxFuture, Capabilities, LaunchPlan, LaunchRefusal, Launched, Program, ProgramEvent, ProgramName, Resume, Running, Skill, World};
use tend_world::{Bytes, Command};

use crate::launch::{CONFIG_VARIABLE, Written};
use crate::live::{Live, Opening};

/// The program on the daemon's `PATH`, as the person installed it.
const EXECUTABLE: &str = "opencode";

pub struct OpenCode {
    world: World,
}

/// OpenCode, on `w`'s environment, files and processes.
pub fn program(w: World) -> OpenCode {
    OpenCode { world: w }
}

impl OpenCode {
    /// The config this launch layers over the person's own, over any the daemon's environment
    /// already layers.
    fn config(&self, plan: &LaunchPlan, written: &Written) -> Result<Value, LaunchRefusal> {
        launch::config(plan, written, self.world.env.var(CONFIG_VARIABLE).as_deref())
    }

    /// OpenCode in the plan's working folder, on the daemon's environment with the launch's over it.
    fn command(&self, plan: &LaunchPlan, config: &Value) -> Command {
        let mut env = self.world.env.vars();
        env.extend(launch::env(plan, config));
        let env = env.into_iter().collect();
        Command { program: EXECUTABLE.into(), args: launch::args(), cwd: plan.cwd.clone(), env, stdin: Bytes::new() }
    }

    async fn write(&self, path: PathBuf, body: String) -> Result<PathBuf, LaunchRefusal> {
        let written = self.world.files.write_atomic(&path, Bytes::from(body)).await;
        written.map_err(|error| LaunchRefusal::Missing(format!("OpenCode's launch could not write {}: {error}", path.display())))?;
        Ok(path)
    }

    /// Clears the conversation's folder and writes the plugin, the guidance and the skills into it,
    /// for Tend's server named `server`.
    async fn prepare(&self, plan: &LaunchPlan, server: &str) -> Result<Written, LaunchRefusal> {
        let hook = launch::hook_of(plan)?;
        let cleared = self.world.files.remove(&plan.folder).await;
        cleared.map_err(|error| LaunchRefusal::Missing(format!("the conversation's folder {} could not be cleared: {error}", plan.folder.display())))?;
        let folder = launch::folder(plan);
        let plugin = self.write(folder.join("tend.ts"), launch::plugin(hook, server)).await?;
        let guidance = self.write(folder.join("tend.md"), plan.guidance.render(&launch::tools_at(server))).await?;
        let skills = folder.join("skills");
        for Skill { name, body } in &plan.skills {
            self.write(skills.join(name.as_str()).join("SKILL.md"), body.clone()).await?;
        }
        Ok(Written { plugin, guidance, skills: (!plan.skills.is_empty()).then_some(skills) })
    }
}

impl Program for OpenCode {
    fn name(&self) -> ProgramName {
        ProgramName::parse("opencode").unwrap_or_else(|_| unreachable!("a literal that passes the id grammar"))
    }

    /// Spike 7 at 2.0: a plugin's `tool.execute.before` holds every call until it answers and
    /// rejects it when it throws, and MCP tools are listed again when a server's list changes. ACP
    /// takes a prompt between turns only.
    fn can(&self) -> Capabilities {
        Capabilities { steer: false, queue: false, follow_up: false, own_approval_asks: false, blocking_hook: true, tools_list_changed: true, fork: false }
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async move {
            if let Some(Resume::Fork(_)) = &plan.resume {
                return Err(LaunchRefusal::Invalid("OpenCode does not fork a conversation here".to_owned()));
            }
            let server = launch::server(self.world.random.as_ref());
            let written = self.prepare(&plan, &server).await?;
            let config = self.config(&plan, &written)?;
            let piped = self.world.processes.pipe(self.command(&plan, &config)).await;
            let piped = piped.map_err(|fault| LaunchRefusal::Missing(format!("OpenCode would not start: {fault:?}")))?;
            let resume = match &plan.resume {
                Some(Resume::Continue(token)) => Some(token.0.clone()),
                _ => None,
            };
            let opening = Opening {
                launched: ProgramEvent::Launched(Launched {
                    guidance: plan.guidance.render(&launch::tools_at(&server)),
                    tools_at: launch::tools_at(&server),
                    mcp: plan.mcp.clone(),
                    hook: plan.hook.clone(),
                }),
                cwd: plan.cwd.display().to_string(),
                mcp_servers: launch::mcp_servers(&plan.mcp, &server),
                resume,
            };
            Ok(Box::new(Live::open(opening, piped).await?) as Box<dyn Running>)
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

/// How OpenCode's own tools read for the gate, as its plugin names them.
const CALLS: &[(&str, Reading)] = &[
    ("bash", Reading::Shell { field: "command" }),
    ("edit", Reading::Call { kind: CallKind::Edit, field: "filePath", absent: None }),
    ("write", Reading::Call { kind: CallKind::Edit, field: "filePath", absent: None }),
    ("read", Reading::Call { kind: CallKind::Read, field: "filePath", absent: None }),
    ("grep", Reading::Call { kind: CallKind::Read, field: "path", absent: Some(".") }),
    ("glob", Reading::Call { kind: CallKind::Read, field: "path", absent: Some(".") }),
    ("list", Reading::Call { kind: CallKind::Read, field: "path", absent: Some(".") }),
    ("webfetch", Reading::Call { kind: CallKind::Web, field: "url", absent: None }),
];

#[cfg(test)]
mod tests;
