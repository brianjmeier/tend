#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K6's edges into D32, written from the cards and both ledgers before reading D32's code: what
//! D32's revive needs of D5 (revive words are a delivery from Tend into the session's own
//! conversation, KI-C) and of D26 (mail that meets a session the daemon stopped waits, and reaches
//! it after its revive words, KI-2 and KI-8). D32 is driven as D34 drives it, through
//! `Parts::revive` over the writer the handover took. The real D11, D5 and D26 over C3's in-memory
//! files and a manual clock that never moves; one `FakeProgram` per relaunch.

mod support;

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use tend_boot::{Booted, CONTINUE, Health, Phases, Relaunch, Revival, Revived};
use tend_handover::Parts as HandoverParts;
use tend_mail::{Mail, Message};
use tend_models::{Account, Catalog, Catalogs, CredentialSetup, Ladder, LadderName, LadderRules, Models, Setup};
use tend_programs::{
    BoxFuture, Capabilities, Credential, CredentialName, FakeProgram, FakeTurnEvents, Guidance, LaunchPlan, LaunchRefusal, McpServer, Mode, ModelId, Program,
    ProgramName, Route, Running, Step, TurnEvent,
};
use tend_repo::{FakeRepo, Remote};
use tend_sdk::{Answer, Brief, SessionLookup};
use tend_sessions::{EndReason, Parts, Sessions, SpawnSpec};
use tend_state::Writer;
use tend_terminal::FakeTerminal;
use tend_turns::{Conversations, Cursor, Launcher, Turns};
use tend_wire::r#gen::types::LetterSender;
use tend_wire::next::{GardenId, Hand, ScarfId, SessionId, WorkState};
use tend_worktrees::{Root, Worktrees};
use tend_world::{FakeWorld, MachineId, Script, World};

const HELPER: &str = "/opt/tend/helper";
const STATE: &str = "/data/state";
const CONVERSATIONS: &str = "/data/conversations";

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

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async { Err(LaunchRefusal::Missing("no switch across this edge".to_owned())) }.boxed()
    }
}

