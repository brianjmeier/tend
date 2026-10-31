//! K5's edge tests on C6: what P1-P4 (the program adapters) and D6 (models) need from the program
//! port. Each adapter lives outside this crate, so every test drives the port from outside it: an
//! adapter here wraps `FakeProgram` the way P1-P4 wrap their program, and the contract must pass the
//! faithful wrapper and fail every bent one.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::{BTreeMap, HashSet};
use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use futures::{FutureExt, StreamExt};
use tend_programs::record::{self, FixtureFault, REDACTED, Recorder, Recording, Scenario, Traffic};
use tend_programs::{
    BoxFuture, Capabilities, Credential, Delivery, FILES_GIVE, FakeProgram, FakeTurnEvents, Guidance, Hook, ItemRef, LaunchPlan, LaunchRefusal, McpServer,
    ModelId, Program, ProgramEvent, ProgramName, Route, Running, SessionId, Step, TurnEvent, TurnEvents,
};
use tend_world::FakeWorld;

const EVERYTHING: Capabilities =
    Capabilities { steer: true, queue: true, follow_up: true, own_approval_asks: true, blocking_hook: true, tools_list_changed: true, fork: true };

fn name() -> ProgramName {
    ProgramName::parse("pi").unwrap()
}

/// The models the install under test has, as P1-P4 name them to the contract when they run it by hand.
const MODELS: [&str; 2] = ["claude-opus-5-5", "claude-sonnet-5"];

fn route(model: &str) -> Route {
    Route { program: name(), credential: Credential::Own, model: Some(ModelId::parse(model).unwrap()), effort: None }
}

fn routes() -> [Route; 2] {
    MODELS.map(route)
}

fn helper() -> McpServer {
    McpServer { command: PathBuf::from("/Applications/Tend.app/Contents/MacOS/tend-helper"), args: vec!["mcp".into()], env: BTreeMap::new() }
}

