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
use tend_programs::{Capabilities, FakeProgram};
use tend_repo::FakeRepo;
use tend_terminal::FakeTerminal;
use tend_wire::r#gen::sessions;
use tend_wire::r#gen::types::{SessionsMoveInput, SessionsPromptInput, SessionsPromptInputDelivery};
use tend_wire::next::{GardenId, SessionsSpawnOn, SettingChoice, SettingId, SettingsWrite, SpawnOn};
use tend_world::{FakeWorld, Install, MachineId, Script, World};

struct Bed {
    _dir: tempfile::TempDir,
    _daemon: Daemon,
    fake: FakeWorld,
    program: Arc<FakeProgram>,
    person: Client,
}

async fn bed() -> Bed {
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
    let fake = World::fake();
    let can = Capabilities { blocking_hook: true, ..Capabilities::default() };
    let program = Arc::new(FakeProgram::new("claude-code".parse().unwrap(), can, fake.world.clone()));
    let far: tend_daemon::TakeLanes = Box::new(|| Ok(futures::stream::empty().boxed()));
    let parts = tracer::parts(
        "test",
        MachineId::parse("home").unwrap(),
        vec![program.clone()],
        PathBuf::from("/helper"),
        Arc::new(FakeRepo::default()),
        Arc::new(FakeTerminal::default()),
        far,
    )
    .unwrap();
    let install = Install::under(dir.path());
    let daemon = compose(fake.world.clone(), install.clone(), parts).await.unwrap();
    let app = fake.world.files.read(&tend_daemon::app_credential(&install)).await.unwrap();
    let person = Client::for_app(install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap();
    fake.env.set("HOME", "/home/person");
    fake.processes.script("/helper", Script::Runs);
    Bed { _dir: dir, _daemon: daemon, fake, program, person }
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
        let plan = &launches[before];
        let socket = plan.mcp.args.iter().skip_while(|arg| *arg != "--socket").nth(1).unwrap();
        let credential = plan.mcp.env.get("TEND_SESSION_TOKEN").unwrap();
        (answer.id, Client::for_session(socket, credential).unwrap())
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

/// What each agent scarf lists of a session's own tools.
fn picks(scarf: &str) -> Vec<&'static str> {
    const READS: [&str; 3] = ["peers_list", "peers_transcript", "board_read"];
    const WATCHES: [&str; 4] = ["monitors_add", "monitors_list", "monitors_remove", "files_give"];
    match scarf {
        "builder" => [&READS[..], &WATCHES[..], &["files_reveal", "workflows_run"]].concat(),
        "reviewer" => [&READS[..], &WATCHES[..], &["files_reveal"]].concat(),
        "home" => [&READS[..], &WATCHES[..]].concat(),
        "scout" => READS.to_vec(),
        _ => Vec::new(),
    }
}

/// What the notice said was so of a scarf is what its helper now lists, and a tool it left no longer answers.
#[tokio::test]
async fn the_notice_of_a_new_scarf_names_the_tools_it_lists_and_a_tool_of_the_old_one_is_refused() {
    let bed = bed().await;
    let (id, agent) = bed.agent("builder", "worker").await;
    let change = SessionsMoveInput { id: id.clone(), station_id: "scout".to_owned() };
    bed.person.call::<sessions::Move>(&change).await.unwrap();
    settle().await;
    let prompt = SessionsPromptInput {
        id,
        message: "what can you do?".to_owned(),
        attachments: None,
        delivery: SessionsPromptInputDelivery::Queue,
        recall: None,
        request_id: None,
        expected_input_revision: None,
    };
    bed.person.call::<sessions::Prompt>(&prompt).await.unwrap();
    settle().await;

    let said = bed.program.deliveries().last().unwrap().text.clone();
    let listed = listed(&agent).await;
    assert!(!listed.is_empty());
    let named = said.split("Tend answers these tools for it: ").nth(1).and_then(|rest| rest.split(". ").next()).unwrap_or_default();
    assert_eq!(named.split(", ").collect::<Vec<_>>(), listed, "{said}");
    let left = mcp(&agent, &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": "monitors_list", "arguments": {} } })).await;
    assert_eq!(left["result"]["isError"], true, "a tool the old scarf picked still answers: {left}");
}

// traces: T17 keep "The Scout only reads its peers, and the Spec writer and the Safety reviewer pick none of these"
#[tokio::test]
async fn each_agent_scarf_lists_only_what_it_picks_of_a_sessions_own_tools() {
    let bed = bed().await;
    let own = ["monitors_", "peers_", "board_read", "files_", "workflows_"];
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
