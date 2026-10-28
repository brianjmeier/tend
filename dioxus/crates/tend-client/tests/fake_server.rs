use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use tend_client::{Client, ClientError};
use tend_wire::transcript::{TranscriptRead, TranscriptRequest};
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
    body: Vec<u8>,
}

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
    while bytes.len() < head_end + length {
        let read = stream.read(&mut buffer).await.unwrap();
        bytes.extend_from_slice(&buffer[..read]);
    }
    Seen { method, path, body: bytes[head_end..head_end + length].to_vec() }
}

async fn write_chunked(stream: &mut UnixStream, reply: Reply) {
    let head = format!(
        "HTTP/1.1 {} X\r\ncontent-type: {}\r\ntransfer-encoding: chunked\r\n\r\n",
        reply.status, reply.content_type
    );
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
    match (seen.method.as_str(), seen.path.as_str()) {
        ("GET", "/v1/health") => json(
            200,
            br#"{"protocolVersion":1,"daemonInstanceId":"d1","buildId":"0.0.1-fake","status":"ready"}"#.to_vec(),
        ),
        ("GET", "/v1/board/stream") => {
            Reply { status: 200, content_type: "application/x-ndjson", body: fixture("board-stream.ndjson") }
        }
        ("POST", "/v1/rpc/sessions.transcript") => json(200, fixture("transcript-answer.json")),
        ("POST", "/v1/rpc/sessions.spawn") => json(400, br#"{"error":{"message":"no such station","code":"invalid-input"}}"#.to_vec()),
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
    assert_eq!(board.build_id(), Some("0.0.1-fixture"));
    let latest = board.next().await.unwrap().unwrap();
    assert_eq!(latest.revision, 9);
    assert_eq!(latest.stations[0].sessions.len(), 400);
    assert!(board.next().await.unwrap().is_none());
    assert_eq!(board.latest().map(|snapshot| snapshot.revision), Some(9));
}

#[tokio::test]
async fn transcript_posts_the_read_and_decodes_the_answer() {
    let daemon = fake_daemon();
    let request = TranscriptRequest { id: "s1".into(), read: TranscriptRead::Older { cursor: "cursor-3".into() } };
    let transcript = Client::new(&daemon.socket).transcript(&request).await.unwrap();
    assert_eq!(transcript.items.len(), 5);
    let seen = daemon.seen.lock().unwrap().clone();
    let body: serde_json::Value = serde_json::from_slice(&seen[0].body).unwrap();
    assert_eq!(body, serde_json::json!({"id": "s1", "read": "older", "cursor": "cursor-3"}));
}

#[tokio::test]
async fn rpc_refusals_carry_the_daemon_message_and_code() {
    let daemon = fake_daemon();
    let error = Client::new(&daemon.socket)
        .rpc::<_, serde_json::Value>("sessions.spawn", &serde_json::json!({"stationId": "nope"}))
        .await
        .unwrap_err();
    assert!(
        matches!(&error, ClientError::Refused { code: Some(code), message } if code == "invalid-input" && message == "no such station"),
        "{error}"
    );
}

#[tokio::test]
async fn a_missing_socket_is_an_io_error_not_a_fallback() {
    let dir = tempfile::tempdir().unwrap();
    let error = Client::new(dir.path().join("absent.sock")).health().await.unwrap_err();
    assert!(matches!(error, ClientError::Io(_)), "{error}");
}
