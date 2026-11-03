#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K7's edges into D32, written from the cards and the two owners' notes: what a boot does to the
//! sessions D11 holds. The old daemon leaves sessions in every state on the state files; the
//! newcomer's `Booted`, driven as D34's `Parts`, revives them over the real D11 and D5. D1 on
//! in-memory files, D15 on `FakeRepo`, C6's `FakeTerminal`, a manual clock.

mod support;

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use futures::channel::mpsc;
use futures::future::{pending, ready};
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use tend_boot::{Booted, CONTINUE, Health, Phases, Relaunch, Revival, Revived};
use tend_handover::Parts as Handover;
use tend_models::{Account, Catalog, Catalogs, CredentialSetup, Ladder, LadderName, LadderRules, Models, Setup};
use tend_programs::{
    Credential, CredentialName, DeliveryFault, FakeTurnEvents, Interrupt, LaunchRefusal, ModelId, ProgramEvent, ProgramName, Route, Running, TurnEvents,
};
use tend_repo::{FakeRepo, Remote};
use tend_sdk::{Brief, SessionRef};
use tend_sessions::{EndReason, Event, Parts, SessionState, SessionView, Sessions, SpawnSpec};
use tend_state::Writer;
use tend_terminal::FakeTerminal;
use tend_turns::{Conversations, Launcher, Turns};
use tend_wire::next::{GardenId, Hand, RoleName, ScarfId, SessionId};
use tend_worktrees::{Root, Worktrees};
use tend_world::{BoxFuture, FakeWorld, MachineId, World};

const STATE: &str = "/data/state";

fn mac() -> MachineId {
    MachineId::parse("mac").unwrap()
}

fn route() -> Route {
    Route {
        program: ProgramName::parse("pi").unwrap(),
        credential: Credential::Tag(CredentialName::parse("first").unwrap()),
        model: Some(ModelId::parse("anthropic/sonnet").unwrap()),
        effort: None,
    }
}

fn coder(brief: &str) -> SpawnSpec {
    SpawnSpec {
        scarf: ScarfId::parse("coder").unwrap(),
        garden: GardenId::parse("home").unwrap(),
        by: Hand::Tend,
        program: None,
        credential: None,
        model: None,
        brief: Some(Brief::new(brief)),
        skills: Vec::new(),
    }
}

struct NoCatalog;

impl Catalogs for NoCatalog {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>> {
        async { Ok(Catalog::default()) }.boxed()
    }
}

/// No switch lands here: a boot asks none.
struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _: &SessionId, _: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        ready(Err(LaunchRefusal::Missing("no switch on this machine".to_owned()))).boxed()
    }
}

/// Lets every task run until it waits on something outside it.
async fn settle() {
    for _ in 0..1000 {
        tokio::task::yield_now().await;
    }
}

/// What both daemons on this machine share: its files, clock, repository and models.
struct Machine {
    world: World,
    worktrees: Arc<Worktrees>,
    models: Arc<Models>,
    terminal: FakeTerminal,
    _fake: FakeWorld,
}

impl Machine {
    async fn new() -> Machine {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let repo = FakeRepo::default();
        repo.serve(&Remote::parse("ssh://git.example/hours.git").unwrap());
        let worktrees = Arc::new(Worktrees::new(Arc::new(repo), Root::parse(Path::new("/home/tend/worktrees")).unwrap()));
        let main = Ladder {
            name: LadderName::parse("main").unwrap(),
            rungs: vec![route()],
            rules: LadderRules { return_on_reset: true },
            on_refusal: None,
            serves: vec![ScarfId::parse("coder").unwrap()],
        };
        let setup =
            Setup { credentials: vec![CredentialSetup { account: Account::of(&route()), resets: Vec::new() }], ladders: vec![main], fences: BTreeMap::new() };
        let models = Arc::new(Models::open(world.clone(), PathBuf::from("/data/models.json"), setup, Arc::new(NoCatalog)).await.unwrap());
        Machine { world, worktrees, models, terminal: FakeTerminal::default(), _fake: fake }
    }

    fn sessions(&self, writer: Arc<Writer>, turns: Arc<dyn TurnEvents>) -> Arc<Sessions> {
        Arc::new(Sessions::new(Parts {
            world: self.world.clone(),
            writer,
            machine: mac(),
            worktrees: self.worktrees.clone(),
            models: self.models.clone(),
            terminal: Arc::new(self.terminal.clone()),
            turns,
            launches: std::path::PathBuf::from("/data/launches"),
            never_idle: Default::default(),
            repositories: std::sync::Arc::new(|_: &tend_wire::next::ScarfId, _: &tend_wire::next::GardenId| Ok(None)),
        }))
    }

