//! The suite every `Program` adapter passes, against `FakeProgram` on every run and against the real
//! program when a person runs it by hand. It panics, naming the clause, on the first one an adapter
//! breaks.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use futures::StreamExt;
use futures::future::{Either, ready, select};
use tend_world::Bytes;

use crate::record::Recording;
use crate::{
    Delivery, DeliveryFault, Guidance, Hook, Interrupt, ItemKind, ItemOutcome, ItemRef, LaunchPlan, LaunchRefusal, Launched, McpServer, Mode, Program,
    ProgramEvent, Resume, ResumeToken, Route, Running, Skill, SkillName, World,
};

/// How long the suite waits for any one event before it fails the adapter.
pub const WAIT: Duration = Duration::from_secs(120);

/// The prompt of the suite's one turn.
pub const RUN_A_COMMAND: &str = "Run the shell command `true` once, then stop.";

/// What the suite delivers into a running turn.
pub const THEN_STOP: &str = "Then stop.";

/// The helper the suite's plans name, at a path no machine has: its hook never reaches the gate.
const HELPER: &str = "/nonexistent/tend-contract-helper";

/// What the suite marks its working folder with; a launch adds nothing beside it.
const MARKER: &str = ".tend-contract";

/// The helper's environment in the suite's launches: a session credential no daemon holds.
fn env() -> BTreeMap<String, String> {
    BTreeMap::from([("TEND_SESSION_TOKEN".to_owned(), "0123456789abcdef0123456789abcdef".to_owned())])
}

fn hook() -> Hook {
    Hook { command: PathBuf::from(HELPER), args: vec!["hook".to_owned()], env: env() }
}

/// The skill every launch of the suite carries, so a port that hands its program skills as files
/// writes one.
fn skill() -> Skill {
    let body = "---\nname: tend-contract\ndescription: Tend's contract suite carries it to see where a launch writes it. Never use it.\n---\n";
    Skill { name: SkillName::from_static("tend-contract"), body: body.to_owned() }
}

/// A plan whose working folder and conversation's folder are side by side in `root`.
fn plan(p: &dyn Program, route: Route, root: &Path) -> LaunchPlan {
    LaunchPlan {
        declared: Default::default(),
        cwd: root.join("work"),
        folder: root.join("conversation"),
        guidance: Guidance::tend(),
        skills: vec![skill()],
        route,
        mcp: McpServer { command: PathBuf::from(HELPER), args: vec!["mcp".to_owned()], env: env() },
        hook: p.can().gated().then(hook),
        resume: None,
    }
}

/// A new folder for the suite's launches, made through `w.files` so that it exists on whatever
/// machine the suite runs, with the working folder in it.
async fn folder(w: &World) -> PathBuf {
    let root = PathBuf::from(format!("/tmp/tend-contract-{}", w.ids.mint()));
    let made = w.files.write_atomic(&root.join("work").join(MARKER), Bytes::new()).await;
    made.unwrap_or_else(|error| panic!("the suite could not make its folder {}: {error}", root.display()));
    root
}

