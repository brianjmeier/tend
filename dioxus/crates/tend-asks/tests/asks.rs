#![allow(clippy::unwrap_used, clippy::expect_used)]
//! Asks answered into the real D5 driven by `FakeProgram`, sessions from C5's `FakeLookup`, open
//! asks across machines over `FakePipe` links, on a manual clock.

use std::collections::BTreeMap;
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
use tend_sdk::world::{Clock, FakeWorld, MachineId};
use tend_sdk::{RosterEntry, SessionLookup};
use tend_turns::{Conversations, Launcher, Turns};
use tend_wire::next::{
    Answer, Answered, AnsweredBy, Answering, Ask, AskId, AskOption, Asker, GardenId, Hand, MachineReason, Question, Refusal, RefusalKind, ScarfId, TendyId,
    Wait, WorkState,
};
use tokio::sync::{mpsc, watch};

/// Raises `ask` as the hand its `from` names, as R2 hands on its caller.
fn raised(asks: &Asks, ask: Ask) -> AskId {
    let by = match &ask.from {
        Asker::Session(s) => Hand::Session(s.clone()),
        Asker::Tendy(t) => Hand::Tendy(t.clone()),
    };
    asks.raise(&by, ask).unwrap()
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
}

impl Daemon {
    fn new(name: &str) -> Daemon {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let roster = FakeRoster::new(Vec::new());
        let conversations = Conversations::new(world.clone(), "/data/conversations", Arc::new(NoSwitch));
        let sessions: Arc<dyn SessionLookup> = Arc::new(FakeLookup::new(roster.clone()));
        let (links, read) = watch::channel(BTreeMap::new());
        let (tell, tendies) = mpsc::unbounded_channel();
        let asks = Arc::new(Asks::new(sessions, conversations.clone(), read, tell, world.clone()));
        let program = FakeProgram::new(ProgramName::parse("claude-code").unwrap(), Capabilities::default(), world);
        Daemon { name: machine(name), fake, program, roster, conversations, tendies, asks, links, turns: Default::default() }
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
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone())));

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
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    let home = d.session("s-home").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker)));

    let answer = d.answer("ask-1", "Files", Hand::Session(home)).await;
    d.pass(UNDO).await;

    let Answer::Done(done) = &answer else { panic!("{answer:?}") };
    let answered: Answered = serde_json::from_value(done.fields()["answered"].clone()).unwrap();
    assert_eq!(answered.by, AnsweredBy::Tendy);
    assert_eq!(d.handed("Answered by s-home-sign (s-home) for the person"), 1);
}

#[tokio::test]
async fn an_ask_answered_says_how_long_undo_lasts() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker)));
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
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker)));
    d.answer("ask-1", "Files", Hand::Person).await;

    d.pass(UNDO / 2).await;
    let undone = d.asks.undo(&ask_id("ask-1"), &Hand::Person);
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
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone())));
    d.answer("ask-1", "Files", Hand::Person).await;

    let by_asker = d.asks.undo(&ask_id("ask-1"), &Hand::Session(asker));
    let by_tendy = d.asks.undo(&ask_id("ask-1"), &Hand::Tendy(TendyId::parse("upkeep").unwrap()));
    d.pass(UNDO * 2).await;

    assert_eq!(kind(&by_asker), Some(&RefusalKind::Denied), "{by_asker:?}");
    assert_eq!(kind(&by_tendy), Some(&RefusalKind::Denied), "{by_tendy:?}");
    assert_eq!(d.handed("Files"), 1, "a refused undo leaves the answer to go");
}

#[tokio::test]
async fn an_answer_undone_and_given_again_waits_out_its_own_undo() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker)));
    d.answer("ask-1", "Files", Hand::Person).await;

    d.pass(UNDO / 2).await;
    d.asks.undo(&ask_id("ask-1"), &Hand::Person);
    d.answer("ask-1", "Postgres", Hand::Person).await;
    d.pass(UNDO / 2).await;
    assert_eq!(d.handed("Postgres"), 0, "the later answer still has its own Undo");

    d.pass(UNDO / 2).await;
    assert_eq!(d.handed("Postgres"), 1);
    assert_eq!(d.handed("Files"), 0);
}

