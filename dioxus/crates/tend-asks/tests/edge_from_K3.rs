#![allow(clippy::unwrap_used, clippy::expect_used)]
//! D27 -> A9: what the asks region needs from D27, through the verbs R2 serves it with
//! (`asks.answer` = `answer(.., Hand::Person)`, `asks.undo` = `undo`, `Data.asks` = `open`).
//! A9 hides an ask while its answer is out, reads `undo_until` from the `answered` field of a done
//! answer, offers Undo while `now < undo_until`, shows a refusal's why, and draws an option's
//! `whole` under "Read the whole ask".

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use tend_asks::{AnswerBody, Asks, CONSEQUENCE_CAP, LABEL_CAP, OpenAsk, UNDO};
use tend_programs::{
    BoxFuture, Capabilities, Credential, FakeProgram, Guidance, LaunchPlan, LaunchRefusal, McpServer, Program, ProgramName, Route, Running, SessionId,
};
use tend_sdk::testing::{FakeLookup, FakeRoster};
use tend_sdk::world::{Clock, FakeWorld};
use tend_sdk::{RosterEntry, SessionLookup};
use tend_turns::{Conversations, Launcher, Turns};
use tend_wire::next::{
    Answer, Answered, AnsweredBy, Ask, AskId, AskOption, Asker, GardenId, Hand, Question, Refusal, RefusalKind, ScarfId, TendyId, Wait, Whole, WorkState,
};
use tokio::sync::{mpsc, watch};

async fn writer(w: &tend_sdk::World) -> Arc<tend_state::Writer> {
    Arc::new(tend_state::Writer::open(std::path::Path::new("/state"), w).await.unwrap().0)
}

/// Raises `ask` as the hand its `from` names, as R2 hands on its caller; an id raised again is
/// refused and the first stays.
async fn raised(asks: &Asks, ask: Ask) {
    let by = match &ask.from {
        Asker::Session(s) => Hand::Session(s.clone()),
        Asker::Tendy(t) => Hand::Tendy(t.clone()),
    };
    let _ = asks.raise(&by, ask).await;
}

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async { Err(LaunchRefusal::Missing("no switch here".to_owned())) }.boxed()
    }
}

async fn settle() {
    for _ in 0..1000 {
        tokio::task::yield_now().await;
    }
}

fn ask_id(text: &str) -> AskId {
    AskId::parse(text).unwrap()
}

fn option(label: &str, consequence: &str) -> AskOption {
    AskOption { label: label.to_owned(), consequence: consequence.to_owned(), lean: false, whole: None }
}

struct Home {
    fake: FakeWorld,
    program: FakeProgram,
    roster: FakeRoster,
    conversations: Conversations,
    asks: Asks,
    _tendies: mpsc::UnboundedReceiver<(TendyId, Answered)>,
    _links: watch::Sender<BTreeMap<tend_sdk::world::MachineId, Arc<tend_link::Link>>>,
    turns: std::sync::Mutex<Vec<Turns>>,
}

impl Home {
    async fn new() -> Home {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let roster = FakeRoster::new(Vec::new());
        let conversations = Conversations::new(world.clone(), "/data/conversations", Arc::new(NoSwitch));
        let sessions: Arc<dyn SessionLookup> = Arc::new(FakeLookup::new(roster.clone()));
        let (links, read) = watch::channel(BTreeMap::new());
        let (tell, tendies) = mpsc::unbounded_channel();
        let asks = Asks::new(sessions, conversations.clone(), read, tell, writer(&world).await, world.clone());
        let program = FakeProgram::new(ProgramName::parse("claude-code").unwrap(), Capabilities::default(), world);
        Home { fake, program, roster, conversations, asks, _tendies: tendies, _links: links, turns: Default::default() }
    }

