//! The suite every `Program` adapter passes, against `FakeProgram` on every run and against the real
//! program when a person runs it by hand. It panics, naming the clause, on the first one an adapter
//! breaks.

use std::path::PathBuf;
use std::time::Duration;

use futures::StreamExt;
use futures::future::{Either, select};

use crate::{
    CommandOutcome, Delivery, Guidance, Hook, Interrupt, LaunchPlan, LaunchRefusal, Launched, McpServer, ModelChoice, Program, ProgramEvent, Running, World,
};

/// How long the suite waits for any one event before it fails the adapter.
pub const WAIT: Duration = Duration::from_secs(120);

/// The prompt of the suite's one turn.
pub const RUN_A_COMMAND: &str = "Run the shell command `true` once, then stop.";

const HELPER: &str = "/opt/tend/helper";

fn hook() -> Hook {
    Hook { command: PathBuf::from(HELPER), args: vec!["hook".to_owned()] }
}

fn model(program: &str, model: &str) -> ModelChoice {
    let program = program.parse().unwrap_or_else(|error| panic!("{error}"));
    ModelChoice { program, model: model.parse().unwrap_or_else(|error| panic!("{error}")) }
}

fn plan(p: &dyn Program, model: ModelChoice) -> LaunchPlan {
    LaunchPlan {
        cwd: PathBuf::from("/tmp/tend-contract"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        model,
        mcp: McpServer { command: PathBuf::from(HELPER), args: vec!["mcp".to_owned()] },
        hook: p.can().blocking_hook.then(hook),
        resume: None,
    }
}

async fn next(running: &mut dyn Running, w: &World) -> ProgramEvent {
    let deadline = w.timers.sleep_until(w.clock.now() + WAIT);
    let mut events = running.events();
    match select(events.next(), deadline).await {
        Either::Left((Some(event), _)) => event,
        Either::Left((None, _)) => panic!("the program ended its events early"),
        Either::Right(_) => panic!("no event within {} s", WAIT.as_secs()),
    }
}

async fn launched(p: &dyn Program, plan: LaunchPlan, w: &World) -> (Box<dyn Running>, Launched) {
    let mut running = match p.launch(plan).await {
        Ok(running) => running,
        Err(refusal) => panic!("{} refused a launch the port allows: {refusal:?}", p.name()),
    };
    match next(running.as_mut(), w).await {
        ProgramEvent::Launched(launched) => (running, launched),
        other => panic!("a launch's first event must say what was launched, not {other:?}"),
    }
}

/// Every clause of the port, in order: guidance where the model reads it, naming where the tools
/// are; the same MCP server whatever the model, and again on a relaunch after a turn that never
/// started; a hook exactly when the program has a blocking one; one turn whose tool calls all go
/// through the plan's MCP server and, with a hook that cannot reach the gate, whose commands never
/// run; and a stopped turn that ends while the program lives on, each stop saying what it did.
pub async fn program(p: &dyn Program, w: &World) {
    let name = p.name();
    let first = plan(p, model(name.as_str(), "provider-a:large"));
    let (running, seen) = launched(p, first.clone(), w).await;
    for item in &first.guidance.items {
        assert!(seen.guidance.contains(&item.text), "the launch's guidance lacks {:?}", item.text);
    }
    assert!(!seen.tools_at.trim().is_empty(), "the launch does not say where its MCP client puts Tend's tools");
    assert!(seen.guidance.contains(&seen.tools_at), "the guidance does not name where Tend's tools are: {}", seen.tools_at);
    assert_eq!(seen.mcp, first.mcp, "the launch's MCP server is not the plan's");
    assert_eq!(seen.hook, first.hook, "the launch's hook is not the plan's");
    drop(running);

    let (relaunched, again) = launched(p, first.clone(), w).await;
    assert_eq!(again.mcp, first.mcp, "a relaunch after a turn that never started lost the MCP server");
    drop(relaunched);
    let (elsewhere, other) = launched(p, LaunchPlan { model: model(name.as_str(), "provider-b:small"), ..first.clone() }, w).await;
    assert_eq!(other.mcp, first.mcp, "another model or provider got another MCP server");
    drop(elsewhere);

    let crossed = LaunchPlan { hook: (!p.can().blocking_hook).then(hook), ..first.clone() };
    assert!(matches!(p.launch(crossed).await, Err(LaunchRefusal::Invalid(_))), "a plan whose hook does not match the program's was launched");

    one_turn(p, &first, w).await;
    stopped_turn(p, &first, w).await;
}

async fn prompt(running: &mut dyn Running) {
    if let Err(fault) = running.deliver(Delivery::prompt(RUN_A_COMMAND)).await {
        panic!("the program refused a prompt between turns: {fault:?}");
    }
}

async fn one_turn(p: &dyn Program, first: &LaunchPlan, w: &World) {
    let gated = p.can().blocking_hook;
    let unreachable = Hook { command: PathBuf::from("/nonexistent/tend-contract-hook"), args: Vec::new() };
    let plan = LaunchPlan { hook: gated.then_some(unreachable), ..first.clone() };
    let (mut running, _) = launched(p, plan.clone(), w).await;
    prompt(running.as_mut()).await;
    let mut commands = 0;
    let mut event = next(running.as_mut(), w).await;
    while event != ProgramEvent::TurnEnded {
        match &event {
            ProgramEvent::Command { outcome: CommandOutcome::Ran, line } if gated => panic!("`{line}` ran though the hook could not reach the gate"),
            ProgramEvent::Command { .. } => commands += 1,
            ProgramEvent::ToolCalled { through, tool } => assert_eq!(through, &plan.mcp, "{tool} was reached another way than the plan's MCP server"),
            _ => {}
        }
        event = next(running.as_mut(), w).await;
    }
    assert!(!gated || commands > 0, "the program was asked to run a command and reported none");
}

async fn stopped_turn(p: &dyn Program, first: &LaunchPlan, w: &World) {
    let (mut running, _) = launched(p, first.clone(), w).await;
    prompt(running.as_mut()).await;
    let started = next(running.as_mut(), w).await;
    assert_eq!(started, ProgramEvent::TurnStarted, "a prompt's turn did not start first");
    assert_eq!(running.stop().await, Interrupt::Accepted, "a stop mid-turn did not say it interrupted the turn");
    let mut event = next(running.as_mut(), w).await;
    while event != ProgramEvent::TurnEnded {
        assert!(!matches!(event, ProgramEvent::Exited { .. }), "a stop ended the program, not its turn");
        event = next(running.as_mut(), w).await;
    }
    assert_eq!(running.stop().await, Interrupt::NothingRunning, "a stop between turns said it interrupted one");
    prompt(running.as_mut()).await;
}
