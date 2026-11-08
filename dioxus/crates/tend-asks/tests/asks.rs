#![allow(clippy::unwrap_used, clippy::expect_used)]
//! Asks answered into the real D5 driven by `FakeProgram`, sessions from C5's `FakeLookup`, open
//! asks across machines over `FakePipe` links, on a manual clock.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use futures::stream::{self, BoxStream, StreamExt};
use serde_json::Value;
use tend_asks::{AnswerBody, Asks, CONSEQUENCE_CAP, LABEL_CAP, OPEN, OpenAsk, UNDO};
use tend_link::{FakePipe, Frame, Link, LinkFault, Request, Revision, Served, serve};
use tend_programs::{
    BoxFuture, Capabilities, Credential, FakeProgram, Guidance, LaunchPlan, LaunchRefusal, McpServer, Program, ProgramName, Route, Running, SessionId,
};
use tend_sdk::testing::{FakeLookup, FakeRoster};
use tend_sdk::world::{Clock, FakeWorld, Files, MachineId};
use tend_sdk::{RosterEntry, SessionLookup};
use tend_turns::{Conversations, Cursor, Launcher, Turns};
use tend_wire::next::{
    Answer, Answered, AnsweredBy, Ask, AskField, AskId, AskOption, Asker, GardenId, Hand, MachineReason, Question, Refusal, RefusalKind, ScarfId, TendyId,
    Wait, WorkState,
};
use tokio::sync::{mpsc, watch};

async fn writer(w: &tend_sdk::World) -> Arc<tend_state::Writer> {
    Arc::new(tend_state::Writer::open(std::path::Path::new("/state"), w).await.unwrap().0)
}

/// Raises `ask` as the hand its `from` names, as R2 hands on its caller.
async fn raised(asks: &Asks, ask: Ask) -> AskId {
    let by = match &ask.from {
        Asker::Session(s) => Hand::Session(s.clone()),
        Asker::Tendy(t) => Hand::Tendy(t.clone()),
    };
    asks.raise(&by, ask).await.unwrap()
}

fn id(text: &str) -> SessionId {
    SessionId::parse(text).unwrap()
}

fn ask_id(text: &str) -> AskId {
    AskId::parse(text).unwrap()
}

fn machine(name: &str) -> MachineId {
    MachineId::parse(name).unwrap()
}

async fn settle() {
    for _ in 0..1000 {
        tokio::task::yield_now().await;
    }
}

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async { Err(LaunchRefusal::Missing("no switch in these tests".to_owned())) }.boxed()
    }
}

