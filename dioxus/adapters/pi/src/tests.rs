use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;

use futures::io::{BufReader, Lines};
use futures::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{
    Credential, CredentialName, Delivery, DeliveryFault, Guidance, Hook, Interrupt, LaunchPlan, LaunchRefusal, McpServer, Mode, ModelId, ModelRefusal, Program,
    ProgramEvent, ProgramName, Resume, ResumeToken, Route, Running, Skill, SkillName, WindowName, World,
};
use tend_world::{Exit, FakeWorld, GroupId, PipedProgram, Script};

use crate::launch::{self, PATIENCE_MS, TAG_VARIABLE};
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
        declared: Default::default(),
        cwd: PathBuf::from("/work"),
        folder: PathBuf::from("/conversation"),
        guidance: Guidance::tend(),
        skills: vec![Skill { name: SkillName::from_static("review"), body: "---\nname: review\n---\nRead it all.".to_owned() }],
        route: Route {
            program: ProgramName::parse("pi").unwrap(),
            credential: Credential::Tag(CredentialName::parse("work").unwrap()),
            model: Some(ModelId::parse("anthropic/claude-sonnet").unwrap()),
            effort: Some(tend_programs::Effort::parse("high").unwrap()),
        },
        mcp: McpServer { command: PathBuf::from("/Applications/Tend.app/helper"), args: vec!["mcp".to_owned()], env: credential() },
        hook: Some(helper_hook("/Applications/Tend.app/helper", &["hook", "--socket", "/tmp/d.sock"])),
        resume: None,
    }
}

fn spent(reason: &str) -> ModelRefusal {
    ModelRefusal::Spent { window: WindowName::parse("budget").unwrap(), resets: None, reason: Some(reason.to_owned()) }
}

// traces: P1 keep "A usage limit carries the provider's own first clause as its reason (eebe895740)"
// traces: P1 keep "LiteLLM's budget 429 decodes as a spent window, any other 429 as rate_limited, a 401 or an expired key as signed_out (d711ea5a8, UPK-202)"
#[test]
fn litellms_budget_429_is_a_spent_window_any_other_429_a_rate_limit_and_a_401_or_an_expired_key_a_sign_out() {
    let budget = r#"429 {"error":{"message":"ExceededBudget: User=brian over budget","type":"budget_exceeded"}}"#;
    assert_eq!(refusal_of(budget), Some(spent("ExceededBudget: User=brian over budget")));
    assert_eq!(refusal_of("429 Budget has been exceeded! Current cost: 51.2, Max budget: 50.0"), Some(spent("Budget has been exceeded")));
    assert_eq!(refusal_of("429 Too many requests, slow down"), Some(ModelRefusal::RateLimited { resets: None }));
    assert_eq!(refusal_of("401 Invalid proxy server token passed"), Some(ModelRefusal::SignedOut));
    assert_eq!(refusal_of("Your authentication token has expired. Please sign in again."), Some(ModelRefusal::SignedOut));
    assert_eq!(refusal_of("upstream said: finish_reason: content_filter"), Some(ModelRefusal::ContentRefused));
    assert_eq!(refusal_of("4290 is not a status"), None);
}

// traces: P1 keep "A provider's 5xx, a dropped connection and a gateway's missing model-group 404 decode as `server_error`, so D6 asks the turn again (de8cf9418f, R-481)"
#[test]
fn a_5xx_a_dropped_connection_and_a_gateways_missing_model_group_are_server_errors_asked_again() {
    let model_group = "litellm.NotFoundError: NotFoundError: Fireworks_aiException - No fallback model group found for lookup_groups=fireworks/global/deepseek-v4-1-flash. Fallbacks=[]. Received Model Group=fireworks/global/deepseek-v4-1-flash";
    for error in [
        "503 Service Unavailable",
        "500 Internal server error mentioning 429",
        "fetch failed",
        "read ECONNRESET",
        "connect ETIMEDOUT 10.0.0.1:443",
        "socket hang up",
        model_group,
        "404: Received Model Group=fireworks/global/deepseek-v4-1-flash",
    ] {
        assert_eq!(refusal_of(error), Some(ModelRefusal::ServerError), "{error}");
    }
}

