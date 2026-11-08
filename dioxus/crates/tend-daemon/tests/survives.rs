#![allow(clippy::unwrap_used, clippy::expect_used)]
//! What the person set stays set: a daemon that stops and starts again, and a newcomer taking over
//! from a running daemon, each read what the one before kept.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::FutureExt;
use serde_json::{Value, json};
use tend_client::Client;
use tend_daemon::{Daemon, app_credential, compose, tracer};
use tend_link::{FakePipe, Link, Request};
use tend_programs::{Capabilities, FakeProgram, Step};
use tend_repo::FakeRepo;
use tend_sdk::testing::fixture;
use tend_sdk::{EventKind, Outcome, Scarf};
use tend_state::{Change, Key, Writer};
use tend_wire::r#gen::stations;
use tend_wire::r#gen::types::{
    GatewayConfigureInput, NoInput, SessionsAbortInput, SessionsMoveInput, SessionsPromptInput, SessionsPromptInputDelivery, SessionsSpawnInput,
    SessionsSpawnInputConversation, StationsConfigureInput,
};
use tend_wire::r#gen::{gateway, memory, sessions};
use tend_wire::next::{
    Ask, AskId, AskOption, Asker, AsksList, CodeTendy, GardenId, GardensCreate, Hand, MemoryConfigure, MemoryFloor, NewGarden, Question, ScarfId, SessionId,
    TendiesList, TendiesStart, TendyStart, TendyState, Wait,
};
use tend_world::{Bytes, FakeWorld, Install, MachineId, World};

const GIB: u64 = 1 << 30;

/// A code-only scarf whose rule counts its Tendy's starts in its store.
fn counting_starts() -> Scarf {
    let count = fixture::rule("count", &[EventKind::Started], |cx, _| {
        async move {
            let starts = cx.store().get("starts").and_then(|starts| starts.as_u64()).unwrap_or_default();
            cx.store().put("starts", json!(starts + 1)).unwrap();
            Outcome::Settled
        }
        .boxed()
    });
    Scarf { code_only: true, ..fixture::scarf("counter", &[], vec![count]) }
}

struct Bed {
    _dir: tempfile::TempDir,
    fake: FakeWorld,
    install: Install,
    program: Arc<FakeProgram>,
    pipe: FakePipe,
}

impl Bed {
    async fn new() -> Bed {
        let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
        let fake = World::fake();
        let meminfo = format!("MemTotal: {} kB\nMemAvailable: {} kB\n", 16 * GIB / 1024, 8 * GIB / 1024);
        fake.world.files.write_atomic(Path::new("/proc/meminfo"), Bytes::from(meminfo)).await.unwrap();
        let install = Install::under(dir.path());
        let program = Arc::new(FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), fake.world.clone()));
        Bed { _dir: dir, fake, install, program, pipe: FakePipe::default() }
    }

    async fn daemon(&self) -> Daemon {
        let (lanes, at) = (self.pipe.clone(), MachineId::parse("mac").unwrap());
        let far: tend_daemon::TakeLanes = Box::new(move || Ok(lanes.serve(&at)));
        let repo = Arc::new(FakeRepo::default());
        let mut parts = tracer::parts("test", MachineId::parse("mac").unwrap(), vec![self.program.clone()], PathBuf::from("/helper"), repo, far).unwrap();
        parts.scarves.push(counting_starts());
        compose(self.fake.world.clone(), self.install.clone(), parts).await.unwrap()
    }

    async fn person(&self) -> Client {
        let app = self.fake.world.files.read(&app_credential(&self.install)).await.unwrap();
        Client::for_app(self.install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap()
    }

    /// A daemon that stops, then one that starts on the same install.
    async fn restart(&self, first: Daemon) -> Daemon {
        first.run(futures::future::ready(())).await.unwrap();
        self.daemon().await
    }

    /// A newcomer that takes over from the running `first`, which stops once it has let go.
    async fn hand_over(&self, first: Daemon) -> Daemon {
        let second = self.daemon().await;
        first.run(std::future::pending()).await.unwrap();
        second
    }

    async fn floor(&self) -> u64 {
        let hosts = self.person().await.call::<memory::Machines>(&NoInput {}).await.unwrap().hosts;
        hosts[0].memory.floor_bytes.as_u64().unwrap()
    }

    async fn set_floor(&self, floor_bytes: Option<u64>) {
        self.person().await.call::<MemoryConfigure>(&MemoryFloor { machine: "mac".to_owned(), floor_bytes }).await.unwrap();
    }
}

