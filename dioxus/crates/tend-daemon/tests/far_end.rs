#![allow(clippy::unwrap_used, clippy::expect_used)]
//! R2's far end: a daemon composed with the lanes another machine's link opens (C7's `FakePipe`)
//! runs the session verbs that machine forwards on the sessions it holds, and streams its board.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use futures::StreamExt;
use serde_json::{Value, json};
use tend_client::ClientError;
use tend_daemon::{Daemon, compose, tracer};
use tend_link::{FakePipe, Link, LinkCredential, Pipe, Request, Revision};
use tend_programs::{Capabilities, FakeProgram};
use tend_repo::FakeRepo;
use tend_wire::r#gen::types::ReportsFileInput;
use tend_wire::r#gen::types::{
    ConversationGlanceStatus, NoInput, SessionsAbortInput, SessionsFilesListInput, SessionsPromptInput as PromptInput,
    SessionsPromptInputDelivery as PromptDelivery, SessionsSpawnInput, SessionsSpawnInputConversation, SessionsTranscriptInput as TranscriptInput,
    StationsConfigureInput,
};
use tend_wire::r#gen::{reports, sessions as wire, stations};
use tend_wire::next::{
    GardenId, GardensCreate, Hand, MachineFault, MachineReason, MachineReports, MachinesLinks, NewGarden, ReportsKept, ScarfId, SessionId, SessionOf,
    SessionsSpawnOn, SessionsState, SessionsStorage, SettingChoice, SettingId, SettingsWrite, SpawnOn, StorageLine, StorageSizes, TendiesStart, TendyStart,
};
use tend_world::{Bytes, Exit, FakeWorld, Install, MachineId, Output, Script, World};

struct Reached {
    _dir: tempfile::TempDir,
    _daemon: Daemon,
    link: Link,
    pipe: FakePipe,
    fake: FakeWorld,
}

/// The devbox's daemon, and a link to it from another machine.
async fn reached() -> Reached {
    reached_on(World::fake()).await
}

