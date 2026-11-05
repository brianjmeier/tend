#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::{BTreeMap, HashSet};
use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use tend_programs::record::{Recorder, Recording, Scenario, Traffic};
use tend_programs::{
    BoxFuture, Capabilities, Credential, Delivery, DeliveryFault, FILES_GIVE, FakeProgram, Guidance, Hook, Interrupt, ItemKind, ItemOutcome, ItemRef,
    LaunchPlan, LaunchRefusal, McpServer, ModelRefusal, Program, ProgramEvent, ProgramName, ResumeToken, Route, Running, Step, World, contract,
};
use tend_world::{Bytes, FakeWorld, Files};

fn gated() -> Capabilities {
    Capabilities { blocking_hook: true, ..Capabilities::default() }
}

/// A program gated by asking before its own commands, as Codex is.
fn asks() -> Capabilities {
    Capabilities { own_approval_asks: true, ..Capabilities::default() }
}

/// Two routes an install of the fake program has: a large model on its own sign-in, and a small one
/// on a key tag at a lower effort.
fn routes() -> [Route; 2] {
    let fake = |model: &str| Route { program: "fake".parse().unwrap(), credential: Credential::Own, model: Some(model.parse().unwrap()), effort: None };
    [
        fake("provider-a:large"),
        Route { credential: Credential::Tag("spare".parse().unwrap()), effort: Some("low".parse().unwrap()), ..fake("provider-b:small") },
    ]
}

fn fake(can: Capabilities, w: &FakeWorld) -> FakeProgram {
    let program = FakeProgram::new("fake".parse().unwrap(), can, w.world.clone());
    program.play(vec![Step::Run("true".to_owned()), Step::Call("hours.now".to_owned())]);
    program
}

fn message_of(payload: Box<dyn std::any::Any + Send>) -> String {
    payload.downcast_ref::<String>().cloned().or_else(|| payload.downcast_ref::<&str>().map(|text| (*text).to_owned())).unwrap_or_default()
}

/// The message the contract failed `p` with.
async fn broken_by(p: &dyn Program, w: &World) -> String {
    match AssertUnwindSafe(contract::program(p, routes(), w)).catch_unwind().await {
        Ok(()) => panic!("the contract passed an adapter that breaks it"),
        Err(payload) => message_of(payload),
    }
}

type Bend = fn(usize, &LaunchPlan, ProgramEvent) -> ProgramEvent;

/// A `FakeProgram` whose events are bent on their way out, as a faulty adapter would report them.
struct Bent {
    inner: FakeProgram,
    bend: Bend,
    launches: AtomicUsize,
}

impl Bent {
    fn new(inner: FakeProgram, bend: Bend) -> Bent {
        Bent { inner, bend, launches: AtomicUsize::new(0) }
    }
}

impl Program for Bent {
    fn name(&self) -> ProgramName {
        self.inner.name()
    }

    fn can(&self) -> Capabilities {
        self.inner.can()
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        let launch = self.launches.fetch_add(1, Ordering::Relaxed);
        async move {
            let running = self.inner.launch(plan.clone()).await?;
            Ok(Box::new(BentRunning { running, plan, launch, bend: self.bend }) as Box<dyn Running>)
        }
        .boxed()
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        self.inner.translate(message)
    }
}

struct BentRunning {
    running: Box<dyn Running>,
    plan: LaunchPlan,
    launch: usize,
    bend: Bend,
}

impl Running for BentRunning {
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        self.running.deliver(d)
    }

    fn events(&mut self) -> BoxStream<'_, ProgramEvent> {
        let (plan, launch, bend) = (&self.plan, self.launch, self.bend);
        self.running.events().map(move |event| bend(launch, plan, event)).boxed()
    }

    fn stop(&mut self) -> BoxFuture<'_, Interrupt> {
        self.running.stop()
    }
}

/// A `FakeProgram` whose stop does what the fake's does but always answers the same.
struct Answering(FakeProgram, Interrupt);

