#![allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use tend_gardens::machine_file::{Editor, Host, Position, REFUSED, Target, UNAVAILABLE, local_file_url, machine_file_command, remote_file_url, run_file_opener, valid_file_link_path, valid_ssh_host};

const CURSOR_APPLICATION: Editor = Editor::Application { scheme: "cursor", application: "Cursor" };
const CODE_EXECUTABLE: Editor = Editor::Executable { scheme: "vscode", executable: "code" };

fn os_opener() -> &'static str {
    if cfg!(target_os = "macos") { "/usr/bin/open" } else { "xdg-open" }
}

fn here(path: &str, position: Position) -> Target {
    Target { machine: "local".to_owned(), host: Host::Here, path: path.to_owned(), position }
}

fn far(host: &str, path: &str, position: Position) -> Target {
    Target { machine: "devbox".to_owned(), host: Host::Ssh { name: host.to_owned() }, path: path.to_owned(), position }
}

fn owned(argv: &[&str]) -> Vec<String> {
    argv.iter().map(|each| (*each).to_owned()).collect()
}

#[test]
fn a_failed_file_opener_is_refused() {
    assert_eq!(run_file_opener(&owned(&["/bin/sh", "-c", "exit 17"])), Err(UNAVAILABLE.to_owned()));
}

#[test]
fn a_successful_file_opener_is_accepted() {
    assert_eq!(run_file_opener(&owned(&["/bin/sh", "-c", "exit 0"])), Ok(()));
}

#[test]
fn a_missing_file_opener_is_refused() {
    assert_eq!(run_file_opener(&owned(&["/private/tmp/tend-no-such-file-opener"])), Err(UNAVAILABLE.to_owned()));
    assert_eq!(run_file_opener(&[]), Err(UNAVAILABLE.to_owned()));
}

#[test]
fn a_positioned_local_file_runs_the_editor_proven_on_path() {
    assert_eq!(
        machine_file_command(&here("/home/someone/My repo/src/worker.ts", Position::Column { line: 42, column: 7 }), Some(CODE_EXECUTABLE)),
        Ok(owned(&["code", "-g", "/home/someone/My repo/src/worker.ts:42:7"])),
    );
    assert_eq!(machine_file_command(&here("/home/someone/notes.md", Position::Line { line: 12 }), Some(CODE_EXECUTABLE)), Ok(owned(&["code", "-g", "/home/someone/notes.md:12"])));
}

#[test]
fn a_positioned_local_file_on_macos_takes_the_application_deep_link() {
    assert_eq!(
        machine_file_command(&here("/Users/someone/My repo/src/worker.ts", Position::Column { line: 42, column: 7 }), Some(CURSOR_APPLICATION)),
        Ok(owned(&["/usr/bin/open", "-a", "Cursor", "cursor://file/Users/someone/My%20repo/src/worker.ts:42:7"])),
    );
}

#[test]
fn a_local_file_without_a_position_opens_in_the_editor_and_is_never_launched() {
    assert_eq!(machine_file_command(&here("/tmp/run me.command", Position::None), Some(CODE_EXECUTABLE)), Ok(owned(&["code", "-g", "/tmp/run me.command"])));
    assert_eq!(
        machine_file_command(&here("/Applications/Some.app", Position::None), Some(CURSOR_APPLICATION)),
        Ok(owned(&["/usr/bin/open", "-a", "Cursor", "cursor://file/Applications/Some.app"])),
    );
}

#[test]
fn a_local_file_with_no_editor_installed_opens_as_text_and_is_never_launched() {
    let as_text = if cfg!(target_os = "macos") { Ok(owned(&["/usr/bin/open", "-t", "/tmp/run me.command"])) } else { Err(UNAVAILABLE.to_owned()) };
    assert_eq!(machine_file_command(&here("/tmp/run me.command", Position::None), None), as_text);
    assert_eq!(machine_file_command(&here("/tmp/run me.command", Position::Line { line: 12 }), None), as_text);
}

