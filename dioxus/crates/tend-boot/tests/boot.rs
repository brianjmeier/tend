//! D32 over the real D11, D5 and D26 on C3's in-memory files and fake clock, D34's handover and
//! D2's server on real sockets in a temp folder, and C6's `FakeProgram` for every session's program.
//! A daemon that held the install before is the record it left: its sessions, in their states.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

mod support;

use futures::FutureExt;
use futures::future::BoxFuture;
use tempfile::TempDir;
use tend_boot::{BootFault, BootParts, Booted, CONTINUE, Health, Phases, Relaunch, Revival, Revived, boot};
use tend_handover::{OldDaemon, SocketClaim, WriterClaim, take_over};
use tend_link::Links;
use tend_mail::{Mail, Message};
use tend_models::{Account, Catalog, Catalogs, CredentialSetup, Ladder, LadderName, LadderRules, Models, Setup};
use tend_programs::{
    Capabilities, Credential, CredentialName, FakeProgram, FakeTurnEvents, Guidance, Hook, LaunchPlan, LaunchRefusal, McpServer, ModelId, Program, ProgramName,
    Route, Running, Step, TurnEvents,
};
use tend_repo::FakeRepo;
use tend_sdk::{Answer, Brief, Hand, SessionRef};
use tend_serve::{BuildId, Server, Speakers};
use tend_sessions::{EndReason, Event, Parts, SessionState, Sessions, SpawnSpec};
use tend_state::{OpenRefusal, Writer};
use tend_tendies::Tendies;
use tend_terminal::FakeTerminal;
use tend_turns::{Conversations, Launcher, Turns};
use tend_wire::next::{GardenId, RoleName, ScarfId, SessionId, TendyState};
use tend_worktrees::{Root, Worktrees};
use tend_world::{FakeWorld, MachineId, Script, World};
use tokio::sync::{oneshot, watch};

const HELPER: &str = "/opt/tend/helper";
const HOOK: &str = "/opt/tend/hook";
const STATE: &str = "/data/state";
const ROOT: &str = "/data/conversations";

fn route() -> Route {
    Route {
        program: ProgramName::parse("pi").unwrap(),
        credential: Credential::Tag(CredentialName::parse("first").unwrap()),
        model: Some(ModelId::parse("anthropic/sonnet").unwrap()),
        effort: None,
    }
}

fn coder() -> SpawnSpec {
    SpawnSpec {
        scarf: ScarfId::parse("coder").unwrap(),
        garden: GardenId::parse("home").unwrap(),
        by: Hand::Tend,
        program: None,
        credential: None,
        model: None,
        brief: Some(Brief::new("build it")),
        skills: Vec::new(),
    }
}

struct NoCatalog;

impl Catalogs for NoCatalog {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>> {
        async { Ok(Catalog::default()) }.boxed()
    }
}

struct Nobody;

impl Speakers for Nobody {
    fn speaker(&self, _credential: &str) -> Option<SessionId> {
        None
    }
}

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async { Err(LaunchRefusal::Missing("no switch in these tests".to_owned())) }.boxed()
    }
}

/// D11 over `writer`, as any daemon composes it.
async fn sessions(w: &World, writer: Arc<Writer>, turns: Arc<dyn TurnEvents>) -> Arc<Sessions> {
    let ladder = Ladder {
        name: LadderName::parse("main").unwrap(),
        rungs: vec![route()],
        rules: LadderRules { return_on_reset: true },
        on_refusal: None,
        serves: vec![ScarfId::parse("coder").unwrap()],
    };
    let setup =
        Setup { credentials: vec![CredentialSetup { account: Account::of(&route()), resets: Vec::new() }], ladders: vec![ladder], fences: BTreeMap::new() };
    let models = Models::open(w.clone(), PathBuf::from("/data/models.json"), setup, Arc::new(NoCatalog)).await.unwrap();
    Arc::new(Sessions::new(Parts {
        world: w.clone(),
        writer,
        machine: MachineId::parse("mac").unwrap(),
        worktrees: Arc::new(Worktrees::new(Arc::new(FakeRepo::default()), Root::parse(Path::new("/home/tend/worktrees")).unwrap())),
        models: Arc::new(models),
        terminal: Arc::new(FakeTerminal::default()),
        turns,
        launches: std::path::PathBuf::from("/data/launches"),
        never_idle: Default::default(),
        repositories: std::sync::Arc::new(|_: &tend_wire::next::ScarfId, _: &tend_wire::next::GardenId| Ok(None)),
    }))
}

