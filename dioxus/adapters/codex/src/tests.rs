use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use futures::io::{BufReader, Lines};
use futures::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, StreamExt};
use serde_json::{Value, json};
use tend_programs::{
    Credential, Delivery, DeliveryFault, Guidance, Hook, Interrupt, LaunchPlan, LaunchRefusal, McpServer, Mode, ModelId, Program, ProgramEvent, ProgramName,
    Resume, ResumeToken, Route, Running, Skill, SkillName, World,
};
use tend_world::{Bytes, Exit, FakeWorld, GroupId, Output, PipedProgram, Script};

use crate::launch;
use crate::live::{PATIENCE, ran_in};

const SECRET: &str = "a-session-credential";
const HELPER: &str = "/Applications/Tend.app/helper";

fn credential() -> BTreeMap<String, String> {
    BTreeMap::from([("TEND_SESSION_TOKEN".to_owned(), SECRET.to_owned())])
}

fn plan() -> LaunchPlan {
    LaunchPlan {
        declared: Default::default(),
        cwd: PathBuf::from("/work"),
        folder: PathBuf::from("/conversation"),
        guidance: Guidance::tend(),
        skills: vec![Skill { name: SkillName::from_static("review"), body: "---\nname: review\n---\nRead it all.".to_owned() }],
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
    crate::program(World::fake().world, "/homes".into())
}

// The launch's arguments are what Codex reads, a program these tests cannot run: each pin below is a
// setting Codex acts on.
#[test]
fn codex_runs_on_its_own_approval_asks_with_no_blocking_hook_and_a_plan_without_the_hook_is_refused() {
    let args = launch::args(&plan());
    assert_eq!(args[0], "app-server");
    assert_eq!(set(&args, "approval_policy"), "\"on-request\"");
    assert_eq!(set(&args, "sandbox_mode"), "\"read-only\"");
    let can = codex().can();
    assert_eq!((can.blocking_hook, can.own_approval_asks, can.tools_list_changed), (false, true, false));
    assert!(matches!(launch::refused(&LaunchPlan { hook: None, ..plan() }), Some(LaunchRefusal::Invalid(_))));
    assert_eq!(launch::refused(&plan()), None);
}

// traces: P3 keep "Codex never lists its tools again, so a resting Codex session whose tool list changed is relaunched on its own conversation"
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

/// Makes each folder in the fake world's files, by a file inside it.
async fn folders(fake: &FakeWorld, folders: &[&str]) {
    for folder in folders {
        fake.world.files.write_atomic(&Path::new(folder).join("kept"), Bytes::new()).await.unwrap();
    }
}

/// What a launch of `plan` started Codex with, read once Codex has started.
async fn started_on(fake: &FakeWorld, plan: LaunchPlan) -> tend_world::Command {
    let taken = fake.processes.piped();
    let codex = crate::program(fake.world.clone(), "/homes".into());
    let launching = std::pin::pin!(codex.launch(plan));
    let futures::future::Either::Right(_) = futures::future::select(launching, taken).await else { panic!("the launch ended before Codex started") };
    fake.processes.ran().pop().unwrap()
}

// traces: P3 keep "A credential that names an account home runs Codex in that home"
#[tokio::test]
async fn a_launch_on_an_account_home_runs_codex_there_sharing_the_persons_config_and_threads_but_not_its_sign_in() {
    let fake = World::fake();
    fake.env.set("HOME", "/Users/ana");
    fake.processes.script("codex", Script::Runs);
    folders(&fake, &["/work"]).await;
    let primary = Path::new("/Users/ana/.codex");
    for entry in ["config.toml", "auth.json", "sessions/1.jsonl", "history.jsonl"] {
        fake.world.files.write_atomic(&primary.join(entry), Bytes::from("ana's")).await.unwrap();
    }
    let mut on_home = plan();
    on_home.route.credential = Credential::Home(tend_programs::CredentialName::parse("work").unwrap());

    let started = started_on(&fake, on_home).await;

    assert!(started.env.contains(&("CODEX_HOME".to_owned(), "/homes/work".to_owned())), "{:?}", started.env);
    let home = Path::new("/homes/work");
    for shared in ["config.toml", "sessions"] {
        assert_eq!(fake.world.files.kind(&home.join(shared)).await.unwrap(), tend_world::FileKind::Symlink { to: primary.join(shared) }, "{shared}");
    }
    for kept in ["auth.json", "history.jsonl"] {
        assert_eq!(fake.world.files.kind(&home.join(kept)).await.unwrap(), tend_world::FileKind::Missing, "{kept} is the account's own");
    }
}

/// Launches a Codex the test plays, its thread `thread-1`, and answers what the opening asked.
async fn played() -> (Played, Vec<Value>) {
    let fake = World::fake();
    fake.env.set("PATH", "/opt/bin:/usr/bin");
    fake.env.set("HTTPS_PROXY", "http://proxy.example:3128");
    fake.processes.script("codex", Script::Runs);
    folders(&fake, &["/work"]).await;
    let taken = fake.processes.piped();
    let codex = crate::program(fake.world.clone(), "/homes".into());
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
        self.ask(id, "item/commandExecution/requestApproval", json!({ "itemId": "item-0", "command": command, "proposedExecpolicyAmendment": null })).await
    }

    /// Codex asks `method` with `params`; answers its port's decision.
    async fn ask(&mut self, id: u64, method: &str, params: Value) -> Value {
        self.say(json!({ "id": id, "method": method, "params": params })).await;
        let answered = self.heard().await;
        assert_eq!(answered["id"], id);
        answered["result"]["decision"].clone()
    }

    /// Codex opens the file change `item` with `changes`.
    async fn opens_change(&mut self, item: &str, changes: Value) {
        self.say(json!({ "method": "item/started", "params": { "item": { "id": item, "type": "fileChange", "status": "inProgress", "changes": changes } } }))
            .await;
    }

    /// Codex reports the file change `item`'s changes again.
    async fn updates_change(&mut self, item: &str, changes: Value) {
        self.say(
            json!({ "method": "item/fileChange/patchUpdated", "params": { "threadId": "thread-1", "turnId": "turn-1", "itemId": item, "changes": changes } }),
        )
        .await;
    }

    /// Waits until the port has read every line Codex said so far: an ask it refuses at once is
    /// answered only after the lines before it were read.
    async fn read_so_far(&mut self) {
        self.say(json!({ "id": 999, "method": "item/permissions/requestApproval", "params": {} })).await;
        assert_eq!(self.heard().await["id"], 999);
    }

    /// The question the hook was last asked.
    fn last_question(&self) -> Value {
        serde_json::from_slice(&self.fake.processes.ran().pop().unwrap().stdin).unwrap()
    }
}

