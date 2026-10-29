use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use futures::{FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{
    Credential, Delivery, DeliveryFault, Guidance, Hook, Interrupt, LaunchPlan, LaunchRefusal, Launched, McpServer, Mode, ModelId, Program, ProgramEvent,
    ProgramName, Resume, ResumeToken, Route, Running, Skill, World,
};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream, Lines};

use crate::launch;
use crate::live::{Live, Opening};

const SECRET: &str = "a-session-credential";

fn plan() -> LaunchPlan {
    LaunchPlan {
        cwd: PathBuf::from("/work"),
        guidance: Guidance::tend(),
        skills: vec![Skill { name: "review".to_owned(), body: "---\nname: review\n---\nRead it all.".to_owned() }],
        route: Route {
            program: ProgramName::parse("codex").unwrap(),
            credential: Credential::Own,
            model: Some(ModelId::parse("gpt-6").unwrap()),
            effort: Some(tend_programs::Effort::parse("high").unwrap()),
        },
        mcp: McpServer {
            command: PathBuf::from("/Applications/Tend.app/helper"),
            args: vec!["mcp".to_owned()],
            env: BTreeMap::from([("TEND_SESSION_TOKEN".to_owned(), SECRET.to_owned())]),
        },
        hook: None,
        resume: None,
    }
}

/// The value a `-c` override sets, by its key.
fn set(args: &[String], key: &str) -> String {
    let prefix = format!("{key}=");
    let found = args.windows(2).find(|pair| pair[0] == "-c" && pair[1].starts_with(&prefix));
    found.map(|pair| pair[1][prefix.len()..].to_owned()).unwrap_or_else(|| panic!("no -c {key} in {args:?}"))
}

fn codex() -> crate::Codex {
    crate::program(World::fake().world)
}

// The launch's arguments are what Codex reads, a program these tests cannot run: each pin below is a
// setting Codex acts on.
// traces: P3 keep "Codex is gated through its own approval asks: it runs with approval_policy = \"untrusted\", the gate (D28) answers each ask, and no answer is a refusal. Codex never asks about commands it treats as known-safe, so those run unjudged and its row says so. Its capabilities are blocking_hook: false, own_approval_asks: true, tools_list_changed: false (spike 7)."
#[test]
fn codex_runs_on_its_own_approval_asks_with_no_blocking_hook_and_a_hook_in_its_plan_is_refused() {
    let args = launch::args(&plan());
    assert_eq!(args[0], "app-server");
    assert_eq!(set(&args, "approval_policy"), "\"untrusted\"");
    let can = codex().can();
    assert_eq!((can.blocking_hook, can.own_approval_asks, can.tools_list_changed), (false, true, false));
    let hooked = LaunchPlan { hook: Some(Hook { command: PathBuf::from("/h"), args: Vec::new(), env: BTreeMap::new() }), ..plan() };
    assert!(matches!(launch::refused(&hooked), Some(LaunchRefusal::Invalid(_))));
    assert_eq!(launch::refused(&plan()), None);
}

// traces: P3 keep "Codex never lists its tools again, so a Codex session whose tool list changed is relaunched on its own conversation (Resume::Continue) when its turn ends, as a handover relaunches it; it never works a turn on a list it was not told about (spike 7)."
#[test]
fn codex_says_it_never_lists_its_tools_again_and_resumes_its_own_thread_when_relaunched() {
    assert!(!codex().can().tools_list_changed, "its caller relaunches it when its tools change");
    let resumed = LaunchPlan { resume: Some(Resume::Continue(ResumeToken("thread-7".to_owned()))), ..plan() };
    let (method, params) = launch::thread(&resumed, None);
    assert_eq!((method, params["threadId"].as_str()), ("thread/resume", Some("thread-7")));
    assert_eq!(launch::thread(&plan(), None).0, "thread/start");
    let forked = LaunchPlan { resume: Some(Resume::Fork(ResumeToken("thread-7".to_owned()))), ..plan() };
    assert!(matches!(launch::refused(&forked), Some(LaunchRefusal::Invalid(_))));
}

// traces: P3 not "KI-F: guidance only in MCP instructions"
#[test]
fn every_guidance_item_follows_the_persons_own_developer_instructions_on_the_thread() {
    let (_, params) = launch::thread(&plan(), Some("Answer in French."));
    let said = params["developerInstructions"].as_str().unwrap();
    assert!(said.starts_with("Answer in French.\n\n"), "the person's own instructions stay: {said}");
    for item in Guidance::tend().items {
        assert!(said.contains(&item), "{item}");
    }
    assert!(said.contains("mcp__tend__"));
}

