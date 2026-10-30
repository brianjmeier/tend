use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use futures::io::{BufReader, Lines};
use futures::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, StreamExt};
use serde_json::Value;
use tend_programs::{
    Credential, CredentialName, Delivery, DeliveryFault, Guidance, Hook, Interrupt, LaunchPlan, LaunchRefusal, McpServer, Mode, ModelId, Program, ProgramEvent,
    Route, Running, Skill, SkillName, World,
};
use tend_world::{Bytes, Exit, FakeWorld, GroupId, Output, PipedProgram, Script};

use crate::launch::{self, GATED_FROM};

fn credential() -> BTreeMap<String, String> {
    BTreeMap::from([("TEND_SESSION_TOKEN".to_owned(), "a-session-credential".to_owned())])
}

fn plan() -> LaunchPlan {
    LaunchPlan {
        cwd: PathBuf::from("/work"),
        folder: PathBuf::from("/conversation"),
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

#[test]
fn a_launch_without_a_hook_or_on_another_credential_is_refused_before_anything_runs() {
    let ungated = LaunchPlan { hook: None, ..plan() };
    assert!(matches!(launch::args(&ungated, None), Err(LaunchRefusal::Invalid(_))));
    let mut tagged = plan();
    tagged.route.credential = Credential::Tag(CredentialName::parse("work").unwrap());
    assert!(matches!(launch::args(&tagged, None), Err(LaunchRefusal::Invalid(_))));
}

const VERSION: &str = "2.1.312 (Claude Code)\n";

/// Claude Code launched on a fake world: its running half, the lines it was sent, where it says
/// what it says, and its group.
struct Played {
    fake: FakeWorld,
    running: Box<dyn Running>,
    sent: Lines<BufReader<Box<dyn AsyncRead + Send + Unpin>>>,
    says: Box<dyn AsyncWrite + Send + Unpin>,
    group: GroupId,
}

fn installed(version: &str) -> FakeWorld {
    let fake = World::fake();
    fake.env.set("PATH", "/opt/bin:/usr/bin");
    fake.env.set("HTTPS_PROXY", "http://proxy.example:3128");
    fake.env.set("TEND_SESSION_TOKEN", "the-daemons-own");
    fake.processes.script("claude", Script::Runs);
    let printed = Output { exit: Exit::Code(0), stdout: Bytes::from(version.to_owned()), stderr: Bytes::new() };
    fake.processes.script_args("claude", ["--version"], Script::Ends(printed));
    setup_names_tend(&fake, false);
    fake
}

/// What `claude mcp get tend` answers: whether Claude Code's own setup names a server `tend`.
fn setup_names_tend(fake: &FakeWorld, names: bool) {
    let said = match names {
        true => Output { exit: Exit::Code(0), stdout: Bytes::from("tend:\n  Scope: User config\n  Type: stdio\n"), stderr: Bytes::new() },
        false => Output { exit: Exit::Code(1), stdout: Bytes::new(), stderr: Bytes::from("No MCP server named \"tend\". Configured servers: github\n") },
    };
    fake.processes.script_args("claude", ["mcp", "get", "tend"], Script::Ends(said));
}

fn skill(name: &'static str) -> Skill {
    Skill { name: SkillName::from_static(name), body: format!("---\nname: {name}\n---\n") }
}

// traces: P2 keep "The hook skips only Tend's own server's tools; a launch where the program's setup already names another MCP server tend is refused"
#[tokio::test]
async fn a_claude_code_whose_own_setup_names_another_server_tend_is_refused_before_it_starts() {
    let fake = installed(VERSION);
    setup_names_tend(&fake, true);
    let refused = crate::program(fake.world.clone()).launch(plan()).await.err();
    assert!(matches!(&refused, Some(LaunchRefusal::Invalid(words)) if words.contains("`tend`")), "{refused:?}");
    let asked = fake.processes.ran().pop().unwrap();
    assert_eq!(
        (asked.args, asked.cwd),
        (vec!["mcp".to_owned(), "get".to_owned(), "tend".to_owned()], PathBuf::from("/work")),
        "asked in the working folder, which a project's own servers name"
    );
    assert!(fake.processes.live().is_empty(), "Claude Code never started");

    let silent = installed(VERSION);
    silent.processes.script_args(
        "claude",
        ["mcp", "get", "tend"],
        Script::Ends(Output { exit: Exit::Code(2), stdout: Bytes::new(), stderr: Bytes::from("config unreadable") }),
    );
    let refused = crate::program(silent.world.clone()).launch(plan()).await.err();
    assert!(
        matches!(&refused, Some(LaunchRefusal::Missing(words)) if words.contains("config unreadable")),
        "an answer that does not say is a refusal: {refused:?}"
    );
}

// traces: P2 keep "A skill's name is a SkillName (one lowercase path segment, never .. or absolute)"
#[tokio::test]
async fn each_skill_is_written_one_folder_deep_under_its_name_and_no_name_outside_one_lowercase_segment_reaches_a_plan() {
    for name in ["../escape", "/etc", "a/b", "..", ".hidden", "Review", ""] {
        assert!(SkillName::parse(name).is_err(), "{name:?} never becomes a skill a plan carries");
    }
    let fake = installed(VERSION);
    let _running = crate::program(fake.world.clone()).launch(LaunchPlan { skills: vec![skill("review"), skill("a.b_c-2")], ..plan() }).await.unwrap();
    let skills = Path::new("/conversation/claude-code/skills");
    assert_eq!(fake.world.files.list(skills).await.unwrap(), vec![skills.join("a.b_c-2"), skills.join("review")]);
    assert!(fake.world.files.read(&skills.join("a.b_c-2/SKILL.md")).await.is_ok());
}

// traces: P2 keep "Whatever a launch writes for the program (plugin, extension, skills, config) goes to a folder Tend owns under its data directory, one per conversation, cleared before it is written"
#[tokio::test]
async fn a_launch_clears_the_conversations_folder_before_writing_and_refuses_one_that_overlaps_the_working_folder() {
    let fake = installed(VERSION);
    let stale = Path::new("/conversation/claude-code/skills/stale/SKILL.md");
    fake.world.files.write_atomic(stale, Bytes::from("left by an earlier launch")).await.unwrap();
    let _running = crate::program(fake.world.clone()).launch(LaunchPlan { skills: vec![skill("review")], ..plan() }).await.unwrap();
    assert!(fake.world.files.read(stale).await.is_err(), "the folder was cleared before the launch wrote");
    assert!(fake.world.files.read(Path::new("/conversation/claude-code/skills/review/SKILL.md")).await.is_ok());

    for (cwd, folder) in [("/work", "/work/.tend"), ("/work", "/"), ("/work", "conversation"), ("/work", "/data/../work")] {
        let fake = installed(VERSION);
        let overlapping = LaunchPlan { cwd: PathBuf::from(cwd), folder: PathBuf::from(folder), ..plan() };
        let refused = crate::program(fake.world.clone()).launch(overlapping).await.err();
        assert!(matches!(refused, Some(LaunchRefusal::Invalid(_))), "{folder}: {refused:?}");
        assert!(fake.processes.ran().is_empty(), "{folder}: refused before anything ran");
    }
}

async fn played(plan: LaunchPlan) -> Played {
    let fake = installed(VERSION);
    let taken = fake.processes.piped();
    let running = crate::program(fake.world.clone()).launch(plan).await.unwrap();
    let PipedProgram { group, sent, says } = taken.await;
    Played { fake, running, sent: BufReader::new(sent).lines(), says, group }
}

async fn line(p: &mut Played) -> Value {
    serde_json::from_str(&p.sent.next().await.unwrap().unwrap()).unwrap()
}

#[tokio::test]
async fn a_launch_runs_claude_code_in_the_working_folder_on_the_daemons_whole_environment_with_the_plans_over_it() {
    let mut p = played(plan()).await;
    let started = p.fake.processes.ran().pop().unwrap();
    assert_eq!((started.program.to_str(), started.cwd.to_str()), (Some("claude"), Some("/work")));
    assert!(started.env.contains(&("PATH".to_owned(), "/opt/bin:/usr/bin".to_owned())), "{:?}", started.env);
    assert!(started.env.contains(&("HTTPS_PROXY".to_owned(), "http://proxy.example:3128".to_owned())), "every variable passes on, as today's TS hands it");
    let tokens: Vec<_> = started.env.iter().filter(|(key, _)| key == "TEND_SESSION_TOKEN").map(|(_, value)| value.as_str()).collect();
    assert_eq!(tokens, ["a-session-credential"], "the plan's own replaces the daemon's");
    assert!(matches!(p.running.events().next().await, Some(ProgramEvent::Launched(_))));
}

#[tokio::test]
async fn an_old_claude_code_is_refused_before_it_is_started() {
    let fake = installed("2.1.200 (Claude Code)\n");
    let refused = crate::program(fake.world.clone()).launch(plan()).await.err();
    assert!(matches!(&refused, Some(LaunchRefusal::Missing(words)) if words.contains("2.1.295")), "{refused:?}");
    assert_eq!(fake.processes.ran().len(), 1, "only `claude --version` ran");
}

// traces: P2 not "any write into the program's own setup (scripts/link-carried-setup.sh)"
#[tokio::test]
async fn skills_go_into_a_plugin_in_the_conversations_folder_and_nothing_into_the_working_folder() {
    let skill = skill("review");
    let p = played(LaunchPlan { skills: vec![skill], ..plan() }).await;
    let read = p.fake.world.files.read(&PathBuf::from("/conversation/claude-code/skills/review/SKILL.md")).await.unwrap();
    assert_eq!(read, Bytes::from("---\nname: review\n---\n"));
    assert!(p.fake.world.files.list(&PathBuf::from("/work")).await.is_err(), "the launch wrote into the person's worktree");
    let args = p.fake.processes.ran().pop().unwrap().args;
    assert_eq!(args.iter().skip_while(|arg| *arg != "--plugin-dir").nth(1).map(String::as_str), Some("/conversation/claude-code"));
    assert!(!args.iter().any(|arg| arg.contains(".claude/settings") || arg == "--setting-sources"));
}

#[tokio::test]
async fn a_prompt_mid_turn_is_busy_and_a_queue_unsupported_while_a_steer_goes_into_the_turn() {
    let mut p = played(plan()).await;
    assert!(matches!(p.running.events().next().await, Some(ProgramEvent::Launched(_))));
    assert_eq!(p.running.stop().await, Interrupt::NothingRunning);
    p.running.deliver(Delivery::prompt("go")).await.unwrap();
    assert_eq!(p.running.deliver(Delivery::prompt("again")).await, Err(DeliveryFault::Busy));
    assert_eq!(p.running.deliver(Delivery { text: "later".to_owned(), mode: Mode::Queue }).await, Err(DeliveryFault::Unsupported(Mode::Queue)));
    assert_eq!(p.running.deliver(Delivery { text: "then".to_owned(), mode: Mode::FollowUp }).await, Err(DeliveryFault::Unsupported(Mode::FollowUp)));
    p.running.deliver(Delivery { text: "and this".to_owned(), mode: Mode::Steer }).await.unwrap();
    let words = [line(&mut p).await, line(&mut p).await];
    assert_eq!(words.iter().map(|said| said["message"]["content"][0]["text"].clone()).collect::<Vec<_>>(), ["go", "and this"]);
    assert_eq!(p.running.stop().await, Interrupt::Accepted);
    assert_eq!(line(&mut p).await["request"]["subtype"], "interrupt");
}

#[tokio::test]
async fn a_stop_polled_once_and_dropped_has_still_sent_its_interrupt() {
    let mut p = played(plan()).await;
    p.running.deliver(Delivery::prompt("go")).await.unwrap();
    line(&mut p).await;
    drop(futures::FutureExt::now_or_never(p.running.stop()));
    assert_eq!(line(&mut p).await["request"]["subtype"], "interrupt");
}

#[tokio::test]
async fn a_program_whose_output_ends_has_exited_and_takes_nothing_more() {
    let mut p = played(plan()).await;
    p.says.close().await.unwrap();
    p.fake.processes.end(p.group, Exit::Code(3));
    let events: Vec<ProgramEvent> = p.running.events().take(2).collect().await;
    assert_eq!(events[1], ProgramEvent::Exited { code: Some(3) });
    assert_eq!(p.running.deliver(Delivery::prompt("hello?")).await, Err(DeliveryFault::Gone));
    assert_eq!(p.running.stop().await, Interrupt::NothingRunning);
}
