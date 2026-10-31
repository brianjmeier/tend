#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Deserialize;
use tend_wire::board::{Anchor, BoardEvent, Shape, Snapshot};
use tend_wire::stream::{BOARD_MAX_BYTES, BuildId, RECORD_MAX_BYTES, StreamReader, WireError};
use tend_wire::transcript::{Part, Transcript};

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures")
}

fn read_events(ndjson: &[u8]) -> Result<Vec<BoardEvent>, WireError> {
    let mut reader = StreamReader::<BoardEvent>::new(BOARD_MAX_BYTES);
    let mut events = Vec::new();
    for line in ndjson.split(|byte| *byte == b'\n') {
        if let Some(event) = reader.line(line)? {
            events.push(event);
        }
    }
    Ok(events)
}

fn snapshot(event: &BoardEvent) -> &Snapshot {
    match event {
        BoardEvent::Snapshot { snapshot } => snapshot,
        other => panic!("expected a snapshot, got {other:?}"),
    }
}

fn check_board_stream(dir: &Path) {
    let events = read_events(&std::fs::read(dir.join("board-stream.ndjson")).unwrap()).unwrap();
    assert_eq!(events.len(), 4);
    assert!(matches!(&events[0], BoardEvent::Hello { build_id, .. } if build_id.as_str() == "0.0.1-fixture"));
    assert!(matches!(&events[1], BoardEvent::Status { status } if status == "ready"));

    let small = snapshot(&events[2]);
    assert_eq!(small.revision, 2);
    let station = &small.stations[0];
    assert_eq!((station.id.as_str(), station.title.as_str()), ("chats", "CHATS"));
    let session = &station.sessions[0];
    assert_eq!(session.callsign, "amber-s1");
    assert_eq!(session.display_name, "Session s1");
    assert!(session.alive);
    let conversation = session.conversation.as_ref().unwrap();
    assert_eq!(conversation.program, "pi");
    assert_eq!(conversation.status_line.as_deref(), Some("ready"));
    let board = &conversation.boards["b-poc"];
    assert_eq!(board.revision, 3);
    assert_eq!(board.shapes.len(), 10);
    assert!(board.shapes.iter().all(|shape| !matches!(shape, Shape::Unknown)), "{:?}", board.shapes);
    let arrow = board.shapes.iter().find_map(|shape| match shape {
        Shape::Arrow(line) => Some(line),
        _ => None,
    });
    let arrow = arrow.unwrap();
    assert_eq!(arrow.from, Anchor::Shape("rect".into()));
    assert!(matches!(arrow.to, Anchor::Point(point) if point.x == 240.0 && point.y == 68.0));

    let large = snapshot(&events[3]);
    assert_eq!(large.revision, 9);
    assert_eq!(large.stations[0].sessions.len(), 400);
    let drawn = large.stations[0].sessions.iter().filter(|s| s.conversation.as_ref().is_some_and(|c| !c.boards.is_empty())).count();
    assert_eq!(drawn, 200);
}

fn check_transcript(dir: &Path) {
    let transcript: Transcript = serde_json::from_slice(&std::fs::read(dir.join("transcript-answer.json")).unwrap()).unwrap();
    assert_eq!((transcript.epoch, transcript.revision), (1, 7));
    assert_eq!(transcript.status, "idle");
    assert_eq!(transcript.items.len(), 5);
    let parts: Vec<&Part> = transcript.items.iter().flat_map(|row| &row.item.parts).collect();
    assert!(parts.iter().all(|part| !matches!(part, Part::Unknown)), "{parts:?}");
    assert!(matches!(parts[2], Part::Text { text } if text == "You said: hello wire"));
    assert!(matches!(parts[3], Part::Tool { name, state, output: Some(output), .. } if name == "bash" && state == "done" && output == "a\nb"));
    assert_eq!(transcript.items[0].cursor.as_deref(), Some("cursor-0"));
}