impl Program for Answering {
    fn name(&self) -> ProgramName {
        self.0.name()
    }

    fn can(&self) -> Capabilities {
        self.0.can()
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async move { Ok(Box::new(AnsweringRunning { running: self.0.launch(plan).await?, answer: self.1.clone() }) as Box<dyn Running>) }.boxed()
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        self.0.translate(message)
    }
}

struct AnsweringRunning {
    running: Box<dyn Running>,
    answer: Interrupt,
}

impl Running for AnsweringRunning {
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        self.running.deliver(d)
    }

    fn events(&mut self) -> BoxStream<'_, ProgramEvent> {
        self.running.events()
    }

    fn stop(&mut self) -> BoxFuture<'_, Interrupt> {
        let answer = self.answer.clone();
        self.running.stop().map(move |_| answer).boxed()
    }
}

/// A `FakeProgram` whose stop ends the program instead of its turn.
struct Ending(FakeProgram);

impl Program for Ending {
    fn name(&self) -> ProgramName {
        self.0.name()
    }

    fn can(&self) -> Capabilities {
        self.0.can()
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async move { Ok(Box::new(EndingRunning { running: self.0.launch(plan).await?, ended: false }) as Box<dyn Running>) }.boxed()
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        self.0.translate(message)
    }
}

struct EndingRunning {
    running: Box<dyn Running>,
    ended: bool,
}

impl Running for EndingRunning {
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        if self.ended { futures::future::ready(Err(DeliveryFault::Gone)).boxed() } else { self.running.deliver(d) }
    }

    fn events(&mut self) -> BoxStream<'_, ProgramEvent> {
        if self.ended { futures::stream::iter([ProgramEvent::Exited { code: None }]).boxed() } else { self.running.events() }
    }

    fn stop(&mut self) -> BoxFuture<'_, Interrupt> {
        self.ended = true;
        futures::future::ready(Interrupt::Accepted).boxed()
    }
}

/// A `FakeProgram` that reports capabilities its code does not have, or hides ones it has.
struct Claiming(FakeProgram, Capabilities);

impl Program for Claiming {
    fn name(&self) -> ProgramName {
        self.0.name()
    }

    fn can(&self) -> Capabilities {
        self.1
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        self.0.launch(plan)
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        self.0.translate(message)
    }
}

#[tokio::test]
async fn the_fake_program_with_a_blocking_hook_passes_the_contract() {
    let w = FakeWorld::new();

    contract::program(&fake(gated(), &w), routes(), &w.world).await;
}

#[tokio::test]
async fn the_fake_program_without_a_hook_passes_the_contract() {
    let w = FakeWorld::new();

    contract::program(&fake(Capabilities::default(), &w), routes(), &w.world).await;
}

#[tokio::test]
async fn the_fake_program_gated_by_its_own_asks_passes_the_contract() {
    let w = FakeWorld::new();

    contract::program(&fake(asks(), &w), routes(), &w.world).await;
}

// traces: C6 keep "who enforces approvals"
#[tokio::test]
async fn the_contract_fails_an_adapter_gated_by_its_programs_own_asks_whose_launch_drops_the_hook() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(asks(), &w), |_, _, event| match event {
        ProgramEvent::Launched(mut seen) => {
            seen.hook = None;
            ProgramEvent::Launched(seen)
        }
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("the launch's hook is not the plan's"));
}

#[tokio::test]
async fn the_fake_program_that_steers_queues_follows_up_and_forks_passes_the_contract() {
    let w = FakeWorld::new();
    let all = Capabilities { steer: true, queue: true, follow_up: true, fork: true, ..gated() };

    contract::program(&fake(all, &w), routes(), &w.world).await;
}

// traces: C6 keep "names where that program's MCP client puts the helper's tools"
// traces: C6 test "the guidance names the tools' place as the program's own setup reports it"
#[tokio::test]
async fn the_contract_fails_an_adapter_whose_guidance_does_not_name_where_its_tools_are() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(gated(), &w), |_, _, event| match event {
        ProgramEvent::Launched(mut seen) => {
            seen.guidance = seen.guidance.replace(&seen.tools_at, "the usual place");
            ProgramEvent::Launched(seen)
        }
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("does not name where Tend's tools are"));
}

