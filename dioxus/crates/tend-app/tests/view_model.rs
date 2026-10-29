#![allow(clippy::unwrap_used, clippy::expect_used)]

use tend_app::model::{Drawn, Label, Look, Problems, SessionRow, Turn, view_model};
use tend_wire::board::{BoardEvent, Snapshot};
use tend_wire::stream::{BOARD_MAX_BYTES, StreamReader};
use tend_wire::transcript::Transcript;

const BOARD_STREAM: &[u8] = include_bytes!("../../tend-wire/fixtures/board-stream.ndjson");
const TRANSCRIPT: &str = include_str!("../../tend-wire/fixtures/transcript-answer.json");

fn snapshots() -> Vec<Snapshot> {
    let mut reader = StreamReader::<BoardEvent>::new(BOARD_MAX_BYTES);
    BOARD_STREAM
        .split(|byte| *byte == b'\n')
        .filter_map(|line| match reader.line(line).unwrap() {
            Some(BoardEvent::Snapshot { snapshot }) => Some(snapshot),
            _ => None,
        })
        .collect()
}

fn small() -> Snapshot {
    snapshots().remove(0)
}

fn transcript() -> Transcript {
    serde_json::from_str(TRANSCRIPT).unwrap()
}

fn label(x: f64, y: f64, text: &str) -> Option<Label> {
    Some(Label { x, y, text: text.into() })
}

#[test]
fn lists_every_session_across_stations() {
    let snapshot = &snapshots()[1];
    let model = view_model(Some(snapshot), None, None, &Problems::default());
    assert_eq!(model.sessions.len(), 400);
    assert_eq!(model.picked.as_deref(), Some(model.sessions[0].id.as_str()));
}

#[test]
fn picks_the_first_session_when_the_pick_is_gone() {
    let snapshot = small();
    let model = view_model(Some(&snapshot), Some("gone"), None, &Problems::default());
    assert_eq!(model.sessions, vec![SessionRow { id: "s1".into(), name: "Session s1".into(), detail: "CHATS · amber-s1".into(), alive: true }]);
    assert_eq!(model.picked.as_deref(), Some("s1"));
}

#[test]
fn draws_the_picked_session_board() {
    let snapshot = small();
    let board = view_model(Some(&snapshot), Some("s1"), None, &Problems::default()).board.unwrap();
    assert_eq!(board.name, "Every shape");
    assert_eq!(board.view_box, "-24 -24 648 628");
    let looks: Vec<(&str, &Look, &Option<Label>)> = board.shapes.iter().map(|d: &Drawn| (d.id.as_str(), &d.look, &d.label)).collect();
    assert_eq!(
        looks,
        vec![
            ("rect", &Look::Rect { x: 40.0, y: 40.0, w: 160.0, h: 56.0 }, &label(120.0, 68.0, "parse")),
            ("ellipse", &Look::Ellipse { cx: 300.0, cy: 68.0, rx: 60.0, ry: 28.0 }, &label(300.0, 68.0, "plan")),
            ("diamond", &Look::Polygon { points: "450,40 500,80 450,120 400,80".into() }, &label(450.0, 80.0, "ok?")),
            ("text", &Look::Text, &label(40.0, 140.0, "notes")),
            ("arrow", &Look::Polyline { points: "120,68 220,68 240,68".into(), arrow: true }, &label(180.0, 68.0, "then")),
            ("line", &Look::Polyline { points: "300,68 450,80".into(), arrow: false }, &None),
            ("path", &Look::Polyline { points: "0,0 10,12".into(), arrow: false }, &None),
            ("html", &Look::Placeholder { x: 40.0, y: 200.0, w: 300.0, h: 200.0 }, &label(190.0, 300.0, "HTML page")),
            ("mermaid", &Look::Placeholder { x: 400.0, y: 200.0, w: 200.0, h: 120.0 }, &label(500.0, 260.0, "Mermaid diagram")),
            ("file", &Look::Placeholder { x: 40.0, y: 420.0, w: 300.0, h: 160.0 }, &label(190.0, 500.0, "README.md")),
        ]
    );
}

#[test]
fn shows_the_picked_session_turns() {
    let snapshot = small();
    let transcript = transcript();
    let model = view_model(Some(&snapshot), Some("s1"), Some(("s1", &transcript)), &Problems::default());
    assert_eq!(
        model.turns,
        vec![
            Turn { role: "user".into(), text: "hello wire".into() },
            Turn { role: "agent".into(), text: "You said: hello wire".into() },
            Turn { role: "tool".into(), text: "bash · done".into() },
            Turn { role: "note".into(), text: "compacted".into() },
            Turn { role: "user".into(), text: "[image]".into() },
        ]
    );
}

#[test]
fn ignores_a_transcript_of_another_session() {
    let snapshot = small();
    let transcript = transcript();
    let model = view_model(Some(&snapshot), Some("s1"), Some(("s2", &transcript)), &Problems::default());
    assert!(model.turns.is_empty());
}

#[test]
fn is_empty_before_the_first_snapshot() {
    let model = view_model(None, None, None, &Problems::default());
    assert!(model.sessions.is_empty() && model.picked.is_none() && model.board.is_none());
}

#[test]
fn shows_each_source_problem_on_its_own_line() {
    let snapshot = small();
    let problems = Problems { board: Some("the daemon closed the board stream".into()), transcript: Some("timed out".into()) };
    let model = view_model(Some(&snapshot), Some("s1"), None, &problems);
    assert_eq!(model.problems, vec!["the daemon closed the board stream".to_string(), "timed out".to_string()]);
}

#[test]
fn a_cleared_transcript_problem_leaves_the_board_problem() {
    let snapshot = small();
    let transcript = transcript();
    let problems = Problems { board: Some("the daemon closed the board stream".into()), transcript: None };
    let model = view_model(Some(&snapshot), Some("s1"), Some(("s1", &transcript)), &problems);
    assert_eq!(model.problems, vec!["the daemon closed the board stream".to_string()]);
    assert_eq!(model.turns.len(), 5);
}

#[test]
fn shows_a_board_problem_before_the_first_snapshot() {
    let problems = Problems { board: Some("connection refused".into()), transcript: None };
    let model = view_model(None, None, None, &problems);
    assert_eq!(model.problems, vec!["connection refused".to_string()]);
}
