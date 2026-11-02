#![allow(clippy::unwrap_used, clippy::expect_used)]
//! D31 on D21's pages over the real D11 and D1 in memory, with the real D26 and D27 delivering into
//! the real D5 driven by `FakeProgram`, on a manual clock.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::future::BoxFuture;
use serde_json::Value;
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
    Answer, Answering, Ask, AskId, AskOption, Asker, GardenId, Hand, Letter, Mark, NewComment, PageBody, PageId, Point, Question, Refusal, RefusalKind,
    RegionId, Reply, ScarfId, SessionId, Subject, TemplateId, Thread, ThreadId, Wait,
};
use tend_worktrees::{Root, Worktrees};
use tend_world::{Clock, FakeWorld, MachineId};
use tokio::sync::{mpsc, watch};

const PAGE: &str = r#"<h1 id="title">Refunds</h1><p id="cause">Totals drift by a cent.</p><a data-board-session="s-2">the reviewer</a>"#;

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

struct Bench {
    fake: FakeWorld,
    writer: Arc<Writer>,
    sessions: Arc<Sessions>,
    boards: Arc<Boards>,
    asks: Arc<Asks>,
    conversations: Conversations,
    program: FakeProgram,
    turns: Mutex<Vec<Turns>>,
    comments: Comments,
}

impl Bench {
    async fn new() -> Bench {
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
        let comments = Comments::new(writer.clone(), boards.clone(), mail, asks.clone(), world.ids.clone());
        Bench { fake, writer, sessions, boards, asks, conversations, program, turns: Mutex::default(), comments }
    }

    /// A live session whose board shows the page `report`, its program not running.
    async fn drawer(&self) -> SessionId {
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
        s
    }

    /// A drawer whose program runs and rests.
    async fn agent(&self) -> SessionId {
        let s = self.drawer().await;
        let running = self.program.launch(plan()).await.unwrap();
        let turns = self.conversations.start(s.clone(), running).await;
        self.turns.lock().unwrap().push(turns);
        settle().await;
        s
    }

    /// The messages the agents were handed that say `words`.
    fn handed(&self, words: &str) -> Vec<String> {
        self.program.deliveries().into_iter().map(|d| d.text).filter(|text| text.contains(words)).collect()
    }

    fn raise(&self, s: &SessionId, ask: &str) -> AskId {
        let now = self.fake.clock.wall();
        let option = |label: &str| AskOption { label: label.to_owned(), consequence: "fine".to_owned(), lean: false, whole: None };
        let ask = Ask {
            id: AskId::parse(ask).unwrap(),
            from: Asker::Session(s.clone()),
            context: "fixing the totals".to_owned(),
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

    async fn send(&self, letter: Letter) -> Answer {
        let answer = self.comments.deliver(Hand::Person, letter).await;
        settle().await;
        answer
    }

    fn threads(&self, s: &SessionId) -> Vec<Thread> {
        self.comments.threads(&Subject::Agent(s.clone()))
    }

    /// Every part of the state document, as its text.
    fn document(&self) -> String {
        let doc = self.writer.watch().borrow().clone();
        doc.keys("").map(|key| doc.get::<Value>(key).unwrap().map(|v| v.to_string()).unwrap_or_default()).collect::<Vec<_>>().join("\n")
    }
}

fn comment(element: &str, body: &str) -> NewComment {
    NewComment { page: page("report"), element: element.to_owned(), quote: "Totals drift by a cent.".to_owned(), body: body.to_owned(), mark: None }
}

fn answering(ask: &AskId, value: &str) -> Answering {
    Answering { ask: ask.clone(), values: vec![value.to_owned()] }
}

fn kind(answer: &Answer) -> RefusalKind {
    match answer {
        Answer::Refused(Refusal { kind, .. }) => kind.clone(),
        other => panic!("not refused: {other:?}"),
    }
}

// traces: D31 keep "Send delivers every draft on a board as one message per recipient"
#[tokio::test]
async fn every_comment_of_a_send_reaches_its_session_as_one_message_and_each_becomes_an_open_thread() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    let arrow = Mark::Arrow { from: Point { x: 0.0, y: 0.0 }, to: Point { x: 40.0, y: 8.5 } };
    let marked = NewComment { mark: Some(arrow.clone()), ..comment("#cause", "Round before you sum.") };

    let sent = bench.send(Letter::Comments { to: s.clone(), comments: vec![marked, comment("[data-board-session=\"s-2\"]", "Ask them first.")] }).await;

    assert!(matches!(sent, Answer::Done(_)), "{sent:?}");
    let letters = bench.handed("The person left 2 comments");
    assert_eq!(letters.len(), 1, "one message for the whole letter");
    assert!(letters[0].contains("Round before you sum.") && letters[0].contains("Ask them first."), "{letters:?}");
    let threads = bench.threads(&s);
    assert_eq!(threads.iter().map(|t| t.body.as_str()).collect::<Vec<_>>(), ["Round before you sum.", "Ask them first."]);
    assert!(threads.iter().all(|t| t.session == s && t.page == page("report") && !t.resolved && t.replies.is_empty()));
    assert_eq!(threads[0].element, "#cause");
    assert_eq!(threads[0].quote, "Totals drift by a cent.");
    assert_eq!(threads[0].mark, Some(arrow), "the mark rides on its thread");
    assert!(letters[0].contains(threads[0].id.as_str()) && letters[0].contains(threads[1].id.as_str()), "the session can name each thread");
}

// traces: D31 keep "a failing recipient keeps its drafts"
#[tokio::test]
async fn a_recipient_that_cannot_take_the_letter_refuses_it_whole_and_no_thread_is_kept() {
    let bench = Bench::new().await;
    let silent = bench.drawer().await;
    let s = bench.agent().await;

    let unreachable = bench.send(Letter::Comments { to: silent.clone(), comments: vec![comment("#cause", "Round first.")] }).await;
    let elsewhere = NewComment { page: page("plan"), ..comment("#cause", "Not on this page.") };
    let undrawn = bench.send(Letter::Comments { to: s.clone(), comments: vec![comment("#cause", "Fine."), elsewhere] }).await;

    assert_eq!(kind(&unreachable), RefusalKind::Unreachable, "{unreachable:?}");
    assert_eq!(kind(&undrawn), RefusalKind::Invalid, "{undrawn:?}");
    assert!(bench.threads(&silent).is_empty() && bench.threads(&s).is_empty(), "a refused letter keeps no thread");
    assert!(bench.handed("The person left").is_empty(), "and sends nothing of itself");
}

#[tokio::test]
async fn only_the_person_sends_a_letter_and_any_other_hand_is_denied_with_nothing_delivered() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    let ask = bench.raise(&s, "ask-1");
    let letters = || {
        [
            Letter::Comments { to: s.clone(), comments: vec![comment("#cause", "Round first.")] },
            Letter::Answers { to: Asker::Session(s.clone()), answers: vec![answering(&ask, "Round")] },
        ]
    };

