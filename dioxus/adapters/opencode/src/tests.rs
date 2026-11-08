use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;

use futures::io::{BufReader, Lines};
use futures::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{
    Credential, CredentialName, Delivery, DeliveryFault, Guidance, Hook, Interrupt, LaunchPlan, LaunchRefusal, Launched, McpServer, Mode, ModelId, Program,
    ProgramEvent, ProgramName, ResumeToken, Route, Running, Skill, SkillName, World,
};
use tend_world::{Exit, FakeWorld, GroupId, PipedProgram, Script};

use crate::launch::{self, CONFIG_VARIABLE, PATIENCE_MS, Written};

const SECRET: &str = "a-session-credential";

/// Tend's server's name as one launch draws it.
const SERVER: &str = "tend_0123456789abcdef";

fn credential() -> BTreeMap<String, String> {
    BTreeMap::from([("TEND_SESSION_TOKEN".to_owned(), SECRET.to_owned())])
}

fn helper_hook(command: &str, args: &[&str]) -> Hook {
    Hook { command: PathBuf::from(command), args: args.iter().map(|arg| (*arg).to_owned()).collect(), env: credential() }
}

fn plan() -> LaunchPlan {
    LaunchPlan {
        declared: Default::default(),
        cwd: PathBuf::from("/work"),
        folder: PathBuf::from("/conversation"),
        guidance: Guidance::tend(),
        skills: vec![Skill { name: SkillName::from_static("review"), body: "---\nname: review\n---\nRead it all.".to_owned() }],
        route: Route {
            program: ProgramName::parse("opencode").unwrap(),
            credential: Credential::Own,
            model: Some(ModelId::parse("anthropic/claude-sonnet").unwrap()),
            effort: None,
        },
        mcp: McpServer { command: PathBuf::from("/Applications/Tend.app/helper"), args: vec!["mcp".to_owned()], env: credential() },
        hook: Some(helper_hook("/Applications/Tend.app/helper", &["hook", "--socket", "/tmp/d.sock"])),
        resume: None,
    }
}

fn written() -> Written {
    Written {
        plugin: PathBuf::from("/conversation/opencode/tend.ts"),
        guidance: PathBuf::from("/conversation/opencode/tend.md"),
        skills: Some(PathBuf::from("/conversation/opencode/skills")),
    }
}

/// The config OpenCode layers over the person's own, as the launch's environment carries it.
fn layered() -> Value {
    let env = launch::env(&plan(), &launch::config(&plan(), &written(), None).unwrap());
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
    drive_source(&launch::plugin(hook, SERVER), tool, args)
}

/// `source` loaded as OpenCode loads a plugin, with one tool call sent through it.
fn drive_source(source: &str, tool: &str, args: Value) -> Drove {
    let folder = tempfile::tempdir().unwrap();
    let plugin = folder.path().join("tend.ts");
    std::fs::write(&plugin, source).unwrap();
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
    assert_eq!(layered()["plugin"], json!(["/conversation/opencode/tend.ts"]), "named by absolute path in the layered config");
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
    let source = launch::plugin(plan().hook.as_ref().unwrap(), SERVER);
    const { assert!(PATIENCE_MS > 140_000, "the helper must give up first and say why") };
    assert!(source.contains(&format!("const PATIENCE_MS = {PATIENCE_MS}")));
    let timer = &source[source.find("setTimeout").unwrap()..];
    assert!(timer.contains("child.kill(\"SIGKILL\")") && timer.contains("settle(\"the gate did not answer in time\")"), "{timer}");
}

// traces: P4 keep "The program's hook skips calls to Tend's own MCP tools (its matcher or add-on names them), since D3 already admits and judges those; nothing is judged twice (spike 7)."
#[test]
fn the_plugin_passes_over_tends_own_tools_and_holds_every_other() {
    let refuses_all = helper_hook("/bin/sh", &["-c", "cat >/dev/null; exit 2"]);
    assert_eq!(drive(&refuses_all, &format!("{SERVER}_files_give"), json!({ "path": "a" })).verdict, Value::Null);
    rejected_because(&drive(&refuses_all, "other_files_give", json!({})));
    rejected_because(&drive(&refuses_all, "webfetch", json!({ "url": "https://example.com" })));
}

