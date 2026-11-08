#![allow(clippy::unwrap_used, clippy::expect_used)]
//! A session's own tools over MCP, as its helper reaches them, on the daemon's real composition: what
//! each scarf lists, and that each call reaches the module that owns it.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures::StreamExt;
use serde_json::{Value, json};
use tend_client::{Client, McpPosted};
use tend_daemon::{Daemon, compose, tracer};
use tend_programs::{Capabilities, FakeProgram, LaunchPlan, Resume, Step};
use tend_repo::FakeRepo;
use tend_wire::r#gen::sessions;
use tend_wire::r#gen::types::{
    NoInput, SessionsAbortInput, SessionsMoveInput, SessionsPromptInput, SessionsPromptInputDelivery, SessionsRestInput, SessionsReviveInput,
    SessionsReviveInputThen,
};
use tend_wire::next::{
    Answering, AsksAnswer, AsksList, GardenId, ScarfId, SessionId, SessionOf, SessionsHosting, SessionsSpawnOn, SettingChoice, SettingId, SettingsWrite,
    SpawnOn, TendiesStart, TendyStart,
};
use tend_world::{FakeWorld, Install, MachineId, Script, World};

struct Bed {
    _dir: tempfile::TempDir,
    _daemon: Daemon,
    install: Install,
    fake: FakeWorld,
    program: Arc<FakeProgram>,
    person: Client,
}

/// A daemon on a program that hears when its tools change, as most do.
async fn bed() -> Bed {
    bed_on(true).await
}

async fn bed_on(tools_list_changed: bool) -> Bed {
    bed_can(Capabilities { blocking_hook: true, tools_list_changed, ..Capabilities::default() }).await
}