// traces: C6 keep "Pi's code-mode tool is Brian's setup, not core"
#[test]
fn tends_guidance_names_no_tool_or_place_of_one_programs_setup() {
    let rendered = Guidance::tend().render("PLACE").to_lowercase();

    for particular in ["codemode", "code-mode", "code mode", "mcp__", "tool_code"] {
        assert!(!rendered.contains(particular), "{particular}");
    }
}

// traces: C6 keep "files.give names its trigger: whenever you would point the person at a path on your machine"
#[test]
fn tends_guidance_gives_files_give_its_trigger() {
    assert!(Guidance::tend().items.contains(&FILES_GIVE.to_owned()));
    assert!(FILES_GIVE.contains("Whenever you would point the person at a path on your machine"));
    assert!(FILES_GIVE.contains("`files.give`"));
}

// traces: C6 keep "Every adapter's launch carries Tend's guidance where its model reads it"
// traces: C6 test "each adapter's delivered launch carries every guidance item"
#[tokio::test]
async fn the_contract_fails_an_adapter_whose_launch_drops_a_guidance_item() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(gated(), &w), |_, _, event| match event {
        ProgramEvent::Launched(mut seen) => {
            seen.guidance = seen.guidance.replace(FILES_GIVE, "");
            ProgramEvent::Launched(seen)
        }
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("guidance lacks"));
}

// traces: C6 test "a launch carries the same MCP server whatever model or provider the session runs on"
#[tokio::test]
async fn the_contract_fails_an_adapter_whose_mcp_server_follows_the_model() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(gated(), &w), |_, plan, event| match event {
        ProgramEvent::Launched(mut seen) if plan.route == routes()[1] => {
            seen.mcp.args.push("--small".to_owned());
            ProgramEvent::Launched(seen)
        }
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("another model or provider got another MCP server"));
}

// traces: C6 test "a relaunch after a first turn that never started carries it again"
#[tokio::test]
async fn the_contract_fails_an_adapter_that_loses_the_mcp_server_on_a_relaunch() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(gated(), &w), |launch, _, event| match event {
        ProgramEvent::Launched(mut seen) if launch == 1 => {
            seen.mcp.command = PathBuf::from("/usr/local/bin/other-helper");
            ProgramEvent::Launched(seen)
        }
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("a relaunch after a turn that never started lost the MCP server"));
}

// traces: C6 not "KI-F: guidance only in MCP server instructions"
#[tokio::test]
async fn the_contract_fails_an_adapter_that_leaves_tends_guidance_to_the_mcp_servers_instructions() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(gated(), &w), |_, _, event| match event {
        ProgramEvent::Launched(mut seen) => {
            seen.guidance = String::new();
            ProgramEvent::Launched(seen)
        }
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("guidance lacks"));
}

// traces: C6 not "the carry rewiring Pi's and Claude Code's setup"
#[tokio::test]
async fn a_launch_leaves_the_programs_own_setup_as_it_found_it() {
    let w = FakeWorld::new();
    let setup = Path::new("/home/someone/.fake/settings.json");
    let written = Bytes::from_static(br#"{"mcpServers":{}}"#);
    w.files.write_atomic(setup, written.clone()).await.unwrap();

    contract::program(&fake(gated(), &w), routes(), &w.world).await;

    assert_eq!(w.files.read(setup).await.unwrap(), written);
    assert_eq!(w.files.list(Path::new("/home/someone/.fake")).await.unwrap(), vec![setup.to_path_buf()]);
}

// traces: C6 not "a tool path or transport particular to one program"
#[tokio::test]
async fn the_contract_fails_an_adapter_that_offers_tools_through_a_server_of_its_own() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(gated(), &w), |_, _, event| match event {
        ProgramEvent::Launched(mut seen) => {
            seen.mcp = McpServer { command: PathBuf::from("/home/someone/.fake/extensions/tend-tools"), args: Vec::new(), env: BTreeMap::new() };
            ProgramEvent::Launched(seen)
        }
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("the launch's MCP server is not the plan's"));
}