fn plan() -> LaunchPlan {
    LaunchPlan {
        cwd: PathBuf::from("/work"),
        folder: PathBuf::from("/tend/conversations/session"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: Route { program: ProgramName::parse("fake").unwrap(), credential: Credential::Own, model: None, effort: None },
        mcp: McpServer { command: PathBuf::from(HELPER), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: None,
        resume: None,
    }
}

/// R2's relaunch as the edge needs it: a fresh program for the session, its conversation started
/// over D5 and its `Turns` kept for as long as the daemon runs. A relaunch waits on `gate` once it
/// has noted its session, so a test can act while the revive is under way.
struct Relauncher {
    world: World,
    conversations: Conversations,
    scripts: Mutex<BTreeMap<SessionId, Vec<Step>>>,
    refused: Mutex<BTreeSet<SessionId>>,
    asked: Mutex<Vec<SessionId>>,
    programs: Mutex<BTreeMap<SessionId, Arc<FakeProgram>>>,
    kept: Mutex<Vec<Turns>>,
    gate: tokio::sync::watch::Receiver<bool>,
}

impl Relaunch for Relauncher {
    fn relaunch(&self, s: &SessionId) -> BoxFuture<'_, Result<(), LaunchRefusal>> {
        let s = s.clone();
        async move {
            self.asked.lock().unwrap().push(s.clone());
            let mut gate = self.gate.clone();
            gate.wait_for(|open| *open).await.unwrap();
            if self.refused.lock().unwrap().contains(&s) {
                return Err(LaunchRefusal::Missing(format!("no route for {s} here")));
            }
            let program = Arc::new(FakeProgram::new(ProgramName::parse("fake").unwrap(), Capabilities::default(), self.world.clone()));
            if let Some(turn) = self.scripts.lock().unwrap().remove(&s) {
                program.play(turn);
            }
            let running = program.launch(plan()).await.map_err(|e| LaunchRefusal::Missing(format!("{e:?}")))?;
            let turns = self.conversations.start(s.clone(), running).await;
            self.programs.lock().unwrap().insert(s, program);
            self.kept.lock().unwrap().push(turns);
            Ok(())
        }
        .boxed()
    }
}

/// The new daemon's own parts, as R2 composes them over the writer the handover took: D11 and D26
/// over D5's conversations, D11 following D5's turn events.
struct Composed {
    sessions: Arc<Sessions>,
    mail: Arc<Mail>,
    /// Kept so the links stay open for as long as the daemon runs.
    _links: tokio::sync::watch::Sender<BTreeMap<MachineId, Arc<tend_link::Link>>>,
    follower: tokio::task::JoinHandle<()>,
}

struct NewDaemon {
    world: World,
    worktrees: Arc<Worktrees>,
    models: Arc<Models>,
    terminal: FakeTerminal,
    conversations: Conversations,
    relauncher: Arc<Relauncher>,
    /// What `compose` built, until `serve` hands it out.
    composing: Mutex<Option<Composed>>,
    composed: Mutex<Option<Composed>>,
}

impl Phases for NewDaemon {
    fn hosting_ready(&self) -> BoxFuture<'_, Health> {
        async { Health::Passing }.boxed()
    }

    fn compose(&self, writer: Arc<Writer>) -> BoxFuture<'_, Revival> {
        async move {
            let kept = writer.clone();
            let tendies = support::tendies(&self.world, writer.clone(), Vec::new());
            let sessions = Arc::new(Sessions::new(Parts {
                world: self.world.clone(),
                writer,
                machine: MachineId::parse("mac").unwrap(),
                worktrees: self.worktrees.clone(),
                models: self.models.clone(),
                terminal: Arc::new(self.terminal.clone()),
                turns: Arc::new(self.conversations.clone()),
                launches: std::path::PathBuf::from("/data/launches"),
                never_idle: Default::default(),
                repositories: std::sync::Arc::new(|_: &tend_wire::next::ScarfId, _: &tend_wire::next::GardenId| Ok(None)),
            }));
            let following = sessions.clone();
            let follower = tokio::spawn(async move { following.follow().await });
            let (links, linked) = tokio::sync::watch::channel(BTreeMap::new());
            let mail = Arc::new(Mail::new(sessions.clone(), self.conversations.clone(), linked, kept, self.world.clone()));
            *self.composing.lock().unwrap() = Some(Composed { sessions: sessions.clone(), mail, _links: links, follower });
            settle().await;
            Revival { world: self.world.clone(), sessions, conversations: self.conversations.clone(), relaunch: self.relauncher.clone(), tendies }
        }
        .boxed()
    }

    /// R2's server serves D26 from here on.
    fn serve(&self) -> BoxFuture<'_, ()> {
        *self.composed.lock().unwrap() = self.composing.lock().unwrap().take();
        async {}.boxed()
    }

    fn release(&self) -> BoxFuture<'_, ()> {
        async {}.boxed()
    }
}

struct Bench {
    fake: FakeWorld,
    worktrees: Arc<Worktrees>,
    models: Arc<Models>,
    terminal: FakeTerminal,
}

impl Bench {
    async fn new() -> Bench {
        let fake = FakeWorld::new();
        fake.processes.script(HELPER, Script::Runs);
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
        let credentials = vec![CredentialSetup { account: Account::of(&route()), resets: Vec::new() }];
        let setup = Setup { credentials, ladders: vec![main], fences: BTreeMap::new() };
        let models = Arc::new(Models::open(fake.world.clone(), PathBuf::from("/data/models.json"), setup, Arc::new(NoCatalog)).await.unwrap());
        Bench { fake, worktrees, models, terminal: FakeTerminal::default() }
    }

