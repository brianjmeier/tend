//! R2, the daemon's composition root: the one place that lists programs, tools and scarves and
//! wires the modules on them. `compose` is what the binary runs and what C9's harness calls with
//! fakes; modules never wire each other.
//!
//! Wired so far: D1 is the state writer the daemon holds while it runs, D2 serves the wire and the
//! MCP endpoint, D3 runs every tool call, admitted by D19 and judged by D28 (which asks D3's
//! checker), D4 is the scarf book D19 lists and admits from, D5 holds each conversation, the
//! helper (D8) is handed to every launch by absolute path, D10's far end serves the links other
//! machines open to this one, D16 keeps the `Links` every reader of another machine gets and serves
//! this machine's memory floor, D17 serves `gateway.*` and `devices.*`, D23 runs the monitors a
//! session adds, D26 takes every mail a tool or rule sends and the home mail other machines forward,
//! D27 keeps the asks a tool or rule raises and serves this machine's open ones to the others, and
//! `catalog` lists every compiled toolset and scarf.

mod catalog;
mod far;
mod sessions;
pub mod tracer;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock, Weak};

use futures::FutureExt;
use futures::future::BoxFuture;
use serde_json::Value;
use tend_admission::Admission;
use tend_asks::Asks;
use tend_gate::Gate;
use tend_link::FarEnds;
use tend_machines::Machines;
use tend_mail::{Mail, Message};
use tend_monitors::Monitors;
use tend_phone::{DeviceId, Gateway};
use tend_programs::Program;
use tend_registry::{Clash, Registry};
use tend_repo::Repo;
use tend_runtime::{Ports, RuleTable, Runtime, ToolTable};
use tend_sdk::{
    Answer, Caller, Checker, Done, GatedCall, Hand, McpTools, MonitorId, MonitorSpec, Roster, Scarf, SessionId, SessionLookup, Told, ToolId, ToolListing,
    Toolset, Verb, Verbs, Verdict, Words,
};
use tend_serve::{BuildId, ServeFault, Server};
use tend_state::{OpenRefusal, Writer};
use tend_wire::r#gen::types::{DevicesRevokeInput, GatewayConfigureInput, MemoryMachinesAnswer, MemoryMachinesAnswerHostsItem};
use tend_wire::r#gen::{devices, gateway, memory, permissions, sessions as wire};
use tend_wire::next::{Condition, GardenId, Refusal, RefusalKind, ScarfId, closest};
use tend_world::{Files, Install, MachineId, World};
use tokio::sync::{mpsc, watch};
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
    pub repo: Arc<dyn Repo>,
    pub toolsets: Vec<Toolset>,
    pub scarves: Vec<Scarf>,
    /// The scarf whose rules answer the gate's judge events; none while no scarf judges.
    pub judging: Option<ScarfId>,
    /// Takes every lane another machine's link opens to this one (P7's `ends`, or C7's
    /// `FakePipe::serve`). Run once the daemon holds the install and serves, so a daemon refused
    /// the install never takes the running one's lanes.
    pub far: TakeLanes,
}

/// What takes the lanes other machines open to this one.
pub type TakeLanes = Box<dyn FnOnce() -> std::io::Result<FarEnds> + Send>;