#[test]
fn board_stream_fixture_decodes() {
    check_board_stream(&fixtures());
}

#[test]
fn transcript_fixture_decodes() {
    check_transcript(&fixtures());
}

#[derive(Deserialize)]
struct BuildCases {
    cases: Vec<BuildCase>,
}

#[derive(Deserialize)]
struct BuildCase {
    value: String,
    accepted: bool,
    why: String,
}

// traces: C1 keep "One rule says what a build id is"
#[test]
fn a_build_id_parses_exactly_when_the_ts_wire_reads_it_as_a_build() {
    let table: BuildCases = serde_json::from_slice(&std::fs::read(fixtures().join("build-identity-cases.json")).unwrap()).unwrap();
    assert!(table.cases.iter().any(|case| case.accepted) && table.cases.iter().any(|case| !case.accepted), "the table needs cases of both verdicts");

    for case in &table.cases {
        assert_eq!(BuildId::parse(case.value.as_str()).is_ok(), case.accepted, "{:?}: {}", case.value, case.why);
    }
}

#[test]
fn the_fixtures_are_what_the_ts_code_writes_today() {
    let out = tempfile::tempdir().unwrap();
    let status =
        Command::new("bun").arg(fixtures().join("write-fixtures.ts")).arg(out.path()).status().expect("bun is not on PATH; run through `mise exec --`");
    assert!(status.success());
    for entry in std::fs::read_dir(out.path()).unwrap() {
        let written = entry.unwrap().path();
        let name = written.file_name().unwrap();
        assert!(std::fs::read(&written).unwrap() == std::fs::read(fixtures().join(name)).unwrap(), "{name:?} drifted: rerun write-fixtures.ts into fixtures/");
    }
}

fn fixture_lines() -> Vec<Vec<u8>> {
    std::fs::read(fixtures().join("board-stream.ndjson")).unwrap().split(|byte| *byte == b'\n').map(<[u8]>::to_vec).collect()
}

#[test]
fn refuses_a_sequence_gap() {
    let mut lines = fixture_lines();
    lines.remove(1);
    let error = read_events(&lines.join(&b'\n')).unwrap_err();
    assert!(matches!(error, WireError::Sequence { expected: 1, got: 2 }), "{error}");
}

#[test]
fn refuses_another_stream() {
    let mut lines = fixture_lines();
    lines[1] = String::from_utf8(lines[1].clone()).unwrap().replace("stream-fixture", "stream-other").into_bytes();
    assert!(matches!(read_events(&lines.join(&b'\n')).unwrap_err(), WireError::OtherStream));
}

#[test]
fn refuses_another_protocol_version() {
    let mut lines = fixture_lines();
    lines[0] = String::from_utf8(lines[0].clone()).unwrap().replace("\"protocolVersion\":1", "\"protocolVersion\":2").into_bytes();
    assert!(matches!(read_events(&lines.join(&b'\n')).unwrap_err(), WireError::Protocol(2)));
}

// traces: C1 keep "One rule says what a build id is"
#[test]
fn refuses_a_hello_naming_a_build_no_build_id_reads() {
    let mut lines = fixture_lines();
    lines[0] = edited(&lines[0], |hello| hello["buildId"] = "0.0.1 fixture".into());
    let error = refusal(&lines);
    assert!(matches!(error, WireError::Json(_)) && error.to_string().contains("\"0.0.1 fixture\""), "{error}");
}

#[test]
fn refuses_an_object_over_its_limit() {
    let mut reader = StreamReader::<BoardEvent>::new(100_000);
    let error = fixture_lines().iter().map(|line| reader.line(line)).find_map(Result::err).unwrap();
    assert!(matches!(error, WireError::TooLarge), "{error}");
}

