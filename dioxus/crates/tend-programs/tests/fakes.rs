#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use futures::future::ready;
use futures::{FutureExt, Stream, StreamExt};
use serde_json::json;
use tend_programs::record::Traffic;
use tend_programs::{
    Capabilities, Credential, Delivery, DeliveryFault, FakeProgram, FakeTurnEvents, Guidance, Hand, Hook, Interrupt, ItemKind, ItemOutcome, LaunchPlan,
    LaunchRefusal, McpServer, Mode, ModelRefusal, Program, ProgramEvent, Resume, ResumeToken, Route, Running, SessionId, Step, TurnEvent, TurnEvents,
};
use tend_world::{Bytes, Exit, FakeWorld, Files, Output, Script};

const HOOK: &str = "/opt/tend/helper";

fn plan(hook: Option<Hook>) -> LaunchPlan {
    LaunchPlan {
        declared: Default::default(),
        cwd: PathBuf::from("/work/hours"),
        folder: PathBuf::from("/tend/conversations/hours"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: Route { program: "fake".parse().unwrap(), credential: Credential::Own, model: Some("provider-a:large".parse().unwrap()), effort: None },
        mcp: McpServer { command: PathBuf::from(HOOK), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook,
        resume: None,
    }
}

fn hook() -> Hook {
    Hook { command: PathBuf::from(HOOK), args: vec!["hook".to_owned()], env: BTreeMap::new() }
}

fn gated(w: &FakeWorld) -> FakeProgram {
    FakeProgram::new("fake".parse().unwrap(), Capabilities { blocking_hook: true, ..Capabilities::default() }, w.world.clone())
}

/// Gated by asking before its own commands, as Codex is.
fn asking(w: &FakeWorld) -> FakeProgram {
    FakeProgram::new("fake".parse().unwrap(), Capabilities { own_approval_asks: true, ..Capabilities::default() }, w.world.clone())
}

fn ends(code: i32) -> Script {
    Script::Ends(Output { exit: Exit::Code(code), stdout: Bytes::new(), stderr: Bytes::new() })
}

/// A launch's events from the start of its turn.
fn from_turn(running: &mut dyn Running) -> impl Stream<Item = ProgramEvent> {
    running.events().skip_while(|event| ready(*event != ProgramEvent::TurnStarted))
}

/// The events of a launch's first turn, from its start through its end.
async fn turn(running: &mut dyn Running) -> Vec<ProgramEvent> {
    let mut seen = Vec::new();
    let mut events = from_turn(running);
    while seen.last() != Some(&ProgramEvent::TurnEnded) {
        seen.push(events.next().await.unwrap());
    }
    seen
}

/// The conversation a launch named before it was prompted.
fn named(running: &mut dyn Running) -> Option<ResumeToken> {
    let mut events = running.events();
    std::iter::from_fn(|| events.next().now_or_never().flatten()).find_map(|event| match event {
        ProgramEvent::Resumable(token) => Some(token),
        _ => None,
    })
}

/// What the turn's messages say, in order.
fn said(events: &[ProgramEvent]) -> Vec<&str> {
    events
        .iter()
        .filter_map(|event| match event {
            ProgramEvent::TextDelta { text, .. } => Some(text.as_str()),
            _ => None,
        })
        .collect()
}

/// What became of the command `line` the turn ran, once its item closed.
fn ran(events: &[ProgramEvent], line: &str) -> Option<ItemOutcome> {
    let opened = events.iter().find_map(|event| match event {
        ProgramEvent::ItemOpened { item, kind: ItemKind::Command { line: run } } if run == line => Some(item),
        _ => None,
    })?;
    events.iter().find_map(|event| match event {
        ProgramEvent::ItemClosed { item, outcome } if item == opened => Some(outcome.clone()),
        _ => None,
    })
}

#[tokio::test]
async fn a_launch_writes_the_guidance_its_program_reads_into_its_launch_folder_each_time_it_launches() {
    let w = FakeWorld::new();
    let program = FakeProgram::new("fake".parse().unwrap(), Capabilities::default(), w.world.clone());
    let read = Path::new("/tend/conversations/hours").join(FakeProgram::GUIDANCE);

    program.launch(plan(None)).await.unwrap();
    let first = w.files.read(&read).await.unwrap();
    w.files.remove(&read).await.unwrap();
    program.launch(plan(None)).await.unwrap();

    assert_eq!(String::from_utf8_lossy(&first), Guidance::tend().render(FakeProgram::TOOLS_AT));
    assert_eq!(w.files.read(&read).await.unwrap(), first, "a later launch writes its launch input again");
}

#[tokio::test]
async fn a_command_runs_only_when_the_hook_lets_it() {
    let w = FakeWorld::new();
    w.processes.script(HOOK, ends(0));
    let program = gated(&w);
    program.play(vec![Step::Run("ls".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    running.deliver(Delivery::prompt("List the folder.")).await.unwrap();

    assert_eq!(ran(&turn(running.as_mut()).await, "ls"), Some(ItemOutcome::Done));
}

// The process the hook runs as is the contract here: the helper reads its session's credential from
// its environment, and `ps` shows a process's arguments to every user of the machine.
#[tokio::test]
async fn the_hook_runs_with_its_plans_environment_and_none_of_it_in_its_arguments() {
    let w = FakeWorld::new();
    w.processes.script(HOOK, ends(0));
    let program = gated(&w);
    program.play(vec![Step::Run("ls".to_owned())]);
    let credential = BTreeMap::from([("TEND_SESSION_TOKEN".to_owned(), "5f0c9e1d2b3a48767f6e5d4c3b2a1908".to_owned())]);
    let mut running = program.launch(plan(Some(Hook { env: credential.clone(), ..hook() }))).await.unwrap();

    running.deliver(Delivery::prompt("List the folder.")).await.unwrap();
    turn(running.as_mut()).await;

    let asked = w.processes.ran().into_iter().find(|command| command.program == Path::new(HOOK)).unwrap();
    assert_eq!(asked.env, credential.into_iter().collect::<Vec<_>>());
    assert_eq!(asked.args, ["hook", "ls"]);
}

#[tokio::test]
async fn a_command_the_hook_refuses_or_cannot_answer_is_blocked() {
    let w = FakeWorld::new();
    w.processes.script(HOOK, ends(2));
    let program = gated(&w);
    program.play(vec![Step::Run("rm -r /work".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    running.deliver(Delivery::prompt("Clean up.")).await.unwrap();

    assert!(matches!(ran(&turn(running.as_mut()).await, "rm -r /work"), Some(ItemOutcome::Blocked { .. })));
}

#[tokio::test]
async fn a_command_waits_for_as_long_as_its_hook_does_not_answer() {
    let w = FakeWorld::new();
    w.processes.script(HOOK, Script::Runs);
    let program = gated(&w);
    program.play(vec![Step::Run("ls".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();
    running.deliver(Delivery::prompt("List the folder.")).await.unwrap();

    let mut events = running.events().skip_while(|event| ready(!matches!(event, ProgramEvent::ItemOpened { .. }))).skip(1);

    assert_eq!(events.next().now_or_never(), None);
}

#[tokio::test]
async fn a_launch_whose_hook_does_not_match_the_program_is_refused() {
    let w = FakeWorld::new();
    let ungated = FakeProgram::new("fake".parse().unwrap(), Capabilities::default(), w.world.clone());

    let refused = [gated(&w).launch(plan(None)).await, asking(&w).launch(plan(None)).await, ungated.launch(plan(Some(hook()))).await];

    assert!(refused.iter().all(|launch| matches!(launch, Err(LaunchRefusal::Invalid(_)))));
}

// traces: C6 keep "who enforces approvals"
#[tokio::test]
async fn a_program_gated_by_its_own_asks_runs_a_command_only_when_the_hook_lets_it() {
    let w = FakeWorld::new();
    w.processes.script(HOOK, ends(2));
    let program = asking(&w);
    program.play(vec![Step::Run("rm -r /work".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    running.deliver(Delivery::prompt("Clean up.")).await.unwrap();

    assert!(matches!(ran(&turn(running.as_mut()).await, "rm -r /work"), Some(ItemOutcome::Blocked { .. })));
}

// traces: C6 keep "Capabilities (fork, steer mode, who enforces approvals, a blocking hook)"
#[tokio::test]
async fn only_a_program_that_forks_is_launched_as_a_fork() {
    let w = FakeWorld::new();
    let forking = FakeProgram::new("fake".parse().unwrap(), Capabilities { fork: true, blocking_hook: true, ..Capabilities::default() }, w.world.clone());
    let fork = LaunchPlan { resume: Some(Resume::Fork(ResumeToken("conversation-7".to_owned()))), ..plan(Some(hook())) };

    let refused = gated(&w).launch(fork.clone()).await;
    let forked = forking.launch(fork.clone()).await;

    assert!(matches!(refused, Err(LaunchRefusal::Invalid(why)) if why.contains("does not fork")));
    assert!(forked.is_ok());
    assert_eq!(forking.launches(), vec![fork]);
}

#[tokio::test]
async fn a_launch_names_its_conversation_and_one_that_continues_it_names_the_same_one() {
    let w = FakeWorld::new();
    let program = FakeProgram::new("fake".parse().unwrap(), Capabilities { fork: true, blocking_hook: true, ..Capabilities::default() }, w.world.clone());
    let resuming = |resume| LaunchPlan { resume, ..plan(Some(hook())) };

    let first = named(program.launch(resuming(None)).await.unwrap().as_mut()).unwrap();
    let continued = named(program.launch(resuming(Some(Resume::Continue(first.clone())))).await.unwrap().as_mut());
    let forked = named(program.launch(resuming(Some(Resume::Fork(first.clone())))).await.unwrap().as_mut()).unwrap();
    let fresh = named(program.launch(resuming(None)).await.unwrap().as_mut()).unwrap();

    assert_eq!(continued, Some(first.clone()));
    assert!(forked != first && fresh != first && fresh != forked, "a fork or a new launch named an earlier conversation: {forked:?}, {fresh:?}");
}

#[tokio::test]
async fn a_prompt_mid_turn_is_busy_and_a_mode_the_program_lacks_is_unsupported() {
    let w = FakeWorld::new();
    let program = gated(&w);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    running.deliver(Delivery::prompt("First.")).await.unwrap();

    assert_eq!(running.deliver(Delivery::prompt("Second.")).await, Err(DeliveryFault::Busy));
    let steer = Delivery { text: "Faster.".to_owned(), mode: Mode::Steer, images: Vec::new() };
    assert_eq!(running.deliver(steer).await, Err(DeliveryFault::Unsupported(Mode::Steer)));
    assert_eq!(program.deliveries(), vec![Delivery::prompt("First.")]);
}

#[tokio::test]
async fn words_the_program_refuses_come_back_with_its_why_and_start_no_turn() {
    let w = FakeWorld::new();
    let program = gated(&w);
    program.play(vec![Step::Say("Nine o'clock.".to_owned())]);
    program.refuse_delivery("No model selected.");
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    let refused = running.deliver(Delivery::prompt("What hour is it?")).await;

    assert_eq!(refused, Err(DeliveryFault::Refused("No model selected.".to_owned())));
    assert_eq!(from_turn(running.as_mut()).next().now_or_never(), None, "a turn followed words the program refused");
    assert!(program.deliveries().is_empty(), "words the program refused were kept as taken");
    running.deliver(Delivery::prompt("What hour is it?")).await.unwrap();
    assert_eq!(said(&turn(running.as_mut()).await), ["Nine o'clock."], "the refused words used up the scripted turn");
}

// traces: C6 keep "nothing sends a program a request its port did not advertise"
#[tokio::test]
async fn a_request_the_program_does_not_advertise_never_reaches_it() {
    let w = FakeWorld::new();
    let program = gated(&w);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();
    running.deliver(Delivery::prompt("First.")).await.unwrap();

    for mode in [Mode::Steer, Mode::Queue, Mode::FollowUp] {
        assert_eq!(running.deliver(Delivery { text: "And then?".to_owned(), mode, images: Vec::new() }).await, Err(DeliveryFault::Unsupported(mode)));
    }
    let fork = LaunchPlan { resume: Some(Resume::Fork(ResumeToken("conversation-7".to_owned()))), ..plan(Some(hook())) };
    assert!(program.launch(fork).await.is_err());

    let sent: Vec<Traffic> = program.traffic().into_iter().filter(|traffic| matches!(traffic, Traffic::Sent(_))).collect();
    assert_eq!(sent, vec![Traffic::Sent(serde_json::to_string(&Delivery::prompt("First.")).unwrap())]);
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
async fn a_said_message_is_an_item_its_text_and_its_close() {
    let w = FakeWorld::new();
    let program = gated(&w);
    program.play(vec![Step::Say("Nine o'clock.".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    running.deliver(Delivery::prompt("What hour is it?")).await.unwrap();

    let events = turn(running.as_mut()).await;
    let items: Vec<_> = events.iter().filter_map(ProgramEvent::item).collect();
    assert!(matches!(&events[1], ProgramEvent::ItemOpened { kind: ItemKind::Message, .. }));
    assert_eq!(said(&events), ["Nine o'clock."]);
    assert!(matches!(&events[3], ProgramEvent::ItemClosed { outcome: ItemOutcome::Done, .. }));
    assert!(items.len() == 3 && items.iter().all(|item| *item == items[0]));
}

#[tokio::test]
async fn an_agent_started_in_the_background_stays_open_past_its_turn_and_reports_between_turns_once_named() {
    let w = FakeWorld::new();
    let program = gated(&w);
    program.play(vec![Step::Agent("explorer".to_owned()), Step::Agent("tester".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();
    running.deliver(Delivery::prompt("Explore and test, in the background.")).await.unwrap();

    program.report("tester");

    let read: Vec<ProgramEvent> = from_turn(running.as_mut()).take(5).collect().now_or_never().unwrap();
    let agent = |name: &str| {
        read.iter().find_map(|event| match event {
            ProgramEvent::ItemOpened { item, kind: ItemKind::Agent { name: agent } } if agent == name => Some(item.clone()),
            _ => None,
        })
    };
    assert_eq!(read[3], ProgramEvent::TurnEnded, "an agent's report came before its turn ended: {read:?}");
    assert_eq!(read[4], ProgramEvent::ItemClosed { item: agent("tester").unwrap(), outcome: ItemOutcome::Done });
    assert_eq!(running.events().next().now_or_never(), None, "an agent no one named reported");
    program.report("explorer");
    assert_eq!(running.events().next().now_or_never(), Some(Some(ProgramEvent::ItemClosed { item: agent("explorer").unwrap(), outcome: ItemOutcome::Done })));
}

#[tokio::test]
async fn a_stop_mid_turn_is_accepted_ends_the_turn_and_the_program_takes_the_next_prompt() {
    let w = FakeWorld::new();
    let program = gated(&w);
    program.play(vec![Step::Say("One.".to_owned()), Step::Say("Two.".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();
    running.deliver(Delivery::prompt("Count.")).await.unwrap();
    assert_eq!(from_turn(running.as_mut()).next().await, Some(ProgramEvent::TurnStarted));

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

    assert_eq!(said(&turn(running.as_mut()).await), ["Nine o'clock."]);
}

#[tokio::test]
async fn a_stop_the_program_refuses_says_why_and_the_turn_runs_on() {
    let w = FakeWorld::new();
    let program = gated(&w);
    program.play(vec![Step::Say("One.".to_owned()), Step::Say("Two.".to_owned())]);
    program.refuse_stop("compacting");
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();
    running.deliver(Delivery::prompt("Count.")).await.unwrap();
    assert_eq!(from_turn(running.as_mut()).next().await, Some(ProgramEvent::TurnStarted));

    assert_eq!(running.stop().await, Interrupt::Refused("compacting".to_owned()));

    let rest: Vec<ProgramEvent> = running.events().take(3).collect().await;
    assert_eq!(said(&rest), ["One."]);
    assert_eq!(running.stop().await, Interrupt::Accepted, "a refusal holds for one stop");
}

#[tokio::test]
async fn a_program_that_exits_reports_it_and_takes_nothing_more() {
    let w = FakeWorld::new();
    let program = gated(&w);
    program.play(vec![Step::Say("Bye.".to_owned()), Step::Exit(Some(1)), Step::Say("Never said.".to_owned())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    running.deliver(Delivery::prompt("Leave.")).await.unwrap();

    let rest: Vec<ProgramEvent> = from_turn(running.as_mut()).collect().await;
    assert_eq!(said(&rest), ["Bye."]);
    assert_eq!(rest.last(), Some(&ProgramEvent::Exited { code: Some(1) }));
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

// traces: C6 keep "A model refusal says what its provider reported"
#[tokio::test]
async fn a_refusing_model_is_reported_with_the_window_it_spent_and_when_that_resets() {
    let w = FakeWorld::new();
    let program = gated(&w);
    let spent = ModelRefusal::Spent { window: "five-hour".parse().unwrap(), resets: Some(FakeWorld::START), reason: None };
    program.play(vec![Step::Refused(spent.clone())]);
    let mut running = program.launch(plan(Some(hook()))).await.unwrap();

    running.deliver(Delivery::prompt("Hello.")).await.unwrap();

    assert!(turn(running.as_mut()).await.contains(&ProgramEvent::ModelRefused(spent)));
}

// traces: C6 keep "A launch and a switch carry the whole route"
#[tokio::test]
async fn turn_events_reach_every_subscriber_and_a_switch_to_another_credential_on_the_same_model_lands() {
    let events = FakeTurnEvents::default();
    let mut first = events.subscribe();
    let mut second = events.subscribe();
    let session = "s-1".parse().unwrap();
    let to = Route { credential: Credential::Tag("spare".parse().unwrap()), ..plan(None).route };

    events.switch(&session, to.clone()).await.unwrap();

    assert_eq!(first.next().await, Some((session.clone(), TurnEvent::Switched(to.clone()))));
    assert_eq!(second.next().await, Some((session.clone(), TurnEvent::Switched(to.clone()))));
    assert_eq!(events.switches(), vec![(session, to)]);
}

#[tokio::test]
async fn a_switch_asked_mid_turn_answers_only_once_it_lands_after_that_turn_ends() {
    let events = FakeTurnEvents::default();
    let heard = events.subscribe();
    let session: SessionId = "s-1".parse().unwrap();
    let to = Route { credential: Credential::Tag("spare".parse().unwrap()), ..plan(None).route };
    events.send(session.clone(), TurnEvent::Started);

    let mut switched = events.switch(&session, to.clone());
    assert_eq!((&mut switched).now_or_never(), None, "the switch answered while its turn still ran");
    events.send(session.clone(), TurnEvent::Ended);

    assert_eq!(switched.now_or_never(), Some(Ok(())));
    let seen: Vec<TurnEvent> = heard.take(3).map(|(_, event)| event).collect().await;
    assert_eq!(seen, [TurnEvent::Started, TurnEvent::Ended, TurnEvent::Switched(to)]);
}

#[test]
fn a_route_keeps_its_credential_by_name_and_reads_back_as_it_was_kept() {
    // D11 and D6 keep routes in the state document, so a record one build kept must read in the next.
    let own = plan(None).route;
    let kept = [
        (
            Route { credential: Credential::Home("work".parse().unwrap()), effort: Some("high".parse().unwrap()), ..own.clone() },
            json!({ "program": "fake", "credential": { "home": "work" }, "model": "provider-a:large", "effort": "high" }),
        ),
        (
            Route { credential: Credential::Tag("spare".parse().unwrap()), model: None, ..own.clone() },
            json!({ "program": "fake", "credential": { "tag": "spare" }, "model": null, "effort": null }),
        ),
        (own, json!({ "program": "fake", "credential": "own", "model": "provider-a:large", "effort": null })),
    ];

    for (route, json) in kept {
        assert_eq!(serde_json::to_value(&route).unwrap(), json, "{route:?}");
        assert_eq!(serde_json::from_value::<Route>(json).unwrap(), route);
    }
}

#[test]
fn a_kept_route_with_a_field_it_does_not_name_does_not_read() {
    let kept = json!({ "program": "fake", "credential": "own", "model": null, "effort": null, "key": "sk-live-1" });

    assert!(serde_json::from_value::<Route>(kept).is_err());
}

#[tokio::test]
async fn a_stop_through_turn_events_is_heard_as_stopped_by_the_hand_that_asked() {
    let events = FakeTurnEvents::default();
    let mut heard = events.subscribe();
    let session: SessionId = "s-1".parse().unwrap();

    events.stop(&session, Hand::Tend).await.unwrap();

    assert_eq!(heard.next().await, Some((session, TurnEvent::Stopped(Hand::Tend))));
}

/// What a subscriber hears of `sent`, each sent for one session in order.
async fn heard(sent: &[TurnEvent]) -> Vec<TurnEvent> {
    let events = FakeTurnEvents::default();
    let heard = events.subscribe();
    let session: SessionId = "s-1".parse().unwrap();
    sent.iter().for_each(|event| events.send(session.clone(), event.clone()));
    heard.take(sent.len()).map(|(_, event)| event).collect().await
}

#[tokio::test]
async fn a_subscriber_hears_the_conversation_a_turn_names_and_a_stalled_turn_working_again_in_order() {
    let sent = [
        TurnEvent::Resumable(ResumeToken("conversation-1".to_owned())),
        TurnEvent::Started,
        TurnEvent::Stalled { silent_for: Duration::from_mins(15) },
        TurnEvent::Working,
        TurnEvent::Ended,
    ];

    assert_eq!(heard(&sent).await, sent);
}

// traces: C6 keep "D6 marks and retries from it"
#[tokio::test]
async fn a_subscriber_hears_each_model_refusal_a_turn_meets_with_what_its_provider_reported() {
    let sent = [
        TurnEvent::Started,
        TurnEvent::ModelRefused(ModelRefusal::RateLimited { resets: Some(FakeWorld::START) }),
        TurnEvent::ModelRefused(ModelRefusal::Spent { window: "five-hour".parse().unwrap(), resets: Some(FakeWorld::START), reason: None }),
        TurnEvent::Ended,
    ];

    assert_eq!(heard(&sent).await, sent);
}
