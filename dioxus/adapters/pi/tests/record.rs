#![allow(clippy::unwrap_used, clippy::expect_used)]

//! The manual lane that records the scenarios Pi can run, into `dioxus/recordings/pi/`. Pi runs on
//! the devbox (`dev-brian`), on DeepSeek at low effort and its own setup there, which nothing here
//! changes: each scenario copies its folder to the same path under the devbox's `/tmp`, and the
//! port's Pi starts there over `ssh` with none of the person's own add-ons, context files, skills or
//! prompt templates (Tend's add-on still loads), so no recording carries their setup, and with its
//! sessions kept in that folder. The traffic is tapped on this machine. The
//! helper is named at a path no machine has, so Tend's tools never start and no gate is reached; a
//! stand-in hook answers for the gate, letting only `true` run. Each recording keeps the traffic and
//! the events Pi's traffic carried, with no transcript: D5's lane makes that.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures::future::{Either, select};
use futures::{FutureExt, StreamExt};
use tend_programs::record::{Recorder, Scenario, Tap, Traffic};
use tend_programs::{
    Credential, Delivery, Effort, Guidance, Hook, Interrupt, LaunchPlan, McpServer, Mode, ModelId, Program, ProgramEvent, ProgramName, Resume, ResumeToken,
    Route, Running,
};
use tend_world::{BoxFuture, Bytes, Command, Exit, Group, GroupId, Output, Piped, Processes, SpawnFault, World};

const DEVBOX: &str = "dev-brian";
/// The one model a test may run on the devbox, at low effort.
const MODEL: &str = "litellm/fireworks/global/deepseek-v4-1-flash";
const WAIT: Duration = Duration::from_secs(240);
const HELPER: &str = "/nonexistent/tend-recording-helper";
const TOKEN: &str = "0123456789abcdef0123456789abcdef";

/// Lets `true` run and refuses every other command, as the gate's deny says it.
const ONLY_TRUE: &str = r#"input=$(cat); case "$input" in *'"command":"true"'*) exit 0;; esac; printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"only true runs here"}}'"#;
/// Refuses every command, as the gate's deny says it.
const NOTHING: &str = r#"cat >/dev/null; printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"the gate refused this command"}}'"#;

const RUN_TRUE: &str = "Run the shell command `true` once with your bash tool, then say done.";
const COUNT: &str = "Count from one to forty in words, one number per line, with nothing else.";

/// `text` as one word of a POSIX shell line.
fn quoted(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

/// Processes that start each piped program on the devbox, in the same folder, after copying the
/// scenario's folder there; everything else runs here.
struct Devbox {
    here: Arc<dyn Processes>,
    root: PathBuf,
    /// What `ssh` and `scp` need of this machine's environment.
    local: Vec<(String, String)>,
}

impl Devbox {
    fn here(&self, program: &str, args: Vec<String>) -> Command {
        Command { program: program.into(), args, cwd: self.root.clone(), env: self.local.clone(), stdin: Bytes::new() }
    }

    /// `ssh` running `line` on the devbox.
    fn ssh(&self, line: String) -> Command {
        self.here("ssh", vec!["-T".to_owned(), "-o".to_owned(), "BatchMode=yes".to_owned(), DEVBOX.to_owned(), line])
    }

    async fn on_devbox(&self, line: &str) -> Output {
        self.here.run(self.ssh(line.to_owned())).await
    }

    /// The port's command as one shell line on the devbox: its environment (the plan's only, since
    /// the scenario's world reads none of this machine's), Pi from a login shell's `PATH` without the
    /// person's own setup beside Pi's sign-in, and the recording's own sessions folder.
    fn line(&self, cmd: &Command) -> String {
        let env: Vec<String> = cmd.env.iter().map(|(key, value)| quoted(&format!("{key}={value}"))).collect();
        let sessions = self.root.join("sessions").display().to_string();
        let bare = ["--no-extensions", "--no-context-files", "--no-skills", "--no-prompt-templates", "--session-dir", &sessions];
        let args: Vec<String> = cmd.args.iter().map(String::as_str).chain(bare).map(quoted).collect();
        format!(
            "cd {} && exec env {} bash -lc 'exec {} \"$@\"' pi {}",
            quoted(&cmd.cwd.display().to_string()),
            env.join(" "),
            cmd.program.display(),
            args.join(" ")
        )
    }
}

impl Processes for Devbox {
    fn run(&self, cmd: Command) -> BoxFuture<'_, Output> {
        self.here.run(cmd)
    }

    fn group(&self, cmd: Command) -> BoxFuture<'_, Result<Group, SpawnFault>> {
        self.here.group(cmd)
    }

    fn pipe(&self, cmd: Command) -> BoxFuture<'_, Result<Piped, SpawnFault>> {
        async move {
            let copied = self.here.run(self.here("scp", vec!["-rq".to_owned(), self.root.display().to_string(), format!("{DEVBOX}:/tmp/")])).await;
            assert_eq!(copied.exit, Exit::Code(0), "the scenario's folder did not reach the devbox: {}", String::from_utf8_lossy(&copied.stderr));
            self.here.pipe(self.ssh(self.line(&cmd))).await
        }
        .boxed()
    }

    fn kill(&self, group: &GroupId) -> bool {
        self.here.kill(group)
    }
}