#[tokio::test]
async fn undo_is_over_the_moment_its_time_is_up() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker)));
    d.answer("ask-1", "Files", Hand::Person).await;

    d.fake.clock.advance(UNDO);
    let undone = d.asks.undo(&ask_id("ask-1"), &Hand::Person);
    settle().await;

    assert_eq!(kind(&undone), Some(&RefusalKind::Gone), "{undone:?}");
    assert_eq!(d.handed("Files"), 1);
}

// traces: D27 keep "an answered ask stays answered"
#[tokio::test]
async fn an_answered_ask_stays_answered_whoever_presses_after_it() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone())));
    d.answer("ask-1", "Files", Hand::Person).await;

    let again = d.answer("ask-1", "Postgres", Hand::Person).await;
    let withdrawn = d.asks.withdraw(&ask_id("ask-1"), "no longer needed".to_owned(), &Hand::Session(asker));
    d.pass(UNDO).await;
    let undone = d.asks.undo(&ask_id("ask-1"), &Hand::Person);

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
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    let other = d.session("s-other").await;
    let tendy = TendyId::parse("pantry").unwrap();
    raised(&d.asks, d.ask("ask-agent", Asker::Session(asker.clone())));
    raised(&d.asks, d.ask("ask-rule", Asker::Tendy(tendy.clone())));

    let by_other = d.asks.withdraw(&ask_id("ask-agent"), "done".to_owned(), &Hand::Session(other));
    let by_person = d.asks.withdraw(&ask_id("ask-agent"), "done".to_owned(), &Hand::Person);
    let agent_on_rule = d.asks.withdraw(&ask_id("ask-rule"), "done".to_owned(), &Hand::Session(asker.clone()));
    assert_eq!(kind(&by_other), Some(&RefusalKind::Denied), "{by_other:?}");
    assert_eq!(kind(&by_person), Some(&RefusalKind::Denied), "{by_person:?}");
    assert_eq!(kind(&agent_on_rule), Some(&RefusalKind::Denied), "{agent_on_rule:?}");
    assert_eq!(d.open_here().len(), 2, "a refused withdrawal leaves the ask open");

    let own = d.asks.withdraw(&ask_id("ask-agent"), "the tests chose for me".to_owned(), &Hand::Session(asker));
    let rule_own = d.asks.withdraw(&ask_id("ask-rule"), "the disk has room again".to_owned(), &Hand::Tendy(tendy));
    assert!(matches!(own, Answer::Done(_)), "{own:?}");
    assert!(matches!(rule_own, Answer::Done(_)), "{rule_own:?}");
}

// traces: D27 keep "a withdrawn ask settles `by: asker` with the why and mails no one"
// traces: D27 not "asks left open after the condition that raised them cleared"
#[tokio::test]
async fn a_withdrawn_ask_leaves_the_open_asks_settled_by_its_asker_with_why_and_mails_no_one() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    d.session("s-other").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone())));
    let before = d.program.deliveries().len();

    let withdrawn = d.asks.withdraw(&ask_id("ask-1"), "the tests chose for me".to_owned(), &Hand::Session(asker));
    d.pass(UNDO * 2).await;
    let answered = d.answer("ask-1", "Files", Hand::Person).await;

    assert!(matches!(withdrawn, Answer::Done(_)), "{withdrawn:?}");
    assert_eq!(d.open_here(), Vec::<AskId>::new(), "a withdrawn ask is open no more");
    assert_eq!(d.program.deliveries().len(), before, "nobody is told");
    assert_eq!(kind(&answered), Some(&RefusalKind::Gone));
    assert!(why(&answered).contains("withdrawn by its asker") && why(&answered).contains("the tests chose for me"), "{answered:?}");
}

#[tokio::test]
async fn a_withdrawal_says_why() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone())));

    let withdrawn = d.asks.withdraw(&ask_id("ask-1"), "  ".to_owned(), &Hand::Session(asker));

    assert_eq!(kind(&withdrawn), Some(&RefusalKind::Invalid), "{withdrawn:?}");
    assert_eq!(d.open_here(), vec![ask_id("ask-1")]);
}

