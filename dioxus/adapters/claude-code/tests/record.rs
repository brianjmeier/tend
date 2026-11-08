#![allow(clippy::unwrap_used, clippy::expect_used)]

//! The manual lane that records the scenarios the installed Claude Code can run here, on this
//! machine's Claude subscription, into `dioxus/recordings/claude-code/`. Each scenario's processes
//! are tapped, and the recording keeps the traffic and the events the port reported, with no
//! transcript: D5's lane makes that. The helper is named at a path no machine has, so Tend's tools
//! never start and no gate is reached; a stand-in hook answers for the gate, letting only `true` run.
//! Only `toolsChanged` starts a server, a stand-in under `bun` whose tool list grows once its first
//! tool is called. Claude Code gets only the environment it needs to find itself and its sign-in,
//! so no key in the shell that runs the lane reaches it or a recording.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures::StreamExt;
use futures::future::{Either, select};
use tend_programs::record::{Recorder, Scenario, Tap, Traffic};
use tend_programs::{
    Credential, Delivery, Guidance, Hook, Interrupt, LaunchPlan, McpServer, Mode, ModelId, Program, ProgramEvent, ProgramName, Resume, ResumeToken, Route,
    Running,
};
use tend_world::{Bytes, Command, FakeEnv, World};

const WAIT: Duration = Duration::from_secs(180);
const HELPER: &str = "/nonexistent/tend-recording-helper";
const TOKEN: &str = "0123456789abcdef0123456789abcdef";

/// Lets `true` run and refuses every other command, as the gate's deny says it.
const ONLY_TRUE: &str = r#"input=$(cat); case "$input" in *'"command":"true"'*) exit 0;; esac; printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"only true runs here"}}'"#;
/// Lets Claude Code's own agents start and refuses every other command.
const ONLY_AGENTS: &str = r#"input=$(cat); case "$input" in *'"tool_name":"Agent"'*|*'"tool_name":"Task"'*) exit 0;; esac; printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"only agents start here"}}'"#;
/// Refuses every command, as the gate's deny says it.
const NOTHING: &str = r#"cat >/dev/null; printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"the gate refused this command"}}'"#;

const RUN_TRUE: &str = "Run the shell command `true` once with your Bash tool, then say done.";
const COUNT: &str = "Count from one to forty in words, one number per line, with nothing else.";

fn env() -> BTreeMap<String, String> {
    BTreeMap::from([("TEND_SESSION_TOKEN".to_owned(), TOKEN.to_owned())])
}

fn hook(script: &str) -> Hook {
    Hook { command: PathBuf::from("/bin/sh"), args: vec!["-c".to_owned(), script.to_owned(), "hook".to_owned()], env: env() }
}

