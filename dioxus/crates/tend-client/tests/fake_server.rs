#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::json;
use tend_client::{Client, ClientError, McpPosted};
use tend_wire::r#gen::types::ProgramJudgmentVerdict;
use tend_wire::r#gen::{permissions, sessions};
use tend_wire::next::{HoldLine, MachineFault, MachineReason};
use tend_wire::stream::BuildId;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{UnixListener, UnixStream};

fn fixture(name: &str) -> Vec<u8> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tend-wire/fixtures").join(name);
    std::fs::read(path).unwrap()
}

#[derive(Clone, Debug)]
struct Seen {
    method: String,
    path: String,
    authorization: Option<String>,
    body: Vec<u8>,
}

/// The session the fake daemon knows, by the credential its launch was given.
const CREDENTIAL: &str = "5f0c9e1d2b3a48767f6e5d4c3b2a1908";

struct Reply {
    status: u16,
    content_type: &'static str,
    body: Vec<u8>,
}

async fn read_request(stream: &mut UnixStream) -> Seen {
    let mut bytes = Vec::new();
    let mut buffer = [0u8; 4096];
    let head_end = loop {
        let read = stream.read(&mut buffer).await.unwrap();
        bytes.extend_from_slice(&buffer[..read]);
        if let Some(at) = bytes.windows(4).position(|window| window == b"\r\n\r\n") {
            break at + 4;
        }
    };
    let head = String::from_utf8(bytes[..head_end].to_vec()).unwrap();
    let mut words = head.split_whitespace();
    let method = words.next().unwrap().to_string();
    let path = words.next().unwrap().to_string();
    let length = head
        .lines()
        .find_map(|line| line.to_ascii_lowercase().strip_prefix("content-length:").map(|value| value.trim().parse::<usize>().unwrap()))
        .unwrap_or(0);
    let authorization = head
        .lines()
        .find_map(|line| line.split_once(':').filter(|(name, _)| name.eq_ignore_ascii_case("authorization")).map(|(_, value)| value.trim().to_owned()));
    while bytes.len() < head_end + length {
        let read = stream.read(&mut buffer).await.unwrap();
        bytes.extend_from_slice(&buffer[..read]);
    }
    Seen { method, path, authorization, body: bytes[head_end..head_end + length].to_vec() }
}

async fn write_chunked(stream: &mut UnixStream, reply: Reply) {
    let head = format!("HTTP/1.1 {} X\r\ncontent-type: {}\r\ntransfer-encoding: chunked\r\n\r\n", reply.status, reply.content_type);
    stream.write_all(head.as_bytes()).await.unwrap();
    for chunk in reply.body.chunks(1000) {
        stream.write_all(format!("{:x}\r\n", chunk.len()).as_bytes()).await.unwrap();
        stream.write_all(chunk).await.unwrap();
        stream.write_all(b"\r\n").await.unwrap();
    }
    stream.write_all(b"0\r\n\r\n").await.unwrap();
}