// traces: P3 not "tools carried through a Pi extension (D/agents/pi-extension.ts) or any transport but stdio MCP"
#[test]
fn tends_tools_reach_codex_only_as_the_helpers_stdio_server_whose_credential_never_rides_in_an_argument() {
    let args = launch::args(&plan());
    assert_eq!(set(&args, "mcp_servers.tend.command"), "\"/Applications/Tend.app/helper\"");
    assert_eq!(set(&args, "mcp_servers.tend.args"), "[\"mcp\"]");
    assert_eq!(set(&args, "mcp_servers.tend.env_vars"), "[\"TEND_SESSION_TOKEN\"]", "Codex passes the value on from its own environment");
    assert!(!args.iter().any(|arg| arg.contains(SECRET)), "ps shows arguments to every user");
    assert!(launch::env(&plan()).contains(&("TEND_SESSION_TOKEN".to_owned(), SECRET.to_owned())));
}

// traces: P3 not "any write into the program's own setup (scripts/link-carried-setup.sh)"
#[tokio::test]
async fn a_launch_writes_only_the_skills_into_the_conversations_folder_and_sets_codex_by_its_arguments() {
    let fake = World::fake();
    let folder = crate::program(fake.world.clone()).skills(&plan()).await.unwrap().unwrap();
    assert_eq!(fake.world.files.list(Path::new("/")).await.unwrap(), [PathBuf::from("/work")], "nothing is written outside the working folder");
    let skill = fake.world.files.read(&Path::new(&folder).join("review/SKILL.md")).await.unwrap();
    assert_eq!(skill.as_ref(), plan().skills[0].body.as_bytes());
    assert!(!launch::args(&plan()).iter().any(|arg| arg.contains("config.toml") || arg == "--config-file"));
}

/// Codex over in-memory pipes, as a test plays it: what it was sent, line by line, and where to
/// write what it says.
struct Peer {
    sent: Lines<BufReader<DuplexStream>>,
    says: DuplexStream,
}

impl Peer {
    async fn heard(&mut self) -> Value {
        serde_json::from_str(&self.sent.next_line().await.unwrap().unwrap()).unwrap()
    }

    async fn say(&mut self, frame: Value) {
        self.says.write_all(format!("{frame}\n").as_bytes()).await.unwrap();
    }

    /// Answers the request it hears next with `result`, and answers what it was asked.
    async fn answer(&mut self, result: Value) -> Value {
        let asked = self.heard().await;
        self.say(json!({ "id": asked["id"], "result": result })).await;
        asked
    }
}

fn launched() -> Launched {
    Launched { guidance: String::new(), tools_at: launch::TOOLS_AT.to_owned(), mcp: plan().mcp, hook: None }
}

/// Opens a Codex the test plays, its thread `thread-1`, and answers what the opening asked.
async fn opened(code: Option<i32>) -> (Live, Peer, Vec<Value>) {
    let (input, sent) = tokio::io::duplex(1 << 16);
    let (says, output) = tokio::io::duplex(1 << 16);
    let mut peer = Peer { sent: BufReader::new(sent).lines(), says };
    let opening = Opening { launched: ProgramEvent::Launched(launched()), skills: Some("/work/.tend/codex/skills".to_owned()), plan: plan() };
    let play = async {
        let mut asked = vec![peer.answer(json!({ "userAgent": "codex/0.162.1" })).await, peer.heard().await];
        asked.push(peer.answer(json!({})).await);
        asked.push(peer.answer(json!({ "config": { "developer_instructions": "Answer in French." } })).await);
        asked.push(peer.answer(json!({ "thread": { "id": "thread-1" } })).await);
        asked
    };
    let (live, asked) = tokio::join!(Live::open(opening, input, output, async move { code }.boxed()), play);
    (live.unwrap(), peer, asked)
}

