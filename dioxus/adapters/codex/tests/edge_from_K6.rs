//! K6's edge tests: what D5 (turns) needs from P3 across `Running` and `translate`. D5 awaits a
//! delivery and a stop inline, without reading the program's events meanwhile, so each answer here
//! comes while nobody polls `events()`; it bounds a stop with its own grace, so a port adds no timer.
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
const THREAD: &str = "thr-1";
const TURN: &str = "turn-1";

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
        self.say(json!({ "id": request["id"], "result": result })).await;
    }

    /// Codex's side of the opening: each request answered as an app-server answers it.
    async fn open(&mut self) {
        loop {
            let Some(Ok(line)) = self.sent.next().await else { return };
            let request: Value = serde_json::from_str(&line).unwrap();
            if request.get("id").is_none() {
                continue;
            }
            let result = match request["method"].as_str().unwrap() {
                "initialize" => json!({ "userAgent": "codex_cli_rs/0.162.1" }),
                "config/read" => json!({ "config": {} }),
                "thread/start" | "thread/resume" => json!({ "thread": { "id": THREAD } }),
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
        route: Route { program: ProgramName::from_static("codex"), credential: Credential::Own, model: None, effort: None },
        mcp: McpServer { command: helper.clone(), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: Some(Hook { command: helper, args: vec!["hook".to_owned()], env: BTreeMap::new() }),
        resume: None,
    }
}

async fn launched() -> (FakeWorld, impl Program, Box<dyn Running>, Wire) {
    let fw = World::fake();
    fw.processes.script("codex", Script::Runs);
    let program = tend_codex::program(fw.world.clone(), "/homes".into());
    let mut launch = program.launch(plan());
    let piped = match select(&mut launch, fw.processes.piped()).await {
        Either::Right((piped, _)) => piped,
        Either::Left((refused, _)) => panic!("launch ended before Codex started: {:?}", refused.err()),
    };
    let mut wire = Wire { sent: BufReader::new(piped.sent).lines(), says: piped.says, group: piped.group };
    let running = {
        let opening = Box::pin(wire.open());
        match select(launch, opening).await {
            Either::Left((running, _)) => running.unwrap_or_else(|refusal| panic!("launch refused: {refusal:?}")),
            Either::Right(((), _)) => panic!("Codex's output ended during the opening"),
        }
    };
    (fw, program, running, wire)
}

/// A prompt Codex accepted, and its `turn/started` read as D5 reads it.
async fn mid_turn(running: &mut dyn Running, wire: &mut Wire) {
    let mut prompt = running.deliver(Delivery::prompt("Count from one to forty"));
    let _ = settled(&mut prompt).await;
    let sent = wire.sent().await;
    let start = sent.iter().find(|line| line["method"] == "turn/start").expect("the prompt starts a turn");
    let turn = json!({ "id": TURN, "items": [], "status": "inProgress" });
    wire.answer(start, json!({ "turn": turn })).await;
    assert_eq!(settled(&mut prompt).await, Some(Ok(())), "Codex's answer resolves the prompt while nobody reads events");
    drop(prompt);
    wire.say(json!({ "method": "turn/started", "params": { "threadId": THREAD, "turn": turn } })).await;
    assert!(events(running).await.contains(&ProgramEvent::TurnStarted));
}

#[tokio::test]
async fn a_prompt_resolves_on_codexs_answer_while_nobody_reads_its_events() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
}

// C6 `Running::stop` doc: "sent on the future's first poll, before it waits on the program's answer"
#[tokio::test]
async fn a_stop_mid_turn_is_on_the_wire_at_its_first_poll_and_answers_from_codexs_acknowledgement_with_no_timer_of_its_own() {
    let (fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;

    let mut stop = running.stop();
    assert!(futures::poll!(&mut stop).is_pending(), "Codex has not answered yet");
    let sent = wire.sent().await;
    let interrupt = sent.iter().find(|line| line["method"] == "turn/interrupt").expect("the interrupt is on the wire after one poll");
    assert_eq!(interrupt["params"]["turnId"], TURN, "{interrupt}");
    assert_eq!(fw.clock.sleeping(), 0, "D5 bounds the stop; the port arms no timer");
    wire.answer(interrupt, json!({})).await;
    assert_eq!(settled(&mut stop).await, Some(Interrupt::Accepted), "the acknowledgement answers the stop while nobody reads events");
}

#[tokio::test]
async fn a_stop_polled_once_and_dropped_still_reaches_codex() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    let mut stop = running.stop();
    let _ = futures::poll!(&mut stop);
    drop(stop);
    assert!(wire.sent().await.iter().any(|line| line["method"] == "turn/interrupt"), "a dropped stop keeps its interrupt sent");
}

#[tokio::test]
async fn a_stop_between_turns_answers_nothing_running_and_sends_nothing() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    assert_eq!(settled(&mut running.stop()).await, Some(Interrupt::NothingRunning));
    assert_eq!(wire.sent().await, Vec::<Value>::new());
}

#[tokio::test]
async fn a_prompt_mid_turn_is_busy_and_never_reaches_codex() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    assert_eq!(settled(&mut running.deliver(Delivery::prompt("and another"))).await, Some(Err(DeliveryFault::Busy)));
    assert_eq!(wire.sent().await, Vec::<Value>::new());
}