#[derive(Debug, thiserror::Error)]
pub enum ComposeFault {
    #[error(transparent)]
    Serve(#[from] ServeFault),
    #[error("the daemon stopped serving: {0}")]
    Stopped(String),
    #[error("the rule table is refused: {}", .0.why)]
    Rules(Refusal),
    #[error("the compiled tools and scarves clash: {0}")]
    Registry(#[from] Clash),
    #[error("the app's credential: {0}")]
    Credential(std::io::Error),
    #[error("the state document: {0}")]
    State(OpenRefusal),
    #[error("the lanes other machines open: {0}")]
    Lanes(std::io::Error),
}

/// Where the daemon on `install` keeps the credential the person's app sends: a file only the
/// person can read (`0600`), in a folder beside the socket only the person can open (`0700`). It is
/// minted fresh at each compose and removed when the daemon stops.
/// shortcut: any process of the person can still read it, until A6's connect hands the app its
/// credential when it starts the daemon and no file holds it.
pub fn app_credential(install: &Install) -> PathBuf {
    install.socket.with_file_name("credentials").join("app")
}

/// Where the daemon on `install` takes the lanes other machines' links open to it: a socket in a
/// folder only the person can open (`0700`), which the binary makes before it listens. The far
/// command (`tend-daemon link <lane>`) hands each lane's ssh connection over here.
pub fn link_socket(install: &Install) -> PathBuf {
    install.socket.with_file_name("link").join("lanes.sock")
}

/// A composed daemon, serving on its install's socket. Dropping it stops serving; stopping it
/// through `run` also removes the app's credential.
pub struct Daemon {
    serving: JoinHandle<Result<(), ServeFault>>,
    /// D10's far end: every lane another machine opened, let go of when this ends.
    far: JoinHandle<()>,
    files: Arc<dyn Files>,
    credential: PathBuf,
    /// The state document's one writer: its lock is the daemon's while it runs.
    /// shortcut: held, not read, until D11 and D13 keep their records through it.
    _state: Writer,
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
        self.far.abort();
        let removed = self.files.remove(&self.credential).await.map_err(ComposeFault::Credential);
        served.and(removed)
    }
}

impl Drop for Daemon {
    fn drop(&mut self) {
        self.serving.abort();
        self.far.abort();
    }
}

/// Composes a daemon on `w` and `install` and starts serving on the install's socket; it answers
/// once the socket takes connections.
///
/// # Errors
/// Another daemon holds the install's state document or it cannot be read, the app's credential
/// cannot be written, or the socket cannot be bound.
pub async fn compose(w: World, install: Install, parts: Parts) -> Result<Daemon, ComposeFault> {
    let (state, _doc) = Writer::open(&install.state_dir(), &w).await.map_err(ComposeFault::State)?;
    let app = w.ids.mint().to_string();
    let credential = app_credential(&install);
    w.files.write_private(&credential, app.clone().into()).await.map_err(ComposeFault::Credential)?;
    let files = w.files.clone();
    let book = Arc::new(Registry::new(parts.toolsets.clone(), parts.scarves.clone())?);
    let sessions = Sessions::new(w.clone(), &install, &parts);
    let roster = sessions.watch();
    let checker = Arc::new(RuntimeChecker::default());
    let gate = Gate::new(checker.clone(), roster.clone(), sessions.turn_events(), w.clone());
    let admit = Admission::new(roster.clone(), book.clone());
    let (links_to, links) = watch::channel(BTreeMap::new());
    // shortcut: nothing reads this machine's memory yet, so no start waits for memory and
    // `memory.machines` lists no host, until a card line names the reader that fills it.
    // shortcut: no machine is added, so every session mails as hosted here, until the person's
    // machines and their `Pipe`s (P7) reach R2.
    let machines = Arc::new(Machines::new(w.clone(), install.clone(), links_to, watch::channel(None).1));
    let mail = Arc::new(Mail::new(sessions.clone(), sessions.conversations(), links.clone(), w.clone()));
    // shortcut: no code Tendy runs yet (D24), so none raises an ask and an answer D27 hands a code
    // Tendy's rules goes nowhere, until R2 wires D24 and hands this receiver on as `Event::Answered`.
    let (tendies, _answered) = mpsc::unbounded_channel();
    let asks = Arc::new(Asks::new(sessions.clone(), sessions.conversations(), links, tendies, w.clone()));
    let tools = Arc::new(LateTools::default());
    let monitors = Arc::new(Monitors::new(sessions.clone(), tools.clone(), mail.clone(), w.clone()));
    // shortcut: no relay link or LAN door hands the gateway a phone's pipe yet (K9's open), so it
    // pairs and lists phones but no phone reaches `door`.
    let phones = Gateway::new(w.clone(), tend_phone::Daemon { socket: install.socket.clone(), app: app.clone() }, install.ports.gateway);
    let here = parts.machine.clone();
    let ports = Ports {
        admit: Arc::new(admit),
        judge: Arc::new(gate),
        sessions: sessions.clone(),
        repo: parts.repo,
        verbs: Arc::new(ComposedVerbs { mail: mail.clone(), asks: asks.clone(), monitors, w: w.clone() }),
        words: Arc::new(Untold),
    };
    let rules = RuleTable::new(parts.scarves, parts.judging).map_err(ComposeFault::Rules)?;
    let runtime = Runtime::new(w, ToolTable::new(parts.toolsets), rules, ports);
    let asked = runtime.checker();
    checker.0.get_or_init(|| Arc::downgrade(&asked));

    let mut server = Server::new(parts.build, app, sessions.clone());
    server.stream(sessions.board());
    let served = Arc::new(SessionTools { runtime, _asked: asked, book, roster, sessions: sessions.clone() });
    let late: Arc<dyn McpTools> = served.clone();
    tools.0.get_or_init(|| Arc::downgrade(&late));
    server.mcp(served);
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
    server.handle_as::<permissions::Judge>(|_, _| {
        futures::future::ready(Err(unwired("a program's own call reaches D28 once its port says how its door's calls read as gated calls (P1-P4)")))
    });
    serve_phones(&mut server, &phones);
    server.handle::<memory::Machines>(move |_| {
        let hosts = machines.memory().map(|memory| MemoryMachinesAnswerHostsItem { machine: here.to_string(), local: true, memory });
        futures::future::ready(Ok(MemoryMachinesAnswer { hosts: hosts.into_iter().collect(), unreachable: Vec::new() }))
    });

    let socket = install.socket.clone();
    let mut serving = async move { server.serve(&socket).await }.boxed();
    // The first poll binds the socket, so a socket the daemon cannot take fails the compose.
    match (&mut serving).now_or_never() {
        Some(Err(fault)) => return Err(fault.into()),
        Some(Ok(())) => return Err(ComposeFault::Stopped("the server ended as it started".to_owned())),
        None => {}
    }
    let ends = (parts.far)().map_err(ComposeFault::Lanes)?;
    // shortcut: the lanes are the home machine's, until D16 names the machine that starts this daemon.
    let home = MachineId::parse("home").map_err(|error| ComposeFault::Lanes(std::io::Error::other(error)))?;
    let far = tokio::spawn(tend_link::serve(ends, home, Arc::new(far::Forwarded { sessions, mail, asks })));
    Ok(Daemon { serving: tokio::spawn(serving), far, files, credential, _state: state })
}

/// D17's procedures, each answered with the gateway as it is after the press.
fn serve_phones(server: &mut Server, phones: &Gateway) {
    let g = phones.clone();
    server.handle::<devices::Pair>(move |_| futures::future::ready(Ok(g.show_code())));
    let g = phones.clone();
    server.handle::<devices::Revoke>(move |input: DevicesRevokeInput| {
        let g = g.clone();
        async move {
            match g.revoke(&DeviceId::new(input.id)).await {
                Answer::Refused(refusal) => Err(refusal),
                Answer::Done(_) | Answer::Queued(_) => Ok(g.status()),
            }
        }
    });
    let g = phones.clone();
    server.handle::<gateway::Status>(move |_| futures::future::ready(Ok(g.status())));
    let g = phones.clone();
    server.handle::<gateway::Configure>(move |input: GatewayConfigureInput| futures::future::ready(Ok(g.configure(input.enabled))));
    let g = phones.clone();
    server.handle::<gateway::Rekey>(move |_| futures::future::ready(Ok(g.rekey())));
}

fn unwired(what: &str) -> Refusal {
    Refusal { kind: RefusalKind::Unreachable, why: format!("not wired yet: {what}") }
}

/// D3's checker, which D28 asks. The gate is built before the runtime it judges for, so the
/// runtime's checker is set once the runtime is, and held weakly: the runtime holds the gate.
#[derive(Default)]
struct RuntimeChecker(OnceLock<Weak<dyn Checker>>);

impl Checker for RuntimeChecker {
    fn check(&self, call: GatedCall) -> BoxFuture<'_, Verdict> {
        match self.0.get().and_then(Weak::upgrade) {
            Some(checker) => async move { checker.check(call).await }.boxed(),
            None => futures::future::ready(Verdict::Unavailable { why: "the runtime is not serving".to_owned() }).boxed(),
        }
    }
}

