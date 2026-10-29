use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;

use futures::{FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{
    Credential, CredentialName, Delivery, DeliveryFault, Guidance, Hook, Interrupt, LaunchPlan, LaunchRefusal, Launched, McpServer, Mode, ModelId,
    ProgramEvent, ProgramName, ResumeToken, Route, Running, Skill, World,
};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream, Lines};

use crate::launch::{self, CONFIG_VARIABLE, PATIENCE_MS, Written};
use crate::live::{Live, Opening};

const SECRET: &str = "a-session-credential";

fn credential() -> BTreeMap<String, String> {
    BTreeMap::from([("TEND_SESSION_TOKEN".to_owned(), SECRET.to_owned())])
}

fn helper_hook(command: &str, args: &[&str]) -> Hook {
    Hook { command: PathBuf::from(command), args: args.iter().map(|arg| (*arg).to_owned()).collect(), env: credential() }
}

fn plan() -> LaunchPlan {
    LaunchPlan {
        cwd: PathBuf::from("/work"),
        guidance: Guidance::tend(),
        skills: vec![Skill { name: "review".to_owned(), body: "---\nname: review\n---\nRead it all.".to_owned() }],
        route: Route {
            program: ProgramName::parse("opencode").unwrap(),
            credential: Credential::Own,
            model: Some(ModelId::parse("anthropic:claude-sonnet").unwrap()),
            effort: None,
        },
        mcp: McpServer { command: PathBuf::from("/Applications/Tend.app/helper"), args: vec!["mcp".to_owned()], env: credential() },
        hook: Some(helper_hook("/Applications/Tend.app/helper", &["hook", "--socket", "/tmp/d.sock"])),
        resume: None,
    }
}

fn written() -> Written {
    Written {
        plugin: PathBuf::from("/work/.tend/opencode/tend.ts"),
        guidance: PathBuf::from("/work/.tend/opencode/tend.md"),
        skills: Some(PathBuf::from("/work/.tend/opencode/skills")),
    }
}

/// The config OpenCode layers over the person's own, as the launch's environment carries it.
fn layered() -> Value {
    let env = launch::env(&plan(), &written());
    let (_, config) = env.iter().find(|(key, _)| key == CONFIG_VARIABLE).unwrap();
    serde_json::from_str(config).unwrap()
}

/// Tend's plugin written for `hook`, loaded the way OpenCode loads it with one tool call sent
/// through it: the plugins and hooks it set, and whether it rejected the call.
struct Drove {
    plugins: Value,
    hooks: Value,
    verdict: Value,
}

fn drive(hook: &Hook, tool: &str, args: Value) -> Drove {
    let folder = tempfile::tempdir().unwrap();
    let plugin = folder.path().join("tend.ts");
    std::fs::write(&plugin, launch::plugin(hook)).unwrap();
    let driver = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/drive-plugin.ts");
    let ran = Command::new("bun")
        .arg(driver)
        .arg(&plugin)
        .arg(tool)
        .arg(args.to_string())
        .current_dir(folder.path())
        .output()
        .expect("bun is not on PATH; run through `mise exec --`");
    assert!(ran.status.success(), "{}", String::from_utf8_lossy(&ran.stderr));
    let said: Value = serde_json::from_slice(&ran.stdout).unwrap();
    Drove { plugins: said["plugins"].clone(), hooks: said["hooks"].clone(), verdict: said["verdict"].clone() }
}

fn rejected_because(drove: &Drove) -> String {
    drove.verdict["rejected"].as_str().unwrap_or_else(|| panic!("the call ran: {}", drove.verdict)).to_owned()
}

