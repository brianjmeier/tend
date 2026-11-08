//! What the transcript (A10) and the composer (A11) need from a conversation, written by their
//! owner from D5's card alone: the person's words start or queue a turn, Stop answers at once with
//! the person's own queued words and never latches, a stop's take-back reaches the draft once, a
//! steer goes into the running turn, mail rows say who sent them, and pages walk by a row's cursor.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use futures::StreamExt;
use futures::stream::BoxStream;
use tend_programs::{
    BoxFuture, Capabilities, Credential, FakeProgram, Guidance, Hand, Hook, LaunchPlan, LaunchRefusal, McpServer, Mode, Program, ProgramName, Route, Running,
    SessionId, Step, TurnEvent, TurnEvents,
};
use tend_turns::{Conversations, Cursor, Delivered, Delivery, Launcher, PAGE, Row, Stopped, Turns, When};
use tend_wire::r#gen::types::{ConversationItemRole, ConversationPart, LetterSender};
use tend_world::{Bytes, Exit, FakeWorld, Output, Script};

const HELPER: &str = "/opt/tend/helper";

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        Box::pin(async { Err(LaunchRefusal::Missing("no switch in these tests".to_owned())) })
    }
}

struct Edge {
    fw: FakeWorld,
    program: Arc<FakeProgram>,
    turns: Turns,
    events: BoxStream<'static, (SessionId, TurnEvent)>,
}

fn route() -> Route {
    Route { program: ProgramName::parse("fake").unwrap(), credential: Credential::Own, model: None, effort: None }
}

fn plan(can: Capabilities) -> LaunchPlan {
    LaunchPlan {
        declared: Default::default(),
        cwd: PathBuf::from("/work"),
        folder: PathBuf::from("/tend/conversations/session"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: route(),
        mcp: McpServer { command: PathBuf::from(HELPER), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: can.blocking_hook.then(|| Hook { command: PathBuf::from(HELPER), args: vec!["hook".to_owned()], env: BTreeMap::new() }),
        resume: None,
    }
}

/// A conversation on the fake program; its hook holds every command until `release`.
async fn edge(can: Capabilities) -> Edge {
    let fw = FakeWorld::new();
    fw.processes.script(HELPER, Script::Runs);
    let program = Arc::new(FakeProgram::new(ProgramName::parse("fake").unwrap(), can, fw.world.clone()));
    let conversations = Conversations::new(fw.world.clone(), "/conversations", Arc::new(NoSwitch));
    let events = conversations.subscribe();
    let running = program.launch(plan(can)).await.unwrap();
    let turns = conversations.start(SessionId::parse("s-1").unwrap(), running).await;
    Edge { fw, program, turns, events }
}

fn gated() -> Capabilities {
    Capabilities { blocking_hook: true, ..Capabilities::default() }
}

impl Edge {
    /// Lets every held command run.
    fn release(&self) {
        self.fw.processes.script(HELPER, Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() }));
    }

    async fn until(&mut self, wanted: &TurnEvent) {
        while let Some((_, event)) = self.events.next().await {
            if event == *wanted {
                return;
            }
        }
        panic!("the turn events ended before {wanted:?}");
    }

    async fn say(&self, words: &str, from: Hand, when: When) -> Delivered {
        self.turns.deliver(Delivery { words: words.to_owned(), from, when, files: Vec::new() }).await
    }

    /// A turn the person started that runs until `release`.
    async fn running_turn(&mut self) {
        self.program.play(vec![Step::Run("make".to_owned())]);
        assert_eq!(self.say("build it", Hand::Person, When::Queue).await, Delivered::Started);
        self.until(&TurnEvent::Started).await;
    }

    fn prompts(&self) -> Vec<String> {
        self.program.deliveries().into_iter().filter(|d| d.mode == Mode::Prompt).map(|d| d.text).collect()
    }
}

/// `fut`'s answer if it comes without any time passing on the world's clock.
async fn without_time<T: Send + 'static>(fut: impl Future<Output = T> + Send + 'static) -> Option<T> {
    let answer = tokio::spawn(fut);
    for _ in 0..1000 {
        if answer.is_finished() {
            return Some(answer.await.unwrap());
        }
        tokio::task::yield_now().await;
    }
    None
}

fn texts(row: &Row) -> Vec<&str> {
    row.item
        .parts
        .iter()
        .filter_map(|part| match part {
            ConversationPart::Text { text } => Some(text.as_str()),
            _ => None,
        })
        .collect()
}

fn cursor(row: &Row) -> usize {
    row.cursor.as_deref().expect("every row has a cursor").parse().expect("a row's cursor is its number")
}

#[tokio::test]
async fn the_persons_words_and_the_programs_answer_page_as_rows_in_order() {
    let mut e = edge(Capabilities::default()).await;
    e.program.play(vec![Step::Say("hi there".to_owned())]);

    assert_eq!(e.say("hello", Hand::Person, When::Queue).await, Delivered::Started);
    e.until(&TurnEvent::Ended).await;

    let page = e.turns.page(Cursor::Recent);
    let said = page.rows.iter().position(|row| row.item.role == ConversationItemRole::User && texts(row) == ["hello"]);
    let answered = page.rows.iter().position(|row| row.item.role == ConversationItemRole::Agent && texts(row) == ["hi there"]);
    assert!(said.is_some() && answered.is_some() && said < answered, "rows: {:?}", page.rows);
    assert_eq!(page.rows[said.unwrap()].said, None, "the person's own words carry no said marker");
    assert!(!page.older && !page.newer);
    assert_eq!(page.draft, None);
}