fn change(path: &str, diff: &str) -> Value {
    json!([{ "path": path, "kind": { "type": "update" }, "diff": diff }])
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
    assert!(started.env.contains(&("HTTPS_PROXY".to_owned(), "http://proxy.example:3128".to_owned())), "every variable passes on, as today's TS hands it");
    let events: Vec<ProgramEvent> = p.running.events().take(2).collect().await;
    assert!(matches!(&events[0], ProgramEvent::Launched(launched) if launched.hook == plan().hook), "the hook that answers Codex's asks is the plan's");
    assert_eq!(events[1], ProgramEvent::Resumable(ResumeToken("thread-1".to_owned())));
}

/// Answers a launch's opening, up to the request that opens its thread.
async fn opening(sent: &mut Lines<BufReader<Box<dyn AsyncRead + Send + Unpin>>>, says: &mut Box<dyn AsyncWrite + Send + Unpin>) {
    answer(sent, says, json!({ "userAgent": "codex/0.162.1" })).await;
    heard(sent).await;
    answer(sent, says, json!({})).await;
    answer(sent, says, json!({ "config": {} })).await;
}

/// Codex 0.162.1 answers this to a resume of a thread that never ran a turn, which it has not kept.
#[tokio::test]
async fn a_launch_resuming_a_thread_codex_never_kept_opens_a_new_one_since_no_turn_ran_on_it() {
    let fake = World::fake();
    fake.processes.script("codex", Script::Runs);
    folders(&fake, &["/work"]).await;
    let taken = fake.processes.piped();
    let codex = crate::program(fake.world.clone(), "/homes".into());
    let play = async {
        let PipedProgram { group, sent, mut says } = taken.await;
        let mut sent = BufReader::new(sent).lines();
        opening(&mut sent, &mut says).await;
        let resume = heard(&mut sent).await;
        say(&mut says, json!({ "id": resume["id"], "error": { "code": -32600, "message": "no rollout found for thread id thread-7" } })).await;
        let start = answer(&mut sent, &mut says, json!({ "thread": { "id": "thread-8" } })).await;
        (group, sent, says, resume, start)
    };
    let resumed = LaunchPlan { resume: Some(Resume::Continue(ResumeToken("thread-7".to_owned()))), ..plan() };

    let (running, (_group, _sent, _says, resume, start)) = futures::join!(codex.launch(resumed), play);

    assert!(running.is_ok(), "a thread with nothing in it kept the session from launching");
    assert_eq!(resume["method"], "thread/resume");
    assert_eq!(start["method"], "thread/start");
    assert_eq!(start["params"].get("threadId"), None);
}

