//! K5's edge tests on D5: what P1-P4 (the program adapters) need from the conversation that reads
//! them. Each adapter fills C6's `Running`; here a scripted program stands where an adapter stands,
//! as a real one behaves: its events arrive when its program sends them, it answers `Busy` while its
//! program works a turn of its own, `Unsupported(Steer)` when it cannot steer, and whatever its
//! program says to a stop. Only the program and the world are fake; D5 runs whole.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::{BTreeMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use futures::channel::mpsc;
use futures::future::ready;
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use tend_programs::{
    BoxFuture, Credential, DeliveryFault, Hand, Interrupt, ItemKind, ItemOutcome, ItemRef, LaunchRefusal, Launched, McpServer, Mode, ProgramEvent, ProgramName,
    ResumeToken, Route, Running, SessionId, TurnEvent, TurnEvents,
};
use tend_turns::{Conversations, Cursor, Delivered, Delivery, Launcher, Row, STOP_GRACE, Turns, Wait, When, assemble};
use tend_wire::r#gen::types::{ConversationItemRole, ConversationPart, ConversationPartToolState};
use tend_world::FakeWorld;

/// What a program took and what it will answer next, as the test scripts it.
#[derive(Default)]
struct Script {
    /// Every delivery the program took, in order; a refused one is not taken.
    taken: Vec<tend_programs::Delivery>,
    /// The program works a turn of its own, so a prompt answers `Busy` (Pi's "already processing").
    busy: bool,
    /// It takes words mid-turn.
    steer: bool,
    /// What its next stops answer; `Accepted` once these run out.
    stops: VecDeque<Interrupt>,
    /// The program never acknowledges a stop, as a hung program never answers its port's interrupt
    /// request.
    deaf: bool,
    /// How many stops it was sent.
    stopped: usize,
}

/// One launch of a program, driven by the test: `say` is the program's traffic as its port
/// translates it.
#[derive(Clone)]
struct Program {
    script: Arc<Mutex<Script>>,
    say: mpsc::UnboundedSender<ProgramEvent>,
}

struct Launch {
    script: Arc<Mutex<Script>>,
    heard: mpsc::UnboundedReceiver<ProgramEvent>,
}

fn program(steer: bool) -> (Program, Box<dyn Running>) {
    let script = Arc::new(Mutex::new(Script { steer, ..Script::default() }));
    let (say, heard) = mpsc::unbounded();
    (Program { script: script.clone(), say }, Box::new(Launch { script, heard }))
}

impl Program {
    fn says(&self, events: impl IntoIterator<Item = ProgramEvent>) {
        for event in events {
            self.say.unbounded_send(event).unwrap();
        }
    }

    fn taken(&self) -> Vec<tend_programs::Delivery> {
        self.script.lock().unwrap().taken.clone()
    }

    fn set_busy(&self, busy: bool) {
        self.script.lock().unwrap().busy = busy;
    }

    fn answer_stop(&self, with: Interrupt) {
        self.script.lock().unwrap().stops.push_back(with);
    }

    fn stopped(&self) -> usize {
        self.script.lock().unwrap().stopped
    }

    fn go_deaf(&self) {
        self.script.lock().unwrap().deaf = true;
    }
}

impl Running for Launch {
    fn deliver(&mut self, d: tend_programs::Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        let mut script = self.script.lock().unwrap();
        let answer = match d.mode {
            Mode::Steer if !script.steer => Err(DeliveryFault::Unsupported(Mode::Steer)),
            Mode::Prompt if script.busy => Err(DeliveryFault::Busy),
            _ => {
                script.taken.push(d);
                Ok(())
            }
        };
        ready(answer).boxed()
    }

    fn events(&mut self) -> BoxStream<'_, ProgramEvent> {
        (&mut self.heard).boxed()
    }

    fn stop(&mut self) -> BoxFuture<'_, Interrupt> {
        let mut script = self.script.lock().unwrap();
        script.stopped += 1;
        if script.deaf {
            return futures::future::pending().boxed();
        }
        ready(script.stops.pop_front().unwrap_or(Interrupt::Accepted)).boxed()
    }
}

/// Hands out the launches a test scripted, in order, and keeps every route it was asked for.
#[derive(Default)]
struct Relaunches {
    ready: Mutex<VecDeque<Box<dyn Running>>>,
    asked: Mutex<Vec<(SessionId, Route)>>,
}