// traces: D16 keep "The person's floor is kept across a restart and a handover; the floor taken away stays away"
#[tokio::test]
async fn the_persons_memory_floor_survives_a_restart_and_taking_it_away_survives_too() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    bed.set_floor(Some(6 * GIB)).await;

    let second = bed.restart(first).await;
    assert_eq!(bed.floor().await, 6 * GIB, "a restart forgot the person's floor");

    bed.set_floor(None).await;
    let _third = bed.restart(second).await;
    assert_eq!(bed.floor().await, 4 * GIB, "a floor taken away came back; a quarter of the machine was expected");
}

// traces: D16 keep "The person's floor is kept across a restart and a handover; the floor taken away stays away"
#[tokio::test]
async fn the_persons_memory_floor_survives_a_handover() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    bed.set_floor(Some(6 * GIB)).await;

    let _second = bed.hand_over(first).await;

    assert_eq!(bed.floor().await, 6 * GIB, "the newcomer did not take the person's floor over");
}

async fn phone_access_on(bed: &Bed) -> String {
    let on = bed.person().await.call::<gateway::Configure>(&GatewayConfigureInput { enabled: true }).await.unwrap();
    on.fingerprint.unwrap()
}

// traces: D17 keep "Access, the seal and the phones are kept across a restart and a handover"
#[tokio::test]
async fn phone_access_and_the_seal_phones_pinned_survive_a_restart() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let pinned = phone_access_on(&bed).await;

    let _second = bed.restart(first).await;

    let status = bed.person().await.call::<gateway::Status>(&NoInput {}).await.unwrap();
    assert!(status.enabled, "a restart turned phone access off");
    assert_eq!(status.fingerprint.unwrap(), pinned, "a restart changed the seal, so every phone would pair again");
}

// traces: D17 keep "Access, the seal and the phones are kept across a restart and a handover"
#[tokio::test]
async fn phone_access_and_the_seal_phones_pinned_survive_a_handover() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let pinned = phone_access_on(&bed).await;

    let _second = bed.hand_over(first).await;

    let status = bed.person().await.call::<gateway::Status>(&NoInput {}).await.unwrap();
    assert!(status.enabled, "a handover turned phone access off");
    assert_eq!(status.fingerprint.unwrap(), pinned, "a handover changed the seal, so every phone would pair again");
}

async fn spawned(bed: &Bed) -> String {
    let person = bed.person().await;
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
    let spawn = SessionsSpawnInput {
        station_id: "builder".to_owned(),
        display_name: "receiver".to_owned(),
        subtitle: None,
        refs: None,
        launch: None,
        conversation: Some(conversation),
        resting: None,
        link: None,
        parent: None,
        unlisted: None,
    };
    person.call::<sessions::Spawn>(&spawn).await.unwrap().id
}

/// A session the person stopped, holding mail another machine forwarded to it. Answers its id.
async fn stopped_holding_mail(bed: &Bed) -> String {
    let person = bed.person().await;
    let id = spawned(bed).await;
    person.call::<sessions::Abort>(&SessionsAbortInput { id: id.clone() }).await.unwrap();
    let link = Link::start(MachineId::parse("mac").unwrap(), Arc::new(bed.pipe.clone()), bed.fake.world.clone());
    let mail = json!({ "to": id, "words": "Mail from home: the plan is ready", "key": "held-1" });
    let answer = link.request(&Hand::Tend, Request { procedure: "mail.deliver".to_owned(), input: mail }).await.unwrap();
    assert!(answer.get("queued").is_some(), "the stopped session did not hold the mail: {answer}");
    id
}