fn env() -> BTreeMap<String, String> {
    BTreeMap::from([("TEND_SESSION_TOKEN".to_owned(), TOKEN.to_owned())])
}

fn plan(root: &Path, gate: &str, resume: Option<Resume>) -> LaunchPlan {
    LaunchPlan {
        declared: Default::default(),
        cwd: root.join("work"),
        folder: root.join("conversation"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: Route {
            program: ProgramName::parse("pi").unwrap(),
            credential: Credential::Own,
            model: Some(ModelId::parse(MODEL).unwrap()),
            effort: Some(Effort::parse("low").unwrap()),
        },
        mcp: McpServer { command: PathBuf::from(HELPER), args: vec!["mcp".to_owned()], env: env() },
        hook: Some(Hook { command: PathBuf::from("/bin/sh"), args: vec!["-c".to_owned(), gate.to_owned(), "hook".to_owned()], env: env() }),
        resume,
    }
}

/// One scenario's world: this machine's files, clock and ids, no environment, and Pi on the devbox
/// with its traffic tapped here.
struct Run {
    world: World,
    devbox: Arc<Devbox>,
    tap: Arc<Tap>,
    root: PathBuf,
    heard: Vec<ProgramEvent>,
}

impl Run {
    async fn new() -> Run {
        let real = World::real();
        let root = PathBuf::from(format!("/tmp/tend-record-pi-{}", real.ids.mint()));
        let local = ["PATH", "HOME", "USER", "SSH_AUTH_SOCK"].iter().filter_map(|key| real.env.var(key).map(|value| ((*key).to_owned(), value))).collect();
        let devbox = Arc::new(Devbox { here: real.processes.clone(), root: root.clone(), local });
        let tap = Arc::new(Tap::new(devbox.clone()));
        let world = World { processes: tap.clone(), env: World::fake().world.env, ..real };
        world.files.write_atomic(&root.join("work").join(".tend-record"), Bytes::new()).await.unwrap();
        Run { world, devbox, tap, root, heard: Vec::new() }
    }

    async fn launch(&self, gate: &str, resume: Option<Resume>) -> Box<dyn Running> {
        tend_pi::program(self.world.clone(), "/homes".into()).launch(plan(&self.root, gate, resume)).await.unwrap()
    }

    /// The next event, kept unless the port made it rather than Pi's traffic (`Launched`,
    /// `Resumable` and `Exited`).
    async fn next(&mut self, running: &mut dyn Running) -> ProgramEvent {
        let deadline = self.world.timers.sleep_until(self.world.clock.now() + WAIT);
        let event = match select(running.events().next(), deadline).await {
            Either::Left((Some(event), _)) => event,
            Either::Left((None, _)) => panic!("Pi ended its events early"),
            Either::Right(_) => panic!("no event within {} s", WAIT.as_secs()),
        };
        if !matches!(event, ProgramEvent::Launched(_) | ProgramEvent::Resumable(_) | ProgramEvent::Exited { .. }) {
            self.heard.push(event.clone());
        }
        event
    }

    async fn until(&mut self, running: &mut dyn Running, wanted: &ProgramEvent) {
        while &self.next(running).await != wanted {}
    }

    /// A whole turn of `words`.
    async fn turn(&mut self, running: &mut dyn Running, words: &str) {
        running.deliver(Delivery::prompt(words)).await.unwrap();
        self.until(running, &ProgramEvent::TurnEnded).await;
    }

    /// The session the first launch named.
    async fn session(&mut self, running: &mut dyn Running) -> ResumeToken {
        loop {
            if let ProgramEvent::Resumable(token) = self.next(running).await {
                return token;
            }
        }
    }

    async fn keep(self, scenario: Scenario) {
        let printed = self.devbox.on_devbox("bash -lc 'exec pi --version'").await;
        let version = String::from_utf8_lossy(&printed.stdout).trim().to_owned();
        let named = self.devbox.on_devbox("printf '%s\\n%s' \"$HOME\" \"$USER\"").await;
        let named = String::from_utf8_lossy(&named.stdout).into_owned();
        let mut secrets: Vec<String> = named.lines().map(str::to_owned).collect();
        secrets.extend([TOKEN.to_owned(), self.root.display().to_string(), DEVBOX.to_owned()]);
        secrets.extend(self.devbox.local.iter().filter(|(key, _)| key == "HOME" || key == "USER").map(|(_, value)| value.clone()));
        let mut recorder = Recorder::new(tend_pi::program(self.world.clone(), "/homes".into()).name(), version, scenario, secrets);
        self.tap.traffic().into_iter().for_each(|traffic| recorder.keep(traffic));
        recorder.expect(self.heard, Vec::new()).unwrap();
        let name = serde_json::to_value(scenario).unwrap();
        let to = Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("../../recordings/pi/{}.json", name.as_str().unwrap()));
        recorder.write(self.world.files.as_ref(), &to, self.world.clock.wall()).await.unwrap();
        self.devbox.on_devbox(&format!("rm -r {}", quoted(&self.root.display().to_string()))).await;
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

/// A steer goes in after the first command opens; Pi reads it at its next step.
async fn steer() {
    const STEERED: &str = "Stop running commands now and say only: steered.";
    let mut run = Run::new().await;
    let mut running = run.launch(ONLY_TRUE, None).await;
    running.deliver(Delivery::prompt("Run the shell command `true` with your bash tool five times, one call at a time.")).await.unwrap();
    while !matches!(run.next(running.as_mut()).await, ProgramEvent::ItemOpened { .. }) {}
    running.deliver(Delivery { text: STEERED.to_owned(), mode: Mode::Steer, images: Vec::new() }).await.unwrap();
    run.until(running.as_mut(), &ProgramEvent::TurnEnded).await;
    let steered = run.tap.traffic().iter().any(|traffic| matches!(traffic, Traffic::Sent(line) if line.contains(STEERED)));
    assert!(steered, "the steer was sent");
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
    let token = run.session(first.as_mut()).await;
    run.turn(first.as_mut(), "Remember the word otter. Reply with OK only.").await;
    drop(first);
    let mut again = run.launch(NOTHING, Some(resume(token))).await;
    run.turn(again.as_mut(), "Which word did I ask you to remember? Reply with that word only.").await;
    drop(again);
    run.keep(scenario).await;
}

#[tokio::test]
#[ignore = "manual lane: records Pi on the devbox (dev-brian) on DeepSeek at low effort, its own setup there unchanged"]
async fn manual_lane_records_the_scenarios_pi_runs_on_the_devbox() {
    approval(Scenario::ApprovalAllow, ONLY_TRUE).await;
    approval(Scenario::ApprovalDeny, NOTHING).await;
    steer().await;
    stop_mid_turn().await;
    carried_on(Scenario::Resume, Resume::Continue).await;
    carried_on(Scenario::Fork, Resume::Fork).await;
}