    /// The old daemon: it spawns one session per entry of `prior`, D5 (here a fake) moves each into
    /// that state, and then the daemon is gone and lets its writer go.
    async fn old_daemon(&self, prior: &[&str]) -> Vec<SessionId> {
        let world = self.fake.world.clone();
        let (writer, _) = Writer::open(Path::new(STATE), &world).await.unwrap();
        let events = Arc::new(FakeTurnEvents::default());
        let sessions = Arc::new(Sessions::new(Parts {
            world,
            writer: Arc::new(writer),
            machine: MachineId::parse("mac").unwrap(),
            worktrees: self.worktrees.clone(),
            models: self.models.clone(),
            terminal: Arc::new(self.terminal.clone()),
            turns: events.clone(),
            launches: std::path::PathBuf::from("/data/launches"),
            never_idle: Default::default(),
            repositories: std::sync::Arc::new(|_: &tend_wire::next::ScarfId, _: &tend_wire::next::GardenId| Ok(None)),
        }));
        let following = sessions.clone();
        let follower = tokio::spawn(async move { following.follow().await });
        settle().await;
        let mut ids = Vec::new();
        for state in prior {
            let id = sessions.spawn(coder()).await.unwrap();
            match *state {
                "working" => events.send(id.clone(), TurnEvent::Started),
                "stalled" => {
                    events.send(id.clone(), TurnEvent::Started);
                    events.send(id.clone(), TurnEvent::Stalled { silent_for: Duration::from_mins(15) });
                }
                _ => {}
            }
            settle().await;
            ids.push(id);
        }
        follower.abort();
        let _ = follower.await;
        drop(sessions);
        ids
    }

    /// The new daemon on the same files, its relaunches held at the gate until `open` sends true.
    fn new_daemon(&self) -> (Arc<NewDaemon>, tokio::sync::watch::Sender<bool>) {
        let (open, gate) = tokio::sync::watch::channel(false);
        let conversations = Conversations::new(self.fake.world.clone(), CONVERSATIONS, Arc::new(NoSwitch));
        let relauncher = Arc::new(Relauncher {
            world: self.fake.world.clone(),
            conversations: conversations.clone(),
            scripts: Mutex::default(),
            refused: Mutex::default(),
            asked: Mutex::default(),
            programs: Mutex::default(),
            kept: Mutex::default(),
            gate,
        });
        let daemon = Arc::new(NewDaemon {
            world: self.fake.world.clone(),
            worktrees: self.worktrees.clone(),
            models: self.models.clone(),
            terminal: self.terminal.clone(),
            conversations,
            relauncher,
            composing: Mutex::default(),
            composed: Mutex::default(),
        });
        (daemon, open)
    }

    /// D34's part of a handover: the writer it took, handed to `Booted`'s revive on a task of its own.
    async fn revive(&self, daemon: &Arc<NewDaemon>) -> tokio::task::JoinHandle<Revived> {
        let (writer, _) = Writer::open(Path::new(STATE), &self.fake.world).await.unwrap();
        let booted = Arc::new(Booted::new(daemon.clone()));
        let handle = tokio::spawn(async move { booted.revive(Arc::new(writer)).await });
        assert!(settled(|| daemon.composed.lock().unwrap().is_some()).await, "revive composes the state over the writer it is handed and serves it");
        handle
    }
}

impl NewDaemon {
    fn state(&self, id: &SessionId) -> Option<WorkState> {
        let composed = self.composed.lock().unwrap();
        let sessions: &dyn SessionLookup = &*composed.as_ref().unwrap().sessions;
        sessions.get(id).map(|entry| entry.state)
    }

    fn sessions(&self) -> Arc<Sessions> {
        self.composed.lock().unwrap().as_ref().unwrap().sessions.clone()
    }

    fn mail(&self) -> Arc<Mail> {
        self.composed.lock().unwrap().as_ref().unwrap().mail.clone()
    }