/// What an adapter launches when it hands a process its environment on its command line, which `ps`
/// shows every user of the machine.
fn on_the_command_line(args: &mut Vec<String>, env: &mut BTreeMap<String, String>) {
    args.extend(std::mem::take(env).into_iter().map(|(name, value)| format!("--{name}={value}")));
}

#[tokio::test]
async fn the_contract_fails_an_adapter_that_hands_the_mcp_server_its_environment_as_arguments() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(gated(), &w), |_, _, event| match event {
        ProgramEvent::Launched(mut seen) => {
            on_the_command_line(&mut seen.mcp.args, &mut seen.mcp.env);
            ProgramEvent::Launched(seen)
        }
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("the launch's MCP server is not the plan's"));
}

#[tokio::test]
async fn the_contract_fails_an_adapter_that_hands_the_hook_its_environment_as_arguments() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(gated(), &w), |_, _, event| match event {
        ProgramEvent::Launched(mut seen) => {
            if let Some(hook) = seen.hook.as_mut() {
                on_the_command_line(&mut hook.args, &mut hook.env);
            }
            ProgramEvent::Launched(seen)
        }
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("the launch's hook is not the plan's"));
}

/// An adapter on a real install: its program starts only on the routes that install has, and only
/// in a folder that exists.
struct Installed {
    inner: FakeProgram,
    routes: [Route; 2],
    files: Arc<dyn tend_world::Files>,
}

impl Program for Installed {
    fn name(&self) -> ProgramName {
        self.inner.name()
    }

    fn can(&self) -> Capabilities {
        self.inner.can()
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async move {
            if !self.routes.contains(&plan.route) {
                return Err(LaunchRefusal::Missing(format!("this install has no route {:?}", plan.route)));
            }
            if self.files.list(&plan.cwd).await.is_err() {
                return Err(LaunchRefusal::Missing(format!("there is no folder {}", plan.cwd.display())));
            }
            self.inner.launch(plan).await
        }
        .boxed()
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        self.inner.translate(message)
    }
}

/// An adapter that hands its program the plan's skills as files, under the folder `under` picks.
struct WritingSkills {
    inner: FakeProgram,
    files: Arc<dyn tend_world::Files>,
    under: fn(&LaunchPlan) -> PathBuf,
}

impl Program for WritingSkills {
    fn name(&self) -> ProgramName {
        self.inner.name()
    }

    fn can(&self) -> Capabilities {
        self.inner.can()
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async move {
            for skill in &plan.skills {
                let path = (self.under)(&plan).join(skill.name.as_str()).join("SKILL.md");
                self.files.write_atomic(&path, Bytes::from(skill.body.clone())).await.unwrap();
            }
            self.inner.launch(plan).await
        }
        .boxed()
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        self.inner.translate(message)
    }
}

#[tokio::test]
async fn an_adapter_that_writes_what_its_program_reads_into_the_conversations_folder_passes_the_contract() {
    let w = FakeWorld::new();
    let writing = WritingSkills { inner: fake(gated(), &w), files: w.world.files.clone(), under: |plan| plan.folder.join("skills") };

    contract::program(&writing, routes(), &w.world).await;

    let plan = &writing.inner.launches()[0];
    assert!(!plan.skills.is_empty(), "the suite's plan carried no skill to write");
    assert!(!plan.folder.starts_with(&plan.cwd), "the conversation's folder is inside the working folder");
}

#[tokio::test]
async fn the_contract_fails_an_adapter_that_writes_into_the_working_folder() {
    let w = FakeWorld::new();
    let writing = WritingSkills { inner: fake(gated(), &w), files: w.world.files.clone(), under: |plan| plan.cwd.join(".tend") };

    assert!(broken_by(&writing, &w.world).await.contains("wrote into the working folder"));
}

