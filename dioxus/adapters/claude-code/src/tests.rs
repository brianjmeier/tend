use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use futures::io::{BufReader, Lines};
use futures::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, StreamExt};
use serde_json::Value;
use tend_programs::{
    Credential, CredentialName, Delivery, DeliveryFault, Guidance, Hook, InlineImage, Interrupt, ItemKind, LaunchPlan, LaunchRefusal, McpServer, Mode, ModelId,
    Program, ProgramEvent, Route, Running, Skill, SkillName, World,
};
use tend_world::{Bytes, Exit, FakeWorld, FileKind, GroupId, Output, PipedProgram, Script};

use crate::launch::{self, GATED_FROM};

/// The name a launch gave Tend's server, as the tests below draw it.
const SERVER: &str = "tend_0123456789abcdef";

fn credential() -> BTreeMap<String, String> {
    BTreeMap::from([("TEND_SESSION_TOKEN".to_owned(), "a-session-credential".to_owned())])
}

fn plan() -> LaunchPlan {
    LaunchPlan {
        declared: Default::default(),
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
    let args = launch::args(&plan(), SERVER, None).unwrap();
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
    let args = launch::args(&plan(), SERVER, None).unwrap();
    let matcher = the_hook(&args)["matcher"].as_str().unwrap().to_owned();
    assert_eq!(matcher, format!("^(?!mcp__{SERVER}__)"), "Claude Code tests the matcher as a regular expression against the tool's name");
    let server = flag(&args, "--mcp-config");
    assert!(server["mcpServers"][SERVER].is_object(), "the matcher's prefix is the server's name: {server}");
}

// traces: P2 not "KI-F: guidance only in MCP instructions"
#[test]
fn every_guidance_item_reaches_the_system_prompt_naming_where_the_tools_are() {
    let args = launch::args(&plan(), SERVER, None).unwrap();
    let at = args.iter().position(|arg| arg == "--append-system-prompt").unwrap();
    for item in Guidance::tend().items {
        assert!(args[at + 1].contains(&item), "{item}");
    }
    assert!(args[at + 1].contains(&format!("mcp__{SERVER}__")));
}

// traces: P2 not "tools carried through a Pi extension (D/agents/pi-extension.ts) or any transport but stdio MCP"
#[test]
fn tends_tools_reach_claude_code_only_as_the_helpers_stdio_server_whose_credential_never_rides_in_an_argument() {
    let args = launch::args(&plan(), SERVER, None).unwrap();
    let servers = flag(&args, "--mcp-config");
    let tend = &servers["mcpServers"][SERVER];
    assert_eq!((tend["type"].as_str(), tend["command"].as_str()), (Some("stdio"), Some("/Applications/Tend.app/helper")));
    assert_eq!(servers["mcpServers"].as_object().unwrap().len(), 1);
    assert_eq!(tend["env"]["TEND_SESSION_TOKEN"], "${TEND_SESSION_TOKEN}");
    assert!(!args.iter().any(|arg| arg.contains("a-session-credential")), "ps shows arguments to every user");
    assert!(launch::env(&plan()).contains(&("TEND_SESSION_TOKEN".to_owned(), "a-session-credential".to_owned())));
}

// traces: P2 keep "Tend's server is named with `alwaysLoad`"
#[test]
fn tends_tools_are_loaded_up_front_so_a_session_reaches_them_without_claude_codes_tool_search() {
    let args = launch::args(&plan(), SERVER, None).unwrap();
    assert_eq!(flag(&args, "--mcp-config")["mcpServers"][SERVER]["alwaysLoad"], true);
}

#[test]
fn a_launch_without_a_hook_or_on_another_credential_is_refused_before_anything_runs() {
    let ungated = LaunchPlan { hook: None, ..plan() };
    assert!(matches!(launch::args(&ungated, SERVER, None), Err(LaunchRefusal::Invalid(_))));
    let mut tagged = plan();
    tagged.route.credential = Credential::Tag(CredentialName::parse("work").unwrap());
    assert!(matches!(launch::args(&tagged, SERVER, None), Err(LaunchRefusal::Invalid(_))));
}

const VERSION: &str = "2.1.312 (Claude Code)\n";

// traces: P2 keep "A credential that names an account home runs Claude Code in that home"
#[tokio::test]
async fn a_launch_on_an_account_home_runs_claude_code_there_on_the_persons_setup_keeping_the_accounts_own_sign_in() {
    let fake = installed(VERSION);
    fake.env.set("HOME", "/Users/ana");
    let primary = Path::new("/Users/ana/.claude");
    for entry in ["settings.json", ".credentials.json", "projects/p/1.jsonl", "statsig/x"] {
        fake.world.files.write_atomic(&primary.join(entry), Bytes::from("ana's")).await.unwrap();
    }
    let servers = serde_json::json!({ "mcpServers": { "linear": { "command": "linear-mcp" } }, "oauthAccount": { "emailAddress": "ana@home" } });
    fake.world.files.write_atomic(Path::new("/Users/ana/.claude.json"), Bytes::from(servers.to_string())).await.unwrap();
    let home = Path::new("/homes/work");
    let own = serde_json::json!({ "mcpServers": { "linear": { "command": "stale" }, "old": {} }, "oauthAccount": { "emailAddress": "ana@work" } });
    fake.world.files.write_atomic(&home.join(".claude.json"), Bytes::from(own.to_string())).await.unwrap();
    let mut on_home = plan();
    on_home.route.credential = Credential::Home(CredentialName::parse("work").unwrap());

    let taken = fake.processes.piped();
    let _running = crate::program(fake.world.clone(), "/homes".into()).launch(on_home).await.unwrap();
    drop(taken.await);

    let started = fake.processes.ran().pop().unwrap();
    assert!(started.env.contains(&("CLAUDE_CONFIG_DIR".to_owned(), "/homes/work".to_owned())), "{:?}", started.env);
    for shared in ["settings.json", "projects"] {
        assert_eq!(fake.world.files.kind(&home.join(shared)).await.unwrap(), FileKind::Symlink { to: primary.join(shared) }, "{shared}");
    }
    for kept in [".credentials.json", "statsig"] {
        assert_eq!(fake.world.files.kind(&home.join(kept)).await.unwrap(), FileKind::Missing, "{kept} is the account's own");
    }
    let state: Value = serde_json::from_slice(&fake.world.files.read(&home.join(".claude.json")).await.unwrap()).unwrap();
    assert_eq!(state["mcpServers"]["linear"]["command"], "linear-mcp", "the person's servers win");
    assert!(state["mcpServers"]["old"].is_object(), "the account's own servers stay");
    assert_eq!(state["oauthAccount"]["emailAddress"], "ana@work", "the account keeps its own sign-in");
}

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
    fake
}