#[test]
fn a_plain_missing_model_a_bad_request_and_bad_credentials_are_not_asked_again() {
    assert_eq!(refusal_of("404: model not found"), None);
    assert_eq!(refusal_of("400: bad request"), None);
    assert_eq!(refusal_of("403 forbidden, fetch failed"), None);
    assert_eq!(refusal_of("401: invalid api key, fetch failed"), Some(ModelRefusal::SignedOut));
    assert_eq!(refusal_of("5000 is not a status"), None);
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
    std::fs::write(&add_on, launch::add_on(&plan().mcp, hook, &plan().declared)).unwrap();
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
    let source = launch::add_on(&plan().mcp, plan().hook.as_ref().unwrap(), &plan().declared);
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
    let source = launch::add_on(&plan().mcp, plan().hook.as_ref().unwrap(), &plan().declared);
    assert!(!source.contains(SECRET), "the add-on is a file on disk");
    let args = launch::args(&plan(), &prepared());
    assert!(!args.iter().any(|arg| arg.contains(SECRET)), "ps shows arguments to every user");
    assert!(launch::env(&plan()).contains(&("TEND_SESSION_TOKEN".to_owned(), SECRET.to_owned())));
}

fn prepared() -> launch::Prepared {
    launch::Prepared {
        extension: PathBuf::from("/conversation/pi/tend.ts"),
        skills: vec![PathBuf::from("/conversation/pi/skills/review")],
        session: "id-1".to_owned(),
        home: None,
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
    assert_eq!(flag(&args, "--extension"), ["/conversation/pi/tend.ts"]);
    assert_eq!(flag(&args, "--skill"), ["/conversation/pi/skills/review"]);
    assert_eq!((flag(&args, "--model"), flag(&args, "--thinking")), (vec!["anthropic/claude-sonnet"], vec!["high"]));
    assert_eq!(flag(&args, "--session-id"), ["id-1"]);
    assert!(launch::env(&plan()).contains(&(TAG_VARIABLE.to_owned(), "work".to_owned())));
    let forked = LaunchPlan { resume: Some(Resume::Fork(ResumeToken("earlier".to_owned()))), ..plan() };
    assert_eq!((flag(&launch::args(&forked, &prepared()), "--fork"), flag(&args, "--fork")), (vec!["earlier"], vec![]));
}

#[test]
fn a_launch_without_a_hook_or_from_a_relative_folder_is_refused_before_anything_runs() {
    assert!(matches!(launch::hook_of(&LaunchPlan { hook: None, ..plan() }), Err(LaunchRefusal::Invalid(_))));
    assert!(matches!(launch::hook_of(&LaunchPlan { folder: PathBuf::from("conversation"), ..plan() }), Err(LaunchRefusal::Invalid(_))));
}

// traces: P1 keep "A credential that names an account home runs Pi in that home"
#[tokio::test]
async fn a_launch_on_an_account_home_runs_pi_there_sharing_the_persons_setup_but_not_its_sign_in_or_sessions() {
    let fake = World::fake();
    fake.env.set("HOME", "/Users/ana");
    let primary = Path::new("/Users/ana/.pi/agent");
    for entry in ["settings.json", "models.json", "auth.json", "sessions/1.jsonl"] {
        fake.world.files.write_atomic(&primary.join(entry), tend_world::Bytes::from("ana's")).await.unwrap();
    }
    let mut on_home = plan();
    on_home.route.credential = Credential::Home(CredentialName::parse("chatgpt").unwrap());
    let pi = crate::program(fake.world.clone(), "/homes".into());

    let prepared = pi.prepare(&on_home).await.unwrap();

    let started = pi.command(&on_home, &prepared);
    assert!(started.env.contains(&("PI_CODING_AGENT_DIR".to_owned(), "/homes/chatgpt".to_owned())), "{:?}", started.env);
    let home = Path::new("/homes/chatgpt");
    for shared in ["settings.json", "models.json"] {
        assert_eq!(fake.world.files.kind(&home.join(shared)).await.unwrap(), tend_world::FileKind::Symlink { to: primary.join(shared) }, "{shared}");
    }
    for kept in ["auth.json", "sessions"] {
        assert_eq!(fake.world.files.kind(&home.join(kept)).await.unwrap(), tend_world::FileKind::Missing, "{kept} is the account's own");
    }
}

// traces: P1 not "any write into the program's own setup (scripts/link-carried-setup.sh)"
#[tokio::test]
async fn a_launch_writes_only_into_the_conversations_folder_and_names_a_session_it_resumes() {
    let fake = World::fake();
    let pi = crate::program(fake.world.clone(), "/homes".into());
    let prepared = pi.prepare(&plan()).await.unwrap();
    assert_eq!(fake.world.files.list(Path::new("/")).await.unwrap(), [PathBuf::from("/conversation")], "nothing is written outside the conversation's folder");
    assert!(prepared.extension.starts_with("/conversation/pi") && prepared.skills.iter().all(|skill| skill.starts_with("/conversation/pi")));
    let skill = fake.world.files.read(&prepared.skills[0].join("SKILL.md")).await.unwrap();
    assert_eq!(skill.as_ref(), plan().skills[0].body.as_bytes());
    let resumed = pi.prepare(&LaunchPlan { resume: Some(Resume::Continue(ResumeToken("earlier".to_owned()))), ..plan() }).await.unwrap();
    assert_eq!(resumed.session, "earlier");
    let forked = pi.prepare(&LaunchPlan { resume: Some(Resume::Fork(ResumeToken("earlier".to_owned()))), ..plan() }).await.unwrap();
    assert_ne!(forked.session, "earlier");
}

fn skill(name: &'static str) -> Skill {
    Skill { name: SkillName::from_static(name), body: format!("---\nname: {name}\n---\n") }
}

// traces: P1 keep "A skill's name is a SkillName (one lowercase path segment, never .. or absolute)"
#[tokio::test]
async fn each_skill_is_written_one_folder_deep_under_its_name_and_no_name_outside_one_lowercase_segment_reaches_a_plan() {
    for name in ["../escape", "/etc", "a/b", "..", ".hidden", "Review", ""] {
        assert!(SkillName::parse(name).is_err(), "{name:?} never becomes a skill a plan carries");
    }
    let fake = World::fake();
    let prepared =
        crate::program(fake.world.clone(), "/homes".into()).prepare(&LaunchPlan { skills: vec![skill("review"), skill("a.b_c-2")], ..plan() }).await.unwrap();
    let skills = Path::new("/conversation/pi/skills");
    assert_eq!(prepared.skills, [skills.join("review"), skills.join("a.b_c-2")]);
    assert_eq!(fake.world.files.list(skills).await.unwrap(), [skills.join("a.b_c-2"), skills.join("review")]);
}

// traces: P1 keep "Whatever a launch writes for the program (plugin, extension, skills, config) goes to a folder Tend owns under its data directory, one per conversation, cleared before it is written"
#[tokio::test]
async fn a_launch_clears_the_conversations_folder_before_writing_and_refuses_one_that_overlaps_the_working_folder() {
    let fake = World::fake();
    fake.processes.script("pi", Script::Runs);
    let stale = Path::new("/conversation/pi/skills/stale/SKILL.md");
    fake.world.files.write_atomic(stale, tend_world::Bytes::from("left by an earlier launch")).await.unwrap();
    let _running = crate::program(fake.world.clone(), "/homes".into()).launch(plan()).await.unwrap();
    assert!(fake.world.files.read(stale).await.is_err(), "the folder was cleared before the launch wrote");
    assert!(fake.world.files.read(Path::new("/conversation/pi/tend.ts")).await.is_ok());

    for (cwd, folder) in [("/work", "/work/.tend"), ("/work", "/"), ("/work", "conversation"), ("/work", "/data/../work")] {
        let fake = World::fake();
        fake.processes.script("pi", Script::Runs);
        let overlapping = LaunchPlan { cwd: PathBuf::from(cwd), folder: PathBuf::from(folder), ..plan() };
        let refused = crate::program(fake.world.clone(), "/homes".into()).launch(overlapping).await.err();
        assert!(matches!(refused, Some(LaunchRefusal::Invalid(_))), "{folder}: {refused:?}");
        assert!(fake.processes.ran().is_empty(), "{folder}: refused before anything ran");
    }
}

const PROCESSING: &str = "Agent is already processing. Specify streamingBehavior ('steer' or 'followUp') to queue the message.";

/// Pi launched on a fake world: its running half, the lines it was sent, where it says what it
/// says, and its group.
struct Played {
    fake: FakeWorld,
    running: Box<dyn Running>,
    sent: Lines<BufReader<Box<dyn AsyncRead + Send + Unpin>>>,
    says: Box<dyn AsyncWrite + Send + Unpin>,
    group: GroupId,
}

async fn played() -> Played {
    played_on(plan()).await
}

async fn played_on(plan: LaunchPlan) -> Played {
    let fake = World::fake();
    fake.env.set("PATH", "/opt/bin:/usr/bin");
    fake.env.set("HTTPS_PROXY", "http://proxy.example:3128");
    fake.env.set(TAG_VARIABLE, "the-daemons-own");
    fake.processes.script("pi", Script::Runs);
    let taken = fake.processes.piped();
    let running = crate::program(fake.world.clone(), "/homes".into()).launch(plan).await.unwrap();
    let PipedProgram { group, sent, says } = taken.await;
    Played { fake, running, sent: BufReader::new(sent).lines(), says, group }
}

/// Pi answering the next command it is sent, refusing it with `refused` if given: the command.
async fn answer(sent: &mut Lines<BufReader<Box<dyn AsyncRead + Send + Unpin>>>, says: &mut Box<dyn AsyncWrite + Send + Unpin>, refused: Option<&str>) -> Value {
    let command: Value = serde_json::from_str(&sent.next().await.unwrap().unwrap()).unwrap();
    let mut answer = json!({ "id": command["id"], "type": "response", "command": command["type"], "success": refused.is_none() });
    if let Some(error) = refused {
        answer["error"] = json!(error);
    }
    says.write_all(format!("{answer}\n").as_bytes()).await.unwrap();
    command
}

impl Played {
    async fn heard(&mut self) -> Value {
        serde_json::from_str(&self.sent.next().await.unwrap().unwrap()).unwrap()
    }

    async fn say(&mut self, frame: Value) {
        self.says.write_all(format!("{frame}\n").as_bytes()).await.unwrap();
    }

    /// Delivers `d` while Pi answers the command it is sent, refusing it with `refused` if given:
    /// what the delivery answered, and the command.
    async fn deliver(&mut self, d: Delivery, refused: Option<&str>) -> (Result<(), DeliveryFault>, Value) {
        let Played { running, sent, says, .. } = self;
        futures::join!(running.deliver(d), answer(sent, says, refused))
    }

    /// Stops the turn while Pi answers its abort as `deliver` answers a command.
    async fn stop(&mut self, refused: Option<&str>) -> (Interrupt, Value) {
        let Played { running, sent, says, .. } = self;
        futures::join!(running.stop(), answer(sent, says, refused))
    }

    async fn until(&mut self, wanted: ProgramEvent) {
        while self.running.events().next().await.unwrap() != wanted {}
    }
}

#[tokio::test]
async fn a_launch_runs_pi_in_the_working_folder_on_the_daemons_whole_environment_and_names_its_session_first() {
    let tags = |env: &[(String, String)]| env.iter().filter(|(key, _)| key == TAG_VARIABLE).map(|(_, value)| value.clone()).collect::<Vec<_>>();
    let own = played_on(LaunchPlan { route: Route { credential: Credential::Own, ..plan().route }, ..plan() }).await;
    assert_eq!(tags(&own.fake.processes.ran().pop().unwrap().env), Vec::<String>::new(), "only the plan names a key tag");

    let mut p = played().await;
    let started = p.fake.processes.ran().pop().unwrap();
    assert_eq!((started.program.to_str(), started.cwd.to_str()), (Some("pi"), Some("/work")));
    assert!(started.env.contains(&("PATH".to_owned(), "/opt/bin:/usr/bin".to_owned())), "{:?}", started.env);
    assert!(started.env.contains(&("HTTPS_PROXY".to_owned(), "http://proxy.example:3128".to_owned())), "every variable passes on");
    assert_eq!(tags(&started.env), ["work"]);
    let opening: Vec<ProgramEvent> = p.running.events().take(2).collect().await;
    assert!(matches!(&opening[..], [ProgramEvent::Launched(_), ProgramEvent::Resumable(ResumeToken(id))] if id == "id-1"), "{opening:?}");
}

#[tokio::test]
async fn a_prompt_mid_turn_is_busy_while_a_steer_or_follow_up_goes_to_the_turn() {
    let mut p = played().await;
    assert_eq!(p.running.stop().await, Interrupt::NothingRunning);
    let (delivered, command) = p.deliver(Delivery::prompt("go"), None).await;
    assert_eq!((delivered, command["type"].clone(), command["message"].clone()), (Ok(()), json!("prompt"), json!("go")));
    assert_eq!(p.running.deliver(Delivery::prompt("again")).await, Err(DeliveryFault::Busy));
    assert_eq!(
        p.running.deliver(Delivery { text: "later".to_owned(), mode: Mode::Queue, images: Vec::new() }).await,
        Err(DeliveryFault::Unsupported(Mode::Queue))
    );
    let (steered, steer) = p.deliver(Delivery { text: "and this".to_owned(), mode: Mode::Steer, images: Vec::new() }, None).await;
    let (followed, follow_up) = p.deliver(Delivery { text: "then".to_owned(), mode: Mode::FollowUp, images: Vec::new() }, None).await;
    assert_eq!((steered, steer["type"].clone(), followed, follow_up["type"].clone()), (Ok(()), json!("steer"), Ok(()), json!("follow_up")));
    let (stopped, abort) = p.stop(None).await;
    assert_eq!((stopped, abort["type"].clone()), (Interrupt::Accepted, json!("abort")));
}

#[tokio::test]
async fn a_prompt_pi_refuses_for_any_reason_but_busy_comes_back_in_its_words_and_an_abort_it_refuses_is_refused() {
    let mut p = played().await;
    let (refused, _) = p.deliver(Delivery::prompt("go"), Some("No model selected")).await;
    assert_eq!(refused, Err(DeliveryFault::Refused("No model selected".to_owned())));
    p.deliver(Delivery::prompt("go"), None).await.0.unwrap();
    let (stopped, _) = p.stop(Some("nothing to abort")).await;
    assert!(matches!(&stopped, Interrupt::Refused(words) if words.contains("nothing to abort")), "{stopped:?}");
}

#[tokio::test]
async fn a_stop_polled_once_and_dropped_has_still_sent_its_abort() {
    let mut p = played().await;
    p.deliver(Delivery::prompt("go"), None).await.0.unwrap();
    drop(futures::FutureExt::now_or_never(p.running.stop()));
    assert_eq!(p.heard().await["type"], "abort");
}

// traces: P1 test "refusal decodes as Busy, and the prompt is sent again once the turn ends"
#[tokio::test]
async fn pis_already_processing_refusal_is_busy_and_the_prompt_goes_again_once_the_turn_ends() {
    let mut p = played().await;
    let (refused, _) = p.deliver(Delivery::prompt("go"), Some(PROCESSING)).await;
    assert_eq!(refused, Err(DeliveryFault::Busy));
    p.say(json!({ "type": "agent_settled" })).await;
    p.until(ProgramEvent::TurnEnded).await;
    let (again, command) = p.deliver(Delivery::prompt("go"), None).await;
    assert_eq!((again, command["type"].clone(), command["message"].clone()), (Ok(()), json!("prompt"), json!("go")));
}

#[tokio::test]
async fn a_program_whose_output_ends_has_exited_and_takes_nothing_more() {
    let mut p = played().await;
    p.says.close().await.unwrap();
    p.fake.processes.end(p.group, Exit::Code(3));
    let events: Vec<ProgramEvent> = p.running.events().take(3).collect().await;
    assert_eq!(events[2], ProgramEvent::Exited { code: Some(3) });
    assert_eq!(p.running.deliver(Delivery::prompt("hello?")).await, Err(DeliveryFault::Gone));
    assert_eq!(p.running.stop().await, Interrupt::NothingRunning);
}

#[tokio::test]
async fn an_image_goes_in_the_prompts_images_field() {
    let mut p = played().await;
    let image = tend_programs::InlineImage { mime_type: "image/png".to_owned(), base64: "AQID".to_owned(), path_line: "[saved]".to_owned() };

    let (delivered, command) = p.deliver(Delivery { text: "look".to_owned(), mode: Mode::Prompt, images: vec![image] }, None).await;

    assert_eq!(delivered, Ok(()));
    assert_eq!(command["images"], json!([{ "type": "image", "data": "AQID", "mimeType": "image/png" }]));
}

/// The servers a machine declares: one remote, one stdio.
fn declared() -> BTreeMap<String, tend_programs::Declared> {
    BTreeMap::from([
        ("caras".to_owned(), tend_programs::Declared::Remote { url: "https://mcp.caras.app/mcp".to_owned() }),
        ("notes".to_owned(), tend_programs::Declared::Stdio { command: "notes-mcp".to_owned(), args: vec!["--stdio".to_owned()] }),
    ])
}

#[test]
fn a_machines_declared_servers_are_registered_with_pi_beside_tends_own() {
    let folder = tempfile::tempdir().unwrap();
    let add_on = folder.path().join("tend.ts");
    std::fs::write(&add_on, launch::add_on(&plan().mcp, plan().hook.as_ref().unwrap(), &declared())).unwrap();
    let driver = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/drive-add-on.ts");
    let ran = Command::new("bun").arg(driver).arg(&add_on).arg("read").arg("{}").current_dir(folder.path()).output().expect("bun is not on PATH");
    let said: Value = serde_json::from_slice(&ran.stdout).unwrap();
    assert_eq!(said["servers"]["caras"], json!({ "url": "https://mcp.caras.app/mcp" }));
    assert_eq!(said["servers"]["notes"], json!({ "command": "notes-mcp", "args": ["--stdio"] }));
    assert!(said["servers"]["tend"].is_object());
}