#[tokio::test]
async fn a_launch_opens_codexs_thread_with_tends_skills_and_guidance_and_names_it() {
    let (mut live, _peer, asked) = opened(Some(0)).await;
    let methods: Vec<&str> = asked.iter().map(|frame| frame["method"].as_str().unwrap()).collect();
    assert_eq!(methods, ["initialize", "initialized", "skills/extraRoots/set", "config/read", "thread/start"]);
    assert_eq!(asked[2]["params"]["extraRoots"], json!(["/work/.tend/codex/skills"]));
    assert!(asked[4]["params"]["developerInstructions"].as_str().unwrap().starts_with("Answer in French."));
    let events: Vec<ProgramEvent> = live.events().take(2).collect().await;
    assert_eq!(events, [ProgramEvent::Launched(launched()), ProgramEvent::Resumable(ResumeToken("thread-1".to_owned()))]);
}

// traces: P3 not "a command that runs when a blocking hook gets no answer"
#[tokio::test]
async fn every_ask_codex_makes_is_refused_while_no_gate_answers_it() {
    let (_live, mut peer, _) = opened(Some(0)).await;
    peer.say(json!({ "id": 40, "method": "item/commandExecution/requestApproval", "params": { "command": "rm -rf /", "availableDecisions": ["accept", "decline"] } })).await;
    assert_eq!(peer.heard().await, json!({ "id": 40, "result": { "decision": "decline" } }));
    peer.say(json!({ "id": 41, "method": "item/fileChange/requestApproval", "params": { "itemId": "item-1" } })).await;
    assert_eq!(peer.heard().await["result"]["decision"], "decline");
    peer.say(json!({ "id": 42, "method": "item/permissions/requestApproval", "params": {} })).await;
    let refused = peer.heard().await;
    assert_eq!((refused["id"].clone(), refused["error"].is_object()), (json!(42), true));
}

#[tokio::test]
async fn a_prompt_starts_a_turn_on_the_thread_a_second_is_busy_a_steer_joins_it_and_a_stop_interrupts_it() {
    let (mut live, mut peer, _) = opened(Some(0)).await;
    assert_eq!(live.stop().await, Interrupt::NothingRunning);
    let (delivered, started) = tokio::join!(live.deliver(Delivery::prompt("go")), peer.answer(json!({ "turn": { "id": "turn-1" } })));
    delivered.unwrap();
    assert_eq!((started["method"].clone(), started["params"]["threadId"].clone()), (json!("turn/start"), json!("thread-1")));
    assert_eq!((started["params"]["input"][0]["text"].clone(), started["params"]["effort"].clone()), (json!("go"), json!("high")));
    assert_eq!(live.deliver(Delivery::prompt("again")).await, Err(DeliveryFault::Busy));
    assert_eq!(live.deliver(Delivery { text: "later".to_owned(), mode: Mode::Queue }).await, Err(DeliveryFault::Unsupported(Mode::Queue)));
    let (steered, steer) = tokio::join!(live.deliver(Delivery { text: "and this".to_owned(), mode: Mode::Steer }), peer.answer(json!({})));
    steered.unwrap();
    assert_eq!((steer["method"].clone(), steer["params"]["expectedTurnId"].clone()), (json!("turn/steer"), json!("turn-1")));
    let (stopped, interrupt) = tokio::join!(live.stop(), peer.answer(json!({})));
    assert_eq!(stopped, Interrupt::Accepted);
    assert_eq!(interrupt["params"]["turnId"], "turn-1");
    peer.say(json!({ "method": "turn/completed", "params": { "turn": { "id": "turn-1", "status": "interrupted" } } })).await;
    assert_eq!(live.events().skip(2).next().await, Some(ProgramEvent::TurnEnded));
    assert_eq!(live.stop().await, Interrupt::NothingRunning, "the turn Codex ended is no longer running");
    let (again, next) = tokio::join!(live.deliver(Delivery::prompt("next")), peer.answer(json!({ "turn": { "id": "turn-2" } })));
    again.unwrap();
    assert_eq!(next["method"], "turn/start");
}

#[tokio::test]
async fn a_codex_whose_output_ends_has_exited_and_takes_nothing_more() {
    let (mut live, mut peer, _) = opened(Some(3)).await;
    peer.says.shutdown().await.unwrap();
    drop(peer.says);
    let events: Vec<ProgramEvent> = live.events().take(3).collect().await;
    assert_eq!(events[2], ProgramEvent::Exited { code: Some(3) });
    assert_eq!(live.deliver(Delivery::prompt("hello?")).await, Err(DeliveryFault::Gone));
    assert_eq!(live.stop().await, Interrupt::NothingRunning);
}