/// One install: its state in memory, its sockets in a temp folder.
struct Install {
    _dir: TempDir,
    socket: PathBuf,
    fw: FakeWorld,
}

fn install() -> Install {
    let dir = tempfile::tempdir().unwrap();
    let fw = FakeWorld::new();
    fw.processes.script(HELPER, Script::Runs);
    fw.processes.script(HOOK, Script::Runs);
    Install { socket: dir.path().join("daemon.sock"), _dir: dir, fw }
}

impl Install {
    fn w(&self) -> World {
        self.fw.world.clone()
    }

    fn writer(&self) -> WriterClaim {
        WriterClaim::new(PathBuf::from(STATE), self.w())
    }

    fn socket(&self) -> SocketClaim {
        let server = Server::new(BuildId::from_static("build"), "app-credential".to_owned(), Arc::new(Nobody));
        SocketClaim::new(self.socket.clone(), server, World::real().files)
    }

    async fn writer_is_held(&self) -> bool {
        matches!(Writer::open(Path::new(STATE), &self.w()).await, Err(OpenRefusal::Held { .. }))
    }

    /// Sessions in `states`, as a daemon before this one left them.
    async fn earlier(&self, writer: Arc<Writer>, states: &[SessionState]) -> (Arc<Sessions>, Vec<SessionId>) {
        let sessions = sessions(&self.w(), writer, Arc::new(FakeTurnEvents::default())).await;
        let mut ids = Vec::new();
        for state in states {
            let id = sessions.spawn(coder()).await.unwrap();
            let path = match state {
                SessionState::Working => vec![Event::TurnStarted],
                SessionState::Stalled => vec![Event::TurnStarted, Event::Stalled { silent_for: std::time::Duration::from_mins(3) }],
                SessionState::HandedOff => vec![Event::HandedOff { to: RoleName::parse("reviewer").unwrap() }],
                _ => Vec::new(),
            };
            for event in path {
                let read = sessions.get(&SessionRef::from(&id)).unwrap().version;
                sessions.apply(&id, read, event).await.unwrap();
            }
            ids.push(id);
        }
        (sessions, ids)
    }

    /// A daemon that ended with its sessions in `states`.
    async fn ended_with(&self, states: &[SessionState]) -> Vec<SessionId> {
        let writer = Arc::new(self.writer().take().await.unwrap());
        self.earlier(writer, states).await.1
    }

    /// A daemon serving with its sessions in `states`, which lets go when a newcomer asks.
    async fn running_with(&self, states: &[SessionState]) -> (Vec<SessionId>, tokio::task::JoinHandle<()>) {
        let writer = Arc::new(self.writer().take().await.unwrap());
        let (sessions, ids) = self.earlier(writer.clone(), states).await;
        let (serving, standing) = self.socket().take().await.unwrap();
        let exited = tokio::spawn(async move {
            let asked = standing.asked().await.unwrap();
            serving.abort();
            let _stopped = serving.await;
            drop((sessions, writer));
            asked.released(&[]).await.unwrap();
        });
        (ids, exited)
    }
}

/// A program held mid-turn on its hook until the test ends, so a turn it starts keeps working.
fn program(fw: &FakeWorld) -> Arc<FakeProgram> {
    let can = Capabilities { blocking_hook: true, ..Capabilities::default() };
    Arc::new(FakeProgram::new(ProgramName::parse("pi").unwrap(), can, fw.world.clone()))
}

