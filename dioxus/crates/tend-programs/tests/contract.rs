#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use tend_programs::{
    BoxFuture, Capabilities, CommandOutcome, Delivery, DeliveryFault, FILES_GIVE, FakeProgram, Guidance, Hook, Interrupt, LaunchPlan, LaunchRefusal, Program,
    ProgramEvent, ProgramName, Running, Step, World, contract,
};
use tend_world::{Bytes, FakeWorld, Files};

fn gated() -> Capabilities {
    Capabilities { blocking_hook: true, ..Capabilities::default() }
}

fn fake(can: Capabilities, w: &FakeWorld) -> FakeProgram {
    let program = FakeProgram::new("fake".parse().unwrap(), can, w.world.clone());
    program.play(vec![Step::Run("true".to_owned()), Step::Call("hours.now".to_owned())]);
    program
}

/// The message the contract failed `p` with.
async fn broken_by(p: &dyn Program, w: &World) -> String {
    match AssertUnwindSafe(contract::program(p, w)).catch_unwind().await {
        Ok(()) => panic!("the contract passed an adapter that breaks it"),
        Err(payload) => payload.downcast_ref::<String>().cloned().or_else(|| payload.downcast_ref::<&str>().map(|text| (*text).to_owned())).unwrap_or_default(),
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

#[tokio::test]
async fn the_fake_program_with_a_blocking_hook_passes_the_contract() {
    let w = FakeWorld::new();

    contract::program(&fake(gated(), &w), &w.world).await;
}

#[tokio::test]
async fn the_fake_program_without_a_hook_passes_the_contract() {
    let w = FakeWorld::new();

    contract::program(&fake(Capabilities::default(), &w), &w.world).await;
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
    let items: Vec<String> = Guidance::tend().items.into_iter().map(|item| item.text).collect();

    assert!(items.contains(&FILES_GIVE.to_owned()));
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
        ProgramEvent::Launched(mut seen) if plan.model.model.as_str().starts_with("provider-b") => {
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

    contract::program(&fake(gated(), &w), &w.world).await;

    assert_eq!(w.files.read(setup).await.unwrap(), written);
    assert_eq!(w.files.list(Path::new("/home/someone/.fake")).await.unwrap(), vec![setup.to_path_buf()]);
}

// traces: C6 not "a tool path or transport particular to one program"
#[tokio::test]
async fn the_contract_fails_an_adapter_that_reaches_a_tool_another_way() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(gated(), &w), |_, _, event| match event {
        ProgramEvent::ToolCalled { mut through, tool } => {
            through.args = vec!["extension".to_owned()];
            ProgramEvent::ToolCalled { through, tool }
        }
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("reached another way than the plan's MCP server"));
}

// traces: C6 not "more than one hook per program"
#[tokio::test]
async fn the_contract_fails_an_adapter_whose_launch_carries_a_hook_of_its_own() {
    let w = FakeWorld::new();
    let bent = Bent::new(fake(gated(), &w), |_, _, event| match event {
        ProgramEvent::Launched(mut seen) => {
            seen.hook = Some(Hook { command: PathBuf::from("/home/someone/.fake/hooks/guard"), args: Vec::new() });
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
        ProgramEvent::Command { line, .. } => ProgramEvent::Command { line, outcome: CommandOutcome::Ran },
        other => other,
    });

    assert!(broken_by(&bent, &w.world).await.contains("ran though the hook could not reach the gate"));
}
