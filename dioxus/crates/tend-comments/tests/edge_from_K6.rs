#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K6's side of D26 -> D31: what D31 needs of mail, and what mail needs D31 to keep, over the real
//! D26 delivering into the real D5 driven by `FakeProgram`,
//! D21's pages over the real D11 and D1 in memory, on a manual clock.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_boards::{BoardRef, BoardView, Boards, Fill, Png, Renderer};
use tend_comments::Comments;
use tend_mail::Mail;
use tend_models::{Account, Catalog, Catalogs, CredentialSetup, Ladder, LadderName, LadderRules, Models, Setup};
use tend_programs::{
    Capabilities, Credential, CredentialName, FakeProgram, FakeTurnEvents, Guidance, LaunchPlan, LaunchRefusal, McpServer, ModelId, Program, ProgramName,
    Route, Running,
};
use tend_registry::Registry;
use tend_repo::FakeRepo;
use tend_sdk::{Brief, Scarf, SessionLookup};
use tend_sessions::{EndReason, Parts, Sessions, SpawnSpec};
use tend_state::Writer;
use tend_templates::Templates;
use tend_turns::{Conversations, Launcher, Turns};
use tend_wire::next::{
    Answer, GardenId, Hand, Letter, NewComment, PageBody, PageId, Refusal, RefusalKind, RegionId, ScarfId, SessionId, Subject, TemplateId, Thread,
};
use tend_worktrees::{Root, Worktrees};
use tend_world::{FakeWorld, MachineId};
use tokio::sync::watch;

const PAGE: &str = r#"<h1 id="title">Refunds</h1><p id="cause">Totals drift by a cent.</p>"#;

fn coder() -> ScarfId {
    ScarfId::parse("coder").unwrap()
}

fn page() -> PageId {
    PageId::parse("report").unwrap()
}

fn route() -> Route {
    Route {
        program: ProgramName::parse("pi").unwrap(),
        credential: Credential::Tag(CredentialName::parse("first").unwrap()),
        model: Some(ModelId::parse("anthropic/sonnet").unwrap()),
        effort: None,
    }
}

async fn settle() {
    for _ in 0..1000 {
        tokio::task::yield_now().await;
    }
}

struct NoCatalog;

impl Catalogs for NoCatalog {
    fn read(&self) -> tend_world::BoxFuture<'_, Result<Catalog, String>> {
        async { Ok(Catalog::default()) }.boxed()
    }
}

struct NoRender;

impl Renderer for NoRender {
    fn render<'a>(&'a self, _board: &'a BoardRef, _view: &'a BoardView) -> BoxFuture<'a, Result<Png, String>> {
        async { Err("no renderer here".to_owned()) }.boxed()
    }
}

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> tend_programs::BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async { Err(LaunchRefusal::Missing("no switch here".to_owned())) }.boxed()
    }
}

