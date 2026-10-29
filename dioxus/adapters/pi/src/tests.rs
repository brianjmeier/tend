use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;

use futures::{FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{
    Credential, CredentialName, Delivery, DeliveryFault, Guidance, Hook, Interrupt, LaunchPlan, LaunchRefusal, Launched, McpServer, Mode, ModelId,
    ModelRefusal, ProgramEvent, ProgramName, Resume, ResumeToken, Route, Running, Skill, WindowName, World,
};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::launch::{self, PATIENCE_MS, TAG_VARIABLE};
use crate::live::Live;
use crate::translate::refusal_of;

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
            program: ProgramName::parse("pi").unwrap(),
            credential: Credential::Tag(CredentialName::parse("work").unwrap()),
            model: Some(ModelId::parse("anthropic:claude-sonnet").unwrap()),
            effort: Some(tend_programs::Effort::parse("high").unwrap()),
        },
        mcp: McpServer { command: PathBuf::from("/Applications/Tend.app/helper"), args: vec!["mcp".to_owned()], env: credential() },
        hook: Some(helper_hook("/Applications/Tend.app/helper", &["hook", "--socket", "/tmp/d.sock"])),
        resume: None,
    }
}

fn spent() -> ModelRefusal {
    ModelRefusal::Spent { window: WindowName::parse("budget").unwrap(), resets: None }
}

// traces: P1 keep "LiteLLM's budget 429 decodes as a spent window, any other 429 as rate_limited, a 401 or an expired key as signed_out (d711ea5a8, UPK-202)"
#[test]
fn litellms_budget_429_is_a_spent_window_any_other_429_a_rate_limit_and_a_401_or_an_expired_key_a_sign_out() {
    let budget = r#"429 {"error":{"message":"ExceededBudget: User=brian over budget","type":"budget_exceeded"}}"#;
    assert_eq!(refusal_of(budget), Some(spent()));
    assert_eq!(refusal_of("429 Budget has been exceeded! Current cost: 51.2, Max budget: 50.0"), Some(spent()));
    assert_eq!(refusal_of("429 Too many requests, slow down"), Some(ModelRefusal::RateLimited { resets: None }));
    assert_eq!(refusal_of("401 Invalid proxy server token passed"), Some(ModelRefusal::SignedOut));
    assert_eq!(refusal_of("Your authentication token has expired. Please sign in again."), Some(ModelRefusal::SignedOut));
    assert_eq!(refusal_of("upstream said: finish_reason: content_filter"), Some(ModelRefusal::ContentRefused));
    assert_eq!(refusal_of("4290 is not a status"), None);
    assert_eq!(refusal_of("500 Internal server error mentioning 429"), None);
}

/// Tend's add-on written for `hook`, loaded the way Pi loads it with one tool call sent through
/// it: what it registered, the handlers it set, and what it answered.
struct Drove {
    servers: Value,
    handles: Value,
    verdict: Value,
}

fn drive(hook: &Hook, tool: &str, input: Value) -> Drove {
    let folder = tempfile::tempdir().unwrap();
    let add_on = folder.path().join("tend.ts");
    std::fs::write(&add_on, launch::add_on(&plan().mcp, hook)).unwrap();
    let driver = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/drive-add-on.ts");
    let ran = Command::new("bun")
        .arg(driver)
        .arg(&add_on)
        .arg(tool)
        .arg(input.to_string())
        .env("TEND_SESSION_TOKEN", SECRET)
        .current_dir(folder.path())
        .output()
        .expect("bun is not on PATH; run through `mise exec --`");
    assert!(ran.status.success(), "{}", String::from_utf8_lossy(&ran.stderr));
    let said: Value = serde_json::from_slice(&ran.stdout).unwrap();
    Drove { servers: said["servers"].clone(), handles: said["handles"].clone(), verdict: said["verdict"].clone() }
}

fn blocked_because(drove: &Drove) -> String {
    assert_eq!(drove.verdict["block"], true, "the call ran: {}", drove.verdict);
    drove.verdict["reason"].as_str().unwrap().to_owned()
}

