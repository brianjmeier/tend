#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::Path;
use std::time::Duration;

use futures::{AsyncReadExt, AsyncWriteExt, FutureExt};
use tend_world::{Bytes, Command, Exit, FakeWorld, GroupId, HttpFault, HttpRequest, HttpResponse, Method, Output, Random, Script, SeededRandom, World};

// traces: C3 not "Every real-clock or global `sleep` call site in TS"
#[test]
fn the_fake_world_moves_only_when_told_and_its_wall_clock_is_its_start_plus_what_was_advanced() {
    let fake = World::fake();
    assert_eq!(fake.world.clock.wall(), FakeWorld::START);
    let mut sleep = fake.world.timers.sleep_until(fake.world.clock.now() + Duration::from_secs(60));
    assert_eq!(fake.clock.sleeping(), 1);

    fake.clock.advance(Duration::from_secs(59));
    assert!((&mut sleep).now_or_never().is_none(), "a sleep woke a second early");
    fake.clock.advance(Duration::from_secs(1));
    assert!(sleep.now_or_never().is_some(), "a sleep did not wake at its moment");
    assert_eq!(fake.world.clock.wall(), FakeWorld::START.checked_add(Duration::from_secs(60)).unwrap());
    assert_eq!(fake.clock.sleeping(), 0);
}

#[test]
fn a_sleep_whose_future_was_dropped_no_longer_counts_as_sleeping() {
    let fake = World::fake();
    let at = fake.world.clock.now() + Duration::from_secs(60);
    let _awaited = fake.world.timers.sleep_until(at);

    for _ in 0..2 {
        drop(fake.world.timers.sleep_until(at));
    }

    assert_eq!(fake.clock.sleeping(), 1);
}

#[test]
fn every_fake_world_draws_the_same_bytes_and_another_seed_draws_others() {
    let draw = |random: &dyn Random| {
        let mut bytes = [0; 16];
        random.fill(&mut bytes);
        bytes
    };

    assert_eq!(draw(&*World::fake().world.random), draw(&*World::fake().world.random));
    assert_ne!(draw(&*World::fake().world.random), draw(&SeededRandom::new(1)));
}

#[test]
fn ids_count_up_from_one() {
    let fake = World::fake();
    assert_eq!([fake.world.ids.mint().to_string(), fake.world.ids.mint().to_string()], ["id-1", "id-2"]);
}

#[tokio::test]
async fn a_dropped_group_is_gone_and_a_group_ended_by_its_script_says_how() {
    let fake = World::fake();
    fake.processes.script("/bin/agent", Script::Runs);
    let group = fake.world.processes.group(Command::new("/bin/agent", "/work")).await.unwrap();
    assert_eq!(fake.processes.live(), vec![group.id()]);
    drop(group);
    assert!(fake.processes.live().is_empty(), "a dropped group kept running");

    let mut running = fake.world.processes.group(Command::new("/bin/agent", "/work")).await.unwrap();
    fake.processes.end(running.id(), Exit::Code(3));
    assert_eq!(running.wait().await, Exit::Code(3));
    assert_eq!(fake.processes.ran().len(), 2);
}

#[tokio::test]
async fn a_group_killed_by_its_id_alone_is_no_longer_live() {
    let fake = World::fake();
    fake.processes.script("/bin/agent", Script::Runs);
    let group = fake.world.processes.group(Command::new("/bin/agent", "/work")).await.unwrap();

    assert!(fake.world.processes.kill(&group.id()));

    assert!(fake.processes.live().is_empty(), "a group killed by its id kept running");
}

#[tokio::test]
async fn after_a_reboot_an_id_kept_from_before_kills_nothing_not_even_the_group_that_took_its_pgid() {
    let fake = World::fake();
    fake.processes.script("/bin/agent", Script::Runs);
    let mut before = fake.world.processes.group(Command::new("/bin/agent", "/work")).await.unwrap();
    let kept = before.id();

    fake.processes.reboot();
    let after = fake.world.processes.group(Command::new("/bin/agent", "/work")).await.unwrap();

    let pgid = |id: GroupId| id.to_string().split_once('@').map(|(pgid, _)| pgid.to_owned());
    assert_eq!(pgid(after.id()), pgid(kept), "the new boot's group did not take the kept id's pgid");
    assert_eq!(before.wait().await, Exit::Signal(9), "a group outlived the reboot");
    assert!(!fake.world.processes.kill(&kept), "an id from before the reboot killed a group");
    assert_eq!(fake.processes.live(), vec![after.id()]);
}

#[test]
fn a_held_run_ends_with_the_output_its_program_is_scripted_to_end_with_next() {
    let fake = World::fake();
    fake.processes.script("/bin/hook", Script::Runs);
    let mut held = fake.world.processes.run(Command::new("/bin/hook", "/work"));
    assert!((&mut held).now_or_never().is_none(), "a held run ended by itself");

    let allowed = Output { exit: Exit::Code(0), stdout: Bytes::from_static(b"allowed"), stderr: Bytes::new() };
    fake.processes.script("/bin/hook", Script::Ends(allowed.clone()));

    assert_eq!(held.now_or_never(), Some(allowed));
}

fn said(text: &'static str) -> Output {
    Output { exit: Exit::Code(0), stdout: Bytes::from_static(text.as_bytes()), stderr: Bytes::new() }
}

fn db(args: &[&str]) -> Command {
    Command::new("/bin/db", "/work").args(args.iter().copied())
}

