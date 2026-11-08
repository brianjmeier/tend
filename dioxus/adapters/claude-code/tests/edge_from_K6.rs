//! K6's edge tests: what D5 (turns) needs from P2 across `Running` and `translate`. D5 awaits a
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
use tend_world::{Bytes, Exit, FakeWorld, GroupId, Output, Script, World};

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
    /// Every line the port has written so far.
    async fn sent(&mut self) -> Vec<String> {
        let mut lines = Vec::new();
        while let Some(Some(line)) = settled(&mut self.sent.next()).await {
            lines.push(line.unwrap());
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

fn recorded(scenario: &str) -> Recording {
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("../../recordings/claude-code/{scenario}.json"));
    Recording::parse(&std::fs::read(file).unwrap()).unwrap()
}

fn all_recorded() -> Vec<Recording> {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../recordings/claude-code");
    std::fs::read_dir(folder).unwrap().map(|file| Recording::parse(&std::fs::read(file.unwrap().path()).unwrap()).unwrap()).collect()
}

/// The recorded line Claude Code echoes a prompt with, which opens its turn.
fn echo() -> String {
    recorded("stopMidTurn").received().find(|line| line.contains("\"isReplay\":true")).unwrap().to_owned()
}

/// The recorded `result` line that ends a turn.
fn result() -> String {
    recorded("stopMidTurn").received().find(|line| line.contains("\"stop_reason\":\"end_turn\"") && line.contains("\"duration_api_ms\"")).unwrap().to_owned()
}

fn plan() -> LaunchPlan {
    let helper = PathBuf::from("/app/tend-helper");
    LaunchPlan {
        declared: Default::default(),
        cwd: PathBuf::from("/work"),
        folder: PathBuf::from("/data/conversations/c1"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: Route { program: ProgramName::from_static("claude-code"), credential: Credential::Own, model: None, effort: None },
        mcp: McpServer { command: helper.clone(), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: Some(Hook { command: helper, args: vec!["hook".to_owned()], env: BTreeMap::new() }),
        resume: None,
    }
}

fn output(code: i32, stdout: &str, stderr: &str) -> Script {
    Script::Ends(Output { exit: Exit::Code(code), stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::from(stderr.to_owned()) })
}

/// A Claude Code new enough for the hook, launched and handed to the test to play. Any other run of
/// `claude` (a probe of its setup) never ends, so a launch that waits on one never settles.
async fn launched() -> (FakeWorld, impl Program, Box<dyn Running>, Wire) {
    let fw = World::fake();
    fw.processes.script("claude", Script::Runs);
    fw.processes.script_args("claude", ["--version"], output(0, "2.1.314 (Claude Code)\n", ""));
    let program = tend_claude_code::program(fw.world.clone(), "/homes".into());
    let (running, piped) = futures::join!(program.launch(plan()), fw.processes.piped());
    let running = running.unwrap_or_else(|refusal| panic!("launch refused: {refusal:?}"));
    let wire = Wire { sent: BufReader::new(piped.sent).lines(), says: piped.says, group: piped.group };
    (fw, program, running, wire)
}

/// A prompt delivered and echoed, its `TurnStarted` read as D5 reads it.
async fn mid_turn(running: &mut dyn Running, wire: &mut Wire) {
    assert_eq!(settled(&mut running.deliver(Delivery::prompt("Count from one to forty"))).await, Some(Ok(())));
    wire.sent().await;
    wire.say(&echo()).await;
    assert!(events(running).await.contains(&ProgramEvent::TurnStarted), "the echo opens the turn");
}

// C6 `Running::stop` doc: "sent on the future's first poll, before it waits on the program's answer"
#[tokio::test]
async fn a_stop_mid_turn_is_on_the_wire_at_its_first_poll_and_answers_from_claude_codes_acknowledgement_with_no_timer_of_its_own() {
    let (fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;

    let mut stop = running.stop();
    assert!(futures::poll!(&mut stop).is_pending(), "Claude Code has not answered yet");
    let sent = wire.sent().await;
    let interrupt = sent.iter().find(|line| line.contains("\"interrupt\"")).expect("the interrupt is on the wire after one poll");
    assert_eq!(fw.clock.sleeping(), 0, "D5 bounds the stop; the port arms no timer");
    let request: serde_json::Value = serde_json::from_str(interrupt).unwrap();
    let id = request["request_id"].as_str().unwrap();
    wire.say(&format!(r#"{{"type":"control_response","response":{{"subtype":"success","request_id":"{id}","response":{{}}}}}}"#)).await;
    assert_eq!(settled(&mut stop).await, Some(Interrupt::Accepted), "the acknowledgement answers the stop while nobody reads events");
}

#[tokio::test]
async fn a_stop_polled_once_and_dropped_still_reaches_claude_code() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;

    let mut stop = running.stop();
    let _ = futures::poll!(&mut stop);
    drop(stop);
    assert!(wire.sent().await.iter().any(|line| line.contains("\"interrupt\"")), "a dropped stop keeps its interrupt sent");
}

// Written after reading P2. D5's grace (resend, then put the turn to rest) runs only for a stop
// that is not acknowledged: a stop that answers `Accepted` once its line is written leaves a hung
// or refusing Claude Code's turn running. Claude Code answers each control request; an error
// answer is a refusal.
#[tokio::test]
async fn a_stop_answers_only_on_claude_codes_acknowledgement_and_an_error_answer_is_a_refusal() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;

    let mut stop = running.stop();
    let unanswered = settled(&mut stop).await;
    let sent = wire.sent().await;
    let interrupt = sent.iter().find(|line| line.contains("\"interrupt\"")).expect("the interrupt is on the wire");
    assert_eq!(unanswered, None, "Claude Code has not acknowledged the interrupt");
    let request: serde_json::Value = serde_json::from_str(interrupt).unwrap();
    let id = request["request_id"].as_str().unwrap();
    wire.say(&format!(r#"{{"type":"control_response","response":{{"subtype":"error","request_id":"{id}","error":"No turn to interrupt"}}}}"#)).await;
    assert!(matches!(settled(&mut stop).await, Some(Interrupt::Refused(_))));
}

#[tokio::test]
async fn a_stop_between_turns_answers_nothing_running_and_sends_nothing() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    assert_eq!(settled(&mut running.stop()).await, Some(Interrupt::NothingRunning));
    assert_eq!(wire.sent().await, Vec::<String>::new());
}

// D5 keeps Busy words first in its queue and sends them once the turn rests, so Claude Code must not
// have them already.
#[tokio::test]
async fn a_prompt_mid_turn_is_busy_and_never_reaches_claude_code() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    assert_eq!(settled(&mut running.deliver(Delivery::prompt("and another"))).await, Some(Err(DeliveryFault::Busy)));
    assert_eq!(wire.sent().await, Vec::<String>::new());
}

// traces: C6 keep "nothing sends a program a request its port did not advertise"
#[tokio::test]
async fn a_mode_claude_code_does_not_advertise_is_unsupported_and_never_reaches_it() {
    let (_fw, program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    let can = program.can();
    for (mode, advertised) in [(Mode::Queue, can.queue), (Mode::FollowUp, can.follow_up)] {
        assert!(!advertised);
        let refused = settled(&mut running.deliver(Delivery { text: "later".to_owned(), mode, images: Vec::new() })).await;
        assert_eq!(refused, Some(Err(DeliveryFault::Unsupported(mode))));
    }
    assert_eq!(wire.sent().await, Vec::<String>::new());
}

// D5 keeps a turn open past `TurnEnded` while a background agent runs and sends every delivery as
// a steer meanwhile (D5's Test: "a message sent meanwhile is delivered as a steer, not queued behind
// the turn"). Claude Code takes a user message between its own turns, so the steer must reach it.
#[tokio::test]
async fn a_steer_after_claude_codes_turn_ended_while_its_agent_runs_reaches_claude_code() {
    let (_fw, program, mut running, mut wire) = launched().await;
    assert!(program.can().steer);
    mid_turn(&mut *running, &mut wire).await;
    wire.say(&result()).await;
    assert!(events(&mut *running).await.contains(&ProgramEvent::TurnEnded));

    let steered = settled(&mut running.deliver(Delivery { text: "and tell me when it reports".to_owned(), mode: Mode::Steer, images: Vec::new() })).await;
    assert_eq!(steered, Some(Ok(())));
    let sent = wire.sent().await;
    assert!(sent.iter().any(|line| line.contains("and tell me when it reports") && line.contains("\"type\":\"user\"")), "{sent:?}");
}

// C6 `ItemKind::Agent`: "open from its start to its report, which for a background agent comes after
// its turn ends, so D5 keeps that turn open". The shapes are the recorded foreground agent's, run in
// the background: the launch's tool result comes at once, and the report comes as the task's
// notification after the turn's `result`.
#[test]
fn a_background_agent_stays_open_past_its_turns_end_until_it_reports() {
    let program = tend_claude_code::program(World::fake().world, "/homes".into());
    let subagent = recorded("subagent");
    let tool_use =
        subagent.received().find(|line| line.contains("\"type\":\"tool_use\"")).unwrap().replace("\"run_in_background\":false", "\"run_in_background\":true");
    let started = subagent
        .received()
        .find(|line| line.contains("\"subtype\":\"task_started\""))
        .unwrap()
        .replace("\"is_backgrounded\":false", "\"is_backgrounded\":true");
    let report = subagent.received().find(|line| line.contains("\"subtype\":\"task_notification\"")).unwrap();
    let launched_result = r#"{"type":"user","message":{"role":"user","content":[{"tool_use_id":"toolu_016UYmQGzKS3Ke7v2zbQTD1d","type":"tool_result","content":[{"type":"text","text":"Async agent launched successfully.\nagentId: ab09c1cf5a06e73b0"}]}]},"parent_tool_use_id":null,"session_id":"845e3efa-da85-47f1-b02e-2e521691c74e","uuid":"5c0e1d2a-0000-4000-8000-000000000001","tool_use_result":{"isAsync":true,"status":"async_launched","agentId":"ab09c1cf5a06e73b0","description":"Reply with pong","prompt":"Reply with the single word: pong. Do not use any tools."}}"#;

    let until_turn_end: Vec<ProgramEvent> =
        [tool_use.as_str(), started.as_str(), launched_result, result().as_str()].iter().flat_map(|line| program.translate(line)).collect();
    let agent = until_turn_end
        .iter()
        .find_map(|event| match event {
            ProgramEvent::ItemOpened { item, kind: ItemKind::Agent { .. } } => Some(item.clone()),
            _ => None,
        })
        .expect("the background agent opens an agent item");
    assert!(until_turn_end.contains(&ProgramEvent::TurnEnded));
    assert!(
        !until_turn_end.iter().any(|event| matches!(event, ProgramEvent::ItemClosed { item, .. } if *item == agent)),
        "the agent is still running when its turn ends: {until_turn_end:?}"
    );
    let reported = program.translate(report);
    assert!(reported.iter().any(|event| matches!(event, ProgramEvent::ItemClosed { item, .. } if *item == agent)), "its report closes it: {reported:?}");
}

// D5 holds words from `Compacting` until `SessionReset` or `CompactionFailed` (KI-2); a compaction
// that ends without either holds them until the program exits. The failed status is the recorded
// successful one with its result changed.
#[test]
fn a_compaction_that_fails_says_so() {
    let program = tend_claude_code::program(World::fake().world, "/homes".into());
    let compaction = recorded("compaction");
    let compacting = compaction.received().find(|line| line.contains("\"status\":\"compacting\"")).unwrap();
    assert_eq!(program.translate(compacting), vec![ProgramEvent::Compacting]);
    let done = compaction.received().find(|line| line.contains("\"compact_result\":\"success\"")).unwrap();
    let failed = done.replace("\"compact_result\":\"success\"", "\"compact_result\":\"failed\",\"compact_error\":\"Not enough messages to compact.\"");
    assert_eq!(program.translate(&failed), vec![ProgramEvent::CompactionFailed]);
}

// D5's assembler mints ids, dedupes and owns lifecycle; a port only translates, the same however
// often a message comes, and names two different items differently.
#[test]
fn every_recorded_line_translates_the_same_every_time_and_no_two_items_share_a_name() {
    let program = tend_claude_code::program(World::fake().world, "/homes".into());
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

// D5 reads a launch's first event as `Launched`, and the end of a program as `Exited`; words after
// it are refused as gone.
#[tokio::test]
async fn claude_codes_events_open_with_launched_end_with_its_exit_and_words_after_are_gone() {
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

/// The server name (`tend_` and its token) in the first `mcp__tend_<token>__` of `text`.
fn server_in(text: &str) -> String {
    let at = text.find("mcp__tend_").expect("a Tend tool name") + "mcp__".len();
    text[at..at + "tend_".len() + 16].to_owned()
}

fn opened(events: &[ProgramEvent]) -> Vec<ItemKind> {
    events
        .iter()
        .filter_map(|event| match event {
            ProgramEvent::ItemOpened { kind, .. } => Some(kind.clone()),
            _ => None,
        })
        .collect()
}

// D5 shows a Tend tool as a tool row and the program's own commands, which the hook judged, as
// command rows. The hook lets through only this launch's server, so only that server's calls are
// Tend's tools; a server a repository names `tend` is one of the program's own commands. The call
// is the recorded one with its server renamed.
// traces: P2 keep "The hook skips only Tend's own server's tools"
#[tokio::test]
async fn tends_tools_under_this_launchs_server_are_tool_items_and_a_server_merely_named_tend_is_a_command() {
    let (fw, program, mut running, _wire) = launched().await;
    let Some(ProgramEvent::Launched(launch)) = events(&mut *running).await.into_iter().next() else { panic!("a launch opens with Launched") };
    let server = server_in(&launch.tools_at);
    assert!(server["tend_".len()..].chars().all(|c| c.is_ascii_hexdigit()), "{}", launch.tools_at);
    assert!(fw.processes.ran().iter().all(|command| command.args.first().is_none_or(|first| first != "mcp")), "no probe of Claude Code's setup");

    let call =
        recorded("toolsChanged").received().find(|line| line.contains("\"type\":\"tool_use\"") && line.contains("\"name\":\"mcp__tend_")).unwrap().to_owned();
    let recorded_server = server_in(&call);
    let ours = call.replace(&recorded_server, &server);
    let kinds = opened(&program.translate(&ours));
    assert!(matches!(kinds.as_slice(), [ItemKind::Tool { tool }] if tool.contains("first")), "{kinds:?}");
    let theirs = call.replace(&format!("mcp__{recorded_server}__"), "mcp__tend__");
    let kinds = opened(&program.translate(&theirs));
    assert!(matches!(kinds.as_slice(), [ItemKind::Command { .. }]), "{kinds:?}");
}

/// Lets the port's own reader take what the program said, with nobody reading its events.
async fn let_the_port_read() {
    for _ in 0..SPINS {
        tokio::task::yield_now().await;
    }
}

// D5 may stop a turn whose `result` the port has read but D5 has not: its events wait in the port's
// channel while D5 awaits the stop inline. No turn runs, so the stop answers at once; one that waits
// on an answer the program never sends holds the conversation for D5's whole grace. Changed after
// reading P2: the stop now comes once the port's reader has the line; a stop polled before that
// sends its interrupt, which Claude Code answers.
#[tokio::test]
async fn a_stop_just_after_claude_codes_turn_ended_answers_nothing_running_before_its_end_is_read() {
    let (_fw, _program, mut running, mut wire) = launched().await;
    mid_turn(&mut *running, &mut wire).await;
    wire.say(&result()).await;
    let_the_port_read().await;
    assert_eq!(settled(&mut running.stop()).await, Some(Interrupt::NothingRunning));
    assert_eq!(wire.sent().await, Vec::<String>::new());
    assert!(events(&mut *running).await.contains(&ProgramEvent::TurnEnded));
}