// traces: P4 not "tools carried through a Pi extension (D/agents/pi-extension.ts) or any transport but stdio MCP"
#[test]
fn tends_tools_reach_opencode_only_as_the_helpers_stdio_server_whose_credential_is_never_written_or_an_argument() {
    let drove = drive(&helper_hook("/bin/sh", &["-c", "exit 0"]), "bash", json!({}));
    assert_eq!(drove.plugins, json!(["TendGate"]));
    assert_eq!(drove.hooks, json!(["tool.execute.before"]), "the plugin carries no tools or other hooks");
    let servers = launch::mcp_servers(&plan().mcp, SERVER);
    assert_eq!(servers.as_array().unwrap().len(), 1);
    assert_eq!((servers[0]["name"].clone(), servers[0]["command"].clone()), (json!(SERVER), json!("/Applications/Tend.app/helper")));
    assert_eq!(servers[0]["env"], json!([{ "name": "TEND_SESSION_TOKEN", "value": SECRET }]), "sent over OpenCode's standard input");
    assert!(layered().get("mcp").is_none());
    assert!(!launch::plugin(plan().hook.as_ref().unwrap(), SERVER).contains(SECRET), "the plugin is a file on disk");
    assert!(!layered().to_string().contains(SECRET) && !launch::args().iter().any(|arg| arg.contains(SECRET)));
}

// traces: P4 not "KI-F: guidance only in MCP instructions"
#[tokio::test]
async fn every_guidance_item_reaches_opencodes_instructions_naming_where_the_tools_are() {
    let fake = World::fake();
    let written = crate::program(fake.world.clone()).prepare(&plan(), SERVER).await.unwrap();
    assert_eq!(launch::config(&plan(), &written, None).unwrap()["instructions"], json!(["/conversation/opencode/tend.md"]));
    let said = String::from_utf8(fake.world.files.read(&written.guidance).await.unwrap().to_vec()).unwrap();
    for item in Guidance::tend().items {
        assert!(said.contains(&item), "{item}");
    }
    assert!(said.contains(&format!("{SERVER}_")));
}

// traces: P4 not "any write into the program's own setup (scripts/link-carried-setup.sh)"
#[tokio::test]
async fn a_launch_writes_only_into_the_conversations_folder_and_layers_its_config_over_the_persons_own() {
    let fake = World::fake();
    let written = crate::program(fake.world.clone()).prepare(&plan(), SERVER).await.unwrap();
    assert_eq!(fake.world.files.list(Path::new("/")).await.unwrap(), [PathBuf::from("/conversation")], "nothing is written outside the conversation's folder");
    let skill = fake.world.files.read(&written.skills.clone().unwrap().join("review/SKILL.md")).await.unwrap();
    assert_eq!(skill.as_ref(), plan().skills[0].body.as_bytes());
    assert_eq!(layered()["skills"]["paths"], json!(["/conversation/opencode/skills"]));
    assert_eq!(layered()["model"], "anthropic/claude-sonnet");
    assert_eq!(launch::args(), ["acp"]);
}

#[test]
fn a_config_the_daemons_environment_already_layers_is_kept_with_tends_after_it() {
    let theirs = json!({ "plugin": ["/theirs.ts"], "instructions": ["/theirs.md"], "skills": { "paths": ["/their-skills"] }, "theme": "dark" });
    let layered = launch::config(&plan(), &written(), Some(&theirs.to_string())).unwrap();
    assert_eq!(layered["plugin"], json!(["/theirs.ts", "/conversation/opencode/tend.ts"]));
    assert_eq!(layered["instructions"], json!(["/theirs.md", "/conversation/opencode/tend.md"]));
    assert_eq!(layered["skills"]["paths"], json!(["/their-skills", "/conversation/opencode/skills"]));
    assert_eq!(layered["theme"], "dark");
    assert!(matches!(launch::config(&plan(), &written(), Some("not json")), Err(LaunchRefusal::Invalid(_))));
}