impl Launcher for Relaunches {
    fn launch(&self, s: &SessionId, to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        self.asked.lock().unwrap().push((s.clone(), to));
        let next = self.ready.lock().unwrap().pop_front().ok_or_else(|| LaunchRefusal::Missing("nothing scripted".into()));
        ready(next).boxed()
    }
}

struct Room {
    fake: FakeWorld,
    conversations: Conversations,
    relaunches: Arc<Relaunches>,
    events: BoxStream<'static, (SessionId, TurnEvent)>,
    session: SessionId,
}

impl Room {
    fn new() -> Room {
        let fake = FakeWorld::new();
        let relaunches = Arc::new(Relaunches::default());
        let conversations = Conversations::new(fake.world.clone(), "/conversations", relaunches.clone());
        let events = conversations.subscribe();
        Room { fake, conversations, relaunches, events, session: SessionId::parse("session-1").unwrap() }
    }

    async fn start(&self, running: Box<dyn Running>) -> Turns {
        let turns = self.conversations.start(self.session.clone(), running).await;
        settle().await;
        turns
    }

    /// The turn events sent so far for this room's session, in order.
    fn heard(&mut self) -> Vec<TurnEvent> {
        let mut heard = Vec::new();
        while let Some(Some((s, event))) = self.events.next().now_or_never() {
            if s == self.session {
                heard.push(event);
            }
        }
        heard
    }

    fn rows(turns: &Turns) -> Vec<Row> {
        turns.page(Cursor::Recent).rows
    }
}

/// Lets every task run until none has more to do; nothing here waits on a clock.
async fn settle() {
    for _ in 0..200 {
        tokio::task::yield_now().await;
    }
}

fn pi() -> ProgramName {
    ProgramName::parse("pi").unwrap()
}

fn own_route() -> Route {
    Route { program: pi(), credential: Credential::Own, model: None, effort: None }
}

fn person(words: &str, when: When) -> Delivery {
    Delivery { words: words.into(), from: Hand::Person, when, files: Vec::new() }
}

fn item(name: &str) -> ItemRef {
    ItemRef(name.into())
}

fn message(name: &str, text: &str) -> Vec<ProgramEvent> {
    vec![
        ProgramEvent::ItemOpened { item: item(name), kind: ItemKind::Message },
        ProgramEvent::TextDelta { item: item(name), text: text.into() },
        ProgramEvent::ItemClosed { item: item(name), outcome: ItemOutcome::Done },
    ]
}

fn texts(rows: &[Row]) -> Vec<String> {
    rows.iter()
        .filter(|row| row.item.role == ConversationItemRole::Agent)
        .flat_map(|row| &row.item.parts)
        .filter_map(|part| match part {
            ConversationPart::Text { text } => Some(text.clone()),
            _ => None,
        })
        .collect()
}

fn tool_states(rows: &[Row]) -> Vec<ConversationPartToolState> {
    rows.iter()
        .flat_map(|row| &row.item.parts)
        .filter_map(|part| match part {
            ConversationPart::Tool { state, .. } => Some(state.clone()),
            _ => None,
        })
        .collect()
}

fn prompts(taken: &[tend_programs::Delivery]) -> Vec<(Mode, String)> {
    taken.iter().map(|d| (d.mode, d.text.clone())).collect()
}

fn launched() -> ProgramEvent {
    let helper = McpServer { command: PathBuf::from("/Applications/Tend.app/Contents/MacOS/tend-helper"), args: vec!["mcp".into()], env: BTreeMap::new() };
    ProgramEvent::Launched(Launched { guidance: "guidance".into(), tools_at: "the tools named `tend__<name>`".into(), mcp: helper, hook: None })
}

/// P1-P4 record a scenario's expected transcript as `assemble(events, recorded)`; that is only right
/// if a live conversation shows the same rows for the same events.
#[tokio::test]
async fn a_recordings_transcript_is_what_a_live_conversation_shows_for_its_events() {
    let room = Room::new();
    let (program, running) = program(false);
    let turns = room.start(running).await;
    let mut events = vec![launched(), ProgramEvent::Resumable(ResumeToken("conversation-1".into())), ProgramEvent::TurnStarted];
    events.extend(message("m1", "looking"));
    events.extend([
        ProgramEvent::ItemOpened { item: item("t1"), kind: ItemKind::Tool { tool: "tend__files_give".into() } },
        ProgramEvent::ItemClosed { item: item("t1"), outcome: ItemOutcome::Done },
        ProgramEvent::ItemOpened { item: item("c1"), kind: ItemKind::Command { line: "rm -r build".into() } },
        ProgramEvent::ItemClosed { item: item("c1"), outcome: ItemOutcome::Blocked { why: "the gate said no".into() } },
        ProgramEvent::Usage { input_tokens: 10, output_tokens: 3 },
        ProgramEvent::TurnEnded,
    ]);

    program.says(events.clone());
    settle().await;

    let live = Room::rows(&turns);
    assert!(!live.is_empty(), "the turn shows rows");
    assert_eq!(live, assemble(&events, room.fake.world.clock.wall()));
}