// traces: P4 keep "OpenCode's commands are held by a small plugin the launch names by absolute path in OPENCODE_CONFIG_CONTENT: tool.execute.before runs the helper's hook job and rejects on a refusal, on any failure and on its own timer, since OpenCode waits on it without one; the program's own setup is never written (spike 7)."
// traces: P4 not "a command that runs when a blocking hook gets no answer"
#[test]
fn the_plugin_rejects_a_command_the_gate_refuses_denies_or_cannot_be_asked_about() {
    assert_eq!(layered()["plugin"], json!(["/work/.tend/opencode/tend.ts"]), "named by absolute path in the layered config");
    let refused = drive(&helper_hook("/bin/sh", &["-c", "cat >/dev/null; echo 'no daemon answered' >&2; exit 2"]), "bash", json!({ "command": "rm -rf /" }));
    assert!(rejected_because(&refused).contains("no daemon answered"));
    let deny = r#"{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"not in this repo"}}"#;
    let denied = drive(&helper_hook("/bin/sh", &["-c", &format!("cat >/dev/null; printf '%s' '{deny}'")]), "bash", json!({ "command": "ls" }));
    assert!(rejected_because(&denied).contains("not in this repo"));
    let missing = drive(&helper_hook("/nowhere/tend-helper", &["hook"]), "bash", json!({ "command": "ls" }));
    assert!(rejected_because(&missing).contains("could not be asked"));
    let garbled = drive(&helper_hook("/bin/sh", &["-c", "cat >/dev/null; echo 'all good, probably'"]), "edit", json!({ "filePath": "a" }));
    rejected_because(&garbled);
}

#[test]
fn the_plugin_lets_a_command_run_when_the_gate_allows_it_asking_with_the_door_opencode_and_the_call() {
    let asked = tempfile::tempdir().unwrap();
    let question = asked.path().join("question.json");
    let script = format!("cat > '{}'; echo \"$0\" > '{}.door'", question.display(), question.display());
    let allowed = drive(&helper_hook("/bin/sh", &["-c", &script]), "bash", json!({ "command": "ls" }));
    assert_eq!(allowed.verdict, Value::Null);
    let sent: Value = serde_json::from_str(&std::fs::read_to_string(&question).unwrap()).unwrap();
    assert_eq!((sent["tool_name"].clone(), sent["tool_input"]["command"].clone()), (json!("bash"), json!("ls")));
    assert_eq!(std::fs::read_to_string(question.with_extension("json.door")).unwrap().trim(), "opencode");
}

// The plugin's timer cannot be run here without the real clock; OpenCode, which reads this source,
// is a program these tests cannot run. The pin is the wait its hook is given and what ends it.
#[test]
fn the_plugin_rejects_on_its_own_timer_after_the_helpers_own_patience() {
    let source = launch::plugin(plan().hook.as_ref().unwrap());
    const { assert!(PATIENCE_MS > 140_000, "the helper must give up first and say why") };
    assert!(source.contains(&format!("const PATIENCE_MS = {PATIENCE_MS}")));
    let timer = &source[source.find("setTimeout").unwrap()..];
    assert!(timer.contains("child.kill(\"SIGKILL\")") && timer.contains("settle(\"the gate did not answer in time\")"), "{timer}");
}

// traces: P4 keep "The program's hook skips calls to Tend's own MCP tools (its matcher or add-on names them), since D3 already admits and judges those; nothing is judged twice (spike 7)."
#[test]
fn the_plugin_passes_over_tends_own_tools_and_holds_every_other() {
    let refuses_all = helper_hook("/bin/sh", &["-c", "cat >/dev/null; exit 2"]);
    assert_eq!(drive(&refuses_all, "tend_files_give", json!({ "path": "a" })).verdict, Value::Null);
    rejected_because(&drive(&refuses_all, "other_files_give", json!({})));
    rejected_because(&drive(&refuses_all, "webfetch", json!({ "url": "https://example.com" })));
}

