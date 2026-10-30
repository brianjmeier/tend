#![allow(clippy::unwrap_used, clippy::expect_used)]
//! Its own test binary: a program a test starts holds, until it runs, every lock another test of
//! the same process holds.

use std::io::Read;
use std::path::Path;

use futures::future::ready;
use futures::{AsyncBufReadExt, StreamExt};
use tend_world::{Command, LockFault, World};

/// Set to a file, `hold_a_lock_for_another_process` holds it until it is killed.
const HOLD: &str = "TEND_WORLD_HOLD_LOCK";

// traces: C3 keep "A lock on a file holds across processes and ends with its holder's process"
#[tokio::test]
async fn a_lock_holds_across_processes_and_ends_with_its_holders_process() {
    let world = World::real();
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("writer.lock");
    let holder = Command::new(std::env::current_exe().unwrap(), dir.path())
        .args(["--exact", "hold_a_lock_for_another_process", "--nocapture", "--test-threads=1"])
        .env(HOLD, file.to_string_lossy());
    let piped = world.processes.pipe(holder).await.unwrap();
    let said = futures::io::BufReader::new(piped.output).lines();
    assert!(said.any(|line| ready(line.is_ok_and(|text| text.ends_with("holding")))).await, "the other process never took the lock");

    match world.files.lock(&file, "this process").await {
        Err(LockFault::Held { by }) => assert_eq!(by, "another process"),
        other => panic!("a lock another process holds was taken here: {other:?}"),
    }

    piped.group.kill().await;
    assert!(world.files.lock(&file, "this process").await.is_ok(), "a lock outlived the process that held it");
}

/// The other process of `a_lock_holds_across_processes_and_ends_with_its_holders_process`; without
/// its variable it does nothing.
#[tokio::test]
async fn hold_a_lock_for_another_process() {
    let Some(file) = std::env::var_os(HOLD) else { return };
    let _held = World::real().files.lock(Path::new(&file), "another process").await.unwrap();
    println!("holding");
    let _ = std::io::stdin().read_to_end(&mut Vec::new());
}