/// A port names an item only as its program's traffic does, and its translation reads a message
/// the same however often it comes; the assembler keeps one row per item.
#[test]
fn an_item_its_program_opens_and_closes_twice_is_one_row() {
    let opened = ProgramEvent::ItemOpened { item: item("m1"), kind: ItemKind::Message };
    let closed = ProgramEvent::ItemClosed { item: item("m1"), outcome: ItemOutcome::Done };
    let events = vec![
        ProgramEvent::TurnStarted,
        opened.clone(),
        opened,
        ProgramEvent::TextDelta { item: item("m1"), text: "hello".into() },
        closed.clone(),
        closed,
        ProgramEvent::TurnEnded,
    ];

    let rows = assemble(&events, FakeWorld::START);

    assert_eq!(texts(&rows), ["hello"]);
}

/// A port reports a program that ends mid-command as `Exited`; what it left open fails.
#[test]
fn a_command_left_open_when_its_program_exits_fails() {
    let events = vec![
        ProgramEvent::TurnStarted,
        ProgramEvent::ItemOpened { item: item("c1"), kind: ItemKind::Command { line: "cargo test".into() } },
        ProgramEvent::Exited { code: Some(137) },
    ];

    let rows = assemble(&events, FakeWorld::START);

    assert_eq!(tool_states(&rows), [ConversationPartToolState::Failed]);
}

/// P1's Test: Pi's "already processing" decodes as `Busy`; the words wait for the turn and go once,
/// as a prompt, when it ends.
#[tokio::test]
async fn a_prompt_its_program_answers_busy_goes_again_once_the_turn_ends() {
    let mut room = Room::new();
    let (program, running) = program(false);
    let turns = room.start(running).await;
    program.set_busy(true);

    let answer = turns.deliver(person("and the tests?", When::Queue)).await;
    settle().await;

    assert!(matches!(answer, Delivered::Queued), "busy words wait for the running turn: {answer:?}");
    assert!(program.taken().is_empty(), "nothing is taken while the program works its own turn");

    program.says([ProgramEvent::TurnStarted]);
    program.says(message("m1", "done with my own turn"));
    program.set_busy(false);
    program.says([ProgramEvent::TurnEnded]);
    settle().await;

    assert_eq!(prompts(&program.taken()), [(Mode::Prompt, "and the tests?".to_owned())]);
    assert!(room.heard().contains(&TurnEvent::Started), "the words start the next turn");
}

/// A port without steer answers `Unsupported(Steer)`; the words go once, as the next turn.
#[tokio::test]
async fn a_steer_its_program_cannot_take_goes_once_as_the_next_turn() {
    let room = Room::new();
    let (program, running) = program(false);
    let turns = room.start(running).await;
    turns.deliver(person("mend the build", When::Queue)).await;
    program.says([ProgramEvent::TurnStarted]);
    settle().await;

    let answer = turns.deliver(person("use the nightly", When::Steer)).await;
    settle().await;
    assert!(matches!(answer, Delivered::Queued), "a steer the program cannot take waits for the turn: {answer:?}");

    program.says([ProgramEvent::TurnEnded]);
    settle().await;

    assert_eq!(prompts(&program.taken()), [(Mode::Prompt, "mend the build".to_owned()), (Mode::Prompt, "use the nightly".to_owned())]);
}

/// A port with steer takes words into the running turn, once.
#[tokio::test]
async fn a_steer_its_program_takes_goes_into_the_running_turn_once() {
    let room = Room::new();
    let (program, running) = program(true);
    let turns = room.start(running).await;
    turns.deliver(person("mend the build", When::Queue)).await;
    program.says([ProgramEvent::TurnStarted]);
    settle().await;

    let answer = turns.deliver(person("use the nightly", When::Steer)).await;
    program.says([ProgramEvent::TurnEnded]);
    settle().await;

    assert_eq!(answer, Delivered::Steered);
    assert_eq!(prompts(&program.taken()), [(Mode::Prompt, "mend the build".to_owned()), (Mode::Steer, "use the nightly".to_owned())]);
}