#[test]
fn a_remote_machine_file_reaches_the_editor_and_refuses_without_a_route() {
    assert_eq!(
        machine_file_command(&far("devbox-host", "/home/someone/worker.ts", Position::Line { line: 42 }), Some(CODE_EXECUTABLE)),
        Ok(vec![os_opener().to_owned(), "vscode://vscode-remote/ssh-remote+devbox-host/home/someone/worker.ts:42".to_owned()]),
    );
    assert_eq!(
        machine_file_command(&far("devbox-host", "/home/someone/worker.ts", Position::None), Some(CURSOR_APPLICATION)),
        Ok(owned(&["/usr/bin/open", "-a", "Cursor", "cursor://vscode-remote/ssh-remote+devbox-host/home/someone/worker.ts"])),
    );
    assert_eq!(machine_file_command(&far("devbox host", "/home/someone/worker.ts", Position::None), Some(CODE_EXECUTABLE)), Err(REFUSED.to_owned()));
    assert_eq!(machine_file_command(&far("devbox-host", "/home/someone/worker.ts", Position::None), None), Err(UNAVAILABLE.to_owned()));
}

#[test]
fn a_link_that_names_no_openable_file_is_refused() {
    for refused in [
        here("src/worker.ts", Position::None),
        here("/home/someone/worker.ts", Position::Line { line: 0 }),
        here("/home/someone/worker.ts", Position::Column { line: 42, column: 0 }),
        here("/home/someone/worker.ts", Position::Column { line: 0, column: 7 }),
        far("devbox-host", "src/worker.ts", Position::None),
    ] {
        assert_eq!(machine_file_command(&refused, Some(CODE_EXECUTABLE)), Err(REFUSED.to_owned()), "accepted {refused:?}");
    }
    for unread in [
        r#"{"machine":"local","host":{"kind":"here"},"path":"/a.ts","position":{"kind":"column","column":7}}"#,
        r#"{"machine":"local","host":{"kind":"here"},"path":"/a.ts"}"#,
        r#"{"machine":"devbox","host":{"kind":"ssh"},"path":"/a.ts","position":{"kind":"none"}}"#,
        r#"{"machine":"local","host":{"kind":"here"},"path":"/a.ts","position":{"kind":"none"},"sshHost":"devbox"}"#,
    ] {
        assert!(serde_json::from_str::<Target>(unread).is_err(), "read {unread}");
    }
    let read: Target = serde_json::from_str(r#"{"machine":"devbox","host":{"kind":"ssh","name":"devbox-host"},"path":"/a.ts","position":{"kind":"column","line":3,"column":4}}"#).expect("a whole target reads");
    assert_eq!(machine_file_command(&read, Some(CODE_EXECUTABLE)), Ok(vec![os_opener().to_owned(), "vscode://vscode-remote/ssh-remote+devbox-host/a.ts:3:4".to_owned()]));
}

#[test]
fn a_remote_machine_file_becomes_an_encoded_editor_link() {
    assert_eq!(
        remote_file_url("cursor", "devbox-host", "/home/someone/My repo/src/worker.ts", Position::Column { line: 42, column: 7 }),
        "cursor://vscode-remote/ssh-remote+devbox-host/home/someone/My%20repo/src/worker.ts:42:7",
    );
    assert_eq!(remote_file_url("vscode", "someone@devbox+one", "/tmp/a#b.ts", Position::None), "vscode://vscode-remote/ssh-remote+someone%40devbox%2Bone/tmp/a%23b.ts");
}

#[test]
fn a_local_machine_file_keeps_the_position_the_words_carried() {
    assert_eq!(local_file_url("cursor", "/Users/someone/My repo/src/worker.ts", Position::Column { line: 42, column: 7 }), "cursor://file/Users/someone/My%20repo/src/worker.ts:42:7");
    assert_eq!(local_file_url("vscode", "/home/someone/notes.md", Position::Line { line: 12 }), "vscode://file/home/someone/notes.md:12");
    assert_eq!(local_file_url("vscode", "/home/someone/notes.md", Position::None), "vscode://file/home/someone/notes.md");
}

#[test]
fn only_absolute_control_free_paths_are_openable() {
    assert!(valid_file_link_path("/home/someone/tend/src/worker.ts"));
    assert!(!valid_file_link_path("src/worker.ts"));
    assert!(!valid_file_link_path("/tmp/worker\n.ts"));
    assert!(!valid_file_link_path(""));
    assert!(valid_file_link_path(&format!("/{}", "a".repeat(4095))));
    assert!(!valid_file_link_path(&format!("/{}", "a".repeat(4096))));
}

#[test]
fn an_ssh_route_cannot_become_shell_syntax_or_a_path() {
    assert!(valid_ssh_host("someone@devbox+one"));
    assert!(valid_ssh_host(&"a".repeat(255)));
    for refused in ["", "-devbox", "devbox host", "../../socket", "devbox-host/path", "devbox;rm", &"a".repeat(256)] {
        assert!(!valid_ssh_host(refused), "accepted {refused:?}");
    }
}
