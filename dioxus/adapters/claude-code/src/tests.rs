use std::collections::BTreeMap;
use std::path::PathBuf;

use futures::{FutureExt, StreamExt};
use serde_json::Value;
use tend_programs::{
    Credential, CredentialName, Delivery, DeliveryFault, Guidance, Hook, Interrupt, LaunchPlan, LaunchRefusal, Launched, McpServer, Mode, ModelId,
    ProgramEvent, Route, Running,
};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::launch::{self, GATED_FROM};
use crate::live::Live;

fn credential() -> BTreeMap<String, String> {
    BTreeMap::from([("TEND_SESSION_TOKEN".to_owned(), "a-session-credential".to_owned())])
}

fn plan() -> LaunchPlan {
    LaunchPlan {
        cwd: PathBuf::from("/work"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: Route {
            program: tend_programs::ProgramName::parse("claude-code").unwrap(),
            credential: Credential::Own,
            model: Some(ModelId::parse("haiku").unwrap()),
            effort: None,
        },
        mcp: McpServer { command: PathBuf::from("/Applications/Tend.app/helper"), args: vec!["mcp".to_owned()], env: credential() },
        hook: Some(Hook {
            command: PathBuf::from("/Applications/Tend.app/helper"),
            args: vec!["hook".to_owned(), "--socket".to_owned(), "/tmp/d.sock".to_owned()],
            env: credential(),
        }),
        resume: None,
    }
}

/// The JSON a flag carries in a launch's arguments.
fn flag(args: &[String], name: &str) -> Value {
    let at = args.iter().position(|arg| arg == name).unwrap_or_else(|| panic!("no {name} in {args:?}"));
    serde_json::from_str(&args[at + 1]).unwrap()
}

fn the_hook(args: &[String]) -> Value {
    flag(args, "--settings")["hooks"]["PreToolUse"][0].clone()
}

// The launch's arguments are what Claude Code reads, a program these tests cannot run: each pin
// below is a field Claude Code acts on.
// traces: P2 keep "Claude Code is launched with its PreToolUse hook in exec form (command and args) and onFailure: \"block\", so a hook that times out or cannot start blocks the command"
// traces: P2 not "a hook wired as tend hook claude-code || exit 2 with a timeout, which lets the command run when Claude Code kills the hook (spike 7)"
// traces: P2 not "a command that runs when a blocking hook gets no answer"
#[test]
fn a_launch_holds_every_command_on_the_helpers_hook_in_exec_form_and_blocks_when_it_fails() {
    let args = launch::args(&plan(), None).unwrap();
    let command = &the_hook(&args)["hooks"][0];
    assert_eq!(command["command"], "/Applications/Tend.app/helper");
    assert_eq!(command["args"], serde_json::json!(["hook", "--socket", "/tmp/d.sock", "claude-code"]), "the helper's door is appended");
    assert_eq!(command["onFailure"], "block");
    assert!(command["timeout"].as_u64().unwrap() > 140, "Claude Code must not kill the hook before the helper's own patience runs out");
    assert!(!args.iter().any(|arg| arg.contains("|| exit")), "no shell wiring that lets a killed hook pass");
}

// traces: P2 keep "a gated launch on a Claude Code older than 2.1.295 is refused with the version it needs"
#[test]
fn a_claude_code_older_than_the_blocking_hook_is_refused_naming_the_version_it_needs() {
    assert_eq!(launch::gate("2.1.312 (Claude Code)\n"), Ok(()));
    assert_eq!(launch::gate("2.1.295 (Claude Code)\n"), Ok(()));
    match launch::gate("2.1.294 (Claude Code)\n") {
        Err(LaunchRefusal::Missing(words)) => assert!(words.contains("2.1.294") && words.contains(&GATED_FROM.to_string()), "{words}"),
        other => panic!("an old Claude Code was let launch gated: {other:?}"),
    }
    assert!(matches!(launch::gate("command not found"), Err(LaunchRefusal::Missing(_))));
}

// traces: P2 keep "The program's hook skips calls to Tend's own MCP tools (its matcher or add-on names them), since D3 already admits and judges those; nothing is judged twice (spike 7)"
#[test]
fn the_hook_passes_over_tends_own_tools_and_holds_every_other() {
    let args = launch::args(&plan(), None).unwrap();
    let matcher = the_hook(&args)["matcher"].as_str().unwrap().to_owned();
    assert_eq!(matcher, "^(?!mcp__tend__)", "Claude Code tests the matcher as a regular expression against the tool's name");
    let server = flag(&args, "--mcp-config");
    assert!(server["mcpServers"]["tend"].is_object(), "the matcher's prefix is the server's name: {server}");
}

// traces: P2 not "KI-F: guidance only in MCP instructions"
#[test]
fn every_guidance_item_reaches_the_system_prompt_naming_where_the_tools_are() {
    let args = launch::args(&plan(), None).unwrap();
    let at = args.iter().position(|arg| arg == "--append-system-prompt").unwrap();
    for item in Guidance::tend().items {
        assert!(args[at + 1].contains(&item), "{item}");
    }
    assert!(args[at + 1].contains("mcp__tend__"));
}

// traces: P2 not "tools carried through a Pi extension (D/agents/pi-extension.ts) or any transport but stdio MCP"
#[test]
fn tends_tools_reach_claude_code_only_as_the_helpers_stdio_server_whose_credential_never_rides_in_an_argument() {
    let args = launch::args(&plan(), None).unwrap();
    let servers = flag(&args, "--mcp-config");
    let tend = &servers["mcpServers"]["tend"];
    assert_eq!((tend["type"].as_str(), tend["command"].as_str()), (Some("stdio"), Some("/Applications/Tend.app/helper")));
    assert_eq!(servers["mcpServers"].as_object().unwrap().len(), 1);
    assert_eq!(tend["env"]["TEND_SESSION_TOKEN"], "${TEND_SESSION_TOKEN}");
    assert!(!args.iter().any(|arg| arg.contains("a-session-credential")), "ps shows arguments to every user");
    assert!(launch::env(&plan()).contains(&("TEND_SESSION_TOKEN".to_owned(), "a-session-credential".to_owned())));
}

// traces: P2 not "any write into the program's own setup (scripts/link-carried-setup.sh)"
#[test]
fn skills_go_into_a_plugin_the_launch_names_never_into_the_persons_setup() {
    let args = launch::args(&plan(), Some(&PathBuf::from("/work/.tend/claude-code"))).unwrap();
    assert_eq!(args.iter().skip_while(|arg| *arg != "--plugin-dir").nth(1).map(String::as_str), Some("/work/.tend/claude-code"));
    assert!(!args.iter().any(|arg| arg.contains(".claude/settings") || arg == "--setting-sources"));
}

#[test]
fn a_launch_without_a_hook_or_on_another_credential_is_refused_before_anything_runs() {
    let ungated = LaunchPlan { hook: None, ..plan() };
    assert!(matches!(launch::args(&ungated, None), Err(LaunchRefusal::Invalid(_))));
    let mut tagged = plan();
    tagged.route.credential = Credential::Tag(CredentialName::parse("work").unwrap());
    assert!(matches!(launch::args(&tagged, None), Err(LaunchRefusal::Invalid(_))));
}

fn launched() -> Launched {
    Launched { guidance: String::new(), tools_at: launch::TOOLS_AT.to_owned(), mcp: plan().mcp, hook: plan().hook }
}

/// A running Claude Code over in-memory pipes: what it was sent, line by line, and where to write
/// what it says.
struct Piped {
    live: Live,
    sent: tokio::io::Lines<BufReader<tokio::io::DuplexStream>>,
    says: tokio::io::DuplexStream,
}

fn piped(code: Option<i32>) -> Piped {
    let (input, sent) = tokio::io::duplex(1 << 16);
    let (says, output) = tokio::io::duplex(1 << 16);
    let live = Live::start(launched(), input, output, async move { code }.boxed());
    Piped { live, sent: BufReader::new(sent).lines(), says }
}

#[tokio::test]
async fn a_prompt_mid_turn_is_busy_and_a_queue_unsupported_while_a_steer_goes_into_the_turn() {
    let mut p = piped(Some(0));
    assert_eq!(p.live.events().next().await, Some(ProgramEvent::Launched(launched())));
    assert_eq!(p.live.stop().await, Interrupt::NothingRunning);
    p.live.deliver(Delivery::prompt("go")).await.unwrap();
    assert_eq!(p.live.deliver(Delivery::prompt("again")).await, Err(DeliveryFault::Busy));
    assert_eq!(p.live.deliver(Delivery { text: "later".to_owned(), mode: Mode::Queue }).await, Err(DeliveryFault::Unsupported(Mode::Queue)));
    assert_eq!(p.live.deliver(Delivery { text: "then".to_owned(), mode: Mode::FollowUp }).await, Err(DeliveryFault::Unsupported(Mode::FollowUp)));
    p.live.deliver(Delivery { text: "and this".to_owned(), mode: Mode::Steer }).await.unwrap();
    let words: Vec<Value> = [p.sent.next_line().await, p.sent.next_line().await].map(|line| serde_json::from_str(&line.unwrap().unwrap()).unwrap()).into();
    assert_eq!(words.iter().map(|said| said["message"]["content"][0]["text"].clone()).collect::<Vec<_>>(), ["go", "and this"]);
    assert_eq!(p.live.stop().await, Interrupt::Accepted);
    let interrupt: Value = serde_json::from_str(&p.sent.next_line().await.unwrap().unwrap()).unwrap();
    assert_eq!(interrupt["request"]["subtype"], "interrupt");
}

#[tokio::test]
async fn a_program_whose_output_ends_has_exited_and_takes_nothing_more() {
    let mut p = piped(Some(3));
    p.says.shutdown().await.unwrap();
    drop(p.says);
    let events: Vec<ProgramEvent> = p.live.events().take(2).collect().await;
    assert_eq!(events[1], ProgramEvent::Exited { code: Some(3) });
    assert_eq!(p.live.deliver(Delivery::prompt("hello?")).await, Err(DeliveryFault::Gone));
    assert_eq!(p.live.stop().await, Interrupt::NothingRunning);
}