fn route(seen: &Seen) -> Reply {
    let json = |status, body| Reply { status, content_type: "application/json", body };
    let session = seen.authorization.as_deref().and_then(|value| value.strip_prefix("Bearer ")) == Some(CREDENTIAL);
    match (seen.method.as_str(), seen.path.as_str()) {
        ("GET", "/v1/health") => json(200, br#"{"protocolVersion":1,"daemonInstanceId":"d1","buildId":"0.0.1-fake","status":"ready"}"#.to_vec()),
        ("GET", "/v1/board/stream") => Reply { status: 200, content_type: "application/x-ndjson", body: fixture("board-stream.ndjson") },
        ("POST", "/v1/rpc/sessions.transcript") => json(200, fixture("transcript-answer.json")),
        ("POST", "/v1/rpc/sessions.spawn") => json(400, br#"{"error":{"message":"no such station","code":"invalid-input"}}"#.to_vec()),
        ("POST", "/v1/rpc/sessions.abort") => {
            let machine = json!({ "id": "devbox", "procedure": "sessions.abort", "reason": { "reason": "deadline" }, "waited": 30000 });
            json(400, json!({ "error": { "message": "it timed out", "code": "machine-unavailable", "machine": machine } }).to_string().into_bytes())
        }
        ("POST", "/v1/rpc/sessions.files.list") => {
            let machine = json!({ "id": "devbox", "reason": "deadline", "waited": { "procedure": "sessions.files.list", "ms": 30000 } });
            json(400, json!({ "error": { "message": "devbox is not answering", "code": "machine-unavailable", "machine": machine } }).to_string().into_bytes())
        }
        ("POST", "/v1/mcp" | "/v1/rpc/permissions.judge") | ("GET", "/v1/mcp/changes") if !session => {
            json(401, br#"{"error":{"message":"speaks only for a session","code":"denied"}}"#.to_vec())
        }
        ("POST", "/v1/rpc/permissions.judge") => {
            json(200, br#"{"verdict":"refused","reason":"checker","text":"Removing the whole checkout needs a person's yes.","stopsTurn":false}"#.to_vec())
        }
        ("POST", "/v1/mcp") => match serde_json::from_slice::<serde_json::Value>(&seen.body).unwrap().get("id") {
            Some(id) => json(200, serde_json::json!({"jsonrpc": "2.0", "id": id, "result": {"tools": []}}).to_string().into_bytes()),
            None => json(202, Vec::new()),
        },
        ("GET", "/v1/mcp/changes") => {
            Reply { status: 200, content_type: "application/x-ndjson", body: b"{\"version\":\"v1\"}\n{\"version\":\"v2\"}\n".to_vec() }
        }
        _ => json(404, br#"{"error":{"message":"not found"}}"#.to_vec()),
    }
}

struct FakeDaemon {
    _dir: tempfile::TempDir,
    socket: PathBuf,
    seen: Arc<Mutex<Vec<Seen>>>,
}

fn fake_daemon() -> FakeDaemon {
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("tend.sock");
    let listener = UnixListener::bind(&socket).unwrap();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let record = seen.clone();
    tokio::spawn(async move {
        loop {
            let (mut stream, _) = listener.accept().await.unwrap();
            let record = record.clone();
            tokio::spawn(async move {
                let request = read_request(&mut stream).await;
                record.lock().unwrap().push(request.clone());
                write_chunked(&mut stream, route(&request)).await;
            });
        }
    });
    FakeDaemon { _dir: dir, socket, seen }
}

#[tokio::test]
async fn reads_health_from_the_given_socket() {
    let daemon = fake_daemon();
    let health = Client::new(&daemon.socket).health().await.unwrap();
    assert_eq!(health.build_id, "0.0.1-fake");
    assert_eq!(health.status, "ready");
}

#[tokio::test]
async fn board_stream_keeps_the_latest_whole_snapshot() {
    let daemon = fake_daemon();
    let mut board = Client::new(&daemon.socket).board().await.unwrap();
    assert_eq!(board.next().await.unwrap().map(|snapshot| snapshot.revision), Some(2));
    assert_eq!(board.build_id(), Some(&BuildId::from_static("0.0.1-fixture")));
    let latest = board.next().await.unwrap().unwrap();
    assert_eq!(latest.revision, 9);
    assert_eq!(latest.stations[0].sessions.len(), 400);
    assert!(board.next().await.unwrap().is_none());
    assert_eq!(board.latest().map(|snapshot| snapshot.revision), Some(9));
}

#[tokio::test]
async fn transcript_posts_the_read_and_decodes_the_answer() {
    let daemon = fake_daemon();
    let input = serde_json::from_value(serde_json::json!({"id": "s1", "read": "older", "cursor": "cursor-3"})).unwrap();
    let transcript = Client::new(&daemon.socket).transcript(&input).await.unwrap();
    assert_eq!(transcript.items.len(), 5);
    let seen = daemon.seen.lock().unwrap().clone();
    let body: serde_json::Value = serde_json::from_slice(&seen[0].body).unwrap();
    assert_eq!(body, serde_json::json!({"id": "s1", "read": "older", "cursor": "cursor-3"}));
}

#[tokio::test]
async fn rpc_refusals_carry_the_daemon_message_and_code() {
    let daemon = fake_daemon();
    let input = serde_json::from_value(serde_json::json!({"stationId": "nope", "displayName": "nope"})).unwrap();
    let error = Client::new(&daemon.socket).call::<sessions::Spawn>(&input).await.unwrap_err();
    assert!(matches!(&error, ClientError::Refused { code: Some(code), message } if code == "invalid-input" && message == "no such station"), "{error}");
}

#[tokio::test]
async fn a_call_forwarded_to_a_machine_that_did_not_answer_fails_naming_that_machine_and_the_procedure() {
    let daemon = fake_daemon();
    let input = serde_json::from_value(json!({"id": "quiet-heron"})).unwrap();
    let error = Client::new(&daemon.socket).call::<sessions::Abort>(&input).await.unwrap_err();
    let ClientError::Machine(fault) = &error else { panic!("not a machine fault: {error}") };
    assert_eq!(
        fault,
        &MachineFault { id: "devbox".to_owned(), procedure: "sessions.abort".to_owned(), reason: MachineReason::Deadline, waited: Duration::from_secs(30) }
    );
    assert_eq!(error.to_string(), "devbox did not answer sessions.abort within 30 s; it may have run");
}

#[tokio::test]
async fn a_machine_object_it_cannot_read_leaves_the_refusal_in_the_daemons_words() {
    let daemon = fake_daemon();
    let input = serde_json::from_value(json!({"id": "quiet-heron", "path": "."})).unwrap();
    let error = Client::new(&daemon.socket).call::<sessions::FilesList>(&input).await.unwrap_err();
    assert!(
        matches!(&error, ClientError::Refused { code: Some(code), message } if code == "machine-unavailable" && message == "devbox is not answering"),
        "{error}"
    );
}

#[tokio::test]
async fn a_missing_socket_is_an_io_error_not_a_fallback() {
    let dir = tempfile::tempdir().unwrap();
    let error = Client::new(dir.path().join("absent.sock")).health().await.unwrap_err();
    assert!(matches!(error, ClientError::Io(_)), "{error}");
}

#[tokio::test]
async fn a_session_client_hands_the_daemon_an_mcp_request_and_reads_its_answer() {
    let daemon = fake_daemon();
    let client = Client::for_session(&daemon.socket, CREDENTIAL).unwrap();

    let posted = client.mcp(r#"{"jsonrpc":"2.0","id":7,"method":"tools/list"}"#).await.unwrap();

    let McpPosted::Answer(answer) = posted else { panic!("{posted:?}") };
    assert_eq!(serde_json::from_str::<serde_json::Value>(&answer).unwrap(), json!({"jsonrpc": "2.0", "id": 7, "result": {"tools": []}}));
}

#[tokio::test]
async fn a_session_clients_notification_is_accepted() {
    let daemon = fake_daemon();
    let client = Client::for_session(&daemon.socket, CREDENTIAL).unwrap();

    let posted = client.mcp(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).await.unwrap();

    assert_eq!(posted, McpPosted::Accepted);
}

#[tokio::test]
async fn an_mcp_message_for_a_session_the_daemon_does_not_know_is_refused_in_its_words() {
    let daemon = fake_daemon();
    let client = Client::for_session(&daemon.socket, "0123456789abcdef0123456789abcdef").unwrap();

    let posted = client.mcp(r#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#).await.unwrap();

    assert_eq!(posted, McpPosted::Refused("speaks only for a session".to_owned()));
}

#[tokio::test]
async fn tool_changes_read_each_version_the_daemon_sends_until_it_ends_them() {
    let daemon = fake_daemon();
    let mut changes = Client::for_session(&daemon.socket, CREDENTIAL).unwrap().tool_changes().await.unwrap();

    assert_eq!(changes.next().await.unwrap().as_deref(), Some("v1"));
    assert_eq!(changes.next().await.unwrap().as_deref(), Some("v2"));
    assert_eq!(changes.next().await.unwrap(), None);
}

#[tokio::test]
async fn tool_changes_for_a_client_that_speaks_for_no_session_are_refused() {
    let daemon = fake_daemon();

    let error = Client::new(&daemon.socket).tool_changes().await.unwrap_err();

    assert!(matches!(&error, ClientError::Status(status, _) if status.as_u16() == 401), "{error}");
}

#[tokio::test]
async fn a_session_client_asks_the_gate_as_its_session() {
    let daemon = fake_daemon();
    let call = serde_json::from_value(json!({"door": "claude-code", "tool": "Bash", "input": {"command": "rm -rf /work/tend"}, "cwd": "/work/tend"})).unwrap();

    let judged = Client::for_session(&daemon.socket, CREDENTIAL).unwrap().call::<permissions::Judge>(&call).await.unwrap();

    assert_eq!(judged.verdict, ProgramJudgmentVerdict::Refused);
    assert_eq!(judged.text, "Removing the whole checkout needs a person's yes.");
}

#[tokio::test]
async fn an_mcp_message_that_never_reached_the_daemon_is_an_io_error() {
    let dir = tempfile::tempdir().unwrap();
    let client = Client::for_session(dir.path().join("absent.sock"), CREDENTIAL).unwrap();

    let error = client.mcp(r#"{"jsonrpc":"2.0","id":1,"method":"tools/call"}"#).await.unwrap_err();

    assert!(matches!(error, ClientError::Io(_)), "{error}");
}

#[tokio::test]
async fn an_mcp_message_the_daemon_read_before_hanging_up_is_an_http_error() {
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("tend.sock");
    let listener = UnixListener::bind(&socket).unwrap();
    tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        read_request(&mut stream).await;
    });
    let client = Client::for_session(&socket, CREDENTIAL).unwrap();

    let error = client.mcp(r#"{"jsonrpc":"2.0","id":1,"method":"tools/call"}"#).await.unwrap_err();

    assert!(matches!(error, ClientError::Http(_)), "{error}");
}

/// The credential the fake daemon minted for the person's app.
const APP: &str = "0a1b2c3d4e5f60718293a4b5c6d7e8f9";

#[tokio::test]
async fn an_update_hold_says_how_many_sessions_still_work_then_holds_until_the_app_lets_it_go() {
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("tend.sock");
    let listener = UnixListener::bind(&socket).unwrap();
    let (let_go, heard) = tokio::sync::oneshot::channel();
    tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let request = read_request(&mut stream).await;
        let app = request.authorization == Some(format!("Bearer {APP}"));
        if (request.method.as_str(), request.path.as_str(), app) != ("GET", "/v1/update/hold", true) {
            return write_chunked(&mut stream, route(&request)).await;
        }
        stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-type: application/x-ndjson\r\ntransfer-encoding: chunked\r\n\r\n").await.unwrap();
        for line in [r#"{"waiting":{"working":2}}"#, r#"{"waiting":{"working":1}}"#, r#""held""#] {
            stream.write_all(format!("{:x}\r\n{line}\n\r\n", line.len() + 1).as_bytes()).await.unwrap();
        }
        let _hung_up = stream.read(&mut [0u8; 1]).await;
        let_go.send(()).unwrap();
    });
    let mut hold = Client::for_app(&socket, APP).unwrap().update_hold().await.unwrap();

    let mut said = Vec::new();
    for _ in 0..3 {
        said.push(hold.next().await.unwrap().unwrap());
    }
    drop(hold);

    assert_eq!(said, [HoldLine::Waiting { working: 2 }, HoldLine::Waiting { working: 1 }, HoldLine::Held]);
    heard.await.unwrap();
}

#[test]
fn a_credential_that_cannot_ride_in_a_header_is_refused_before_anything_is_sent() {
    let error = Client::for_session("/nonexistent/tend.sock", "5f0c9e1d\n2b3a4876").err().unwrap();

    assert!(matches!(error, ClientError::Request(_)), "{error}");
}