fn plan() -> LaunchPlan {
    LaunchPlan {
        cwd: PathBuf::from("/work/session"),
        folder: PathBuf::from("/tend/conversations/session"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: route("opus"),
        mcp: helper(),
        hook: None,
        resume: None,
    }
}

/// What a bent adapter does to the plan before its program sees it: the plan, how many launches came
/// before this one, and the model of the first launch.
type Bend = fn(&mut LaunchPlan, usize, &Route);

fn faithful(_: &mut LaunchPlan, _: usize, _: &Route) {}

/// An adapter as P1-P4 write one: it reports its own capabilities and launches its program.
struct Adapter {
    program: FakeProgram,
    can: Capabilities,
    bend: Bend,
    launches: Mutex<Vec<Route>>,
}

impl Adapter {
    /// Its program does what the contract's prompt asks: runs a command, and calls one of Tend's tools.
    fn new(declared: Capabilities, reported: Capabilities, bend: Bend, w: &FakeWorld) -> Adapter {
        let program = FakeProgram::new(name(), declared, w.world.clone());
        program.play(vec![Step::Run("true".into()), Step::Call("hours.now".into())]);
        Adapter { program, can: reported, bend, launches: Mutex::new(Vec::new()) }
    }
}

impl Program for Adapter {
    fn name(&self) -> ProgramName {
        self.program.name()
    }

    fn can(&self) -> Capabilities {
        self.can
    }

    fn launch(&self, mut plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        let (before, first) = {
            let mut launches = self.launches.lock().unwrap();
            launches.push(plan.route.clone());
            (launches.len() - 1, launches[0].clone())
        };
        (self.bend)(&mut plan, before, &first);
        self.program.launch(plan)
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        self.program.translate(message)
    }
}

async fn contract_fails(p: &dyn Program, w: &FakeWorld) -> bool {
    AssertUnwindSafe(tend_programs::contract::program(p, routes(), &w.world)).catch_unwind().await.is_err()
}

#[tokio::test]
async fn an_adapter_outside_the_crate_that_launches_its_program_faithfully_passes_the_contract() {
    for can in [EVERYTHING, Capabilities::default()] {
        let w = FakeWorld::new();
        let adapter = Adapter::new(can, can, faithful, &w);
        assert!(!contract_fails(&adapter, &w).await, "a faithful adapter with {can:?} fails the contract");
    }
}

/// An adapter on a real install: its program starts only on the models that install has, as P1-P4
/// run the contract by hand.
struct Installed {
    adapter: Adapter,
    models: [&'static str; 2],
}

impl Program for Installed {
    fn name(&self) -> ProgramName {
        self.adapter.name()
    }

    fn can(&self) -> Capabilities {
        self.adapter.can()
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        if plan.route.model.as_ref().is_some_and(|model| self.models.contains(&model.as_str())) {
            self.adapter.launch(plan)
        } else {
            futures::future::ready(Err(LaunchRefusal::Missing(format!("this install has no model {:?}", plan.route.model)))).boxed()
        }
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        self.adapter.translate(message)
    }
}

#[tokio::test]
async fn the_contract_runs_on_models_the_install_under_test_has() {
    let w = FakeWorld::new();
    let installed = Installed { adapter: Adapter::new(EVERYTHING, EVERYTHING, faithful, &w), models: MODELS };
    assert!(!contract_fails(&installed, &w).await, "the contract launches on models it makes up, which no real install has");
}

#[tokio::test]
async fn an_adapter_that_drops_the_hook_it_declares_fails_the_contract() {
    let w = FakeWorld::new();
    let declared = Capabilities { blocking_hook: false, ..EVERYTHING };
    let adapter = Adapter::new(declared, EVERYTHING, |plan, _, _| plan.hook = None, &w);
    assert!(contract_fails(&adapter, &w).await);
}

#[tokio::test]
async fn an_adapter_without_a_blocking_hook_that_launches_one_fails_the_contract() {
    let w = FakeWorld::new();
    let reported = Capabilities { blocking_hook: false, own_approval_asks: false, ..EVERYTHING };
    let adapter = Adapter::new(
        EVERYTHING,
        reported,
        |plan, _, _| plan.hook = Some(Hook { command: helper().command, args: vec!["hook".into()], env: BTreeMap::new() }),
        &w,
    );
    assert!(contract_fails(&adapter, &w).await);
}

#[tokio::test]
async fn an_adapter_that_offers_tools_through_another_server_fails_the_contract() {
    let w = FakeWorld::new();
    let adapter = Adapter::new(
        EVERYTHING,
        EVERYTHING,
        |plan, _, _| plan.mcp = McpServer { command: PathBuf::from("/opt/pi-extension/tend-tools"), args: Vec::new(), env: BTreeMap::new() },
        &w,
    );
    assert!(contract_fails(&adapter, &w).await);
}

#[tokio::test]
async fn an_adapter_whose_relaunch_names_another_mcp_server_fails_the_contract() {
    let w = FakeWorld::new();
    let adapter = Adapter::new(
        EVERYTHING,
        EVERYTHING,
        |plan, before, _| {
            if before > 0 {
                plan.mcp.args.push("--relaunch".into());
            }
        },
        &w,
    );
    assert!(contract_fails(&adapter, &w).await, "the contract never relaunches, so a relaunch that loses the helper passes");
}

#[tokio::test]
async fn an_adapter_whose_mcp_server_follows_the_model_fails_the_contract() {
    let w = FakeWorld::new();
    let adapter = Adapter::new(
        EVERYTHING,
        EVERYTHING,
        |plan, _, first| {
            if &plan.route != first {
                plan.mcp.args.push(format!("--model={:?}", plan.route.model));
            }
        },
        &w,
    );
    assert!(contract_fails(&adapter, &w).await, "the contract launches on one model only, so an MCP server that follows the model passes");
}

#[tokio::test]
async fn an_adapter_whose_launch_loses_the_files_give_trigger_fails_the_contract() {
    let w = FakeWorld::new();
    let adapter = Adapter::new(EVERYTHING, EVERYTHING, |plan, _, _| plan.guidance.items.retain(|item| item != FILES_GIVE), &w);
    assert!(contract_fails(&adapter, &w).await);
}

#[tokio::test]
async fn an_adapter_that_advertises_steer_its_program_refuses_fails_the_contract() {
    let w = FakeWorld::new();
    let declared = Capabilities { steer: false, ..EVERYTHING };
    let adapter = Adapter::new(declared, EVERYTHING, faithful, &w);
    assert!(contract_fails(&adapter, &w).await);
}

#[tokio::test]
async fn an_adapter_that_sends_a_mode_it_does_not_advertise_fails_the_contract() {
    let w = FakeWorld::new();
    let reported = Capabilities { queue: false, ..EVERYTHING };
    let adapter = Adapter::new(EVERYTHING, reported, faithful, &w);
    assert!(contract_fails(&adapter, &w).await);
}

#[tokio::test]
async fn an_adapter_that_forks_without_advertising_fork_fails_the_contract() {
    let w = FakeWorld::new();
    let reported = Capabilities { fork: false, ..EVERYTHING };
    let adapter = Adapter::new(EVERYTHING, reported, faithful, &w);
    assert!(contract_fails(&adapter, &w).await);
}

#[test]
fn what_an_adapter_reports_only_narrows_what_its_program_declares() {
    assert_eq!(EVERYTHING.narrowed_to(Capabilities::default()), Capabilities::default());
    assert_eq!(Capabilities::default().narrowed_to(EVERYTHING), Capabilities::default());
    let declared = Capabilities { steer: true, fork: true, ..Capabilities::default() };
    let implemented = Capabilities { steer: true, queue: true, ..Capabilities::default() };
    assert_eq!(implemented.narrowed_to(declared), Capabilities { steer: true, ..Capabilities::default() });
}

#[test]
fn tend_guidance_names_where_the_tools_are_and_the_files_give_trigger() {
    let tools_at = "the tools under `mcp__tend__`, as ~/.claude.json lists them";
    let rendered = Guidance::tend().render(tools_at);
    assert!(rendered.contains(tools_at));
    assert!(rendered.contains(FILES_GIVE));
}

/// A run of the fake as a recording, and every event the run reported.
async fn recorded_run(w: &FakeWorld) -> (FakeProgram, Recording, Vec<ProgramEvent>) {
    let program = FakeProgram::new(name(), Capabilities::default(), w.world.clone());
    program.play(vec![Step::Say("hello there".into()), Step::Call("files.give".into())]);
    let mut running = program.launch(plan()).await.unwrap();
    running.deliver(Delivery::prompt("go")).await.unwrap();
    let mut reported = Vec::new();
    {
        let mut events = running.events();
        while let Some(event) = events.next().await {
            let ended = event == ProgramEvent::TurnEnded;
            reported.push(event);
            if ended {
                break;
            }
        }
    }
    let mut recorder = Recorder::new(name(), "0.0.0", Scenario::ALL[0], Vec::new());
    for traffic in program.traffic() {
        recorder.keep(traffic);
    }
    (program, recorder.recording(FakeWorld::START), reported)
}

#[tokio::test]
async fn a_recorded_run_replays_through_translate_into_the_events_it_reported() {
    let w = FakeWorld::new();
    let (program, recording, reported) = recorded_run(&w).await;
    assert!(reported.iter().any(|e| matches!(e, ProgramEvent::TextDelta { .. })), "the run said nothing: {reported:?}");
    assert_eq!(record::replay(&program, &recording), reported);
}

#[tokio::test]
async fn a_faithful_translation_passes_the_translation_contract() {
    let w = FakeWorld::new();
    let (program, recording, _) = recorded_run(&w).await;
    tend_programs::contract::translation(&program, &recording);
}

/// A port that keeps account of what it has read: the second time a message comes, it says nothing.
struct Deduping(FakeProgram, Mutex<HashSet<String>>);

/// A port that mints its own item names instead of the program's.
struct Minting(FakeProgram);

macro_rules! launches_inner {
    () => {
        fn name(&self) -> ProgramName {
            self.0.name()
        }
        fn can(&self) -> Capabilities {
            self.0.can()
        }
        fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
            self.0.launch(plan)
        }
    };
}

impl Program for Deduping {
    launches_inner!();
    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        if self.1.lock().unwrap().insert(message.to_owned()) { self.0.translate(message) } else { Vec::new() }
    }
}