fn plan() -> LaunchPlan {
    let route = Route { program: ProgramName::parse("claude-code").unwrap(), credential: Credential::Own, model: None, effort: None };
    LaunchPlan {
        declared: Default::default(),
        cwd: "/work".into(),
        folder: "/tend/conversations/session".into(),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route,
        mcp: McpServer { command: "/bundle/tend-helper".into(), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: None,
        resume: None,
    }
}

/// One daemon: its clock, its sessions' programs, the roster, the code Tendies' answers and asks.
struct Daemon {
    name: MachineId,
    fake: FakeWorld,
    program: FakeProgram,
    roster: FakeRoster,
    conversations: Conversations,
    tendies: mpsc::UnboundedReceiver<(TendyId, Answered)>,
    asks: Arc<Asks>,
    links: watch::Sender<BTreeMap<MachineId, Arc<Link>>>,
    turns: std::sync::Mutex<Vec<Turns>>,
    state: Arc<tend_state::Writer>,
    sessions: Arc<dyn SessionLookup>,
    tell: mpsc::UnboundedSender<(TendyId, Answered)>,
}

impl Daemon {
    async fn new(name: &str) -> Daemon {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let roster = FakeRoster::new(Vec::new());
        let conversations = Conversations::new(world.clone(), "/data/conversations", Arc::new(NoSwitch));
        let sessions: Arc<dyn SessionLookup> = Arc::new(FakeLookup::new(roster.clone()));
        let (links, read) = watch::channel(BTreeMap::new());
        let (tell, tendies) = mpsc::unbounded_channel();
        let state = writer(&world).await;
        let asks = Arc::new(Asks::new(sessions.clone(), conversations.clone(), read, tell.clone(), state.clone(), world.clone()));
        let program = FakeProgram::new(ProgramName::parse("claude-code").unwrap(), Capabilities::default(), world);
        Daemon { name: machine(name), fake, program, roster, conversations, tendies, asks, links, turns: Default::default(), state, sessions, tell }
    }

    /// The next daemon's asks over what this one kept: this one lets go of the document, the next
    /// opens it and has not resumed yet.
    async fn next_daemon(&mut self) {
        self.state.let_go();
        self.state = writer(&self.fake.world).await;
        let links = self.links.subscribe();
        self.asks =
            Arc::new(Asks::new(self.sessions.clone(), self.conversations.clone(), links, self.tell.clone(), self.state.clone(), self.fake.world.clone()));
    }

    /// A session on this machine, its program running and resting.
    async fn session(&self, s: &str) -> SessionId {
        self.roster.put(RosterEntry {
            id: id(s),
            callsign: format!("{s}-sign"),
            scarf: ScarfId::parse("builder").unwrap(),
            garden: GardenId::parse("home").unwrap(),
            host: self.name.clone(),
            worktree: None,
            state: WorkState::Idle,
            parent: None,
        });
        let running = self.program.launch(plan()).await.unwrap();
        let turns = self.conversations.start(id(s), running).await;
        self.turns.lock().unwrap().push(turns);
        settle().await;
        id(s)
    }

    /// How many times a program was handed words that say `words`.
    fn handed(&self, words: &str) -> usize {
        self.program.deliveries().iter().filter(|d| d.text.contains(words)).count()
    }

    fn ask(&self, ask: &str, from: Asker) -> Ask {
        let now = self.fake.clock.wall();
        Ask {
            id: ask_id(ask),
            from,
            context: "choosing the refund store".to_owned(),
            questions: vec![Question {
                question: "Which store keeps refunds?".to_owned(),
                options: vec![option("Postgres", "one more table"), option("Files", "no migration")],
            }],
            wait: Wait::Blocks,
            raised_at: now,
            answer_by: now.checked_add(Duration::from_secs(3600)).unwrap(),
            field: Default::default(),
        }
    }

    async fn answer(&self, ask: &str, value: &str, by: Hand) -> Answer {
        let answer = self.asks.answer(&ask_id(ask), AnswerBody { values: vec![value.to_owned()] }, by).await;
        settle().await;
        answer
    }

    async fn pass(&self, by: Duration) {
        self.fake.clock.advance(by);
        settle().await;
    }

    /// Who said each row of the asking conversations whose words hold `words`, as its said marker names them.
    fn said_by(&self, words: &str) -> Vec<String> {
        let turns = self.turns.lock().unwrap();
        let rows = turns.iter().flat_map(|turns| turns.page(Cursor::Recent).rows);
        let said = rows.filter(|row| serde_json::to_string(&row.item).unwrap().contains(words)).map(|row| serde_json::to_value(&row.said).unwrap());
        said.map(|said| said["letters"][0]["from"]["name"].as_str().unwrap_or("Tend").to_owned()).collect()
    }

    fn open_here(&self) -> Vec<AskId> {
        self.asks.here().into_iter().map(|ask| ask.id).collect()
    }
}

fn option(label: &str, consequence: &str) -> AskOption {
    AskOption { label: label.to_owned(), consequence: consequence.to_owned(), lean: false, whole: None }
}

fn kind(answer: &Answer) -> Option<&RefusalKind> {
    match answer {
        Answer::Refused(Refusal { kind, .. }) => Some(kind),
        _ => None,
    }
}

fn why(answer: &Answer) -> &str {
    match answer {
        Answer::Refused(Refusal { why, .. }) => why,
        _ => "",
    }
}

#[tokio::test]
async fn the_persons_answer_reaches_the_asking_session_once_undo_has_passed_stamped_by_the_person() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone()))).await;

    let answer = d.answer("ask-1", "Files", Hand::Person).await;
    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_eq!(d.handed("Files"), 0, "the answer waits while Undo lasts");

    d.pass(UNDO).await;
    assert_eq!(d.handed("Which store keeps refunds? → Files"), 1, "then the asker hears it once");
    assert_eq!(d.handed("Answered by the person"), 1);
    d.pass(UNDO * 10).await;
    assert_eq!(d.handed("Files"), 1);
    assert_eq!(d.open_here(), Vec::<AskId>::new());
}

#[tokio::test]
async fn an_answer_a_tendy_gives_for_the_person_is_stamped_by_that_tendy() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    let home = d.session("s-home").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker))).await;

    let answer = d.answer("ask-1", "Files", Hand::Session(home)).await;
    d.pass(UNDO).await;

    let Answer::Done(done) = &answer else { panic!("{answer:?}") };
    let answered: Answered = serde_json::from_value(done.fields()["answered"].clone()).unwrap();
    assert_eq!(answered.by, AnsweredBy::Tendy);
    assert_eq!(d.handed("Answered by s-home-sign (s-home) for the person"), 1);
}