/// The MCP endpoint's tools, which D23 runs each monitor's check through. The monitors are built
/// before the runtime whose verbs they serve, so the tools are set once the endpoint's are, and held
/// weakly: the endpoint holds the runtime, which holds the monitors.
#[derive(Default)]
struct LateTools(OnceLock<Weak<dyn McpTools>>);

impl McpTools for LateTools {
    fn list(&self, caller: &SessionId) -> ToolListing {
        self.0.get().and_then(Weak::upgrade).map(|tools| tools.list(caller)).unwrap_or_default()
    }

    fn call(&self, caller: &SessionId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        match self.0.get().and_then(Weak::upgrade) {
            Some(tools) => {
                let (caller, tool) = (caller.clone(), tool.clone());
                async move { tools.call(&caller, &tool, input).await }.boxed()
            }
            None => futures::future::ready(Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "the daemon's tools are not serving".to_owned() }))
                .boxed(),
        }
    }
}

/// The MCP endpoint's tools: D19 lists what the calling session's scarf picks now, and each call
/// goes to D3 as the calling session wears now.
struct SessionTools {
    runtime: Runtime,
    /// The checker the gate asks, alive while the runtime serves.
    _asked: Arc<dyn Checker>,
    book: Arc<Registry>,
    roster: watch::Receiver<Arc<Roster>>,
    sessions: Arc<Sessions>,
}