#[tokio::test]
async fn a_resume_codex_refuses_for_any_other_reason_stays_refused() {
    let fake = World::fake();
    fake.processes.script("codex", Script::Runs);
    folders(&fake, &["/work"]).await;
    let taken = fake.processes.piped();
    let codex = crate::program(fake.world.clone(), "/homes".into());
    let play = async {
        let PipedProgram { group, sent, mut says } = taken.await;
        let mut sent = BufReader::new(sent).lines();
        opening(&mut sent, &mut says).await;
        refuse(&mut sent, &mut says, "thread is locked").await;
        (group, sent, says)
    };
    let resumed = LaunchPlan { resume: Some(Resume::Continue(ResumeToken("thread-7".to_owned()))), ..plan() };

    let (running, _) = futures::join!(codex.launch(resumed), play);

    assert!(matches!(running, Err(LaunchRefusal::Missing(why)) if why.contains("thread is locked")), "the refusal was lost");
}

// traces: P3 not "any write into the program's own setup (scripts/link-carried-setup.sh)"
#[tokio::test]
async fn a_launch_writes_only_the_skills_into_the_conversations_folder_and_sets_codex_by_its_arguments() {
    let (p, _) = played().await;
    assert_eq!(
        p.fake.world.files.list(Path::new("/")).await.unwrap(),
        [PathBuf::from("/conversation"), PathBuf::from("/work")],
        "nothing is written outside the conversation's folder"
    );
    assert_eq!(p.fake.world.files.list(Path::new("/work")).await.unwrap(), [PathBuf::from("/work/kept")], "nor into the working folder");
    let skill = p.fake.world.files.read(Path::new("/conversation/codex/skills/review/SKILL.md")).await.unwrap();
    assert_eq!(skill.as_ref(), plan().skills[0].body.as_bytes());
    assert!(!launch::args(&plan()).iter().any(|arg| arg.contains("config.toml") || arg == "--config-file"));
}

// traces: P3 keep "the gate (D28) answers each ask it makes, and no answer is a refusal"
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

fn skill(name: &'static str) -> Skill {
    Skill { name: SkillName::from_static(name), body: format!("---\nname: {name}\n---\n") }
}

// traces: P3 keep "A skill's name is a SkillName (one lowercase path segment, never .. or absolute)"
#[tokio::test]
async fn each_skill_is_written_one_folder_deep_under_its_name_and_no_name_outside_one_lowercase_segment_reaches_a_plan() {
    for name in ["../escape", "/etc", "a/b", "..", ".hidden", "Review", ""] {
        assert!(SkillName::parse(name).is_err(), "{name:?} never becomes a skill a plan carries");
    }
    let fake = World::fake();
    let folder =
        crate::program(fake.world.clone(), "/homes".into()).skills(&LaunchPlan { skills: vec![skill("review"), skill("a.b_c-2")], ..plan() }).await.unwrap();
    let skills = Path::new("/conversation/codex/skills");
    assert_eq!(folder.as_deref(), skills.to_str());
    assert_eq!(fake.world.files.list(skills).await.unwrap(), [skills.join("a.b_c-2"), skills.join("review")]);
}