fn plan() -> LaunchPlan {
    LaunchPlan {
        cwd: PathBuf::from("/work"),
        folder: PathBuf::from("/data/conversations/session"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: route(),
        mcp: McpServer { command: PathBuf::from(HELPER), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: Some(Hook { command: PathBuf::from(HOOK), args: Vec::new(), env: BTreeMap::new() }),
        resume: None,
    }
}

/// Each session's program here, and a relaunch held until the test lets it go.
#[derive(Default)]
struct Programs {
    of: BTreeMap<SessionId, Arc<FakeProgram>>,
    held: Mutex<Option<(SessionId, oneshot::Receiver<()>)>>,
}

impl Programs {
    /// Holds `s`'s relaunch until the sender is used or dropped.
    fn hold(&self, s: &SessionId) -> oneshot::Sender<()> {
        let (go, wait) = oneshot::channel();
        *self.held.lock().unwrap() = Some((s.clone(), wait));
        go
    }

    fn launches(&self, s: &SessionId) -> usize {
        self.of[s].launches().len()
    }

    fn told(&self, s: &SessionId) -> Vec<String> {
        self.of[s].deliveries().into_iter().map(|d| d.text).collect()
    }
}

/// R2's relaunch: the session's program, launched and its conversation started and kept.
struct Relauncher {
    programs: Arc<Programs>,
    conversations: Conversations,
    kept: Mutex<Vec<Turns>>,
}

impl Relaunch for Relauncher {
    fn relaunch(&self, s: &SessionId) -> BoxFuture<'_, Result<(), LaunchRefusal>> {
        let s = s.clone();
        async move {
            let held = self.programs.held.lock().unwrap().take_if(|(at, _)| *at == s);
            if let Some((_, wait)) = held {
                let _go = wait.await;
            }
            let program = self.programs.of.get(&s).ok_or_else(|| LaunchRefusal::Missing(format!("{s}'s launch inputs were never written")))?;
            let running = program.launch(plan()).await?;
            let turns = self.conversations.start(s, running).await;
            self.kept.lock().unwrap().push(turns);
            Ok(())
        }
        .boxed()
    }
}

/// What the newcomer composed over the writer, for the test to read once it is served; the relaunch
/// keeps every conversation it started for as long as the daemon runs, as R2's does.
struct Composed {
    sessions: Arc<Sessions>,
    mail: Mail,
    _relaunch: Arc<Relauncher>,
    _links: watch::Sender<BTreeMap<MachineId, Arc<tend_link::Link>>>,
}

/// The newcomer's phases: hosting ready or not, D11, D5 and D26 composed over the writer, and the
/// launches each session's program had when the release came.
struct Newcomer {
    w: World,
    hosting: Health,
    programs: Arc<Programs>,
    composing: Mutex<Option<Composed>>,
    composed: OnceLock<Composed>,
    launched_at_release: Mutex<Option<Vec<usize>>>,
    /// Each session's state when the composed parts were first served.
    states_when_served: Mutex<Vec<SessionState>>,
    tendies: Mutex<Option<Arc<Tendies>>>,
}

impl Newcomer {
    fn new(at: &Install, hosting: Health, programs: Programs) -> Arc<Newcomer> {
        Arc::new(Newcomer {
            w: at.w(),
            hosting,
            programs: Arc::new(programs),
            composing: Mutex::default(),
            composed: OnceLock::new(),
            launched_at_release: Mutex::new(None),
            states_when_served: Mutex::default(),
            tendies: Mutex::default(),
        })
    }

    fn state(&self, s: &SessionId) -> SessionState {
        self.composed.get().unwrap().sessions.get(&SessionRef::from(s)).unwrap().state
    }
}

impl Phases for Newcomer {
    fn hosting_ready(&self) -> BoxFuture<'_, Health> {
        futures::future::ready(self.hosting.clone()).boxed()
    }

    fn compose(&self, writer: Arc<Writer>) -> BoxFuture<'_, Revival> {
        async move {
            let kept = writer.clone();
            let conversations = Conversations::new(self.w.clone(), ROOT, Arc::new(NoSwitch));
            let tendies = support::tendies(&self.w, writer.clone(), code_scarves());
            *self.tendies.lock().unwrap() = Some(tendies.clone());
            let sessions = sessions(&self.w, writer, Arc::new(conversations.clone())).await;
            let following = sessions.clone();
            tokio::spawn(async move { following.follow().await });
            let (links, linked): (_, Links) = watch::channel(BTreeMap::new());
            let mail = Mail::new(sessions.clone(), conversations.clone(), linked, kept, self.w.clone());
            let relaunch = Arc::new(Relauncher { programs: self.programs.clone(), conversations: conversations.clone(), kept: Mutex::default() });
            *self.composing.lock().unwrap() = Some(Composed { sessions: sessions.clone(), mail, _relaunch: relaunch.clone(), _links: links });
            Revival { world: self.w.clone(), sessions, conversations, relaunch, tendies }
        }
        .boxed()
    }

    fn serve(&self) -> BoxFuture<'_, ()> {
        if let Some(composed) = self.composing.lock().unwrap().take() {
            let ids = self.programs.of.keys().map(SessionRef::from);
            *self.states_when_served.lock().unwrap() = ids.map(|s| composed.sessions.get(&s).unwrap().state).collect();
            let _first = self.composed.set(composed);
        }
        futures::future::ready(()).boxed()
    }

    fn release(&self) -> BoxFuture<'_, ()> {
        let launched = self.programs.of.keys().map(|s| self.programs.launches(s)).collect();
        *self.launched_at_release.lock().unwrap() = Some(launched);
        futures::future::ready(()).boxed()
    }
}