#[test]
fn refuses_a_failure_frame() {
    let mut reader = StreamReader::<BoardEvent>::new(BOARD_MAX_BYTES);
    let error = reader.line(br#"{"streamObjectVersion":1,"type":"failure","code":"resource-busy","message":"busy"}"#).unwrap_err();
    assert!(matches!(error, WireError::Failure { code, .. } if code == "resource-busy"));
}

const BEGIN: usize = 4;
const FIRST_BLOCK: usize = 5;
const LAST_BLOCK: usize = 10;

fn edited(line: &[u8], edit: impl FnOnce(&mut serde_json::Map<String, serde_json::Value>)) -> Vec<u8> {
    let mut value: serde_json::Value = serde_json::from_slice(line).unwrap();
    edit(value.as_object_mut().unwrap());
    serde_json::to_vec(&value).unwrap()
}

fn refusal(lines: &[Vec<u8>]) -> WireError {
    read_events(&lines.join(&b'\n')).unwrap_err()
}

fn framing(error: WireError) {
    assert!(matches!(error, WireError::Framing(_)), "{error}");
}

#[test]
fn refuses_a_plain_line_inside_a_transfer() {
    let mut lines = fixture_lines();
    let plain = lines[1].clone();
    lines.insert(FIRST_BLOCK, plain);
    framing(refusal(&lines));
}

#[test]
fn refuses_a_block_out_of_order() {
    let mut lines = fixture_lines();
    lines.swap(FIRST_BLOCK, FIRST_BLOCK + 1);
    framing(refusal(&lines));
}

#[test]
fn refuses_a_gzip_block_decoding_to_another_length() {
    let mut lines = fixture_lines();
    let one_less = |frame: &mut serde_json::Map<String, serde_json::Value>, key: &str| {
        let bytes = frame[key].as_u64().unwrap();
        frame[key] = (bytes - 1).into();
    };
    lines[BEGIN] = edited(&lines[BEGIN], |frame| one_less(frame, "decodedBytes"));
    lines[LAST_BLOCK] = edited(&lines[LAST_BLOCK], |frame| one_less(frame, "rawBytes"));
    lines.truncate(LAST_BLOCK + 1);
    framing(refusal(&lines));
}

#[test]
fn refuses_an_end_before_every_block() {
    let mut lines = fixture_lines();
    lines.remove(LAST_BLOCK);
    framing(refusal(&lines));
}

#[test]
fn refuses_a_begin_inside_a_transfer() {
    let mut lines = fixture_lines();
    let begin = lines[BEGIN].clone();
    lines.insert(FIRST_BLOCK + 1, begin);
    framing(refusal(&lines));
}

#[test]
fn refuses_an_empty_transfer() {
    let mut lines = fixture_lines();
    lines[BEGIN] = edited(&lines[BEGIN], |frame| {
        frame["decodedBytes"] = 0.into();
        frame["blocks"] = 0.into();
    });
    lines.truncate(BEGIN + 1);
    framing(refusal(&lines));
}

#[test]
fn refuses_a_block_count_that_does_not_fit_the_length() {
    let mut lines = fixture_lines();
    lines[BEGIN] = edited(&lines[BEGIN], |frame| frame["blocks"] = 7.into());
    lines.truncate(BEGIN + 1);
    framing(refusal(&lines));
}

#[test]
fn refuses_a_block_shorter_than_its_share() {
    let mut lines = fixture_lines();
    lines[FIRST_BLOCK] = edited(&lines[FIRST_BLOCK], |frame| {
        frame["rawBytes"] = 4.into();
        frame["encoding"] = "identity".into();
        frame["data"] = "YWJjZA==".into();
    });
    lines.truncate(FIRST_BLOCK + 1);
    framing(refusal(&lines));
}

#[test]
fn refuses_a_plain_line_of_a_record_or_more() {
    let mut lines = fixture_lines();
    let padding = " ".repeat(RECORD_MAX_BYTES);
    lines[2] = String::from_utf8(lines[2].clone()).unwrap().replacen(',', &format!(",{padding}"), 1).into_bytes();
    let error = refusal(&lines);
    assert!(matches!(error, WireError::TooLarge), "{error}");
}