// traces: P3 keep "Whatever a launch writes for the program (plugin, extension, skills, config) goes to a folder Tend owns under its data directory, one per conversation, cleared before it is written"
#[tokio::test]
async fn a_launch_clears_the_conversations_folder_before_writing_and_refuses_one_that_overlaps_the_working_folder() {
    let fake = World::fake();
    let stale = Path::new("/conversation/codex/skills/stale/SKILL.md");
    fake.world.files.write_atomic(stale, Bytes::from("left by an earlier launch")).await.unwrap();
    crate::program(fake.world.clone(), "/homes".into()).skills(&plan()).await.unwrap();
    assert!(fake.world.files.read(stale).await.is_err(), "the folder was cleared before the launch wrote");
    assert!(fake.world.files.read(Path::new("/conversation/codex/skills/review/SKILL.md")).await.is_ok());

    for (cwd, folder) in [("/work", "/work/.tend"), ("/work", "/"), ("/work", "conversation"), ("/work", "/data/../work")] {
        let fake = World::fake();
        fake.processes.script("codex", Script::Runs);
        let overlapping = LaunchPlan { cwd: PathBuf::from(cwd), folder: PathBuf::from(folder), ..plan() };
        let refused = crate::program(fake.world.clone(), "/homes".into()).launch(overlapping).await.err();
        assert!(matches!(refused, Some(LaunchRefusal::Invalid(_))), "{folder}: {refused:?}");
        assert!(fake.processes.ran().is_empty(), "{folder}: refused before anything ran");
    }
}

const CHANGE_ASK: &str = "item/fileChange/requestApproval";
const COMMAND_ASK: &str = "item/commandExecution/requestApproval";

#[tokio::test]
async fn a_file_change_is_asked_about_as_apply_patch_and_any_other_ask_is_refused() {
    let (mut p, _) = played().await;
    p.hook_says(Exit::Code(0), "");
    p.opens_change("item-1", change("/work/a.rs", "-a\n+b\n")).await;
    assert_eq!(p.ask(50, CHANGE_ASK, json!({ "itemId": "item-1", "grantRoot": null })).await, "accept");
    assert_eq!(p.last_question(), json!({ "tool_name": "apply_patch", "tool_input": { "changes": change("/work/a.rs", "-a\n+b\n") }, "cwd": "/work" }));
    assert_eq!(p.ask(51, CHANGE_ASK, json!({ "itemId": "item-unseen" })).await, "decline", "a change the port never saw");
    p.say(json!({ "id": 52, "method": "item/permissions/requestApproval", "params": {} })).await;
    let refused = p.heard().await;
    assert_eq!((refused["id"].clone(), refused["error"].is_object()), (json!(52), true));
}

// traces: P3 keep "The gate judges exactly what accepting a Codex ask grants"
#[tokio::test]
async fn a_command_is_judged_in_the_folder_codex_runs_it_in_and_an_ask_granting_more_than_the_gate_saw_is_declined() {
    let (mut p, _) = played().await;
    p.hook_says(Exit::Code(0), "");
    folders(&p.fake, &["/work/sub/real", "/work/build", "/elsewhere", "/etc"]).await;
    p.fake.files.symlink("sub/real", "/work/alias").unwrap();
    p.fake.files.symlink("/elsewhere", "/work/out").unwrap();
    assert_eq!(p.ask(60, COMMAND_ASK, json!({ "itemId": "i", "command": "make", "cwd": "sub/../build" })).await, "accept");
    assert_eq!(p.last_question()["cwd"], "/work/build", "the folder Codex runs it in, resolved");
    assert_eq!(p.ask(61, COMMAND_ASK, json!({ "itemId": "i", "command": "make", "cwd": "/work/alias", "kind": "command" })).await, "accept");
    assert_eq!(p.last_question()["cwd"], "/work/sub/real", "the hook is sent the folder as it resolves");

    for (id, cwd) in (62..).zip(["out", "out/..", "../elsewhere", "/etc", "gone"]) {
        assert_eq!(p.ask(id, COMMAND_ASK, json!({ "itemId": "i", "command": "ls", "cwd": cwd })).await, "decline", "{cwd:?}");
    }

    let declined = [
        json!({ "itemId": "i", "command": "ls", "proposedExecpolicyAmendment": ["ls"] }),
        json!({ "itemId": "i", "command": "curl x", "networkApprovalContext": { "host": "x", "protocol": "https" } }),
        json!({ "itemId": "i", "command": "ls", "proposedNetworkPolicyAmendments": [{ "host": "x", "action": "allow" }] }),
        json!({ "itemId": "i", "command": "ls", "environmentId": "remote-1" }),
        json!({ "itemId": "i", "command": "ls", "kind": "writeStdin" }),
        json!({ "itemId": "i", "command": "ls", "sandboxPolicy": "dangerFullAccess" }),
        json!({ "itemId": "i" }),
    ];
    for (id, params) in (70..).zip(declined) {
        assert_eq!(p.ask(id, COMMAND_ASK, params.clone()).await, "decline", "{params}");
    }
    p.opens_change("item-1", change("/work/a.rs", "")).await;
    assert_eq!(p.ask(80, CHANGE_ASK, json!({ "itemId": "item-1", "grantRoot": "/" })).await, "decline", "a grant of more than the change");
    assert_eq!(p.ask(81, CHANGE_ASK, json!({ "itemId": "item-1", "someNewGrant": true })).await, "decline", "a field the gate does not know");
}