// traces: D27 keep "An ask field with a display cap (an option's label, its consequence) is clipped at a character boundary by its constructor"
// traces: D27 test "An ask whose option label and consequence run past their caps is raised, shows clipped text, and keeps the full text"
#[tokio::test]
async fn an_ask_whose_option_label_and_consequence_run_past_their_caps_is_raised_clipped_and_keeps_the_whole_text() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    let label = "é".repeat(LABEL_CAP + 5);
    let consequence = "ü".repeat(CONSEQUENCE_CAP * 2);
    let mut ask = d.ask("ask-1", Asker::Session(asker));
    ask.questions[0].options.push(option(&label, &consequence));

    let clipped = raised(&d.asks, ask);

    assert_eq!(clipped, ask_id("ask-1"), "a capped field never refuses the ask");
    let shown = d.asks.here().remove(0).questions.remove(0).options.remove(2);
    assert_eq!(shown.label.chars().count(), LABEL_CAP);
    assert_eq!(shown.consequence.chars().count(), CONSEQUENCE_CAP);
    assert!(shown.label.ends_with('…') && shown.consequence.ends_with('…'), "{shown:?}");
    let whole = shown.whole.unwrap();
    assert_eq!((whole.label, whole.consequence), (label.clone(), consequence));
    let mut ask = d.ask("ask-2", Asker::Session(id("s-asker")));
    ask.questions[0].options = vec![option(&label, "short")];
    raised(&d.asks, ask);
    let one_cut = d.asks.here().remove(1).questions.remove(0).options.remove(0);
    assert_eq!(one_cut.whole.map(|whole| whole.consequence), Some("short".to_owned()), "one cut field keeps both whole");
    let short = d.asks.here().remove(0).questions.remove(0).options.remove(0);
    assert_eq!(short, option("Postgres", "one more table"), "a field within its cap is kept as written");
}

// traces: D27 not "KI-26: a press that silently does nothing when the asker is gone"
#[tokio::test]
async fn an_answer_to_an_ask_whose_asker_has_ended_is_refused_naming_it_and_the_ask_is_open_no_more() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone())));

    d.roster.remove(&asker);
    let answer = d.answer("ask-1", "Files", Hand::Person).await;

    assert_eq!(kind(&answer), Some(&RefusalKind::Gone), "{answer:?}");
    assert!(why(&answer).contains("s-asker"), "{answer:?}");
    assert_eq!(d.open_here(), Vec::<AskId>::new());
}

#[tokio::test]
async fn an_answer_with_a_value_short_is_refused() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker)));

    let none = d.asks.answer(&ask_id("ask-1"), AnswerBody { values: Vec::new() }, Hand::Person).await;
    let blank = d.answer("ask-1", " ", Hand::Person).await;

    assert_eq!(kind(&none), Some(&RefusalKind::Invalid), "{none:?}");
    assert_eq!(kind(&blank), Some(&RefusalKind::Invalid), "{blank:?}");
    assert_eq!(d.open_here(), vec![ask_id("ask-1")]);
}

#[tokio::test]
async fn an_asker_answers_its_own_ask_by_withdrawing_it_and_tend_answers_none() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone())));

    let own = d.answer("ask-1", "Files", Hand::Session(asker)).await;
    let tend = d.answer("ask-1", "Files", Hand::Tend).await;

    assert_eq!(kind(&own), Some(&RefusalKind::Denied), "{own:?}");
    assert_eq!(kind(&tend), Some(&RefusalKind::Denied), "{tend:?}");
}

#[tokio::test]
async fn an_ask_nobody_raised_is_unknown_naming_the_closest_open_ones() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-refunds", Asker::Session(asker)));

    let answer = d.answer("ask-refund", "Files", Hand::Person).await;

    let Some(RefusalKind::Unknown { closest }) = kind(&answer) else { panic!("{answer:?}") };
    assert_eq!(closest, &vec!["ask-refunds".to_owned()]);
}

#[tokio::test]
async fn a_code_tendys_ask_is_answered_to_its_rules() {
    let mut d = Daemon::new("home");
    let tendy = TendyId::parse("pantry").unwrap();
    raised(&d.asks, d.ask("ask-1", Asker::Tendy(tendy.clone())));

    d.answer("ask-1", "Files", Hand::Person).await;
    assert!(d.tendies.try_recv().is_err(), "nothing goes while Undo lasts");
    d.pass(UNDO).await;

    let (to, answered) = d.tendies.try_recv().unwrap();
    assert_eq!(to, tendy);
    assert_eq!((answered.ask, answered.by, answered.values), (ask_id("ask-1"), AnsweredBy::Person, vec!["Files".to_owned()]));
    assert_eq!(d.handed("Files"), 0, "no session hears a code Tendy's answer");
}

