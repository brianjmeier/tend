//! The bridge Ogidoc runs as its `--agent-cmd`, run by a real `sh`: it writes each prompt to its
//! own turn file, prints the reply once one lands, and exits 1 when its turn is withdrawn.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::io::Write;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

fn bridge(folder: &Path, prompt: &str) -> Child {
    let script = folder.join("bridge.sh");
    std::fs::write(&script, tool_ogidoc::BRIDGE).unwrap();
    let mut child = Command::new("sh").arg(&script).arg(folder.join("turns")).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    child.stdin.take().unwrap().write_all(prompt.as_bytes()).unwrap();
    child
}

fn appears(path: &Path) {
    let until = Instant::now() + Duration::from_secs(10);
    while !path.exists() {
        assert!(Instant::now() < until, "{} never appeared", path.display());
        std::thread::sleep(Duration::from_millis(20));
    }
}

// traces: T18 keep "The bridge touches only files"
#[test]
fn each_prompt_gets_the_next_turn_file_and_the_reply_is_printed_whole() {
    let folder = tempfile::tempdir().unwrap();
    let turns = folder.path().join("turns");

    let first = bridge(folder.path(), "Take turn 1.");
    appears(&turns.join("turn-1.prompt"));
    std::fs::write(turns.join("turn-1.reply"), "Built the route.").unwrap();
    let said = first.wait_with_output().unwrap();

    assert!(said.status.success());
    assert_eq!(String::from_utf8_lossy(&said.stdout), "Built the route.");
    assert_eq!(std::fs::read_to_string(turns.join("turn-1.prompt")).unwrap(), "Take turn 1.");
    let second = bridge(folder.path(), "Take turn 2.");
    appears(&turns.join("turn-2.prompt"));
    std::fs::write(turns.join("turn-2.withdrawn"), "").unwrap();
    let withdrawn = second.wait_with_output().unwrap();
    assert_eq!(withdrawn.status.code(), Some(1));
    assert!(withdrawn.stdout.is_empty());
}

#[test]
fn a_bridge_whose_ogidoc_is_gone_withdraws_its_turn_and_ends() {
    let folder = tempfile::tempdir().unwrap();
    let (script, turns) = (folder.path().join("bridge.sh"), folder.path().join("turns"));
    std::fs::write(&script, tool_ogidoc::BRIDGE).unwrap();

    let parent =
        Command::new("sh").arg("-c").arg(r#"printf 'Take turn 1.' | sh "$0" "$1" >/dev/null 2>&1 & exit 0"#).arg(&script).arg(&turns).status().unwrap();

    assert!(parent.success());
    appears(&turns.join("turn-1.prompt"));
    appears(&turns.join("turn-1.withdrawn"));
}