// traces: P4 not "tools carried through a Pi extension (D/agents/pi-extension.ts) or any transport but stdio MCP"
#[test]
fn tends_tools_reach_opencode_only_as_the_helpers_stdio_server_whose_credential_is_never_written_or_an_argument() {
    let drove = drive(&helper_hook("/bin/sh", &["-c", "exit 0"]), "bash", json!({}));
    assert_eq!(drove.plugins, json!(["TendGate"]));
    assert_eq!(drove.hooks, json!(["tool.execute.before"]), "the plugin carries no tools or other hooks");
    let servers = launch::mcp_servers(&plan().mcp);
    assert_eq!(servers.as_array().unwrap().len(), 1);
    assert_eq!((servers[0]["name"].clone(), servers[0]["command"].clone()), (json!("tend"), json!("/Applications/Tend.app/helper")));
    assert_eq!(servers[0]["env"], json!([{ "name": "TEND_SESSION_TOKEN", "value": SECRET }]), "sent over OpenCode's standard input");
    assert!(layered().get("mcp").is_none());
    assert!(!launch::plugin(plan().hook.as_ref().unwrap()).contains(SECRET), "the plugin is a file on disk");
    assert!(!layered().to_string().contains(SECRET) && !launch::args().iter().any(|arg| arg.contains(SECRET)));
}

// traces: P4 not "KI-F: guidance only in MCP instructions"
#[tokio::test]
async fn every_guidance_item_reaches_opencodes_instructions_naming_where_the_tools_are() {
    let fake = World::fake();
    let written = crate::program(fake.world.clone()).prepare(&plan()).await.unwrap();
    assert_eq!(launch::config(&plan(), &written)["instructions"], json!(["/work/.tend/opencode/tend.md"]));
    let said = String::from_utf8(fake.world.files.read(&written.guidance).await.unwrap().to_vec()).unwrap();
    for item in Guidance::tend().items {
        assert!(said.contains(&item), "{item}");
    }
    assert!(said.contains("tend_"));
}

// traces: P4 not "any write into the program's own setup (scripts/link-carried-setup.sh)"
#[tokio::test]
async fn a_launch_writes_only_into_the_conversations_folder_and_layers_its_config_over_the_persons_own() {
    let fake = World::fake();
    let written = crate::program(fake.world.clone()).prepare(&plan()).await.unwrap();
    assert_eq!(fake.world.files.list(Path::new("/")).await.unwrap(), [PathBuf::from("/work")], "nothing is written outside the working folder");
    let skill = fake.world.files.read(&written.skills.clone().unwrap().join("review/SKILL.md")).await.unwrap();
    assert_eq!(skill.as_ref(), plan().skills[0].body.as_bytes());
    assert_eq!(layered()["skills"]["paths"], json!(["/work/.tend/opencode/skills"]));
    assert_eq!(layered()["model"], "anthropic:claude-sonnet");
    assert_eq!(launch::args(), ["acp"]);
}

#[test]
fn a_launch_without_a_hook_on_another_credential_or_from_a_relative_folder_is_refused_before_anything_runs() {
    assert!(matches!(launch::hook_of(&LaunchPlan { hook: None, ..plan() }), Err(LaunchRefusal::Invalid(_))));
    let mut tagged = plan();
    tagged.route.credential = Credential::Tag(CredentialName::parse("work").unwrap());
    assert!(matches!(launch::hook_of(&tagged), Err(LaunchRefusal::Invalid(_))));
    assert!(matches!(launch::hook_of(&LaunchPlan { cwd: PathBuf::from("work"), ..plan() }), Err(LaunchRefusal::Invalid(_))));
}

/// OpenCode over in-memory pipes, as a test plays it.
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

    async fn answer(&mut self, result: Value) -> Value {
        let asked = self.heard().await;
        self.say(json!({ "jsonrpc": "2.0", "id": asked["id"], "result": result })).await;
        asked
    }
}

fn launched() -> Launched {
    Launched { guidance: String::new(), tools_at: launch::TOOLS_AT.to_owned(), mcp: plan().mcp, hook: plan().hook }
}

/// Opens an OpenCode the test plays, its session `session-1`, and answers what the opening asked.
async fn opened(code: Option<i32>) -> (Live, Peer, Vec<Value>) {
    let (input, sent) = tokio::io::duplex(1 << 16);
    let (says, output) = tokio::io::duplex(1 << 16);
    let mut peer = Peer { sent: BufReader::new(sent).lines(), says };
    let opening =
        Opening { launched: ProgramEvent::Launched(launched()), cwd: "/work".to_owned(), mcp_servers: launch::mcp_servers(&plan().mcp), resume: None };
    let play = async { vec![peer.answer(json!({ "protocolVersion": 1 })).await, peer.answer(json!({ "sessionId": "session-1" })).await] };
    let (live, asked) = tokio::join!(Live::open(opening, input, output, async move { code }.boxed()), play);
    (live.unwrap(), peer, asked)
}