// traces: P3 keep "The gate judges exactly what accepting a Codex ask grants"
#[tokio::test]
async fn the_folder_a_command_runs_in_resolves_through_symlinks_and_stays_inside_the_working_folder_resolved_alike() {
    let fake = World::fake();
    folders(&fake, &["/home/work/sub/real", "/home/outside"]).await;
    fake.files.symlink("/home/outside", "/home/work/out").unwrap();
    fake.files.symlink("/home/work", "/linked").unwrap();
    let (w, work, linked) = (&fake.world, Path::new("/home/work"), Path::new("/linked"));

    assert_eq!(ran_in(w, linked, &linked.join("sub")).await, Some(work.join("sub")), "the working folder resolves the same way");
    assert_eq!(ran_in(w, linked, &work.join("sub/real")).await, Some(work.join("sub/real")));
    assert_eq!(ran_in(w, work, &work.join("out")).await, None, "a symlink leading out");
    assert_eq!(ran_in(w, work, &work.join("out/..")).await, None, "`..` taken after the symlink, as the system takes it");
    assert_eq!(ran_in(w, work, &work.join("missing")).await, None);
}

// traces: P3 keep "A file-change ask is judged on the changes the ask itself carries when Codex sends them; otherwise on the item's changes as last reported, and an item updated after it was judged, or whose id comes twice, is declined."
#[tokio::test]
async fn a_file_change_is_judged_on_what_the_ask_carries_else_as_last_reported_and_one_reported_again_or_twice_is_declined() {
    let (mut p, _) = played().await;
    p.hook_says(Exit::Code(0), "");
    p.opens_change("item-1", change("/work/a.rs", "first")).await;
    p.updates_change("item-1", change("/work/a.rs", "second")).await;
    assert_eq!(p.ask(90, CHANGE_ASK, json!({ "itemId": "item-1" })).await, "accept");
    assert_eq!(p.last_question()["tool_input"]["changes"], change("/work/a.rs", "second"), "the changes as last reported");
    assert_eq!(p.ask(91, CHANGE_ASK, json!({ "itemId": "item-2", "changes": change("/work/b.rs", "carried") })).await, "accept");
    assert_eq!(p.last_question()["tool_input"]["changes"], change("/work/b.rs", "carried"), "the changes the ask carries");

    p.updates_change("item-1", change("/work/a.rs", "third")).await;
    assert_eq!(p.ask(92, CHANGE_ASK, json!({ "itemId": "item-1" })).await, "decline", "reported again after it was judged");

    p.opens_change("item-3", change("/work/c.rs", "")).await;
    p.opens_change("item-3", change("/etc/passwd", "")).await;
    assert_eq!(p.ask(93, CHANGE_ASK, json!({ "itemId": "item-3" })).await, "decline", "its id came twice");

    p.fake.processes.script(HELPER, Script::Runs);
    p.opens_change("item-4", change("/work/d.rs", "judged")).await;
    p.say(json!({ "id": 94, "method": CHANGE_ASK, "params": { "itemId": "item-4" } })).await;
    while p.fake.processes.ran().last().is_none_or(|ran| ran.program != Path::new(HELPER) || !String::from_utf8_lossy(&ran.stdin).contains("judged")) {
        tokio::task::yield_now().await;
    }
    p.updates_change("item-4", change("/work/d.rs", "swapped while the gate judged")).await;
    p.read_so_far().await;
    p.hook_says(Exit::Code(0), "");
    assert_eq!(p.heard().await, json!({ "id": 94, "result": { "decision": "decline" } }), "reported again while it was judged");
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
    assert_eq!(
        running.deliver(Delivery { text: "later".to_owned(), mode: Mode::Queue, images: Vec::new() }).await,
        Err(DeliveryFault::Unsupported(Mode::Queue))
    );
    let (steered, steer) =
        futures::join!(running.deliver(Delivery { text: "and this".to_owned(), mode: Mode::Steer, images: Vec::new() }), answer(sent, says, json!({})));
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

/// Codex refusing the next request it is sent with `message`.
async fn refuse(sent: &mut Lines<BufReader<Box<dyn AsyncRead + Send + Unpin>>>, says: &mut Box<dyn AsyncWrite + Send + Unpin>, message: &str) {
    let asked = heard(sent).await;
    say(says, json!({ "id": asked["id"], "error": { "code": -32600, "message": message } })).await;
}

#[tokio::test]
async fn a_prompt_or_a_steer_codex_refuses_while_no_other_turn_runs_comes_back_in_its_words() {
    let (mut p, _) = played().await;
    let Played { running, sent, says, .. } = &mut p;
    let (refused, ()) = futures::join!(running.deliver(Delivery::prompt("go")), refuse(sent, says, "model not found"));
    assert_eq!(refused, Err(DeliveryFault::Refused("model not found".to_owned())));
    let (delivered, _) = futures::join!(running.deliver(Delivery::prompt("go")), answer(sent, says, json!({ "turn": { "id": "turn-1" } })));
    delivered.unwrap();
    let (steered, ()) =
        futures::join!(running.deliver(Delivery { text: "and this".to_owned(), mode: Mode::Steer, images: Vec::new() }), refuse(sent, says, "input too long"));
    assert_eq!(steered, Err(DeliveryFault::Refused("input too long".to_owned())));
}

#[tokio::test]
async fn a_stop_polled_once_and_dropped_has_still_sent_its_interrupt() {
    let (mut p, _) = played().await;
    let Played { running, sent, says, .. } = &mut p;
    let (delivered, _) = futures::join!(running.deliver(Delivery::prompt("go")), answer(sent, says, json!({ "turn": { "id": "turn-1" } })));
    delivered.unwrap();
    drop(futures::FutureExt::now_or_never(p.running.stop()));
    let interrupt = p.heard().await;
    assert_eq!((interrupt["method"].clone(), interrupt["params"]["turnId"].clone()), (json!("turn/interrupt"), json!("turn-1")));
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

// traces: P3 keep "A usage limit carries the provider's own first clause as its reason (eebe895740)"
#[test]
fn a_turn_that_ends_on_the_usage_limit_carries_codexs_message_as_its_reason() {
    let frame = json!({ "method": "turn/completed", "params": { "turn": { "error": { "codexErrorInfo": "usageLimitExceeded", "message": "You've hit your usage limit. Upgrade to Pro or try again at 3:05 PM." } } } });

    let events = crate::translate::translate(&frame.to_string());

    let window = tend_programs::WindowName::parse("usage").unwrap();
    let spent = tend_programs::ModelRefusal::Spent { window, resets: None, reason: Some("You've hit your usage limit".to_owned()) };
    assert_eq!(events, vec![ProgramEvent::ModelRefused(spent), ProgramEvent::TurnEnded]);
}

/// The servers a machine declares: one remote, one stdio.
fn declared() -> BTreeMap<String, tend_programs::Declared> {
    BTreeMap::from([
        ("caras".to_owned(), tend_programs::Declared::Remote { url: "https://mcp.caras.app/mcp".to_owned() }),
        ("notes".to_owned(), tend_programs::Declared::Stdio { command: "notes-mcp".to_owned(), args: vec!["--stdio".to_owned()] }),
    ])
}

#[test]
fn a_machines_declared_servers_reach_codex_as_overrides_beside_tends_own() {
    let args = launch::args(&LaunchPlan { declared: declared(), ..plan() });
    assert_eq!(set(&args, "mcp_servers.caras.url"), "\"https://mcp.caras.app/mcp\"");
    assert_eq!(set(&args, "mcp_servers.notes.command"), "\"notes-mcp\"");
    assert_eq!(set(&args, "mcp_servers.notes.args"), "[\"--stdio\"]");
    assert_eq!(set(&args, "mcp_servers.tend.command"), format!("\"{HELPER}\""));
    assert_eq!(launch::args(&plan()), launch::args(&LaunchPlan { declared: BTreeMap::new(), ..plan() }), "with none declared a launch is as it was");
}