async fn the_person_says_carry_on(bed: &Bed, id: String) {
    let prompt = SessionsPromptInput {
        id,
        message: "carry on".to_owned(),
        attachments: None,
        delivery: SessionsPromptInputDelivery::Queue,
        recall: None,
        request_id: None,
        expected_input_revision: None,
    };
    bed.person().await.call::<sessions::Prompt>(&prompt).await.unwrap();
    settle().await;
}

fn said_first(bed: &Bed, first: &str) {
    let said: Vec<String> = bed.program.deliveries().into_iter().map(|delivery| delivery.text).collect();
    let held = said.iter().filter(|text| text.contains(first)).count();
    assert_eq!(held, 1, "the words it held did not reach it once: {said:?}");
    assert!(said[0].contains(first), "the words it held did not go first: {said:?}");
}

// traces: D5 keep "What a conversation holds, and whether the person's Stop still holds it, is kept in its own folder"
#[tokio::test]
async fn mail_a_stopped_session_held_reaches_it_once_after_a_restart() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let id = stopped_holding_mail(&bed).await;

    let _second = bed.restart(first).await;
    the_person_says_carry_on(&bed, id).await;

    said_first(&bed, "the plan is ready");
}

// traces: D5 keep "What a conversation holds, and whether the person's Stop still holds it, is kept in its own folder"
#[tokio::test]
async fn mail_a_stopped_session_held_reaches_it_once_after_a_handover() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let id = stopped_holding_mail(&bed).await;

    let _second = bed.hand_over(first).await;
    the_person_says_carry_on(&bed, id).await;

    said_first(&bed, "the plan is ready");
}

/// A monitor on the state document, as the daemon before kept it, and automations on.
async fn kept_monitor(bed: &Bed, id: &str, when: serde_json::Value) {
    let (writer, _) = Writer::open(&bed.install.state_dir(), &bed.fake.world).await.unwrap();
    let added = tend_world::Clock::wall(&bed.fake.clock);
    let kept = json!({ "owner": id, "spec": { "when": when, "then": { "wake": { "to": id, "body": "time to look" } } }, "added": added, "previous": null });
    writer
        .commit(|doc| {
            doc.put(Key::parse("monitors/monitor-kept").unwrap(), kept).unwrap();
            Change::Write
        })
        .await
        .unwrap();
}

async fn automations_on(bed: &Bed) {
    let on = StationsConfigureInput { name: "automations".to_owned(), values: std::collections::BTreeMap::from([("run".to_owned(), json!("on"))]) };
    bed.person().await.call::<stations::Configure>(&on).await.unwrap();
}

async fn settle() {
    for _ in 0..200 {
        tokio::task::yield_now().await;
    }
}

fn woken(bed: &Bed) -> usize {
    bed.program.deliveries().iter().filter(|delivery| delivery.text.contains("time to look")).count()
}

// traces: D23 keep "Each monitor is kept with when it was added and its check's last answer"
#[tokio::test]
async fn the_daemon_that_starts_runs_the_monitors_the_last_one_kept_once_its_sessions_are_back() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let id = spawned(&bed).await;
    automations_on(&bed).await;
    first.run(futures::future::ready(())).await.unwrap();
    kept_monitor(&bed, &id, json!({ "at": tend_world::Clock::wall(&bed.fake.clock) })).await;

    let _second = bed.daemon().await;
    settle().await;

    assert_eq!(woken(&bed), 1, "the moment that passed while no daemon ran did not fire");
}