fn answering(ask: &str, value: &str) -> Answering {
    Answering { ask: ask_id(ask), values: vec![value.to_owned()] }
}

#[tokio::test]
async fn answers_given_all_at_once_reach_their_asker_at_once_as_one_message_and_cannot_be_undone() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone())));
    raised(&d.asks, d.ask("ask-2", Asker::Session(asker.clone())));

    let answer = d.asks.answer_all(&Asker::Session(asker), vec![answering("ask-1", "Files"), answering("ask-2", "Postgres")], Hand::Person).await;

    let Answer::Done(done) = &answer else { panic!("{answer:?}") };
    let answered: Vec<Answered> = serde_json::from_value(done.fields()["answered"].clone()).unwrap();
    assert_eq!(answered.iter().map(|a| a.ask.clone()).collect::<Vec<_>>(), vec![ask_id("ask-1"), ask_id("ask-2")]);
    assert!(answered.iter().all(|a| a.undo_until == a.at), "a Send's drafts were its Undo");
    let both = d.program.deliveries().iter().filter(|d| d.text.contains("→ Files") && d.text.contains("→ Postgres")).count();
    assert_eq!(both, 1, "the asker reads both answers in one message, with no wait");
    assert_eq!(kind(&d.asks.undo(&ask_id("ask-1"), &Hand::Person)), Some(&RefusalKind::Gone));
    d.pass(UNDO * 2).await;
    assert_eq!(d.handed("→ Files"), 1, "and never again");
    assert_eq!(d.open_here(), Vec::<AskId>::new());
}

#[tokio::test]
async fn answers_given_all_at_once_answer_none_when_one_ask_is_not_the_askers_open_one_or_one_body_does_not_fit() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    let other = d.session("s-other").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone())));
    raised(&d.asks, d.ask("ask-other", Asker::Session(other)));
    let to = Asker::Session(asker.clone());

    let stray = d.asks.answer_all(&to, vec![answering("ask-1", "Files"), answering("ask-other", "Files")], Hand::Person).await;
    let empty = d.asks.answer_all(&to, vec![answering("ask-1", "Files"), answering("ask-1", " ")], Hand::Person).await;
    let twice = d.asks.answer_all(&to, vec![answering("ask-1", "Files"), answering("ask-1", "Postgres")], Hand::Person).await;
    let none = d.asks.answer_all(&to, Vec::new(), Hand::Person).await;
    let by_asker = d.asks.answer_all(&to, vec![answering("ask-1", "Files")], Hand::Session(asker)).await;
    settle().await;

    assert_eq!(kind(&stray), Some(&RefusalKind::Gone), "{stray:?}");
    assert_eq!(kind(&empty), Some(&RefusalKind::Invalid), "{empty:?}");
    assert_eq!(kind(&twice), Some(&RefusalKind::Invalid), "{twice:?}");
    assert_eq!(kind(&none), Some(&RefusalKind::Invalid), "{none:?}");
    assert_eq!(kind(&by_asker), Some(&RefusalKind::Denied), "{by_asker:?}");
    assert_eq!(d.handed("Files"), 0, "a refused letter answers nothing");
    assert_eq!(d.open_here(), vec![ask_id("ask-1"), ask_id("ask-other")]);
}

#[tokio::test]
async fn answers_given_all_at_once_to_a_code_tendy_reach_its_rules_at_once_each_its_own() {
    let mut d = Daemon::new("home");
    let tendy = TendyId::parse("pantry").unwrap();
    raised(&d.asks, d.ask("ask-1", Asker::Tendy(tendy.clone())));
    raised(&d.asks, d.ask("ask-2", Asker::Tendy(tendy.clone())));

    let answer = d.asks.answer_all(&Asker::Tendy(tendy.clone()), vec![answering("ask-1", "Files"), answering("ask-2", "Postgres")], Hand::Person).await;

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    let (first, second) = (d.tendies.try_recv().unwrap(), d.tendies.try_recv().unwrap());
    assert_eq!((first.0, first.1.ask, second.0, second.1.ask), (tendy.clone(), ask_id("ask-1"), tendy, ask_id("ask-2")));
}

