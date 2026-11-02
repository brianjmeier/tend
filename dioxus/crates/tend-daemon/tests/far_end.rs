#![allow(clippy::unwrap_used, clippy::expect_used)]
//! R2's far end: a daemon composed with the lanes another machine's link opens (C7's `FakePipe`)
//! runs the session verbs that machine forwards on the sessions it holds, and streams its board.

use std::path::PathBuf;
use std::sync::Arc;

use futures::StreamExt;
use serde_json::{Value, json};
use tend_daemon::{Daemon, compose, tracer};
use tend_link::{FakePipe, Link, Request, Revision};
use tend_programs::{Capabilities, FakeProgram};
use tend_repo::FakeRepo;
use tend_terminal::FakeTerminal;
use tend_wire::r#gen::sessions as wire;
use tend_wire::r#gen::types::{
    ConversationGlanceStatus, SessionsPromptInput as PromptInput, SessionsPromptInputDelivery as PromptDelivery, SessionsSpawnInput,
    SessionsSpawnInputConversation, SessionsTranscriptInput as TranscriptInput,
};
use tend_wire::next::{Hand, MachineFault, MachineReason};
use tend_world::{FakeWorld, Install, MachineId, World};

struct Reached {
    _dir: tempfile::TempDir,
    _daemon: Daemon,
    link: Link,
    pipe: FakePipe,
    fake: FakeWorld,
}

/// The devbox's daemon, and a link to it from another machine.
async fn reached() -> Reached {
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
    let fake = World::fake();
    let devbox = MachineId::parse("devbox").unwrap();
    let pipe = FakePipe::default();
    let (lanes, at) = (pipe.clone(), devbox.clone());
    let parts = parts(&fake, devbox.clone(), Box::new(move || Ok(lanes.serve(&at))));
    let daemon = compose(fake.world.clone(), Install::under(dir.path()), parts).await.unwrap();
    let link = Link::start(devbox, Arc::new(pipe.clone()), fake.world.clone());
    Reached { _dir: dir, _daemon: daemon, link, pipe, fake }
}

fn parts(fake: &FakeWorld, machine: MachineId, far: tend_daemon::TakeLanes) -> tend_daemon::Parts {
    let program = FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), fake.world.clone());
    tracer::parts("test", machine, vec![Arc::new(program)], PathBuf::from("/helper"), Arc::new(FakeRepo::default()), Arc::new(FakeTerminal::default()), far)
        .unwrap()
}

fn spawn(name: &str) -> Value {
    let conversation = SessionsSpawnInputConversation {
        prompt: None,
        program: Some("claude-code".to_owned()),
        cwd: None,
        env: None,
        skills: None,
        model: None,
        thinking_level: None,
        account: None,
        keep_alive: true,
    };
    let input = SessionsSpawnInput {
        station_id: "builder".to_owned(),
        display_name: name.to_owned(),
        subtitle: None,
        refs: None,
        launch: None,
        conversation: Some(conversation),
        resting: None,
        link: None,
        parent: None,
        unlisted: None,
    };
    serde_json::to_value(input).unwrap()
}

fn ask(procedure: &str, input: Value) -> Request {
    Request { procedure: procedure.to_owned(), input }
}

#[tokio::test]
async fn a_session_verb_another_machine_forwards_runs_on_the_sessions_this_daemon_holds() {
    let r = reached().await;

    let spawned = r.link.request(&Hand::Tend, ask("sessions.spawn", spawn("forwarded"))).await.unwrap();
    let id = spawned["id"].as_str().expect("the spawn names its session").to_owned();
    let transcript = r.link.request(&Hand::Tend, ask("sessions.transcript", json!({ "id": id }))).await;

    assert_eq!(transcript.map(|t| t["status"].clone()), Ok(json!("idle")), "the forwarded transcript did not read the session the forwarded spawn made");
}

#[tokio::test]
async fn a_verb_this_daemon_refuses_reaches_the_other_machine_in_this_daemons_words() {
    let r = reached().await;

    let refused = r.link.request(&Hand::Tend, ask("sessions.transcript", json!({ "id": "s-nobody" }))).await;

    let Err(MachineFault { reason: MachineReason::Refused { why }, .. }) = refused else { panic!("answered {refused:?}, not refused") };
    assert!(why.contains("no session s-nobody"), "refused as {why:?}");
}

#[tokio::test]
async fn a_procedure_this_machine_does_not_run_for_another_is_refused_naming_it() {
    let r = reached().await;

    let refused = r.link.request(&Hand::Tend, ask("upkeep.reload", json!({}))).await;

    let Err(MachineFault { reason: MachineReason::Refused { why }, .. }) = refused else { panic!("answered {refused:?}, not refused") };
    assert!(why.contains("upkeep.reload"), "refused as {why:?}");
}

