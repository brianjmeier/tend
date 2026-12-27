use tend_window::notify::{BODY_BOUND, Note, TITLE_BOUND, note_of};

#[test]
fn control_characters_are_dropped_from_what_is_posted() {
    let note = Note { title: "Fix[31mer".to_owned(), body: "Whichbranch?".to_owned() };
    assert_eq!(note_of("Fix\u{1b}[31mer\n", "Which\tbranch?\u{7}"), Ok(note));
}

#[test]
fn a_note_without_a_title_or_past_its_bounds_is_refused() {
    let long_title = "a".repeat(TITLE_BOUND + 1);
    let long_body = "b".repeat(BODY_BOUND + 1);
    assert_eq!(note_of(" \n\u{0}", "Which branch?"), Err("a notification needs a title".to_owned()));
    assert_eq!(note_of(&long_title, "Which branch?"), Err(format!("a notification's title is at most {TITLE_BOUND} characters")));
    assert_eq!(note_of("Fixer", &long_body), Err(format!("a notification's body is at most {BODY_BOUND} characters")));
    assert_eq!(note_of(&"a".repeat(TITLE_BOUND), &"b".repeat(BODY_BOUND)).map(|held| (held.title.len(), held.body.len())), Ok((TITLE_BOUND, BODY_BOUND)));
}

#[cfg(target_os = "macos")]
#[test]
#[allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]
fn only_the_main_window_reads_whether_macos_allows_notes_and_opens_its_settings() {
    use tauri::{WebviewWindowBuilder, ipc, test, webview::InvokeRequest};

    let app = test::mock_builder().build(tauri::generate_context!()).expect("the app's own configuration");
    let [main, board] = ["main", "tend-board-1"].map(|label| WebviewWindowBuilder::new(&app, label, Default::default()).build().expect("a window"));
    for command in ["notifications_stand", "notifications_settings"] {
        let [from_main, from_board] = [&main, &board].map(|window| {
            let asked = InvokeRequest {
                cmd: command.to_owned(),
                callback: ipc::CallbackFn(0),
                error: ipc::CallbackFn(1),
                url: "tauri://localhost".parse().expect("the page's address"),
                body: ipc::InvokeBody::default(),
                headers: Default::default(),
                invoke_key: test::INVOKE_KEY.to_owned(),
            };
            test::get_ipc_response(window, asked).expect_err("this app is given no commands").to_string()
        });
        // Past the permissions, the only thing missing is the command, which this app leaves out.
        assert_eq!(from_main, format!("\"Command {command} not found\""));
        assert!(from_board.contains("not allowed on window"), "{from_board}");
    }
}