async fn bed_can(can: Capabilities) -> Bed {
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
    let fake = World::fake();
    let program = Arc::new(FakeProgram::new("claude-code".parse().unwrap(), can, fake.world.clone()));
    let far: tend_daemon::TakeLanes = Box::new(|| Ok(futures::stream::empty().boxed()));
    let parts =
        tracer::parts("test", MachineId::parse("home").unwrap(), vec![program.clone()], PathBuf::from("/helper"), Arc::new(FakeRepo::default()), far).unwrap();
    let install = Install::under(dir.path());
    let daemon = compose(fake.world.clone(), install.clone(), parts).await.unwrap();
    let app = fake.world.files.read(&tend_daemon::app_credential(&install)).await.unwrap();
    let person = Client::for_app(install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap();
    fake.env.set("HOME", "/home/person");
    fake.processes.script("/helper", Script::Runs);
    Bed { _dir: dir, _daemon: daemon, install, fake, program, person }
}

async fn settle() {
    for _ in 0..3_000 {
        tokio::task::yield_now().await;
    }
}

impl Bed {
    /// A session wearing `scarf`, and the client its helper holds.
    async fn agent(&self, scarf: &str, name: &str) -> (String, Client) {
        let before = self.program.launches().len();
        let spawn = json!({ "stationId": scarf, "displayName": name, "conversation": { "program": "claude-code", "prompt": "hello", "keepAlive": true } });
        let spawn = SpawnOn { machine: "home".to_owned(), garden: tend_gardens::HOME, spawn: serde_json::from_value(spawn).unwrap() };
        let answer = self.person.call::<SessionsSpawnOn>(&spawn).await.unwrap();
        settle().await;
        let launches = self.program.launches();
        assert_eq!(launches.len(), before + 1, "{scarf} did not launch");
        (answer.id, helper_of(&launches[before]))
    }

    async fn automations_on(&self) {
        let garden: GardenId = tend_gardens::HOME;
        let choice = SettingChoice { garden, id: SettingId::from_static("automations.run"), path: Vec::new(), value: json!("on") };
        self.person.call::<SettingsWrite>(&choice).await.unwrap();
    }
}

async fn mcp(agent: &Client, message: &Value) -> Value {
    match agent.mcp(&message.to_string()).await {
        Ok(McpPosted::Answer(answer)) => serde_json::from_str(&answer).unwrap(),
        posted => panic!("{message} was not answered: {posted:?}"),
    }
}

async fn listed(agent: &Client) -> Vec<String> {
    let answer = mcp(agent, &json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" })).await;
    answer["result"]["tools"].as_array().unwrap().iter().map(|tool| tool["name"].as_str().unwrap().to_owned()).collect()
}

/// `agent` calls `tool` with `arguments`, by the name MCP lists it under.
async fn call(agent: &Client, tool: &str, arguments: Value) -> Value {
    let name = tool.replace('.', "_");
    let answer = mcp(agent, &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": name, "arguments": arguments } })).await;
    answer["result"]["structuredContent"].clone()
}

fn done(answer: &Value) -> &Value {
    assert!(answer.get("done").is_some(), "it did not answer done: {answer}");
    &answer["done"]
}

/// What each agent scarf lists of a session's own tools: the monitors and the proposal whatever it
/// picks, then what it picks.
fn picks(scarf: &str) -> Vec<&'static str> {
    const MONITORS: [&str; 4] = ["monitors_add", "monitors_list", "monitors_remove", "safety_propose"];
    const READS: [&str; 3] = ["peers_list", "peers_transcript", "board_read"];
    let picked: &[&str] = match scarf {
        "builder" => &["peers_list", "peers_transcript", "board_read", "files_give", "files_reveal", "workflows_run"],
        "reviewer" => &["peers_list", "peers_transcript", "board_read", "files_give", "files_reveal"],
        "home" => &["peers_list", "peers_transcript", "board_read", "files_give"],
        "scout" => &READS,
        _ => &[],
    };
    [&MONITORS[..], picked].concat()
}

/// What the notice said was so of a scarf is what its helper now lists, and a tool it left no longer answers.
#[tokio::test]
async fn the_notice_of_a_new_scarf_names_the_tools_it_lists_and_a_tool_of_the_old_one_is_refused() {
    let bed = bed().await;
    let (id, agent) = bed.agent("builder", "worker").await;
    bed.fake.world.files.write_atomic(Path::new("/made/sheet.csv"), "a,b".to_owned().into()).await.unwrap();
    let change = SessionsMoveInput { id: id.clone(), station_id: "scout".to_owned() };
    bed.person.call::<sessions::Move>(&change).await.unwrap();
    settle().await;
    assert_eq!(bed.program.launches().len(), 1, "a program that lists its tools again was launched again");
    bed.person.call::<sessions::Prompt>(&said(&id, "what can you do?")).await.unwrap();
    settle().await;

    let said = bed.program.deliveries().last().unwrap().text.clone();
    let listed = listed(&agent).await;
    assert!(!listed.is_empty());
    let named = said.split("Tend answers these tools for it: ").nth(1).and_then(|rest| rest.split(". ").next()).unwrap_or_default();
    assert_eq!(named.split(", ").collect::<Vec<_>>(), listed, "{said}");
    let left = mcp(
        &agent,
        &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": "files_give", "arguments": { "path": "/made/sheet.csv" } } }),
    )
    .await;
    assert_eq!(left["result"]["isError"], true, "a tool the old scarf picked still answers: {left}");
}

// traces: T17 keep "Every agent Tendy holds the monitors, whatever its scarf picks"
// traces: T17 keep "the Scout only reads its peers, and the Spec writer and the Safety reviewer pick none of these"
// traces: T12 keep "Any agent proposes a saved decision"
#[tokio::test]
async fn every_agent_scarf_lists_the_monitors_and_otherwise_only_what_it_picks_of_a_sessions_own_tools() {
    let bed = bed().await;
    let own = ["monitors_", "peers_", "board_read", "files_", "workflows_", "safety_propose"];
    for scarf in ["builder", "reviewer", "scout", "home", "spec-writer", "safety-reviewer"] {
        let (_, agent) = bed.agent(scarf, scarf).await;
        let mut listed: Vec<String> = listed(&agent).await.into_iter().filter(|tool| own.iter().any(|name| tool.starts_with(name))).collect();
        let mut picked: Vec<String> = picks(scarf).into_iter().map(str::to_owned).collect();
        listed.sort();
        picked.sort();
        assert_eq!(listed, picked, "{scarf}");
    }
}

#[tokio::test]
async fn an_agents_tools_reach_the_person_its_peers_and_its_monitors_through_mcp() {
    let bed = bed().await;
    let (mine, me) = bed.agent("builder", "mine").await;
    let (beside, _) = bed.agent("reviewer", "beside").await;
    bed.fake.world.files.write_atomic(Path::new("/made/sheet.csv"), "a,b".to_owned().into()).await.unwrap();

    let given = call(&me, "files.give", json!({ "path": "/made/sheet.csv" })).await;
    let peers = call(&me, "peers.list", json!({})).await;
    let page = call(&me, "peers.transcript", json!({ "session": beside, "page": "recent" })).await;
    let board = call(&me, "board.read", json!({ "session": "me" })).await;
    let monitor = call(&me, "monitors.add", json!({ "when": { "every": 60_000 }, "wake": "me", "body": "check" })).await;
    let monitors = call(&me, "monitors.list", json!({})).await;

    assert_eq!(done(&given)["name"], json!("sheet.csv"));
    assert_eq!(done(&peers)["you"]["id"], json!(mine));
    assert_eq!(done(&peers)["peers"].as_array().unwrap().len(), 1, "{peers}");
    assert_eq!(done(&peers)["peers"][0]["id"], json!(beside));
    assert!(done(&page)["page"].get("items").is_some(), "{page}");
    assert!(done(&board).get("board").is_some(), "{board}");
    assert_eq!(done(&monitors)["monitors"][0]["monitor"], done(&monitor)["monitor"], "{monitors}");
}

// traces: D33 keep "A workflow started through a tool answers its run at once"
#[tokio::test]
async fn a_workflow_a_tool_starts_answers_its_run_at_once_and_its_end_arrives_by_mail_once_automations_are_on() {
    let bed = bed().await;
    let (_, me) = bed.agent("builder", "mine").await;
    let mailed = || bed.program.deliveries().iter().any(|delivery| delivery.text.contains("ended"));

    let source = r#"const meta = {"name": "tiny", "phases": []}; return 41 + args.one;"#;
    let started = call(&me, "workflows.run", json!({ "source": source, "args": { "one": 1 } })).await;
    settle().await;
    bed.fake.clock.advance(Duration::from_millis(1));
    settle().await;

    assert!(done(&started)["run"].as_str().is_some_and(|run| run.starts_with("run-")), "{started}");
    assert!(!mailed(), "its end woke a session while automations were off");

    bed.automations_on().await;
    settle().await;

    let words: Vec<String> = bed.program.deliveries().into_iter().map(|delivery| delivery.text).collect();
    assert!(words.iter().any(|said| said.contains("ended") && said.contains("42")), "its end did not arrive by mail: {words:?}");
}

#[tokio::test]
async fn a_script_with_no_meta_is_refused_to_the_tool_that_started_it() {
    let bed = bed().await;
    let (_, me) = bed.agent("builder", "mine").await;

    let answer = call(&me, "workflows.run", json!({ "source": "return 1;", "args": {} })).await;

    assert!(answer.get("refused").is_some(), "{answer}");
}

/// The client a session's helper holds on `plan`.
fn helper_of(plan: &LaunchPlan) -> Client {
    let socket = plan.mcp.args.iter().skip_while(|arg| *arg != "--socket").nth(1).unwrap();
    Client::for_session(socket, plan.mcp.env.get("TEND_SESSION_TOKEN").unwrap()).unwrap()
}

fn said(id: &str, words: &str) -> SessionsPromptInput {
    SessionsPromptInput {
        id: id.to_owned(),
        message: words.to_owned(),
        attachments: None,
        delivery: SessionsPromptInputDelivery::Queue,
        recall: None,
        request_id: None,
        expected_input_revision: None,
    }
}

// traces: P3 keep "a resting Codex session whose tool list changed is relaunched on its own conversation"
#[tokio::test]
async fn a_resting_agent_whose_program_lists_its_tools_only_at_launch_launches_again_on_its_conversation_spending_no_turn() {
    let bed = bed_on(false).await;
    let (id, _) = bed.agent("builder", "worker").await;
    let words = bed.program.deliveries().len();

    let change = SessionsMoveInput { id: id.clone(), station_id: "scout".to_owned() };
    bed.person.call::<sessions::Move>(&change).await.unwrap();
    settle().await;

    let launches = bed.program.launches();
    assert_eq!(launches.len(), 2, "it did not launch again");
    assert!(matches!(launches[1].resume, Some(Resume::Continue(_))), "it left its conversation: {:?}", launches[1].resume);
    assert_eq!(bed.program.deliveries().len(), words, "the launch spent a turn");

    bed.person.call::<sessions::Prompt>(&said(&id, "what can you do?")).await.unwrap();
    settle().await;
    let told = bed.program.deliveries();
    assert_eq!(told.len(), words + 1, "the notice took a turn of its own");
    let last = &told.last().unwrap().text;
    assert!(last.starts_with("The person changed your scarf: you wear the scout scarf now"), "{last}");
    assert!(last.ends_with("what can you do?"), "{last}");
    let (_, scout) = bed.agent("scout", "another").await;
    assert_eq!(listed(&helper_of(&launches[1])).await, listed(&scout).await, "the new launch does not list the new scarf's tools");
}

// traces: P3 keep "a resting Codex session whose tool list changed is relaunched on its own conversation"
#[tokio::test]
async fn a_working_agent_rested_after_its_scarf_changed_lists_the_new_tools_on_its_revive() {
    let (bed, id) = moved_mid_turn().await;

    bed.person.call::<sessions::Rest>(&SessionsRestInput { id: id.clone() }).await.unwrap();
    let revive = SessionsReviveInput { id, then: SessionsReviveInputThen::Continue, expected_input_revision: None, refresh: None };
    bed.person.call::<sessions::Revive>(&revive).await.unwrap();
    settle().await;
    let launches = bed.program.launches();
    assert_eq!(launches.len(), 2);
    let (_, scout) = bed.agent("scout", "another").await;
    assert_eq!(listed(&helper_of(&launches[1])).await, listed(&scout).await, "its next launch does not list the new scarf's tools");
}

/// An agent whose program lists its tools only at launch, running a turn that holds open until its
/// helper reports, and moved to the scout scarf meanwhile.
async fn moved_mid_turn() -> (Bed, String) {
    let bed = bed_on(false).await;
    let (id, _) = bed.agent("builder", "worker").await;
    bed.program.play(vec![Step::Agent("helper".to_owned())]);
    bed.person.call::<sessions::Prompt>(&said(&id, "go")).await.unwrap();
    settle().await;
    let words = bed.program.deliveries().len();
    bed.person.call::<sessions::Move>(&SessionsMoveInput { id: id.clone(), station_id: "scout".to_owned() }).await.unwrap();
    settle().await;
    assert_eq!(bed.program.launches().len(), 1, "launching again cut the turn off");
    assert_eq!(bed.program.deliveries().len(), words, "the notice reached the running turn");
    (bed, id)
}

// traces: P3 keep "a working one launches again once its turn ends"
#[tokio::test]
async fn a_working_agent_whose_program_lists_its_tools_only_at_launch_launches_again_when_its_turn_ends_spending_no_turn() {
    let (bed, id) = moved_mid_turn().await;
    let words = bed.program.deliveries().len();

    bed.program.report("helper");
    settle().await;

    let launches = bed.program.launches();
    assert_eq!(launches.len(), 2, "it did not launch again when its turn ended");
    assert!(matches!(launches[1].resume, Some(Resume::Continue(_))), "it left its conversation: {:?}", launches[1].resume);
    assert_eq!(bed.program.deliveries().len(), words, "the launch spent a turn");

    bed.person.call::<sessions::Prompt>(&said(&id, "what can you do?")).await.unwrap();
    settle().await;
    let told = bed.program.deliveries();
    assert_eq!(told.len(), words + 1, "the notice took a turn of its own");
    let last = &told.last().unwrap().text;
    assert!(last.starts_with("The person changed your scarf: you wear the scout scarf now"), "{last}");
    assert!(last.ends_with("what can you do?"), "{last}");
    assert_eq!(bed.program.launches().len(), 2, "a turn on the tools it lists launched it again");
    let (_, scout) = bed.agent("scout", "another").await;
    assert_eq!(listed(&helper_of(&launches[1])).await, listed(&scout).await, "the new launch does not list the new scarf's tools");
}

#[tokio::test]
async fn words_waiting_behind_the_turn_go_first_and_the_launch_waits_for_the_end_of_the_turn_they_start() {
    let (bed, id) = moved_mid_turn().await;
    bed.program.play(vec![Step::Agent("second".to_owned())]);
    bed.person.call::<sessions::Prompt>(&said(&id, "and then this")).await.unwrap();

    bed.program.report("helper");
    settle().await;

    assert_eq!(bed.program.launches().len(), 1, "it launched again with words waiting, and cut their turn off");
    assert!(bed.program.deliveries().last().unwrap().text.ends_with("and then this"), "the waiting words did not start the next turn");

    bed.program.report("second");
    settle().await;
    assert_eq!(bed.program.launches().len(), 2, "it did not launch again when the last turn ended");
}

#[tokio::test]
async fn a_turn_that_ends_on_the_tools_it_launched_with_launches_nothing() {
    let (bed, id) = moved_mid_turn().await;
    bed.person.call::<sessions::Move>(&SessionsMoveInput { id, station_id: "builder".to_owned() }).await.unwrap();

    bed.program.report("helper");
    settle().await;

    assert_eq!(bed.program.launches().len(), 1, "it launched again on the tools it already lists");
}

#[tokio::test]
async fn a_turn_cut_short_by_a_rest_launches_nothing() {
    let (bed, id) = moved_mid_turn().await;

    bed.person.call::<sessions::Rest>(&SessionsRestInput { id }).await.unwrap();
    settle().await;

    assert_eq!(bed.program.launches().len(), 1, "a rest launched it again");
}

#[tokio::test]
async fn a_turn_cut_short_by_the_sessions_end_launches_nothing() {
    let (bed, id) = moved_mid_turn().await;

    bed.person.call::<sessions::Delete>(&SessionsAbortInput { id }).await.unwrap();
    settle().await;

    assert_eq!(bed.program.launches().len(), 1, "an ended session launched again");
}

#[tokio::test]
async fn a_turn_the_person_stopped_launches_again_and_stays_stopped_until_their_words() {
    let (bed, id) = moved_mid_turn().await;
    let words = bed.program.deliveries().len();

    bed.person.call::<sessions::Abort>(&SessionsAbortInput { id: id.clone() }).await.unwrap();
    bed.program.report("helper");
    settle().await;

    assert_eq!(bed.program.launches().len(), 2, "a stopped turn's end did not launch it again");
    assert_eq!(bed.program.deliveries().len(), words, "the launch spent a turn");
    bed.person.call::<sessions::Prompt>(&said(&id, "carry on")).await.unwrap();
    settle().await;
    assert!(bed.program.deliveries().last().unwrap().text.ends_with("carry on"), "the person's words after the stop did not reach it");
}

/// Whether `bed`'s new agent reads as gated.
async fn reads_gated(bed: &Bed) -> bool {
    let (id, _) = bed.agent("builder", "worker").await;
    let of = SessionOf { session: SessionId::parse(&id).unwrap() };
    bed.person.call::<SessionsHosting>(&of).await.unwrap().gated
}

// traces: P3 keep "its row says it runs ungated"
#[tokio::test]
async fn a_program_gated_only_by_the_asks_it_chooses_to_make_reads_as_ungated() {
    assert!(reads_gated(&bed().await).await, "a blocking hook judges every command");
    let asks = bed_can(Capabilities { own_approval_asks: true, ..Capabilities::default() }).await;
    assert!(!reads_gated(&asks).await, "commands it runs without asking are judged by nothing");
}

// traces: S22 keep "Only the person's answer locks a proposal in"
#[tokio::test]
async fn an_agents_proposal_reaches_the_person_as_knittings_ask_and_their_lock_in_writes_it_into_their_library() {
    let bed = bed().await;
    let (_, agent) = bed.agent("builder", "worker").await;
    let why = "No scarf here reads the schema first.";
    let proposed = call(&agent, "knit.propose", json!({ "scarf": { "name": "Migration checker", "why": why, "tools": ["pr.view", "pr.diff"] } })).await;
    done(&proposed);
    let knitting = TendyStart { scarf: ScarfId::from_static("knitting"), garden: tend_gardens::HOME, machine: "home".to_owned() };
    bed.person.call::<TendiesStart>(&knitting).await.unwrap();
    settle().await;

    let asks = bed.person.call::<AsksList>(&NoInput {}).await.unwrap();
    let ask = asks.iter().find(|ask| ask.questions[0].question.ends_with("Migration checker. Lock it in?")).unwrap_or_else(|| panic!("{asks:?}"));
    assert_eq!(ask.context, format!("Tools: pr.view, pr.diff.\nWhy: {why}"));
    let scarf = bed.install.data_dir.join("library/scarves/migration-checker/scarf.json");
    assert!(bed.fake.world.files.read(&scarf).await.is_err(), "nothing is written before the person answers");

    bed.person.call::<AsksAnswer>(&Answering { ask: ask.id.clone(), values: vec!["Lock it in".to_owned()] }).await.unwrap();
    bed.fake.clock.advance(Duration::from_secs(11));
    settle().await;

    let written: Value = serde_json::from_slice(&bed.fake.world.files.read(&scarf).await.unwrap()).unwrap();
    assert_eq!(written["tools"], json!(["pr.view", "pr.diff"]));
    assert!(bed.person.call::<AsksList>(&NoInput {}).await.unwrap().iter().all(|open| open.id != ask.id));
}