#[tokio::test]
async fn words_sent_while_a_turn_runs_queue_and_go_once_as_the_next_turn() {
    let mut e = edge(gated()).await;
    e.running_turn().await;

    assert_eq!(e.say("and then this", Hand::Person, When::Queue).await, Delivered::Queued);
    assert_eq!(e.prompts(), ["build it"], "nothing reaches the program while its turn runs");
    e.release();
    e.until(&TurnEvent::Ended).await;
    e.until(&TurnEvent::Ended).await;

    assert_eq!(e.prompts(), ["build it", "and then this"]);
}

#[tokio::test]
async fn stop_answers_at_once_with_the_persons_queued_words_even_when_the_program_refuses_the_interrupt() {
    let mut e = edge(gated()).await;
    e.running_turn().await;
    assert_eq!(e.say("later", Hand::Person, When::Queue).await, Delivered::Queued);
    e.program.refuse_stop("busy writing");

    let turns = e.turns.clone();
    let stopped = without_time(async move { turns.stop(Hand::Person).await }).await;

    assert_eq!(stopped, Some(Stopped { stopping: true, withdrawn: vec!["later".to_owned()] }));
}

#[tokio::test]
async fn after_a_stop_the_persons_next_words_start_a_turn_without_any_latch() {
    let mut e = edge(gated()).await;
    e.running_turn().await;

    let stopped = e.turns.stop(Hand::Person).await;
    e.until(&TurnEvent::Ended).await;
    e.program.play(vec![Step::Say("ok".to_owned())]);

    assert!(stopped.stopping);
    assert_eq!(e.say("try again", Hand::Person, When::Queue).await, Delivered::Started);
    e.until(&TurnEvent::Ended).await;
    assert_eq!(e.prompts(), ["build it", "try again"]);
}

#[tokio::test]
async fn a_stop_during_word_delivery_stops_that_turn_and_gives_the_words_back_to_the_draft_once() {
    let mut e = edge(gated()).await;
    e.program.play(vec![Step::Say("never shown".to_owned())]);

    let (delivered, stopped) = futures::join!(e.say("draft me", Hand::Person, When::Queue), e.turns.stop(Hand::Person));
    e.until(&TurnEvent::Ended).await;

    assert_eq!(delivered, Delivered::Started);
    assert!(stopped.stopping, "the stop stops the turn the words started");
    assert_eq!(e.turns.page(Cursor::Recent).draft.as_deref(), Some("draft me"));
    e.program.play(vec![Step::Say("ok".to_owned())]);
    assert_eq!(e.say("something else", Hand::Person, When::Queue).await, Delivered::Started);
    assert_eq!(e.turns.page(Cursor::Recent).draft, None, "the take-back is offered once");
}

#[tokio::test]
async fn a_steer_goes_into_the_running_turn_once() {
    let mut e = edge(Capabilities { steer: true, ..gated() }).await;
    e.running_turn().await;

    assert_eq!(e.say("also do this", Hand::Person, When::Steer).await, Delivered::Steered);

    let steers: Vec<_> = e.program.deliveries().into_iter().filter(|d| d.mode == Mode::Steer).map(|d| d.text).collect();
    assert_eq!(steers, ["also do this"]);
    e.release();
    e.until(&TurnEvent::Ended).await;
    assert_eq!(e.prompts(), ["build it"], "a steer is never sent again as a turn");
}

#[tokio::test]
async fn a_stop_takes_back_only_the_persons_words_and_held_mail_shows_who_sent_it_after_continue() {
    let mut e = edge(gated()).await;
    e.running_turn().await;
    let peer = SessionId::parse("s-2").unwrap();
    assert_eq!(e.say("from a peer", Hand::Session(peer), When::Queue).await, Delivered::Queued);
    assert_eq!(e.say("mine", Hand::Person, When::Queue).await, Delivered::Queued);

    let stopped = e.turns.stop(Hand::Person).await;
    e.until(&TurnEvent::Ended).await;
    assert_eq!(stopped.withdrawn, ["mine"]);

    e.turns.resume(Hand::Person).await;
    e.until(&TurnEvent::Ended).await;

    assert_eq!(e.prompts(), ["build it", "from a peer"]);
    let rows = e.turns.page(Cursor::Recent).rows;
    let mail = rows.iter().find(|row| texts(row).iter().any(|text| text.contains("from a peer"))).expect("the mail has a row");
    let said = mail.said.as_ref().expect("mail carries a said marker");
    assert!(matches!(said.letters.as_slice(), [letter] if matches!(letter.from, LetterSender::Session { .. })), "said: {said:?}");
}

#[tokio::test]
async fn pages_walk_back_and_forth_by_a_rows_cursor() {
    let mut e = edge(Capabilities::default()).await;
    e.program.play((0..PAGE + 10).map(|n| Step::Say(format!("line {n}"))).collect());
    assert_eq!(e.say("talk", Hand::Person, When::Queue).await, Delivered::Started);
    e.until(&TurnEvent::Ended).await;

    let recent = e.turns.page(Cursor::Recent);
    assert_eq!(recent.rows.len(), PAGE);
    assert!(recent.older && !recent.newer);
    let first = cursor(&recent.rows[0]);

    let older = e.turns.page(Cursor::Before(first));
    assert!(!older.older && older.newer);
    assert_eq!(older.rows.last().map(cursor), Some(first - 1));

    let back = e.turns.page(Cursor::After(cursor(older.rows.last().unwrap())));
    assert_eq!(back.rows.first().map(cursor), Some(first));
    let numbers: Vec<_> = older.rows.iter().chain(&recent.rows).map(cursor).collect();
    assert!(numbers.windows(2).all(|pair| pair[1] == pair[0] + 1), "cursors run in order: {numbers:?}");
}