#[tokio::test]
async fn an_ask_answered_says_how_long_undo_lasts() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker))).await;
    let now = d.fake.clock.wall();

    let answer = d.answer("ask-1", "Files", Hand::Person).await;

    let Answer::Done(done) = &answer else { panic!("{answer:?}") };
    let answered: Answered = serde_json::from_value(done.fields()["answered"].clone()).unwrap();
    assert_eq!(answered.by, AnsweredBy::Person);
    assert_eq!(answered.values, vec!["Files".to_owned()]);
    assert_eq!(answered.at, now);
    assert_eq!(answered.undo_until, now.checked_add(UNDO).unwrap());
}

#[tokio::test]
async fn an_answer_undone_in_time_never_reaches_the_asker_and_the_ask_is_open_again() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker))).await;
    d.answer("ask-1", "Files", Hand::Person).await;

    d.pass(UNDO / 2).await;
    let undone = d.asks.undo(&ask_id("ask-1"), &Hand::Person).await;
    d.pass(UNDO * 2).await;

    assert!(matches!(undone, Answer::Done(_)), "{undone:?}");
    assert_eq!(d.handed("Files"), 0, "an undone answer never goes");
    assert_eq!(d.open_here(), vec![ask_id("ask-1")], "the ask is open again");
    d.answer("ask-1", "Postgres", Hand::Person).await;
    d.pass(UNDO).await;
    assert_eq!(d.handed("→ Postgres"), 1, "and its next answer goes");
    assert_eq!(d.handed("Files"), 0);
}

// traces: D27 keep "only the hand that answered takes its answer back"
#[tokio::test]
async fn an_undo_from_any_hand_but_the_one_that_answered_is_denied_and_the_answer_still_goes() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone()))).await;
    d.answer("ask-1", "Files", Hand::Person).await;

    let by_asker = d.asks.undo(&ask_id("ask-1"), &Hand::Session(asker)).await;
    let by_tendy = d.asks.undo(&ask_id("ask-1"), &Hand::Tendy(TendyId::parse("upkeep").unwrap())).await;
    d.pass(UNDO * 2).await;

    assert_eq!(kind(&by_asker), Some(&RefusalKind::Denied), "{by_asker:?}");
    assert_eq!(kind(&by_tendy), Some(&RefusalKind::Denied), "{by_tendy:?}");
    assert_eq!(d.handed("Files"), 1, "a refused undo leaves the answer to go");
}

#[tokio::test]
async fn an_answer_undone_and_given_again_waits_out_its_own_undo() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker))).await;
    d.answer("ask-1", "Files", Hand::Person).await;

    d.pass(UNDO / 2).await;
    d.asks.undo(&ask_id("ask-1"), &Hand::Person).await;
    d.answer("ask-1", "Postgres", Hand::Person).await;
    d.pass(UNDO / 2).await;
    assert_eq!(d.handed("Postgres"), 0, "the later answer still has its own Undo");

    d.pass(UNDO / 2).await;
    assert_eq!(d.handed("Postgres"), 1);
    assert_eq!(d.handed("Files"), 0);
}

#[tokio::test]
async fn undo_is_over_the_moment_its_time_is_up() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker))).await;
    d.answer("ask-1", "Files", Hand::Person).await;

    d.fake.clock.advance(UNDO);
    let undone = d.asks.undo(&ask_id("ask-1"), &Hand::Person).await;
    settle().await;

    assert_eq!(kind(&undone), Some(&RefusalKind::Gone), "{undone:?}");
    assert_eq!(d.handed("Files"), 1);
}

// traces: D27 keep "an answered ask stays answered"
#[tokio::test]
async fn an_answered_ask_stays_answered_whoever_presses_after_it() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone()))).await;
    d.answer("ask-1", "Files", Hand::Person).await;

    let again = d.answer("ask-1", "Postgres", Hand::Person).await;
    let withdrawn = d.asks.withdraw(&ask_id("ask-1"), "no longer needed".to_owned(), &Hand::Session(asker)).await;
    d.pass(UNDO).await;
    let undone = d.asks.undo(&ask_id("ask-1"), &Hand::Person).await;

    assert_eq!(kind(&again), Some(&RefusalKind::Gone), "{again:?}");
    assert_eq!(kind(&withdrawn), Some(&RefusalKind::Gone), "{withdrawn:?}");
    assert_eq!(kind(&undone), Some(&RefusalKind::Gone), "Undo is over once the answer went: {undone:?}");
    assert_eq!(d.handed("Files"), 1);
    assert_eq!(d.handed("Postgres"), 0);
    assert_eq!(d.open_here(), Vec::<AskId>::new());
}

