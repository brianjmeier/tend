#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use tend_link::{FakePipe, Link};
use tend_machines::{Admission, MachineFile, MachineFiles, Machines, MemoryAsk, MemoryReading, Ssh, StartedBy};
use tend_wire::next::{Answer, RefusalKind};
use tend_wire::stream::BuildId;
use tend_world::{Bytes, Exit, FakeWorld, Install, MachineId, Output, Script, World};
use tokio::sync::watch;

const GIB: u64 = 1024 * 1024 * 1024;

fn devbox() -> MachineId {
    MachineId::parse("devbox").unwrap()
}

type Links = watch::Receiver<BTreeMap<MachineId, Arc<Link>>>;

struct Fixture {
    machines: Machines,
    links: Links,
    memory: watch::Sender<Option<MemoryReading>>,
}

fn machines(w: World, install: Install, ssh: Ssh) -> Fixture {
    let (links_sender, links) = watch::channel(BTreeMap::new());
    let (memory, reading) = watch::channel(Some(MemoryReading { total_bytes: 16 * GIB, available_bytes: 8 * GIB }));
    Fixture { machines: Machines::new(w, install, ssh, links_sender, reading), links, memory }
}

/// Machines over the fake world, whose ssh does what each test scripts.
fn faked() -> (FakeWorld, Fixture) {
    let fake = FakeWorld::new();
    let fixture = machines(fake.world.clone(), Install::for_home(Path::new("/home/person")), Ssh { program: "/usr/bin/ssh".into(), env: Vec::new() });
    fixture.machines.add(devbox(), "devbox".into(), Arc::new(FakePipe::default()));
    (fake, fixture)
}

fn ended(code: i32, stderr: &str) -> Script {
    Script::Ends(Output { exit: Exit::Code(code), stdout: Bytes::new(), stderr: Bytes::from(stderr.to_owned()) })
}

/// A machine played by this one: an `ssh` that runs the far command here, in `home`, and a
/// `systemctl` that writes down what it was asked.
struct Far {
    _dir: tempfile::TempDir,
    home: PathBuf,
    fixture: Fixture,
}

