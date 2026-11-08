//! K6's edge tests: what D5 (turns) needs from P1 across `Running` and `translate`. D5 awaits a
//! delivery and a stop inline, without reading the program's events meanwhile, so each answer here
//! comes while nobody polls `events()`; it bounds a stop with its own grace, so a port adds no timer.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::task::Poll;

use futures::io::{BufReader, Lines};
use futures::{AsyncBufReadExt, AsyncRead, AsyncWriteExt, StreamExt};
use tend_programs::record::Recording;
use tend_programs::{
    Credential, Delivery, DeliveryFault, Guidance, Hook, Interrupt, ItemKind, LaunchPlan, McpServer, Mode, Program, ProgramEvent, ProgramName, Route, Running,
};
use tend_world::{Exit, FakeWorld, GroupId, Script, World};

const SPINS: usize = 200;

/// The future's answer once it has one within a bounded number of yields, else `None`.
async fn settled<F: Future + Unpin>(f: &mut F) -> Option<F::Output> {
    for _ in 0..SPINS {
        if let Poll::Ready(out) = futures::poll!(&mut *f) {
            return Some(out);
        }
        tokio::task::yield_now().await;
    }
    None
}

struct Wire {
    sent: Lines<BufReader<Box<dyn AsyncRead + Send + Unpin>>>,
    says: Box<dyn futures::AsyncWrite + Send + Unpin>,
    group: GroupId,
}

impl Wire {
    /// Every line the port has written so far, as JSON.
    async fn sent(&mut self) -> Vec<serde_json::Value> {
        let mut lines = Vec::new();
        while let Some(Some(line)) = settled(&mut self.sent.next()).await {
            lines.push(serde_json::from_str(&line.unwrap()).unwrap());
        }
        lines
    }

    async fn say(&mut self, line: &str) {
        self.says.write_all(format!("{line}\n").as_bytes()).await.unwrap();
    }
}

/// Every event the port has ready.
async fn events(running: &mut dyn Running) -> Vec<ProgramEvent> {
    let mut stream = running.events();
    let mut seen = Vec::new();
    while let Some(Some(event)) = settled(&mut stream.next()).await {
        seen.push(event);
    }
    seen
}

fn all_recorded() -> Vec<Recording> {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../recordings/pi");
    std::fs::read_dir(folder).unwrap().map(|file| Recording::parse(&std::fs::read(file.unwrap().path()).unwrap()).unwrap()).collect()
}