// traces: P1 keep "Pi's commands are held by a small Pi extension the launch loads by absolute path: on every tool_call it runs the helper's hook job and throws on a refusal, on any failure and on its own timer, since Pi waits on a handler without one. The extension carries no tools (spike 7)."
// traces: P1 not "a command that runs when a blocking hook gets no answer"
#[test]
fn the_add_on_blocks_a_command_the_gate_refuses_denies_or_cannot_be_asked_about() {
    let refused = drive(&helper_hook("/bin/sh", &["-c", "cat >/dev/null; echo 'no daemon answered' >&2; exit 2"]), "bash", json!({ "command": "rm -rf /" }));
    assert!(blocked_because(&refused).contains("no daemon answered"));
    let deny = r#"{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"not in this repo"}}"#;
    let denied = drive(&helper_hook("/bin/sh", &["-c", &format!("cat >/dev/null; printf '%s' '{deny}'")]), "bash", json!({ "command": "ls" }));
    assert!(blocked_because(&denied).contains("not in this repo"));
    let missing = drive(&helper_hook("/nowhere/tend-helper", &["hook"]), "bash", json!({ "command": "ls" }));
    assert!(blocked_because(&missing).contains("could not be asked"));
    let garbled = drive(&helper_hook("/bin/sh", &["-c", "cat >/dev/null; echo 'all good, probably'"]), "write", json!({ "path": "a" }));
    blocked_because(&garbled);
}

#[test]
fn the_add_on_lets_a_command_run_when_the_gate_allows_it_asking_with_the_door_pi_and_the_call() {
    let asked = tempfile::tempdir().unwrap();
    let question = asked.path().join("question.json");
    let script = format!("cat > '{}'; echo \"$0\" > '{}.door'", question.display(), question.display());
    let allowed = drive(&helper_hook("/bin/sh", &["-c", &script]), "bash", json!({ "command": "ls" }));
    assert_eq!(allowed.verdict, Value::Null);
    let sent: Value = serde_json::from_str(&std::fs::read_to_string(&question).unwrap()).unwrap();
    assert_eq!((sent["tool_name"].clone(), sent["tool_input"]["command"].clone()), (json!("bash"), json!("ls")));
    assert_eq!(std::fs::read_to_string(question.with_extension("json.door")).unwrap().trim(), "pi");
}

// The add-on's timer cannot be run here without the real clock; Pi, which reads this source, is a
// program these tests cannot run. The pin is the wait Pi's handler is given and what ends it.
#[test]
fn the_add_on_blocks_on_its_own_timer_after_the_helpers_own_patience() {
    let source = launch::add_on(&plan().mcp, plan().hook.as_ref().unwrap());
    const { assert!(PATIENCE_MS > 140_000, "the helper must give up first and say why") };
    assert!(source.contains(&format!("const PATIENCE_MS = {PATIENCE_MS}")));
    let timer = &source[source.find("setTimeout").unwrap()..];
    assert!(timer.contains("child.kill(\"SIGKILL\")") && timer.contains("settle(\"the gate did not answer in time\")"), "{timer}");
}

// traces: P1 keep "The program's hook skips calls to Tend's own MCP tools (its matcher or add-on names them), since D3 already admits and judges those; nothing is judged twice (spike 7)."
#[test]
fn the_add_on_passes_over_tends_own_tools_and_holds_every_other() {
    let refuses_all = helper_hook("/bin/sh", &["-c", "cat >/dev/null; exit 2"]);
    assert_eq!(drive(&refuses_all, "mcp__tend__files_give", json!({ "path": "a" })).verdict, Value::Null);
    blocked_because(&drive(&refuses_all, "mcp__other__files_give", json!({})));
    blocked_because(&drive(&refuses_all, "codemode", json!({ "script": "" })));
}

