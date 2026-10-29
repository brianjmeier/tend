//! What the app shell and board (K2: A2, A3, A4, A6, A14, A18) need from the wire (C1, C2).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use serde_json::{Value, json};
use tend_wire::Procedure;
use tend_wire::r#gen::{board, sessions, types::Health};
use tend_wire::next::{Address, Answer, At, Done, LinkState, Subject, Template, TimeZone, Until, View, WorkState};

fn at(text: &str) -> At {
    text.parse().unwrap()
}

fn work_state_kind(state: &WorkState) -> &'static str {
    match state {
        WorkState::Working { .. } => "working",
        WorkState::Stalled { .. } => "stalled",
        WorkState::WaitingOnYou { .. } => "waiting-on-you",
        WorkState::Done { .. } => "done",
        WorkState::Waits { .. } => "waits",
        WorkState::Idle => "idle",
    }
}

fn link_state_kind(state: &LinkState) -> &'static str {
    match state {
        LinkState::Connected => "connected",
        LinkState::Slow => "slow",
        LinkState::DevboxBusy => "devbox-busy",
        LinkState::SignedOut => "signed-out",
        LinkState::Updating => "updating",
        LinkState::Down { .. } => "down",
    }
}

fn subject_kind(subject: &Subject) -> &'static str {
    match subject {
        Subject::Home => "home",
        Subject::Garden(_) => "garden",
        Subject::Agent(_) => "agent",
        Subject::CodeTendy(_) => "code-tendy",
        Subject::Settings => "settings",
    }
}

#[test]
fn work_link_and_subject_have_exactly_the_cards_variants() {
    assert_eq!(work_state_kind(&WorkState::Idle), "idle");
    assert_eq!(work_state_kind(&WorkState::Working { verb: "reviewing".into() }), "working");
    assert_eq!(link_state_kind(&LinkState::DevboxBusy), "devbox-busy");
    assert_eq!(subject_kind(&Subject::Settings), "settings");
}

#[test]
fn a_view_of_an_unknown_kind_is_kept_whole_for_the_cant_show_box() {
    let drawn = json!({"kind": "sparkle", "glitter": [1, 2, 3]});
    let view: View = serde_json::from_value(drawn.clone()).unwrap();
    assert!(matches!(view, View::Unknown(_)));
    assert_eq!(serde_json::to_value(&view).unwrap(), drawn);
}

#[test]
fn a_known_kind_this_build_cannot_read_is_unknown_not_an_error() {
    let drawn = json!({"kind": "card", "aFieldFromTheFuture": true});
    let view: View = serde_json::from_value(drawn.clone()).unwrap();
    assert!(matches!(view, View::Unknown(_)));
    assert_eq!(serde_json::to_value(&view).unwrap(), drawn);
}

#[test]
fn a_view_that_is_not_an_object_still_decodes_as_unknown() {
    let view: View = serde_json::from_value(json!("just words")).unwrap();
    assert!(matches!(view, View::Unknown(Value::String(_))));
}

#[test]
fn a_success_names_what_happened_and_an_empty_one_does_not_decode() {
    let answer = Answer::Done(Done::new("merged", true).with("pr", 12));
    assert_eq!(serde_json::to_value(&answer).unwrap(), json!({"done": {"merged": true, "pr": 12}}));
    assert!(serde_json::from_value::<Answer>(json!({"done": {}})).is_err());
    assert!(serde_json::from_value::<Answer>(json!({"done": true})).is_err());
}

#[test]
fn an_address_is_tagged_and_a_bare_name_is_not_one() {
    let session: Address = serde_json::from_value(json!({"session": "s-1"})).unwrap();
    assert!(matches!(session, Address::Session(_)));
    let role: Address = serde_json::from_value(json!({"role": "reviewer"})).unwrap();
    assert!(matches!(role, Address::Role(_)));
    let person: Address = serde_json::from_value(json!("person")).unwrap();
    assert!(matches!(person, Address::Person));
    assert!(serde_json::from_value::<Address>(json!("reviewer")).is_err());
}

