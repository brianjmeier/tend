use std::cell::RefCell;

use tend_gardens::notify::{BODY_BOUND, Note, Notices, Permission, Poster, TITLE_BOUND, note_of};

struct Recorded {
    permission: Permission,
    request: bool,
    calls: RefCell<Vec<String>>,
    posted: RefCell<Vec<Note>>,
}

impl Recorded {
    fn new(permission: Permission, request: bool) -> Self {
        Self { permission, request, calls: RefCell::default(), posted: RefCell::default() }
    }

    fn calls(&self) -> Vec<String> {
        self.calls.borrow().clone()
    }
}

impl Poster for Recorded {
    fn permission(&self) -> Result<Permission, String> {
        self.calls.borrow_mut().push("permission".to_owned());
        Ok(self.permission)
    }

    fn request(&self) -> Result<bool, String> {
        self.calls.borrow_mut().push("request".to_owned());
        Ok(self.request)
    }

    fn post(&self, note: &Note) -> Result<(), String> {
        self.calls.borrow_mut().push("post".to_owned());
        self.posted.borrow_mut().push(note.clone());
        Ok(())
    }
}

fn note(title: &str, body: &str) -> Note {
    Note { title: title.to_owned(), body: body.to_owned() }
}

#[test]
fn a_note_is_posted_with_its_title_and_body() {
    let poster = Recorded::new(Permission::Granted, true);
    assert_eq!(Notices::default().notify(&poster, "Fixer", "Waiting: Which branch?"), Ok(()));
    assert_eq!(poster.calls(), ["permission", "post"]);
    assert_eq!(*poster.posted.borrow(), [note("Fixer", "Waiting: Which branch?")]);
}

#[test]
fn permission_is_asked_for_once_the_first_time() {
    let poster = Recorded::new(Permission::Ask, true);
    let notices = Notices::default();
    assert_eq!(notices.notify(&poster, "Fixer", "Which branch?"), Ok(()));
    assert_eq!(notices.notify(&poster, "Reviewer", "Merge now?"), Ok(()));
    assert_eq!(poster.calls(), ["permission", "request", "post", "post"]);
}

#[test]
fn a_refusal_posts_nothing_and_is_not_asked_again() {
    let refused = Recorded::new(Permission::Ask, false);
    let notices = Notices::default();
    assert_eq!(notices.notify(&refused, "Fixer", "Which branch?"), Ok(()));
    assert_eq!(notices.notify(&refused, "Fixer", "Which branch?"), Ok(()));
    assert_eq!(refused.calls(), ["permission", "request"]);

    let denied = Recorded::new(Permission::Denied, true);
    assert_eq!(Notices::default().notify(&denied, "Fixer", "Which branch?"), Ok(()));
    assert_eq!(denied.calls(), ["permission"]);
}

#[test]
fn control_characters_are_dropped_from_what_is_posted() {
    assert_eq!(note_of("Fix\u{1b}[31mer\n", "Which\tbranch?\u{7}"), Ok(note("Fix[31mer", "Whichbranch?")));
}

#[test]
fn a_note_without_a_title_or_past_its_bounds_is_refused_and_nothing_is_asked() {
    let poster = Recorded::new(Permission::Ask, true);
    let notices = Notices::default();
    let long_title = "a".repeat(TITLE_BOUND + 1);
    let long_body = "b".repeat(BODY_BOUND + 1);
    assert_eq!(notices.notify(&poster, " \n\u{0}", "Which branch?"), Err("a notification needs a title".to_owned()));
    assert_eq!(notices.notify(&poster, &long_title, "Which branch?"), Err(format!("a notification's title is at most {TITLE_BOUND} characters")));
    assert_eq!(notices.notify(&poster, "Fixer", &long_body), Err(format!("a notification's body is at most {BODY_BOUND} characters")));
    assert!(poster.calls().is_empty());
    assert_eq!(note_of(&"a".repeat(TITLE_BOUND), &"b".repeat(BODY_BOUND)).map(|held| (held.title.len(), held.body.len())), Ok((TITLE_BOUND, BODY_BOUND)));
}