impl McpTools for SessionTools {
    fn list(&self, caller: &SessionId) -> ToolListing {
        let roster = self.roster.borrow().clone();
        tend_admission::listing(caller, &roster, self.book.as_ref())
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

/// Each verb handed to the module that owns it, as the caller's hand: mail to D26, asks and their
/// withdrawals to D27, and a session's monitors added, listed and removed to D23. The rest wait on
/// their owners: hand-offs (D20), starts and ends (D11) and draws (D21).
struct ComposedVerbs {
    mail: Arc<Mail>,
    asks: Arc<Asks>,
    monitors: Arc<Monitors>,
    w: World,
}

impl ComposedVerbs {
    /// Raises `ask` as the caller's own under an id minted here, whatever id and asker it names.
    fn ask(&self, caller: &Caller, mut ask: tend_sdk::Ask) -> Answer {
        ask.id = match tend_sdk::AskId::parse(format!("ask-{}", self.w.ids.mint())) {
            Ok(id) => id,
            Err(error) => return Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: format!("no ask id could be minted: {error}") }),
        };
        match self.asks.raise(&caller.who, ask) {
            Ok(id) => Answer::Queued(Condition { waits_for: format!("the person to answer {id}") }),
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    async fn monitor(&self, caller: &Caller, m: MonitorSpec) -> Answer {
        let owner = match &caller.who {
            Hand::Session(owner) => owner,
            Hand::Tendy(_) => return Answer::Refused(unwired("a code Tendy's monitor waits on D24")),
            Hand::Person | Hand::Tend | Hand::Machine(_) => {
                return Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "only a Tendy owns a monitor".to_owned() });
            }
        };
        match self.monitors.add(owner, m).await {
            Ok(monitor) => Answer::Done(Done::new("monitor", monitor.as_str())),
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// Removes `monitor` when it is the caller's own; another's, or one that never ran, is unknown,
    /// naming the closest of the caller's own.
    fn unmonitor(&self, caller: &Caller, monitor: &MonitorId) -> Answer {
        let own = self.monitors(caller);
        if !own.iter().any(|(id, _)| id == monitor) {
            let closest = closest(monitor.as_str(), own.iter().map(|(id, _)| id.as_str()));
            return Answer::Refused(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no monitor of yours is called {monitor}") });
        }
        self.monitors.remove(monitor);
        Answer::Done(Done::new("removed", monitor.as_str()))
    }
}

impl Verbs for ComposedVerbs {
    fn act<'a>(&'a self, caller: &'a Caller, verb: Verb) -> BoxFuture<'a, Answer> {
        let owner = match verb {
            Verb::Mail { to, body } => return self.mail.send(caller.who.clone(), to, Message::new(body)).boxed(),
            Verb::Ask(ask) => return futures::future::ready(self.ask(caller, ask)).boxed(),
            Verb::Withdraw { ask, why } => return futures::future::ready(self.asks.withdraw(&ask, why, &caller.who)).boxed(),
            Verb::Monitor(m) => return self.monitor(caller, m).boxed(),
            Verb::Unmonitor { monitor } => return futures::future::ready(self.unmonitor(caller, &monitor)).boxed(),
            Verb::HandOff { .. } => "a hand-off waits on D20",
            Verb::Start { .. } => "a start waits on D11",
            Verb::End { .. } => "an end waits on D11",
            Verb::Draw { .. } => "a draw waits on D21",
        };
        futures::future::ready(Answer::Refused(unwired(owner))).boxed()
    }

    /// A session's monitors that still run; a code Tendy owns none until D24.
    fn monitors(&self, caller: &Caller) -> Vec<(MonitorId, MonitorSpec)> {
        match &caller.who {
            Hand::Session(owner) => self.monitors.list(owner),
            Hand::Tendy(_) | Hand::Person | Hand::Tend | Hand::Machine(_) => Vec::new(),
        }
    }
}

/// What a session was told: the brief its record keeps (D11) and the person's lines in its
/// conversation (D5), which R2 does not compose yet.
struct Untold;

impl Words for Untold {
    fn told(&self, _session: &SessionId) -> BoxFuture<'_, Result<Told, Refusal>> {
        futures::future::ready(Err(unwired("what a session was told waits on D11 and D5"))).boxed()
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use tend_programs::{Capabilities, FakeProgram};
    use tend_repo::FakeRepo;

    use super::*;

    fn parts(w: &World, far: TakeLanes) -> Parts {
        let program = FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), w.clone());
        tracer::parts("test", MachineId::parse("mac").unwrap(), Arc::new(program), PathBuf::from("/helper"), Arc::new(FakeRepo::default()), far).unwrap()
    }

    fn no_lanes() -> TakeLanes {
        Box::new(|| Ok(Box::pin(futures::stream::empty())))
    }

    #[tokio::test]
    async fn each_start_writes_a_fresh_app_credential_and_a_stop_removes_it() {
        let dir = tempfile::tempdir().unwrap();
        let fake = World::fake();
        let install = Install::under(dir.path());
        let compose_once = || compose(fake.world.clone(), install.clone(), parts(&fake.world, no_lanes()));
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

    #[tokio::test]
    async fn a_second_daemon_on_a_running_install_is_refused_and_leaves_the_first_ones_credential() {
        let dir = tempfile::tempdir().unwrap();
        let fake = World::fake();
        let install = Install::under(dir.path());
        let compose_once = |far: TakeLanes| compose(fake.world.clone(), install.clone(), parts(&fake.world, far));
        let credential = app_credential(&install);

        let first = compose_once(no_lanes()).await.unwrap();
        let minted = fake.world.files.read(&credential).await.unwrap();
        let took: TakeLanes = Box::new(|| panic!("a daemon refused the install took the running one's lanes"));
        let refused = compose_once(took).await.err().expect("a second daemon composed on a running install");
        assert!(matches!(refused, ComposeFault::State(OpenRefusal::Held { .. })), "refused as {refused}, not as the state writer's holder");
        assert_eq!(fake.world.files.read(&credential).await.unwrap(), minted, "the refused daemon replaced the running one's credential");

        first.run(async {}).await.unwrap();
        std::fs::remove_file(&install.socket).unwrap();
        let after = compose_once(no_lanes()).await.expect("a stopped daemon still holds the state writer");
        drop(after);
    }

    /// R2's verbs over the sessions it holds, on the fake world.
    struct Composed {
        _dir: tempfile::TempDir,
        fake: tend_world::FakeWorld,
        parts: Parts,
        sessions: Arc<Sessions>,
        verbs: ComposedVerbs,
    }

    impl Composed {
        fn new() -> Composed {
            let dir = tempfile::tempdir().unwrap();
            let fake = World::fake();
            let parts = parts(&fake.world, no_lanes());
            let sessions = Sessions::new(fake.world.clone(), &Install::under(dir.path()), &parts);
            let links: tend_link::Links = watch::channel(BTreeMap::new()).1;
            let w = fake.world.clone();
            let mail = Arc::new(Mail::new(sessions.clone(), sessions.conversations(), links.clone(), w.clone()));
            let asks = Arc::new(Asks::new(sessions.clone(), sessions.conversations(), links, mpsc::unbounded_channel().0, w.clone()));
            let monitors = Arc::new(Monitors::new(sessions.clone(), Arc::new(LateTools::default()), mail.clone(), w.clone()));
            Composed { _dir: dir, fake, parts, sessions, verbs: ComposedVerbs { mail, asks, monitors, w } }
        }

        fn caller(&self, who: Hand) -> Caller {
            Caller { who, scarf: self.parts.scarf.clone(), garden: self.parts.garden.clone() }
        }

        async fn spawn(&self, name: &str) -> SessionId {
            let conversation = tend_wire::r#gen::types::SessionsSpawnInputConversation {
                prompt: None,
                program: Some("claude-code".to_owned()),
                cwd: None,
                env: None,
                skills: None,
                model: None,
                thinking_level: None,
                account: None,
                keep_alive: true,
            };
            let input = tend_wire::r#gen::types::SessionsSpawnInput {
                station_id: "builder".to_owned(),
                display_name: name.to_owned(),
                subtitle: None,
                refs: None,
                launch: None,
                conversation: Some(conversation),
                resting: None,
                link: None,
                parent: None,
                unlisted: None,
            };
            SessionId::parse(self.sessions.spawn(input).await.unwrap().id).unwrap()
        }

        fn ask(&self, id: &str, from: &SessionId) -> tend_sdk::Ask {
            let now = tend_world::Clock::wall(&self.fake.clock);
            let option = |label: &str| tend_sdk::wire::AskOption { label: label.to_owned(), consequence: "nothing else".to_owned(), lean: false, whole: None };
            tend_sdk::Ask {
                id: tend_sdk::AskId::parse(id).unwrap(),
                from: tend_sdk::Asker::Session(from.clone()),
                context: "choosing when refunds go out".to_owned(),
                questions: vec![tend_sdk::wire::Question {
                    question: "Should refunds go out nightly?".to_owned(),
                    options: vec![option("Nightly"), option("Hourly")],
                }],
                wait: tend_sdk::wire::Wait::Blocks,
                raised_at: now,
                answer_by: now.checked_add(std::time::Duration::from_secs(3600)).unwrap(),
            }
        }
    }

