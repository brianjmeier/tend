#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use futures::{AsyncReadExt, AsyncWriteExt, StreamExt};
use tend_programs::record::{Difference, FixtureFault, REDACTED, Recorder, Recording, Scenario, Tap, Traffic, replay};
use tend_programs::{Capabilities, Credential, Delivery, FakeProgram, Guidance, Hook, LaunchPlan, McpServer, Program, ProgramEvent, Route, Step};
use tend_wire::r#gen::types::ConversationTranscriptRow;
use tend_world::contract::{self, Programs};
use tend_world::{Bytes, Clock, Command, Exit, FakeProcesses, FakeWorld, Files, Output, Processes, Script};

const HELPER: &str = "/opt/tend/helper";

fn plan() -> LaunchPlan {
    LaunchPlan {
        declared: Default::default(),
        cwd: PathBuf::from("/work/hours"),
        folder: PathBuf::from("/tend/conversations/hours"),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route: Route { program: "fake".parse().unwrap(), credential: Credential::Own, model: Some("provider-a:large".parse().unwrap()), effort: None },
        mcp: McpServer { command: PathBuf::from(HELPER), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: Some(Hook { command: PathBuf::from(HELPER), args: vec!["hook".to_owned()], env: BTreeMap::new() }),
        resume: None,
    }
}

fn recorder(secrets: &[&str]) -> Recorder {
    Recorder::new("fake".parse().unwrap(), "1.2.3", Scenario::Steer, secrets.iter().map(|secret| (*secret).to_owned()).collect())
}

/// A run of the fake program: its launch read, then one prompt and the turn it played, with every
/// event the run reported and the program itself.
async fn run(w: &FakeWorld) -> (FakeProgram, Vec<ProgramEvent>) {
    let program = FakeProgram::new("fake".parse().unwrap(), Capabilities { blocking_hook: true, ..Capabilities::default() }, w.world.clone());
    program.play(vec![Step::Say("Nine o'clock.".to_owned()), Step::Call("hours.now".to_owned())]);
    let mut running = program.launch(plan()).await.unwrap();
    let mut reported = vec![running.events().next().await.unwrap()];
    running.deliver(Delivery::prompt("What hour is it?")).await.unwrap();
    let mut events = running.events();
    while reported.last() != Some(&ProgramEvent::TurnEnded) {
        reported.push(events.next().await.unwrap());
    }
    drop(events);
    (program, reported)
}

async fn written(w: &FakeWorld, recorder: &Recorder) -> Vec<u8> {
    let to = Path::new("/recordings/fake/steer.json");
    recorder.write(w.files.as_ref(), to, w.clock.wall()).await.unwrap();
    w.files.read(to).await.unwrap().to_vec()
}

// traces: C6 keep "Recorded scenarios per program, shared by every program port"
#[test]
fn every_program_port_records_the_same_eleven_scenarios() {
    // The card names the scenarios every port records; the list is the contract, so it is pinned.
    let names = serde_json::to_value(Scenario::ALL).unwrap();

    assert_eq!(
        names,
        serde_json::json!([
            "approvalAllow",
            "approvalDeny",
            "compaction",
            "fork",
            "resume",
            "steer",
            "stopMidTurn",
            "subagent",
            "question",
            "authFailure",
            "toolsChanged"
        ])
    );
}

// traces: C6 keep "Each scenario keeps both directions of the program's traffic"
#[tokio::test]
async fn a_recording_keeps_what_the_port_sent_and_what_the_program_answered_in_order() {
    let w = FakeWorld::new();
    let (program, _) = run(&w).await;
    let mut recorder = recorder(&[]);

    program.traffic().into_iter().for_each(|traffic| recorder.keep(traffic));

    let recording = Recording::parse(&written(&w, &recorder).await).unwrap();
    assert_eq!(
        (recording.program.as_str(), recording.version.as_str(), recording.scenario, recording.recorded),
        ("fake", "1.2.3", Scenario::Steer, FakeWorld::START)
    );
    assert_eq!(recording.traffic, program.traffic());
    assert!(matches!(&recording.traffic[0], Traffic::Received(launched) if launched.contains("launched")));
    assert!(matches!(&recording.traffic[1], Traffic::Sent(prompt) if prompt.contains("What hour is it?")));
}

// traces: C6 keep "the recorder redacts on re-record"
#[tokio::test]
async fn recording_again_redacts_every_secret_the_run_names_in_both_directions() {
    let w = FakeWorld::new();
    let mut recorder = recorder(&["/Users/someone", "", "sk-test-1234", "/Users/someone/work"]);

    recorder.keep(Traffic::Sent("cd /Users/someone/work/hours && run --key sk-test-1234".to_owned()));
    recorder.keep(Traffic::Received(r#"{"home":"/Users/someone","notes":"/Users/someone/work/notes"}"#.to_owned()));

    let recording = Recording::parse(&written(&w, &recorder).await).unwrap();
    assert_eq!(
        recording.traffic,
        vec![
            Traffic::Sent(format!("cd {REDACTED}/hours && run --key {REDACTED}")),
            Traffic::Received(format!(r#"{{"home":"{REDACTED}","notes":"{REDACTED}/notes"}}"#)),
        ]
    );
}

fn said(text: &str) -> Vec<ConversationTranscriptRow> {
    serde_json::from_value(serde_json::json!([{ "item": { "role": "agent", "parts": [{ "kind": "text", "text": text }] } }])).unwrap()
}

// traces: C6 keep "Each recorded scenario keeps its expected events and its expected transcript"
#[tokio::test]
async fn a_recording_keeps_its_expected_events_and_transcript_beside_its_traffic_redacted() {
    let w = FakeWorld::new();
    let (program, reported) = run(&w).await;
    let mut recorder = recorder(&["o'clock"]);
    program.traffic().into_iter().for_each(|traffic| recorder.keep(traffic));

    recorder.expect(reported.clone(), said("Nine o'clock.")).unwrap();

    let bytes = written(&w, &recorder).await;
    assert!(!std::str::from_utf8(&bytes).unwrap().contains("o'clock"), "a secret reached the fixture");
    let recording = Recording::parse(&bytes).unwrap();
    assert_eq!(recording.events.len(), reported.len());
    assert_eq!(recording.events, replay(&program, &recording), "the expected events are what the redacted traffic reads as");
    assert_eq!(recording.transcript, said(&format!("Nine {REDACTED}.")));
}

#[tokio::test]
async fn a_secret_named_as_a_key_in_the_expected_transcript_is_redacted() {
    let w = FakeWorld::new();
    let mut recorder = recorder(&["sk-live-9"]);
    let transcript = serde_json::from_value(serde_json::json!([{ "item": { "role": "agent", "parts": [], "detail": { "sk-live-9": "sk-live-9" } } }])).unwrap();

    recorder.expect(Vec::new(), transcript).unwrap();

    let bytes = written(&w, &recorder).await;
    assert!(!std::str::from_utf8(&bytes).unwrap().contains("sk-live-9"), "a secret reached the fixture");
}

#[tokio::test]
async fn a_hand_edited_expected_transcript_fails_its_checksum() {
    let w = FakeWorld::new();
    let mut recorder = recorder(&[]);
    recorder.expect(vec![ProgramEvent::TurnStarted], said("Nine o'clock.")).unwrap();

    let edited = String::from_utf8(written(&w, &recorder).await).unwrap().replace("Nine o'clock.", "Ten o'clock.");

    assert!(matches!(Recording::parse(edited.as_bytes()), Err(FixtureFault::Edited { .. })));
}

#[tokio::test]
async fn a_hand_edited_recording_fails_its_checksum() {
    let w = FakeWorld::new();
    let (program, _) = run(&w).await;
    let mut recorder = recorder(&[]);
    program.traffic().into_iter().for_each(|traffic| recorder.keep(traffic));

    let edited = String::from_utf8(written(&w, &recorder).await).unwrap().replace("Nine o'clock.", "Ten o'clock.");

    assert!(matches!(Recording::parse(edited.as_bytes()), Err(FixtureFault::Edited { .. })));
}

#[tokio::test]
async fn a_recording_replays_into_the_events_its_run_reported() {
    let w = FakeWorld::new();
    let (program, reported) = run(&w).await;
    let mut recorder = recorder(&[]);
    program.traffic().into_iter().for_each(|traffic| recorder.keep(traffic));

    let replayed = replay(&program, &Recording::parse(&written(&w, &recorder).await).unwrap());

    assert_eq!(replayed, reported);
}

// traces: C6 test "a fixture scenario written by the recorder reads back"
#[tokio::test]
async fn every_scenario_the_recorder_writes_reads_back_message_for_message() {
    let w = FakeWorld::new();
    let sent_and_received = vec![
        Traffic::Sent(r#"{"text":"What hour is it?","mode":"prompt"}"#.to_owned()),
        Traffic::Received(r#"{"turnStarted":null}"#.to_owned()),
        Traffic::Sent(r#"{"text":"Then stop.","mode":"steer"}"#.to_owned()),
        Traffic::Received("a line with \"quotes\", a tab\tand a newline\n".to_owned()),
    ];

    for scenario in Scenario::ALL {
        let mut recorder = Recorder::new("fake".parse().unwrap(), "1.2.3", scenario, Vec::new());
        sent_and_received.iter().cloned().for_each(|traffic| recorder.keep(traffic));
        let to = Path::new("/recordings/fake/scenario.json");
        recorder.write(w.files.as_ref(), to, w.clock.wall()).await.unwrap();

        let read = Recording::parse(&w.files.read(to).await.unwrap()).unwrap();

        assert_eq!(read, recorder.recording(w.clock.wall()), "{scenario:?}");
        assert_eq!(read.traffic, sent_and_received, "{scenario:?}");
    }
}

// traces: C6 test "a listed difference names its program and reason"
#[test]
fn a_difference_names_its_program_what_differs_and_why_it_is_accepted() {
    let pi_steers_late =
        Difference::new("pi".parse().unwrap(), Scenario::Steer, "the steer lands after the running tool call", "Pi takes steers between tool calls");

    assert_eq!(
        (pi_steers_late.program().as_str(), pi_steers_late.scenario(), pi_steers_late.what(), pi_steers_late.why()),
        ("pi", Scenario::Steer, "the steer lands after the running tool call", "Pi takes steers between tool calls")
    );
}

// traces: C6 keep "an accepted difference between programs is listed with its reason"
#[test]
#[should_panic(expected = "a difference says what differs and why it is accepted")]
fn a_difference_listed_without_its_reason_is_refused() {
    let _ = Difference::new("pi".parse().unwrap(), Scenario::Steer, "no steer row", "");
}

fn printed(text: &'static str) -> Script {
    Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from_static(text.as_bytes()), stderr: Bytes::new() })
}

/// Plays the fake's `cat`: prints what it reads until its input closes, then ends.
async fn cat(processes: &FakeProcesses) {
    let mut program = processes.piped().await;
    futures::io::copy(&mut program.sent, &mut program.says).await.unwrap();
    program.says.close().await.unwrap();
    processes.end(program.group, Exit::Code(0));
}

// traces: C6 keep "Each scenario keeps both directions of the program's traffic"
#[tokio::test]
async fn a_tap_keeps_the_processes_contract_and_only_the_lines_a_piped_program_is_sent_and_prints() {
    let w = FakeWorld::new();
    w.processes.script("/bin/echo", printed("hello\n"));
    w.processes.script("/usr/bin/env", printed("TEND_ONLY=this\n"));
    w.processes.script("/bin/sleep", Script::Runs);
    w.processes.script("/bin/cat", Script::Runs);
    let tap = Tap::new(w.world.processes.clone());
    let programs = Programs {
        echo: Path::new("/bin/echo"),
        env: Path::new("/usr/bin/env"),
        sleep: Path::new("/bin/sleep"),
        cat: Path::new("/bin/cat"),
        missing: Path::new("/nope"),
    };

    futures::join!(contract::processes(&tap, Path::new("/work"), programs), cat(&w.processes));

    assert_eq!(tap.traffic(), [Traffic::Sent("hello".to_owned()), Traffic::Received("hello".to_owned())]);
}

#[tokio::test]
async fn a_tap_keeps_each_line_whole_in_the_order_it_passes_whatever_writes_and_reads_carry_it() {
    let w = FakeWorld::new();
    w.processes.script("/bin/program", Script::Runs);
    let tap = Tap::new(w.world.processes.clone());
    let (piped, mut program) = futures::join!(tap.pipe(Command::new("/bin/program", "/work")), w.processes.piped());
    let mut piped = piped.unwrap();

    piped.input.write_all(b"{\"prompt\":\"hi\"}\n{\"st").await.unwrap();
    program.says.write_all(b"{\"turn\":\"started\"}\n\n{\"text\":\"Hel").await.unwrap();
    program.says.write_all(b"lo\"}\n{\"turn\":\"ended\"}").await.unwrap();
    program.says.close().await.unwrap();
    piped.output.read_to_end(&mut Vec::new()).await.unwrap();
    piped.input.write_all(b"op\":true}\n").await.unwrap();

    let [sent, received] = [Traffic::Sent, Traffic::Received].map(|kind| move |line: &str| kind(line.to_owned()));
    assert_eq!(
        tap.traffic(),
        [
            sent("{\"prompt\":\"hi\"}"),
            received("{\"turn\":\"started\"}"),
            received("{\"text\":\"Hello\"}"),
            received("{\"turn\":\"ended\"}"),
            sent("{\"stop\":true}"),
        ]
    );
}