// traces: D27 keep "`asks.withdraw {ask, why}` is the raiser's alone (an agent its own, a rule its scarf's own)"
#[tokio::test]
async fn only_the_raiser_withdraws_its_ask_an_agent_its_own_and_a_code_tendy_its_own() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    let other = d.session("s-other").await;
    let tendy = TendyId::parse("larder").unwrap();
    raised(&d.asks, d.ask("ask-agent", Asker::Session(asker.clone()))).await;
    raised(&d.asks, d.ask("ask-rule", Asker::Tendy(tendy.clone()))).await;

    let by_other = d.asks.withdraw(&ask_id("ask-agent"), "done".to_owned(), &Hand::Session(other)).await;
    let by_person = d.asks.withdraw(&ask_id("ask-agent"), "done".to_owned(), &Hand::Person).await;
    let agent_on_rule = d.asks.withdraw(&ask_id("ask-rule"), "done".to_owned(), &Hand::Session(asker.clone())).await;
    assert_eq!(kind(&by_other), Some(&RefusalKind::Denied), "{by_other:?}");
    assert_eq!(kind(&by_person), Some(&RefusalKind::Denied), "{by_person:?}");
    assert_eq!(kind(&agent_on_rule), Some(&RefusalKind::Denied), "{agent_on_rule:?}");
    assert_eq!(d.open_here().len(), 2, "a refused withdrawal leaves the ask open");

    let own = d.asks.withdraw(&ask_id("ask-agent"), "the tests chose for me".to_owned(), &Hand::Session(asker)).await;
    let rule_own = d.asks.withdraw(&ask_id("ask-rule"), "the disk has room again".to_owned(), &Hand::Tendy(tendy)).await;
    assert!(matches!(own, Answer::Done(_)), "{own:?}");
    assert!(matches!(rule_own, Answer::Done(_)), "{rule_own:?}");
}

// traces: D27 keep "a withdrawn ask settles `by: asker` with the why and mails no one"
// traces: D27 not "asks left open after the condition that raised them cleared"
#[tokio::test]
async fn a_withdrawn_ask_leaves_the_open_asks_settled_by_its_asker_with_why_and_mails_no_one() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    d.session("s-other").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone()))).await;
    let before = d.program.deliveries().len();

    let withdrawn = d.asks.withdraw(&ask_id("ask-1"), "the tests chose for me".to_owned(), &Hand::Session(asker)).await;
    d.pass(UNDO * 2).await;
    let answered = d.answer("ask-1", "Files", Hand::Person).await;

    assert!(matches!(withdrawn, Answer::Done(_)), "{withdrawn:?}");
    assert_eq!(d.open_here(), Vec::<AskId>::new(), "a withdrawn ask is open no more");
    assert_eq!(d.program.deliveries().len(), before, "nobody is told");
    assert_eq!(kind(&answered), Some(&RefusalKind::Gone));
    assert!(why(&answered).contains("withdrawn by its asker") && why(&answered).contains("the tests chose for me"), "{answered:?}");
}

// traces: D27 keep "another session closes a session's ask that went stale or was answered elsewhere"
#[tokio::test]
async fn another_session_closes_a_stale_ask_with_who_and_why_and_its_asker_hears_it() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    let other = d.session("s-other").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone()))).await;

    let closed = d.asks.close(&ask_id("ask-1"), "the work it was about landed".to_owned(), None, &Hand::Session(other)).await;
    settle().await;
    let answered = d.answer("ask-1", "Files", Hand::Person).await;

    assert!(matches!(closed, Answer::Done(_)), "{closed:?}");
    assert_eq!(d.open_here(), Vec::<AskId>::new(), "a closed ask is open no more");
    assert_eq!(d.handed("was closed by s-other-sign (s-other): the work it was about landed"), 1, "its asker hears who closed it and why, once");
    assert_eq!(d.said_by("was closed by"), ["s-other"], "the closer's words reach the asker as the closer's, never in Tend's voice");
    assert_eq!(kind(&answered), Some(&RefusalKind::Gone));
    assert!(why(&answered).contains("closed by s-other") && why(&answered).contains("the work it was about landed"), "{answered:?}");
}

#[tokio::test]
async fn an_ask_answered_elsewhere_reaches_its_asker_in_the_closers_words_never_as_the_persons_answer() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    let other = d.session("s-other").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker))).await;

    let closed = d.asks.close(&ask_id("ask-1"), "the person said so in chat".to_owned(), Some("Files".to_owned()), &Hand::Session(other)).await;
    settle().await;

    assert!(matches!(closed, Answer::Done(_)), "{closed:?}");
    assert_eq!(d.handed("was closed by s-other-sign (s-other): the person said so in chat. It says the person answered it elsewhere: Files"), 1);
    assert_eq!(d.handed("Answer to your ask"), 0, "a closer's words never take the shape of the person's answer");
    assert_eq!(d.said_by("was closed by"), ["s-other"]);
}