    fn refused_as(answer: &Answer) -> Option<&RefusalKind> {
        match answer {
            Answer::Refused(refusal) => Some(&refusal.kind),
            Answer::Done(_) | Answer::Queued(_) => None,
        }
    }

    #[tokio::test]
    async fn a_tool_or_rule_mailing_an_address_no_session_holds_hears_d26_refuse_it_as_unknown() {
        let r2 = Composed::new();
        let caller = r2.caller(Hand::Session(SessionId::parse("sender").unwrap()));

        let mailed = r2.verbs.act(&caller, Verb::Mail { to: SessionId::parse("nobody").unwrap(), body: "the webhook is ready".to_owned() }).await;

        assert!(matches!(refused_as(&mailed), Some(RefusalKind::Unknown { .. })), "a mail reached no mail owner: {mailed:?}");
    }

    #[tokio::test]
    async fn an_ask_a_tool_or_rule_raises_reaches_d27_waits_on_the_person_and_only_its_asker_withdraws_it() {
        let r2 = Composed::new();
        let asker = r2.spawn("asker").await;
        let ask = r2.ask("ask-refunds", &asker);
        let (mine, other) = (r2.caller(Hand::Session(asker.clone())), r2.caller(Hand::Session(SessionId::parse("bystander").unwrap())));

        let raised = r2.verbs.act(&mine, Verb::Ask(ask.clone())).await;
        let open: Vec<_> = r2.verbs.asks.here().into_iter().map(|open| (open.id, open.from)).collect();
        let id = open[0].0.clone();
        let theirs = r2.verbs.act(&other, Verb::Withdraw { ask: id.clone(), why: "not needed".to_owned() }).await;
        let withdrawn = r2.verbs.act(&mine, Verb::Withdraw { ask: id.clone(), why: "the person said nightly in chat".to_owned() }).await;

        assert!(
            matches!(&raised, Answer::Queued(waits) if waits.waits_for.contains(id.as_str())),
            "an ask raised does not wait on the person, naming its id: {raised:?}"
        );
        assert_eq!(open, vec![(id.clone(), tend_sdk::Asker::Session(asker.clone()))], "D27 does not hold the raised ask as its caller's");
        assert_eq!(refused_as(&theirs), Some(&RefusalKind::Denied), "another hand withdrew the ask: {theirs:?}");
        assert!(matches!(withdrawn, Answer::Done(_)), "its asker could not withdraw it: {withdrawn:?}");
        assert!(r2.verbs.asks.here().is_empty(), "a withdrawn ask is still open");
    }