#[test]
fn an_until_says_an_at_time_checking_and_sign_in_differently() {
    let now = at("2026-10-29T10:00:00Z");
    let zone = TimeZone::UTC;
    let at_time = Until::At(at("2026-10-29T14:30:00Z")).words(now, &zone);
    let checking = Until::Checking.words(now, &zone);
    let sign_in = Until::SignIn.words(now, &zone);
    assert_ne!(at_time, checking);
    assert_ne!(at_time, sign_in);
    assert_ne!(checking, sign_in);
}

#[test]
fn an_at_time_reads_on_the_persons_clock() {
    let now = at("2026-10-29T10:00:00Z");
    let until = Until::At(at("2026-10-29T14:30:00Z"));
    let utc = until.words(now, &TimeZone::UTC);
    let five_behind = until.words(now, &TimeZone::fixed(jiff::tz::offset(-5)));
    assert_ne!(utc, five_behind);
    assert!(five_behind.contains("9:30"), "{five_behind}");
}

#[test]
fn a_template_refuses_a_field_it_does_not_name() {
    let template = json!({"id": "home", "locked": true, "regions": []});
    assert!(serde_json::from_value::<Template>(template).is_ok());
    let named = json!({"id": "home", "locked": true, "regions": [], "name": "Home"});
    assert!(serde_json::from_value::<Template>(named).is_err());
}

#[test]
fn every_health_case_decodes_and_says_its_build() {
    let cases: Value = serde_json::from_str(include_str!("../fixtures/health-cases.json")).unwrap();
    let cases = cases["cases"].as_array().unwrap();
    assert!(!cases.is_empty());
    for case in cases {
        let health: Health = serde_json::from_value(case["health"].clone()).unwrap();
        let back = serde_json::to_value(&health).unwrap();
        assert_eq!(back, case["health"]);
        assert!(back["buildId"].is_string(), "{back}");
    }
}

#[test]
fn a_health_answer_with_a_field_it_does_not_name_is_refused() {
    let mut health = json!({
        "protocolVersion": 1,
        "daemonInstanceId": "0e840060-6a1d-4f3b-9c55-2b8a1f0d7e41",
        "buildId": "0.0.1-alpha.186+c3680b54fcee",
        "status": "ready"
    });
    assert!(serde_json::from_value::<Health>(health.clone()).is_ok());
    health["stray"] = json!(true);
    assert!(serde_json::from_value::<Health>(health).is_err());
}

fn name_of<P: Procedure>() -> &'static str {
    P::NAME
}

#[test]
fn the_comment_procedures_and_open_asks_are_on_the_wire() {
    assert_eq!(name_of::<sessions::OpenAsks>(), "sessions.openAsks");
    assert_eq!(name_of::<board::CommentsSend>(), "board.comments.send");
    assert_eq!(name_of::<board::CommentsDraft>(), "board.comments.draft");
    assert_eq!(name_of::<board::CommentsList>(), "board.comments.list");
    assert_eq!(name_of::<board::CommentsResolve>(), "board.comments.resolve");
}

#[test]
fn a_send_answer_names_the_drafts_a_failing_recipient_kept() {
    let answer = json!({
        "sent": ["c-1"],
        "kept": [{"to": "s-2", "comments": ["c-2", "c-3"], "detail": "s-2 is not reachable"}]
    });
    let decoded: <board::CommentsSend as Procedure>::Output = serde_json::from_value(answer.clone()).unwrap();
    assert_eq!(serde_json::to_value(&decoded).unwrap(), answer);
}

#[test]
fn a_send_input_refuses_a_field_it_does_not_name() {
    let input = json!({"session": "s-1", "board": "b-1"});
    assert!(serde_json::from_value::<<board::CommentsSend as Procedure>::Input>(input).is_ok());
    let stray = json!({"session": "s-1", "board": "b-1", "everyone": true});
    assert!(serde_json::from_value::<<board::CommentsSend as Procedure>::Input>(stray).is_err());
}