    fn program(&self, id: &SessionId) -> Option<Arc<FakeProgram>> {
        self.relauncher.programs.lock().unwrap().get(id).cloned()
    }

    /// Every set of words the session's relaunched program was handed, in order.
    fn handed(&self, id: &SessionId) -> Vec<String> {
        self.program(id).map(|p| p.deliveries().into_iter().map(|d| d.text).collect()).unwrap_or_default()
    }

    /// The daemon is gone, as a crash ends it: its tasks stop and it lets its writer go.
    async fn crash(&self) {
        let composed = self.composed.lock().unwrap().take().unwrap();
        composed.follower.abort();
        let _ = composed.follower.await;
        self.relauncher.kept.lock().unwrap().clear();
        settle().await;
    }

    fn asked(&self) -> Vec<SessionId> {
        self.relauncher.asked.lock().unwrap().clone()
    }
}

/// Lets every task run, without any time passing on the world's clock.
async fn settle() {
    for _ in 0..200 {
        tokio::task::yield_now().await;
    }
}

/// Lets every task run until `done` holds, without any time passing on the world's clock.
async fn settled(done: impl Fn() -> bool) -> bool {
    for _ in 0..4000 {
        if done() {
            return true;
        }
        tokio::task::yield_now().await;
    }
    done()
}

fn working(state: &Option<WorkState>) -> bool {
    matches!(state, Some(WorkState::Working { .. }))
}

fn carrying(words: &[String], body: &str) -> usize {
    words.iter().filter(|w| w.contains(body)).count()
}

// D5 -> D32: revive words are one delivery from Tend into the session's own conversation (KI-C).

#[tokio::test]
async fn a_working_or_stalled_session_is_told_to_continue_once_through_its_conversation_by_tend() {
    let bench = Bench::new().await;
    let ids = bench.old_daemon(&["working", "stalled"]).await;
    let (daemon, open) = bench.new_daemon();
    open.send(true).unwrap();

    let revived = bench.revive(&daemon).await.await.unwrap();

    assert_eq!(revived.sessions, 2, "both sessions came back");
    for id in &ids {
        let program = daemon.program(id).expect("relaunched");
        let deliveries = program.deliveries();
        assert_eq!(deliveries.len(), 1, "{id}: the revive words go once, got {deliveries:?}");
        assert_eq!(deliveries[0].text, CONTINUE, "{id}");
        assert_eq!(deliveries[0].mode, Mode::Prompt, "{id}: a resting program takes the revive words as its next turn");
        let turns = daemon.relauncher.kept.lock().unwrap().clone();
        let row = turns
            .iter()
            .flat_map(|t| t.page(Cursor::Recent).rows)
            .find(|row| format!("{:?}", row.item).contains(CONTINUE))
            .expect("the revive words are a row of the session's own conversation");
        let from = row.said.as_ref().and_then(|said| said.letters.first()).map(|letter| letter.from.clone());
        assert_eq!(from, Some(LetterSender::Tend {}), "{id}: the revive words are Tend's, never the person's (KI-C)");
    }
}

#[tokio::test]
async fn revive_answers_while_a_revived_turn_still_runs_and_the_session_reads_working_until_it_rests() {
    let bench = Bench::new().await;
    let ids = bench.old_daemon(&["working"]).await;
    let (daemon, open) = bench.new_daemon();
    daemon.relauncher.scripts.lock().unwrap().insert(ids[0].clone(), vec![Step::Agent("helper".to_owned())]);
    open.send(true).unwrap();

    let revive = bench.revive(&daemon).await;

    assert!(settled(|| revive.is_finished()).await, "the revive never waits for a revived turn to end: a long turn would hold back release");
    assert!(settled(|| working(&daemon.state(&ids[0]))).await, "the revived turn reads Working, got {:?}", daemon.state(&ids[0]));
    daemon.program(&ids[0]).unwrap().report("helper");
    assert!(settled(|| daemon.state(&ids[0]) == Some(WorkState::Idle)).await, "then it rests, got {:?}", daemon.state(&ids[0]));
}