#[tokio::test]
async fn a_launch_opens_a_session_with_the_helper_as_its_server_and_names_it() {
    let (mut live, _peer, asked) = opened(Some(0)).await;
    assert_eq!((asked[0]["method"].clone(), asked[1]["method"].clone()), (json!("initialize"), json!("session/new")));
    assert_eq!(asked[1]["params"]["mcpServers"], launch::mcp_servers(&plan().mcp));
    let events: Vec<ProgramEvent> = live.events().take(2).collect().await;
    assert_eq!(events, [ProgramEvent::Launched(launched()), ProgramEvent::Resumable(ResumeToken("session-1".to_owned()))]);
}

#[tokio::test]
async fn a_prompt_starts_a_turn_that_its_answer_ends_while_a_second_is_busy_and_a_steer_unsupported() {
    let (mut live, mut peer, _) = opened(Some(0)).await;
    assert_eq!(live.stop().await, Interrupt::NothingRunning);
    live.deliver(Delivery::prompt("go")).await.unwrap();
    let prompt = peer.heard().await;
    assert_eq!((prompt["method"].clone(), prompt["params"]["sessionId"].clone()), (json!("session/prompt"), json!("session-1")));
    assert_eq!(live.deliver(Delivery::prompt("again")).await, Err(DeliveryFault::Busy));
    assert_eq!(live.deliver(Delivery { text: "and".to_owned(), mode: Mode::Steer }).await, Err(DeliveryFault::Unsupported(Mode::Steer)));
    assert_eq!(live.stop().await, Interrupt::Accepted);
    assert_eq!(peer.heard().await["method"], "session/cancel");
    peer.say(json!({ "jsonrpc": "2.0", "id": prompt["id"], "result": { "stopReason": "cancelled" } })).await;
    let turn: Vec<ProgramEvent> = live.events().skip(2).take(2).collect().await;
    assert_eq!(turn, [ProgramEvent::TurnStarted, ProgramEvent::TurnEnded]);
    live.deliver(Delivery::prompt("next")).await.unwrap();
    let next = peer.heard().await;
    peer.say(json!({ "jsonrpc": "2.0", "id": next["id"], "error": { "code": -32000, "message": "no model" } })).await;
    assert_eq!(live.events().take(2).collect::<Vec<_>>().await, [ProgramEvent::TurnStarted, ProgramEvent::TurnEnded], "a refused prompt ends its turn");
}

#[tokio::test]
async fn every_ask_opencode_makes_is_refused_while_no_gate_answers_it() {
    let (_live, mut peer, _) = opened(Some(0)).await;
    peer.say(json!({ "jsonrpc": "2.0", "id": 40, "method": "session/request_permission", "params": { "sessionId": "session-1", "options": [] } })).await;
    assert_eq!(peer.heard().await["result"]["outcome"]["outcome"], "cancelled");
    peer.say(json!({ "jsonrpc": "2.0", "id": 41, "method": "fs/read_text_file", "params": {} })).await;
    let refused = peer.heard().await;
    assert_eq!((refused["id"].clone(), refused["error"].is_object()), (json!(41), true));
}

#[tokio::test]
async fn an_opencode_whose_output_ends_has_exited_and_takes_nothing_more() {
    let (mut live, mut peer, _) = opened(Some(3)).await;
    peer.says.shutdown().await.unwrap();
    drop(peer.says);
    let events: Vec<ProgramEvent> = live.events().take(3).collect().await;
    assert_eq!(events[2], ProgramEvent::Exited { code: Some(3) });
    assert_eq!(live.deliver(Delivery::prompt("hello?")).await, Err(DeliveryFault::Gone));
    assert_eq!(live.stop().await, Interrupt::NothingRunning);
}