fn plan() -> LaunchPlan {
    let helper = PathBuf::from("/app/tend-helper");
    LaunchPlan {
        declared: Default::default(),
        cwd: PathBuf::from("/work"),
        folder: PathBuf::from("/data/conversations/c1"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: Route { program: ProgramName::from_static("pi"), credential: Credential::Own, model: None, effort: None },
        mcp: McpServer { command: helper.clone(), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: Some(Hook { command: helper, args: vec!["hook".to_owned()], env: BTreeMap::new() }),
        resume: None,
    }
}

async fn launched() -> (FakeWorld, impl Program, Box<dyn Running>, Wire) {
    let fw = World::fake();
    fw.processes.script("pi", Script::Runs);
    let program = tend_pi::program(fw.world.clone(), "/homes".into());
    let (running, piped) = futures::join!(program.launch(plan()), fw.processes.piped());
    let running = running.unwrap_or_else(|refusal| panic!("launch refused: {refusal:?}"));
    let wire = Wire { sent: BufReader::new(piped.sent).lines(), says: piped.says, group: piped.group };
    (fw, program, running, wire)
}

/// Pi's answer to the command `sent`, by its id when it carried one.
fn answer(sent: &serde_json::Value, rest: &str) -> String {
    let command = sent["type"].as_str().unwrap();
    match sent.get("id") {
        Some(id) => format!(r#"{{"id":{id},"type":"response","command":"{command}",{rest}}}"#),
        None => format!(r#"{{"type":"response","command":"{command}",{rest}}}"#),
    }
}

/// A prompt Pi accepted, and its `agent_start` read as D5 reads it.
async fn mid_turn(running: &mut dyn Running, wire: &mut Wire) {
    let mut prompt = running.deliver(Delivery::prompt("Count from one to forty"));
    assert!(settled(&mut prompt).await.is_none(), "the prompt waits on Pi's answer");
    let sent = wire.sent().await;
    wire.say(&answer(sent.last().unwrap(), r#""success":true,"data":{"disposition":"started"}"#)).await;
    assert_eq!(settled(&mut prompt).await, Some(Ok(())), "Pi's answer resolves the prompt while nobody reads events");
    drop(prompt);
    wire.say(r#"{"type":"agent_start"}"#).await;
    assert!(events(running).await.contains(&ProgramEvent::TurnStarted));
}

#[tokio::test]
async fn a_prompt_resolves_on_pis_answer_while_nobody_reads_its_events() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
}

// C6 `Running::stop` doc: "sent on the future's first poll, before it waits on the program's answer"
#[tokio::test]
async fn a_stop_mid_turn_is_on_the_wire_at_its_first_poll_and_answers_from_pis_acknowledgement_with_no_timer_of_its_own() {
    let (fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;

    let mut stop = running.stop();
    assert!(futures::poll!(&mut stop).is_pending(), "Pi has not answered yet");
    let sent = wire.sent().await;
    let abort = sent.iter().find(|line| line["type"] == "abort").expect("the abort is on the wire after one poll");
    assert_eq!(fw.clock.sleeping(), 0, "D5 bounds the stop; the port arms no timer");
    // As recorded: Pi settles the turn, then answers the abort.
    wire.say(r#"{"type":"agent_settled","aborted":true}"#).await;
    wire.say(&answer(abort, r#""success":true"#)).await;
    assert_eq!(settled(&mut stop).await, Some(Interrupt::Accepted), "the acknowledgement answers the stop while nobody reads events");
}

#[tokio::test]
async fn a_stop_polled_once_and_dropped_still_reaches_pi() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    let mut stop = running.stop();
    let _ = futures::poll!(&mut stop);
    drop(stop);
    assert!(wire.sent().await.iter().any(|line| line["type"] == "abort"), "a dropped stop keeps its abort sent");
}

// Written after reading P1. D5's grace (resend, then put the turn to rest) runs only for a stop
// that is not acknowledged: a stop that answers `Accepted` once its line is written leaves a hung
// Pi's turn running. Pi acknowledges an abort with its `response` once the turn settles.
#[tokio::test]
async fn a_stop_answers_only_once_pi_acknowledges_its_abort() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    let mut stop = running.stop();
    let unanswered = settled(&mut stop).await;
    let sent = wire.sent().await;
    let abort = sent.iter().find(|line| line["type"] == "abort").expect("the abort is on the wire");
    assert_eq!(unanswered, None, "Pi has not acknowledged the abort");
    wire.say(&answer(abort, r#""success":true"#)).await;
    assert_eq!(settled(&mut stop).await, Some(Interrupt::Accepted));
}

// traces: P1 test "refusal decodes as `Busy`"
#[tokio::test]
async fn pis_already_processing_refusal_is_busy() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    let mut prompt = running.deliver(Delivery::prompt("hello"));
    assert!(settled(&mut prompt).await.is_none());
    let sent = wire.sent().await;
    wire.say(&answer(
        sent.last().unwrap(),
        r#""success":false,"error":"Agent is already processing. Specify streamingBehavior ('steer' or 'followUp') to queue the message.""#,
    ))
    .await;
    assert_eq!(settled(&mut prompt).await, Some(Err(DeliveryFault::Busy)));
}

// D5 awaits a steer inline and cannot take a Stop until it resolves. Pi answers a steer only once its
// running step is done (the recorded `steer` scenario answers it after a whole tool call), so a
// steer that waits on that answer holds the person's Stop behind the step.
#[tokio::test]
async fn a_steer_mid_turn_resolves_once_it_is_on_the_wire_not_after_pis_next_step() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    let mut steer = running.deliver(Delivery { text: "say only: steered".to_owned(), mode: Mode::Steer, images: Vec::new() });
    let steered = settled(&mut steer).await;
    drop(steer);
    let sent = wire.sent().await;
    assert!(sent.iter().any(|line| line["type"] == "steer" && line["message"] == "say only: steered"), "{sent:?}");
    assert_eq!(steered, Some(Ok(())), "the steer is Pi's; D5 must be free to stop the turn");
}

// traces: C6 keep "nothing sends a program a request its port did not advertise"
#[tokio::test]
async fn queue_is_unsupported_and_never_reaches_pi() {
    let (_fw, program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    assert!(!program.can().queue);
    let refused = settled(&mut running.deliver(Delivery { text: "later".to_owned(), mode: Mode::Queue, images: Vec::new() })).await;
    assert_eq!(refused, Some(Err(DeliveryFault::Unsupported(Mode::Queue))));
    assert_eq!(wire.sent().await, Vec::<serde_json::Value>::new());
}

// D5 holds words from `Compacting` until `SessionReset` or `CompactionFailed` (KI-2). Pi's
// `compaction_end` carries `result` when it is done, and `aborted` or `errorMessage` when not
// (`AgentSessionEvent` in Pi's `agent-session.d.ts`).
#[test]
fn a_compaction_says_when_it_starts_and_whether_it_reset_the_context_or_failed() {
    let program = tend_pi::program(World::fake().world, "/homes".into());
    assert_eq!(program.translate(r#"{"type":"compaction_start","reason":"threshold"}"#), vec![ProgramEvent::Compacting]);
    let done = r#"{"type":"compaction_end","reason":"threshold","result":{"summary":"so far","firstKeptEntryId":"e1","tokensBefore":90000},"aborted":false,"willRetry":false}"#;
    assert_eq!(program.translate(done), vec![ProgramEvent::SessionReset]);
    let aborted = r#"{"type":"compaction_end","reason":"manual","aborted":true,"willRetry":false}"#;
    assert_eq!(program.translate(aborted), vec![ProgramEvent::CompactionFailed]);
    let failed = r#"{"type":"compaction_end","reason":"overflow","aborted":false,"willRetry":false,"errorMessage":"Compaction failed: the summary request was refused"}"#;
    assert_eq!(program.translate(failed), vec![ProgramEvent::CompactionFailed]);
}

#[test]
fn every_recorded_line_translates_the_same_every_time_and_no_two_items_share_a_name() {
    let program = tend_pi::program(World::fake().world, "/homes".into());
    for recording in all_recorded() {
        let mut kinds: BTreeMap<String, ItemKind> = BTreeMap::new();
        for line in recording.received() {
            let once = program.translate(line);
            assert_eq!(program.translate(line), once, "{:?}: {line}", recording.scenario);
            for event in once {
                if let ProgramEvent::ItemOpened { item, kind } = event {
                    let first = kinds.entry(item.as_str().to_owned()).or_insert_with(|| kind.clone());
                    assert_eq!(*first, kind, "{:?}: two items named {}", recording.scenario, item.as_str());
                }
            }
        }
    }
}

#[tokio::test]
async fn pis_events_open_with_launched_end_with_its_exit_and_words_after_are_gone() {
    let (fw, _program, mut running, wire) = launched().await;
    let Wire { says, group, .. } = wire;
    drop(says);
    fw.processes.end(group, Exit::Code(3));
    let seen = events(&mut *running).await;
    assert!(matches!(seen.first(), Some(ProgramEvent::Launched(_))), "{seen:?}");
    assert_eq!(seen.last(), Some(&ProgramEvent::Exited { code: Some(3) }));
    assert!(!matches!(settled(&mut running.events().next()).await, Some(Some(_))), "nothing after the exit");
    assert_eq!(settled(&mut running.deliver(Delivery::prompt("hello"))).await, Some(Err(DeliveryFault::Gone)));
}

// C6 `DeliveryFault::Refused`: words the program refused at once for a reason of its own, and no turn
// follows. D5 must not hold a running turn for them, and shows the person Pi's words.
#[tokio::test]
async fn a_prompt_pi_refuses_for_a_reason_of_its_own_is_refused_in_its_words() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    let mut prompt = running.deliver(Delivery::prompt("hello"));
    assert!(settled(&mut prompt).await.is_none());
    let sent = wire.sent().await;
    wire.say(&answer(sent.last().unwrap(), r#""success":false,"error":"No model selected. Use /model to pick one.""#)).await;
    assert!(matches!(settled(&mut prompt).await, Some(Err(DeliveryFault::Refused(why))) if why.contains("No model selected")));
}

/// Lets the port's own reader take what the program said, with nobody reading its events.
async fn let_the_port_read() {
    for _ in 0..SPINS {
        tokio::task::yield_now().await;
    }
}

// D5 may stop a turn whose end the port has read but D5 has not: its events wait in the port's
// channel while D5 awaits the stop inline. No turn runs, so the stop answers at once; one that waits
// on an answer the program never sends holds the conversation for D5's whole grace. Changed after
// reading P1: the stop now comes once the port's reader has the lines; a stop polled before that
// sends its abort, which Pi answers.
#[tokio::test]
async fn a_stop_just_after_pis_turn_ended_answers_nothing_running_before_its_end_is_read() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    wire.say(r#"{"type":"agent_end","messages":[]}"#).await;
    wire.say(r#"{"type":"agent_settled","aborted":false}"#).await;
    let_the_port_read().await;
    assert_eq!(settled(&mut running.stop()).await, Some(Interrupt::NothingRunning));
    assert_eq!(wire.sent().await, Vec::<serde_json::Value>::new());
    assert!(events(&mut *running).await.contains(&ProgramEvent::TurnEnded));
}