fn plan() -> LaunchPlan {
    LaunchPlan {
        declared: Default::default(),
        cwd: "/work".into(),
        folder: "/tend/conversations/session".into(),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: Route { program: ProgramName::parse("claude-code").unwrap(), credential: Credential::Own, model: None, effort: None },
        mcp: McpServer { command: "/bundle/tend-helper".into(), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: None,
        resume: None,
    }
}

/// One daemon's mail, asks and comments, with the code Tendies' answers kept where a test reads them.
struct Daemon {
    writer: Arc<Writer>,
    sessions: Arc<Sessions>,
    boards: Arc<Boards>,
    conversations: Conversations,
    program: FakeProgram,
    turns: Mutex<BTreeMap<SessionId, Turns>>,
    comments: Comments,
}

impl Daemon {
    async fn new() -> Daemon {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let worktrees = Arc::new(Worktrees::new(Arc::new(FakeRepo::default()), Root::parse(Path::new("/home/tend/worktrees")).unwrap()));
        let ladder = Ladder {
            name: LadderName::parse("main").unwrap(),
            rungs: vec![route()],
            rules: LadderRules { return_on_reset: true },
            on_refusal: None,
            serves: vec![coder()],
        };
        let setup =
            Setup { credentials: vec![CredentialSetup { account: Account::of(&route()), resets: Vec::new() }], ladders: vec![ladder], fences: BTreeMap::new() };
        let models = Arc::new(Models::open(world.clone(), PathBuf::from("/data/models.json"), setup, Arc::new(NoCatalog)).await.unwrap());
        let writer = Arc::new(Writer::open(Path::new("/data/state"), &world).await.unwrap().0);
        let sessions = Arc::new(Sessions::new(Parts {
            world: world.clone(),
            writer: writer.clone(),
            machine: MachineId::parse("mac").unwrap(),
            worktrees,
            models,
            turns: Arc::new(FakeTurnEvents::default()),
            launches: std::path::PathBuf::from("/data/launches"),
            never_idle: Default::default(),
            repositories: std::sync::Arc::new(|_: &tend_wire::next::ScarfId, _: &tend_wire::next::GardenId| Ok(None)),
        }));
        let scarf = Scarf {
            id: coder(),
            code_only: false,
            tools: Vec::new(),
            rules: Vec::new(),
            skills: Vec::new(),
            settings: Vec::new(),
            secrets: Vec::new(),
            template: TemplateId::from_static("agent"),
            helpers: Vec::new(),
        };
        let book = Arc::new(Registry::new(Vec::new(), vec![scarf]).unwrap());
        let templates = Arc::new(Templates::new(writer.clone()));
        let boards = Arc::new(Boards::new(writer.clone(), sessions.clone(), templates, book, Arc::new(NoRender)));
        let conversations = Conversations::new(world.clone(), "/data/conversations", Arc::new(NoSwitch));
        let lookup: Arc<dyn SessionLookup> = sessions.clone();
        let mail = Arc::new(Mail::new(lookup.clone(), conversations.clone(), watch::channel(BTreeMap::new()).1, writer.clone(), world.clone()));
        let program = FakeProgram::new(ProgramName::parse("claude-code").unwrap(), Capabilities::default(), world.clone());
        let comments = Comments::new(writer.clone(), boards.clone(), mail, world.ids.clone());
        Daemon { writer, sessions, boards, conversations, program, turns: Mutex::default(), comments }
    }

    /// A live session showing the page `report`, its program running and resting.
    async fn agent(&self) -> SessionId {
        let spec = SpawnSpec {
            scarf: coder(),
            garden: GardenId::parse("billing").unwrap(),
            by: Hand::Tend,
            program: None,
            credential: None,
            model: None,
            brief: Some(Brief::new("draw")),
            skills: Vec::new(),
        };
        let s = self.sessions.spawn(spec).await.unwrap();
        let fill = Fill::Page { page: page(), body: PageBody::Html(PAGE.to_owned()) };
        assert!(matches!(self.boards.fill(&s, &RegionId::parse("card").unwrap(), fill).await, Answer::Done(_)));
        let running = self.program.launch(plan()).await.unwrap();
        let turns = self.conversations.start(s.clone(), running).await;
        self.turns.lock().unwrap().insert(s.clone(), turns);
        settle().await;
        s
    }

    fn turns(&self, s: &SessionId) -> Turns {
        self.turns.lock().unwrap()[s].clone()
    }

    /// Every delivery the agents' programs took, in the order they took them.
    fn deliveries(&self) -> Vec<String> {
        self.program.deliveries().into_iter().map(|d| d.text).collect()
    }

    /// The deliveries that say `words`.
    fn handed(&self, words: &str) -> Vec<String> {
        self.deliveries().into_iter().filter(|text| text.contains(words)).collect()
    }

    async fn send(&self, letter: Letter) -> Answer {
        let answer = self.comments.deliver(Hand::Person, letter).await;
        settle().await;
        answer
    }

    fn threads(&self, s: &SessionId) -> Vec<Thread> {
        self.comments.threads(&Subject::Agent(s.clone()))
    }

    /// Every key of the state document.
    fn keys(&self) -> Vec<String> {
        let doc = self.writer.watch().borrow().clone();
        doc.keys("").map(|key| key.to_string()).collect()
    }
}

fn comments(to: &SessionId, bodies: &[&str]) -> Letter {
    let comment = |body: &&str| NewComment {
        page: page(),
        element: "#cause".to_owned(),
        quote: "Totals drift by a cent.".to_owned(),
        body: (*body).to_owned(),
        mark: None,
    };
    Letter::Comments { to: to.clone(), comments: bodies.iter().map(comment).collect() }
}

fn refused(answer: &Answer) -> Option<RefusalKind> {
    match answer {
        Answer::Refused(Refusal { kind, .. }) => Some(kind.clone()),
        _ => None,
    }
}

// D26 -> D31: a letter's comments are mail.

#[tokio::test]
async fn a_letters_comments_reach_their_session_as_one_delivery_of_mail_never_as_the_persons_words() {
    let d = Daemon::new().await;
    let s = d.agent().await;

    let answer = d.send(comments(&s, &["Round half up here.", "Name the cent in the title."])).await;

    assert_eq!(refused(&answer), None, "{answer:?}");
    let handed = d.handed("Round half up here.");
    assert_eq!(handed.len(), 1, "one delivery for the letter: {:?}", d.deliveries());
    assert!(handed[0].contains("Name the cent in the title."), "both comments ride the one delivery: {handed:?}");
    assert!(handed[0].starts_with("Mail from "), "it came as mail, which is never the person's words (KI-14): {handed:?}");
}

#[tokio::test]
async fn comments_to_a_session_the_person_stopped_wait_in_mail_and_their_threads_are_kept() {
    let d = Daemon::new().await;
    let s = d.agent().await;
    d.turns(&s).stop(Hand::Person).await;
    settle().await;

    let answer = d.send(comments(&s, &["Round half up here."])).await;

    assert_eq!(refused(&answer), None, "mail holds what a stopped session cannot take yet: {answer:?}");
    assert!(d.handed("Round half up here.").is_empty(), "nothing reaches a stopped program");
    let threads = d.threads(&s);
    assert_eq!(threads.len(), 1, "mail took the letter, so its thread is kept: {threads:?}");
    assert!(!threads[0].resolved);

    d.turns(&s).resume(Hand::Person).await;
    settle().await;
    assert_eq!(d.handed("Round half up here.").len(), 1, "Continue delivers the held comments once");
}

#[tokio::test]
async fn comments_to_a_session_that_has_ended_are_refused_gone_and_leave_no_thread() {
    let d = Daemon::new().await;
    let s = d.agent().await;
    d.sessions.end(&s, EndReason::Reported("done".to_owned())).await;
    settle().await;
    let before = d.keys();

    let answer = d.send(comments(&s, &["Round half up here."])).await;

    assert_eq!(refused(&answer), Some(RefusalKind::Gone), "an ended recipient is gone, as mail says: {answer:?}");
    assert!(d.handed("Round half up here.").is_empty());
    assert_eq!(d.keys(), before, "a refused letter writes nothing");
}

#[tokio::test]
async fn the_persons_reply_to_a_stopped_session_waits_in_mail_and_shows_on_its_thread() {
    let d = Daemon::new().await;
    let s = d.agent().await;
    d.send(comments(&s, &["Round half up here."])).await;
    let thread = d.threads(&s).remove(0);
    d.turns(&s).stop(Hand::Person).await;
    settle().await;

    let answer = d.comments.reply(Hand::Person, &thread.id, "Any news on the cent?".to_owned()).await;
    settle().await;

    assert_eq!(refused(&answer), None, "{answer:?}");
    let replies = d.threads(&s).remove(0).replies;
    assert_eq!(replies.len(), 1, "{replies:?}");
    assert_eq!(replies[0].from, Hand::Person);
    assert!(d.handed("Any news on the cent?").is_empty());
    d.turns(&s).resume(Hand::Person).await;
    settle().await;
    assert_eq!(d.handed("Any news on the cent?").len(), 1, "Continue delivers the reply once");
}