#[tokio::test]
async fn only_a_session_closes_anothers_ask_never_a_code_tendys_ask_and_never_without_a_reason() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    let other = d.session("s-other").await;
    let tendy = TendyId::parse("larder").unwrap();
    raised(&d.asks, d.ask("ask-agent", Asker::Session(asker.clone()))).await;
    raised(&d.asks, d.ask("ask-rule", Asker::Tendy(tendy.clone()))).await;
    let close = async |ask: &str, why: &str, by: Hand| d.asks.close(&ask_id(ask), why.to_owned(), None, &by).await;

    assert_eq!(kind(&close("ask-rule", "stale", Hand::Session(other.clone())).await), Some(&RefusalKind::Denied));
    assert_eq!(kind(&close("ask-agent", "stale", Hand::Tendy(tendy)).await), Some(&RefusalKind::Denied));
    assert_eq!(kind(&close("ask-agent", "stale", Hand::Person).await), Some(&RefusalKind::Denied), "the person answers instead");
    assert_eq!(kind(&close("ask-agent", " ", Hand::Session(other)).await), Some(&RefusalKind::Invalid));
    assert_eq!(d.open_here().len(), 2, "a refused close leaves the ask open");

    let own = close("ask-agent", "the tests chose for me", Hand::Session(asker)).await;
    settle().await;
    assert!(matches!(own, Answer::Done(_)), "{own:?}");
    assert_eq!(d.handed("was closed by"), 0, "its asker's own close is a withdrawal and mails no one");
}

#[tokio::test]
async fn a_withdrawal_says_why() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone()))).await;

    let withdrawn = d.asks.withdraw(&ask_id("ask-1"), "  ".to_owned(), &Hand::Session(asker)).await;

    assert_eq!(kind(&withdrawn), Some(&RefusalKind::Invalid), "{withdrawn:?}");
    assert_eq!(d.open_here(), vec![ask_id("ask-1")]);
}

// traces: D27 keep "An ask field with a display cap (an option's label, its consequence) is clipped at a character boundary by its constructor"
// traces: D27 test "An ask whose option label and consequence run past their caps is raised, shows clipped text, and keeps the full text"
#[tokio::test]
async fn an_ask_whose_option_label_and_consequence_run_past_their_caps_is_raised_clipped_and_keeps_the_whole_text() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    let label = "é".repeat(LABEL_CAP + 5);
    let consequence = "ü".repeat(CONSEQUENCE_CAP * 2);
    let mut ask = d.ask("ask-1", Asker::Session(asker));
    ask.questions[0].options.push(option(&label, &consequence));

    let clipped = raised(&d.asks, ask).await;

    assert_eq!(clipped, ask_id("ask-1"), "a capped field never refuses the ask");
    let shown = d.asks.here().remove(0).questions.remove(0).options.remove(2);
    assert_eq!(shown.label.chars().count(), LABEL_CAP);
    assert_eq!(shown.consequence.chars().count(), CONSEQUENCE_CAP);
    assert!(shown.label.ends_with('…') && shown.consequence.ends_with('…'), "{shown:?}");
    let whole = shown.whole.unwrap();
    assert_eq!((whole.label, whole.consequence), (label.clone(), consequence));
    let mut ask = d.ask("ask-2", Asker::Session(id("s-asker")));
    ask.questions[0].options = vec![option(&label, "short")];
    raised(&d.asks, ask).await;
    let one_cut = d.asks.here().remove(1).questions.remove(0).options.remove(0);
    assert_eq!(one_cut.whole.map(|whole| whole.consequence), Some("short".to_owned()), "one cut field keeps both whole");
    let short = d.asks.here().remove(0).questions.remove(0).options.remove(0);
    assert_eq!(short, option("Postgres", "one more table"), "a field within its cap is kept as written");
}

// traces: D27 not "KI-26: a press that silently does nothing when the asker is gone"
#[tokio::test]
async fn an_answer_to_an_ask_whose_asker_has_ended_is_refused_naming_it_and_the_ask_is_open_no_more() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone()))).await;

    d.roster.remove(&asker);
    let answer = d.answer("ask-1", "Files", Hand::Person).await;

    assert_eq!(kind(&answer), Some(&RefusalKind::Gone), "{answer:?}");
    assert!(why(&answer).contains("s-asker"), "{answer:?}");
    assert_eq!(d.open_here(), Vec::<AskId>::new());
}

#[tokio::test]
async fn an_answer_with_a_value_short_is_refused() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker))).await;

    let none = d.asks.answer(&ask_id("ask-1"), AnswerBody { values: Vec::new() }, Hand::Person).await;
    let blank = d.answer("ask-1", " ", Hand::Person).await;

    assert_eq!(kind(&none), Some(&RefusalKind::Invalid), "{none:?}");
    assert_eq!(kind(&blank), Some(&RefusalKind::Invalid), "{blank:?}");
    assert_eq!(d.open_here(), vec![ask_id("ask-1")]);
}