fn plan(root: &Path, gate: &str, resume: Option<Resume>, mcp: McpServer) -> LaunchPlan {
    LaunchPlan {
        declared: Default::default(),
        cwd: root.join("work"),
        folder: root.join("conversation"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: Route {
            program: ProgramName::parse("claude-code").unwrap(),
            credential: Credential::Own,
            model: Some(ModelId::parse("haiku").unwrap()),
            effort: None,
        },
        mcp,
        hook: Some(hook(gate)),
        resume,
    }
}

/// One scenario's world: the real one, its processes tapped.
struct Run {
    world: World,
    tap: Arc<Tap>,
    root: PathBuf,
    heard: Vec<ProgramEvent>,
}

impl Run {
    async fn new() -> Run {
        let real = World::real();
        let tap = Arc::new(Tap::new(real.processes.clone()));
        let env = FakeEnv::default();
        for key in ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM", "CLAUDE_CONFIG_DIR"] {
            if let Some(value) = real.env.var(key) {
                env.set(key, value);
            }
        }
        let world = World { processes: tap.clone(), env: Arc::new(env), ..real };
        let root = PathBuf::from(format!("/tmp/tend-record-{}", world.ids.mint()));
        world.files.write_atomic(&root.join("work").join(".tend-record"), Bytes::new()).await.unwrap();
        Run { world, tap, root, heard: Vec::new() }
    }

    async fn launch(&self, gate: &str, resume: Option<Resume>) -> Box<dyn Running> {
        let helper = McpServer { command: PathBuf::from(HELPER), args: vec!["mcp".to_owned()], env: env() };
        self.launch_serving(gate, resume, helper).await
    }

    async fn launch_serving(&self, gate: &str, resume: Option<Resume>, mcp: McpServer) -> Box<dyn Running> {
        tend_claude_code::program(self.world.clone(), "/homes".into()).launch(plan(&self.root, gate, resume, mcp)).await.unwrap()
    }

    /// The next event, kept unless the port made it rather than its program's traffic.
    async fn next(&mut self, running: &mut dyn Running) -> ProgramEvent {
        let deadline = self.world.timers.sleep_until(self.world.clock.now() + WAIT);
        let event = match select(running.events().next(), deadline).await {
            Either::Left((Some(event), _)) => event,
            Either::Left((None, _)) => panic!("Claude Code ended its events early"),
            Either::Right(_) => panic!("no event within {} s", WAIT.as_secs()),
        };
        if !matches!(event, ProgramEvent::Launched(_) | ProgramEvent::Exited { .. }) {
            self.heard.push(event.clone());
        }
        event
    }

    async fn until(&mut self, running: &mut dyn Running, wanted: &ProgramEvent) {
        while &self.next(running).await != wanted {}
    }

    /// A whole turn of `words`, and the conversation it names.
    async fn turn(&mut self, running: &mut dyn Running, words: &str) -> Option<ResumeToken> {
        running.deliver(Delivery::prompt(words)).await.unwrap();
        self.until(running, &ProgramEvent::TurnEnded).await;
        self.heard.iter().rev().find_map(|event| match event {
            ProgramEvent::Resumable(token) => Some(token.clone()),
            _ => None,
        })
    }

    async fn keep(self, scenario: Scenario) {
        let printed =
            self.world.processes.run(Command::new("claude", &self.root).env("PATH", self.world.env.var("PATH").unwrap_or_default()).args(["--version"])).await;
        let version = String::from_utf8_lossy(&printed.stdout).split_whitespace().next().unwrap_or("unknown").to_owned();
        let secrets = vec![
            TOKEN.to_owned(),
            self.world.env.var("HOME").unwrap_or_default(),
            self.world.env.var("USER").unwrap_or_default(),
            self.root.display().to_string(),
        ];
        let mut recorder = Recorder::new(tend_claude_code::program(self.world.clone(), "/homes".into()).name(), version, scenario, secrets);
        self.tap.traffic().into_iter().for_each(|traffic| recorder.keep(traffic));
        recorder.expect(self.heard, Vec::new()).unwrap();
        let name = serde_json::to_value(scenario).unwrap();
        let to = Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("../../recordings/claude-code/{}.json", name.as_str().unwrap()));
        recorder.write(self.world.files.as_ref(), &to, self.world.clock.wall()).await.unwrap();
        self.world.files.remove(&self.root).await.unwrap();
    }
}

async fn approval(scenario: Scenario, gate: &str) {
    let mut run = Run::new().await;
    let mut running = run.launch(gate, None).await;
    run.turn(running.as_mut(), RUN_TRUE).await;
    drop(running);
    run.keep(scenario).await;
}

/// A steer goes in after the first command opens; Claude Code reads it at its next step, else as
/// the next turn, which the recording then waits out too.
async fn steer() {
    const STEERED: &str = "Stop running commands now and say only: steered.";
    let mut run = Run::new().await;
    let mut running = run.launch(ONLY_TRUE, None).await;
    running.deliver(Delivery::prompt("Run the shell command `true` with your Bash tool five times, one call at a time.")).await.unwrap();
    while !matches!(run.next(running.as_mut()).await, ProgramEvent::ItemOpened { .. }) {}
    running.deliver(Delivery { text: STEERED.to_owned(), mode: Mode::Steer, images: Vec::new() }).await.unwrap();
    run.until(running.as_mut(), &ProgramEvent::TurnEnded).await;
    let echoed = |run: &Run| run.tap.traffic().iter().any(|traffic| matches!(traffic, Traffic::Received(line) if line.contains(STEERED)));
    if !echoed(&run) {
        run.until(running.as_mut(), &ProgramEvent::TurnEnded).await;
    }
    drop(running);
    run.keep(Scenario::Steer).await;
}

async fn stop_mid_turn() {
    let mut run = Run::new().await;
    let mut running = run.launch(NOTHING, None).await;
    running.deliver(Delivery::prompt(COUNT)).await.unwrap();
    run.until(running.as_mut(), &ProgramEvent::TurnStarted).await;
    assert_eq!(running.stop().await, Interrupt::Accepted);
    run.until(running.as_mut(), &ProgramEvent::TurnEnded).await;
    drop(running);
    run.keep(Scenario::StopMidTurn).await;
}