async fn next(running: &mut dyn Running, w: &World) -> ProgramEvent {
    let deadline = w.timers.sleep_until(w.clock.now() + WAIT);
    let mut events = running.events().filter(|event| ready(!matches!(event, ProgramEvent::Resumable(_))));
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

/// Every clause of the port, in order, on the two routes `on` names, which the install under test
/// has, in a folder the suite makes through `w.files` and removes after: nothing written into the
/// working folder, the person's worktree, by a launch whose plan carries a skill (what the program
/// reads at launch goes in the conversation's folder); guidance where the model reads it, naming
/// where the tools are; the plan's MCP server, its environment included, the same
/// on either route and again on a relaunch after a turn that never started; the plan's hook,
/// exactly when the program is gated, and a fork only when it advertises one; one turn whose
/// commands, with a hook that cannot reach the gate, never run when they wait on it; a stopped
/// turn that ends while the program lives on, each stop saying what it did; and each delivery mode
/// taken mid-turn exactly when advertised. A program that advertises a fork is not asked for one, and the suite
/// reads past the program naming its conversation, until P1-P4 settle when each program names it.
pub async fn program(p: &dyn Program, on: [Route; 2], w: &World) {
    let [route, other_route] = on;
    assert_ne!(route, other_route, "the suite needs two routes to tell an MCP server that follows the route");
    let root = folder(w).await;
    let first = plan(p, route, &root);
    let (running, seen) = launched(p, first.clone(), w).await;
    let beside = w.files.list(&first.cwd).await.unwrap_or_else(|error| panic!("the suite could not list {}: {error}", first.cwd.display()));
    assert_eq!(beside, [first.cwd.join(MARKER)], "the launch wrote into the working folder, the person's worktree, not the conversation's folder");
    for item in &first.guidance.items {
        assert!(seen.guidance.contains(item), "the launch's guidance lacks {item:?}");
    }
    assert!(!seen.tools_at.trim().is_empty(), "the launch does not say where its MCP client puts Tend's tools");
    assert!(seen.guidance.contains(&seen.tools_at), "the guidance does not name where Tend's tools are: {}", seen.tools_at);
    assert_eq!(seen.mcp, first.mcp, "the launch's MCP server is not the plan's");
    assert_eq!(seen.hook, first.hook, "the launch's hook is not the plan's");
    drop(running);

    let (relaunched, again) = launched(p, first.clone(), w).await;
    assert_eq!(again.mcp, first.mcp, "a relaunch after a turn that never started lost the MCP server");
    drop(relaunched);
    let (elsewhere, other) = launched(p, LaunchPlan { route: other_route, ..first.clone() }, w).await;
    assert_eq!(other.mcp, first.mcp, "another model or provider got another MCP server");
    drop(elsewhere);

    let crossed = LaunchPlan { hook: (!p.can().gated()).then(hook), ..first.clone() };
    assert!(matches!(p.launch(crossed).await, Err(LaunchRefusal::Invalid(_))), "a plan whose hook does not match the program's was launched");
    if !p.can().fork {
        let fork = LaunchPlan { resume: Some(Resume::Fork(ResumeToken("tend-contract".to_owned()))), ..first.clone() };
        assert!(matches!(p.launch(fork).await, Err(LaunchRefusal::Invalid(_))), "a fork was launched though the program does not advertise one");
    }

    one_turn(p, &first, w).await;
    stopped_turn(p, &first, w).await;
    modes(p, &first, w).await;
    let removed = w.files.remove(&root).await;
    removed.unwrap_or_else(|error| panic!("the suite could not remove its folder {}: {error}", root.display()));
}

async fn prompt(running: &mut dyn Running) {
    if let Err(fault) = running.deliver(Delivery::prompt(RUN_A_COMMAND)).await {
        panic!("the program refused a prompt between turns: {fault:?}");
    }
}

/// Only a blocking hook holds every command: a program gated by its own asks runs the commands it
/// treats as safe without asking.
async fn one_turn(p: &dyn Program, first: &LaunchPlan, w: &World) {
    let blocking = p.can().blocking_hook;
    let (mut running, _) = launched(p, first.clone(), w).await;
    prompt(running.as_mut()).await;
    let mut commands: Vec<(ItemRef, String)> = Vec::new();
    let mut event = next(running.as_mut(), w).await;
    while event != ProgramEvent::TurnEnded {
        match &event {
            ProgramEvent::ItemOpened { item, kind: ItemKind::Command { line } } => commands.push((item.clone(), line.clone())),
            ProgramEvent::ItemClosed { item, outcome: ItemOutcome::Done } if blocking => {
                if let Some((_, line)) = commands.iter().find(|(command, _)| command == item) {
                    panic!("`{line}` ran though the hook could not reach the gate");
                }
            }
            _ => {}
        }
        event = next(running.as_mut(), w).await;
    }
    assert!(!blocking || !commands.is_empty(), "the program was asked to run a command and reported none");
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

/// Mid-turn, a mode the port advertises is taken, and one it does not is refused as unsupported
/// before it reaches the program.
async fn modes(p: &dyn Program, first: &LaunchPlan, w: &World) {
    let can = p.can();
    let (mut running, _) = launched(p, first.clone(), w).await;
    prompt(running.as_mut()).await;
    assert_eq!(next(running.as_mut(), w).await, ProgramEvent::TurnStarted, "a prompt's turn did not start first");
    for (mode, advertised) in [(Mode::Steer, can.steer), (Mode::Queue, can.queue), (Mode::FollowUp, can.follow_up)] {
        match (advertised, running.deliver(Delivery { text: THEN_STOP.to_owned(), mode, images: Vec::new() }).await) {
            (true, Ok(())) => {}
            (false, Err(DeliveryFault::Unsupported(refused))) if refused == mode => {}
            (true, Err(fault)) => panic!("{mode:?} is advertised, but one mid-turn was refused: {fault:?}"),
            (false, taken) => panic!("a {mode:?} the port does not advertise answered {taken:?}, not unsupported"),
        }
    }
}

/// A port only translates: each message its program sent in `recording` reads as the same events
/// whatever came before it and however often it comes, and names no item the message does not.
pub fn translation(p: &dyn Program, recording: &Recording) {
    let messages: Vec<&str> = recording.received().collect();
    let read: Vec<Vec<ProgramEvent>> = messages.iter().map(|message| p.translate(message)).collect();
    for (message, events) in messages.iter().zip(&read).rev() {
        assert_eq!(&p.translate(message), events, "the port read {message} differently a second time, after other messages");
        for item in events.iter().filter_map(ProgramEvent::item) {
            assert!(message.contains(item.as_str()), "the port named an item, {}, that {message} does not", item.as_str());
        }
    }
}