/// P2: Claude Code reports a background agent after the turn that started it ends; the turn stays
/// open meanwhile and words go in as steers, and it ends when the agent reports.
#[tokio::test]
async fn a_turn_its_programs_background_agent_holds_open_takes_words_as_steers() {
    let mut room = Room::new();
    let (program, running) = program(true);
    let turns = room.start(running).await;
    turns.deliver(person("read it over", When::Queue)).await;
    program.says([
        ProgramEvent::TurnStarted,
        ProgramEvent::ItemOpened { item: item("a1"), kind: ItemKind::Agent { name: "reviewer".into() } },
        ProgramEvent::TurnEnded,
    ]);
    settle().await;
    room.heard();

    let answer = turns.deliver(person("and the docs", When::Queue)).await;
    settle().await;

    assert_eq!(answer, Delivered::Steered);
    assert_eq!(program.taken().last().map(|d| d.mode), Some(Mode::Steer));
    assert!(!room.heard().contains(&TurnEvent::Ended), "the agent still runs");

    program.says([ProgramEvent::ItemClosed { item: item("a1"), outcome: ItemOutcome::Done }]);
    settle().await;

    assert!(room.heard().contains(&TurnEvent::Ended));
}

/// A port passes its program's answer to a stop through; one that refuses is sent the stop again
/// after the grace, and the turn is put to rest, so the conversation takes words again.
#[tokio::test]
async fn a_stop_its_program_refuses_is_sent_again_after_the_grace_and_the_turn_rests() {
    let mut room = Room::new();
    let (program, running) = program(false);
    let turns = room.start(running).await;
    turns.deliver(person("write the report", When::Queue)).await;
    program.says([ProgramEvent::TurnStarted, ProgramEvent::ItemOpened { item: item("c1"), kind: ItemKind::Command { line: "make".into() } }]);
    settle().await;
    program.answer_stop(Interrupt::Refused("writing a file".into()));
    program.answer_stop(Interrupt::Refused("still writing".into()));

    let stopped = turns.stop(Hand::Person).await;
    settle().await;
    assert!(stopped.stopping);
    assert_eq!(program.stopped(), 1);

    room.fake.clock.advance(STOP_GRACE);
    settle().await;

    assert_eq!(program.stopped(), 2, "the refused stop is sent again after the grace");
    assert!(room.heard().contains(&TurnEvent::Ended), "the turn is put to rest");
    assert_eq!(tool_states(&Room::rows(&turns)), [ConversationPartToolState::Failed]);
    assert_eq!(turns.deliver(person("try again", When::Queue)).await, Delivered::Started);
}

/// P1-P4 report a compaction as `Compacting`, then `SessionReset` once done; words wait quietly
/// meanwhile and go once, as a prompt, when the context starts over (KI-2).
#[tokio::test]
async fn words_wait_out_a_compaction_its_program_reports_and_go_once() {
    let mut room = Room::new();
    let (program, running) = program(false);
    let turns = room.start(running).await;
    program.says([ProgramEvent::Compacting]);
    settle().await;

    let answer = turns.deliver(person("carry on", When::Queue)).await;
    settle().await;

    assert_eq!(answer, Delivered::Held(Wait::Compacting));
    assert!(room.heard().contains(&TurnEvent::Compacting));
    assert!(program.taken().is_empty());

    program.says([ProgramEvent::SessionReset]);
    settle().await;

    assert_eq!(prompts(&program.taken()), [(Mode::Prompt, "carry on".to_owned())]);
}

/// A port reports `Resumable` each time its program names its conversation (Claude Code names it on
/// every turn); each is passed on, in order, so the latest counts.
#[tokio::test]
async fn each_conversation_its_program_names_is_passed_on_in_order() {
    let mut room = Room::new();
    let (program, running) = program(false);
    let _turns = room.start(running).await;

    program.says([ProgramEvent::Resumable(ResumeToken("first".into())), ProgramEvent::Resumable(ResumeToken("second".into()))]);
    settle().await;

    let named: Vec<_> = room
        .heard()
        .into_iter()
        .filter_map(|event| match event {
            TurnEvent::Resumable(token) => Some(token.0),
            _ => None,
        })
        .collect();
    assert_eq!(named, ["first", "second"]);
}