async fn reached_on(fake: FakeWorld) -> Reached {
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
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
    tracer::parts("test", machine, vec![Arc::new(program)], PathBuf::from("/helper"), Arc::new(FakeRepo::default()), far).unwrap()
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
        seat: None,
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
async fn a_restarted_machines_board_stands_past_every_revision_the_last_daemon_gave() {
    let before = reached().await;
    for name in ["one", "two", "three"] {
        before.link.request(&Hand::Tend, ask("sessions.spawn", spawn(name))).await.unwrap();
    }
    let last = before.link.stream(Revision(0)).next().await.expect("the board stream ended").revision;
    let Reached { fake, .. } = before;
    fake.clock.advance(std::time::Duration::from_secs(1));

    let again = reached_on(fake).await;
    again.link.request(&Hand::Tend, ask("sessions.spawn", spawn("after"))).await.unwrap();
    let first = again.link.stream(Revision(0)).next().await.expect("the board stream ended").revision;

    assert!(first > last, "{first:?} is not past {last:?}, so whoever followed the last daemon drops this one's frames");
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
    home_on(|parts, pipe| parts.machines = vec![(MachineId::parse("devbox").unwrap(), Arc::new(pipe.clone()) as Arc<dyn Pipe>)]).await
}

/// Home's daemon on the parts `link` changes, given the devbox's pipe.
async fn home_on(link: impl FnOnce(&mut tend_daemon::Parts, &FakePipe)) -> Home {
    let reached = reached().await;
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
    // One world for both, so their links never mint the same call id, as two real machines never do.
    let fake = &reached.fake;
    let mut parts = parts(fake, MachineId::parse("home").unwrap(), Box::new(|| Ok(futures::stream::empty().boxed())));
    link(&mut parts, &reached.pipe);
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

// traces: D16 keep "Home's board shows each linked machine's sessions as that machine draws them, each naming its machine"
#[tokio::test]
async fn a_devbox_session_shows_on_homes_board_with_its_machine_and_state() {
    let h = home().await;
    let mut board = h.person.board().await.unwrap();

    let spawned = h.reached.link.request(&Hand::Tend, ask("sessions.spawn", spawn("far-worker"))).await.unwrap();
    let id = spawned["id"].as_str().unwrap().to_owned();
    let shown = loop {
        let snapshot = board.next().await.unwrap().expect("Home's board ended");
        let row = snapshot.stations.iter().flat_map(|station| station.sessions.iter()).find(|session| session.id == id).cloned();
        if let Some(row) = row {
            break row;
        }
    };

    assert_eq!(shown.machine, "devbox", "the devbox session is not shown as the devbox's");
    assert_eq!(shown.conversation.map(|c| c.status), Some("idle".to_owned()), "the devbox session is shown without its state");
}

// traces: D16 keep "Home's board shows each linked machine's sessions as that machine draws them, each naming its machine"
#[tokio::test]
async fn a_devbox_session_home_last_read_still_shows_after_home_restarts_with_the_devbox_away() {
    let Home { reached, _dir, _daemon, person } = home().await;
    let mut board = person.board().await.unwrap();
    let spawned = reached.link.request(&Hand::Tend, ask("sessions.spawn", spawn("far-worker"))).await.unwrap();
    let id = spawned["id"].as_str().unwrap().to_owned();
    loop {
        let snapshot = board.next().await.unwrap().expect("Home's board ended");
        if snapshot.stations.iter().flat_map(|station| station.sessions.iter()).any(|session| session.id == id) {
            break;
        }
    }
    drop((board, person));
    _daemon.run(std::future::ready(())).await.unwrap();
    let devbox = MachineId::parse("devbox").unwrap();
    reached.pipe.refuse(&devbox, tend_link::LinkFault::Unreachable);
    let fake = &reached.fake;
    fake.clock.advance(std::time::Duration::from_secs(1));

    let mut parts = parts(fake, MachineId::parse("home").unwrap(), Box::new(|| Ok(futures::stream::empty().boxed())));
    parts.machines = vec![(devbox, Arc::new(reached.pipe.clone()) as Arc<dyn Pipe>)];
    let install = Install::under(_dir.path());
    let _again = compose(fake.world.clone(), install.clone(), parts).await.unwrap();
    let app = fake.world.files.read(&tend_daemon::app_credential(&install)).await.unwrap();
    let person = tend_client::Client::for_app(install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap();

    let mut board = person.board().await.unwrap();
    let shown = loop {
        let snapshot = board.next().await.unwrap().expect("Home's board ended");
        let row = snapshot.stations.iter().flat_map(|station| station.sessions.iter()).find(|session| session.id == id).cloned();
        if let Some(row) = row {
            break row;
        }
    };
    let prompt = PromptInput {
        id: id.clone(),
        message: "are you there?".to_owned(),
        attachments: None,
        delivery: PromptDelivery::Queue,
        recall: None,
        request_id: None,
        expected_input_revision: None,
    };
    let refused = person.call::<wire::Prompt>(&prompt).await;

    assert_eq!(shown.machine, "devbox");
    let refused = format!("{:?}", refused.expect_err("a prompt to a machine away reached nothing, yet it answered"));
    assert!(refused.contains("devbox"), "the refusal does not name the machine: {refused}");
}

fn refunds() -> NewGarden {
    NewGarden {
        name: "Refunds".to_owned(),
        goal: "Refunds go out".to_owned(),
        end_condition: None,
        scarves: vec![ScarfId::from_static("builder"), ScarfId::from_static("reviewer")],
        roles: BTreeMap::new(),
    }
}

// traces: D20 keep "A garden lives on one machine, chosen when it is made"
#[tokio::test]
async fn a_garden_made_on_the_devbox_lives_there_home_shows_it_and_what_it_starts_runs_there_alone() {
    let h = home().await;
    let garden = GardenId::from_static("refunds");
    h.person.call::<tend_wire::next::GardensCreateOn>(&tend_wire::next::NewGardenOn { machine: "devbox".to_owned(), new: refunds() }).await.unwrap();
    let spawn_at = |machine: &str, scarf: &str| {
        let mut on: tend_wire::r#gen::types::SessionsSpawnInput = serde_json::from_value(spawn("far")).unwrap();
        on.station_id = scarf.to_owned();
        SpawnOn { machine: machine.to_owned(), garden: garden.clone(), spawn: on }
    };

    let listed = h.person.call::<tend_wire::next::GardensList>(&NoInput {}).await.unwrap();
    let there = h.reached.link.request(&Hand::Tend, ask("gardens.list", json!({}))).await.unwrap();
    let on_home = h.person.call::<SessionsSpawnOn>(&spawn_at("home", "builder")).await;
    let unpicked = h.person.call::<SessionsSpawnOn>(&spawn_at("devbox", "scout")).await;
    let started = h.person.call::<SessionsSpawnOn>(&spawn_at("devbox", "builder")).await.unwrap();
    let moved_off = h.reached.link.request(&Hand::Person, ask("sessions.move", json!({ "id": started.id, "stationId": "scout" }))).await;
    let moved = h.reached.link.request(&Hand::Person, ask("sessions.move", json!({ "id": started.id, "stationId": "reviewer" }))).await;

    let shown = listed.iter().find(|shown| shown.id == garden).expect("Home does not show the devbox's garden");
    assert_eq!(shown.machine, "devbox");
    assert!(listed.iter().any(|shown| shown.id == tend_wire::next::HOME && shown.machine == "home"), "{listed:?}");
    assert!(there.as_array().unwrap().iter().any(|kept| kept["id"] == "refunds"), "the devbox keeps no record of it: {there}");
    assert!(on_home.is_err_and(|error| error.to_string().contains("lives on devbox")), "it started on another machine");
    assert!(unpicked.is_err_and(|error| error.to_string().contains("does not pick")), "the devbox did not check what it picks");
    assert!(moved_off.is_err(), "the devbox moved a session to a scarf its garden does not pick");
    assert!(moved.is_ok(), "{moved:?}");
}

// traces: D20 keep "A hand-off to a garden on another machine goes through Home and is held like mail while Home is away"
#[tokio::test]
async fn a_hand_off_another_machine_sends_starts_the_holder_of_the_role_in_the_garden_that_lives_here() {
    let h = home().await;
    let builder = ScarfId::from_static("builder");
    let new = NewGarden { roles: BTreeMap::from([(tend_wire::next::RoleName::parse("fixer").unwrap(), builder)]), ..refunds() };
    h.person.call::<tend_wire::next::GardensCreateOn>(&tend_wire::next::NewGardenOn { machine: "devbox".to_owned(), new }).await.unwrap();
    let hand_off = json!({ "garden": "refunds", "to": "fixer", "title": "the webhook", "brief": "mend the webhook" });

    let first = h.reached.link.request(&Hand::Tend, ask("gardens.handOff", hand_off.clone())).await.unwrap();
    let second = h.reached.link.request(&Hand::Tend, ask("gardens.handOff", hand_off)).await.unwrap();

    assert_eq!(first["done"]["how"], "started", "{first}");
    assert_eq!(second["done"]["how"], "reached", "{second}");
    assert_eq!(first["done"]["reached"], second["done"]["reached"]);
}

// traces: D20 keep "A garden lives on one machine, chosen when it is made"
#[tokio::test]
async fn a_garden_kept_here_is_handled_here_whatever_a_linked_machine_lists() {
    let h = home().await;
    h.person.call::<tend_wire::next::GardensCreate>(&refunds()).await.unwrap();
    h.person.call::<tend_wire::next::GardensCreateOn>(&tend_wire::next::NewGardenOn { machine: "devbox".to_owned(), new: refunds() }).await.unwrap();
    let refunds_id = GardenId::from_static("refunds");

    let listed = h.person.call::<tend_wire::next::GardensList>(&NoInput {}).await.unwrap();
    h.person.call::<tend_wire::next::GardensEnd>(&tend_wire::next::GardenEnding { garden: refunds_id.clone(), why: "done".to_owned() }).await.unwrap();
    let there = h.reached.link.request(&Hand::Tend, ask("gardens.list", json!({}))).await.unwrap();

    let shown: Vec<&str> = listed.iter().filter(|garden| garden.id == refunds_id).map(|garden| garden.machine.as_str()).collect();
    assert_eq!(shown, ["home"], "{listed:?}");
    assert!(there.as_array().unwrap().iter().any(|kept| kept["id"] == "refunds"), "ending Home's garden reached the devbox's: {there}");
}

// traces: D20 keep "A garden lives on one machine, chosen when it is made"
#[tokio::test]
async fn ending_a_garden_on_the_devbox_from_home_ends_it_there_and_home_stops_showing_it() {
    let h = home().await;
    let garden = GardenId::from_static("refunds");
    h.person.call::<tend_wire::next::GardensCreateOn>(&tend_wire::next::NewGardenOn { machine: "devbox".to_owned(), new: refunds() }).await.unwrap();

    h.person.call::<tend_wire::next::GardensEnd>(&tend_wire::next::GardenEnding { garden: garden.clone(), why: "done".to_owned() }).await.unwrap();

    let listed = h.person.call::<tend_wire::next::GardensList>(&NoInput {}).await.unwrap();
    let there = h.reached.link.request(&Hand::Tend, ask("gardens.list", json!({}))).await.unwrap();
    assert!(listed.iter().all(|shown| shown.id != garden), "Home still shows it");
    assert!(there.as_array().unwrap().iter().all(|kept| kept["id"] != "refunds"), "the devbox still keeps it: {there}");
}

// traces: D16 test "The person's spawn naming a linked machine starts there"
#[tokio::test]
async fn the_person_spawns_on_the_machine_the_spawn_names_through_home() {
    let h = home().await;
    let on = |machine: &str, name: &str| SpawnOn {
        machine: machine.to_owned(),
        garden: tend_wire::next::GardenId::from_static("home"),
        spawn: serde_json::from_value(spawn(name)).unwrap(),
    };

    let far = h.person.call::<SessionsSpawnOn>(&on("devbox", "far")).await.unwrap();
    let here = h.person.call::<SessionsSpawnOn>(&on("home", "near")).await.unwrap();
    let nowhere = h.person.call::<SessionsSpawnOn>(&on("laptop", "lost")).await;

    let there = h.reached.link.request(&Hand::Tend, ask("sessions.transcript", json!({ "id": far.id }))).await;
    assert!(there.is_ok(), "the spawn naming the devbox did not start there: {there:?}");
    let refused = h.reached.link.request(&Hand::Tend, ask("sessions.transcript", json!({ "id": here.id }))).await;
    assert!(refused.is_err(), "the spawn naming home started on the devbox");
    assert!(nowhere.is_err_and(|error| error.to_string().contains("laptop")), "a spawn on a machine Home does not link was not refused naming it");
}

#[tokio::test]
async fn home_refuses_a_start_on_the_devbox_in_a_garden_it_does_not_hold_before_forwarding_it() {
    let h = home().await;
    let garden = tend_wire::next::GardenId::from_static("nowhere");
    let spawn = SpawnOn { machine: "devbox".to_owned(), garden: garden.clone(), spawn: serde_json::from_value(spawn("far")).unwrap() };
    let tendy = TendyStart { scarf: ScarfId::from_static("upkeep"), garden, machine: "devbox".to_owned() };

    let spawned = h.person.call::<SessionsSpawnOn>(&spawn).await;
    let started = h.person.call::<TendiesStart>(&tendy).await;
    let there = h.reached.link.request(&Hand::Tend, ask("tendies.list", json!({}))).await.unwrap();

    assert!(spawned.is_err_and(|error| error.to_string().contains("nowhere")), "the spawn went on past Home");
    assert!(started.is_err_and(|error| error.to_string().contains("nowhere")), "the Tendy's start went on past Home");
    let in_nowhere: Vec<&serde_json::Value> = there.as_array().into_iter().flatten().filter(|tendy| tendy["garden"] == "nowhere").collect();
    assert!(in_nowhere.is_empty(), "the devbox started a Tendy in a garden Home holds no record of: {there}");
}

// traces: D16 test "other session verbs on a linked machine's session run on that machine"
#[tokio::test]
async fn the_person_reads_and_ends_a_devbox_session_through_home_and_it_then_reads_gone() {
    let h = home().await;
    let on =
        SpawnOn { machine: "devbox".to_owned(), garden: tend_wire::next::GardenId::from_static("home"), spawn: serde_json::from_value(spawn("far")).unwrap() };
    let id = h.person.call::<SessionsSpawnOn>(&on).await.unwrap().id;
    let of = SessionOf { session: SessionId::parse(&id).unwrap() };

    eventually(async || h.person.call::<SessionsState>(&of).await.ok()).await;
    let files = h.person.call::<wire::FilesList>(&SessionsFilesListInput { id: id.clone(), path: String::new() }).await;
    h.person.call::<wire::Delete>(&SessionsAbortInput { id: id.clone() }).await.unwrap();
    let gone = eventually(async || match h.person.call::<SessionsState>(&of).await {
        Err(ClientError::Refused { code, .. }) if code.as_deref() == Some("gone") => Some(()),
        _ => None,
    });

    assert!(format!("{files:?}").contains("works in no worktree, so it has no desk"), "Home did not ask the devbox for its session's desk: {files:?}");
    gone.await;
    let there = h.reached.link.request(&Hand::Tend, ask("sessions.transcript", json!({ "id": id }))).await;
    assert!(there.is_err(), "the person's end through Home did not end the devbox session");
}

// traces: D11 test "R2 runs the sweep at boot and every hour"
#[tokio::test]
async fn the_daemon_sweeps_every_hour_ending_a_session_resting_past_homes_idle_window() {
    let h = home().await;
    let id = h.person.call::<wire::Spawn>(&serde_json::from_value(spawn("idler")).unwrap()).await.unwrap().id;
    let of = SessionOf { session: SessionId::parse(&id).unwrap() };
    let idle = StationsConfigureInput { name: "sweep".to_owned(), values: BTreeMap::from([("idle-days".to_owned(), json!(0))]) };
    h.person.call::<stations::Configure>(&idle).await.unwrap();

    let before = h.person.call::<SessionsState>(&of).await;
    h.reached.fake.clock.advance(std::time::Duration::from_secs(3_601));
    let swept = eventually(async || h.person.call::<SessionsState>(&of).await.is_err().then_some(())).await;

    assert!(before.is_ok(), "the session ended before the hour's sweep: {before:?}");
    assert_eq!(swept, ());
}

/// Waits, yielding, until `read` answers; what it answered.
async fn eventually<T>(mut read: impl AsyncFnMut() -> Option<T>) -> T {
    for _ in 0..10_000 {
        if let Some(answer) = read().await {
            return answer;
        }
        tokio::task::yield_now().await;
    }
    panic!("never answered");
}

// traces: D16 test "A machine the person adds in Home's `machines.linked` is linked at once and its daemon started with the link's credential on its input"
#[tokio::test]
async fn a_machine_the_person_adds_in_settings_is_linked_at_once_and_its_daemon_started_with_the_links_credential() {
    let reached_for = Arc::new(Mutex::new(Vec::new()));
    let kept = reached_for.clone();
    let h = home_on(move |parts, pipe| {
        let pipe = pipe.clone();
        parts.reach = Arc::new(move |m: &MachineId, host: &str, credential: &LinkCredential| {
            kept.lock().unwrap().push((m.to_string(), host.to_owned(), credential.line().to_owned()));
            Arc::new(pipe.clone()) as Arc<dyn Pipe>
        });
    })
    .await;
    let scripts = Arc::new(Mutex::new(Vec::new()));
    let ran = scripts.clone();
    h.reached.pipe.shell(&MachineId::parse("devbox").unwrap(), move |script| {
        ran.lock().unwrap().push(String::from_utf8_lossy(&script).into_owned());
        Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() }
    });

    let added = StationsConfigureInput { name: "machines".to_owned(), values: BTreeMap::from([("linked".to_owned(), json!({ "devbox": "devbox-host" }))]) };
    h.person.call::<stations::Configure>(&added).await.unwrap();
    let links = h.person.call::<MachinesLinks>(&NoInput {}).await.unwrap();
    let started = eventually(async || scripts.lock().unwrap().first().cloned()).await;

    assert_eq!(links.iter().map(|link| link.machine.as_str()).collect::<Vec<_>>(), ["devbox"], "the machine the person added is not linked");
    let reached_for = reached_for.lock().unwrap().clone();
    let [(machine, host, line)] = reached_for.as_slice() else { panic!("Home reached for {reached_for:?}") };
    assert_eq!((machine.as_str(), host.as_str()), ("devbox", "devbox-host"));
    assert!(started.contains(&format!("start <<'TEND'\n{line}\nTEND")), "the devbox's daemon was not started with the link's credential: {started}");
}

/// Home on a `reach` that hands every machine the one `pipe`, noting each host it reached for; the
/// scripts the laptop ran there.
async fn home_reaching(pipe: FakePipe) -> (Home, Arc<Mutex<Vec<String>>>, Arc<Mutex<Vec<String>>>) {
    let (hosts, kept) = (Arc::new(Mutex::new(Vec::new())), Arc::new(Mutex::new(Vec::new())));
    let noted = hosts.clone();
    let reach = pipe.clone();
    let h = home_on(move |parts, _| {
        parts.reach = Arc::new(move |m: &MachineId, host: &str, _: &LinkCredential| {
            noted.lock().unwrap().push(format!("{m}@{host}"));
            Arc::new(reach.clone()) as Arc<dyn Pipe>
        });
    })
    .await;
    let ran = kept.clone();
    pipe.shell(&MachineId::parse("laptop").unwrap(), move |script| {
        ran.lock().unwrap().push(String::from_utf8_lossy(&script).into_owned());
        Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() }
    });
    (h, hosts, kept)
}

fn linked(machines: Value) -> StationsConfigureInput {
    StationsConfigureInput { name: "machines".to_owned(), values: BTreeMap::from([("linked".to_owned(), machines)]) }
}

// traces: D16 test "Changing or removing a machine in Home's `machines.linked` takes effect at once"
#[tokio::test]
async fn a_machine_taken_out_of_the_setting_is_unlinked_at_once_and_one_given_another_host_is_reached_there() {
    let (h, hosts, _) = home_reaching(FakePipe::default()).await;
    let machines = async || h.person.call::<MachinesLinks>(&NoInput {}).await.unwrap().into_iter().map(|link| link.machine).collect::<Vec<_>>();

    h.person.call::<stations::Configure>(&linked(json!({ "laptop": "old-host" }))).await.unwrap();
    let first = machines().await;
    h.person.call::<stations::Configure>(&linked(json!({ "laptop": "new-host" }))).await.unwrap();
    let moved = machines().await;
    h.person.call::<stations::Configure>(&linked(json!({}))).await.unwrap();
    let left = machines().await;

    assert_eq!((first, moved), (vec!["laptop".to_owned()], vec!["laptop".to_owned()]), "the machine the person named is not linked");
    assert_eq!(*hosts.lock().unwrap(), ["laptop@old-host", "laptop@new-host"], "the machine given another host was not reached there");
    assert!(left.is_empty(), "a machine taken out of the setting stayed linked: {left:?}");
}

// traces: D16 test "A linked machine whose link stays down has its daemon started again"
#[tokio::test]
async fn a_linked_machine_whose_daemon_is_not_serving_has_it_started_again_until_its_link_connects() {
    let (h, _, scripts) = home_reaching(FakePipe::default()).await;
    let starts = || scripts.lock().unwrap().iter().filter(|script| script.contains("tend-daemon\" start")).count();

    h.person.call::<stations::Configure>(&linked(json!({ "laptop": "laptop" }))).await.unwrap();
    eventually(async || (starts() == 1).then_some(())).await;
    h.reached.fake.clock.advance(std::time::Duration::from_secs(61));
    eventually(async || (starts() == 2).then_some(())).await;
    h.person.call::<stations::Configure>(&linked(json!({}))).await.unwrap();
    h.reached.fake.clock.advance(std::time::Duration::from_secs(61));
    for _ in 0..1_000 {
        tokio::task::yield_now().await;
    }

    assert_eq!(starts(), 2, "a machine taken out of the setting was started again");
}

// traces: D16 test "The rest of a remote session's verbs run on its machine"
#[tokio::test]
async fn the_persons_show_move_await_holdings_landing_and_desk_write_on_a_devbox_session_run_on_the_devbox() {
    use tend_wire::r#gen::types::{SessionsAwaitInput, SessionsAwaitInputSession, SessionsAwaitInputSessionUntil, SessionsMoveInput, SessionsShowInput};
    use tend_wire::next::{FileWrite, FilesWrite, SessionsHoldings, SessionsLanded};
    let h = home().await;
    let on =
        SpawnOn { machine: "devbox".to_owned(), garden: tend_wire::next::GardenId::from_static("home"), spawn: serde_json::from_value(spawn("far")).unwrap() };
    let id = h.person.call::<SessionsSpawnOn>(&on).await.unwrap().id;
    let of = SessionOf { session: SessionId::parse(&id).unwrap() };
    eventually(async || h.person.call::<SessionsState>(&of).await.ok()).await;

    let shown = h.person.call::<wire::Show>(&SessionsShowInput { id: id.clone() }).await;
    let moved = h.person.call::<wire::Move>(&SessionsMoveInput { id: id.clone(), station_id: "builder".to_owned() }).await;
    let until = SessionsAwaitInputSession { id: id.clone(), until: SessionsAwaitInputSessionUntil::Alive };
    let awaited = h.person.call::<wire::Await>(&SessionsAwaitInput { message: None, session: Some(until), timeout_ms: None }).await;
    let holdings = h.person.call::<SessionsHoldings>(&tend_wire::next::HoldingsOf { session: of.session.clone() }).await;
    let landed = h.person.call::<SessionsLanded>(&of).await;
    let write = FileWrite { session: of.session.clone(), path: "notes.md".to_owned(), text: "hi".to_owned() };
    let written = h.person.call::<FilesWrite>(&write).await;

    assert!(shown.is_ok(), "Home did not show the devbox session: {shown:?}");
    assert!(moved.is_ok(), "Home did not move the devbox session: {moved:?}");
    assert!(awaited.is_ok(), "Home did not await the devbox session: {awaited:?}");
    assert!(holdings.is_ok(), "Home did not read the devbox session's holdings: {holdings:?}");
    assert!(landed.is_ok(), "Home did not read the devbox session's landing: {landed:?}");
    assert!(format!("{written:?}").contains("works in no worktree"), "Home did not write on the devbox session's desk: {written:?}");
}

// traces: D11 keep "The storage line per machine"
#[tokio::test]
async fn the_person_reads_each_machines_storage_with_its_sizes_through_home() {
    let h = home().await;
    let printing = |text: &'static str| Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from_static(text.as_bytes()), stderr: Bytes::new() });
    h.reached.fake.processes.script("df", printing("Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk3s5 500000000 1 1 1% /\n"));
    h.reached.fake.processes.script("du", printing("2000\t/w\n"));

    let lines = h.person.call::<SessionsStorage>(&NoInput {}).await.unwrap();

    let measured = |line: &StorageLine| match line {
        StorageLine::Read { machine, sizes: StorageSizes::Measured { held_bytes: 0 | 2_048_000, disk_bytes: 512_000_000_000 }, .. } => Some(machine.clone()),
        _ => None,
    };
    let machines: Vec<Option<String>> = lines.iter().map(measured).collect();
    assert_eq!(machines, [Some("home".to_owned()), Some("devbox".to_owned())], "each machine's line, its sizes measured there: {lines:?}");
}

// traces: D10 keep "The person files a report from"
#[tokio::test]
async fn the_person_files_a_report_and_reads_every_machines_reports_through_home() {
    let h = home().await;
    let input = ReportsFileInput {
        title: "The board went blank".to_owned(),
        tried: "Opened Payments".to_owned(),
        happened: "nothing drew".to_owned(),
        expected: "the plan grid".to_owned(),
        evidence: Vec::new(),
    };

    let receipt = h.person.call::<reports::File>(&input).await.unwrap();
    let kept = h.person.call::<ReportsKept>(&NoInput {}).await.unwrap();

    assert_eq!((receipt.machine.as_str(), receipt.number.as_u64()), ("home", Some(1)));
    let titles: Vec<(String, Vec<String>)> = kept
        .into_iter()
        .map(|machine| match machine {
            MachineReports::Read { machine, reports } => (machine, reports.into_iter().map(|report| report.title).collect()),
            MachineReports::Unread { machine, why } => panic!("{machine} was not read: {why}"),
        })
        .collect();
    assert_eq!(titles, [("home".to_owned(), vec!["The board went blank".to_owned()]), ("devbox".to_owned(), Vec::new())]);
}

#[tokio::test]
async fn a_linked_machine_that_does_not_answer_is_named_on_the_storage_line_with_why() {
    let h = home_on(|parts, _| parts.machines = vec![(MachineId::parse("devbox").unwrap(), Arc::new(FakePipe::default()) as Arc<dyn Pipe>)]).await;

    let lines = h.person.call::<SessionsStorage>(&NoInput {}).await.unwrap();

    assert!(matches!(&lines[1], StorageLine::Unread { machine, .. } if machine == "devbox"), "{lines:?}");
}

#[tokio::test]
async fn another_machine_reads_the_log_groups_here_named_for_this_machine() {
    let h = home().await;

    let answer = h.reached.link.request(&Hand::Tend, ask("logs.groups", json!({}))).await.unwrap();

    assert_eq!(answer["hosts"][0]["machine"], "devbox", "{answer}");
}

/// The garden an Upkeep Tendy runs in on Home, and its folder of reports, which holds none.
async fn upkeep_garden(h: &Home) -> GardenId {
    let holder = scarf_upkeep::scarves().into_iter().find(|scarf| !scarf.code_only).unwrap().id;
    let new = NewGarden {
        name: "Upkeep".to_owned(),
        goal: "Tend keeps working".to_owned(),
        end_condition: None,
        scarves: scarf_upkeep::scarves().into_iter().map(|scarf| scarf.id).collect(),
        roles: BTreeMap::from([(scarf_upkeep::ROLE, holder)]),
    };
    h.person.call::<GardensCreate>(&new).await.unwrap();
    let garden = GardenId::from_static("upkeep");
    let root = SettingChoice { garden: garden.clone(), id: SettingId::from_static("upkeep.root"), path: Vec::new(), value: json!("/upkeep-reports") };
    h.person.call::<SettingsWrite>(&root).await.unwrap();
    h.reached.fake.world.files.write_atomic(std::path::Path::new("/upkeep-reports/reports/none.txt"), "nothing".into()).await.unwrap();
    garden
}

// traces: S19 keep "`upkeep.outages` reads every machine"
#[tokio::test]
async fn an_upkeep_garden_on_home_hands_a_tendy_failing_on_the_devbox_to_its_own_role_through_the_tool_its_scarf_picks() {
    let h = home().await;
    let on = StationsConfigureInput { name: "automations".to_owned(), values: BTreeMap::from([("run".to_owned(), json!("on"))]) };
    h.person.call::<stations::Configure>(&on).await.unwrap();
    let garden = upkeep_garden(&h).await;
    let here = TendyStart { scarf: ScarfId::from_static("upkeep"), garden: garden.clone(), machine: "home".to_owned() };
    h.person.call::<TendiesStart>(&here).await.unwrap();
    let in_garden = async || {
        let mut board = h.person.board().await.unwrap();
        let snapshot = board.next().await.unwrap().expect("Home's board ended");
        snapshot
            .stations
            .iter()
            .filter(|station| station.id == garden.as_str())
            .flat_map(|station| station.sessions.iter().map(|row| row.machine.clone()))
            .collect::<Vec<_>>()
    };
    let tick = async || {
        for _ in 0..3 {
            h.reached.fake.clock.advance(std::time::Duration::from_secs(61));
            for _ in 0..2_000 {
                tokio::task::yield_now().await;
            }
        }
    };
    tick().await;
    let before = in_garden().await;

    // Upkeep on the devbox has no folder set, so it fails on its tick: an outage there and only there.
    let start = json!({ "scarf": "upkeep", "garden": "home", "machine": "devbox" });
    let started = h.reached.link.request(&Hand::Person, ask("tendies.start", start)).await.unwrap();
    tick().await;
    let after = eventually(async || {
        let holders = in_garden().await;
        (!holders.is_empty()).then_some(holders)
    })
    .await;

    assert!(started.get("done").is_some(), "the devbox did not start Upkeep: {started}");
    assert!(before.is_empty(), "the role was held before anything failed: {before:?}");
    assert_eq!(after, ["home"], "the devbox's outage did not reach the Upkeep garden's role on Home");
}