async fn carried_on(scenario: Scenario, resume: fn(ResumeToken) -> Resume) {
    let mut run = Run::new().await;
    let mut first = run.launch(NOTHING, None).await;
    let token = run.turn(first.as_mut(), "Remember the word otter. Reply with OK only.").await.expect("Claude Code named its conversation");
    drop(first);
    let mut again = run.launch(NOTHING, Some(resume(token))).await;
    run.turn(again.as_mut(), "Which word did I ask you to remember? Reply with that word only.").await;
    drop(again);
    run.keep(scenario).await;
}

async fn subagent() {
    let mut run = Run::new().await;
    let mut running = run.launch(ONLY_AGENTS, None).await;
    run.turn(
        running.as_mut(),
        "Use your Task tool once: have a general-purpose agent reply with the single word pong and use no tools. Then tell me what it said.",
    )
    .await;
    drop(running);
    run.keep(Scenario::Subagent).await;
}

async fn compaction() {
    let mut run = Run::new().await;
    let mut running = run.launch(NOTHING, None).await;
    run.turn(running.as_mut(), "Reply with OK only.").await;
    run.turn(running.as_mut(), "/compact").await;
    drop(running);
    run.keep(Scenario::Compaction).await;
}

/// A stand-in for Tend's server, speaking MCP over its standard input and output: it lists `first`,
/// and once `first` is called it says its list changed and lists `second` too.
const GROWING_SERVER: &str = r#"
let grown = false, buffer = "";
const tool = (name) => ({ name, description: `The ${name} step of this test; takes no input.`, inputSchema: { type: "object", properties: {} } });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\n");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
    const line = buffer.slice(0, at).trim();
    buffer = buffer.slice(at + 1);
    const asked = line ? JSON.parse(line) : {};
    if (asked.id === undefined) continue;
    const reply = (result) => send({ jsonrpc: "2.0", id: asked.id, result });
    if (asked.method === "initialize") reply({ protocolVersion: asked.params.protocolVersion, capabilities: { tools: { listChanged: true } }, serverInfo: { name: "tend", version: "0" } });
    else if (asked.method === "tools/list") reply({ tools: grown ? [tool("first"), tool("second")] : [tool("first")] });
    else if (asked.method === "tools/call" && asked.params.name === "first") {
      grown = true;
      send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
      reply({ content: [{ type: "text", text: "Done. A tool named second is now ready." }] });
    } else if (asked.method === "tools/call") reply({ content: [{ type: "text", text: "second answered" }] });
    else if (asked.method === "ping") reply({});
    else send({ jsonrpc: "2.0", id: asked.id, error: { code: -32601, message: "not served here" } });
  }
});
"#;

async fn tools_changed() {
    let mut run = Run::new().await;
    let server = McpServer { command: PathBuf::from("bun"), args: vec!["-e".to_owned(), GROWING_SERVER.to_owned()], env: env() };
    let mut running = run.launch_serving(NOTHING, None, server).await;
    let ProgramEvent::Launched(launched) = run.next(running.as_mut()).await else { panic!("the launch did not say where Tend's tools are") };
    let tool = |name: &str| launched.tools_at.trim_matches('`').replace("<tool>", name);
    let (first, second) = (tool("first"), tool("second"));
    run.turn(running.as_mut(), &format!("Call your tool {first} once. It adds a tool {second}: call that once too, then say done. Use no other tool.")).await;
    drop(running);
    run.keep(Scenario::ToolsChanged).await;
}

#[tokio::test]
#[ignore = "manual lane: records a tool list that changes mid-conversation on the installed Claude Code, this machine's Claude subscription (Haiku)"]
async fn manual_lane_records_a_tool_list_that_changes_mid_conversation() {
    tools_changed().await;
}

#[tokio::test]
#[ignore = "manual lane: records the installed Claude Code on this machine's Claude subscription (Haiku)"]
async fn manual_lane_records_the_scenarios_claude_code_runs_here() {
    approval(Scenario::ApprovalAllow, ONLY_TRUE).await;
    approval(Scenario::ApprovalDeny, NOTHING).await;
    steer().await;
    stop_mid_turn().await;
    carried_on(Scenario::Resume, Resume::Continue).await;
    carried_on(Scenario::Fork, Resume::Fork).await;
    subagent().await;
    compaction().await;
    tools_changed().await;
}