#[tokio::test]
async fn a_resting_session_is_relaunched_told_nothing_and_stays_resting() {
    let bench = Bench::new().await;
    let ids = bench.old_daemon(&["resting"]).await;
    let (daemon, open) = bench.new_daemon();
    open.send(true).unwrap();

    let revived = bench.revive(&daemon).await.await.unwrap();
    settle().await;

    assert_eq!(revived.sessions, 1);
    assert_eq!(daemon.asked(), ids, "a resting session is relaunched too");
    assert_eq!(daemon.handed(&ids[0]), Vec::<String>::new(), "a resting session is told nothing and starts no turn");
    assert_eq!(daemon.state(&ids[0]), Some(WorkState::Idle), "a resting one stays resting");
}

// D26 -> D32: mail that meets a session the daemon stopped waits, and reaches it after its revive.

#[tokio::test]
async fn mail_sent_while_the_revive_runs_waits_and_reaches_each_session_once_after_its_revive_words() {
    let bench = Bench::new().await;
    let ids = bench.old_daemon(&["working", "resting"]).await;
    let (busy, idle) = (&ids[0], &ids[1]);
    let (daemon, open) = bench.new_daemon();
    let revive = bench.revive(&daemon).await;
    assert!(settled(|| !daemon.asked().is_empty()).await, "the revive reaches its first relaunch");

    for (id, body) in [(busy, "for the busy one"), (idle, "for the idle one")] {
        assert_eq!(daemon.state(id), Some(WorkState::StoppedByDaemon), "{id}: every session reads stopped by the daemon until its revive");
        let answer = daemon.mail().send(Hand::Tend, id.clone(), Message::new(body)).await;
        assert!(matches!(answer, Answer::Queued(_)), "{id}: mail to a session awaiting its revive waits quietly (KI-2), got {answer:?}");
    }
    open.send(true).unwrap();
    revive.await.unwrap();

    assert!(settled(|| carrying(&daemon.handed(busy), "for the busy one") == 1).await, "got {:?}", daemon.handed(busy));
    assert!(settled(|| carrying(&daemon.handed(idle), "for the idle one") == 1).await, "got {:?}", daemon.handed(idle));
    settle().await;
    let handed = daemon.handed(busy);
    assert_eq!(handed.first().map(String::as_str), Some(CONTINUE), "the revive words go before the mail that waited, got {handed:?}");
    assert_eq!(carrying(&handed, CONTINUE), 1, "got {handed:?}");
    assert_eq!(carrying(&handed, "for the busy one"), 1, "the mail that waited is delivered once, got {handed:?}");
    assert_eq!(carrying(&daemon.handed(idle), CONTINUE), 0, "a resting session gets its mail and no revive words");
    assert_eq!(carrying(&daemon.handed(idle), "for the idle one"), 1, "got {:?}", daemon.handed(idle));
}

#[tokio::test]
async fn a_session_whose_relaunch_is_refused_stays_stopped_by_the_daemon_and_its_mail_waits_while_the_rest_come_back() {
    let bench = Bench::new().await;
    let ids = bench.old_daemon(&["working", "resting"]).await;
    let (refused, back) = (&ids[0], &ids[1]);
    let (daemon, open) = bench.new_daemon();
    daemon.relauncher.refused.lock().unwrap().insert(refused.clone());
    open.send(true).unwrap();

    let revived = bench.revive(&daemon).await.await.unwrap();
    settle().await;

    assert_eq!(revived.sessions, 1, "only the session that came back is counted");
    assert_eq!(daemon.state(refused), Some(WorkState::StoppedByDaemon), "a session that did not come back waits for the next boot (KI-8)");
    assert_eq!(daemon.state(back), Some(WorkState::Idle), "one refusal holds back no other session");
    let answer = daemon.mail().send(Hand::Session(back.clone()), refused.clone(), Message::new("still there?")).await;
    assert!(matches!(answer, Answer::Queued(_)), "mail to it waits quietly, never refused or lost (KI-2), got {answer:?}");
}