#[test]
fn a_launch_without_a_hook_on_another_credential_or_into_a_relative_folder_is_refused_before_anything_runs() {
    assert!(matches!(launch::hook_of(&LaunchPlan { hook: None, ..plan() }), Err(LaunchRefusal::Invalid(_))));
    let mut tagged = plan();
    tagged.route.credential = Credential::Tag(CredentialName::parse("work").unwrap());
    assert!(matches!(launch::hook_of(&tagged), Err(LaunchRefusal::Invalid(_))));
    assert!(matches!(launch::hook_of(&LaunchPlan { folder: PathBuf::from("conversation"), ..plan() }), Err(LaunchRefusal::Invalid(_))));
}

fn skill(name: &'static str) -> Skill {
    Skill { name: SkillName::from_static(name), body: format!("---\nname: {name}\n---\n") }
}

// traces: P4 keep "A skill's name is a SkillName (one lowercase path segment, never .. or absolute)"
#[tokio::test]
async fn each_skill_is_written_one_folder_deep_under_its_name_and_no_name_outside_one_lowercase_segment_reaches_a_plan() {
    for name in ["../escape", "/etc", "a/b", "..", ".hidden", "Review", ""] {
        assert!(SkillName::parse(name).is_err(), "{name:?} never becomes a skill a plan carries");
    }
    let fake = World::fake();
    let written = crate::program(fake.world.clone()).prepare(&LaunchPlan { skills: vec![skill("review"), skill("a.b_c-2")], ..plan() }, SERVER).await.unwrap();
    let skills = Path::new("/conversation/opencode/skills");
    assert_eq!(written.skills.as_deref(), Some(skills));
    assert_eq!(fake.world.files.list(skills).await.unwrap(), [skills.join("a.b_c-2"), skills.join("review")]);
}

// traces: P4 keep "Whatever a launch writes for the program (plugin, extension, skills, config) goes to a folder Tend owns under its data directory, one per conversation, cleared before it is written"
#[tokio::test]
async fn a_launch_clears_the_conversations_folder_before_writing_and_refuses_one_that_overlaps_the_working_folder() {
    let fake = World::fake();
    let stale = Path::new("/conversation/opencode/skills/stale/SKILL.md");
    fake.world.files.write_atomic(stale, tend_world::Bytes::from("left by an earlier launch")).await.unwrap();
    crate::program(fake.world.clone()).prepare(&plan(), SERVER).await.unwrap();
    assert!(fake.world.files.read(stale).await.is_err(), "the folder was cleared before the launch wrote");
    assert!(fake.world.files.read(Path::new("/conversation/opencode/tend.ts")).await.is_ok());

    for (cwd, folder) in [("/work", "/work/.tend"), ("/work", "/"), ("/work", "conversation"), ("/work", "/data/../work")] {
        let fake = World::fake();
        fake.processes.script("opencode", Script::Runs);
        let overlapping = LaunchPlan { cwd: PathBuf::from(cwd), folder: PathBuf::from(folder), ..plan() };
        let refused = crate::program(fake.world.clone()).launch(overlapping).await.err();
        assert!(matches!(refused, Some(LaunchRefusal::Invalid(_))), "{folder}: {refused:?}");
        assert!(fake.processes.ran().is_empty(), "{folder}: refused before anything ran");
    }
}

type Sent = Lines<BufReader<Box<dyn AsyncRead + Send + Unpin>>>;

/// OpenCode launched on a fake world, as a test plays it: its running half, the lines it was sent,
/// where it says what it says, and its group.
struct Played {
    fake: FakeWorld,
    running: Box<dyn Running>,
    sent: Sent,
    says: Box<dyn AsyncWrite + Send + Unpin>,
    group: GroupId,
}

