//! R2, the daemon's composition root: the one place that lists programs, tools and scarves and
//! wires the modules on them. `compose` is what the binary runs and what C9's harness calls with
//! fakes; modules never wire each other.
//!
//! Wired so far, the tracer slice: D2 serves the wire and the MCP endpoint, D3 runs every tool
//! call (admitted and judged by the `Admit` and `Judge` it is handed), D5 holds each conversation,
//! and the helper (D8) is handed to every launch by absolute path.

mod sessions;
pub mod tracer;

use std::path::PathBuf;
use std::sync::Arc;

use futures::FutureExt;
use futures::future::BoxFuture;
use serde_json::Value;
use tend_programs::Program;
use tend_repo::Repo;
use tend_runtime::{Ports, RuleTable, Runtime, ToolTable};
use tend_sdk::{Admit, Answer, Caller, Judge, Listed, McpTools, Scarf, SessionId, ToolId, ToolListing, Toolset, Verb, Verbs};
use tend_serve::{BuildId, ServeFault, Server};
use tend_wire::r#gen::{permissions, sessions as wire};
use tend_wire::next::{GardenId, Refusal, RefusalKind, ScarfId};
use tend_world::{Files, Install, MachineId, World};
use tokio::task::JoinHandle;

use crate::sessions::Sessions;

/// What a daemon is composed on besides its world and install: the binary hands the real ones
/// (and the tracer's stand-ins), C9's harness hands fakes.
pub struct Parts {
    pub build: BuildId,
    pub machine: MachineId,
    /// The program every session runs.
    /// shortcut: one program for every session, until P1-P4 land and D11 launches each on its route.
    pub program: Arc<dyn Program>,
    /// The helper inside the app bundle, by absolute path: every launch's MCP server and hook.
    pub helper: PathBuf,
    /// What every session wears and where it sits.
    /// shortcut: one scarf and garden for all, until D11 records each session's own.
    pub scarf: ScarfId,
    pub garden: GardenId,
    pub admit: Arc<dyn Admit>,
    pub judge: Arc<dyn Judge>,
    pub repo: Arc<dyn Repo>,
    pub toolsets: Vec<Toolset>,
    pub scarves: Vec<Scarf>,
    /// The scarf whose rules answer the gate's judge events; none while no scarf judges.
    pub judging: Option<ScarfId>,
}

#[derive(Debug, thiserror::Error)]
pub enum ComposeFault {
    #[error(transparent)]
    Serve(#[from] ServeFault),
    #[error("the daemon stopped serving: {0}")]
    Stopped(String),
    #[error("the rule table is refused: {}", .0.why)]
    Rules(Refusal),
    #[error("the app's credential: {0}")]
    Credential(std::io::Error),
}

/// Where the daemon on `install` keeps the credential the person's app sends: a file only the
/// person can read (`0600`), in a folder beside the socket only the person can open (`0700`). It is
/// minted fresh at each compose and removed when the daemon stops.
/// shortcut: any process of the person can still read it, until A6's connect hands the app its
/// credential when it starts the daemon and no file holds it.
pub fn app_credential(install: &Install) -> PathBuf {
    install.socket.with_file_name("credentials").join("app")
}

/// A composed daemon, serving on its install's socket. Dropping it stops serving; stopping it
/// through `run` also removes the app's credential.
pub struct Daemon {
    serving: JoinHandle<Result<(), ServeFault>>,
    files: Arc<dyn Files>,
    credential: PathBuf,
}

impl Daemon {
    /// Serves until the socket fails or `stop` resolves, then removes the app's credential.
    ///
    /// # Errors
    /// The socket's fault, the serving task's end, or a credential that cannot be removed.
    pub async fn run(mut self, stop: impl Future<Output = ()>) -> Result<(), ComposeFault> {
        let served = tokio::select! {
            served = &mut self.serving => match served {
                Ok(served) => served.map_err(ComposeFault::from),
                Err(error) => Err(ComposeFault::Stopped(error.to_string())),
            },
            () = stop => Ok(()),
        };
        self.serving.abort();
        let removed = self.files.remove(&self.credential).await.map_err(ComposeFault::Credential);
        served.and(removed)
    }
}

impl Drop for Daemon {
    fn drop(&mut self) {
        self.serving.abort();
    }
}

/// Composes a daemon on `w` and `install` and starts serving on the install's socket; it answers
/// once the socket takes connections.
///
/// # Errors
/// The app's credential cannot be written, or the socket cannot be bound.
pub async fn compose(w: World, install: Install, parts: Parts) -> Result<Daemon, ComposeFault> {
    let app = w.ids.mint().to_string();
    let credential = app_credential(&install);
    w.files.write_private(&credential, app.clone().into()).await.map_err(ComposeFault::Credential)?;
    let files = w.files.clone();
    let tools = tools_of(&parts.toolsets);
    let sessions = Sessions::new(w.clone(), &install, &parts);
    let ports = Ports { admit: parts.admit, judge: parts.judge, sessions: sessions.clone(), repo: parts.repo, verbs: Arc::new(Unwired) };
    let rules = RuleTable::new(parts.scarves, parts.judging).map_err(ComposeFault::Rules)?;
    let runtime = Runtime::new(w, ToolTable::new(parts.toolsets), rules, ports);

    let mut server = Server::new(parts.build, app, sessions.clone());
    server.stream(sessions.board());
    server.mcp(Arc::new(SessionTools { runtime, tools, sessions: sessions.clone() }));
    let s = sessions.clone();
    server.handle::<wire::Spawn>(move |input| {
        let s = s.clone();
        async move { s.spawn(input).await }
    });
    let s = sessions.clone();
    server.handle::<wire::Prompt>(move |input| {
        let s = s.clone();
        async move { s.prompt(input).await }
    });
    let s = sessions.clone();
    server.handle::<wire::Recall>(move |input| {
        let s = s.clone();
        async move { s.recall(input).await }
    });
    let s = sessions.clone();
    server.handle::<wire::Transcript>(move |input| futures::future::ready(s.transcript(&input)));
    server.handle_as::<permissions::Judge>(|_, _| futures::future::ready(Err(unwired("the gate behind an agent's hook waits on D28"))));

    let socket = install.socket.clone();
    let mut serving = async move { server.serve(&socket).await }.boxed();
    // The first poll binds the socket, so a socket the daemon cannot take fails the compose.
    match (&mut serving).now_or_never() {
        Some(Err(fault)) => return Err(fault.into()),
        Some(Ok(())) => return Err(ComposeFault::Stopped("the server ended as it started".to_owned())),
        None => {}
    }
    Ok(Daemon { serving: tokio::spawn(serving), files, credential })
}

fn unwired(what: &str) -> Refusal {
    Refusal { kind: RefusalKind::Unreachable, why: format!("not wired yet: {what}") }
}

fn tools_of(toolsets: &[Toolset]) -> ToolListing {
    ToolListing { tools: toolsets.iter().flat_map(|set| set.tools.iter()).map(|tool| Listed { id: tool.id(), input: tool.input() }).collect() }
}

/// The MCP endpoint's tools: each call goes to D3 as the calling session wears now.
struct SessionTools {
    runtime: Runtime,
    /// shortcut: every session lists every tool, until D19's listing names what each scarf picks.
    tools: ToolListing,
    sessions: Arc<Sessions>,
}

impl McpTools for SessionTools {
    fn list(&self, _caller: &SessionId) -> ToolListing {
        self.tools.clone()
    }