#[tokio::test]
async fn an_ask_past_its_answer_by_is_still_open_and_answerable() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker)));

    d.pass(Duration::from_secs(3600 * 3)).await;
    assert_eq!(d.open_here(), vec![ask_id("ask-1")], "answer_by informs only");
    assert_eq!(d.program.deliveries().len(), 0, "nobody is told its time passed");

    let answer = d.answer("ask-1", "Files", Hand::Person).await;
    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
}

// traces: D27 keep "An ask's asker is the caller, never what the ask says"
#[tokio::test]
async fn an_ask_is_its_callers_whatever_it_names_and_an_id_already_held_is_never_taken_over() {
    let d = Daemon::new("home");
    let (asker, other) = (d.session("s-asker").await, d.session("s-other").await);

    let raised = d.asks.raise(&Hand::Session(asker.clone()), d.ask("ask-1", Asker::Session(other.clone())));
    let taken_over = d.asks.raise(&Hand::Session(other.clone()), d.ask("ask-1", Asker::Session(other.clone())));
    let by_person = d.asks.raise(&Hand::Person, d.ask("ask-2", Asker::Session(asker.clone())));

    assert_eq!(raised, Ok(ask_id("ask-1")));
    assert!(matches!(taken_over, Err(Refusal { kind: RefusalKind::Denied, .. })), "{taken_over:?}");
    assert!(matches!(by_person, Err(Refusal { kind: RefusalKind::Denied, .. })), "{by_person:?}");
    let open = d.asks.here();
    assert_eq!(open.iter().map(|ask| (ask.id.clone(), ask.from.clone())).collect::<Vec<_>>(), vec![(ask_id("ask-1"), Asker::Session(asker))]);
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
    let home = Daemon::new("home");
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
    let devbox = Daemon::new("devbox");
    let laptop = Daemon::new("laptop");
    let far_asker = devbox.session("s-far").await;
    raised(&devbox.asks, devbox.ask("ask-far", Asker::Session(far_asker)));
    let home = linked(&[&devbox, &laptop], Some(("laptop", LinkFault::SignedOut))).await;
    let near = home.session("s-near").await;
    raised(&home.asks, home.ask("ask-near", Asker::Session(near)));

    let open = home.asks.open().await;

    assert!(open.iter().any(|o| matches!(o, OpenAsk::Here(ask) if ask.id == ask_id("ask-near"))), "{open:?}");
    assert!(open.iter().any(|o| matches!(o, OpenAsk::Far { machine, ask } if machine.as_str() == "devbox" && ask.id == ask_id("ask-far"))), "{open:?}");
    assert!(open.iter().any(|o| matches!(o, OpenAsk::Unreachable(fault) if fault.id == "laptop" && fault.reason == MachineReason::SignedOut)), "{open:?}");
    assert_eq!(open.len(), 3);
}

// traces: D27 keep "The person's words to a session that holds open asks it raised carry one Tend line"
#[tokio::test]
async fn the_persons_words_to_a_session_name_each_open_ask_it_raised_so_it_can_withdraw_one_they_answer() {
    let d = Daemon::new("home");
    let asker = d.session("s-asker").await;
    let other = d.session("s-other").await;
    raised(&d.asks, d.ask("ask-1", Asker::Session(asker.clone())));
    raised(&d.asks, d.ask("ask-2", Asker::Session(other)));

    let told = d.asks.with_open_asks(&asker, "use files".to_owned());
    assert!(told.starts_with("use files\n\n"), "{told}");
    assert!(told.contains("ask-1 \"Which store keeps refunds?\""), "{told}");
    assert!(!told.contains("ask-2"), "another session's ask was named: {told}");
    assert!(told.contains("messages.withdraw"), "{told}");

    assert!(matches!(d.asks.withdraw(&ask_id("ask-1"), "answered in chat".to_owned(), &Hand::Session(asker.clone())), Answer::Done(_)));
    assert_eq!(d.asks.with_open_asks(&asker, "thanks".to_owned()), "thanks", "a closed ask is named again");
}
