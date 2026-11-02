#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K6's side of D26 -> D31 and D27 -> D31: what D31 needs of mail and asks, and what mail and asks
//! need D31 to keep, over the real D26 and D27 delivering into the real D5 driven by `FakeProgram`,
//! D21's pages over the real D11 and D1 in memory, on a manual clock.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_asks::{AnswerBody, Asks, UNDO};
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
use tend_sessions::{EndReason, Parts, Sessions, SpawnSpec};
use tend_state::Writer;
use tend_templates::Templates;
use tend_turns::{Conversations, Launcher, Turns};
use tend_wire::next::{
    Answer, Answered, AnsweredBy, Answering, Ask, AskId, AskOption, Asker, GardenId, Hand, Letter, NewComment, PageBody, PageId, Question, Refusal,
    RefusalKind, RegionId, ScarfId, SessionId, Subject, TemplateId, TendyId, Thread, Wait,
};
use tend_worktrees::{Root, Worktrees};
use tend_world::{Clock, FakeWorld, MachineId};
use tokio::sync::{mpsc, watch};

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
    fn render<'a>(&'a self, _board: &'a BoardView) -> BoxFuture<'a, Result<Png, String>> {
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
    fake: FakeWorld,
    writer: Arc<Writer>,
    sessions: Arc<Sessions>,
    boards: Arc<Boards>,
    asks: Arc<Asks>,
    conversations: Conversations,
    program: FakeProgram,
    turns: Mutex<BTreeMap<SessionId, Turns>>,
    tendies: Mutex<mpsc::UnboundedReceiver<(TendyId, Answered)>>,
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
        let (to_rules, tendies) = mpsc::unbounded_channel();
        let asks = Arc::new(Asks::new(lookup, conversations.clone(), watch::channel(BTreeMap::new()).1, to_rules, world.clone()));
        let program = FakeProgram::new(ProgramName::parse("claude-code").unwrap(), Capabilities::default(), world.clone());
        let comments = Comments::new(writer.clone(), boards.clone(), mail, asks.clone(), world.ids.clone());
        Daemon { fake, writer, sessions, boards, asks, conversations, program, turns: Mutex::default(), tendies: Mutex::new(tendies), comments }
    }

    /// A live session showing the page `report`, its program running and resting.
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

    fn ask(&self, id: &str) -> Ask {
        let now = self.fake.clock.wall();
        let option = |label: &str| AskOption { label: label.to_owned(), consequence: "fine".to_owned(), lean: false, whole: None };
        Ask {
            id: AskId::parse(id).unwrap(),
            from: Asker::Session(SessionId::parse("s-anyone").unwrap()),
            context: "fixing the totals".to_owned(),
            questions: vec![Question { question: format!("Which way for {id}?"), options: vec![option("Round"), option("Truncate")] }],
            wait: Wait::Blocks,
            raised_at: now,
            answer_by: now.checked_add(Duration::from_secs(3600)).unwrap(),
        }
    }

    fn raise(&self, by: Hand, id: &str) -> AskId {
        self.asks.raise(&by, self.ask(id)).unwrap()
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

fn answers(to: Asker, values: &[(&AskId, &str)]) -> Letter {
    Letter::Answers { to, answers: values.iter().map(|(ask, value)| Answering { ask: (*ask).clone(), values: vec![(*value).to_owned()] }).collect() }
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

// D27 -> D31: a letter's answers are the person's answers to open asks.

#[tokio::test]
async fn an_answer_a_letter_carries_reaches_its_asker_once_as_the_persons() {
    let d = Daemon::new().await;
    let s = d.agent().await;
    let ask = d.raise(Hand::Session(s.clone()), "a-rounding");

    let answer = d.send(answers(Asker::Session(s.clone()), &[(&ask, "Round")])).await;
    d.pass(UNDO * 2).await;

    assert_eq!(refused(&answer), None, "{answer:?}");
    let handed = d.handed("Answer to your ask a-rounding");
    assert_eq!(handed.len(), 1, "{:?}", d.deliveries());
    assert!(handed[0].contains("Round") && handed[0].contains("Answered by the person."), "{handed:?}");
    assert!(!d.open().contains(&ask), "an answered ask is no longer open");
}

#[tokio::test]
async fn a_sends_answers_reach_the_asker_before_the_comments_it_carries_for_that_session() {
    let d = Daemon::new().await;
    let s = d.agent().await;
    let ask = d.raise(Hand::Session(s.clone()), "a-rounding");

    let answered = d.send(answers(Asker::Session(s.clone()), &[(&ask, "Round")])).await;
    let commented = d.send(comments(&s, &["And name the cent in the title."])).await;
    d.pass(UNDO * 2).await;

    assert_eq!((refused(&answered), refused(&commented)), (None, None));
    let order = d.deliveries();
    let answer_at = order.iter().position(|text| text.contains("Answer to your ask a-rounding"));
    let comment_at = order.iter().position(|text| text.contains("And name the cent in the title."));
    assert!(answer_at.is_some() && comment_at.is_some(), "{order:?}");
    assert!(answer_at < comment_at, "answers to the asker first, then comments: {order:?}");
}

#[tokio::test]
async fn a_letter_naming_a_withdrawn_ask_answers_none_and_its_asker_hears_nothing() {
    let d = Daemon::new().await;
    let s = d.agent().await;
    let kept = d.raise(Hand::Session(s.clone()), "a-rounding");
    let gone = d.raise(Hand::Session(s.clone()), "a-title");
    assert!(matches!(d.asks.withdraw(&gone, "settled it myself".to_owned(), &Hand::Session(s.clone())), Answer::Done(_)));

    let answer = d.send(answers(Asker::Session(s.clone()), &[(&kept, "Round"), (&gone, "Round")])).await;
    d.pass(UNDO * 2).await;

    assert_eq!(refused(&answer), Some(RefusalKind::Gone), "{answer:?}");
    assert!(d.handed("Answer to your ask").is_empty(), "{:?}", d.deliveries());
    assert!(d.open().contains(&kept), "the letter answered none, so the other ask stays open");
}

#[tokio::test]
async fn a_letter_to_one_asker_never_answers_another_askers_ask() {
    let d = Daemon::new().await;
    let first = d.agent().await;
    let second = d.agent().await;
    let mine = d.raise(Hand::Session(first.clone()), "a-rounding");
    let theirs = d.raise(Hand::Session(second.clone()), "a-title");

    let answer = d.send(answers(Asker::Session(first.clone()), &[(&mine, "Round"), (&theirs, "Round")])).await;
    d.pass(UNDO * 2).await;

    assert!(refused(&answer).is_some(), "{answer:?}");
    assert!(d.handed("Answer to your ask").is_empty(), "{:?}", d.deliveries());
    assert_eq!(d.open(), vec![mine, theirs], "both stay open");
}

#[tokio::test]
async fn an_answer_asks_refuses_takes_back_the_letters_earlier_answers_so_the_asker_hears_none() {
    let d = Daemon::new().await;
    let s = d.agent().await;
    let first = d.raise(Hand::Session(s.clone()), "a-rounding");
    let second = d.raise(Hand::Session(s.clone()), "a-title");

    let answer = d.send(answers(Asker::Session(s.clone()), &[(&first, "Round"), (&second, "  ")])).await;
    d.pass(UNDO * 2).await;

    assert_eq!(refused(&answer), Some(RefusalKind::Invalid), "asks' own refusal comes back: {answer:?}");
    assert!(d.handed("Answer to your ask").is_empty(), "{:?}", d.deliveries());
    assert_eq!(d.open(), vec![first.clone(), second], "both stay open to answer again");
    let again = d.asks.answer(&first, AnswerBody { values: vec!["Truncate".to_owned()] }, Hand::Person).await;
    assert!(matches!(again, Answer::Done(_)), "the taken-back ask answers again: {again:?}");
}

#[tokio::test]
async fn a_code_tendys_open_ask_answered_by_a_letter_reaches_its_rules_as_the_persons() {
    let d = Daemon::new().await;
    let tendy = TendyId::parse("t-totals").unwrap();
    let ask = d.raise(Hand::Tendy(tendy.clone()), "a-rounding");

    let answer = d.send(answers(Asker::Tendy(tendy.clone()), &[(&ask, "Round")])).await;
    d.pass(UNDO * 2).await;

    assert_eq!(refused(&answer), None, "{answer:?}");
    let (to, answered) = d.tendies.lock().unwrap().try_recv().expect("the Tendy's rules hear the answer");
    assert_eq!((to, answered.ask, answered.by, answered.values), (tendy, ask, AnsweredBy::Person, vec!["Round".to_owned()]));
}

#[tokio::test]
async fn a_letter_to_an_asker_whose_session_ended_is_refused_gone_and_answers_nothing() {
    let d = Daemon::new().await;
    let s = d.agent().await;
    let ask = d.raise(Hand::Session(s.clone()), "a-rounding");
    d.sessions.end(&s, EndReason::Reported("done".to_owned())).await;
    settle().await;

    let answer = d.send(answers(Asker::Session(s.clone()), &[(&ask, "Round")])).await;
    d.pass(UNDO * 2).await;

    assert_eq!(refused(&answer), Some(RefusalKind::Gone), "nothing would hear it (KI-26): {answer:?}");
    assert!(d.handed("Answer to your ask").is_empty());
}