    // traces: D27 keep "the daemon mints the ask's id, so no session raises a question in another's name or takes over an id already held"
    #[tokio::test]
    async fn an_ask_r2_raises_is_its_callers_under_an_id_the_daemon_mints_whatever_the_ask_names() {
        let r2 = Composed::new();
        let (asker, other) = (r2.spawn("asker").await, r2.spawn("other").await);
        let (mine, theirs) = (r2.caller(Hand::Session(asker.clone())), r2.caller(Hand::Session(other.clone())));
        r2.verbs.act(&mine, Verb::Ask(r2.ask("ask-refunds", &asker))).await;
        let held = r2.verbs.asks.here()[0].id.clone();

        r2.verbs.act(&theirs, Verb::Ask(tend_sdk::Ask { id: held.clone(), ..r2.ask("ask-refunds", &asker) })).await;

        let open: Vec<_> = r2.verbs.asks.here().into_iter().map(|open| (open.id, open.from)).collect();
        assert_ne!(held.as_str(), "ask-refunds", "the id the ask named was kept");
        assert_eq!(open.len(), 2, "{open:?}");
        assert_eq!(open.iter().find(|(id, _)| *id == held).map(|(_, from)| from.clone()), Some(tend_sdk::Asker::Session(asker)), "the held id was taken over");
        assert!(open.iter().any(|(id, from)| *id != held && *from == tend_sdk::Asker::Session(other.clone())), "the other's ask is not its own: {open:?}");
    }