    for by in [Hand::Tend, Hand::Session(s.clone())] {
        for letter in letters() {
            let answer = bench.comments.deliver(by.clone(), letter).await;
            assert_eq!(kind(&answer), RefusalKind::Denied, "{by:?}: {answer:?}");
        }
    }

    settle().await;
    assert!(bench.program.deliveries().is_empty() && bench.threads(&s).is_empty(), "a denied letter delivers nothing");
    assert_eq!(bench.open(), [ask]);
}

// traces: D31 not "Shape anchors"
#[tokio::test]
async fn a_comment_anchors_on_an_element_by_its_id_or_board_attribute_never_on_a_shape_or_a_place() {
    let bench = Bench::new().await;
    let s = bench.agent().await;

    for anchor in ["shape:box-1", "@120,40", "", "#", "p#cause", "div > p", "[data-board-session]", "[class=\"x\"]"] {
        let answer = bench.send(Letter::Comments { to: s.clone(), comments: vec![comment(anchor, "Here.")] }).await;
        assert_eq!(kind(&answer), RefusalKind::Invalid, "{anchor:?} is no element");
    }
    for anchor in ["#cause", "[data-board-session=\"s-2\"]"] {
        let answer = bench.send(Letter::Comments { to: s.clone(), comments: vec![comment(anchor, "Here.")] }).await;
        assert!(matches!(answer, Answer::Done(_)), "{anchor:?}: {answer:?}");
    }
    assert_eq!(bench.threads(&s).len(), 2);
}

// traces: D31 keep "with every ask answered in one change"
#[tokio::test]
async fn drafted_answers_answer_every_open_ask_they_name_or_none_of_them() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    let other = bench.agent().await;
    let (first, second, theirs) = (bench.raise(&s, "ask-1"), bench.raise(&s, "ask-2"), bench.raise(&other, "ask-3"));

    let stray = bench.send(Letter::Answers { to: Asker::Session(s.clone()), answers: vec![answering(&first, "Round"), answering(&theirs, "Round")] }).await;
    let twice = bench.send(Letter::Answers { to: Asker::Session(s.clone()), answers: vec![answering(&first, "Round"), answering(&first, "Truncate")] }).await;
    assert_eq!(kind(&stray), RefusalKind::Gone, "an ask another session raised is not this asker's: {stray:?}");
    assert_eq!(kind(&twice), RefusalKind::Invalid, "an ask is answered once a letter: {twice:?}");
    assert_eq!(bench.open(), [first.clone(), second.clone(), theirs.clone()], "a refused letter answers nothing");

    let answered =
        bench.send(Letter::Answers { to: Asker::Session(s.clone()), answers: vec![answering(&first, "Round"), answering(&second, "Truncate")] }).await;
    assert!(matches!(answered, Answer::Done(_)), "{answered:?}");
    assert_eq!(bench.open(), [theirs]);
    bench.pass(UNDO).await;
    assert_eq!(bench.handed("Which way for ask-1? → Round").len(), 1);
    assert_eq!(bench.handed("Which way for ask-2? → Truncate").len(), 1);
}