#[tokio::test]
async fn an_asker_answers_its_own_ask_by_withdrawing_it_and_tend_answers_none() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone()))).await;

    let own = d.answer("ask-1", "Files", Hand::Session(asker)).await;
    let tend = d.answer("ask-1", "Files", Hand::Tend).await;

    assert_eq!(kind(&own), Some(&RefusalKind::Denied), "{own:?}");
    assert_eq!(kind(&tend), Some(&RefusalKind::Denied), "{tend:?}");
}

#[tokio::test]
async fn an_ask_nobody_raised_is_unknown_naming_the_closest_open_ones() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-refunds", Asker::Session(asker))).await;

    let answer = d.answer("ask-refund", "Files", Hand::Person).await;

    let Some(RefusalKind::Unknown { closest }) = kind(&answer) else { panic!("{answer:?}") };
    assert_eq!(closest, &vec!["ask-refunds".to_owned()]);
}

#[tokio::test]
async fn a_code_tendys_ask_is_answered_to_its_rules() {
    let mut d = Daemon::new("home").await;
    let tendy = TendyId::parse("larder").unwrap();
    raised(&d.asks, d.ask("ask-1", Asker::Tendy(tendy.clone()))).await;

    d.answer("ask-1", "Files", Hand::Person).await;
    assert!(d.tendies.try_recv().is_err(), "nothing goes while Undo lasts");
    d.pass(UNDO).await;

    let (to, answered) = d.tendies.try_recv().unwrap();
    assert_eq!(to, tendy);
    assert_eq!((answered.ask, answered.by, answered.values), (ask_id("ask-1"), AnsweredBy::Person, vec!["Files".to_owned()]));
    assert_eq!(d.handed("Files"), 0, "no session hears a code Tendy's answer");
}

#[tokio::test]
async fn an_ask_past_its_answer_by_is_still_open_and_answerable() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker))).await;

    d.pass(Duration::from_secs(3600 * 3)).await;
    assert_eq!(d.open_here(), vec![ask_id("ask-1")], "answer_by informs only");
    assert_eq!(d.program.deliveries().len(), 0, "nobody is told its time passed");

    let answer = d.answer("ask-1", "Files", Hand::Person).await;
    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
}

// traces: D27 keep "An ask's asker is the caller, never what the ask says"
#[tokio::test]
async fn an_ask_is_its_callers_whatever_it_names_and_an_id_already_held_is_never_taken_over() {
    let d = Daemon::new("home").await;
    let (asker, other) = (d.session("s-asker").await, d.session("s-other").await);

    let raised = d.asks.raise(&Hand::Session(asker.clone()), d.ask("ask-1", Asker::Session(other.clone()))).await;
    let taken_over = d.asks.raise(&Hand::Session(other.clone()), d.ask("ask-1", Asker::Session(other.clone()))).await;
    let by_person = d.asks.raise(&Hand::Person, d.ask("ask-2", Asker::Session(asker.clone()))).await;

    assert_eq!(raised, Ok(ask_id("ask-1")));
    assert!(matches!(taken_over, Err(Refusal { kind: RefusalKind::Denied, .. })), "{taken_over:?}");
    assert!(matches!(by_person, Err(Refusal { kind: RefusalKind::Denied, .. })), "{by_person:?}");
    let open = d.asks.here();
    assert_eq!(open.iter().map(|ask| (ask.id.clone(), ask.from.clone())).collect::<Vec<_>>(), vec![(ask_id("ask-1"), Asker::Session(asker))]);
}

// traces: D27 keep "A secret ask keeps its sign-in page, so the person's field shows the link beside it (650eae4b66)"
#[tokio::test]
async fn a_secret_ask_keeps_the_sign_in_page_it_names_where_the_person_reads_it() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    let page = AskField::Secret { sign_in: Some("https://accounts.example.com/o/oauth2/auth?client=cli".to_owned()) };
    let secret = Ask { field: page.clone(), ..d.ask("ask-1", Asker::Session(asker.clone())) };

    d.asks.raise(&Hand::Session(asker), secret).await.unwrap();

    assert_eq!(d.asks.here().iter().map(|ask| ask.field.clone()).collect::<Vec<_>>(), vec![page]);
}

// traces: D27 keep "A sign-in page an ask names is an absolute https address"
#[tokio::test]
async fn an_ask_naming_a_sign_in_page_that_is_not_an_absolute_https_address_is_refused() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    let fields = [
        AskField::Secret { sign_in: Some("javascript:alert(document.cookie)".to_owned()) },
        AskField::Secret { sign_in: Some("http://accounts.example.com/device".to_owned()) },
        AskField::SignIn { url: "/device".to_owned() },
        AskField::SignIn { url: "https://someone@accounts.example.com/device".to_owned() },
    ];

    for (n, field) in fields.into_iter().enumerate() {
        let ask = Ask { field: field.clone(), ..d.ask(&format!("ask-{n}"), Asker::Session(asker.clone())) };
        let raised = d.asks.raise(&Hand::Session(asker.clone()), ask).await;
        assert!(matches!(&raised, Err(Refusal { kind: RefusalKind::Invalid, .. })), "{field:?}: {raised:?}");
    }
    assert!(d.asks.here().is_empty());
}