#[tokio::test]
async fn a_steer_mid_turn_goes_into_the_running_turn_and_resolves_on_codexs_answer() {
    let (_fw, program, mut running, mut wire) = launched().await;
    assert!(program.can().steer);
    mid_turn(&mut *running, &mut wire).await;
    let mut steer = running.deliver(Delivery { text: "say only: steered".to_owned(), mode: Mode::Steer, images: Vec::new() });
    let _ = settled(&mut steer).await;
    let sent = wire.sent().await;
    let request = sent.iter().find(|line| line["method"] == "turn/steer").expect("the steer goes into the turn");
    assert_eq!(request["params"]["expectedTurnId"].as_str().or(request["params"]["turnId"].as_str()), Some(TURN), "{request}");
    wire.answer(request, json!({ "turnId": TURN })).await;
    assert_eq!(settled(&mut steer).await, Some(Ok(())));
}

// traces: C6 keep "nothing sends a program a request its port did not advertise"
#[tokio::test]
async fn a_mode_codex_does_not_advertise_is_unsupported_and_never_reaches_it() {
    let (_fw, program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    let can = program.can();
    for (mode, advertised) in [(Mode::Queue, can.queue), (Mode::FollowUp, can.follow_up)] {
        assert!(!advertised);
        let refused = settled(&mut running.deliver(Delivery { text: "later".to_owned(), mode, images: Vec::new() })).await;
        assert_eq!(refused, Some(Err(DeliveryFault::Unsupported(mode))));
    }
    assert_eq!(wire.sent().await, Vec::<Value>::new());
}

// D5 holds words from `Compacting` until `SessionReset` or `CompactionFailed` (KI-2).
#[test]
fn a_compaction_says_when_it_starts_and_when_it_reset_the_context() {
    let program = tend_codex::program(World::fake().world, "/homes".into());
    let started =
        json!({ "method": "item/started", "params": { "threadId": THREAD, "turnId": TURN, "item": { "type": "contextCompaction", "id": "item-9" } } });
    assert!(program.translate(&started.to_string()).contains(&ProgramEvent::Compacting));
    let compacted = json!({ "method": "thread/compacted", "params": { "threadId": THREAD, "turnId": TURN } });
    assert_eq!(program.translate(&compacted.to_string()), vec![ProgramEvent::SessionReset]);
}

#[tokio::test]
async fn codexs_events_open_with_launched_end_with_its_exit_and_words_after_are_gone() {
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

async fn refuse(wire: &mut Wire, request: &Value, message: &str) {
    wire.say(json!({ "id": request["id"], "error": { "code": -32600, "message": message } })).await;
}

fn turn_completed() -> Value {
    json!({ "method": "turn/completed", "params": { "threadId": THREAD, "turn": { "id": TURN, "items": [], "status": "completed" } } })
}

// C6 `DeliveryFault::Refused`: words the program refused at once for a reason of its own, and no turn
// follows. D5 must not hold a running turn for them, and shows the person Codex's words.
#[tokio::test]
async fn a_prompt_codex_refuses_is_refused_in_its_words() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    let mut prompt = running.deliver(Delivery::prompt("hello"));
    let _ = settled(&mut prompt).await;
    let sent = wire.sent().await;
    let start = sent.iter().find(|line| line["method"] == "turn/start").expect("the prompt starts a turn");
    refuse(&mut wire, start, "model is not available on this account").await;
    assert!(matches!(settled(&mut prompt).await, Some(Err(DeliveryFault::Refused(why))) if why.contains("model is not available")));
}

// D5 sends a steer only while it holds a turn open; Codex refuses one while that turn runs (the person
// reads why), and one whose turn ended before Codex took it is `Busy`, so D5 sends the words as the
// next prompt and none are lost.
#[tokio::test]
async fn a_steer_codex_refuses_mid_turn_is_refused_and_one_that_lands_after_its_turn_ended_is_busy() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    let mut steer = running.deliver(Delivery { text: "say only: steered".to_owned(), mode: Mode::Steer, images: Vec::new() });
    let _ = settled(&mut steer).await;
    let sent = wire.sent().await;
    let request = sent.iter().find(|line| line["method"] == "turn/steer").expect("the steer goes into the turn");
    refuse(&mut wire, request, "steer input is too long").await;
    assert!(matches!(settled(&mut steer).await, Some(Err(DeliveryFault::Refused(why))) if why.contains("too long")));
    drop(steer);

    let mut late = running.deliver(Delivery { text: "and then this".to_owned(), mode: Mode::Steer, images: Vec::new() });
    let _ = settled(&mut late).await;
    let sent = wire.sent().await;
    let request = sent.iter().find(|line| line["method"] == "turn/steer").expect("the second steer goes into the turn");
    wire.say(turn_completed()).await;
    refuse(&mut wire, request, "no active turn to steer").await;
    assert_eq!(settled(&mut late).await, Some(Err(DeliveryFault::Busy)));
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
// reading P3: the stop now comes once the port's reader has the line; a stop polled before that
// sends its interrupt, which Codex answers.
#[tokio::test]
async fn a_stop_just_after_codexs_turn_ended_answers_nothing_running_before_its_end_is_read() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    wire.say(turn_completed()).await;
    let_the_port_read().await;
    assert_eq!(settled(&mut running.stop()).await, Some(Interrupt::NothingRunning));
    assert_eq!(wire.sent().await, Vec::<Value>::new());
    assert!(events(&mut *running).await.contains(&ProgramEvent::TurnEnded));
}