    async fn session(&self, s: &str) -> Asker {
        let id = SessionId::parse(s).unwrap();
        self.roster.put(RosterEntry {
            id: id.clone(),
            callsign: format!("{s}-sign"),
            scarf: ScarfId::parse("builder").unwrap(),
            garden: GardenId::parse("home").unwrap(),
            host: tend_sdk::world::MachineId::parse("home").unwrap(),
            worktree: None,
            state: WorkState::Idle,
            parent: None,
        });
        let route = Route { program: ProgramName::parse("claude-code").unwrap(), credential: Credential::Own, model: None, effort: None };
        let plan = LaunchPlan {
            declared: Default::default(),
            cwd: "/work".into(),
            folder: "/tend/conversations/session".into(),
            guidance: Guidance::tend(),
            skills: Vec::new(),
            route,
            mcp: McpServer { command: "/bundle/tend-helper".into(), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
            hook: None,
            resume: None,
        };
        let running = self.program.launch(plan).await.unwrap();
        let turns = self.conversations.start(id.clone(), running).await;
        self.turns.lock().unwrap().push(turns);
        settle().await;
        Asker::Session(id)
    }

    fn ask(&self, ask: &str, from: Asker, options: Vec<AskOption>) -> Ask {
        let now = self.fake.clock.wall();
        Ask {
            id: ask_id(ask),
            from,
            context: "choosing the refund store".to_owned(),
            questions: vec![Question { question: "Which store keeps refunds?".to_owned(), options }],
            wait: Wait::Blocks,
            raised_at: now,
            answer_by: now.checked_add(Duration::from_secs(3600)).unwrap(),
            field: Default::default(),
        }
    }

    async fn raise(&self, ask: &str, from: Asker) {
        raised(&self.asks, self.ask(ask, from, vec![option("Postgres", "one more table"), option("Files", "no migration")])).await;
    }

    async fn press(&self, ask: &str, value: &str) -> Answer {
        let answer = self.asks.answer(&ask_id(ask), AnswerBody { values: vec![value.to_owned()] }, Hand::Person).await;
        settle().await;
        answer
    }

    async fn pass(&self, by: Duration) {
        self.fake.clock.advance(by);
        settle().await;
    }

    async fn open_ids(&self) -> Vec<AskId> {
        self.asks
            .open()
            .await
            .into_iter()
            .filter_map(|o| match o {
                OpenAsk::Here(ask) => Some(ask.id),
                _ => None,
            })
            .collect()
    }

    async fn open_ask(&self, ask: &str) -> Ask {
        self.asks
            .open()
            .await
            .into_iter()
            .find_map(|o| match o {
                OpenAsk::Here(a) if a.id == ask_id(ask) => Some(a),
                _ => None,
            })
            .expect("the ask is open")
    }

    fn handed(&self, words: &str) -> usize {
        self.program.deliveries().iter().filter(|d| d.text.contains(words)).count()
    }
}

fn answered(answer: &Answer) -> Answered {
    let Answer::Done(done) = answer else { panic!("not done: {answer:?}") };
    serde_json::from_value(done.fields()["answered"].clone()).unwrap()
}

fn refusal(answer: &Answer) -> (&RefusalKind, &str) {
    match answer {
        Answer::Refused(Refusal { kind, why, .. }) => (kind, why.as_str()),
        other => panic!("not refused: {other:?}"),
    }
}

#[tokio::test]
async fn the_persons_answer_carries_undo_until_a9_offers_undo_by_and_the_ask_leaves_the_open_asks_meanwhile() {
    let home = Home::new().await;
    let asker = home.session("s-asker").await;
    home.raise("ask-1", asker).await;
    let now = home.fake.clock.wall();

    let answer = home.press("ask-1", "Files").await;

    let answered = answered(&answer);
    assert_eq!(answered.by, AnsweredBy::Person);
    assert!(answered.undo_until > now, "A9 offers Undo only while now < undo_until");
    assert_eq!(home.open_ids().await, Vec::<AskId>::new(), "a read while Undo lasts must not bring the ask back to A9");
}

#[tokio::test]
async fn undo_before_undo_until_brings_the_same_ask_back_whole_and_nothing_reaches_the_asker() {
    let home = Home::new().await;
    let asker = home.session("s-asker").await;
    let long = "x".repeat(LABEL_CAP + 20);
    raised(&home.asks, home.ask("ask-1", asker, vec![option(&long, "no migration"), option("Postgres", "one more table")])).await;
    let before = home.open_ask("ask-1").await;
    home.press("ask-1", "Postgres").await;

    home.pass(UNDO / 2).await;
    let undone = home.asks.undo(&ask_id("ask-1"), &Hand::Person).await;
    home.pass(UNDO * 3).await;

    assert!(matches!(undone, Answer::Done(_)), "{undone:?}");
    assert_eq!(home.open_ask("ask-1").await, before, "the ask A9 shows again is the one it hid, its whole text kept");
    assert_eq!(home.handed("Postgres"), 0);
}

#[tokio::test]
async fn an_undo_at_undo_until_is_refused_with_a_why_and_the_ask_stays_answered() {
    let home = Home::new().await;
    let asker = home.session("s-asker").await;
    home.raise("ask-1", asker).await;
    let until = answered(&home.press("ask-1", "Files").await).undo_until;
    let wait = Duration::try_from(until.duration_since(home.fake.clock.wall())).unwrap();

    home.pass(wait).await;
    let late = home.asks.undo(&ask_id("ask-1"), &Hand::Person).await;

    let (_, why) = refusal(&late);
    assert!(!why.trim().is_empty(), "A9 shows D27's why");
    assert_eq!(home.open_ids().await, Vec::<AskId>::new(), "a refused undo leaves the ask answered");
    assert_eq!(home.handed("Files"), 1, "and the answer reached its asker once");
}

#[tokio::test]
async fn undo_on_an_ask_nobody_answered_is_refused_and_leaves_it_open() {
    let home = Home::new().await;
    let asker = home.session("s-asker").await;
    home.raise("ask-1", asker).await;

    let undone = home.asks.undo(&ask_id("ask-1"), &Hand::Person).await;

    let (_, why) = refusal(&undone);
    assert!(!why.trim().is_empty());
    assert_eq!(home.open_ids().await, vec![ask_id("ask-1")]);
}

#[tokio::test]
async fn a_second_press_on_another_device_while_undo_lasts_is_refused_and_the_first_answer_goes() {
    let home = Home::new().await;
    let asker = home.session("s-asker").await;
    home.raise("ask-1", asker).await;
    home.press("ask-1", "Files").await;

    let second = home.press("ask-1", "Postgres").await;
    home.pass(UNDO * 2).await;

    let (_, why) = refusal(&second);
    assert!(!why.trim().is_empty());
    assert_eq!(home.handed("Files"), 1);
    assert_eq!(home.handed("Postgres"), 0);
}

#[tokio::test]
async fn a_press_racing_its_askers_withdrawal_is_refused_with_the_askers_why() {
    let home = Home::new().await;
    let asker = home.session("s-asker").await;
    home.raise("ask-1", asker.clone()).await;
    let Asker::Session(session) = asker else { unreachable!() };
    let withdrawn = home.asks.withdraw(&ask_id("ask-1"), "the store was chosen in the spec".to_owned(), &Hand::Session(session)).await;
    assert!(matches!(withdrawn, Answer::Done(_)), "{withdrawn:?}");

    let late = home.press("ask-1", "Files").await;

    let (kind, why) = refusal(&late);
    assert_eq!(kind, &RefusalKind::Gone);
    assert!(why.contains("the store was chosen in the spec"), "{why}");
    assert_eq!(home.open_ids().await, Vec::<AskId>::new(), "the next read drops it");
}

#[tokio::test]
async fn a_press_on_an_ask_whose_session_ended_is_refused_naming_the_asker() {
    let home = Home::new().await;
    let asker = home.session("s-asker").await;
    home.raise("ask-1", asker).await;
    home.roster.remove(&SessionId::parse("s-asker").unwrap());
    settle().await;

    let answer = home.press("ask-1", "Files").await;

    let (kind, why) = refusal(&answer);
    assert_eq!(kind, &RefusalKind::Gone);
    assert!(why.contains("s-asker"), "a press never silently does nothing when the asker is gone: {why}");
}

#[tokio::test]
async fn a_code_tendys_ask_reaches_a9_under_its_asker_and_takes_the_persons_answer() {
    let home = Home::new().await;
    let tendy = TendyId::parse("lander").unwrap();
    home.raise("ask-9", Asker::Tendy(tendy.clone())).await;

    assert_eq!(home.open_ask("ask-9").await.from, Asker::Tendy(tendy));
    let answer = home.press("ask-9", "Files").await;
    assert_eq!(answered(&answer).by, AnsweredBy::Person);
}

#[tokio::test]
async fn a_multibyte_label_and_consequence_past_their_caps_are_clipped_within_the_caps_and_whole_keeps_both() {
    let home = Home::new().await;
    let asker = home.session("s-asker").await;
    let label = "é".repeat(LABEL_CAP * 2);
    let consequence = "ü".repeat(CONSEQUENCE_CAP + 1);
    raised(&home.asks, home.ask("ask-1", asker, vec![option(&label, &consequence), option("Files", "no migration")])).await;

    let shown = home.open_ask("ask-1").await;
    let clipped = &shown.questions[0].options[0];

    assert!(clipped.label.chars().count() <= LABEL_CAP, "{}", clipped.label.chars().count());
    assert!(clipped.consequence.chars().count() <= CONSEQUENCE_CAP);
    assert!(clipped.label.chars().count() < label.chars().count());
    let whole = clipped.whole.as_ref().expect("whole keeps what the cap cut");
    assert_eq!((whole.label.as_str(), whole.consequence.as_str()), (label.as_str(), consequence.as_str()));
    assert_eq!(shown.questions[0].options[1].whole, None, "an option the caps never cut carries no whole");
}

#[tokio::test]
async fn an_option_cut_in_its_label_only_keeps_the_consequence_whole_too_and_one_at_the_cap_is_not_cut() {
    let home = Home::new().await;
    let asker = home.session("s-asker").await;
    let long = "a".repeat(LABEL_CAP + 1);
    let exact = "b".repeat(LABEL_CAP);
    raised(&home.asks, home.ask("ask-1", asker, vec![option(&long, "no migration"), option(&exact, "one more table")])).await;

    let shown = home.open_ask("ask-1").await;
    let options = &shown.questions[0].options;

    let whole = options[0].whole.as_ref().expect("cut");
    assert_eq!((whole.label.as_str(), whole.consequence.as_str()), (long.as_str(), "no migration"));
    assert_eq!(options[0].consequence, "no migration");
    assert_eq!((options[1].label.as_str(), options[1].whole.as_ref()), (exact.as_str(), None));
}

#[tokio::test]
async fn past_answer_by_the_ask_is_still_open_to_a9_and_its_press_works() {
    let home = Home::new().await;
    let asker = home.session("s-asker").await;
    home.raise("ask-1", asker).await;

    home.pass(Duration::from_secs(7200)).await;

    assert_eq!(home.open_ids().await, vec![ask_id("ask-1")]);
    assert!(matches!(home.press("ask-1", "Files").await, Answer::Done(_)));
}

#[tokio::test]
async fn an_ask_read_many_times_and_raised_again_is_one_ask_to_a9() {
    let home = Home::new().await;
    let asker = home.session("s-asker").await;
    home.raise("ask-1", asker.clone()).await;
    home.raise("ask-1", asker).await;

    home.open_ids().await;
    assert_eq!(home.open_ids().await, vec![ask_id("ask-1")]);
}

#[tokio::test]
async fn a_whole_the_asker_wrote_never_reaches_a9_only_the_one_d27_keeps_for_a_cut() {
    let home = Home::new().await;
    let asker = home.session("s-asker").await;
    let planted = |label: &str| AskOption {
        whole: Some(Whole { label: "not what was asked".to_owned(), consequence: "nor this".to_owned() }),
        ..option(label, "no migration")
    };
    let long = "c".repeat(LABEL_CAP + 1);
    raised(&home.asks, home.ask("ask-1", asker, vec![planted("Files"), planted(&long)])).await;

    let shown = home.open_ask("ask-1").await;
    let options = &shown.questions[0].options;

    assert_eq!(options[0].whole, None, "an option the caps never cut carries no whole");
    let whole = options[1].whole.as_ref().expect("cut");
    assert_eq!((whole.label.as_str(), whole.consequence.as_str()), (long.as_str(), "no migration"));
}