async fn heard(sent: &mut Sent) -> Value {
    serde_json::from_str(&sent.next().await.unwrap().unwrap()).unwrap()
}

async fn say(says: &mut Box<dyn AsyncWrite + Send + Unpin>, frame: Value) {
    says.write_all(format!("{frame}\n").as_bytes()).await.unwrap();
}

async fn answer(sent: &mut Sent, says: &mut Box<dyn AsyncWrite + Send + Unpin>, result: Value) -> Value {
    let asked = heard(sent).await;
    say(says, json!({ "jsonrpc": "2.0", "id": asked["id"], "result": result })).await;
    asked
}

/// Launches an OpenCode the test plays, its session `session-1`, and answers what the opening asked.
async fn played() -> (Played, Vec<Value>) {
    let fake = World::fake();
    fake.env.set("PATH", "/opt/bin:/usr/bin");
    fake.env.set("HTTPS_PROXY", "http://proxy.example:3128");
    fake.env.set(CONFIG_VARIABLE, r#"{"theme":"dark"}"#);
    fake.processes.script("opencode", Script::Runs);
    let taken = fake.processes.piped();
    let opencode = crate::program(fake.world.clone());
    let play = async {
        let PipedProgram { group, sent, mut says } = taken.await;
        let mut sent = BufReader::new(sent).lines();
        let asked =
            vec![answer(&mut sent, &mut says, json!({ "protocolVersion": 1 })).await, answer(&mut sent, &mut says, json!({ "sessionId": "session-1" })).await];
        (group, sent, says, asked)
    };
    let (running, (group, sent, says, asked)) = futures::join!(opencode.launch(plan()), play);
    (Played { fake, running: running.unwrap(), sent, says, group }, asked)
}

impl Played {
    async fn heard(&mut self) -> Value {
        heard(&mut self.sent).await
    }

    async fn say(&mut self, frame: Value) {
        say(&mut self.says, frame).await;
    }
}

fn launched(server: &str) -> Launched {
    let tools_at = launch::tools_at(server);
    Launched { guidance: plan().guidance.render(&tools_at), tools_at, mcp: plan().mcp, hook: plan().hook }
}

/// The name a played launch gave Tend's server, as `session/new` carried it.
fn server_of(asked: &[Value]) -> String {
    asked[1]["params"]["mcpServers"][0]["name"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn a_launch_opens_a_session_with_the_helper_as_its_server_and_names_it() {
    let (mut p, asked) = played().await;
    assert_eq!((asked[0]["method"].clone(), asked[1]["method"].clone()), (json!("initialize"), json!("session/new")));
    let server = server_of(&asked);
    assert_eq!((asked[1]["params"]["mcpServers"].clone(), asked[1]["params"]["cwd"].clone()), (launch::mcp_servers(&plan().mcp, &server), json!("/work")));
    let started = p.fake.processes.ran().pop().unwrap();
    assert_eq!((started.program.to_str(), started.args.clone(), started.cwd.to_str()), (Some("opencode"), vec!["acp".to_owned()], Some("/work")));
    assert!(started.env.contains(&("PATH".to_owned(), "/opt/bin:/usr/bin".to_owned())), "{:?}", started.env);
    assert!(started.env.contains(&("HTTPS_PROXY".to_owned(), "http://proxy.example:3128".to_owned())), "every variable passes on, as today's TS hands it");
    assert!(started.env.contains(&("TEND_SESSION_TOKEN".to_owned(), SECRET.to_owned())), "the plugin's hook inherits it");
    let (_, config) = started.env.iter().find(|(key, _)| key == CONFIG_VARIABLE).unwrap();
    let config: Value = serde_json::from_str(config).unwrap();
    assert_eq!(
        (config["theme"].clone(), config["plugin"].clone()),
        (json!("dark"), json!(["/conversation/opencode/tend.ts"])),
        "layered over the daemon's own"
    );
    let events: Vec<ProgramEvent> = p.running.events().take(2).collect().await;
    assert_eq!(events, [ProgramEvent::Launched(launched(&server)), ProgramEvent::Resumable(ResumeToken("session-1".to_owned()))]);
}

#[tokio::test]
async fn a_prompt_starts_a_turn_that_its_answer_ends_while_a_second_is_busy_and_a_steer_unsupported() {
    let (mut p, _) = played().await;
    assert_eq!(p.running.stop().await, Interrupt::NothingRunning);
    p.running.deliver(Delivery::prompt("go")).await.unwrap();
    let prompt = p.heard().await;
    assert_eq!((prompt["method"].clone(), prompt["params"]["sessionId"].clone()), (json!("session/prompt"), json!("session-1")));
    assert_eq!(p.running.deliver(Delivery::prompt("again")).await, Err(DeliveryFault::Busy));
    assert_eq!(
        p.running.deliver(Delivery { text: "and".to_owned(), mode: Mode::Steer, images: Vec::new() }).await,
        Err(DeliveryFault::Unsupported(Mode::Steer))
    );
    let Played { running, sent, says, .. } = &mut p;
    let cancelled = async {
        assert_eq!(heard(sent).await["method"], "session/cancel");
        say(says, json!({ "jsonrpc": "2.0", "id": prompt["id"], "result": { "stopReason": "cancelled" } })).await;
    };
    assert_eq!(futures::join!(running.stop(), cancelled).0, Interrupt::Accepted, "the cancelled turn acknowledges the stop");
    let turn: Vec<ProgramEvent> = p.running.events().skip(2).take(2).collect().await;
    assert_eq!(turn, [ProgramEvent::TurnStarted, ProgramEvent::TurnEnded]);
    p.running.deliver(Delivery::prompt("next")).await.unwrap();
    let next = p.heard().await;
    p.say(json!({ "jsonrpc": "2.0", "id": next["id"], "error": { "code": -32000, "message": "no model" } })).await;
    assert_eq!(p.running.events().take(2).collect::<Vec<_>>().await, [ProgramEvent::TurnStarted, ProgramEvent::TurnEnded], "a refused prompt ends its turn");
}

#[tokio::test]
async fn every_ask_opencode_makes_is_refused_since_the_plugin_already_held_the_call_on_the_gate() {
    let (mut p, _) = played().await;
    p.say(json!({ "jsonrpc": "2.0", "id": 40, "method": "session/request_permission", "params": { "sessionId": "session-1", "options": [] } })).await;
    assert_eq!(p.heard().await["result"]["outcome"]["outcome"], "cancelled");
    p.say(json!({ "jsonrpc": "2.0", "id": 41, "method": "fs/read_text_file", "params": {} })).await;
    let refused = p.heard().await;
    assert_eq!((refused["id"].clone(), refused["error"].is_object()), (json!(41), true));
}

#[tokio::test]
async fn a_stop_polled_once_and_dropped_has_still_sent_its_cancel() {
    let (mut p, _) = played().await;
    p.running.deliver(Delivery::prompt("go")).await.unwrap();
    p.heard().await;
    drop(futures::FutureExt::now_or_never(p.running.stop()));
    assert_eq!(p.heard().await["method"], "session/cancel");
}

#[tokio::test]
async fn an_opencode_whose_output_ends_has_exited_and_takes_nothing_more() {
    let (mut p, _) = played().await;
    p.says.close().await.unwrap();
    p.fake.processes.end(p.group, Exit::Code(3));
    let events: Vec<ProgramEvent> = p.running.events().take(3).collect().await;
    assert_eq!(events[2], ProgramEvent::Exited { code: Some(3) });
    assert_eq!(p.running.deliver(Delivery::prompt("hello?")).await, Err(DeliveryFault::Gone));
    assert_eq!(p.running.stop().await, Interrupt::NothingRunning);
}

// OpenCode, which runs the plugin, is a program these tests cannot run; Bun drives the plugin
// exactly as the launch wrote it.
// traces: P4 keep "The gate skips only Tend's own tools, named as P2 names them: each launch draws a random server name from the world (tend_ and at least 16 hex characters), hands it to session/new, and the plugin skips exactly that server's tools; every other tool, any other tend-named one included, is gated."
#[tokio::test]
async fn each_launch_draws_tends_server_name_and_the_plugin_skips_only_that_servers_tools() {
    let fake = World::fake();
    assert_ne!(launch::server(fake.world.random.as_ref()), launch::server(fake.world.random.as_ref()), "each launch draws its own name");
    let (mut p, asked) = played().await;
    let server = server_of(&asked);
    let token = server.strip_prefix("tend_").unwrap_or_else(|| panic!("{server} is not tend_ and a token"));
    assert!(token.len() >= 16 && token.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)), "{server}");
    let Some(ProgramEvent::Launched(told)) = p.running.events().next().await else { panic!("the launch did not say what it launched") };
    assert!(told.tools_at.contains(&format!("{server}_")), "the session is told its tools' names: {}", told.tools_at);

    let written = p.fake.world.files.read(Path::new("/conversation/opencode/tend.ts")).await.unwrap();
    assert_eq!(written.as_ref(), launch::plugin(plan().hook.as_ref().unwrap(), &server).as_bytes(), "the plugin skips this launch's server");
    let source = launch::plugin(&helper_hook("/bin/sh", &["-c", "cat >/dev/null; exit 2"]), &server);
    assert_eq!(drive_source(&source, &format!("{server}_files_give"), json!({})).verdict, Value::Null, "Tend's own tool is judged by D3, not again");
    for look_alike in ["tend_files_give", "tend_0123456789abcdef_files_give", "tend__files_give", &format!("{}_files_give", server.to_uppercase()), "webfetch"]
    {
        assert_ne!(look_alike, format!("{server}_files_give"));
        rejected_because(&drive_source(&source, look_alike, json!({})));
    }
    assert!(matches!(
        crate::translate::translate(&tool_call("tend_files_give")).pop(),
        Some(ProgramEvent::ItemOpened { kind: tend_programs::ItemKind::Command { .. }, .. })
    ));
    assert!(matches!(
        crate::translate::translate(&tool_call(&format!("{server}_files_give"))).pop(),
        Some(ProgramEvent::ItemOpened { kind: tend_programs::ItemKind::Tool { .. }, .. })
    ));
}

fn tool_call(title: &str) -> String {
    json!({ "jsonrpc": "2.0", "method": "session/update", "params": { "update": { "sessionUpdate": "tool_call", "toolCallId": "call-1", "title": title, "rawInput": {} } } }).to_string()
}

/// The servers a machine declares: one remote, one stdio.
fn declared() -> BTreeMap<String, tend_programs::Declared> {
    BTreeMap::from([
        ("caras".to_owned(), tend_programs::Declared::Remote { url: "https://mcp.caras.app/mcp".to_owned() }),
        ("notes".to_owned(), tend_programs::Declared::Stdio { command: "notes-mcp".to_owned(), args: vec!["--stdio".to_owned()] }),
    ])
}

#[test]
fn a_machines_declared_servers_reach_opencodes_layered_config_and_the_persons_own_server_of_a_name_stands() {
    let plan = LaunchPlan { declared: declared(), ..plan() };
    let theirs = serde_json::json!({ "mcp": { "notes": { "type": "local", "command": ["their-notes"] } } }).to_string();
    let config = launch::config(&plan, &written(), Some(&theirs)).unwrap();
    assert_eq!(config["mcp"]["caras"], json!({ "type": "remote", "url": "https://mcp.caras.app/mcp" }));
    assert_eq!(config["mcp"]["notes"], json!({ "type": "local", "command": ["their-notes"] }));
    let config = launch::config(&plan, &written(), None).unwrap();
    assert_eq!(config["mcp"]["notes"], json!({ "type": "local", "command": ["notes-mcp", "--stdio"] }));
}