fn write_program(path: &Path, body: &str) {
    std::fs::write(path, format!("#!/bin/sh\n{body}")).unwrap();
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

fn far() -> Far {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path().join("home");
    let bin = dir.path().join("bin");
    std::fs::create_dir_all(&home).unwrap();
    std::fs::create_dir_all(&bin).unwrap();
    write_program(&bin.join("ssh"), "while [ \"$1\" != -- ]; do shift; done\nshift 2\nexec \"$@\"\n");
    write_program(&bin.join("systemctl"), "echo \"$*\" >> \"$HOME/systemctl.log\"\n");
    let env = vec![("HOME".to_owned(), home.display().to_string()), ("PATH".to_owned(), format!("{}:/usr/bin:/bin", bin.display()))];
    let world = World { processes: World::real().processes, ..FakeWorld::new().world };
    let fixture = machines(world, Install::for_home(Path::new("/Users/person")), Ssh { program: bin.join("ssh"), env });
    fixture.machines.add(devbox(), "devbox".into(), Arc::new(FakePipe::default()));
    Far { _dir: dir, home, fixture }
}

impl Far {
    fn data(&self) -> PathBuf {
        self.home.join(".local/share/dev.tend")
    }

    fn stage(&self, build: &str) {
        let builds = self.data().join("builds").join(build);
        std::fs::create_dir_all(&builds).unwrap();
        write_program(&builds.join("tend-daemon"), "exit 0\n");
    }

    fn asked(&self) -> String {
        std::fs::read_to_string(self.home.join("systemctl.log")).unwrap_or_default()
    }
}

fn refusal(answer: Answer) -> (RefusalKind, String) {
    match answer {
        Answer::Refused(refusal) => (refusal.kind, refusal.why),
        other => panic!("not refused: {other:?}"),
    }
}

#[tokio::test]
async fn adding_a_machine_publishes_its_link_to_every_reader_and_removing_it_drops_it() {
    let (_fake, fixture) = faked();
    assert!(fixture.links.borrow().contains_key(&devbox()));
    fixture.machines.remove(&devbox());
    assert!(fixture.links.borrow().is_empty());
}

#[tokio::test]
async fn adding_a_machine_already_linked_keeps_its_one_link() {
    let (_fake, fixture) = faked();
    let first = fixture.links.borrow().get(&devbox()).cloned().unwrap();
    fixture.machines.add(devbox(), "devbox-2".into(), Arc::new(FakePipe::default()));
    let now = fixture.links.borrow().get(&devbox()).cloned().unwrap();
    assert!(Arc::ptr_eq(&first, &now));
}

#[tokio::test]
async fn provisioning_writes_and_starts_the_service_under_the_rust_apps_name_and_data_folder() {
    let far = far();
    far.stage("b1");
    std::os::unix::fs::symlink("builds/b1", far.data().join("current")).unwrap();

    let answer = far.fixture.machines.provision(&devbox()).await;

    let Answer::Done(done) = answer else { panic!("not provisioned: {answer:?}") };
    assert_eq!(done.fields()["service"], "dev.tend.daemon.service");
    let unit = std::fs::read_to_string(far.home.join(".config/systemd/user/dev.tend.daemon.service")).unwrap();
    assert!(unit.contains("ExecStart=%h/.local/share/dev.tend/current/tend-daemon --under %h/.local/share/dev.tend\n"), "{unit}");
    assert_eq!(far.asked(), "--user daemon-reload\n--user enable --now dev.tend.daemon.service\n");
}

// traces: D16 not "the TS app's remote service name"
#[tokio::test]
async fn provisioning_never_names_the_ts_apps_service_or_folder() {
    let far = far();
    far.stage("b1");
    std::os::unix::fs::symlink("builds/b1", far.data().join("current")).unwrap();

    far.fixture.machines.provision(&devbox()).await;

    let units: Vec<String> =
        std::fs::read_dir(far.home.join(".config/systemd/user")).unwrap().map(|entry| entry.unwrap().file_name().into_string().unwrap()).collect();
    assert_eq!(units, ["dev.tend.daemon.service"]);
    let written = format!("{}{}", std::fs::read_to_string(far.home.join(".config/systemd/user/dev.tend.daemon.service")).unwrap(), far.asked());
    for ts in ["dev.michiadas.tend", "tend-daemon.service", "tend.service"] {
        assert!(!written.contains(ts), "{ts} in {written}");
    }
}

#[tokio::test]
async fn provisioning_a_machine_with_no_staged_build_is_refused_in_the_machines_words_and_starts_nothing() {
    let far = far();

    let (kind, why) = refusal(far.fixture.machines.provision(&devbox()).await);

    assert_eq!(kind, RefusalKind::Invalid);
    assert!(why.starts_with("devbox refused provisioning: no build is staged in "), "{why}");
    assert_eq!(far.asked(), "");
}

// traces: D16 not "activation confirm that loop on a lost reply"
#[tokio::test]
async fn a_provision_whose_reply_is_lost_runs_once_and_says_it_may_have_run() {
    let (fake, fixture) = faked();
    fake.processes.script("/usr/bin/ssh", ended(255, "Connection to devbox closed by remote host."));

    let (kind, why) = refusal(fixture.machines.provision(&devbox()).await);
    fake.clock.advance(Duration::from_secs(600));
    tokio::task::yield_now().await;

    assert_eq!(kind, RefusalKind::Unreachable);
    assert!(why.contains("provisioning may have run"), "{why}");
    assert_eq!(fake.processes.ran().len(), 1);
}

// traces: D16 not "Setup sync and activation confirm that loop on a lost reply"
#[tokio::test]
async fn an_update_whose_reply_is_lost_runs_once_and_says_it_may_have_run() {
    let (fake, fixture) = faked();
    fake.processes.script("/usr/bin/ssh", ended(255, ""));

    let (kind, why) = refusal(fixture.machines.update(&devbox(), BuildId::from_static("b2")).await);
    fake.clock.advance(Duration::from_secs(600));
    tokio::task::yield_now().await;

    assert_eq!(kind, RefusalKind::Unreachable);
    assert!(why.contains("the update may have run"), "{why}");
    assert_eq!(fake.processes.ran().len(), 1);
}

#[tokio::test]
async fn an_ssh_that_cannot_start_says_the_work_never_reached_the_machine() {
    let (fake, fixture) = faked();
    fake.processes.script("/usr/bin/ssh", Script::Ends(Output { exit: Exit::NotStarted("no such file".into()), stdout: Bytes::new(), stderr: Bytes::new() }));

    let (kind, why) = refusal(fixture.machines.provision(&devbox()).await);

    assert_eq!(kind, RefusalKind::Unreachable);
    assert_eq!(why, "ssh could not start, so provisioning did not reach devbox: no such file");
}

#[tokio::test]
async fn updating_points_the_service_at_the_staged_build_and_restarts_it() {
    let far = far();
    far.stage("b1");
    far.stage("b2");
    std::os::unix::fs::symlink("builds/b1", far.data().join("current")).unwrap();

    let answer = far.fixture.machines.update(&devbox(), BuildId::from_static("b2")).await;

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_eq!(std::fs::read_link(far.data().join("current")).unwrap(), Path::new("builds/b2"));
    assert_eq!(far.asked(), "--user restart dev.tend.daemon.service\n");
}

#[tokio::test]
async fn an_update_to_a_build_the_machine_has_not_staged_is_refused_and_keeps_the_running_one() {
    let far = far();
    far.stage("b1");
    std::os::unix::fs::symlink("builds/b1", far.data().join("current")).unwrap();

    let (kind, why) = refusal(far.fixture.machines.update(&devbox(), BuildId::from_static("b9")).await);

    assert_eq!(kind, RefusalKind::Invalid);
    assert!(why.starts_with("devbox refused the update: build b9 is not staged in "), "{why}");
    assert_eq!(std::fs::read_link(far.data().join("current")).unwrap(), Path::new("builds/b1"));
    assert_eq!(far.asked(), "");
}

#[tokio::test]
async fn work_on_a_machine_tend_does_not_know_is_refused_unknown_naming_the_known_ones() {
    let (fake, fixture) = faked();
    let elsewhere = MachineId::parse("laptop").unwrap();

    let (kind, why) = refusal(fixture.machines.provision(&elsewhere).await);

    assert_eq!(kind, RefusalKind::Unknown { closest: vec!["devbox".into()] });
    assert_eq!(why, "Tend knows no machine laptop");
    assert!(fake.processes.ran().is_empty());
}

#[tokio::test]
async fn files_lists_what_the_machine_holds_for_the_person() {
    let far = far();
    let files = far.data().join("files");
    std::fs::create_dir_all(&files).unwrap();
    std::fs::write(files.join("notes.txt"), "four").unwrap();
    std::fs::write(files.join("a report.pdf"), "twelve bytes").unwrap();

    let held = far.fixture.machines.files(&devbox()).await;

    assert_eq!(held, MachineFiles::Held(vec![MachineFile { name: "a report.pdf".into(), bytes: 12 }, MachineFile { name: "notes.txt".into(), bytes: 4 }]));
}

#[tokio::test]
async fn files_on_a_machine_that_holds_none_is_an_empty_list() {
    let far = far();
    assert_eq!(far.fixture.machines.files(&devbox()).await, MachineFiles::Held(Vec::new()));
}

#[tokio::test]
async fn files_on_a_machine_ssh_cannot_reach_says_so() {
    let (fake, fixture) = faked();
    fake.processes.script("/usr/bin/ssh", ended(255, "ssh: connect to host devbox: Connection refused"));

    let MachineFiles::Refused(refusal) = fixture.machines.files(&devbox()).await else { panic!("listed") };

    assert_eq!(refusal.kind, RefusalKind::Unreachable);
    assert!(refusal.why.contains("Connection refused"), "{}", refusal.why);
}

fn ask(key: &str, gib: u64, by: StartedBy) -> MemoryAsk {
    MemoryAsk { owner: "sessions".into(), key: key.into(), bytes: gib * GIB, by }
}

fn reading(fixture: &Fixture, total_gib: u64, available_gib: u64) {
    fixture.memory.send_replace(Some(MemoryReading { total_bytes: total_gib * GIB, available_bytes: available_gib * GIB }));
}

#[tokio::test]
async fn a_start_is_admitted_while_the_floor_stays_free() {
    let (_fake, fixture) = faked();
    reading(&fixture, 16, 8);
    assert_eq!(fixture.machines.admit(ask("a", 4, StartedBy::Automatic)), Admission::Admitted);
}

#[tokio::test]
async fn a_start_that_would_cross_the_floor_waits_with_its_place_in_line() {
    let (_fake, fixture) = faked();
    reading(&fixture, 16, 5);

    assert_eq!(fixture.machines.admit(ask("a", 2, StartedBy::Automatic)), Admission::Waiting { ahead: 0 });
    assert_eq!(fixture.machines.admit(ask("b", 2, StartedBy::Automatic)), Admission::Waiting { ahead: 1 });
    reading(&fixture, 16, 7);
    assert_eq!(fixture.machines.admit(ask("a", 2, StartedBy::Automatic)), Admission::Admitted);
}

#[tokio::test]
async fn the_persons_and_blocked_on_starts_go_ahead_of_automatic_ones() {
    let (_fake, fixture) = faked();
    reading(&fixture, 16, 4);
    fixture.machines.admit(ask("auto", 1, StartedBy::Automatic));
    fixture.machines.admit(ask("mine", 1, StartedBy::Person));

    assert_eq!(fixture.machines.admit(ask("blocked", 1, StartedBy::Blocking)), Admission::Waiting { ahead: 0 });
    assert_eq!(fixture.machines.admit(ask("mine", 1, StartedBy::Person)), Admission::Waiting { ahead: 1 });
    assert_eq!(fixture.machines.admit(ask("auto", 1, StartedBy::Automatic)), Admission::Waiting { ahead: 2 });
}

#[tokio::test]
async fn an_admitted_start_counts_against_the_floor_for_a_minute() {
    let (fake, fixture) = faked();
    reading(&fixture, 16, 8);
    assert_eq!(fixture.machines.admit(ask("a", 3, StartedBy::Automatic)), Admission::Admitted);

    assert_eq!(fixture.machines.admit(ask("b", 3, StartedBy::Automatic)), Admission::Waiting { ahead: 0 });
    fake.clock.advance(Duration::from_secs(60));
    assert_eq!(fixture.machines.admit(ask("b", 3, StartedBy::Automatic)), Admission::Admitted);
}

#[tokio::test]
async fn a_head_that_does_not_fit_lets_smaller_starts_by_for_two_minutes_at_most() {
    let (fake, fixture) = faked();
    reading(&fixture, 16, 6);
    assert_eq!(fixture.machines.admit(ask("big", 4, StartedBy::Automatic)), Admission::Waiting { ahead: 0 });
    assert_eq!(fixture.machines.admit(ask("small", 1, StartedBy::Automatic)), Admission::Admitted);

    fake.clock.advance(Duration::from_secs(120));
    assert_eq!(fixture.machines.admit(ask("later", 1, StartedBy::Automatic)), Admission::Waiting { ahead: 1 });
}

#[tokio::test]
async fn with_no_reading_every_start_is_admitted() {
    let (_fake, fixture) = faked();
    fixture.memory.send_replace(None);
    assert_eq!(fixture.machines.admit(ask("huge", 1024, StartedBy::Automatic)), Admission::Admitted);
}

#[tokio::test]
async fn the_floor_is_a_quarter_of_memory_unless_the_person_set_one() {
    let (_fake, fixture) = faked();
    reading(&fixture, 16, 6);
    assert_eq!(fixture.machines.admit(ask("a", 2, StartedBy::Person)), Admission::Admitted);
    fixture.machines.set_floor(Some(5 * GIB));

    assert_eq!(fixture.machines.admit(ask("b", 1, StartedBy::Person)), Admission::Waiting { ahead: 0 });
}

#[tokio::test]
async fn a_withdrawn_start_leaves_the_line() {
    let (_fake, fixture) = faked();
    reading(&fixture, 16, 4);
    fixture.machines.admit(ask("first", 1, StartedBy::Automatic));
    fixture.machines.withdraw("sessions", "first");

    assert_eq!(fixture.machines.admit(ask("second", 1, StartedBy::Automatic)), Admission::Waiting { ahead: 0 });
}