fn with_programs(fw: &FakeWorld, ids: &[SessionId]) -> Programs {
    Programs { of: ids.iter().map(|s| (s.clone(), program(fw))).collect(), held: Mutex::default() }
}

/// Lets every task run until `done` holds, without any time passing on the world's clock.
async fn settled(done: impl Fn() -> bool) -> bool {
    for _ in 0..5000 {
        if done() {
            return true;
        }
        tokio::task::yield_now().await;
    }
    done()
}

// traces: D32 test "After a handover every session returns to its prior state: a working session is revived and continues, a resting one stays resting"
#[tokio::test]
async fn after_a_handover_a_working_session_continues_a_resting_one_stays_resting_and_a_handed_off_one_stays_handed_off() {
    let at = install();
    let (ids, old) = at.running_with(&[SessionState::Working, SessionState::Resting, SessionState::HandedOff]).await;
    let [working, resting, handed] = [&ids[0], &ids[1], &ids[2]];
    let programs = with_programs(&at.fw, &ids);
    programs.of[working].play(vec![Step::Run("make".to_owned())]);
    let newcomer = Newcomer::new(&at, Health::Passing, programs);

    let running = take_over(&OldDaemon::on(&at.socket), at.writer(), at.socket(), &Booted::new(newcomer.clone())).await.unwrap();

    old.await.unwrap();
    assert_eq!(running.revived, Revived { sessions: 3 });
    assert!(settled(|| newcomer.state(working) == SessionState::Working).await, "the working session works again: {:?}", newcomer.state(working));
    assert_eq!(newcomer.programs.told(working), [CONTINUE], "it is told once to continue");
    assert_eq!((newcomer.state(resting), newcomer.programs.told(resting)), (SessionState::Resting, Vec::<String>::new()));
    assert_eq!(newcomer.state(handed), SessionState::HandedOff);
    assert_eq!(ids.iter().map(|s| newcomer.programs.launches(s)).collect::<Vec<_>>(), [1, 1, 1], "every agent restarts once");
}

// traces: D32 not "KI-8: boot order from module init"
#[tokio::test]
async fn a_boot_whose_hosting_is_not_ready_takes_neither_the_writer_nor_the_socket_and_revives_no_session() {
    let at = install();
    let ids = at.ended_with(&[SessionState::Working]).await;
    let newcomer = Newcomer::new(&at, Health::Failing { why: "a machine is not reachable".to_owned() }, with_programs(&at.fw, &ids));

    let refused = boot(BootParts { phases: newcomer.clone(), writer: at.writer(), socket: at.socket() }).await;

    assert!(matches!(refused, Err(BootFault::Unhealthy { ref why }) if why == "a machine is not reachable"), "{:?}", refused.err());
    assert!(!at.writer_is_held().await);
    assert!(!at.socket.exists(), "nothing serves the socket");
    assert!(newcomer.composed.get().is_none(), "nothing was composed over the state");
    assert_eq!(newcomer.programs.launches(&ids[0]), 0);
}

// traces: D32 not "KI-8: boot order from module init"
#[tokio::test]
async fn a_boot_releases_only_once_every_session_is_relaunched() {
    let at = install();
    let ids = at.ended_with(&[SessionState::Working, SessionState::Stalled, SessionState::Resting]).await;
    let newcomer = Newcomer::new(&at, Health::Passing, with_programs(&at.fw, &ids));

    let running = boot(BootParts { phases: newcomer.clone(), writer: at.writer(), socket: at.socket() }).await.unwrap();

    assert_eq!(running.revived, Revived { sessions: 3 });
    assert_eq!(*newcomer.launched_at_release.lock().unwrap(), Some(vec![1, 1, 1]));
    assert!(at.writer_is_held().await);
}

