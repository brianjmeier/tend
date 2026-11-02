#![allow(clippy::unwrap_used, clippy::expect_used)]
//! The edge D31 -> A18, from A18's side: what the app's Send, Reply and Resolve hand D31 through
//! R1's `Outbox`, and the threads D31 serves back into `Data.threads`, which A18's pending state
//! gives way to. D31 runs over the real D21, D11 and D1 in memory, with the real D26 and D27
//! delivering into the real D5 driven by `FakeProgram`, on a manual clock.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_asks::{Asks, UNDO};
use tend_boards::{BoardView, Boards, Fill, Png, Renderer};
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
use tend_sessions::{Parts, Sessions, SpawnSpec};
use tend_state::Writer;
use tend_templates::Templates;
use tend_turns::{Conversations, Launcher, Turns};
use tend_wire::next::{
    Answer, Answering, Ask, AskId, AskOption, Asker, GardenId, Hand, Letter, Mark, NewComment, PageBody, PageId, Point, Question, Rect, Refusal, RegionId,
    Reply, ScarfId, SessionId, Subject, TemplateId, Thread, ThreadId, Wait,
};
use tend_worktrees::{Root, Worktrees};
use tend_world::{Clock, FakeWorld, MachineId};
use tokio::sync::{mpsc, watch};

/// A page as a session draws it: elements with ids, one whose id A14's measuring script escapes
/// (`CSS.escape("totals.v2")` is `totals\.v2`, `CSS.escape("2024-q1")` is `\32 024-q1`), and one
/// anchored by a `data-board-*` attribute.
const PAGE: &str =
    r#"<h1 id="title">Refunds</h1><p id="totals.v2">Totals drift by a cent.</p><td id="2024-q1">Q1</td><a data-board-session="s-2">the other session</a>"#;

fn coder() -> ScarfId {
    ScarfId::parse("coder").unwrap()
}

fn page(name: &str) -> PageId {
    PageId::parse(name).unwrap()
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
    fn render<'a>(&'a self, _board: &'a BoardView) -> BoxFuture<'a, Result<Png, String>> {
        async { Err("no renderer in these tests".to_owned()) }.boxed()
    }
}

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> tend_programs::BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async { Err(LaunchRefusal::Missing("no switch in these tests".to_owned())) }.boxed()
    }
}