/// Every file under `dir`, read whole.
fn every_file<'a>(files: &'a dyn Files, dir: &'a Path) -> futures::future::BoxFuture<'a, Vec<String>> {
    Box::pin(async move {
        let mut read = Vec::new();
        for path in files.list(dir).await.unwrap_or_default() {
            match files.read(&path).await {
                Ok(bytes) => read.push(String::from_utf8_lossy(&bytes).into_owned()),
                Err(_) => read.extend(every_file(files, &path).await),
            }
        }
        read
    })
}

// traces: D27 keep "A secret's answer is never kept: it waits in memory until it goes to its asker"
#[tokio::test]
async fn a_secret_answer_is_never_written_or_answered_back_and_reaches_only_its_asker() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    let secret = Ask { field: AskField::Secret { sign_in: None }, ..d.ask("ask-1", Asker::Session(asker.clone())) };
    d.asks.raise(&Hand::Session(asker), secret).await.unwrap();

    let answer = d.answer("ask-1", "hunter2-value", Hand::Person).await;
    d.pass(UNDO + Duration::from_secs(1)).await;

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert!(!format!("{answer:?}").contains("hunter2-value"), "the answer says back no secret: {answer:?}");
    assert_eq!(d.handed("hunter2-value"), 1, "its asker hears it once");
    let kept = every_file(d.fake.world.files.as_ref(), Path::new("/state")).await;
    assert!(!kept.is_empty(), "the state document was written");
    assert!(kept.iter().all(|file| !file.contains("hunter2-value")), "no file keeps the secret");
}

/// The far daemon as R2 serves it: `asks.open` reads its own asks.
struct Far(Arc<Asks>);

impl Served for Far {
    fn call(&self, _by: Hand, r: Request) -> BoxFuture<'static, Result<Value, String>> {
        let asks = self.0.clone();
        async move {
            match r.procedure.as_str() {
                OPEN => Ok(serde_json::to_value(asks.here()).unwrap()),
                other => Err(format!("no procedure {other}")),
            }
        }
        .boxed()
    }

    fn frames(&self, _from: Revision) -> BoxStream<'static, Frame> {
        stream::empty().boxed()
    }
}

/// Home linked to `far` machines, each over its own pipe; `refuse` names the one that refuses.
async fn linked(far: &[&Daemon], refuse: Option<(&str, LinkFault)>) -> Daemon {
    let home = Daemon::new("home").await;
    for daemon in far {
        let pipe = FakePipe::default();
        if let Some((_, fault)) = refuse.as_ref().filter(|(name, _)| *name == daemon.name.as_str()) {
            pipe.refuse(&daemon.name, fault.clone());
        }
        tokio::spawn(serve(pipe.serve(&daemon.name), machine("home"), Arc::new(Far(daemon.asks.clone()))));
        let link = Link::start(daemon.name.clone(), Arc::new(pipe), home.fake.world.clone());
        home.links.send_modify(|links| drop(links.insert(daemon.name.clone(), Arc::new(link))));
    }
    settle().await;
    home
}

#[tokio::test]
async fn open_asks_come_from_every_machine_and_a_down_machine_shows_its_fault_beside_the_rest() {
    let devbox = Daemon::new("devbox").await;
    let laptop = Daemon::new("laptop").await;
    let far_asker = devbox.session("s-far").await;
    raised(&devbox.asks, devbox.ask("ask-far", Asker::Session(far_asker))).await;
    let home = linked(&[&devbox, &laptop], Some(("laptop", LinkFault::SignedOut))).await;
    let near = home.session("s-near").await;
    raised(&home.asks, home.ask("ask-near", Asker::Session(near))).await;

    let open = home.asks.open().await;

    assert!(open.iter().any(|o| matches!(o, OpenAsk::Here(ask) if ask.id == ask_id("ask-near"))), "{open:?}");
    assert!(open.iter().any(|o| matches!(o, OpenAsk::Far { machine, ask } if machine.as_str() == "devbox" && ask.id == ask_id("ask-far"))), "{open:?}");
    assert!(open.iter().any(|o| matches!(o, OpenAsk::Unreachable(fault) if fault.id == "laptop" && fault.reason == MachineReason::SignedOut)), "{open:?}");
    assert_eq!(open.len(), 3);
}