// traces: D31 keep "answers to the asker first, then comments"
#[tokio::test]
async fn a_sends_answers_reach_the_asker_before_its_comments() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    let ask = bench.raise(&s, "ask-1");

    bench.send(Letter::Answers { to: Asker::Session(s.clone()), answers: vec![answering(&ask, "Round")] }).await;
    bench.send(Letter::Comments { to: s.clone(), comments: vec![comment("#cause", "Round first.")] }).await;
    bench.pass(UNDO).await;

    let order: Vec<String> = bench.program.deliveries().into_iter().map(|d| d.text).collect();
    let answer_at = order.iter().position(|text| text.contains("Which way for ask-1? → Round"));
    let comment_at = order.iter().position(|text| text.contains("Round first."));
    assert!(answer_at.is_some() && answer_at < comment_at, "{order:?}");
}

// traces: D31 keep "sign-in and secret answers are never drafted or written down, they send at once"
#[tokio::test]
async fn an_answer_a_letter_carries_is_never_written_into_the_state_document() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    let ask = bench.raise(&s, "ask-1");

    let answered = bench.send(Letter::Answers { to: Asker::Session(s.clone()), answers: vec![answering(&ask, "hunter2-swordfish")] }).await;
    bench.send(Letter::Comments { to: s.clone(), comments: vec![comment("#cause", "Round first.")] }).await;
    bench.pass(UNDO).await;

    assert!(matches!(answered, Answer::Done(_)), "{answered:?}");
    assert_eq!(bench.handed("hunter2-swordfish").len(), 1, "the asker has it");
    let document = bench.document();
    assert!(document.contains("Round first."), "the threads are kept");
    assert!(!document.contains("hunter2-swordfish"), "the answer is not: {document}");
}

#[tokio::test]
async fn the_persons_reply_reaches_the_session_and_the_sessions_own_reply_shows_on_its_thread() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    bench.send(Letter::Comments { to: s.clone(), comments: vec![comment("#cause", "Round first.")] }).await;
    let t = bench.threads(&s)[0].id.clone();

    let theirs = bench.comments.reply(Hand::Session(s.clone()), &t, "Rounded per line.".to_owned()).await;
    let mine = bench.comments.reply(Hand::Person, &t, "Per total, please.".to_owned()).await;
    settle().await;

    assert!(matches!((&theirs, &mine), (Answer::Done(_), Answer::Done(_))), "{theirs:?} {mine:?}");
    let replies = &bench.threads(&s)[0].replies;
    assert_eq!(
        replies,
        &[Reply { from: Hand::Session(s.clone()), body: "Rounded per line.".to_owned() }, Reply { from: Hand::Person, body: "Per total, please.".to_owned() }]
    );
    assert_eq!(bench.handed("Per total, please.").len(), 1, "the person's reply goes to the session");
    assert!(bench.handed("Rounded per line.").is_empty(), "the session's own reply is not mailed back to it");
}

#[tokio::test]
async fn only_the_threads_session_or_the_person_resolves_it_and_it_stays_resolved() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    let other = bench.agent().await;
    bench.send(Letter::Comments { to: s.clone(), comments: vec![comment("#cause", "Round first."), comment("#title", "Name it.")] }).await;
    let [first, second] = [0, 1].map(|n| bench.threads(&s)[n].id.clone());

    let denied = bench.comments.resolve(Hand::Session(other.clone()), &first).await;
    let denied_reply = bench.comments.reply(Hand::Session(other), &first, "Mine now.".to_owned()).await;
    assert_eq!(kind(&denied), RefusalKind::Denied);
    assert_eq!(kind(&denied_reply), RefusalKind::Denied);
    assert!(bench.threads(&s).iter().all(|t| !t.resolved && t.replies.is_empty()));

    assert!(matches!(bench.comments.resolve(Hand::Session(s.clone()), &first).await, Answer::Done(_)));
    assert!(matches!(bench.comments.resolve(Hand::Person, &second).await, Answer::Done(_)));
    let mut doc = bench.writer.watch();
    doc.borrow_and_update();
    assert!(matches!(bench.comments.resolve(Hand::Person, &second).await, Answer::Done(_)));
    assert!(!doc.has_changed().unwrap(), "resolving again writes nothing");
    assert!(bench.threads(&s).iter().all(|t| t.resolved));
}

#[tokio::test]
async fn a_thread_nobody_sent_is_unknown_naming_the_closest_ones() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    bench.send(Letter::Comments { to: s.clone(), comments: vec![comment("#cause", "Round first.")] }).await;
    let sent = bench.threads(&s)[0].id.clone();
    let typo = ThreadId::parse(format!("{sent}x")).unwrap();

    let answer = bench.comments.resolve(Hand::Person, &typo).await;

    assert_eq!(kind(&answer), RefusalKind::Unknown { closest: vec![sent.to_string()] });
}

#[tokio::test]
async fn threads_are_read_per_agent_board_so_another_sessions_page_of_the_same_id_shows_none() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    let other = bench.agent().await;
    bench.send(Letter::Comments { to: s.clone(), comments: vec![comment("#cause", "Round first.")] }).await;

    assert_eq!(bench.threads(&s).len(), 1);
    assert!(bench.threads(&other).is_empty(), "{other} drew a page called report too");
    assert!(bench.comments.threads(&Subject::Home).is_empty());
}