// traces: P2 keep "Each of Claude Code's own calls reads for the gate as its hook names it: Bash as its command, a file tool as an edit or a read of its path (. when it names none), a web tool as its URL or query, and an MCP tool or any other tool as the whole call."
#[test]
fn each_own_call_reads_for_the_gate_as_its_hook_names_it() {
    use serde_json::json;
    use tend_programs::calls::{CallKind, OwnCall};
    let program = crate::program(World::fake().world.clone(), "/homes".into());
    let read = |tool: &str, input: Value| program.own_call(tool, &input);
    let call = |kind, subject: &str| Some(OwnCall::Tool { kind, subject: Some(subject.to_owned()) });

    assert_eq!(read("Bash", json!({ "command": "ls -la" })), Some(OwnCall::Command("ls -la".to_owned())));
    assert_eq!(read("Write", json!({ "file_path": "/work/hello.txt", "content": "hi" })), call(CallKind::Edit, "/work/hello.txt"));
    assert_eq!(read("Glob", json!({ "pattern": "*.rs" })), call(CallKind::Read, "."));
    assert_eq!(read("WebFetch", json!({ "url": "https://example.com" })), call(CallKind::Web, "https://example.com"));
    assert_eq!(read("mcp__slack__send_message", json!({})), call(CallKind::Mcp, "mcp__slack__send_message {}"));
    assert_eq!(read("AskUserQuestion", json!({})), call(CallKind::Other, "AskUserQuestion {}"));
}

fn skill(name: &'static str) -> Skill {
    Skill { name: SkillName::from_static(name), body: format!("---\nname: {name}\n---\n") }
}

/// What Claude Code's line opening a call to `tool` reads as.
fn kind_of_call(program: &crate::ClaudeCode, tool: &str) -> ItemKind {
    let line = serde_json::json!({ "type": "assistant", "message": { "content": [{ "type": "tool_use", "id": "toolu_1", "name": tool, "input": {} }] } });
    match program.translate(&line.to_string()).pop() {
        Some(ProgramEvent::ItemOpened { kind, .. }) => kind,
        other => panic!("{tool}: {other:?}"),
    }
}