    #[tokio::test]
    async fn a_sessions_monitor_reaches_d23_is_listed_as_its_own_and_only_it_removes_it() {
        let r2 = Composed::new();
        let (owner, other) = (r2.spawn("owner").await, r2.spawn("other").await);
        let (mine, theirs) = (r2.caller(Hand::Session(owner.clone())), r2.caller(Hand::Session(other)));
        let spec = MonitorSpec {
            when: tend_sdk::When::Every(std::time::Duration::from_mins(5)),
            then: tend_sdk::Then::Wake { to: owner.clone(), body: "check the queue".to_owned() },
        };

        let added = r2.verbs.act(&mine, Verb::Monitor(spec.clone())).await;
        let listed = r2.verbs.monitors(&mine);
        let monitor = listed.first().map(|(id, _)| id.clone()).unwrap();
        let by_other = r2.verbs.act(&theirs, Verb::Unmonitor { monitor: monitor.clone() }).await;
        let removed = r2.verbs.act(&mine, Verb::Unmonitor { monitor: monitor.clone() }).await;

        assert!(
            matches!(&added, Answer::Done(done) if done.fields().get("monitor") == Some(&Value::from(monitor.as_str()))),
            "the add did not answer the monitor: {added:?}"
        );
        assert_eq!(listed, vec![(monitor.clone(), spec)], "the owner's monitors are not the one it added");
        assert!(r2.verbs.monitors(&theirs).is_empty(), "another session lists the owner's monitor");
        assert!(matches!(refused_as(&by_other), Some(RefusalKind::Unknown { .. })), "another session removed the owner's monitor: {by_other:?}");
        assert!(matches!(removed, Answer::Done(_)), "the owner could not remove its monitor: {removed:?}");
        assert!(r2.verbs.monitors(&mine).is_empty(), "a removed monitor is still listed");
    }

    #[tokio::test]
    async fn a_monitor_whose_owner_no_session_is_refused_and_a_code_tendys_waits_on_d24() {
        let r2 = Composed::new();
        let woken = r2.spawn("woken").await;
        let spec =
            MonitorSpec { when: tend_sdk::When::Every(std::time::Duration::from_mins(5)), then: tend_sdk::Then::Wake { to: woken, body: "check".to_owned() } };

        let ghost = r2.verbs.act(&r2.caller(Hand::Session(SessionId::parse("ghost").unwrap())), Verb::Monitor(spec.clone())).await;
        let tendy = r2.verbs.act(&r2.caller(Hand::Tendy(tend_sdk::TendyId::parse("upkeep").unwrap())), Verb::Monitor(spec.clone())).await;
        let person = r2.verbs.act(&r2.caller(Hand::Person), Verb::Monitor(spec)).await;

        assert!(matches!(refused_as(&ghost), Some(RefusalKind::Unknown { .. })), "a monitor was added for a session no roster holds: {ghost:?}");
        assert_eq!(refused_as(&tendy), Some(&RefusalKind::Unreachable), "a code Tendy's monitor did not wait on D24: {tendy:?}");
        assert_eq!(refused_as(&person), Some(&RefusalKind::Denied), "the person owns a monitor: {person:?}");
    }
}