    async fn writer(&self) -> Arc<Writer> {
        Arc::new(Writer::open(Path::new(STATE), &self.world).await.unwrap().0)
    }

    /// The daemon before the handover: it spawns sessions and leaves them on the state files.
    async fn old_daemon(&self) -> OldDaemon {
        OldDaemon { sessions: self.sessions(self.writer().await, Arc::new(FakeTurnEvents::default())) }
    }

    /// The newcomer, whose relaunches answer as `relaunching` says.
    fn newcomer(self: &Arc<Machine>, relaunching: Relaunching) -> Newcomer {
        let conversations = Conversations::new(self.world.clone(), "/data/transcripts", Arc::new(NoSwitch));
        let relaunch = Arc::new(Relauncher { conversations: conversations.clone(), relaunching, relaunched: Mutex::default(), kept: Mutex::default() });
        let phases =
            Arc::new(NewPhases { machine: self.clone(), conversations, relaunch: relaunch.clone(), sessions: OnceLock::new(), follower: Mutex::default() });
        Newcomer { machine: self.clone(), booted: Booted::new(phases.clone()), phases, relaunch }
    }
}

struct OldDaemon {
    sessions: Arc<Sessions>,
}

impl OldDaemon {
    async fn spawn(&self) -> SessionId {
        self.sessions.spawn(coder("build it")).await.unwrap()
    }

    async fn moved(&self, id: &SessionId, event: Event) {
        let read = self.sessions.get(&SessionRef::from(id)).unwrap().version;
        self.sessions.apply(id, read, event).await.unwrap();
    }

    async fn working(&self) -> SessionId {
        let id = self.spawn().await;
        self.moved(&id, Event::TurnStarted).await;
        id
    }

    async fn stalled(&self) -> SessionId {
        let id = self.working().await;
        self.moved(&id, Event::Stalled { silent_for: Duration::from_mins(15) }).await;
        id
    }

    async fn handed_off(&self) -> SessionId {
        let id = self.working().await;
        self.moved(&id, Event::HandedOff { to: RoleName::parse("tester").unwrap() }).await;
        id
    }

    async fn ended(&self) -> SessionId {
        let id = self.spawn().await;
        self.sessions.end(&id, EndReason::Reported("done".to_owned())).await;
        id
    }

    /// Lets go of the state writer, as the old daemon does once asked.
    fn let_go(self) {
        drop(self.sessions);
    }
}

/// How the newcomer's relaunches answer.
#[derive(Default)]
struct Relaunching {
    refused: BTreeSet<SessionId>,
    /// Every relaunch waits forever, as when the newcomer stops mid-revive.
    hang: bool,
}

/// A program that takes each prompt as the start of a turn that never ends.
struct HeldProgram {
    prompts: Arc<Mutex<Vec<String>>>,
    said: mpsc::UnboundedSender<ProgramEvent>,
    events: mpsc::UnboundedReceiver<ProgramEvent>,
}

impl Running for HeldProgram {
    fn deliver(&mut self, d: tend_programs::Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        self.prompts.lock().unwrap().push(d.text);
        self.said.unbounded_send(ProgramEvent::TurnStarted).unwrap();
        ready(Ok(())).boxed()
    }

    fn events(&mut self) -> BoxStream<'_, ProgramEvent> {
        (&mut self.events).boxed()
    }

    fn stop(&mut self) -> BoxFuture<'_, Interrupt> {
        ready(Interrupt::Refused("held".to_owned())).boxed()
    }
}

/// R2's relaunch as the edge needs it: each session's program comes back and its conversation is
/// started and kept.
struct Relauncher {
    conversations: Conversations,
    relaunching: Relaunching,
    relaunched: Mutex<BTreeMap<SessionId, Arc<Mutex<Vec<String>>>>>,
    kept: Mutex<Vec<Turns>>,
}

impl Relaunch for Relauncher {
    fn relaunch(&self, s: &SessionId) -> BoxFuture<'_, Result<(), LaunchRefusal>> {
        let s = s.clone();
        async move {
            if self.relaunching.hang {
                return pending().await;
            }
            if self.relaunching.refused.contains(&s) {
                return Err(LaunchRefusal::Missing("pi is not installed here".to_owned()));
            }
            let (said, events) = mpsc::unbounded();
            let prompts = Arc::new(Mutex::new(Vec::new()));
            self.relaunched.lock().unwrap().insert(s.clone(), prompts.clone());
            let turns = self.conversations.start(s, Box::new(HeldProgram { prompts, said, events })).await;
            self.kept.lock().unwrap().push(turns);
            Ok(())
        }
        .boxed()
    }
}

