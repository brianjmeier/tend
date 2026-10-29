#![allow(clippy::unwrap_used, clippy::expect_used)]
//! Its own test binary: a test that forks shares, until its child execs, every lock another test in
//! the same process holds.

mod support;

use std::io::{BufRead, BufReader, Read};
use std::process::{Command, Stdio};

use support::disk;
use tend_state::{OpenRefusal, Writer};

/// Set to a state folder, `hold_the_writer_for_another_process` holds its writer until its stdin closes.
const HOLD: &str = "TEND_STATE_HOLD_WRITER";

fn held_by(refused: Option<OpenRefusal>) -> String {
    match refused {
        Some(OpenRefusal::Held { by }) => by,
        other => panic!("expected a refusal naming the holder, got {other:?}"),
    }
}

// traces: D1 test "the refusal holds across processes (two writers on one temp dir)"
#[test]
fn the_refusal_holds_across_processes() {
    let d = disk();
    std::fs::create_dir_all(&d.dir).unwrap();
    let mut holder = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "hold_the_writer_for_another_process", "--nocapture", "--test-threads=1"])
        .env(HOLD, &d.dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut lines = BufReader::new(holder.stdout.take().unwrap()).lines();
    assert!(lines.any(|line| line.unwrap().ends_with("holding")), "the other process never took the writer");
    let runtime = tokio::runtime::Builder::new_current_thread().build().unwrap();

    let by = held_by(runtime.block_on(Writer::open(&d.dir, &d.world)).err());
    assert!(by.contains(&format!("process {}", holder.id())), "{by}");

    holder.kill().unwrap();
    holder.wait().unwrap();
    assert!(runtime.block_on(Writer::open(&d.dir, &d.world)).is_ok());
}

/// The other process of `the_refusal_holds_across_processes`; without its variable it does nothing.
#[tokio::test]
async fn hold_the_writer_for_another_process() {
    let Some(dir) = std::env::var_os(HOLD) else { return };
    let d = disk();
    let _held = Writer::open(std::path::Path::new(&dir), &d.world).await.unwrap();
    println!("holding");
    let _ = std::io::stdin().read_to_end(&mut Vec::new());
}
