#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::io::Write;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use tend_link::{BoxFuture, Channel, FakePipe, Lane, Link, LinkCredential, LinkFault, Pipe};
use tend_machines::{Admission, MachineFile, Machines, MemoryAsk, StartedBy};
use tend_wire::r#gen::types::FloorSource;
use tend_wire::next::{Answer, Hand, LinkState, MachineFault, MachineReason, MachineVerb, RefusalKind};
use tend_wire::stream::BuildId;
use tend_world::{Bytes, Exit, FakeWorld, Install, MachineId, Output, World};
use tokio::sync::watch;

const GIB: u64 = 1024 * 1024 * 1024;

fn devbox() -> MachineId {
    MachineId::parse("devbox").unwrap()
}

type Links = watch::Receiver<BTreeMap<MachineId, Arc<Link>>>;

struct Fixture {
    machines: Machines,
    links: Links,
    w: World,
}

fn machines(w: World, install: Install) -> Fixture {
    let (links_sender, links) = watch::channel(BTreeMap::new());
    Fixture { machines: Machines::new(w.clone(), install, links_sender), links, w }
}

async fn state(fixture: &Fixture) -> tend_state::Writer {
    tend_state::Writer::open(Path::new("/state"), &fixture.w).await.unwrap().0
}

/// `FakePipe`, counting every script run handed to it, answered or refused, so a run sent again
/// by itself, at once or later, shows.
#[derive(Default)]
struct Counted {
    pipe: FakePipe,
    runs: AtomicUsize,
}

impl Pipe for Counted {
    fn open(&self, m: &MachineId, lane: Lane) -> BoxFuture<'_, Result<Channel, LinkFault>> {
        self.pipe.open(m, lane)
    }

    fn run(&self, m: &MachineId, script: Bytes) -> BoxFuture<'_, Result<Output, LinkFault>> {
        self.runs.fetch_add(1, Ordering::SeqCst);
        self.pipe.run(m, script)
    }
}

/// Machines over the fake world, with devbox reached through a pipe each test scripts.
fn faked() -> (FakeWorld, Fixture, Arc<Counted>) {
    let fake = FakeWorld::new();
    let fixture = machines(fake.world.clone(), Install::for_home(Path::new("/home/person")));
    let pipe = Arc::new(Counted::default());
    fixture.machines.add(devbox(), Arc::clone(&pipe) as Arc<dyn Pipe>);
    (fake, fixture, pipe)
}

/// A machine played by this one: its shell is `sh` in `home`, with a `systemctl` that writes down
/// what it was asked.
struct Far {
    _dir: tempfile::TempDir,
    home: PathBuf,
    fixture: Fixture,
}

