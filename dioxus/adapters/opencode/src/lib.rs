//! The OpenCode adapter of `Program`: `opencode acp` speaking the Agent Client Protocol on its
//! standard input and output, launched from the person's own OpenCode setup, which it reads and
//! never writes. Tend's config is layered over it through `OPENCODE_CONFIG_CONTENT`: its guidance
//! among the instructions, its skills, and a small plugin by absolute path that holds every call but
//! Tend's own on the helper's hook, rejecting on a refusal, a failure or its own timer (spike 7). The
//! helper is the session's one MCP server (`tend`).

mod launch;
mod live;
mod translate;

use std::path::PathBuf;
use std::process::Stdio;

use futures::FutureExt;
use tend_programs::{BoxFuture, Capabilities, LaunchPlan, LaunchRefusal, Launched, Program, ProgramEvent, ProgramName, Resume, Running, Skill, World};
use tend_world::Bytes;

use crate::launch::{TOOLS_AT, Written};
use crate::live::{Live, Opening};

/// The program on the daemon's `PATH`, as the person installed it.
const EXECUTABLE: &str = "opencode";

pub struct OpenCode {
    world: World,
}

/// OpenCode, on `w`'s files.
pub fn program(w: World) -> OpenCode {
    OpenCode { world: w }
}

impl OpenCode {
    async fn write(&self, path: PathBuf, body: String) -> Result<PathBuf, LaunchRefusal> {
        let written = self.world.files.write_atomic(&path, Bytes::from(body)).await;
        written.map_err(|error| LaunchRefusal::Missing(format!("OpenCode's launch could not write {}: {error}", path.display())))?;
        Ok(path)
    }

    /// Writes the plugin, the guidance and the skills into the conversation's folder.
    async fn prepare(&self, plan: &LaunchPlan) -> Result<Written, LaunchRefusal> {
        let hook = launch::hook_of(plan)?;
        let folder = launch::folder(&plan.cwd);
        let plugin = self.write(folder.join("tend.ts"), launch::plugin(hook)).await?;
        let guidance = self.write(folder.join("tend.md"), plan.guidance.render(TOOLS_AT)).await?;
        let skills = folder.join("skills");
        for Skill { name, body } in &plan.skills {
            self.write(skills.join(name).join("SKILL.md"), body.clone()).await?;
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
            let written = self.prepare(&plan).await?;
            let mut child = tokio::process::Command::new(EXECUTABLE)
                .args(launch::args())
                .current_dir(&plan.cwd)
                .envs(launch::env(&plan, &written))
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .kill_on_drop(true)
                .spawn()
                .map_err(|error| LaunchRefusal::Missing(format!("OpenCode would not start: {error}")))?;
            let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else {
                return Err(LaunchRefusal::Missing("OpenCode started without its pipes".to_owned()));
            };
            let resume = match &plan.resume {
                Some(Resume::Continue(token)) => Some(token.0.clone()),
                _ => None,
            };
            let opening = Opening {
                launched: ProgramEvent::Launched(Launched {
                    guidance: plan.guidance.render(TOOLS_AT),
                    tools_at: TOOLS_AT.to_owned(),
                    mcp: plan.mcp.clone(),
                    hook: plan.hook.clone(),
                }),
                cwd: plan.cwd.display().to_string(),
                mcp_servers: launch::mcp_servers(&plan.mcp),
                resume,
            };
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
