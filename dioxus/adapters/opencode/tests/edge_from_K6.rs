//! K6's edge tests: what D5 (turns) needs from P4 across `Running`. D5 awaits a delivery and a stop
//! inline, without reading the program's events meanwhile, so each answer here comes while nobody
//! polls `events()`; it bounds a stop with its own grace, so a port adds no timer.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::future::Future;
use std::path::PathBuf;
use std::task::Poll;

use futures::future::{Either, select};
use futures::io::{BufReader, Lines};
use futures::{AsyncBufReadExt, AsyncRead, AsyncWriteExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{
    Credential, Delivery, DeliveryFault, Guidance, Hook, Interrupt, LaunchPlan, McpServer, Mode, Program, ProgramEvent, ProgramName, Route, Running,
};
use tend_world::{Exit, FakeWorld, GroupId, Script, World};

const SPINS: usize = 200;
const SESSION: &str = "ses-1";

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
    async fn sent(&mut self) -> Vec<Value> {
        let mut lines = Vec::new();
        while let Some(Some(line)) = settled(&mut self.sent.next()).await {
            lines.push(serde_json::from_str(&line.unwrap()).unwrap());
        }
        lines
    }

    async fn say(&mut self, message: Value) {
        self.says.write_all(format!("{message}\n").as_bytes()).await.unwrap();
    }

    async fn answer(&mut self, request: &Value, result: Value) {
        self.say(json!({ "jsonrpc": "2.0", "id": request["id"], "result": result })).await;
    }

    /// OpenCode's side of the opening over ACP.
    async fn open(&mut self) {
        loop {
            let Some(Ok(line)) = self.sent.next().await else { return };
            let request: Value = serde_json::from_str(&line).unwrap();
            if request.get("id").is_none() {
                continue;
            }
            let result = match request["method"].as_str().unwrap() {
                "initialize" => json!({ "protocolVersion": 1, "agentCapabilities": { "loadSession": true } }),
                "session/new" | "session/load" => json!({ "sessionId": SESSION }),
                _ => json!({}),
            };
            self.answer(&request, result).await;
        }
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

fn plan() -> LaunchPlan {
    let helper = PathBuf::from("/app/tend-helper");
    LaunchPlan {
        declared: Default::default(),
        cwd: PathBuf::from("/work"),
        folder: PathBuf::from("/data/conversations/c1"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: Route { program: ProgramName::from_static("opencode"), credential: Credential::Own, model: None, effort: None },
        mcp: McpServer { command: helper.clone(), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: Some(Hook { command: helper, args: vec!["hook".to_owned()], env: BTreeMap::new() }),
        resume: None,
    }
}

async fn launched() -> (FakeWorld, impl Program, Box<dyn Running>, Wire) {
    let fw = World::fake();
    fw.processes.script("opencode", Script::Runs);
    let program = tend_opencode::program(fw.world.clone());
    let mut launch = program.launch(plan());
    let piped = match select(&mut launch, fw.processes.piped()).await {
        Either::Right((piped, _)) => piped,
        Either::Left((refused, _)) => panic!("launch ended before OpenCode started: {:?}", refused.err()),
    };
    let mut wire = Wire { sent: BufReader::new(piped.sent).lines(), says: piped.says, group: piped.group };
    let running = {
        let opening = Box::pin(wire.open());
        match select(launch, opening).await {
            Either::Left((running, _)) => running.unwrap_or_else(|refusal| panic!("launch refused: {refusal:?}")),
            Either::Right(((), _)) => panic!("OpenCode's output ended during the opening"),
        }
    };
    (fw, program, running, wire)
}

/// A prompt on the wire, its turn opened as D5 reads it; answers the `session/prompt` request, which
/// OpenCode answers only when the turn ends.
async fn mid_turn(running: &mut dyn Running, wire: &mut Wire) -> Value {
    assert_eq!(settled(&mut running.deliver(Delivery::prompt("Count from one to forty"))).await, Some(Ok(())), "the prompt never waits on its turn");
    let sent = wire.sent().await;
    let prompt = sent.iter().find(|line| line["method"] == "session/prompt").expect("the prompt is on the wire").clone();
    assert!(events(running).await.contains(&ProgramEvent::TurnStarted));
    prompt
}

// C6 `Running::stop` doc: "sent on the future's first poll, before it waits on the program's answer"
#[tokio::test]
async fn a_stop_mid_turn_is_on_the_wire_at_its_first_poll_answers_with_no_timer_and_its_turn_ends_cancelled() {
    let (fw, _program, mut running, mut wire) = launched().await;
    let prompt = mid_turn(&mut *running, &mut wire).await;

    let mut stop = running.stop();
    let _ = futures::poll!(&mut stop);
    let sent = wire.sent().await;
    assert!(
        sent.iter().any(|line| line["method"] == "session/cancel" && line["params"]["sessionId"] == SESSION),
        "the cancel is on the wire after one poll: {sent:?}"
    );
    assert_eq!(fw.clock.sleeping(), 0, "D5 bounds the stop; the port arms no timer");
    // Changed after reading P4: ACP acknowledges a cancel by answering the turn's `session/prompt`
    // with `cancelled`; until then D5's grace must be free to resend and rest the turn.
    assert_eq!(settled(&mut stop).await, None, "OpenCode has not acknowledged the cancel");
    wire.answer(&prompt, json!({ "stopReason": "cancelled" })).await;
    assert_eq!(settled(&mut stop).await, Some(Interrupt::Accepted), "the cancelled turn acknowledges the stop");
    drop(stop);
    assert!(events(&mut *running).await.contains(&ProgramEvent::TurnEnded), "the interrupted turn ends");
}

#[tokio::test]
async fn a_stop_polled_once_and_dropped_still_reaches_opencode() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    let mut stop = running.stop();
    let _ = futures::poll!(&mut stop);
    drop(stop);
    assert!(wire.sent().await.iter().any(|line| line["method"] == "session/cancel"), "a dropped stop keeps its cancel sent");
}

#[tokio::test]
async fn a_stop_between_turns_answers_nothing_running_and_sends_nothing() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    assert_eq!(settled(&mut running.stop()).await, Some(Interrupt::NothingRunning));
    assert_eq!(wire.sent().await, Vec::<Value>::new());
}

#[tokio::test]
async fn a_prompt_mid_turn_is_busy_and_never_reaches_opencode() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    assert_eq!(settled(&mut running.deliver(Delivery::prompt("and another"))).await, Some(Err(DeliveryFault::Busy)));
    assert_eq!(wire.sent().await, Vec::<Value>::new());
}

// D5 sends only `Prompt` and `Steer`, and gives words a port answers `Unsupported(Steer)` as the next
// turn. traces: C6 "nothing sends a program a request its port did not advertise"
#[tokio::test]
async fn every_mode_but_prompt_is_unsupported_and_never_reaches_opencode() {
    let (_fw, program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    let can = program.can();
    for (mode, advertised) in [(Mode::Steer, can.steer), (Mode::Queue, can.queue), (Mode::FollowUp, can.follow_up)] {
        assert!(!advertised);
        let refused = settled(&mut running.deliver(Delivery { text: "later".to_owned(), mode, images: Vec::new() })).await;
        assert_eq!(refused, Some(Err(DeliveryFault::Unsupported(mode))));
    }
    assert_eq!(wire.sent().await, Vec::<Value>::new());
}

#[tokio::test]
async fn the_prompts_answer_ends_its_turn_and_the_next_prompt_is_taken() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    let prompt = mid_turn(&mut *running, &mut wire).await;
    wire.answer(&prompt, json!({ "stopReason": "end_turn" })).await;
    assert!(events(&mut *running).await.contains(&ProgramEvent::TurnEnded));
    assert_eq!(settled(&mut running.deliver(Delivery::prompt("next"))).await, Some(Ok(())));
}

#[tokio::test]
async fn opencodes_events_open_with_launched_end_with_its_exit_and_words_after_are_gone() {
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

/// Lets the port's own reader take what the program said, with nobody reading its events.
async fn let_the_port_read() {
    for _ in 0..SPINS {
        tokio::task::yield_now().await;
    }
}

// D5 may stop a turn whose end (its `session/prompt` answered) the port has read but D5 has not: its
// events wait in the port's channel while D5 awaits the stop inline. No turn runs, so the stop
// answers at once; one that waits on that answer again holds the conversation for D5's whole grace.
// Changed after reading P4: the stop now comes once the port's reader has the line; a stop polled
// before that sends its cancel and takes the prompt's answer as its own.
#[tokio::test]
async fn a_stop_just_after_opencodes_turn_ended_answers_nothing_running_before_its_end_is_read() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    let prompt = mid_turn(&mut *running, &mut wire).await;
    wire.answer(&prompt, json!({ "stopReason": "end_turn" })).await;
    let_the_port_read().await;
    assert_eq!(settled(&mut running.stop()).await, Some(Interrupt::NothingRunning));
    assert_eq!(wire.sent().await, Vec::<Value>::new());
    assert!(events(&mut *running).await.contains(&ProgramEvent::TurnEnded));
}
