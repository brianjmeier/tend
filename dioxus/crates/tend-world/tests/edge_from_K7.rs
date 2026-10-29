#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K7's edge into C3's world: what D11 sessions, D15 worktrees and P6 git need from the
//! processes, files, clock and names ports. Written from the cards before reading the
//! implementation.

use std::path::{Path, PathBuf};
use std::time::Duration;

use bytes::Bytes;
use tend_world::{Branch, Command, CommitId, Exit, FakeWorld, GroupId, Install, MachineId, Output, RefName, Script};

fn sleeper() -> Command {
    Command::new("/bin/agent", "/home/tend/worktrees/s-1")
}

fn fake() -> FakeWorld {
    let fake = FakeWorld::new();
    fake.processes.script("/bin/agent", Script::Runs);
    fake
}

#[tokio::test]
async fn a_group_known_only_by_its_stored_id_is_killed_and_its_holder_stops_waiting() {
    let fake = fake();
    let mut held = fake.world.processes.group(sleeper()).await.unwrap();
    let stored = held.id();

    let killed = fake.world.processes.kill(&stored);

    assert!(killed);
    assert!(!fake.processes.live().contains(&stored));
    assert!(matches!(held.wait().await, Exit::Signal(_)));
}

#[tokio::test]
async fn killing_a_group_twice_answers_false_the_second_time() {
    let fake = fake();
    let held = fake.world.processes.group(sleeper()).await.unwrap();
    let stored = held.id();

    let first = fake.world.processes.kill(&stored);
    let second = fake.world.processes.kill(&stored);

    assert!(first);
    assert!(!second);
    drop(held);
}

#[tokio::test]
async fn killing_a_group_that_already_ended_answers_false() {
    let fake = fake();
    let mut held = fake.world.processes.group(sleeper()).await.unwrap();
    let stored = held.id();
    fake.processes.end(stored, Exit::Code(0));
    assert_eq!(held.wait().await, Exit::Code(0));

    assert!(!fake.world.processes.kill(&stored));
}

#[test]
fn killing_an_id_no_group_ever_had_answers_false() {
    let fake = fake();

    assert!(!fake.world.processes.kill(&GroupId::parse("4242@0").unwrap()));
}

#[tokio::test]
async fn two_groups_get_two_ids_and_killing_one_leaves_the_other() {
    let fake = fake();
    let one = fake.world.processes.group(sleeper()).await.unwrap();
    let two = fake.world.processes.group(sleeper()).await.unwrap();

    assert_ne!(one.id(), two.id());
    assert!(fake.world.processes.kill(&one.id()));
    assert_eq!(fake.processes.live(), vec![two.id()]);
}

#[tokio::test]
async fn a_dropped_group_is_killed() {
    let fake = fake();
    let held = fake.world.processes.group(sleeper()).await.unwrap();
    let stored = held.id();

    drop(held);

    assert!(!fake.processes.live().contains(&stored));
    assert!(!fake.world.processes.kill(&stored));
}

#[tokio::test]
async fn a_program_that_cannot_start_runs_to_not_started_and_never_groups() {
    let fake = FakeWorld::new();

    let ran = fake.world.processes.run(Command::new("/bin/missing", "/")).await;
    let grouped = fake.world.processes.group(Command::new("/bin/missing", "/")).await;

    assert!(matches!(ran.exit, Exit::NotStarted(_)), "{ran:?}");
    assert!(grouped.is_err());
    assert!(fake.processes.live().is_empty());
}

#[tokio::test]
async fn a_run_records_the_exact_command_with_its_own_env_and_cwd() {
    let fake = FakeWorld::new();
    let answer = Output { exit: Exit::Code(0), stdout: Bytes::from_static(b"ok\n"), stderr: Bytes::new() };
    fake.processes.script("/usr/bin/git", Script::Ends(answer.clone()));
    let cmd = Command::new("/usr/bin/git", "/home/tend/clones/hours").args(["worktree", "list", "--porcelain"]).env("GIT_TERMINAL_PROMPT", "0");

    let out = fake.world.processes.run(cmd.clone()).await;

    assert_eq!(out, answer);
    assert_eq!(fake.processes.ran(), vec![cmd]);
}