    fn call(&self, caller: &SessionId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        let caller: Option<Caller> = self.sessions.caller(caller);
        let tool = tool.clone();
        async move {
            match caller {
                Some(caller) => self.runtime.call(caller, &tool, input).await,
                None => Answer::Refused(Refusal { kind: RefusalKind::Gone, why: "no session here speaks for that credential".to_owned() }),
            }
        }
        .boxed()
    }
}

/// The verbs no module owns yet: hand-offs (D20), starts (D11), asks and their withdrawals (D27),
/// mail (D26), draws (D21) and monitors (D23).
struct Unwired;

impl Verbs for Unwired {
    fn act<'a>(&'a self, _caller: &'a Caller, verb: Verb) -> BoxFuture<'a, Answer> {
        let owner = match verb {
            Verb::HandOff { .. } => "a hand-off waits on D20",
            Verb::Start { .. } => "a start waits on D11",
            Verb::Ask(_) => "an ask waits on D27",
            Verb::Withdraw { .. } => "a withdrawal waits on D27",
            Verb::Mail { .. } => "a mail waits on D26",
            Verb::Draw { .. } => "a draw waits on D21",
            Verb::Monitor(_) => "a monitor waits on D23",
        };
        futures::future::ready(Answer::Refused(unwired(owner))).boxed()
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use tend_programs::{Capabilities, FakeProgram};
    use tend_repo::FakeRepo;

    use super::*;

    #[tokio::test]
    async fn each_start_writes_a_fresh_app_credential_and_a_stop_removes_it() {
        let dir = tempfile::tempdir().unwrap();
        let fake = World::fake();
        let install = Install::under(dir.path());
        let compose_once = || {
            let program = FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), fake.world.clone());
            let parts =
                tracer::parts("test", MachineId::parse("mac").unwrap(), Arc::new(program), PathBuf::from("/helper"), Arc::new(FakeRepo::default())).unwrap();
            compose(fake.world.clone(), install.clone(), parts)
        };
        let credential = app_credential(&install);

        let first = compose_once().await.unwrap();
        let minted = fake.world.files.read(&credential).await.unwrap();
        first.run(async {}).await.unwrap();
        assert_eq!(fake.world.files.read(&credential).await.unwrap_err().kind(), std::io::ErrorKind::NotFound, "a stopped daemon left its credential");

        std::fs::remove_file(&install.socket).unwrap();
        let second = compose_once().await.unwrap();
        assert_ne!(fake.world.files.read(&credential).await.unwrap(), minted, "a start reused the last start's credential");
        drop(second);
    }
}
