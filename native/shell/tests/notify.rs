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