impl Program for Minting {
    launches_inner!();
    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        self.0
            .translate(message)
            .into_iter()
            .map(|event| match event {
                ProgramEvent::ItemOpened { kind, .. } => ProgramEvent::ItemOpened { item: ItemRef("tend-1".into()), kind },
                ProgramEvent::TextDelta { text, .. } => ProgramEvent::TextDelta { item: ItemRef("tend-1".into()), text },
                ProgramEvent::ItemClosed { outcome, .. } => ProgramEvent::ItemClosed { item: ItemRef("tend-1".into()), outcome },
                other => other,
            })
            .collect()
    }
}

#[tokio::test]
async fn a_port_that_dedupes_what_it_reads_fails_the_translation_contract() {
    let w = FakeWorld::new();
    let (program, recording, _) = recorded_run(&w).await;
    let port = Deduping(program, Mutex::new(HashSet::new()));
    assert!(std::panic::catch_unwind(AssertUnwindSafe(|| tend_programs::contract::translation(&port, &recording))).is_err());
}

#[tokio::test]
async fn a_port_that_mints_item_names_fails_the_translation_contract() {
    let w = FakeWorld::new();
    let (program, recording, _) = recorded_run(&w).await;
    let port = Minting(program);
    assert!(std::panic::catch_unwind(AssertUnwindSafe(|| tend_programs::contract::translation(&port, &recording))).is_err());
}