// traces: D32 not "KI-8: boot order from module init"
#[tokio::test]
async fn nothing_is_served_before_every_session_the_revive_brings_back_reads_stopped_by_the_daemon() {
    let at = install();
    let ids = at.ended_with(&[SessionState::Working, SessionState::Stalled, SessionState::Resting]).await;
    let newcomer = Newcomer::new(&at, Health::Passing, with_programs(&at.fw, &ids));

    boot(BootParts { phases: newcomer.clone(), writer: at.writer(), socket: at.socket() }).await.unwrap();

    assert_eq!(*newcomer.states_when_served.lock().unwrap(), [SessionState::StoppedByDaemon; 3], "mail served earlier meets a session with no program (KI-2)");
}

// traces: D32 not "KI-C"
#[tokio::test]
async fn mail_held_for_a_revive_reaches_the_session_after_its_revive_words() {
    let at = install();
    let ids = at.ended_with(&[SessionState::Working, SessionState::Resting]).await;
    let [working, sender] = [&ids[0], &ids[1]];
    let programs = with_programs(&at.fw, &ids);
    programs.of[working].play(vec![Step::Say("carrying on".to_owned())]);
    let go = programs.hold(working);
    let newcomer = Newcomer::new(&at, Health::Passing, programs);
    let booting = tokio::spawn(boot(BootParts { phases: newcomer.clone(), writer: at.writer(), socket: at.socket() }));
    assert!(settled(|| newcomer.composed.get().is_some()).await, "the mail goes the moment the daemon serves");

    let answer = newcomer.composed.get().unwrap().mail.send(Hand::Session(sender.clone()), working.clone(), Message::new("after the swap")).await;
    let _go = go.send(());
    booting.await.unwrap().unwrap();

    assert!(matches!(answer, Answer::Queued(_)), "mail to a session waiting on its revive waits quietly, got {answer:?}");
    assert!(settled(|| newcomer.programs.told(working).len() == 2).await, "told: {:?}", newcomer.programs.told(working));
    let told = newcomer.programs.told(working);
    assert_eq!(told[0], CONTINUE, "the revive goes first, through the delivery any words take");
    assert!(told[1].contains("after the swap"), "the mail follows once: {told:?}");
}

// traces: D32 not "KI-C"
#[tokio::test]
async fn a_session_whose_launch_inputs_were_never_written_waits_stopped_by_the_daemon_and_the_others_come_back() {
    let at = install();
    let ids = at.ended_with(&[SessionState::Working, SessionState::Resting]).await;
    let newcomer = Newcomer::new(&at, Health::Passing, with_programs(&at.fw, &ids[1..]));

    let running = boot(BootParts { phases: newcomer.clone(), writer: at.writer(), socket: at.socket() }).await.unwrap();

    assert_eq!(running.revived, Revived { sessions: 1 });
    assert_eq!(newcomer.state(&ids[0]), SessionState::StoppedByDaemon, "parked in a state it recovers from, never failed or ended");
    assert_eq!(newcomer.state(&ids[1]), SessionState::Resting);
}

#[tokio::test]
async fn a_session_stuck_mid_start_does_not_hold_up_the_boot_and_comes_back_when_it_can() {
    let at = install();
    let ids = at.ended_with(&[SessionState::Resting, SessionState::Resting]).await;
    let programs = with_programs(&at.fw, &ids);
    let go = programs.hold(&ids[1]);
    let newcomer = Newcomer::new(&at, Health::Passing, programs);
    let booting = tokio::spawn(boot(BootParts { phases: newcomer.clone(), writer: at.writer(), socket: at.socket() }));
    assert!(settled(|| newcomer.composed.get().is_some_and(|_| newcomer.state(&ids[0]) == SessionState::Resting)).await);
    assert!(!booting.is_finished(), "the boot did not wait for a session still coming back");

    at.fw.clock.advance(tend_boot::WAIT_FOR_SESSIONS);
    let running = booting.await.unwrap().unwrap();

    assert_eq!(running.revived, Revived { sessions: 1 });
    assert_eq!(newcomer.state(&ids[1]), SessionState::StoppedByDaemon);
    let _go = go.send(());
    assert!(settled(|| newcomer.state(&ids[1]) == SessionState::Resting).await, "the stuck session never came back");
}