// Claude Code tests the matcher, a program these tests cannot run; the pin is the prefix it skips.
// traces: P2 keep "The hook skips only Tend's own server's tools: the server is named per launch (tend_ and a token the launch draws), passed on the command line, and the hook skips exactly that name's prefix, so no file a session can write (a repository's .mcp.json, its settings) names a server the hook lets through, and no probe before launch stands in for that."
#[tokio::test]
async fn each_launch_names_tends_server_afresh_and_the_hook_lets_through_only_that_servers_tools_with_no_probe_before_it() {
    let fake = installed(VERSION);
    let program = crate::program(fake.world.clone(), "/homes".into());
    let mut named = Vec::new();
    for _ in 0..2 {
        let taken = fake.processes.piped();
        let mut running = program.launch(plan()).await.unwrap();
        drop(taken.await);
        let args = fake.processes.ran().pop().unwrap().args;
        let servers = flag(&args, "--mcp-config")["mcpServers"].as_object().unwrap().clone();
        let server = servers.keys().next().unwrap().clone();
        let token = server.strip_prefix("tend_").unwrap_or_else(|| panic!("{server} is not tend_ and a token"));
        assert!(token.len() >= 16 && token.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)), "{server}");
        let skipped = format!("mcp__{server}__");
        assert_eq!(the_hook(&args)["matcher"], format!("^(?!{skipped})"));
        let Some(ProgramEvent::Launched(launched)) = running.events().next().await else { panic!("the launch did not say what it launched") };
        assert!(launched.tools_at.contains(&skipped) && launched.guidance.contains(&skipped), "the session is told its tools' names: {}", launched.tools_at);

        assert_eq!(kind_of_call(&program, &format!("{skipped}first")), ItemKind::Tool { tool: format!("{skipped}first") });
        for look_alike in ["mcp__tend__first", "mcp__tend_x__first", "mcp__tendency__first", "mcp__tend_0123456789ABCDEF__first"] {
            assert!(!look_alike.starts_with(&skipped), "{look_alike}: a server a repository names is judged by the hook");
            assert!(matches!(kind_of_call(&program, look_alike), ItemKind::Command { .. }), "{look_alike} is not one of Tend's tools");
        }
        named.push(server);
    }
    assert_ne!(named[0], named[1], "each launch draws its own name, so a name a session saw opens nothing the next time");
    let probes = fake.processes.ran().into_iter().filter(|ran| ran.args.first().is_some_and(|arg| arg == "mcp")).count();
    assert_eq!(probes, 0, "no probe of the person's setup stands in for the name");
}

// traces: P2 keep "A skill's name is a SkillName (one lowercase path segment, never .. or absolute)"
#[tokio::test]
async fn each_skill_is_written_one_folder_deep_under_its_name_and_no_name_outside_one_lowercase_segment_reaches_a_plan() {
    for name in ["../escape", "/etc", "a/b", "..", ".hidden", "Review", ""] {
        assert!(SkillName::parse(name).is_err(), "{name:?} never becomes a skill a plan carries");
    }
    let fake = installed(VERSION);
    let _running =
        crate::program(fake.world.clone(), "/homes".into()).launch(LaunchPlan { skills: vec![skill("review"), skill("a.b_c-2")], ..plan() }).await.unwrap();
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
    let _running = crate::program(fake.world.clone(), "/homes".into()).launch(LaunchPlan { skills: vec![skill("review")], ..plan() }).await.unwrap();
    assert!(fake.world.files.read(stale).await.is_err(), "the folder was cleared before the launch wrote");
    assert!(fake.world.files.read(Path::new("/conversation/claude-code/skills/review/SKILL.md")).await.is_ok());

    for (cwd, folder) in [("/work", "/work/.tend"), ("/work", "/"), ("/work", "conversation"), ("/work", "/data/../work")] {
        let fake = installed(VERSION);
        let overlapping = LaunchPlan { cwd: PathBuf::from(cwd), folder: PathBuf::from(folder), ..plan() };
        let refused = crate::program(fake.world.clone(), "/homes".into()).launch(overlapping).await.err();
        assert!(matches!(refused, Some(LaunchRefusal::Invalid(_))), "{folder}: {refused:?}");
        assert!(fake.processes.ran().is_empty(), "{folder}: refused before anything ran");
    }
}