// traces: D23 keep "Each monitor is kept with when it was added and its check's last answer"
#[tokio::test]
async fn a_newcomer_runs_a_monitor_on_and_the_daemon_it_took_over_from_runs_it_no_more() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let id = spawned(&bed).await;
    automations_on(&bed).await;
    first.run(futures::future::ready(())).await.unwrap();
    kept_monitor(&bed, &id, json!({ "every": 60_000 })).await;
    let second = bed.daemon().await;

    let _third = bed.hand_over(second).await;
    bed.fake.clock.advance(std::time::Duration::from_mins(1));
    settle().await;

    assert_eq!(woken(&bed), 1, "the schedule did not run once across the handover");
}

/// An ask on the state document, as the daemon before kept it.
async fn kept_ask(bed: &Bed, from: Asker) {
    let (writer, _) = Writer::open(&bed.install.state_dir(), &bed.fake.world).await.unwrap();
    let raised_at = tend_world::Clock::wall(&bed.fake.clock);
    let option = |label: &str| AskOption { label: label.to_owned(), consequence: "none".to_owned(), lean: false, whole: None };
    let ask = Ask {
        id: AskId::parse("ask-kept").unwrap(),
        from,
        context: "choosing the store".to_owned(),
        questions: vec![Question { question: "Which store?".to_owned(), options: vec![option("Files"), option("Postgres")] }],
        wait: Wait::Blocks,
        raised_at,
        answer_by: raised_at,
        field: Default::default(),
    };
    let kept = json!({ "ask": ask, "state": "open", "round": 0 });
    writer
        .commit(|doc| {
            doc.put(Key::parse("asks/ask-kept").unwrap(), kept).unwrap();
            Change::Write
        })
        .await
        .unwrap();
}

async fn asks_listed(bed: &Bed) -> Vec<String> {
    let listed = bed.person().await.call::<AsksList>(&NoInput {}).await.unwrap();
    listed.into_iter().map(|ask| ask.id.to_string()).collect()
}

// traces: D27 keep "Every ask is a part of the state document"
#[tokio::test]
async fn the_person_still_reads_an_open_ask_after_a_restart_and_after_a_handover() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let id = spawned(&bed).await;
    first.run(futures::future::ready(())).await.unwrap();
    kept_ask(&bed, Asker::Session(SessionId::parse(&id).unwrap())).await;

    let second = bed.daemon().await;
    assert_eq!(asks_listed(&bed).await, ["ask-kept"], "a restart lost the open ask");

    let _third = bed.hand_over(second).await;
    assert_eq!(asks_listed(&bed).await, ["ask-kept"], "a handover lost the open ask");
}

async fn counting_tendy(bed: &Bed) {
    let start = TendyStart { scarf: ScarfId::from_static("counter"), garden: GardenId::from_static("home"), machine: "mac".to_owned() };
    bed.person().await.call::<TendiesStart>(&start).await.unwrap();
    settle().await;
}

/// How many starts the counting Tendy's store holds, once its daemon has stopped.
async fn starts_kept(bed: &Bed, last: Daemon) -> u64 {
    last.run(futures::future::ready(())).await.unwrap();
    let (_writer, doc) = Writer::open(&bed.install.state_dir(), &bed.fake.world).await.unwrap();
    let part = doc.keys("stores/scarf/home/counter").next().expect("the store's key is not in the document").clone();
    let entry = doc.get::<Value>(&part).unwrap().unwrap();
    entry["value"].as_u64().unwrap()
}

// traces: D3 keep "Every toolset's store and every scarf's in a garden is kept over the state writer"
#[tokio::test]
async fn a_scarfs_store_survives_a_restart() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    counting_tendy(&bed).await;

    let second = bed.restart(first).await;
    settle().await;

    assert_eq!(starts_kept(&bed, second).await, 2, "the Tendy did not count on from what the last daemon kept");
}

// traces: D3 keep "Every toolset's store and every scarf's in a garden is kept over the state writer"
#[tokio::test]
async fn a_scarfs_store_survives_a_handover() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    counting_tendy(&bed).await;

    let second = bed.hand_over(first).await;
    settle().await;

    assert_eq!(starts_kept(&bed, second).await, 2, "the Tendy did not count on from what the old daemon kept");
}