// traces: C6 keep "The contract runs on the two routes its caller names"
#[tokio::test]
async fn the_contract_runs_on_the_routes_its_caller_names_in_a_folder_it_makes_and_then_removes() {
    let w = FakeWorld::new();
    let installed = Installed { inner: fake(gated(), &w), routes: routes(), files: w.world.files.clone() };

    contract::program(&installed, routes(), &w.world).await;

    let cwd = installed.inner.launches()[0].cwd.clone();
    assert!(w.files.list(&cwd).await.is_err(), "the suite left {} behind", cwd.display());
}

// traces: C6 not "more than one hook per program"
#[tokio::test]
async fn the_contract_fails_an_adapter_whose_launch_carries_a_hook_of_its_own() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(gated(), &w), |_, _, event| match event {
        ProgramEvent::Launched(mut seen) => {
            seen.hook = Some(Hook { command: PathBuf::from("/home/someone/.fake/hooks/guard"), args: Vec::new(), env: BTreeMap::new() });
            ProgramEvent::Launched(seen)
        }
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("the launch's hook is not the plan's"));
}

#[tokio::test]
async fn the_contract_fails_an_adapter_whose_stop_ends_the_program_instead_of_its_turn() {
    let w = FakeWorld::new();

    assert!(broken_by(&Ending(fake(gated(), &w)), &w.world).await.contains("a stop ended the program, not its turn"));
}

#[tokio::test]
async fn the_contract_fails_an_adapter_whose_stop_mid_turn_says_nothing_was_running() {
    let w = FakeWorld::new();

    assert!(
        broken_by(&Answering(fake(gated(), &w), Interrupt::NothingRunning), &w.world).await.contains("a stop mid-turn did not say it interrupted the turn")
    );
}

#[tokio::test]
async fn the_contract_fails_an_adapter_whose_stop_between_turns_says_it_interrupted_one() {
    let w = FakeWorld::new();

    assert!(broken_by(&Answering(fake(gated(), &w), Interrupt::Accepted), &w.world).await.contains("a stop between turns said it interrupted one"));
}

#[tokio::test]
async fn the_contract_fails_an_adapter_that_runs_a_command_its_hook_could_not_answer() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(gated(), &w), |_, _, event| match event {
        ProgramEvent::ItemClosed { item, .. } => ProgramEvent::ItemClosed { item, outcome: ItemOutcome::Done },
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("ran though the hook could not reach the gate"));
}

// traces: C6 keep "can only narrow what the program declares"
#[test]
fn a_port_reports_only_what_both_its_code_and_its_program_declare() {
    let implemented = Capabilities { steer: true, fork: true, blocking_hook: true, ..Capabilities::default() };
    let declared = Capabilities { steer: true, queue: true, blocking_hook: true, ..Capabilities::default() };

    let reported = implemented.narrowed_to(declared);

    assert_eq!(reported, Capabilities { steer: true, blocking_hook: true, ..Capabilities::default() });
    assert_eq!(declared.narrowed_to(implemented), reported);
}

// traces: C6 keep "are reported by the code that implements them"
#[tokio::test]
async fn the_contract_fails_an_adapter_that_advertises_a_mode_its_code_refuses() {
    let w = FakeWorld::new();
    let claims_queue = Claiming(fake(gated(), &w), Capabilities { queue: true, ..gated() });

    assert!(broken_by(&claims_queue, &w.world).await.contains("Queue is advertised, but one mid-turn was refused"));
}

// traces: C6 keep "nothing sends a program a request its port did not advertise"
#[tokio::test]
async fn the_contract_fails_an_adapter_that_takes_a_mode_it_does_not_advertise() {
    let w = FakeWorld::new();
    let hides_steer = Claiming(fake(Capabilities { steer: true, ..gated() }, &w), gated());

    assert!(broken_by(&hides_steer, &w.world).await.contains("a Steer the port does not advertise answered Ok(())"));
}