#[test]
fn a_run_follows_the_script_for_the_longest_start_of_its_arguments_and_its_programs_own_otherwise() {
    let fake = World::fake();
    fake.processes.script("/bin/db", Script::Ends(said("other")));
    fake.processes.script_args("/bin/db", ["status"], Script::Ends(said("status")));
    fake.processes.script_args("/bin/db", ["status", "-o", "json"], Script::Ends(said("json")));

    let ran = [&["status", "--workdir", "/work/1"][..], &["status", "-o", "json", "--workdir", "/work/1"], &["start", "--workdir", "/work/1"], &[]]
        .map(|args| fake.world.processes.run(db(args)).now_or_never().map(|output| output.stdout));

    assert_eq!(ran, ["status", "json", "other", "other"].map(|text| Some(Bytes::from_static(text.as_bytes()))));
}

#[test]
fn a_held_run_ends_only_once_its_own_arguments_are_scripted_to_end() {
    let fake = World::fake();
    fake.processes.script_args("/bin/db", ["start"], Script::Runs);
    let mut start = fake.world.processes.run(db(&["start", "--workdir", "/work/1"]));

    fake.processes.script_args("/bin/db", ["status"], Script::Ends(said("status")));
    fake.processes.script("/bin/db", Script::Ends(said("other")));
    assert!((&mut start).now_or_never().is_none(), "another script ended a held run");
    fake.processes.script_args("/bin/db", ["start"], Script::Ends(said("started")));

    assert_eq!(start.now_or_never(), Some(said("started")));
}

#[tokio::test]
async fn a_test_plays_a_piped_program_through_the_ends_it_takes_even_before_the_program_starts() {
    let fake = World::fake();
    fake.processes.script("/bin/agent", Script::Runs);
    let taken = fake.processes.piped();
    let mut piped = fake.world.processes.pipe(Command::new("/bin/agent", "/work")).await.unwrap();
    let mut program = taken.await;

    piped.input.write_all(b"ping\n").await.unwrap();
    let mut heard = [0; 5];
    program.sent.read_exact(&mut heard).await.unwrap();
    program.says.write_all(b"pong\n").await.unwrap();
    program.says.close().await.unwrap();
    let mut said = String::new();
    piped.output.read_to_string(&mut said).await.unwrap();
    fake.processes.end(program.group, Exit::Code(0));

    assert_eq!((&heard, said.as_str()), (b"ping\n", "pong\n"));
    assert_eq!(piped.group.wait().await, Exit::Code(0));
}

#[tokio::test]
async fn a_piped_program_scripted_to_end_has_printed_its_output_and_ended_and_takes_no_more_input() {
    let fake = World::fake();
    fake.processes.script("/bin/agent", Script::Ends(Output { exit: Exit::Code(3), stdout: Bytes::from_static(b"too old\n"), stderr: Bytes::new() }));
    let mut piped = fake.world.processes.pipe(Command::new("/bin/agent", "/work")).await.unwrap();

    let mut said = String::new();
    piped.output.read_to_string(&mut said).await.unwrap();

    assert_eq!(said, "too old\n");
    assert_eq!(piped.group.wait().await, Exit::Code(3));
    assert_eq!(piped.input.write_all(b"hello\n").await.unwrap_err().kind(), std::io::ErrorKind::BrokenPipe);
}

#[tokio::test]
async fn scripted_http_answers_each_script_once_in_order() {
    let fake = World::fake();
    let answer = |status| Ok(HttpResponse { status, headers: Vec::new(), body: Bytes::new() });
    fake.http.respond(Method::Get, "https://api/x", answer(503));
    fake.http.respond(Method::Get, "https://api/x", answer(200));
    let get = || HttpRequest { method: Method::Get, url: "https://api/x".into(), headers: Vec::new(), body: Bytes::new() };
    assert_eq!(fake.world.http.send(get()).await.unwrap().status, 503);
    assert_eq!(fake.world.http.send(get()).await.unwrap().status, 200);
    assert!(matches!(fake.world.http.send(get()).await, Err(HttpFault::Unreachable(_))));
}

#[tokio::test]
async fn a_request_scripted_never_to_answer_is_sent_and_stays_unanswered_while_the_next_takes_the_next_script() {
    let fake = World::fake();
    fake.http.respond_never(Method::Get, "https://api/x");
    fake.http.respond(Method::Get, "https://api/x", Ok(HttpResponse { status: 200, headers: Vec::new(), body: Bytes::new() }));
    let get = || HttpRequest { method: Method::Get, url: "https://api/x".into(), headers: Vec::new(), body: Bytes::new() };

    let stalled = fake.world.http.send(get());
    fake.clock.advance(Duration::from_secs(24 * 60 * 60));

    assert!(stalled.now_or_never().is_none(), "a request scripted never to answer answered");
    assert_eq!(fake.world.http.send(get()).await.unwrap().status, 200);
    assert_eq!(fake.http.sent().len(), 2, "the unanswered request was not sent");
}

#[tokio::test]
async fn in_memory_files_refuse_to_write_through_a_file() {
    let fake = World::fake();
    fake.world.files.write_atomic(Path::new("/a"), Bytes::from_static(b"file")).await.unwrap();
    assert!(fake.world.files.write_atomic(Path::new("/a/b"), Bytes::new()).await.is_err());
}

#[tokio::test]
async fn in_memory_files_refuse_a_path_through_a_symlink_loop() {
    let fake = World::fake();
    fake.files.symlink("/b", "/a").unwrap();
    fake.files.symlink("/a", "/b").unwrap();
    assert!(fake.world.files.read(Path::new("/a/x")).await.is_err(), "a read went round a loop of symlinks");
    assert!(fake.world.files.write_atomic(Path::new("/a/x"), Bytes::new()).await.is_err(), "a write went round a loop of symlinks");
}