// traces: P1 not "tools carried through a Pi extension (D/agents/pi-extension.ts) or any transport but stdio MCP"
#[test]
fn tends_tools_reach_pi_only_as_the_helpers_stdio_server_whose_credential_is_never_written_or_an_argument() {
    let drove = drive(&helper_hook("/bin/sh", &["-c", "exit 0"]), "bash", json!({}));
    assert_eq!(drove.handles, json!(["tool_call"]), "the add-on carries no tools, commands or other handlers");
    let servers = drove.servers.as_object().unwrap();
    assert_eq!(servers.keys().collect::<Vec<_>>(), ["tend"]);
    let tend = &servers["tend"];
    assert_eq!((tend["command"].clone(), tend["args"].clone()), (json!("/Applications/Tend.app/helper"), json!(["mcp"])));
    assert_eq!(tend["exposure"], "direct", "the model sees Tend's tools as tools, not behind codemode");
    assert_eq!(tend["env"]["TEND_SESSION_TOKEN"], SECRET, "read from Pi's own environment");
    let source = launch::add_on(&plan().mcp, plan().hook.as_ref().unwrap());
    assert!(!source.contains(SECRET), "the add-on is a file on disk");
    let args = launch::args(&plan(), &prepared());
    assert!(!args.iter().any(|arg| arg.contains(SECRET)), "ps shows arguments to every user");
    assert!(launch::env(&plan()).contains(&("TEND_SESSION_TOKEN".to_owned(), SECRET.to_owned())));
}

fn prepared() -> launch::Prepared {
    launch::Prepared {
        extension: PathBuf::from("/work/.tend/pi/tend.ts"),
        skills: vec![PathBuf::from("/work/.tend/pi/skills/review")],
        session: "id-1".to_owned(),
    }
}

fn flag<'a>(args: &'a [String], name: &str) -> Vec<&'a str> {
    args.windows(2).filter(|pair| pair[0] == name).map(|pair| pair[1].as_str()).collect()
}

// traces: P1 not "KI-F: guidance only in MCP instructions"
#[test]
fn every_guidance_item_reaches_the_system_prompt_naming_where_the_tools_are() {
    let args = launch::args(&plan(), &prepared());
    let prompt = flag(&args, "--append-system-prompt");
    for item in Guidance::tend().items {
        assert!(prompt[0].contains(&item), "{item}");
    }
    assert!(prompt[0].contains("mcp__tend__"));
}

#[test]
fn a_launch_runs_pi_over_rpc_on_its_route_loading_the_add_on_by_absolute_path() {
    let args = launch::args(&plan(), &prepared());
    assert_eq!(flag(&args, "--mode"), ["rpc"]);
    assert_eq!(flag(&args, "--extension"), ["/work/.tend/pi/tend.ts"]);
    assert_eq!(flag(&args, "--skill"), ["/work/.tend/pi/skills/review"]);
    assert_eq!((flag(&args, "--model"), flag(&args, "--thinking")), (vec!["anthropic:claude-sonnet"], vec!["high"]));
    assert_eq!(flag(&args, "--session-id"), ["id-1"]);
    assert!(launch::env(&plan()).contains(&(TAG_VARIABLE.to_owned(), "work".to_owned())));
    let forked = LaunchPlan { resume: Some(Resume::Fork(ResumeToken("earlier".to_owned()))), ..plan() };
    assert_eq!((flag(&launch::args(&forked, &prepared()), "--fork"), flag(&args, "--fork")), (vec!["earlier"], vec![]));
}

#[test]
fn a_launch_without_a_hook_on_a_home_or_from_a_relative_folder_is_refused_before_anything_runs() {
    assert!(matches!(launch::hook_of(&LaunchPlan { hook: None, ..plan() }), Err(LaunchRefusal::Invalid(_))));
    let mut home = plan();
    home.route.credential = Credential::Home(CredentialName::parse("work").unwrap());
    assert!(matches!(launch::hook_of(&home), Err(LaunchRefusal::Invalid(_))));
    assert!(matches!(launch::hook_of(&LaunchPlan { cwd: PathBuf::from("work"), ..plan() }), Err(LaunchRefusal::Invalid(_))));
}