fn plan() -> LaunchPlan {
    LaunchPlan {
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

struct App {
    fake: FakeWorld,
    sessions: Arc<Sessions>,
    boards: Arc<Boards>,
    asks: Arc<Asks>,
    conversations: Conversations,
    program: FakeProgram,
    turns: Mutex<Vec<Turns>>,
    comments: Comments,
}

impl App {
    async fn new() -> App {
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
            terminal: Arc::new(tend_terminal::FakeTerminal::default()),
            turns: Arc::new(FakeTurnEvents::default()),
            launches: std::path::PathBuf::from("/data/launches"),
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
        };
        let book = Arc::new(Registry::new(Vec::new(), vec![scarf]).unwrap());
        let templates = Arc::new(Templates::new(writer.clone()));
        let boards = Arc::new(Boards::new(writer.clone(), sessions.clone(), templates, book, Arc::new(NoRender)));
        let conversations = Conversations::new(world.clone(), "/data/conversations", Arc::new(NoSwitch));
        let lookup: Arc<dyn SessionLookup> = sessions.clone();
        let mail = Arc::new(Mail::new(lookup.clone(), conversations.clone(), watch::channel(BTreeMap::new()).1, world.clone()));
        let (tendies, _) = mpsc::unbounded_channel();
        let asks = Arc::new(Asks::new(lookup, conversations.clone(), watch::channel(BTreeMap::new()).1, tendies, world.clone()));
        let program = FakeProgram::new(ProgramName::parse("claude-code").unwrap(), Capabilities::default(), world.clone());
        let comments = Comments::new(writer, boards.clone(), mail, asks.clone(), world.ids.clone());
        App { fake, sessions, boards, asks, conversations, program, turns: Mutex::default(), comments }
    }

    /// A live session whose board shows the page `report`, its program running and resting.
    async fn agent(&self) -> SessionId {
        let spec = SpawnSpec {
            scarf: coder(),
            garden: GardenId::parse("billing").unwrap(),
            by: Hand::Tend,
            program: None,
            credential: None,
            brief: Some(Brief::new("draw")),
            skills: Vec::new(),
        };
        let s = self.sessions.spawn(spec).await.unwrap();
        let fill = Fill::Page { page: page("report"), body: PageBody::Html(PAGE.to_owned()) };
        assert!(matches!(self.boards.fill(&s, &RegionId::parse("card").unwrap(), fill).await, Answer::Done(_)));
        let running = self.program.launch(plan()).await.unwrap();
        let turns = self.conversations.start(s.clone(), running).await;
        self.turns.lock().unwrap().push(turns);
        settle().await;
        s
    }

    /// Every message the agents were handed, in the order they took them.
    fn handed(&self) -> Vec<String> {
        self.program.deliveries().into_iter().map(|d| d.text).collect()
    }

    fn handed_saying(&self, words: &str) -> Vec<String> {
        self.handed().into_iter().filter(|text| text.contains(words)).collect()
    }

    fn raise(&self, s: &SessionId, ask: &str) -> AskId {
        let now = self.fake.clock.wall();
        let option = |label: &str| AskOption { label: label.to_owned(), consequence: "fine".to_owned(), lean: false, whole: None };
        let ask = Ask {
            id: AskId::parse(ask).unwrap(),
            from: Asker::Session(s.clone()),
            context: "the totals".to_owned(),
            questions: vec![Question { question: format!("Which way for {ask}?"), options: vec![option("Round"), option("Truncate")] }],
            wait: Wait::Blocks,
            raised_at: now,
            answer_by: now.checked_add(Duration::from_secs(3600)).unwrap(),
        };
        self.asks.raise(&Hand::Session(s.clone()), ask).unwrap()
    }

    fn open(&self) -> Vec<AskId> {
        self.asks.here().into_iter().map(|ask| ask.id).collect()
    }

    async fn pass(&self, by: Duration) {
        self.fake.clock.advance(by);
        settle().await;
    }

    /// What A18's Send hands D31 for one recipient, through R1's `Outbox::deliver`.
    async fn send(&self, letter: Letter) -> Answer {
        let answer = self.comments.deliver(Hand::Person, letter).await;
        settle().await;
        answer
    }

    /// What `Data.threads` holds for a live session, as R1 reads it.
    fn threads(&self, s: &SessionId) -> Vec<Thread> {
        self.comments.threads(&Subject::Agent(s.clone()))
    }
}

fn comment(element: &str, body: &str, mark: Option<Mark>) -> NewComment {
    NewComment { page: page("report"), element: element.to_owned(), quote: "Totals drift by a cent.".to_owned(), body: body.to_owned(), mark }
}

fn ring() -> Mark {
    Mark::Ring(Rect { x: -4.0, y: -2.5, w: 120.0, h: 28.0 })
}

/// The words A18 shows for a refusal: `Outbox` maps `Refused(why)` to `Err(why)`.
fn refused_words(answer: &Answer) -> String {
    match answer {
        Answer::Refused(Refusal { why, .. }) => why.clone(),
        other => panic!("not refused: {other:?}"),
    }
}

fn done(answer: &Answer) -> bool {
    matches!(answer, Answer::Done(_))
}

#[tokio::test]
async fn a_send_hands_one_session_one_message_and_every_comment_comes_back_as_an_open_thread_as_drawn() {
    let app = App::new().await;
    let s = app.agent().await;
    let arrow = Mark::Arrow { from: Point { x: 0.0, y: 0.0 }, to: Point { x: 40.5, y: 12.0 } };
    let letter = Letter::Comments {
        to: s.clone(),
        comments: vec![
            comment("#title", "Name the currency in the heading.", Some(arrow.clone())),
            comment(r#"[data-board-session="s-2"]"#, "Ask this session about rounding.", Some(ring())),
        ],
    };

    assert!(done(&app.send(letter).await));

    let both: Vec<String> = app.handed_saying("Name the currency").into_iter().filter(|text| text.contains("Ask this session about rounding")).collect();
    assert_eq!(both.len(), 1, "one message for the recipient, carrying both comments: {:?}", app.handed());
    let threads = app.threads(&s);
    assert_eq!(threads.len(), 2);
    assert_ne!(threads[0].id, threads[1].id);
    let open = |t: &Thread, element: &str, body: &str, mark: Mark| Thread {
        id: t.id.clone(),
        session: s.clone(),
        page: page("report"),
        element: element.to_owned(),
        quote: "Totals drift by a cent.".to_owned(),
        body: body.to_owned(),
        replies: Vec::new(),
        resolved: false,
        mark: Some(mark),
    };
    assert_eq!(
        threads,
        vec![
            open(&threads[0], "#title", "Name the currency in the heading.", arrow),
            open(&threads[1], r#"[data-board-session="s-2"]"#, "Ask this session about rounding.", ring()),
        ]
    );
}

#[tokio::test]
async fn a_comment_on_an_id_the_app_measured_with_css_escape_is_taken_as_the_app_wrote_it() {
    let app = App::new().await;
    let s = app.agent().await;
    let letter = Letter::Comments { to: s.clone(), comments: vec![comment(r"#totals\.v2", "Which totals?", None)] };

    let answer = app.send(letter).await;

    assert!(done(&answer), "{answer:?}");
    assert_eq!(app.threads(&s).iter().map(|t| t.element.as_str()).collect::<Vec<_>>(), vec![r"#totals\.v2"]);
}

#[tokio::test]
async fn a_comment_on_an_id_that_starts_with_a_digit_is_taken_as_css_escape_wrote_it() {
    let app = App::new().await;
    let s = app.agent().await;
    let letter = Letter::Comments { to: s.clone(), comments: vec![comment(r"#\32 024-q1", "Is Q1 closed?", None)] };

    let answer = app.send(letter).await;

    assert!(done(&answer), "{answer:?}");
    assert_eq!(app.threads(&s).iter().map(|t| t.element.as_str()).collect::<Vec<_>>(), vec![r"#\32 024-q1"]);
}

#[tokio::test]
async fn a_letter_one_comment_of_which_cannot_land_is_refused_whole_with_words_and_leaves_no_thread_and_no_message() {
    let app = App::new().await;
    let s = app.agent().await;
    let before = app.handed().len();
    let elsewhere = NewComment { page: page("notes"), ..comment("#title", "On a page it never drew.", None) };
    let letter = Letter::Comments { to: s.clone(), comments: vec![comment("#title", "Keep me as a draft.", None), elsewhere] };

    let answer = app.send(letter).await;

    assert!(!refused_words(&answer).trim().is_empty(), "A18 shows the refusal's words");
    assert!(app.threads(&s).is_empty());
    assert_eq!(app.handed().len(), before);
}

#[tokio::test]
async fn a_letter_to_a_session_that_is_not_there_is_refused_with_words() {
    let app = App::new().await;
    let gone = SessionId::parse("s-gone").unwrap();
    let letter = Letter::Comments { to: gone.clone(), comments: vec![comment("#title", "Anyone?", None)] };

    let answer = app.send(letter).await;

    assert!(!refused_words(&answer).trim().is_empty());
    assert!(app.threads(&gone).is_empty());
}

#[tokio::test]
async fn an_answers_letter_naming_an_ask_that_is_not_open_answers_none_and_a_whole_one_answers_all() {
    let app = App::new().await;
    let s = app.agent().await;
    let first = app.raise(&s, "a-1");
    let second = app.raise(&s, "a-2");
    let answering = |ask: &AskId| Answering { ask: ask.clone(), values: vec!["Round".to_owned()] };
    let stale = Letter::Answers { to: Asker::Session(s.clone()), answers: vec![answering(&first), answering(&AskId::parse("a-9").unwrap())] };

    assert!(!refused_words(&app.send(stale).await).trim().is_empty());
    app.pass(UNDO + Duration::from_secs(1)).await;
    assert_eq!(app.open(), vec![first.clone(), second.clone()], "a refused letter answers none of its asks");

    let whole = Letter::Answers { to: Asker::Session(s.clone()), answers: vec![answering(&first), answering(&second)] };
    assert!(done(&app.send(whole).await));
    app.pass(UNDO + Duration::from_secs(1)).await;
    assert!(app.open().is_empty());
}

#[tokio::test]
async fn the_asker_reads_the_answers_of_a_send_before_its_comments() {
    let app = App::new().await;
    let s = app.agent().await;
    let ask = app.raise(&s, "a-1");
    let answers = Letter::Answers { to: Asker::Session(s.clone()), answers: vec![Answering { ask, values: vec!["Truncate".to_owned()] }] };
    let comments = Letter::Comments { to: s.clone(), comments: vec![comment("#title", "Rename the heading after you round.", None)] };

    assert!(done(&app.send(answers).await));
    assert!(done(&app.send(comments).await));
    app.pass(UNDO + Duration::from_secs(1)).await;

    let handed = app.handed();
    let answer_at = handed.iter().position(|text| text.contains("Truncate")).expect("the answer reached the asker");
    let comment_at = handed.iter().position(|text| text.contains("Rename the heading")).expect("the comment reached the asker");
    assert!(answer_at < comment_at, "the answer came after the comment: {handed:?}");
}

#[tokio::test]
async fn the_persons_reply_reaches_the_session_and_its_thread_holds_it_from_the_person_with_the_same_words() {
    let app = App::new().await;
    let s = app.agent().await;
    assert!(done(&app.send(Letter::Comments { to: s.clone(), comments: vec![comment("#title", "Which currency?", None)] }).await));
    let thread = app.threads(&s)[0].id.clone();

    assert!(done(&app.comments.reply(Hand::Person, &thread, "Euros, please.".to_owned()).await));
    settle().await;

    assert_eq!(app.threads(&s)[0].replies, vec![Reply { from: Hand::Person, body: "Euros, please.".to_owned() }]);
    assert_eq!(app.handed_saying("Euros, please.").len(), 1);
}

#[tokio::test]
async fn the_person_resolves_a_thread_the_threads_still_serve_it_resolved_and_resolving_again_changes_nothing() {
    let app = App::new().await;
    let s = app.agent().await;
    let letter = Letter::Comments { to: s.clone(), comments: vec![comment("#title", "Done?", Some(ring())), comment(r"#totals\.v2", "Still open.", None)] };
    assert!(done(&app.send(letter).await));
    let thread = app.threads(&s)[0].id.clone();

    assert!(done(&app.comments.resolve(Hand::Person, &thread).await));
    let once = app.threads(&s);
    assert!(done(&app.comments.resolve(Hand::Person, &thread).await));

    assert_eq!(once.iter().map(|t| (t.body.as_str(), t.resolved)).collect::<Vec<_>>(), vec![("Done?", true), ("Still open.", false)]);
    assert_eq!(once[0].mark, Some(ring()), "the mark stays with its thread; A18 hides both");
    assert_eq!(app.threads(&s), once);
}

#[tokio::test]
async fn a_reply_or_resolve_on_a_thread_nobody_sent_is_refused_with_words() {
    let app = App::new().await;
    let s = app.agent().await;
    assert!(done(&app.send(Letter::Comments { to: s.clone(), comments: vec![comment("#title", "Real one.", None)] }).await));
    let nobody = ThreadId::parse("t-nobody").unwrap();

    assert!(!refused_words(&app.comments.reply(Hand::Person, &nobody, "Hello?".to_owned()).await).trim().is_empty());
    assert!(!refused_words(&app.comments.resolve(Hand::Person, &nobody).await).trim().is_empty());
    assert_eq!(app.threads(&s).iter().map(|t| (t.resolved, t.replies.len())).collect::<Vec<_>>(), vec![(false, 0)]);
}

#[tokio::test]
async fn threads_are_keyed_by_session_page_and_element_so_another_sessions_page_of_the_same_id_never_shows_them() {
    let app = App::new().await;
    let one = app.agent().await;
    let two = app.agent().await;
    assert!(done(&app.send(Letter::Comments { to: one.clone(), comments: vec![comment("#title", "For the first.", None)] }).await));
    assert!(done(&app.send(Letter::Comments { to: two.clone(), comments: vec![comment("#title", "For the second.", None)] }).await));

    let first: Vec<(SessionId, String)> = app.threads(&one).into_iter().map(|t| (t.session, t.body)).collect();
    let second: Vec<(SessionId, String)> = app.threads(&two).into_iter().map(|t| (t.session, t.body)).collect();

    assert_eq!(first, vec![(one.clone(), "For the first.".to_owned())]);
    assert_eq!(second, vec![(two.clone(), "For the second.".to_owned())]);
    assert_eq!(app.handed_saying("For the first.").len(), 1);
    assert_eq!(app.handed_saying("For the second.").len(), 1);
}