fn write_program(path: &Path, body: &str) {
    std::fs::write(path, format!("#!/bin/sh\n{body}")).unwrap();
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

/// `script` run by `sh -s` with only `HOME` and a `PATH` that finds `bin` first, as the far shell.
fn sh(home: &Path, bin: &Path, script: &[u8]) -> Output {
    let mut child = std::process::Command::new("/bin/sh")
        .arg("-s")
        .env_clear()
        .env("HOME", home)
        .env("PATH", format!("{}:/usr/bin:/bin", bin.display()))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(script).unwrap();
    let ran = child.wait_with_output().unwrap();
    Output { exit: Exit::Code(ran.status.code().unwrap()), stdout: Bytes::from(ran.stdout), stderr: Bytes::from(ran.stderr) }
}

fn far() -> Far {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path().join("home");
    let bin = dir.path().join("bin");
    std::fs::create_dir_all(&home).unwrap();
    std::fs::create_dir_all(&bin).unwrap();
    write_program(&bin.join("systemctl"), "echo \"$*\" >> \"$HOME/systemctl.log\"\n");
    let pipe = FakePipe::default();
    let shell_home = home.clone();
    pipe.shell(&devbox(), move |script| sh(&shell_home, &bin, &script));
    let fixture = machines(FakeWorld::new().world, Install::for_home(Path::new("/Users/person")));
    fixture.machines.add(devbox(), Arc::new(pipe));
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

fn lost(procedure: &str) -> RefusalKind {
    RefusalKind::Machine(MachineFault { id: "devbox".into(), procedure: procedure.into(), reason: MachineReason::Deadline, waited: Duration::ZERO })
}

fn refusal(answer: Answer) -> (RefusalKind, String) {
    match answer {
        Answer::Refused(refusal) => (refusal.kind, refusal.why),
        other => panic!("not refused: {other:?}"),
    }
}

#[tokio::test]
async fn adding_a_machine_publishes_its_link_to_every_reader_and_removing_it_drops_it() {
    let (_fake, fixture, _pipe) = faked();
    assert!(fixture.links.borrow().contains_key(&devbox()));
    fixture.machines.remove(&devbox());
    assert!(fixture.links.borrow().is_empty());
}

#[tokio::test]
async fn adding_a_machine_already_linked_keeps_its_one_link() {
    let (_fake, fixture, _pipe) = faked();
    let first = fixture.links.borrow().get(&devbox()).cloned().unwrap();
    fixture.machines.add(devbox(), Arc::new(FakePipe::default()));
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
    assert!(unit.contains("ExecStart=%h/.local/share/dev.tend/current/tend-daemon\n"), "{unit}");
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

// traces: D16 keep "The far daemon learns the link's credential only on its input, from the near daemon that starts it over ssh"
#[tokio::test]
async fn starting_a_machine_hands_its_staged_daemon_the_links_credential_on_its_input_never_its_command_line() {
    let far = far();
    let current = far.data().join("current");
    std::fs::create_dir_all(&current).unwrap();
    write_program(&current.join("tend-daemon"), "echo \"$*\" > \"$HOME/args\"\ncat > \"$HOME/input\"\n");
    let credential = LinkCredential::mint(&FakeWorld::new().world);

    let answer = far.fixture.machines.start(&devbox(), &credential).await;

    assert!(matches!(answer, Answer::Done(_)), "not started: {answer:?}");
    assert_eq!(std::fs::read_to_string(far.home.join("args")).unwrap(), "start\n", "the far daemon was not asked to start");
    assert_eq!(std::fs::read_to_string(far.home.join("input")).unwrap(), format!("{}\n", credential.line()), "the far daemon was not handed the credential");
}

#[tokio::test]
async fn starting_a_machine_with_no_staged_build_is_refused_in_the_machines_words() {
    let far = far();

    let (kind, why) = refusal(far.fixture.machines.start(&devbox(), &LinkCredential::mint(&FakeWorld::new().world)).await);

    assert_eq!(kind, RefusalKind::Invalid);
    assert!(why.starts_with("devbox refused the start: no build is staged in "), "{why}");
}

#[test]
fn a_lane_runs_the_staged_builds_link_from_the_machines_home() {
    let lane = tend_machines::far_command(&Install::for_home(Path::new("/Users/person")));

    assert_eq!(lane, [".local/share/dev.tend/current/tend-daemon", "link"]);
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
    let (fake, fixture, pipe) = faked();
    pipe.pipe.refuse(&devbox(), LinkFault::Unreachable);

    let (kind, why) = refusal(fixture.machines.provision(&devbox()).await);
    fake.clock.advance(Duration::from_secs(600));
    tokio::task::yield_now().await;

    assert_eq!(kind, lost("provisioning"));
    assert_eq!(why, "devbox did not answer provisioning within 0 s; it may have run");
    assert_eq!(pipe.runs.load(Ordering::SeqCst), 1, "sent again by itself");
}

// traces: D16 not "Setup sync and activation confirm that loop on a lost reply"
#[tokio::test]
async fn an_update_whose_reply_is_lost_runs_once_and_says_it_may_have_run() {
    let (fake, fixture, pipe) = faked();
    pipe.pipe.refuse(&devbox(), LinkFault::Unreachable);

    let (kind, why) = refusal(fixture.machines.update(&devbox(), BuildId::from_static("b2")).await);
    fake.clock.advance(Duration::from_secs(600));
    tokio::task::yield_now().await;

    assert_eq!(kind, lost("the update"));
    assert!(why.ends_with("it may have run"), "{why}");
    assert_eq!(pipe.runs.load(Ordering::SeqCst), 1, "sent again by itself");
}

#[tokio::test]
async fn work_on_a_signed_out_machine_answers_signed_out_as_its_pipe_reads_it() {
    let (_fake, fixture, pipe) = faked();
    pipe.pipe.refuse(&devbox(), LinkFault::SignedOut);

    let (kind, why) = refusal(fixture.machines.provision(&devbox()).await);

    let fault = MachineFault { id: "devbox".into(), procedure: "provisioning".into(), reason: MachineReason::SignedOut, waited: Duration::ZERO };
    assert_eq!(kind, RefusalKind::Machine(fault));
    assert_eq!(why, "devbox is signed out, so provisioning did not reach it; sign in to devbox again");
}

#[tokio::test]
async fn work_the_pipe_refuses_answers_in_the_pipes_words() {
    let (_fake, fixture, pipe) = faked();
    pipe.pipe.refuse(&devbox(), LinkFault::Refused("no ssh host is set for devbox".into()));

    let refusal = fixture.machines.files(&devbox()).await.unwrap_err();

    assert!(
        matches!(&refusal.kind, RefusalKind::Machine(MachineFault { reason: MachineReason::Refused { why }, .. }) if why == "no ssh host is set for devbox"),
        "{refusal:?}"
    );
    assert_eq!(refusal.why, "devbox refused listing its files: no ssh host is set for devbox");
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
async fn restarting_restarts_the_service_under_the_rust_apps_name_on_the_build_it_runs() {
    let far = far();
    far.stage("b1");
    std::os::unix::fs::symlink("builds/b1", far.data().join("current")).unwrap();

    let answer = far.fixture.machines.restart_service(&devbox()).await;

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_eq!(std::fs::read_link(far.data().join("current")).unwrap(), Path::new("builds/b1"));
    assert_eq!(far.asked(), "--user restart dev.tend.daemon.service\n");
}

#[tokio::test]
async fn a_restart_whose_reply_is_lost_runs_once_and_says_it_may_have_run() {
    let (fake, fixture, pipe) = faked();
    pipe.pipe.refuse(&devbox(), LinkFault::Unreachable);

    let (kind, _) = refusal(fixture.machines.restart_service(&devbox()).await);
    fake.clock.advance(Duration::from_secs(600));
    tokio::task::yield_now().await;

    assert_eq!(kind, lost("the restart"));
    assert_eq!(pipe.runs.load(Ordering::SeqCst), 1, "sent again by itself");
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
    let (_fake, fixture, pipe) = faked();
    let elsewhere = MachineId::parse("laptop").unwrap();

    let (kind, why) = refusal(fixture.machines.provision(&elsewhere).await);

    assert_eq!(kind, RefusalKind::Unknown { closest: vec!["devbox".into()] });
    assert_eq!(why, "Tend knows no machine laptop");
    assert_eq!(pipe.runs.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn files_lists_what_the_machine_holds_for_the_person() {
    let far = far();
    let files = far.data().join("files");
    std::fs::create_dir_all(&files).unwrap();
    std::fs::write(files.join("notes.txt"), "four").unwrap();
    std::fs::write(files.join("a report.pdf"), "twelve bytes").unwrap();

    let held = far.fixture.machines.files(&devbox()).await;

    assert_eq!(held, Ok(vec![MachineFile { name: "a report.pdf".into(), bytes: 12 }, MachineFile { name: "notes.txt".into(), bytes: 4 }]));
}

#[tokio::test]
async fn files_on_a_machine_that_holds_none_is_an_empty_list() {
    let far = far();
    assert_eq!(far.fixture.machines.files(&devbox()).await, Ok(Vec::new()));
}

#[tokio::test]
async fn files_on_a_machine_out_of_reach_says_so() {
    let (_fake, fixture, pipe) = faked();
    pipe.pipe.refuse(&devbox(), LinkFault::Unreachable);

    let refusal = fixture.machines.files(&devbox()).await.unwrap_err();

    assert_eq!(refusal.kind, lost("listing its files"));
}

fn ask(key: &str, gib: u64, by: StartedBy) -> MemoryAsk {
    MemoryAsk { owner: "sessions".into(), key: key.into(), bytes: gib * GIB, by }
}

/// The machine's memory reads `available_gib` free of `total_gib`, as Linux's `/proc/meminfo` says.
async fn reading(fixture: &Fixture, total_gib: u64, available_gib: u64) {
    let meminfo = format!("MemTotal: {} kB\nMemFree: 1 kB\nMemAvailable: {} kB\n", total_gib * GIB / 1024, available_gib * GIB / 1024);
    fixture.w.files.create_dir_all(Path::new("/proc")).await.unwrap();
    fixture.w.files.write_atomic(Path::new("/proc/meminfo"), Bytes::from(meminfo)).await.unwrap();
}

/// The machine's memory cannot be read: no `/proc/meminfo`, and no `sysctl` that answers.
async fn unread(fixture: &Fixture) {
    let _ = fixture.w.files.remove(Path::new("/proc/meminfo")).await;
}

#[tokio::test]
async fn a_start_is_admitted_while_the_floor_stays_free() {
    let (_fake, fixture, _pipe) = faked();
    reading(&fixture, 16, 8).await;
    assert_eq!(fixture.machines.admit(ask("a", 4, StartedBy::Automatic)).await, Admission::Admitted);
}

#[tokio::test]
async fn a_start_that_would_cross_the_floor_waits_with_its_place_in_line() {
    let (_fake, fixture, _pipe) = faked();
    reading(&fixture, 16, 5).await;

    assert_eq!(fixture.machines.admit(ask("a", 2, StartedBy::Automatic)).await, Admission::Waiting { ahead: 0 });
    assert_eq!(fixture.machines.admit(ask("b", 2, StartedBy::Automatic)).await, Admission::Waiting { ahead: 1 });
    reading(&fixture, 16, 7).await;
    assert_eq!(fixture.machines.admit(ask("a", 2, StartedBy::Automatic)).await, Admission::Admitted);
}

#[tokio::test]
async fn the_persons_and_blocked_on_starts_go_ahead_of_automatic_ones() {
    let (_fake, fixture, _pipe) = faked();
    reading(&fixture, 16, 4).await;
    fixture.machines.admit(ask("auto", 1, StartedBy::Automatic)).await;
    fixture.machines.admit(ask("mine", 1, StartedBy::Person)).await;

    assert_eq!(fixture.machines.admit(ask("blocked", 1, StartedBy::Blocking)).await, Admission::Waiting { ahead: 0 });
    assert_eq!(fixture.machines.admit(ask("mine", 1, StartedBy::Person)).await, Admission::Waiting { ahead: 1 });
    assert_eq!(fixture.machines.admit(ask("auto", 1, StartedBy::Automatic)).await, Admission::Waiting { ahead: 2 });
}

#[tokio::test]
async fn an_admitted_start_counts_against_the_floor_for_a_minute() {
    let (fake, fixture, _pipe) = faked();
    reading(&fixture, 16, 8).await;
    assert_eq!(fixture.machines.admit(ask("a", 3, StartedBy::Automatic)).await, Admission::Admitted);

    assert_eq!(fixture.machines.admit(ask("b", 3, StartedBy::Automatic)).await, Admission::Waiting { ahead: 0 });
    fake.clock.advance(Duration::from_secs(60));
    assert_eq!(fixture.machines.admit(ask("b", 3, StartedBy::Automatic)).await, Admission::Admitted);
}

#[tokio::test]
async fn a_head_that_does_not_fit_lets_smaller_starts_by_for_two_minutes_at_most() {
    let (fake, fixture, _pipe) = faked();
    reading(&fixture, 16, 6).await;
    assert_eq!(fixture.machines.admit(ask("big", 4, StartedBy::Automatic)).await, Admission::Waiting { ahead: 0 });
    assert_eq!(fixture.machines.admit(ask("small", 1, StartedBy::Automatic)).await, Admission::Admitted);

    fake.clock.advance(Duration::from_secs(120));
    assert_eq!(fixture.machines.admit(ask("later", 1, StartedBy::Automatic)).await, Admission::Waiting { ahead: 1 });
}

#[tokio::test]
async fn with_no_reading_every_start_is_admitted() {
    let (_fake, fixture, _pipe) = faked();
    unread(&fixture).await;
    assert_eq!(fixture.machines.admit(ask("huge", 1024, StartedBy::Automatic)).await, Admission::Admitted);
}

#[tokio::test]
async fn the_floor_is_a_quarter_of_memory_unless_the_person_set_one() {
    let (_fake, fixture, _pipe) = faked();
    reading(&fixture, 16, 8).await;
    let state = state(&fixture).await;
    fixture.machines.set_floor(&state, Some(6 * GIB)).await.unwrap();
    assert_eq!(fixture.machines.admit(ask("a", 3, StartedBy::Person)).await, Admission::Waiting { ahead: 0 });

    fixture.machines.set_floor(&state, None).await.unwrap();
    assert_eq!(fixture.machines.admit(ask("a", 3, StartedBy::Person)).await, Admission::Admitted);
}

#[tokio::test]
async fn the_memory_facts_show_the_floor_in_effect_the_waiting_line_and_what_admitted_starts_hold() {
    let (fake, fixture, _pipe) = faked();
    reading(&fixture, 16, 8).await;
    fixture.machines.admit(ask("held", 3, StartedBy::Automatic)).await;
    fixture.machines.admit(ask("waits", 3, StartedBy::Automatic)).await;

    let derived = fixture.machines.memory().await.unwrap();
    fixture.machines.set_floor(&state(&fixture).await, Some(6 * GIB)).await.unwrap();
    let set = fixture.machines.memory().await.unwrap();
    fake.clock.advance(Duration::from_secs(60));
    let settled = fixture.machines.memory().await.unwrap();

    assert_eq!((derived.floor_bytes.as_u64(), derived.floor), (Some(4 * GIB), FloorSource::Derived));
    assert_eq!((set.floor_bytes.as_u64(), set.floor), (Some(6 * GIB), FloorSource::Set));
    assert_eq!((set.total_bytes.as_u64(), set.available_bytes.as_u64()), (Some(16 * GIB), Some(8 * GIB)));
    assert_eq!((set.waiting.as_u64(), set.reserved_bytes.as_u64()), (Some(1), Some(3 * GIB)));
    assert_eq!(settled.reserved_bytes.as_u64(), Some(0));
}

#[tokio::test]
async fn with_no_reading_there_are_no_memory_facts() {
    let (_fake, fixture, _pipe) = faked();
    unread(&fixture).await;
    assert_eq!(fixture.machines.memory().await, None);
}

#[tokio::test]
async fn a_withdrawn_start_leaves_the_line() {
    let (_fake, fixture, _pipe) = faked();
    reading(&fixture, 16, 4).await;
    for key in ["first", "second", "third"] {
        fixture.machines.admit(ask(key, 1, StartedBy::Automatic)).await;
    }
    fixture.machines.withdraw("sessions", "first");

    assert_eq!(fixture.machines.admit(ask("third", 1, StartedBy::Automatic)).await, Admission::Waiting { ahead: 1 });
    assert_eq!(fixture.machines.admit(ask("second", 1, StartedBy::Automatic)).await, Admission::Waiting { ahead: 0 });
}

#[tokio::test]
async fn a_head_admitted_after_others_went_by_has_its_whole_patience_when_it_waits_again() {
    let (fake, fixture, _pipe) = faked();
    reading(&fixture, 16, 6).await;
    fixture.machines.admit(ask("big", 4, StartedBy::Automatic)).await;
    assert_eq!(fixture.machines.admit(ask("small", 1, StartedBy::Automatic)).await, Admission::Admitted);
    reading(&fixture, 16, 16).await;
    assert_eq!(fixture.machines.admit(ask("big", 4, StartedBy::Automatic)).await, Admission::Admitted);

    fake.clock.advance(Duration::from_secs(120));
    reading(&fixture, 16, 6).await;
    fixture.machines.admit(ask("big", 4, StartedBy::Automatic)).await;

    assert_eq!(fixture.machines.admit(ask("later", 1, StartedBy::Automatic)).await, Admission::Admitted);
}

#[tokio::test]
async fn a_new_head_has_its_own_patience_once_the_one_before_it_withdrew() {
    let (fake, fixture, _pipe) = faked();
    reading(&fixture, 16, 6).await;
    fixture.machines.admit(ask("big", 4, StartedBy::Automatic)).await;
    assert_eq!(fixture.machines.admit(ask("small", 1, StartedBy::Automatic)).await, Admission::Admitted);
    fixture.machines.withdraw("sessions", "big");

    fake.clock.advance(Duration::from_secs(120));
    fixture.machines.admit(ask("other", 4, StartedBy::Automatic)).await;

    assert_eq!(fixture.machines.admit(ask("later", 1, StartedBy::Automatic)).await, Admission::Admitted);
}

/// Machines every task can hold, over a fake world whose memory reads `available_gib` of 16 GiB.
async fn shared(available_gib: u64) -> (FakeWorld, Arc<Machines>) {
    let fake = FakeWorld::new();
    let fixture = machines(fake.world.clone(), Install::for_home(Path::new("/home/person")));
    reading(&fixture, 16, available_gib).await;
    (fake, Arc::new(fixture.machines))
}

/// Lets every task the test spawned run as far as it can.
async fn settle_tasks() {
    for _ in 0..20 {
        tokio::task::yield_now().await;
    }
}

// traces: D16 keep "Only an agent start waits for memory"
#[tokio::test]
async fn an_agent_start_waits_until_the_one_before_it_runs_and_so_counts_itself() {
    let (_fake, machines) = shared(5).await;
    let first = machines.wait("s-1", "claude", StartedBy::Person, || panic!("the first start fits")).await;
    let waited = Arc::new(AtomicUsize::new(0));
    let (told, held) = (waited.clone(), machines.clone());
    let second = tokio::spawn(async move {
        held.wait("s-2", "claude", StartedBy::Person, move || {
            told.fetch_add(1, Ordering::SeqCst);
        })
        .await
    });
    settle_tasks().await;
    assert_eq!(waited.load(Ordering::SeqCst), 1, "1 GiB held for the first start leaves under the 4 GiB floor");
    assert!(!second.is_finished());

    first.running(None);
    second.await.expect("the second start goes once the first runs");
    assert_eq!(waited.load(Ordering::SeqCst), 1, "a start is told once that it waits");
}

#[tokio::test]
async fn a_start_given_up_while_it_waits_leaves_the_line() {
    let (_fake, machines) = shared(4).await;
    let held = machines.clone();
    let waiting = tokio::spawn(async move { held.wait("s-1", "claude", StartedBy::Automatic, || {}).await });
    settle_tasks().await;
    assert_eq!(machines.memory().await.unwrap().waiting.as_u64(), Some(1));

    waiting.abort();
    let _ = waiting.await;
    assert_eq!(machines.memory().await.unwrap().waiting.as_u64(), Some(0));
}

#[tokio::test]
async fn a_start_something_waits_on_goes_ahead_marked_before_or_after_it_joins() {
    let (_fake, machines) = shared(4).await;
    let start = |key: &'static str, by| {
        let held = machines.clone();
        tokio::spawn(async move { held.wait(key, "claude", by, || {}).await })
    };
    let _mine = start("s-mine", StartedBy::Person);
    settle_tasks().await;
    machines.ahead("s-judge");
    let _judge = start("s-judge", StartedBy::Automatic);
    let _later = start("s-later", StartedBy::Automatic);
    settle_tasks().await;
    machines.ahead("s-later");

    let ask = |key: &str| MemoryAsk { owner: "larder".into(), key: key.into(), bytes: GIB, by: StartedBy::Blocking };
    assert_eq!(machines.admit(ask("db")).await, Admission::Waiting { ahead: 2 }, "both marked agent starts are ahead of a blocking ask made after");
}

#[tokio::test]
async fn an_agent_start_asks_what_its_program_was_seen_to_hold() {
    let (fake, machines) = shared(16).await;
    assert_eq!(machines.bytes_of("claude"), tend_machines::CONVERSATION_START_BYTES, "a program never measured asks 1 GiB");

    fake.world.files.create_dir_all(Path::new("/proc/4242")).await.unwrap();
    fake.world.files.write_atomic(Path::new("/proc/4242/status"), Bytes::from("Name: claude\nVmRSS:\t  409600 kB\n")).await.unwrap();
    machines.wait("s-1", "claude", StartedBy::Person, || {}).await.running(Some(4242));
    settle_tasks().await;
    fake.clock.advance(tend_machines::START_SAMPLE);
    settle_tasks().await;
    assert_eq!(machines.bytes_of("claude"), 400 << 20, "measured START_SAMPLE after it started");

    fake.world.files.create_dir_all(Path::new("/proc/4243")).await.unwrap();
    fake.world.files.write_atomic(Path::new("/proc/4243/status"), Bytes::from("VmRSS:\t  1024 kB\n")).await.unwrap();
    machines.wait("s-2", "pi", StartedBy::Person, || {}).await.running(Some(4243));
    settle_tasks().await;
    fake.clock.advance(tend_machines::START_SAMPLE);
    settle_tasks().await;
    assert_eq!(machines.bytes_of("pi"), tend_machines::START_FLOOR_BYTES, "a small program asks the least a start asks");
}

#[tokio::test]
async fn on_a_mac_the_memory_is_the_free_level_sysctl_reads() {
    let fake = FakeWorld::new();
    let level = Output { exit: Exit::Code(0), stdout: Bytes::from(format!("25\n{}\n", 16 * GIB)), stderr: Bytes::new() };
    fake.processes.script_args("/usr/sbin/sysctl", ["-n", "kern.memorystatus_level"], tend_world::Script::Ends(level));
    let read = tend_machines::read_memory(&fake.world).await;
    assert_eq!(read, Ok(tend_machines::MemoryReading { total_bytes: 16 * GIB, available_bytes: 4 * GIB }));
}

// traces: D16 keep "The person's floor is kept across a restart and a handover; the floor taken away stays away"
#[tokio::test]
async fn the_next_daemons_machines_read_the_floor_the_person_kept_and_none_once_it_was_taken_away() {
    let (_fake, fixture, _pipe) = faked();
    reading(&fixture, 16, 8).await;
    let state = state(&fixture).await;
    fixture.machines.set_floor(&state, Some(6 * GIB)).await.unwrap();

    let next = machines(fixture.w.clone(), Install::under(Path::new("/next")));
    next.machines.floor_from(&state.watch().borrow());
    assert_eq!(next.machines.memory().await.unwrap().floor_bytes.as_u64(), Some(6 * GIB));

    fixture.machines.set_floor(&state, None).await.unwrap();
    next.machines.floor_from(&state.watch().borrow());
    assert_eq!(next.machines.memory().await.unwrap().floor_bytes.as_u64(), Some(4 * GIB));
}

#[tokio::test]
async fn a_floor_the_state_document_refused_is_not_in_effect() {
    let (_fake, fixture, _pipe) = faked();
    reading(&fixture, 16, 8).await;
    let state = state(&fixture).await;
    state.let_go();

    assert!(fixture.machines.set_floor(&state, Some(6 * GIB)).await.is_err());
    assert_eq!(fixture.machines.memory().await.unwrap().floor_bytes.as_u64(), Some(4 * GIB));
}

/// A far daemon that answers every call with nothing, so a link to it connects.
struct Answers;

impl tend_link::Served for Answers {
    fn call(&self, _by: Hand, _r: tend_link::Request) -> BoxFuture<'static, Result<serde_json::Value, String>> {
        Box::pin(std::future::ready(Ok(serde_json::json!({}))))
    }

    fn frames(&self, _from: tend_link::Revision) -> futures::stream::BoxStream<'static, tend_link::Frame> {
        Box::pin(futures::stream::pending())
    }
}

fn state_of(fixture: &Fixture) -> LinkState {
    fixture.links.borrow().get(&devbox()).unwrap().state().borrow().clone()
}

fn here() -> BuildId {
    BuildId::from_static("b2")
}

fn credential() -> LinkCredential {
    LinkCredential::mint(&FakeWorld::new().world)
}

// traces: D16 keep "Restart starts a machine's daemon again once it has stopped, and is refused while it runs"
#[tokio::test]
async fn restart_starts_a_stopped_machines_daemon_and_reload_is_refused_until_it_runs() {
    let far = far();
    let current = far.data().join("current");
    std::fs::create_dir_all(&current).unwrap();
    write_program(&current.join("tend-daemon"), "echo \"$*\" > \"$HOME/args\"\ncat > \"$HOME/input\"\n");
    let credential = credential();

    let (kind, why) = refusal(far.fixture.machines.press(&devbox(), MachineVerb::Reload, &credential, &here()).await);
    let restarted = far.fixture.machines.press(&devbox(), MachineVerb::Restart, &credential, &here()).await;

    assert_eq!(kind, RefusalKind::Invalid);
    assert_eq!(why, "devbox's daemon is not running: Restart starts it");
    assert!(matches!(restarted, Answer::Done(_)), "not restarted: {restarted:?}");
    assert_eq!(std::fs::read_to_string(far.home.join("input")).unwrap(), format!("{}\n", credential.line()));
}

// traces: D16 keep "Reload starts a running machine's daemon again on the build it has staged"
#[tokio::test]
async fn reload_starts_a_running_machines_daemon_again_and_restart_is_refused_while_it_runs() {
    let (_fake, fixture, pipe) = faked();
    let _serving = tokio::spawn(tend_link::serve(pipe.pipe.serve(&devbox()), MachineId::parse("laptop").unwrap(), Arc::new(Answers)));
    pipe.pipe.shell(&devbox(), |script| {
        let started = String::from_utf8_lossy(&script).contains("tend-daemon\" start");
        Output { exit: Exit::Code(if started { 0 } else { 9 }), stdout: Bytes::new(), stderr: Bytes::new() }
    });
    let mut state = fixture.links.borrow().get(&devbox()).unwrap().state();
    state.wait_for(|s| *s == LinkState::Connected).await.unwrap();

    let (_, why) = refusal(fixture.machines.press(&devbox(), MachineVerb::Restart, &credential(), &here()).await);
    let reloaded = fixture.machines.press(&devbox(), MachineVerb::Reload, &credential(), &here()).await;

    assert_eq!(why, "devbox's daemon is running: Reload starts it again");
    assert!(matches!(reloaded, Answer::Done(_)), "not reloaded: {reloaded:?}");
}

// traces: D16 keep "Sync moves a machine onto the build this daemon runs"
#[tokio::test]
async fn sync_points_the_machine_at_this_daemons_build_and_starts_it_there_reading_updating() {
    let far = far();
    far.stage("b1");
    far.stage("b2");
    std::os::unix::fs::symlink("builds/b1", far.data().join("current")).unwrap();

    let answer = far.fixture.machines.press(&devbox(), MachineVerb::Sync, &credential(), &here()).await;

    let Answer::Done(done) = answer else { panic!("not synced: {answer:?}") };
    assert_eq!(done.fields()["build"], "b2");
    assert_eq!(std::fs::read_link(far.data().join("current")).unwrap(), Path::new("builds/b2"));
    let mut state = far.fixture.links.borrow().get(&devbox()).unwrap().state();
    state.wait_for(|s| *s == LinkState::Updating).await.unwrap();
}

// traces: D16 keep "a sync refused leaves the link as it stands"
#[tokio::test]
async fn a_sync_to_a_build_the_machine_has_not_staged_is_refused_and_leaves_the_link_as_it_stands() {
    let far = far();
    far.stage("b1");
    std::os::unix::fs::symlink("builds/b1", far.data().join("current")).unwrap();

    let (kind, why) = refusal(far.fixture.machines.press(&devbox(), MachineVerb::Sync, &credential(), &here()).await);
    for _ in 0..200 {
        tokio::task::yield_now().await;
    }

    assert_eq!(kind, RefusalKind::Invalid);
    assert!(why.starts_with("devbox refused the sync: build b2 is not staged in "), "{why}");
    assert_eq!(std::fs::read_link(far.data().join("current")).unwrap(), Path::new("builds/b1"));
    assert!(matches!(state_of(&far.fixture), LinkState::Down { .. }), "{:?}", state_of(&far.fixture));
}

#[tokio::test]
async fn a_press_on_a_machine_tend_does_not_link_names_the_closest() {
    let (_fake, fixture, _pipe) = faked();

    let (kind, why) = refusal(fixture.machines.press(&MachineId::parse("devbx").unwrap(), MachineVerb::Reconnect, &credential(), &here()).await);

    assert_eq!(kind, RefusalKind::Unknown { closest: vec!["devbox".to_owned()] });
    assert_eq!(why, "Tend links no machine devbx");
}