// traces: P1 not "any write into the program's own setup (scripts/link-carried-setup.sh)"
#[tokio::test]
async fn a_launch_writes_only_into_the_conversations_folder_and_names_a_session_it_resumes() {
    let fake = World::fake();
    let pi = crate::program(fake.world.clone());
    let prepared = pi.prepare(&plan()).await.unwrap();
    assert_eq!(fake.world.files.list(Path::new("/")).await.unwrap(), [PathBuf::from("/work")], "nothing is written outside the working folder");
    assert!(prepared.extension.starts_with("/work/.tend/pi") && prepared.skills.iter().all(|skill| skill.starts_with("/work/.tend/pi")));
    let skill = fake.world.files.read(&prepared.skills[0].join("SKILL.md")).await.unwrap();
    assert_eq!(skill.as_ref(), plan().skills[0].body.as_bytes());
    let resumed = pi.prepare(&LaunchPlan { resume: Some(Resume::Continue(ResumeToken("earlier".to_owned()))), ..plan() }).await.unwrap();
    assert_eq!(resumed.session, "earlier");
    let forked = pi.prepare(&LaunchPlan { resume: Some(Resume::Fork(ResumeToken("earlier".to_owned()))), ..plan() }).await.unwrap();
    assert_ne!(forked.session, "earlier");
}

fn launched() -> Launched {
    Launched { guidance: String::new(), tools_at: launch::TOOLS_AT.to_owned(), mcp: plan().mcp, hook: plan().hook }
}

/// A running Pi over in-memory pipes: what it was sent, line by line, and where to write what it
/// says.
struct Piped {
    live: Live,
    sent: tokio::io::Lines<BufReader<tokio::io::DuplexStream>>,
    says: tokio::io::DuplexStream,
}

fn piped(code: Option<i32>) -> Piped {
    let (input, sent) = tokio::io::duplex(1 << 16);
    let (says, output) = tokio::io::duplex(1 << 16);
    let opening = vec![ProgramEvent::Launched(launched()), ProgramEvent::Resumable(ResumeToken("id-1".to_owned()))];
    let live = Live::start(opening, input, output, async move { code }.boxed());
    Piped { live, sent: BufReader::new(sent).lines(), says }
}

async fn next_sent(p: &mut Piped) -> Value {
    serde_json::from_str(&p.sent.next_line().await.unwrap().unwrap()).unwrap()
}

#[tokio::test]
async fn a_launch_names_its_session_first_and_a_prompt_mid_turn_is_busy_while_a_steer_or_follow_up_goes_to_the_turn() {
    let mut p = piped(Some(0));
    let opening: Vec<ProgramEvent> = p.live.events().take(2).collect().await;
    assert_eq!(opening, [ProgramEvent::Launched(launched()), ProgramEvent::Resumable(ResumeToken("id-1".to_owned()))]);
    assert_eq!(p.live.stop().await, Interrupt::NothingRunning);
    p.live.deliver(Delivery::prompt("go")).await.unwrap();
    assert_eq!(p.live.deliver(Delivery::prompt("again")).await, Err(DeliveryFault::Busy));
    assert_eq!(p.live.deliver(Delivery { text: "later".to_owned(), mode: Mode::Queue }).await, Err(DeliveryFault::Unsupported(Mode::Queue)));
    p.live.deliver(Delivery { text: "and this".to_owned(), mode: Mode::Steer }).await.unwrap();
    p.live.deliver(Delivery { text: "then".to_owned(), mode: Mode::FollowUp }).await.unwrap();
    let mut sent = Vec::new();
    for _ in 0..3 {
        let command = next_sent(&mut p).await;
        sent.push((command["type"].as_str().unwrap().to_owned(), command["message"].as_str().unwrap().to_owned()));
    }
    let expected = [("prompt", "go"), ("steer", "and this"), ("follow_up", "then")].map(|(kind, text)| (kind.to_owned(), text.to_owned()));
    assert_eq!(sent, expected);
    assert_eq!(p.live.stop().await, Interrupt::Accepted);
    assert_eq!(next_sent(&mut p).await["type"], "abort");
}

#[tokio::test]
async fn a_program_whose_output_ends_has_exited_and_takes_nothing_more() {
    let mut p = piped(Some(3));
    p.says.shutdown().await.unwrap();
    drop(p.says);
    let events: Vec<ProgramEvent> = p.live.events().take(3).collect().await;
    assert_eq!(events[2], ProgramEvent::Exited { code: Some(3) });
    assert_eq!(p.live.deliver(Delivery::prompt("hello?")).await, Err(DeliveryFault::Gone));
    assert_eq!(p.live.stop().await, Interrupt::NothingRunning);
}