async fn the_tendy(bed: &Bed) -> CodeTendy {
    let listed = bed.person().await.call::<TendiesList>(&NoInput {}).await.unwrap();
    listed.into_iter().next().expect("the Tendy did not come back")
}

// traces: D24 keep "A code Tendy that raised an ask still open waits on it after a restart or a handover (R2 tells it from D27)."
#[tokio::test]
async fn a_tendy_still_waits_on_its_open_ask_after_a_restart_and_after_a_handover() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    counting_tendy(&bed).await;
    let tendy = the_tendy(&bed).await.id;
    first.run(futures::future::ready(())).await.unwrap();
    kept_ask(&bed, Asker::Tendy(tendy)).await;

    let second = bed.daemon().await;
    settle().await;
    assert!(matches!(the_tendy(&bed).await.state, TendyState::WaitingOnYou { .. }), "a restart forgot what the Tendy waits on");

    let _third = bed.hand_over(second).await;
    settle().await;
    assert!(matches!(the_tendy(&bed).await.state, TendyState::WaitingOnYou { .. }), "a handover forgot what the Tendy waits on");
}

async fn scarf_changed_twice(bed: &Bed, id: &str) {
    let person = bed.person().await;
    for scarf in ["reviewer", "scout"] {
        person.call::<sessions::Move>(&SessionsMoveInput { id: id.to_owned(), station_id: scarf.to_owned() }).await.unwrap();
    }
}

/// A resting session whose scarf the person changed, then changed again to `scout`. Answers its id.
async fn resting_in_another_scarf(bed: &Bed) -> String {
    let id = spawned(bed).await;
    settle().await;
    scarf_changed_twice(bed, &id).await;
    settle().await;
    assert!(bed.program.deliveries().is_empty(), "a scarf press woke a resting agent");
    id
}

/// A session in a turn its background agent holds open, whose scarf the person changed, then changed
/// again to `scout`. Answers its id.
async fn working_in_another_scarf(bed: &Bed) -> String {
    let id = spawned(bed).await;
    settle().await;
    bed.program.play(vec![Step::Agent("scout".to_owned())]);
    the_person_says_carry_on(bed, id.clone()).await;
    scarf_changed_twice(bed, &id).await;
    settle().await;
    assert_eq!(bed.program.deliveries().len(), 1, "a scarf press reached a working agent");
    id
}

/// The restart carries on the turn it cut off, and that real wake tells the last change, once and first.
fn told_once_with_the_wake(bed: &Bed) {
    let said: Vec<String> = bed.program.deliveries().into_iter().map(|delivery| delivery.text).collect();
    let told: Vec<&String> = said.iter().filter(|text| text.contains("you wear the scout scarf now")).collect();
    assert_eq!(told.len(), 1, "the notice did not reach it once: {said:?}");
    assert!(told[0].starts_with("The person changed your scarf"), "the notice did not go first: {said:?}");
    assert!(told[0].ends_with("Continue the interrupted work."), "the notice took a turn of its own: {said:?}");
    assert!(!said.iter().any(|text| text.contains("reviewer")), "it replayed a change: {said:?}");
}

// traces: D5 keep "A notice never starts a turn and never steers"
#[tokio::test]
async fn a_working_agents_new_scarf_survives_a_restart_and_reaches_it_once_with_the_turn_that_carries_on() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let id = working_in_another_scarf(&bed).await;

    let _second = bed.restart(first).await;
    settle().await;
    the_person_says_carry_on(&bed, id).await;

    told_once_with_the_wake(&bed);
}

// traces: D5 keep "A notice never starts a turn and never steers"
#[tokio::test]
async fn a_working_agents_new_scarf_survives_a_handover_and_reaches_it_once_with_the_turn_that_carries_on() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let id = working_in_another_scarf(&bed).await;

    let _second = bed.hand_over(first).await;
    settle().await;
    the_person_says_carry_on(&bed, id).await;

    told_once_with_the_wake(&bed);
}