#[tokio::test]
async fn a_session_ended_before_its_revive_is_skipped_and_the_others_come_back() {
    let at = install();
    let ids = at.ended_with(&[SessionState::Resting, SessionState::Working]).await;
    let programs = with_programs(&at.fw, &ids);
    let go = programs.hold(&ids[0]);
    let newcomer = Newcomer::new(&at, Health::Passing, programs);
    let booting = tokio::spawn(boot(BootParts { phases: newcomer.clone(), writer: at.writer(), socket: at.socket() }));
    assert!(settled(|| newcomer.composed.get().is_some_and(|_| newcomer.state(&ids[1]) == SessionState::StoppedByDaemon)).await);

    newcomer.composed.get().unwrap().sessions.end(&ids[1], EndReason::Reported("done".to_owned())).await;
    let _go = go.send(());
    let running = booting.await.unwrap().unwrap();

    assert_eq!(running.revived, Revived { sessions: 1 });
    assert_eq!((newcomer.programs.launches(&ids[0]), newcomer.programs.launches(&ids[1])), (1, 0));
}

#[tokio::test]
async fn after_a_handover_the_code_tendies_that_ran_run_again_as_themselves_and_the_one_the_person_stopped_stays_stopped() {
    let at = install();
    let writer = Arc::new(at.writer().take().await.unwrap());
    let earlier = support::tendies(&at.w(), writer.clone(), code_scarves());
    let mac = MachineId::parse("mac").unwrap();
    let larder = earlier.start(&ScarfId::parse("larder").unwrap(), &tend_sdk::GardenId::from_static("home"), &mac).await.unwrap();
    let gate = earlier.start(&ScarfId::parse("gate").unwrap(), &tend_sdk::GardenId::from_static("home"), &mac).await.unwrap();
    earlier.stop(&gate).await;
    drop((earlier, writer));
    let newcomer = Newcomer::new(&at, Health::Passing, with_programs(&at.fw, &[]));

    boot(BootParts { phases: newcomer.clone(), writer: at.writer(), socket: at.socket() }).await.unwrap();

    let tendies = newcomer.tendies.lock().unwrap().clone().unwrap();
    assert_eq!(tendies.state(&larder), Some(TendyState::Working { word: "working".to_owned() }));
    assert!(matches!(tendies.state(&gate), Some(TendyState::Stopped { .. })), "{:?}", tendies.state(&gate));
}

/// Two code-only scarves, `larder` and `gate`, with no rules.
fn code_scarves() -> Vec<tend_sdk::Scarf> {
    ["larder", "gate"].into_iter().map(|name| tend_sdk::Scarf { code_only: true, ..tend_sdk::testing::fixture::scarf(name, &[], Vec::new()) }).collect()
}

#[tokio::test]
async fn mail_that_reaches_a_handed_off_session_before_its_relaunch_waits_for_it_and_reaches_it_once_it_is_back() {
    let at = install();
    let ids = at.ended_with(&[SessionState::HandedOff, SessionState::Resting]).await;
    let [handed, sender] = [&ids[0], &ids[1]];
    let programs = with_programs(&at.fw, &ids);
    let go = programs.hold(handed);
    let newcomer = Newcomer::new(&at, Health::Passing, programs);
    let booting = tokio::spawn(boot(BootParts { phases: newcomer.clone(), writer: at.writer(), socket: at.socket() }));
    assert!(settled(|| newcomer.composed.get().is_some()).await, "the mail goes the moment the daemon serves");

    let answer = newcomer.composed.get().unwrap().mail.send(Hand::Session(sender.clone()), handed.clone(), Message::new("after the swap")).await;
    let _go = go.send(());
    booting.await.unwrap().unwrap();

    assert!(matches!(answer, Answer::Queued(_)), "mail to a handed-off session waiting on its relaunch waits, got {answer:?}");
    assert!(settled(|| newcomer.programs.told(handed).len() == 1).await, "told: {:?}", newcomer.programs.told(handed));
    assert!(newcomer.programs.told(handed)[0].contains("after the swap"), "it reads the mail once it is back, and nothing tells it to continue");
}