/// P3: Codex never lists its tools again, so a session whose tool list changed is relaunched on the
/// same route; asked mid-turn, it lets the turn finish, launches once, and the next words go to the
/// new launch.
#[tokio::test]
async fn a_relaunch_on_the_same_route_lands_once_the_turn_ends_and_launches_once() {
    let mut room = Room::new();
    let (first, running) = program(false);
    let turns = room.start(running).await;
    turns.deliver(person("mend the build", When::Queue)).await;
    first.says([ProgramEvent::TurnStarted]);
    settle().await;
    let (second, relaunched) = program(false);
    room.relaunches.ready.lock().unwrap().push_back(relaunched);

    let conversations = room.conversations.clone();
    let session = room.session.clone();
    let switching = tokio::spawn(async move { conversations.switch(&session, own_route()).await });
    settle().await;
    assert!(room.relaunches.asked.lock().unwrap().is_empty(), "the running turn finishes first");

    first.says(message("m1", "fixed"));
    first.says([ProgramEvent::TurnEnded]);
    settle().await;

    assert_eq!(switching.await.unwrap(), Ok(()));
    assert_eq!(*room.relaunches.asked.lock().unwrap(), [(room.session.clone(), own_route())]);
    assert!(room.heard().contains(&TurnEvent::Switched(own_route())));

    turns.deliver(person("now the tests", When::Queue)).await;
    settle().await;
    assert_eq!(prompts(&second.taken()), [(Mode::Prompt, "now the tests".to_owned())]);
    assert_eq!(prompts(&first.taken()), [(Mode::Prompt, "mend the build".to_owned())]);
}

/// Each launch names its items as its own traffic does, so a relaunched program names `item-1`
/// again; its rows are new rows after the old ones, never merged into them.
#[tokio::test]
async fn items_a_relaunched_program_names_again_are_new_rows() {
    let room = Room::new();
    let (first, running) = program(false);
    let turns = room.start(running).await;
    first.says([ProgramEvent::TurnStarted]);
    first.says(message("item-1", "before"));
    first.says([ProgramEvent::TurnEnded]);
    settle().await;
    let (second, relaunched) = program(false);
    room.relaunches.ready.lock().unwrap().push_back(relaunched);

    room.conversations.switch(&room.session, own_route()).await.unwrap();
    second.says([ProgramEvent::TurnStarted]);
    second.says(message("item-1", "after"));
    second.says([ProgramEvent::TurnEnded]);
    settle().await;

    assert_eq!(texts(&Room::rows(&turns)), ["before", "after"]);
}

/// A port's stop asks its program and answers with the program's acknowledgement (Claude Code's
/// interrupt control request, Codex's `turn/interrupt`, Pi's `abort`, OpenCode's abort call); a hung
/// program never sends one. The stop still answers at once, and after the grace the turn rests
/// without waiting on it (D5: "a failed interrupt acknowledgement keeps the stop").
#[tokio::test]
async fn a_stop_its_program_never_acknowledges_answers_at_once_and_the_turn_rests_after_the_grace() {
    let mut room = Room::new();
    let (program, running) = program(false);
    let turns = room.start(running).await;
    turns.deliver(person("write the report", When::Queue)).await;
    program.says([ProgramEvent::TurnStarted, ProgramEvent::ItemOpened { item: item("c1"), kind: ItemKind::Command { line: "make".into() } }]);
    settle().await;
    program.go_deaf();

    let stopper = turns.clone();
    let stopping = tokio::spawn(async move { stopper.stop(Hand::Person).await });
    settle().await;
    assert!(stopping.is_finished(), "the stop answers without waiting on the program's acknowledgement");
    assert!(stopping.await.unwrap().stopping);

    room.fake.clock.advance(STOP_GRACE);
    settle().await;

    assert!(room.heard().contains(&TurnEvent::Ended), "the turn is put to rest after the grace");
    assert_eq!(tool_states(&Room::rows(&turns)), [ConversationPartToolState::Failed]);
}

/// A program can die without a word; its port's events then simply end. The turn it was working
/// rests, as when it says it exited: what it left open fails and the turn ends.
#[tokio::test]
async fn a_turn_whose_programs_events_end_mid_turn_rests() {
    let mut room = Room::new();
    let (program, running) = program(false);
    let turns = room.start(running).await;
    turns.deliver(person("build it", When::Queue)).await;
    program.says([ProgramEvent::TurnStarted, ProgramEvent::ItemOpened { item: item("c1"), kind: ItemKind::Command { line: "make".into() } }]);
    settle().await;

    drop(program);
    settle().await;

    assert!(room.heard().contains(&TurnEvent::Ended), "the turn ends with its program");
    assert_eq!(tool_states(&Room::rows(&turns)), [ConversationPartToolState::Failed]);
}