// traces: D5 keep "A notice never starts a turn and never steers"
#[tokio::test]
async fn a_resting_agents_new_scarf_reaches_it_once_with_what_wakes_it_after_a_restart() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let id = resting_in_another_scarf(&bed).await;

    let _second = bed.restart(first).await;
    settle().await;
    assert!(bed.program.deliveries().is_empty(), "the restart woke a resting agent");
    the_person_says_carry_on(&bed, id).await;

    said_first(&bed, "you wear the scout scarf now");
    let said = bed.program.deliveries();
    assert_eq!(said.len(), 1, "the notice took a turn of its own: {said:?}");
    assert!(!said[0].text.contains("reviewer"), "it replayed a change: {said:?}");
}

// traces: D5 keep "A notice never starts a turn and never steers"
#[tokio::test]
async fn a_resting_agents_new_scarf_reaches_it_once_with_what_wakes_it_after_a_handover() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let id = resting_in_another_scarf(&bed).await;

    let _second = bed.hand_over(first).await;
    settle().await;
    the_person_says_carry_on(&bed, id).await;

    said_first(&bed, "you wear the scout scarf now");
}

/// Which code Tendy stands in each garden but Home, by the scarf it wears.
async fn tending(bed: &Bed) -> Vec<(String, String)> {
    let listed = bed.person().await.call::<TendiesList>(&NoInput {}).await.unwrap();
    let mut tending: Vec<(String, String)> =
        listed.into_iter().filter(|tendy| tendy.garden.as_str() != "home").map(|tendy| (tendy.garden.to_string(), tendy.scarf.to_string())).collect();
    tending.sort();
    tending
}

/// `garden`'s picks rewritten on the state document while no daemon runs, as a later change of
/// its rules leaves them.
async fn repicked(bed: &Bed, garden: &str, picks: &[&str]) {
    let (writer, _) = Writer::open(&bed.install.state_dir(), &bed.fake.world).await.unwrap();
    let key = Key::parse(&format!("gardens/{garden}")).unwrap();
    writer
        .commit(|doc| {
            let mut kept = (*doc.get::<Value>(&key).unwrap().unwrap()).clone();
            kept["garden"]["scarves"] = json!(picks);
            doc.put(key.clone(), kept).unwrap();
            Change::Write
        })
        .await
        .unwrap();
}

/// The code Tendies standing in `garden`, by the scarf each wears.
async fn tending_in(bed: &Bed, garden: &str) -> Vec<String> {
    tending(bed).await.into_iter().filter(|(stands, _)| stands == garden).map(|(_, scarf)| scarf).collect()
}

// traces: D20 keep "A garden whose rules change runs a code Tendy of its rules now, and the one of its old rules ends for good"
#[tokio::test]
async fn a_garden_whose_rules_changed_runs_a_code_tendy_of_its_new_rules_and_its_old_one_ends() {
    let bed = Bed::new().await;
    let first = bed.daemon().await;
    let docs = NewGarden {
        name: "Docs".to_owned(),
        goal: String::new(),
        end_condition: None,
        scarves: vec![ScarfId::from_static("builder")],
        roles: Default::default(),
    };
    bed.person().await.call::<GardensCreate>(&docs).await.unwrap();
    assert_eq!(tending_in(&bed, "docs").await, ["no-rules"]);
    first.run(futures::future::ready(())).await.unwrap();

    repicked(&bed, "docs", &["builder", "plan"]).await;
    let second = bed.daemon().await;
    settle().await;
    assert_eq!(tending_in(&bed, "docs").await, ["plan"], "the garden kept the Tendy of its old rules");

    let _third = bed.restart(second).await;
    settle().await;
    assert_eq!(tending_in(&bed, "docs").await, ["plan"], "the Tendy of its old rules came back after a restart");
}
