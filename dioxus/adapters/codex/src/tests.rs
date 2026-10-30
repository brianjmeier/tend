use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use futures::io::{BufReader, Lines};
use futures::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{
    Credential, Delivery, DeliveryFault, Guidance, Hook, Interrupt, LaunchPlan, LaunchRefusal, McpServer, Mode, ModelId, Program, ProgramEvent, ProgramName,
    Resume, ResumeToken, Route, Running, Skill, World,
};
use tend_world::{Bytes, Exit, FakeWorld, GroupId, Output, PipedProgram, Script};

use crate::launch;
use crate::live::PATIENCE;

const SECRET: &str = "a-session-credential";
const HELPER: &str = "/Applications/Tend.app/helper";

fn credential() -> BTreeMap<String, String> {
    BTreeMap::from([("TEND_SESSION_TOKEN".to_owned(), SECRET.to_owned())])
}

fn plan() -> LaunchPlan {
    LaunchPlan {
        cwd: PathBuf::from("/work"),
        folder: PathBuf::from("/conversation"),
        guidance: Guidance::tend(),
        skills: vec![Skill { name: "review".to_owned(), body: "---\nname: review\n---\nRead it all.".to_owned() }],
        route: Route {
            program: ProgramName::parse("codex").unwrap(),
            credential: Credential::Own,
            model: Some(ModelId::parse("gpt-6").unwrap()),
            effort: Some(tend_programs::Effort::parse("high").unwrap()),
        },
        mcp: McpServer { command: PathBuf::from(HELPER), args: vec!["mcp".to_owned()], env: credential() },
        hook: Some(Hook { command: PathBuf::from(HELPER), args: vec!["hook".to_owned()], env: credential() }),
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
#[test]
fn codex_runs_on_its_own_approval_asks_with_no_blocking_hook_and_a_plan_without_the_hook_is_refused() {
    let args = launch::args(&plan());
    assert_eq!(args[0], "app-server");
    assert_eq!(set(&args, "approval_policy"), "\"untrusted\"");
    let can = codex().can();
    assert_eq!((can.blocking_hook, can.own_approval_asks, can.tools_list_changed), (false, true, false));
    assert!(matches!(launch::refused(&LaunchPlan { hook: None, ..plan() }), Some(LaunchRefusal::Invalid(_))));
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
    assert_eq!(set(&args, "mcp_servers.tend.command"), format!("\"{HELPER}\""));
    assert_eq!(set(&args, "mcp_servers.tend.args"), "[\"mcp\"]");
    assert_eq!(set(&args, "mcp_servers.tend.env_vars"), "[\"TEND_SESSION_TOKEN\"]", "Codex passes the value on from its own environment");
    assert!(!args.iter().any(|arg| arg.contains(SECRET)), "ps shows arguments to every user");
    assert!(launch::env(&plan()).contains(&("TEND_SESSION_TOKEN".to_owned(), SECRET.to_owned())));
}

/// Codex launched on a fake world, as a test plays it: its running half, the lines it was sent,
/// where it says what it says, and its group.
struct Played {
    fake: FakeWorld,
    running: Box<dyn Running>,
    sent: Lines<BufReader<Box<dyn AsyncRead + Send + Unpin>>>,
    says: Box<dyn AsyncWrite + Send + Unpin>,
    group: GroupId,
}

async fn heard(sent: &mut Lines<BufReader<Box<dyn AsyncRead + Send + Unpin>>>) -> Value {
    serde_json::from_str(&sent.next().await.unwrap().unwrap()).unwrap()
}

async fn say(says: &mut Box<dyn AsyncWrite + Send + Unpin>, frame: Value) {
    says.write_all(format!("{frame}\n").as_bytes()).await.unwrap();
}

/// Answers the request `sent` hears next with `result`, and answers what it was asked.
async fn answer(sent: &mut Lines<BufReader<Box<dyn AsyncRead + Send + Unpin>>>, says: &mut Box<dyn AsyncWrite + Send + Unpin>, result: Value) -> Value {
    let asked = heard(sent).await;
    say(says, json!({ "id": asked["id"], "result": result })).await;
    asked
}

/// Launches a Codex the test plays, its thread `thread-1`, and answers what the opening asked.
async fn played() -> (Played, Vec<Value>) {
    let fake = World::fake();
    fake.env.set("PATH", "/opt/bin:/usr/bin");
    fake.processes.script("codex", Script::Runs);
    let taken = fake.processes.piped();
    let codex = crate::program(fake.world.clone());
    let play = async {
        let PipedProgram { group, sent, mut says } = taken.await;
        let mut sent = BufReader::new(sent).lines();
        let mut asked = vec![answer(&mut sent, &mut says, json!({ "userAgent": "codex/0.162.1" })).await, heard(&mut sent).await];
        asked.push(answer(&mut sent, &mut says, json!({})).await);
        asked.push(answer(&mut sent, &mut says, json!({ "config": { "developer_instructions": "Answer in French." } })).await);
        asked.push(answer(&mut sent, &mut says, json!({ "thread": { "id": "thread-1" } })).await);
        (group, sent, says, asked)
    };
    let (running, (group, sent, says, asked)) = futures::join!(codex.launch(plan()), play);
    (Played { fake, running: running.unwrap(), sent, says, group }, asked)
}

impl Played {
    async fn heard(&mut self) -> Value {
        heard(&mut self.sent).await
    }

    async fn say(&mut self, frame: Value) {
        say(&mut self.says, frame).await;
    }

    /// The hook answers every ask from now on with `exit` and `stdout`.
    fn hook_says(&self, exit: Exit, stdout: &str) {
        self.fake.processes.script(HELPER, Script::Ends(Output { exit, stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::new() }));
    }

    /// Codex asks to run `command`; answers its port's decision.
    async fn ask_to_run(&mut self, id: u64, command: &str) -> Value {
        self.say(json!({ "id": id, "method": "item/commandExecution/requestApproval", "params": { "command": command, "availableDecisions": ["accept", "decline"] } })).await;
        let answered = self.heard().await;
        assert_eq!(answered["id"], id);
        answered["result"]["decision"].clone()
    }
}

#[tokio::test]
async fn a_launch_opens_codexs_thread_with_tends_skills_and_guidance_and_names_it() {
    let (mut p, asked) = played().await;
    let methods: Vec<&str> = asked.iter().map(|frame| frame["method"].as_str().unwrap()).collect();
    assert_eq!(methods, ["initialize", "initialized", "skills/extraRoots/set", "config/read", "thread/start"]);
    assert_eq!(asked[2]["params"]["extraRoots"], json!(["/conversation/codex/skills"]));
    assert!(asked[4]["params"]["developerInstructions"].as_str().unwrap().starts_with("Answer in French."));
    let started = p.fake.processes.ran().pop().unwrap();
    assert_eq!((started.program.to_str(), started.cwd.to_str()), (Some("codex"), Some("/work")));
    assert!(started.env.contains(&("PATH".to_owned(), "/opt/bin:/usr/bin".to_owned())), "{:?}", started.env);
    let events: Vec<ProgramEvent> = p.running.events().take(2).collect().await;
    assert!(matches!(&events[0], ProgramEvent::Launched(launched) if launched.hook == plan().hook), "the hook that answers Codex's asks is the plan's");
    assert_eq!(events[1], ProgramEvent::Resumable(ResumeToken("thread-1".to_owned())));
}

// traces: P3 not "any write into the program's own setup (scripts/link-carried-setup.sh)"
#[tokio::test]
async fn a_launch_writes_only_the_skills_into_the_conversations_folder_and_sets_codex_by_its_arguments() {
    let (p, _) = played().await;
    assert_eq!(
        p.fake.world.files.list(Path::new("/")).await.unwrap(),
        [PathBuf::from("/conversation")],
        "nothing is written outside the conversation's folder"
    );
    let skill = p.fake.world.files.read(Path::new("/conversation/codex/skills/review/SKILL.md")).await.unwrap();
    assert_eq!(skill.as_ref(), plan().skills[0].body.as_bytes());
    assert!(!launch::args(&plan()).iter().any(|arg| arg.contains("config.toml") || arg == "--config-file"));
}

// traces: P3 keep "Codex is gated through its own approval asks: it runs with approval_policy = \"untrusted\", the gate (D28) answers each ask, and no answer is a refusal."
// traces: P3 not "a command that runs when a blocking hook gets no answer"
#[tokio::test]
async fn the_hook_answers_each_ask_codex_makes_and_no_answer_is_a_refusal() {
    let (mut p, _) = played().await;
    p.hook_says(Exit::Code(0), "");
    assert_eq!(p.ask_to_run(40, "ls").await, "accept");
    let asked = p.fake.processes.ran().pop().unwrap();
    assert_eq!((asked.program.to_str(), asked.args.clone()), (Some(HELPER), vec!["hook".to_owned(), "codex".to_owned()]));
    assert!(asked.env.contains(&("TEND_SESSION_TOKEN".to_owned(), SECRET.to_owned())));
    let question: Value = serde_json::from_slice(&asked.stdin).unwrap();
    assert_eq!(question, json!({ "tool_name": "shell", "tool_input": { "command": "ls" }, "cwd": "/work" }));

    let deny = r#"{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"not here"}}"#;
    p.hook_says(Exit::Code(0), deny);
    assert_eq!(p.ask_to_run(41, "rm -rf /").await, "decline");
    p.hook_says(Exit::Code(2), "");
    assert_eq!(p.ask_to_run(42, "ls").await, "decline", "a hook that could not reach the gate");
    p.hook_says(Exit::Code(0), "all good, probably");
    assert_eq!(p.ask_to_run(43, "ls").await, "decline", "an answer the port cannot read");
    p.hook_says(Exit::NotStarted("no such file".to_owned()), "");
    assert_eq!(p.ask_to_run(44, "ls").await, "decline", "a helper that would not start");

    p.fake.processes.script(HELPER, Script::Runs);
    p.say(json!({ "id": 45, "method": "item/commandExecution/requestApproval", "params": { "command": "ls" } })).await;
    while p.fake.clock.sleeping() == 0 {
        tokio::task::yield_now().await;
    }
    p.fake.clock.advance(PATIENCE);
    assert_eq!(p.heard().await, json!({ "id": 45, "result": { "decision": "decline" } }), "the hook never answered");
}

#[tokio::test]
async fn a_file_change_is_asked_about_by_the_paths_it_touches_and_any_other_ask_is_refused() {
    let (mut p, _) = played().await;
    p.hook_says(Exit::Code(0), "");
    let change = json!({ "id": "item-1", "type": "fileChange", "status": "inProgress", "changes": [{ "path": "/work/a.rs", "kind": "update", "diff": "" }] });
    p.say(json!({ "method": "item/started", "params": { "item": change } })).await;
    p.say(json!({ "id": 50, "method": "item/fileChange/requestApproval", "params": { "itemId": "item-1" } })).await;
    assert_eq!(p.heard().await["result"]["decision"], "accept");
    let question: Value = serde_json::from_slice(&p.fake.processes.ran().pop().unwrap().stdin).unwrap();
    assert_eq!((question["tool_name"].clone(), question["tool_input"]["paths"].clone()), (json!("apply_patch"), json!(["/work/a.rs"])));
    p.say(json!({ "id": 51, "method": "item/fileChange/requestApproval", "params": { "itemId": "item-unseen" } })).await;
    assert_eq!(p.heard().await["result"]["decision"], "decline", "a change whose paths the port never saw");
    p.say(json!({ "id": 52, "method": "item/permissions/requestApproval", "params": {} })).await;
    let refused = p.heard().await;
    assert_eq!((refused["id"].clone(), refused["error"].is_object()), (json!(52), true));
}

#[tokio::test]
async fn a_prompt_starts_a_turn_on_the_thread_a_second_is_busy_a_steer_joins_it_and_a_stop_interrupts_it() {
    let (mut p, _) = played().await;
    assert_eq!(p.running.stop().await, Interrupt::NothingRunning);
    let Played { running, sent, says, .. } = &mut p;
    let (delivered, started) = futures::join!(running.deliver(Delivery::prompt("go")), answer(sent, says, json!({ "turn": { "id": "turn-1" } })));
    delivered.unwrap();
    assert_eq!((started["method"].clone(), started["params"]["threadId"].clone()), (json!("turn/start"), json!("thread-1")));
    assert_eq!((started["params"]["input"][0]["text"].clone(), started["params"]["effort"].clone()), (json!("go"), json!("high")));
    assert_eq!(running.deliver(Delivery::prompt("again")).await, Err(DeliveryFault::Busy));
    assert_eq!(running.deliver(Delivery { text: "later".to_owned(), mode: Mode::Queue }).await, Err(DeliveryFault::Unsupported(Mode::Queue)));
    let (steered, steer) = futures::join!(running.deliver(Delivery { text: "and this".to_owned(), mode: Mode::Steer }), answer(sent, says, json!({})));
    steered.unwrap();
    assert_eq!((steer["method"].clone(), steer["params"]["expectedTurnId"].clone()), (json!("turn/steer"), json!("turn-1")));
    let (stopped, interrupt) = futures::join!(running.stop(), answer(sent, says, json!({})));
    assert_eq!(stopped, Interrupt::Accepted);
    assert_eq!(interrupt["params"]["turnId"], "turn-1");
    p.say(json!({ "method": "turn/completed", "params": { "turn": { "id": "turn-1", "status": "interrupted" } } })).await;
    assert_eq!(p.running.events().skip(2).next().await, Some(ProgramEvent::TurnEnded));
    assert_eq!(p.running.stop().await, Interrupt::NothingRunning, "the turn Codex ended is no longer running");
    let Played { running, sent, says, .. } = &mut p;
    let (again, next) = futures::join!(running.deliver(Delivery::prompt("next")), answer(sent, says, json!({ "turn": { "id": "turn-2" } })));
    again.unwrap();
    assert_eq!(next["method"], "turn/start");
}

#[tokio::test]
async fn a_codex_whose_output_ends_has_exited_and_takes_nothing_more() {
    let (mut p, _) = played().await;
    p.says.close().await.unwrap();
    p.fake.processes.end(p.group, Exit::Code(3));
    let events: Vec<ProgramEvent> = p.running.events().take(3).collect().await;
    assert_eq!(events[2], ProgramEvent::Exited { code: Some(3) });
    assert_eq!(p.running.deliver(Delivery::prompt("hello?")).await, Err(DeliveryFault::Gone));
    assert_eq!(p.running.stop().await, Interrupt::NothingRunning);
}