#[tokio::test]
async fn another_machines_home_reads_the_open_asks_here_through_d27() {
    let r = reached().await;

    let open = r.link.request(&Hand::Tend, ask(tend_asks::OPEN, Value::Null)).await;

    assert_eq!(open, Ok(json!([])), "the open asks here did not reach the other machine as D27's asks");
}

#[tokio::test]
async fn the_other_machine_follows_this_daemons_board_from_a_revision() {
    let r = reached().await;
    let mut board = r.link.stream(Revision(0));

    let spawned = r.link.request(&Hand::Tend, ask("sessions.spawn", spawn("followed"))).await.unwrap();
    let id = spawned["id"].as_str().unwrap();
    let frame = board.next().await.expect("the board stream ended");

    assert!(frame.revision > Revision(0));
    assert!(frame.body.to_string().contains(id), "the board past revision 0 does not hold {id}: {}", frame.body);
}

#[tokio::test]
async fn home_mail_another_machine_forwards_is_delivered_into_the_conversation_of_the_session_here() {
    let r = reached().await;
    let spawned = r.link.request(&Hand::Tend, ask("sessions.spawn", spawn("receiver"))).await.unwrap();
    let id = spawned["id"].as_str().expect("the spawn names its session").to_owned();

    let mail = json!({ "to": id, "words": "Mail from the home machine: the refund webhook is ready", "key": "home-1" });
    let mailed = r.link.request(&Hand::Tend, ask("mail.deliver", mail)).await.unwrap();
    let transcript = r.link.request(&Hand::Tend, ask("sessions.transcript", json!({ "id": id }))).await.unwrap();

    assert!(mailed.get("done").is_some(), "the forwarded mail was not delivered: {mailed}");
    assert!(transcript.to_string().contains("the refund webhook is ready"), "the mail is not in the receiver's conversation: {transcript}");
}

/// Home's daemon, linked to the devbox's, and the person's client to it.
struct Home {
    reached: Reached,
    _dir: tempfile::TempDir,
    _daemon: Daemon,
    person: tend_client::Client,
}

async fn home() -> Home {
    let reached = reached().await;
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
    // One world for both, so their links never mint the same call id, as two real machines never do.
    let fake = &reached.fake;
    let mut parts = parts(fake, MachineId::parse("home").unwrap(), Box::new(|| Ok(futures::stream::empty().boxed())));
    parts.machines = vec![(MachineId::parse("devbox").unwrap(), Arc::new(reached.pipe.clone()) as Arc<dyn tend_link::Pipe>)];
    let install = Install::under(dir.path());
    let daemon = compose(fake.world.clone(), install.clone(), parts).await.unwrap();
    let app = fake.world.files.read(&tend_daemon::app_credential(&install)).await.unwrap();
    let person = tend_client::Client::for_app(install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap();
    Home { reached, _dir: dir, _daemon: daemon, person }
}

#[tokio::test]
async fn the_person_reads_and_prompts_a_devbox_session_through_home() {
    let h = home().await;
    let spawned = h.reached.link.request(&Hand::Tend, ask("sessions.spawn", spawn("worker"))).await.unwrap();
    let id = spawned["id"].as_str().unwrap().to_owned();
    let input = TranscriptInput { id: id.clone(), read: None, cursor: None, content_id: None, offset: None };
    let transcript = || h.person.call::<wire::Transcript>(&input);

    let mut read = transcript().await;
    for _ in 0..1_000 {
        if read.is_ok() {
            break;
        }
        tokio::task::yield_now().await;
        read = transcript().await;
    }
    let prompt = PromptInput {
        id: id.clone(),
        message: "the devbox runs the tests".to_owned(),
        attachments: None,
        delivery: PromptDelivery::Queue,
        recall: None,
        request_id: None,
        expected_input_revision: None,
    };
    h.person.call::<wire::Prompt>(&prompt).await.unwrap();
    let there = h.reached.link.request(&Hand::Tend, ask("sessions.transcript", json!({ "id": id }))).await.unwrap();

    assert_eq!(read.ok().and_then(|read| read.status), Some(ConversationGlanceStatus::Idle), "Home did not read the devbox session's transcript");
    assert!(there.to_string().contains("the devbox runs the tests"), "the person's prompt through Home did not reach the devbox session: {there}");
}

#[tokio::test]
async fn home_collects_the_mail_waiting_here_for_it() {
    let r = reached().await;

    let collected = r.link.request(&Hand::Tend, ask("mail.collect", json!({ "done": [] }))).await;

    assert_eq!(collected, Ok(json!({ "done": { "letters": [] } })), "the far end did not answer home's collection as D26's letters");
}