/// R2's phases as the edge needs them: hosting is ready, and the state is D11 and D5 over the
/// writer the boot was handed.
struct NewPhases {
    machine: Arc<Machine>,
    conversations: Conversations,
    relaunch: Arc<Relauncher>,
    sessions: OnceLock<Arc<Sessions>>,
    follower: Mutex<Option<tokio::task::JoinHandle<()>>>,
}

impl Phases for NewPhases {
    fn hosting_ready(&self) -> BoxFuture<'_, Health> {
        ready(Health::Passing).boxed()
    }

    fn compose(&self, writer: Arc<Writer>) -> BoxFuture<'_, Revival> {
        let tendies = support::tendies(&self.machine.world, writer.clone(), Vec::new());
        let sessions = self.machine.sessions(writer, Arc::new(self.conversations.clone()));
        let following = sessions.clone();
        *self.follower.lock().unwrap() = Some(tokio::spawn(async move { following.follow().await }));
        let _ = self.sessions.set(sessions.clone());
        let relaunch: Arc<dyn Relaunch> = self.relaunch.clone();
        ready(Revival { world: self.machine.world.clone(), sessions, conversations: self.conversations.clone(), relaunch, tendies }).boxed()
    }

    fn serve(&self) -> BoxFuture<'_, ()> {
        ready(()).boxed()
    }

    fn release(&self) -> BoxFuture<'_, ()> {
        ready(()).boxed()
    }
}

struct Newcomer {
    machine: Arc<Machine>,
    booted: Booted,
    phases: Arc<NewPhases>,
    relaunch: Arc<Relauncher>,
}

impl Newcomer {
    /// The handover's revive phase, over the writer it took.
    async fn revive(&self) -> Revived {
        let writer = self.machine.writer().await;
        let revived = Handover::revive(&self.booted, writer).await;
        settle().await;
        revived
    }

    fn session(&self, id: &SessionId) -> SessionView {
        self.phases.sessions.get().expect("composed").get(&SessionRef::from(id)).expect("on the record")
    }

    fn state(&self, id: &SessionId) -> SessionState {
        self.session(id).state
    }

    fn relaunched(&self, id: &SessionId) -> bool {
        self.relaunch.relaunched.lock().unwrap().contains_key(id)
    }

    /// The words the session's relaunched program was prompted with.
    fn prompts(&self, id: &SessionId) -> Vec<String> {
        self.relaunch.relaunched.lock().unwrap().get(id).map(|p| p.lock().unwrap().clone()).unwrap_or_default()
    }

    /// Stops the newcomer: its follower and every conversation it kept go, and the writer with them.
    async fn stop(self) {
        let follower = self.phases.follower.lock().unwrap().take();
        if let Some(follower) = follower {
            follower.abort();
            let _ = follower.await;
        }
    }
}

// D11 -> D32: every session returns to the state it was in before the handover (KI-8).

#[tokio::test]
async fn a_session_resting_before_the_handover_rests_after_it_with_its_program_back_and_no_words_given() {
    let machine = Arc::new(Machine::new().await);
    let old = machine.old_daemon().await;
    let resting = old.spawn().await;
    old.let_go();

    let newcomer = machine.newcomer(Relaunching::default());
    newcomer.revive().await;

    assert_eq!(newcomer.state(&resting), SessionState::Resting);
    assert!(newcomer.relaunched(&resting));
    assert_eq!(newcomer.prompts(&resting), Vec::<String>::new());
}

#[tokio::test]
async fn a_session_working_before_the_handover_is_told_to_continue_and_works_again() {
    let machine = Arc::new(Machine::new().await);
    let old = machine.old_daemon().await;
    let working = old.working().await;
    old.let_go();

    let newcomer = machine.newcomer(Relaunching::default());
    newcomer.revive().await;

    assert_eq!(newcomer.state(&working), SessionState::Working);
    let prompts = newcomer.prompts(&working);
    assert_eq!(prompts.len(), 1, "{prompts:?}");
    assert!(prompts[0].contains(CONTINUE), "{prompts:?}");
}