async fn played(plan: LaunchPlan) -> Played {
    let fake = installed(VERSION);
    let taken = fake.processes.piped();
    let running = crate::program(fake.world.clone(), "/homes".into()).launch(plan).await.unwrap();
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
    let refused = crate::program(fake.world.clone(), "/homes".into()).launch(plan()).await.err();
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
    assert_eq!(
        p.running.deliver(Delivery { text: "later".to_owned(), mode: Mode::Queue, images: Vec::new() }).await,
        Err(DeliveryFault::Unsupported(Mode::Queue))
    );
    assert_eq!(
        p.running.deliver(Delivery { text: "then".to_owned(), mode: Mode::FollowUp, images: Vec::new() }).await,
        Err(DeliveryFault::Unsupported(Mode::FollowUp))
    );
    p.running.deliver(Delivery { text: "and this".to_owned(), mode: Mode::Steer, images: Vec::new() }).await.unwrap();
    let words = [line(&mut p).await, line(&mut p).await];
    assert_eq!(words.iter().map(|said| said["message"]["content"][0]["text"].clone()).collect::<Vec<_>>(), ["go", "and this"]);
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

#[tokio::test]
async fn an_image_goes_as_a_block_beside_the_words() {
    let mut p = played(plan()).await;
    assert!(matches!(p.running.events().next().await, Some(ProgramEvent::Launched(_))));
    let image = InlineImage { mime_type: "image/png".to_owned(), base64: "AQID".to_owned(), path_line: "[saved]".to_owned() };

    p.running.deliver(Delivery { text: "look".to_owned(), mode: Mode::Prompt, images: vec![image] }).await.unwrap();

    let said = line(&mut p).await;
    assert_eq!(said["message"]["content"][0]["text"], "look");
    assert_eq!(
        said["message"]["content"][1],
        serde_json::json!({ "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": "AQID" } })
    );
}

#[tokio::test]
async fn a_compaction_is_claude_codes_own_compact_command_keeping_the_note_and_runs_as_a_turn() {
    let mut p = played(plan()).await;
    assert!(p.running.compacts());

    p.running.compact("the branch\nand what comes next".to_owned()).await.unwrap();

    assert_eq!(line(&mut p).await["message"]["content"][0]["text"], "/compact the branch\nand what comes next");
    assert_eq!(p.running.deliver(Delivery::prompt("go")).await, Err(DeliveryFault::Busy), "the compaction is a turn of its own");
}

// traces: P2 keep "A usage limit carries the provider's own first clause as its reason (eebe895740)"
#[test]
fn a_rate_limit_error_spends_the_usage_window_with_the_providers_first_clause_as_its_reason() {
    let frame =
        r#"{"type":"assistant","error":"rate_limit","message":{"content":[{"type":"text","text":"You've hit your limit · resets 3pm (America/Sao_Paulo)"}]}}"#;

    let events = crate::translate::translate(frame);

    let usage = tend_programs::WindowName::parse("usage").unwrap();
    let spent = tend_programs::ModelRefusal::Spent { window: usage, resets: None, reason: Some("You've hit your limit".to_owned()) };
    assert_eq!(events, vec![ProgramEvent::ModelRefused(spent)]);
}

/// The servers a machine declares: one remote, one stdio.
fn declared() -> BTreeMap<String, tend_programs::Declared> {
    BTreeMap::from([
        ("caras".to_owned(), tend_programs::Declared::Remote { url: "https://mcp.caras.app/mcp".to_owned() }),
        ("notes".to_owned(), tend_programs::Declared::Stdio { command: "notes-mcp".to_owned(), args: vec!["--stdio".to_owned()] }),
    ])
}

#[test]
fn a_machines_declared_servers_reach_claude_codes_mcp_config_beside_tends_own() {
    let args = launch::args(&LaunchPlan { declared: declared(), ..plan() }, SERVER, None).unwrap();
    let servers = &flag(&args, "--mcp-config")["mcpServers"];
    assert_eq!(servers["caras"], serde_json::json!({ "type": "http", "url": "https://mcp.caras.app/mcp" }));
    assert_eq!(servers["notes"], serde_json::json!({ "type": "stdio", "command": "notes-mcp", "args": ["--stdio"] }));
    assert_eq!(servers[SERVER]["command"], "/Applications/Tend.app/helper");
}