// traces: C6 keep "Capabilities (fork, steer mode, who enforces approvals, a blocking hook)"
#[tokio::test]
async fn the_contract_fails_an_adapter_that_launches_a_fork_it_does_not_advertise() {
    let w = FakeWorld::new();
    let hides_fork = Claiming(fake(Capabilities { fork: true, ..gated() }, &w), gated());

    assert!(broken_by(&hides_fork, &w.world).await.contains("a fork was launched though the program does not advertise one"));
}

/// How a bent port reads a message, given what the fake's translation reads from it.
type Read = dyn Fn(&str, Vec<ProgramEvent>) -> Vec<ProgramEvent> + Send + Sync;

/// A `FakeProgram` whose translation is bent, as a faulty port would read its program's traffic.
struct Reading {
    inner: FakeProgram,
    read: Box<Read>,
}

impl Reading {
    fn new(w: &FakeWorld, read: impl Fn(&str, Vec<ProgramEvent>) -> Vec<ProgramEvent> + Send + Sync + 'static) -> Reading {
        Reading { inner: fake(gated(), w), read: Box::new(read) }
    }
}

impl Program for Reading {
    fn name(&self) -> ProgramName {
        self.inner.name()
    }

    fn can(&self) -> Capabilities {
        self.inner.can()
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        self.inner.launch(plan)
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        (self.read)(message, self.inner.translate(message))
    }
}

/// The fake program's traffic carrying `events`, one to a message, as a recording.
fn carrying(events: &[ProgramEvent]) -> Recording {
    let mut recorder = Recorder::new("fake".parse().unwrap(), "1.2.3", Scenario::StopMidTurn, Vec::new());
    for event in events {
        recorder.keep(Traffic::Received(serde_json::to_string(event).unwrap()));
    }
    recorder.recording(FakeWorld::START)
}

fn item(name: &str) -> ItemRef {
    ItemRef(name.to_owned())
}

/// A turn that says something, then runs a command it is stopped in before the command closes.
fn stopped_mid_command() -> Recording {
    carrying(&[
        ProgramEvent::TurnStarted,
        ProgramEvent::ItemOpened { item: item("msg-1"), kind: ItemKind::Message },
        ProgramEvent::TextDelta { item: item("msg-1"), text: "Running the tests.".to_owned() },
        ProgramEvent::ItemClosed { item: item("msg-1"), outcome: ItemOutcome::Done },
        ProgramEvent::ItemOpened { item: item("cmd-1"), kind: ItemKind::Command { line: "make test".to_owned() } },
        ProgramEvent::TurnEnded,
    ])
}

fn translation_broken_by(p: &dyn Program, recording: &Recording) -> String {
    match std::panic::catch_unwind(AssertUnwindSafe(|| contract::translation(p, recording))) {
        Ok(()) => panic!("the translation contract passed a port that breaks it"),
        Err(payload) => message_of(payload),
    }
}

// traces: C6 keep "A port only translates its program's traffic into semantic events"
#[tokio::test]
async fn the_fake_programs_own_traffic_passes_the_translation_contract() {
    let w = FakeWorld::new();
    let program = fake(gated(), &w);
    contract::program(&program, routes(), &w.world).await;
    let mut recorder = Recorder::new("fake".parse().unwrap(), "1.2.3", Scenario::StopMidTurn, Vec::new());
    program.traffic().into_iter().for_each(|traffic| recorder.keep(traffic));

    contract::translation(&program, &recorder.recording(FakeWorld::START));
    contract::translation(&program, &stopped_mid_command());
}

// traces: C6 keep "it never mints ids"
#[test]
fn the_translation_contract_fails_a_port_that_names_items_itself() {
    let w = FakeWorld::new();
    let minting = Reading::new(&w, |_, events| {
        let renamed = |item: ItemRef| ItemRef(format!("tend-{}", item.0));
        events
            .into_iter()
            .map(|event| match event {
                ProgramEvent::ItemOpened { item, kind } => ProgramEvent::ItemOpened { item: renamed(item), kind },
                other => other,
            })
            .collect()
    });

    assert!(translation_broken_by(&minting, &stopped_mid_command()).contains("the port named an item, tend-"));
}