#[tokio::test]
async fn removing_a_session_folder_takes_everything_in_it_and_a_second_remove_is_fine() {
    let fake = FakeWorld::new();
    let files = &fake.world.files;
    let given = Path::new("/home/tend/given/s-1");
    files.write_atomic(&given.join("deep/report.md"), Bytes::from_static(b"# done")).await.unwrap();

    files.remove(given).await.unwrap();
    let again = files.remove(given).await;

    assert!(files.read(&given.join("deep/report.md")).await.is_err());
    assert!(again.is_ok(), "{again:?}");
}

#[tokio::test]
async fn list_names_the_children_of_a_folder() {
    let fake = FakeWorld::new();
    let files = &fake.world.files;
    let root = PathBuf::from("/home/tend/worktrees");
    files.write_atomic(&root.join("s-1/a"), Bytes::new()).await.unwrap();
    files.write_atomic(&root.join("s-2/b"), Bytes::new()).await.unwrap();

    let mut listed = files.list(&root).await.unwrap();
    listed.sort();

    assert_eq!(listed, vec![root.join("s-1"), root.join("s-2")]);
}

#[tokio::test]
async fn the_fake_clock_moves_wall_and_monotonic_time_together_and_wakes_a_due_sleep() {
    let fake = FakeWorld::new();
    let started = fake.world.clock.now();
    let due = fake.world.timers.sleep_until(started + Duration::from_secs(7 * 24 * 3600));
    assert_eq!(fake.world.clock.wall(), FakeWorld::START);
    assert_eq!(fake.clock.sleeping(), 1);

    fake.clock.advance(Duration::from_secs(7 * 24 * 3600));
    due.await;

    assert_eq!(fake.world.clock.now().since(started), Duration::from_secs(7 * 24 * 3600));
    assert_eq!(fake.world.clock.wall(), FakeWorld::START + jiff::SignedDuration::from_hours(7 * 24));
    assert_eq!(fake.clock.sleeping(), 0);
}

#[test]
fn ids_never_repeat() {
    let fake = FakeWorld::new();
    let mut minted: Vec<_> = (0..1000).map(|_| fake.world.ids.mint()).collect();
    minted.sort();
    minted.dedup();

    assert_eq!(minted.len(), 1000);
}

#[test]
fn the_names_git_reads_refuse_what_git_would_take_as_an_option() {
    assert!(Branch::parse("-delete").is_err());
    assert!(Branch::parse("has space").is_err());
    assert!(Branch::parse("a..b").is_err());
    assert!(RefName::parse("--force").is_err());
    assert!(CommitId::parse("-1").is_err());
    assert!(MachineId::parse("").is_err());
}

#[test]
fn the_names_git_writes_parse() {
    assert!(Branch::parse("brian/the-4325-notifications").is_ok());
    assert!(RefName::parse("refs/tend/archive/s-1/brian/feature").is_ok());
    assert!(CommitId::parse("0123456789abcdef0123456789abcdef01234567").is_ok());
    assert_eq!(Branch::parse("feature").unwrap().refname(), RefName::parse("refs/heads/feature").unwrap());
}

#[test]
fn two_checkouts_share_nothing_with_each_other_or_the_installed_app() {
    let home = Path::new("/Users/someone");
    let one = Install::for_checkout(home, Path::new("/Users/someone/dev/tend"));
    let two = Install::for_checkout(home, Path::new("/Users/someone/dev/tend/.claude/worktrees/wf-1"));
    let installed = Install::for_home(home);

    for (a, b) in [(&one, &two), (&one, &installed), (&two, &installed)] {
        assert_ne!(a.bundle_id, b.bundle_id);
        assert!(!a.data_dir.starts_with(&b.data_dir) && !b.data_dir.starts_with(&a.data_dir));
        assert_ne!(a.socket, b.socket);
        assert_ne!(a.ports, b.ports);
        assert_ne!(a.launchd_label, b.launchd_label);
    }
    for install in [&one, &two, &installed] {
        assert!(!install.data_dir.to_string_lossy().contains("dev.michiadas.tend"));
        assert!(!install.launchd_label.contains("michiadas"));
    }
}

#[test]
fn a_checkout_finds_its_own_install_again() {
    let home = Path::new("/Users/someone");
    let checkout = Path::new("/Users/someone/dev/tend");

    assert_eq!(Install::for_checkout(home, checkout), Install::for_checkout(home, checkout));
}
