//! The bridge Ogidoc runs as its `--agent-cmd`, run by a real `sh`: it writes each prompt to its
//! own turn file, prints the reply once one lands, and exits 1 when its turn is withdrawn. Each
//! test waits only on the bridge itself ending, never on a clock.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::io::Write;
use std::path::Path;
use std::process::{Command, Output, Stdio};

fn bridge(folder: &Path, prompt: &str) -> Output {
    let script = folder.join("bridge.sh");
    std::fs::write(&script, tool_ogidoc::BRIDGE).unwrap();
    let mut child = Command::new("sh").arg(&script).arg(folder.join("turns")).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    child.stdin.take().unwrap().write_all(prompt.as_bytes()).unwrap();
    child.wait_with_output().unwrap()
}

// traces: T19 keep "The bridge touches only files"
#[test]
fn each_prompt_gets_the_next_turn_file_and_the_reply_is_printed_whole() {
    let folder = tempfile::tempdir().unwrap();
    let turns = folder.path().join("turns");
    std::fs::create_dir_all(&turns).unwrap();

    std::fs::write(turns.join("turn-1.reply"), "Built the route.").unwrap();
    let said = bridge(folder.path(), "Take turn 1.");
    assert!(said.status.success());
    assert_eq!(String::from_utf8_lossy(&said.stdout), "Built the route.");
    assert_eq!(std::fs::read_to_string(turns.join("turn-1.prompt")).unwrap(), "Take turn 1.");

    std::fs::write(turns.join("turn-2.withdrawn"), "").unwrap();
    let withdrawn = bridge(folder.path(), "Take turn 2.");
    assert_eq!(withdrawn.status.code(), Some(1));
    assert!(withdrawn.stdout.is_empty());
    assert_eq!(std::fs::read_to_string(turns.join("turn-2.prompt")).unwrap(), "Take turn 2.");
}

// traces: T19 keep "it writes no file by a name already taken and reads no reply that is a link"
#[test]
fn a_link_planted_at_a_turn_file_is_never_written_or_read_through() {
    let folder = tempfile::tempdir().unwrap();
    let (turns, outside) = (folder.path().join("turns"), folder.path().join("outside"));
    std::fs::create_dir_all(&turns).unwrap();
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("kept"), "the daemon's own words").unwrap();
    std::fs::write(outside.join("secret"), "sk-secret").unwrap();
    std::os::unix::fs::symlink(outside.join("kept"), turns.join("turn-1.prompt.part")).unwrap();
    std::os::unix::fs::symlink(outside.join("made"), turns.join("turn-1.prompt.tmp")).unwrap();
    std::os::unix::fs::symlink(outside.join("secret"), turns.join("turn-1.reply")).unwrap();

    let said = bridge(folder.path(), "Take turn 1.");

    assert_eq!(said.status.code(), Some(1), "a reply that is a link is refused");
    assert!(!String::from_utf8_lossy(&said.stdout).contains("sk-secret"));
    assert_eq!(std::fs::read_to_string(outside.join("kept")).unwrap(), "the daemon's own words");
    assert!(!outside.join("made").exists());
    assert_eq!(std::fs::read_to_string(turns.join("turn-1.prompt")).unwrap(), "Take turn 1.");
}

// traces: T19 keep "it writes no file by a name already taken"
#[test]
fn a_prompt_name_already_taken_is_never_written_through() {
    let folder = tempfile::tempdir().unwrap();
    let (turns, outside) = (folder.path().join("turns"), folder.path().join("outside"));
    std::fs::create_dir_all(&turns).unwrap();
    std::fs::create_dir_all(&outside).unwrap();
    std::os::unix::fs::symlink(&outside, turns.join("turn-2.prompt")).unwrap();

    let said = bridge(folder.path(), "Take turn 2.");

    assert_eq!(said.status.code(), Some(1));
    assert_eq!(std::fs::read_dir(&outside).unwrap().count(), 0, "nothing lands in the folder the link names");
}

#[test]
fn a_bridge_whose_ogidoc_is_gone_withdraws_its_turn_and_ends() {
    let folder = tempfile::tempdir().unwrap();
    let (script, turns) = (folder.path().join("bridge.sh"), folder.path().join("turns"));
    std::fs::write(&script, tool_ogidoc::BRIDGE).unwrap();

    let left = Command::new("sh").arg("-c").arg(r#"printf 'Take turn 1.' | sh "$0" "$1" 2>/dev/null & exit 0"#).arg(&script).arg(&turns).output().unwrap();

    assert!(left.status.success());
    assert!(left.stdout.is_empty(), "no reply is printed for a gone Ogidoc");
    assert_eq!(std::fs::read_to_string(turns.join("turn-1.prompt")).unwrap(), "Take turn 1.");
    assert!(turns.join("turn-1.withdrawn").exists());
}