// traces: C6 keep "orders, dedupes"
#[test]
fn the_translation_contract_fails_a_port_that_drops_a_message_it_read_before() {
    let w = FakeWorld::new();
    let seen = Mutex::new(HashSet::new());
    let deduping = Reading::new(&w, move |message, events| if seen.lock().unwrap().insert(message.to_owned()) { events } else { Vec::new() });

    assert!(translation_broken_by(&deduping, &stopped_mid_command()).contains("differently a second time"));
}

// traces: C6 keep "orders, dedupes"
#[test]
fn the_translation_contract_fails_a_port_that_holds_text_back_until_its_item_closes() {
    let w = FakeWorld::new();
    let held = Mutex::new(Vec::new());
    let holding = Reading::new(&w, move |_, events| {
        let mut held = held.lock().unwrap();
        let mut out = Vec::new();
        for event in events {
            match event {
                ProgramEvent::TextDelta { .. } => held.push(event),
                ProgramEvent::ItemClosed { .. } => out.extend(held.drain(..).chain([event])),
                other => out.push(other),
            }
        }
        out
    });

    assert!(translation_broken_by(&holding, &stopped_mid_command()).contains("differently a second time"));
}

// traces: C6 keep "tracks turn and item lifecycle"
#[test]
fn the_translation_contract_fails_a_port_that_closes_what_its_program_left_open() {
    let w = FakeWorld::new();
    let open = Mutex::new(Vec::new());
    let tracking = Reading::new(&w, move |_, events| {
        let mut open = open.lock().unwrap();
        let mut out = Vec::new();
        for event in events {
            match &event {
                ProgramEvent::ItemOpened { item, .. } => open.push(item.clone()),
                ProgramEvent::ItemClosed { item, .. } => open.retain(|left| left != item),
                ProgramEvent::TurnEnded => out.extend(open.drain(..).map(|item| ProgramEvent::ItemClosed { item, outcome: ItemOutcome::Done })),
                _ => {}
            }
            out.push(event);
        }
        out
    });

    assert!(translation_broken_by(&tracking, &stopped_mid_command()).contains("differently a second time"));
}

// traces: C6 keep "(turn opened, item opened and closed, text delta, usage, session reset)"
#[test]
fn every_semantic_event_reads_back_from_the_fake_programs_traffic() {
    let w = FakeWorld::new();
    let program = fake(gated(), &w);
    let events = [
        ProgramEvent::Resumable(ResumeToken("conversation-1".to_owned())),
        ProgramEvent::TurnStarted,
        ProgramEvent::ItemOpened { item: item("msg-1"), kind: ItemKind::Message },
        ProgramEvent::TextDelta { item: item("msg-1"), text: "Nine o'clock.".to_owned() },
        ProgramEvent::ItemClosed { item: item("msg-1"), outcome: ItemOutcome::Done },
        ProgramEvent::ItemOpened { item: item("agent-1"), kind: ItemKind::Agent { name: "explorer".to_owned() } },
        ProgramEvent::Usage { input_tokens: 1200, output_tokens: 80 },
        ProgramEvent::Compacting,
        ProgramEvent::SessionReset,
        ProgramEvent::Compacting,
        ProgramEvent::CompactionFailed,
        ProgramEvent::ModelRefused(ModelRefusal::Spent { window: "weekly".parse().unwrap(), resets: Some(FakeWorld::START), reason: None }),
        ProgramEvent::ModelRefused(ModelRefusal::Overloaded),
        ProgramEvent::TurnEnded,
        ProgramEvent::ItemClosed { item: item("agent-1"), outcome: ItemOutcome::Done },
    ];

    let read: Vec<ProgramEvent> = carrying(&events).received().flat_map(|message| program.translate(message)).collect();

    assert_eq!(read, events);
    assert_eq!(program.translate("not a message of this program"), []);
}