#[tokio::test]
async fn a_session_that_ends_before_its_turn_in_the_revive_is_skipped_quietly_and_stays_ended() {
    let bench = Bench::new().await;
    let ids = bench.old_daemon(&["working", "working"]).await;
    let (daemon, open) = bench.new_daemon();
    let revive = bench.revive(&daemon).await;
    assert!(settled(|| daemon.asked().len() == 1).await, "the revive relaunches one session at a time");
    let first = daemon.asked()[0].clone();
    let other = ids.iter().find(|id| **id != first).unwrap().clone();

    daemon.sessions().end(&other, EndReason::Cancelled { by: Hand::Person, why: "not needed".to_owned() }).await;
    open.send(true).unwrap();
    assert!(settled(|| revive.is_finished()).await, "the revive does not stall on an ended session");
    let revived = revive.await.unwrap();
    settle().await;

    assert_eq!(daemon.asked(), vec![first.clone()], "an ended session is never relaunched (KI-8)");
    assert_eq!(revived.sessions, 1);
    assert_eq!(daemon.state(&other), None, "it stays ended: the revive never brings it back");
    assert_eq!(carrying(&daemon.handed(&first), CONTINUE), 1, "the session before it is revived as usual");
}

#[tokio::test]
async fn a_session_a_refused_relaunch_left_stopped_by_the_daemon_comes_back_at_the_next_boot_and_takes_mail() {
    let bench = Bench::new().await;
    let ids = bench.old_daemon(&["resting"]).await;
    let (crashed, open) = bench.new_daemon();
    crashed.relauncher.refused.lock().unwrap().insert(ids[0].clone());
    open.send(true).unwrap();
    bench.revive(&crashed).await.await.unwrap();
    assert_eq!(crashed.state(&ids[0]), Some(WorkState::StoppedByDaemon));
    crashed.crash().await;

    let (daemon, open) = bench.new_daemon();
    open.send(true).unwrap();
    let revived = bench.revive(&daemon).await.await.unwrap();
    settle().await;

    assert_eq!(revived.sessions, 1, "the next boot brings it back");
    assert!(daemon.state(&ids[0]).is_some_and(|s| s != WorkState::StoppedByDaemon), "got {:?}", daemon.state(&ids[0]));
    let answer = daemon.mail().send(Hand::Tend, ids[0].clone(), Message::new("welcome back")).await;
    assert!(!matches!(answer, Answer::Refused(_)), "got {answer:?}");
    assert!(settled(|| carrying(&daemon.handed(&ids[0]), "welcome back") == 1).await, "got {:?}", daemon.handed(&ids[0]));
}

#[tokio::test]
async fn mail_that_reaches_the_composed_daemon_before_the_revive_marks_its_receiver_still_waits_for_the_revive() {
    let bench = Bench::new().await;
    let ids = bench.old_daemon(&["working", "resting"]).await;
    let (daemon, open) = bench.new_daemon();

    // R2's server serves D26 from the first moment the revive lets it (`Phases::serve`): D34 moved the
    // listeners in before the revive, so mail arrives as early as anything can serve it.
    let revive = bench.revive(&daemon).await;
    let mail = daemon.mail();
    let answers = futures::future::join_all(ids.iter().map(|id| mail.send(Hand::Tend, id.clone(), Message::new("early")))).await;
    open.send(true).unwrap();
    revive.await.unwrap();

    for (id, answer) in ids.iter().zip(&answers) {
        assert!(!matches!(answer, Answer::Refused(_)), "{id}: mail meeting a session not yet back waits for its revive (KI-2), got {answer:?}");
        assert!(settled(|| carrying(&daemon.handed(id), "early") == 1).await, "{id}: got {:?}", daemon.handed(id));
    }
}