// traces: D27 keep "The person's words to a session that holds open asks it raised carry one Tend line"
#[tokio::test]
async fn the_persons_words_to_a_session_name_each_open_ask_it_raised_so_it_can_withdraw_one_they_answer() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    let other = d.session("s-other").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone()))).await;
    raised(&d.asks, d.ask("ask-2", Asker::Session(other))).await;

    let told = d.asks.open_asks_line(&asker).unwrap();
    assert!(told.contains("ask-1 \"Which store keeps refunds?\""), "{told}");
    assert!(!told.contains("ask-2"), "another session's ask was named: {told}");
    assert!(told.contains("messages.withdraw"), "{told}");

    assert!(matches!(d.asks.withdraw(&ask_id("ask-1"), "answered in chat".to_owned(), &Hand::Session(asker.clone())).await, Answer::Done(_)));
    assert_eq!(d.asks.open_asks_line(&asker), None, "a closed ask is named again");
}

// traces: D27 keep "Every ask is a part of the state document"
#[tokio::test]
async fn an_open_ask_is_still_open_after_a_restart_and_its_answer_goes_to_its_asker() {
    let mut d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone()))).await;

    d.next_daemon().await;
    d.asks.resume().await;

    assert_eq!(d.asks.here().into_iter().map(|ask| ask.id).collect::<Vec<_>>(), [ask_id("ask-1")]);
    assert!(d.asks.open_asks_line(&asker).is_some(), "the asker is not told of its open ask");
    d.answer("ask-1", "Files", Hand::Person).await;
    d.pass(UNDO).await;
    assert_eq!(d.handed("Which store keeps refunds? → Files"), 1);
}

// traces: D27 keep "Every ask is a part of the state document"
#[tokio::test]
async fn an_answer_inside_its_undo_when_the_daemon_changed_goes_once_when_the_undo_is_over() {
    let mut d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker))).await;
    d.answer("ask-1", "Files", Hand::Person).await;
    d.pass(UNDO / 2).await;

    d.next_daemon().await;
    d.asks.resume().await;
    assert!(d.asks.here().is_empty(), "an answered ask reads open again");
    settle().await;
    assert_eq!(d.handed("Files"), 0, "the answer went inside its Undo");

    d.pass(UNDO).await;
    assert_eq!(d.handed("Which store keeps refunds? → Files"), 1, "the answer did not go once, or the daemon that let go sent it too");
    d.next_daemon().await;
    d.asks.resume().await;
    d.pass(UNDO).await;
    assert_eq!(d.handed("Which store keeps refunds? → Files"), 1, "an answer sent went again");
}

// traces: D27 keep "Every ask is a part of the state document"
#[tokio::test]
async fn the_answerer_takes_an_answer_back_after_the_daemon_changed_and_only_that_hand() {
    let mut d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker))).await;
    d.answer("ask-1", "Files", Hand::Person).await;

    d.next_daemon().await;
    d.asks.resume().await;
    let other = d.asks.undo(&ask_id("ask-1"), &Hand::Tend).await;
    let undone = d.asks.undo(&ask_id("ask-1"), &Hand::Person).await;

    assert_eq!(kind(&other), Some(&RefusalKind::Denied), "{other:?}");
    assert!(matches!(undone, Answer::Done(_)), "{undone:?}");
    d.pass(UNDO).await;
    assert_eq!(d.handed("Files"), 0, "an answer taken back still went");
    assert_eq!(d.asks.here().len(), 1);
}

// traces: D27 keep "Every ask is a part of the state document"
#[tokio::test]
async fn a_settled_ask_says_what_became_of_it_after_a_restart_until_its_asker_has_ended() {
    let mut d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone()))).await;
    d.asks.withdraw(&ask_id("ask-1"), "the tests chose for me".to_owned(), &Hand::Session(asker.clone())).await;

    d.next_daemon().await;
    d.asks.resume().await;
    let answered = d.answer("ask-1", "Files", Hand::Person).await;
    assert_eq!(kind(&answered), Some(&RefusalKind::Gone), "{answered:?}");

    d.roster.remove(&asker);
    d.next_daemon().await;
    d.asks.resume().await;
    assert_eq!(d.state.watch().borrow().keys("asks").count(), 0, "a settled ask of an ended asker stays in the document");
}

#[tokio::test]
async fn an_ask_the_state_document_refused_is_refused_to_its_asker_and_is_not_raised() {
    let d = Daemon::new("home").await;
    let asker = d.session("s-asker").await;
    d.state.let_go();

    let raised = d.asks.raise(&Hand::Session(asker.clone()), d.ask("ask-1", Asker::Session(asker))).await;

    assert!(matches!(&raised, Err(Refusal { kind: RefusalKind::Unreachable, .. })), "{raised:?}");
    assert!(d.asks.here().is_empty());
}