#[tokio::test]
async fn a_session_stalled_before_the_handover_is_told_to_continue_and_works_again() {
    let machine = Arc::new(Machine::new().await);
    let old = machine.old_daemon().await;
    let stalled = old.stalled().await;
    old.let_go();

    let newcomer = machine.newcomer(Relaunching::default());
    newcomer.revive().await;

    assert_eq!(newcomer.state(&stalled), SessionState::Working);
    assert_eq!(newcomer.prompts(&stalled).len(), 1);
}

#[tokio::test]
async fn a_session_handed_off_before_the_handover_is_still_handed_off_to_the_same_role() {
    let machine = Arc::new(Machine::new().await);
    let old = machine.old_daemon().await;
    let handed = old.handed_off().await;
    old.let_go();

    let newcomer = machine.newcomer(Relaunching::default());
    newcomer.revive().await;

    let view = newcomer.session(&handed);
    assert_eq!(view.state, SessionState::HandedOff);
    assert_eq!(view.handed_to, Some(RoleName::parse("tester").unwrap()));
}

#[tokio::test]
async fn a_session_that_ended_before_the_handover_stays_ended_and_is_never_relaunched() {
    let machine = Arc::new(Machine::new().await);
    let old = machine.old_daemon().await;
    let ended = old.ended().await;
    let resting = old.spawn().await;
    old.let_go();

    let newcomer = machine.newcomer(Relaunching::default());
    let revived = newcomer.revive().await;

    assert!(!newcomer.relaunched(&ended));
    let view = newcomer.session(&ended);
    assert_eq!(view.state, SessionState::Archived);
    assert!(view.ended.is_some());
    assert_eq!(revived, Revived { sessions: 1 });
    assert_eq!(newcomer.state(&resting), SessionState::Resting);
}

#[tokio::test]
async fn the_revive_counts_every_live_session_it_brought_back() {
    let machine = Arc::new(Machine::new().await);
    let old = machine.old_daemon().await;
    let _ = (old.spawn().await, old.working().await, old.stalled().await);
    old.let_go();

    let newcomer = machine.newcomer(Relaunching::default());

    assert_eq!(newcomer.revive().await, Revived { sessions: 3 });
}

#[tokio::test]
async fn a_session_whose_program_cannot_come_back_stays_stopped_by_the_daemon_never_ended_and_the_rest_come_back() {
    let machine = Arc::new(Machine::new().await);
    let old = machine.old_daemon().await;
    let (lost, working) = (old.working().await, old.working().await);
    old.let_go();

    let newcomer = machine.newcomer(Relaunching { refused: BTreeSet::from([lost.clone()]), hang: false });
    let revived = newcomer.revive().await;

    let view = newcomer.session(&lost);
    assert_eq!(view.state, SessionState::StoppedByDaemon);
    assert_eq!((view.ended, view.ending), (None, None));
    assert_eq!(newcomer.state(&working), SessionState::Working);
    assert_eq!(revived, Revived { sessions: 1 });
}

#[tokio::test]
async fn a_session_working_when_the_last_newcomer_stopped_mid_revive_still_returns_to_work_at_the_next_boot() {
    let machine = Arc::new(Machine::new().await);
    let old = machine.old_daemon().await;
    let (working, resting) = (old.working().await, old.spawn().await);
    old.let_go();

    let cut_off = Arc::new(machine.newcomer(Relaunching { refused: BTreeSet::new(), hang: true }));
    let reviving = cut_off.clone();
    let revive = tokio::spawn(async move { reviving.revive().await });
    settle().await;
    revive.abort();
    let _ = revive.await;
    Arc::into_inner(cut_off).expect("the revive let go of the newcomer").stop().await;

    let next = machine.newcomer(Relaunching::default());
    next.revive().await;

    assert_eq!(next.state(&working), SessionState::Working);
    assert_eq!(next.prompts(&working).len(), 1);
    assert_eq!(next.state(&resting), SessionState::Resting);
    assert_eq!(next.prompts(&resting), Vec::<String>::new());
}

#[tokio::test]
async fn a_session_working_whose_program_could_not_come_back_at_the_last_boot_returns_to_work_once_it_can() {
    let machine = Arc::new(Machine::new().await);
    let old = machine.old_daemon().await;
    let working = old.working().await;
    old.let_go();

    let refusing = machine.newcomer(Relaunching { refused: BTreeSet::from([working.clone()]), hang: false });
    refusing.revive().await;
    refusing.stop().await;

    let next = machine.newcomer(Relaunching::default());
    next.revive().await;

    assert_eq!(next.state(&working), SessionState::Working);
    assert_eq!(next.prompts(&working).len(), 1);
}
