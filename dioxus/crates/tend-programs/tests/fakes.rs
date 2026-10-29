#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};

use futures::{FutureExt, StreamExt};
use tend_programs::record::{EventFixture, FixtureFault, Recorder};
use tend_programs::{
    Capabilities, CommandOutcome, Delivery, DeliveryFault, FakeProgram, FakeTurnEvents, Guidance, Hook, Interrupt, LandingReason, LaunchPlan, LaunchRefusal,
    McpServer, Mode, ModelChoice, Program, ProgramEvent, Running, Step, TurnEvent, TurnEvents, Until,
};
use tend_world::{Bytes, Clock, Exit, FakeWorld, Files, Output, Script};

const HOOK: &str = "/opt/tend/helper";

fn plan(hook: Option<Hook>) -> LaunchPlan {
    LaunchPlan {
        cwd: PathBuf::from("/work/hours"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        model: ModelChoice { program: "fake".parse().unwrap(), model: "provider-a:large".parse().unwrap() },
        mcp: McpServer { command: PathBuf::from(HOOK), args: vec!["mcp".to_owned()] },
        hook,
        resume: None,
    }
}

fn hook() -> Hook {
    Hook { command: PathBuf::from(HOOK), args: vec!["hook".to_owned()] }
}

fn gated(w: &FakeWorld) -> FakeProgram {
    FakeProgram::new("fake".parse().unwrap(), Capabilities { blocking_hook: true, ..Capabilities::default() }, w.world.clone())
}

fn ends(code: i32) -> Script {
    Script::Ends(Output { exit: Exit::Code(code), stdout: Bytes::new(), stderr: Bytes::new() })
}

/// The events of one launch through the end of its first turn, after the launch itself.
async fn turn(running: &mut dyn Running) -> Vec<ProgramEvent> {
    let mut seen = Vec::new();
    let mut events = running.events().skip(1);
    while seen.last() != Some(&ProgramEvent::TurnEnded) {
        seen.push(events.next().await.unwrap());
    }
    seen
}

#[tokio::test]
async fn a_command_runs_only_when_the_hook_lets_it() {
    let w = FakeWorld::new();
    w.processes.script(HOOK, ends(0));
    let program = gated(&w);
    program.play(vec![Step::Run("ls".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    running.deliver(Delivery::prompt("List the folder.")).await.unwrap();

    let ran = turn(running.as_mut()).await;
    assert!(ran.contains(&ProgramEvent::Command { line: "ls".to_owned(), outcome: CommandOutcome::Ran }));
}

#[tokio::test]
async fn a_command_the_hook_refuses_or_cannot_answer_is_blocked() {
    let w = FakeWorld::new();
    w.processes.script(HOOK, ends(2));
    let program = gated(&w);
    program.play(vec![Step::Run("rm -r /work".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    running.deliver(Delivery::prompt("Clean up.")).await.unwrap();

    let blocked = turn(running.as_mut()).await;
    assert!(blocked.iter().any(|event| matches!(event, ProgramEvent::Command { outcome: CommandOutcome::Blocked { .. }, .. })));
}

#[tokio::test]
async fn a_command_waits_for_as_long_as_its_hook_does_not_answer() {
    let w = FakeWorld::new();
    w.processes.script(HOOK, Script::Runs);
    let program = gated(&w);
    program.play(vec![Step::Run("ls".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();
    running.deliver(Delivery::prompt("List the folder.")).await.unwrap();

    let mut events = running.events().skip(2);

    assert_eq!(events.next().now_or_never(), None);
}

#[tokio::test]
async fn a_launch_whose_hook_does_not_match_the_program_is_refused() {
    let w = FakeWorld::new();

    let refused = gated(&w).launch(plan(None)).await;

    assert!(matches!(refused, Err(LaunchRefusal::Invalid(_))));
}

#[tokio::test]
async fn a_prompt_mid_turn_is_busy_and_a_mode_the_program_lacks_is_unsupported() {
    let w = FakeWorld::new();
    let program = gated(&w);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    running.deliver(Delivery::prompt("First.")).await.unwrap();

    assert_eq!(running.deliver(Delivery::prompt("Second.")).await, Err(DeliveryFault::Busy));
    let steer = Delivery { text: "Faster.".to_owned(), mode: Mode::Steer };
    assert_eq!(running.deliver(steer).await, Err(DeliveryFault::Unsupported(Mode::Steer)));
    assert_eq!(program.deliveries(), vec![Delivery::prompt("First.")]);
}

#[tokio::test]
async fn a_prompt_is_taken_again_once_the_turn_ends() {
    let w = FakeWorld::new();
    let program = gated(&w);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();
    running.deliver(Delivery::prompt("First.")).await.unwrap();

    turn(running.as_mut()).await;

    assert_eq!(running.deliver(Delivery::prompt("Second.")).await, Ok(()));
}

#[tokio::test]
async fn a_stop_mid_turn_is_accepted_ends_the_turn_and_the_program_takes_the_next_prompt() {
    let w = FakeWorld::new();
    let program = gated(&w);
    program.play(vec![Step::Say("One.".to_owned()), Step::Say("Two.".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();
    running.deliver(Delivery::prompt("Count.")).await.unwrap();
    assert_eq!(running.events().skip(1).next().await, Some(ProgramEvent::TurnStarted));

    assert_eq!(running.stop().await, Interrupt::Accepted);

    assert_eq!(running.events().next().await, Some(ProgramEvent::TurnEnded));
    assert_eq!(running.deliver(Delivery::prompt("Again.")).await, Ok(()));
}

#[tokio::test]
async fn a_stop_between_turns_says_nothing_was_running_and_changes_nothing() {
    let w = FakeWorld::new();
    let program = gated(&w);
    program.play(vec![Step::Say("Nine o'clock.".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    assert_eq!(running.stop().await, Interrupt::NothingRunning);
    running.deliver(Delivery::prompt("What hour is it?")).await.unwrap();

    assert!(turn(running.as_mut()).await.contains(&ProgramEvent::Said { text: "Nine o'clock.".to_owned() }));
}

#[tokio::test]
async fn a_stop_the_program_refuses_says_why_and_the_turn_runs_on() {
    let w = FakeWorld::new();
    let program = gated(&w);
    program.play(vec![Step::Say("One.".to_owned()), Step::Say("Two.".to_owned())]);
    program.refuse_stop("compacting");
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();
    running.deliver(Delivery::prompt("Count.")).await.unwrap();
    assert_eq!(running.events().skip(1).next().await, Some(ProgramEvent::TurnStarted));

    assert_eq!(running.stop().await, Interrupt::Refused("compacting".to_owned()));

    assert_eq!(running.events().next().await, Some(ProgramEvent::Said { text: "One.".to_owned() }));
    assert_eq!(running.stop().await, Interrupt::Accepted, "a refusal holds for one stop");
}

#[tokio::test]
async fn a_program_that_exits_reports_it_and_takes_nothing_more() {
    let w = FakeWorld::new();
    let program = gated(&w);
    program.play(vec![Step::Say("Bye.".to_owned()), Step::Exit(Some(1)), Step::Say("Never said.".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    running.deliver(Delivery::prompt("Leave.")).await.unwrap();

    let rest: Vec<ProgramEvent> = running.events().skip(1).collect().await;
    let said = ProgramEvent::Said { text: "Bye.".to_owned() };
    assert_eq!(rest, vec![ProgramEvent::TurnStarted, said, ProgramEvent::Exited { code: Some(1) }]);
    assert_eq!(running.deliver(Delivery::prompt("Hello?")).await, Err(DeliveryFault::Gone));
}

#[tokio::test]
async fn every_launch_the_program_took_is_kept_and_a_refused_one_is_not() {
    let w = FakeWorld::new();
    let program = gated(&w);

    program.launch(plan(None)).await.err().unwrap();
    program.launch(plan(Some(hook()))).await.unwrap();

    assert_eq!(program.launches(), vec![plan(Some(hook()))]);
}

#[tokio::test]
async fn a_refusing_model_is_reported_with_when_it_frees() {
    let w = FakeWorld::new();
    let program = gated(&w);
    program.play(vec![Step::Refused(LandingReason::SignedOut, Until::SignIn)]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    running.deliver(Delivery::prompt("Hello.")).await.unwrap();

    assert!(turn(running.as_mut()).await.contains(&ProgramEvent::ModelRefused { reason: LandingReason::SignedOut, until: Until::SignIn }));
}

#[tokio::test]
async fn turn_events_reach_every_subscriber_and_a_switch_lands() {
    let events = FakeTurnEvents::default();
    let mut first = events.subscribe();
    let mut second = events.subscribe();
    let session = "s-1".parse().unwrap();
    let to = ModelChoice { program: "fake".parse().unwrap(), model: "provider-b:small".parse().unwrap() };

    events.send("s-1".parse().unwrap(), TurnEvent::Started);
    events.switch(&session, to.clone()).await.unwrap();

    assert_eq!(first.next().await, Some((session.clone(), TurnEvent::Started)));
    assert_eq!(second.next().await, Some((session.clone(), TurnEvent::Started)));
    assert_eq!(first.next().await, Some((session.clone(), TurnEvent::Switched(to.clone()))));
    assert_eq!(events.switches(), vec![(session, to)]);
}

async fn recorded(w: &FakeWorld) -> Bytes {
    let program = gated(w);
    program.play(vec![Step::Say("Nine o'clock.".to_owned())]);
    let running = program.launch(plan(Some(hook()))).await.unwrap();
    let mut recorder = Recorder::new(running, "fake".parse().unwrap(), "1.2.3");
    recorder.deliver(Delivery::prompt("What hour is it?")).await.unwrap();
    turn(&mut recorder).await;
    let at = w.clock.wall();
    recorder.write(w.files.as_ref(), Path::new("/fixtures/fake/hour.json"), at).await.unwrap();
    w.files.read(Path::new("/fixtures/fake/hour.json")).await.unwrap()
}

#[tokio::test]
async fn a_recorded_fixture_carries_the_program_its_version_the_date_and_every_event() {
    let w = FakeWorld::new();

    let fixture = EventFixture::parse(&recorded(&w).await).unwrap();

    assert_eq!((fixture.program.as_str(), fixture.version.as_str(), fixture.recorded), ("fake", "1.2.3", FakeWorld::START));
    assert!(matches!(fixture.events.first(), Some(ProgramEvent::Launched(_))));
    assert!(fixture.events.contains(&ProgramEvent::Said { text: "Nine o'clock.".to_owned() }));
}

#[tokio::test]
async fn a_hand_edited_event_fixture_fails_its_checksum() {
    let w = FakeWorld::new();
    let edited = String::from_utf8(recorded(&w).await.to_vec()).unwrap().replace("Nine o'clock.", "Ten o'clock.");

    assert!(matches!(EventFixture::parse(edited.as_bytes()), Err(FixtureFault::Edited { .. })));
}