#[tokio::test]
async fn a_recording_written_by_the_recorder_reads_back_with_every_secret_redacted() {
    let w = FakeWorld::new();
    let key = "sk-litellm-0123456789";
    let mut recorder = Recorder::new(name(), "1.4.2", Scenario::ALL[9], vec![String::new(), "sk-litellm".into(), key.into()]);
    recorder.keep(Traffic::Sent(format!("{{\"apiKey\":\"{key}\",\"prompt\":\"go\"}}")));
    recorder.keep(Traffic::Received("{\"error\":401}".into()));
    let at = Path::new("/fixtures/pi/auth-failure.json");
    recorder.write(&*w.files, at, FakeWorld::START).await.unwrap();

    let bytes = tend_world::Files::read(&*w.files, at).await.unwrap();
    let text = String::from_utf8(bytes.to_vec()).unwrap();
    assert!(!text.contains("sk-litellm"), "a secret, or a piece of one, reached the fixture: {text}");
    let recording = Recording::parse(&bytes).unwrap();
    assert_eq!(recording, recorder.recording(FakeWorld::START));
    assert_eq!(recording.traffic[0], Traffic::Sent(format!("{{\"apiKey\":\"{REDACTED}\",\"prompt\":\"go\"}}")));
    assert_eq!(recording.traffic[1], Traffic::Received("{\"error\":401}".into()), "an empty secret redacted everything");
}

#[tokio::test]
async fn a_hand_edited_fixture_is_refused() {
    let w = FakeWorld::new();
    let mut recorder = Recorder::new(name(), "1.4.2", Scenario::ALL[0], Vec::new());
    recorder.keep(Traffic::Received("{\"type\":\"turn_end\"}".into()));
    let at = Path::new("/fixtures/pi/approval.json");
    recorder.write(&*w.files, at, FakeWorld::START).await.unwrap();
    let bytes = tend_world::Files::read(&*w.files, at).await.unwrap();
    let edited = String::from_utf8(bytes.to_vec()).unwrap().replace("turn_end", "turn_start");
    assert!(matches!(Recording::parse(edited.as_bytes()), Err(FixtureFault::Edited { .. })));
}

#[test]
fn every_port_records_the_same_eleven_scenarios() {
    let distinct: HashSet<String> = Scenario::ALL.iter().map(|s| format!("{s:?}")).collect();
    assert_eq!(distinct.len(), 11);
}

#[test]
fn a_listed_difference_names_its_program_and_reason() {
    let difference = record::Difference::new(name(), Scenario::ALL[0], "approvals come from the hook", "pi has no approval prompt of its own");
    assert_eq!(difference.program(), &name());
    assert_eq!(difference.why(), "pi has no approval prompt of its own");
}

#[tokio::test]
async fn a_switch_between_turns_is_recorded_and_lands_at_once() {
    let turns = FakeTurnEvents::default();
    let session = SessionId::parse("s-1").unwrap();
    let to = route("sonnet");
    let mut events = turns.subscribe();
    turns.switch(&session, to.clone()).await.unwrap();
    assert_eq!(turns.switches(), vec![(session.clone(), to.clone())]);
    assert_eq!(events.next().await, Some((session, TurnEvent::Switched(to))));
}

#[tokio::test]
async fn a_switch_asked_mid_turn_lands_only_after_the_turn_ends() {
    let turns = FakeTurnEvents::default();
    let session = SessionId::parse("s-1").unwrap();
    let to = route("sonnet");
    let mut events = turns.subscribe();
    turns.send(session.clone(), TurnEvent::Started);
    let switched = turns.switch(&session, to.clone());
    turns.send(session.clone(), TurnEvent::Ended);
    switched.await.unwrap();
    let seen: Vec<TurnEvent> = events.by_ref().take(3).map(|(_, e)| e).collect().await;
    assert_eq!(seen, vec![TurnEvent::Started, TurnEvent::Ended, TurnEvent::Switched(to)], "the switch landed mid-turn");
}
