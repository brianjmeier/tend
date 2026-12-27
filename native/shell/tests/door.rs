#![allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use std::{
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use tend_window::door::{self, Called, Door, Ended, Pool, Route};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{UnixListener, UnixStream},
    sync::oneshot,
};

#[derive(Clone)]
enum Reply {
    Whole { status: u16, body: &'static str },
    Pieces { pieces: Vec<&'static [u8]>, then: Then },
}

#[derive(Clone, Copy, Eq, PartialEq)]
enum Then {
    Close,
    Hold,
}

struct Served {
    _scratch: tempfile::TempDir,
    door: Door,
    asked: Arc<Mutex<Vec<String>>>,
    hung_up: Arc<AtomicBool>,
}

impl Served {
    fn asked(&self) -> Vec<String> {
        self.asked.lock().map(|asked| asked.clone()).unwrap_or_default()
    }

    fn credential(&self, text: &str) {
        std::fs::write(&self.door.credential, text).expect("the credential is written");
    }
}

async fn read_request(stream: &mut UnixStream) -> Option<String> {
    let mut held = Vec::new();
    let mut buffer = [0_u8; 4096];
    loop {
        if let Some(end) = held.windows(4).position(|window| window == b"\r\n\r\n") {
            let head = String::from_utf8_lossy(&held[..end]).to_ascii_lowercase();
            let length = head
                .lines()
                .find_map(|line| line.strip_prefix("content-length:"))
                .and_then(|value| value.trim().parse::<usize>().ok())
                .unwrap_or(0);
            if held.len() >= end + 4 + length {
                return Some(String::from_utf8_lossy(&held).into_owned());
            }
        }
        let read = stream.read(&mut buffer).await.ok()?;
        if read == 0 {
            return None;
        }
        held.extend_from_slice(&buffer[..read]);
    }
}

async fn answer(stream: &mut UnixStream, reply: Reply, hung_up: &AtomicBool) {
    match reply {
        Reply::Whole { status, body } => {
            let text = format!("HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\n\r\n{body}", body.len());
            drop(stream.write_all(text.as_bytes()).await);
        }
        Reply::Pieces { pieces, then } => {
            drop(stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-type: application/x-ndjson\r\ntransfer-encoding: chunked\r\n\r\n").await);
            for piece in pieces {
                drop(stream.write_all(format!("{:x}\r\n", piece.len()).as_bytes()).await);
                drop(stream.write_all(piece).await);
                drop(stream.write_all(b"\r\n").await);
                drop(stream.flush().await);
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            if then == Then::Close {
                drop(stream.write_all(b"0\r\n\r\n").await);
                return;
            }
            let mut buffer = [0_u8; 64];
            while matches!(stream.read(&mut buffer).await, Ok(read) if read > 0) {}
            hung_up.store(true, Ordering::SeqCst);
        }
    }
}

fn served(reply: Reply) -> Served {
    let scratch = tempfile::Builder::new().prefix("tg").tempdir_in("/tmp").expect("a scratch folder");
    let socket = scratch.path().join("daemon.sock");
    let credential = scratch.path().join("credential");
    std::fs::write(&credential, "first\n").expect("the credential is written");
    let listener = UnixListener::bind(&socket).expect("the door listens");
    let asked = Arc::new(Mutex::new(Vec::new()));
    let hung_up = Arc::new(AtomicBool::new(false));
    let (keep_asked, keep_hung_up) = (Arc::clone(&asked), Arc::clone(&hung_up));
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let (asked, hung_up, reply) = (Arc::clone(&keep_asked), Arc::clone(&keep_hung_up), reply.clone());
            tokio::spawn(async move {
                let Some(request) = read_request(&mut stream).await else {
                    return;
                };
                if let Ok(mut held) = asked.lock() {
                    held.push(request);
                }
                answer(&mut stream, reply, &hung_up).await;
            });
        }
    });
    Served { door: Door { socket, credential }, asked, hung_up, _scratch: scratch }
}

async fn followed(door: &Door, route: Route, bound: usize, pieces: Option<oneshot::Receiver<()>>) -> (Vec<String>, Ended) {
    let mut seen = Vec::new();
    let stop = async {
        match pieces {
            Some(stopping) => drop(stopping.await),
            None => std::future::pending::<()>().await,
        }
    };
    let ended = door::stream(door, route, bound, stop, |line| {
        seen.push(line);
        true
    })
    .await;
    (seen, ended)
}

#[tokio::test]
async fn a_call_carries_the_bearer_and_the_body_and_answers_the_status_and_the_body() {
    let served = served(Reply::Whole { status: 404, body: r#"{"error":{"kind":"unknown","why":"no"}}"# });
    let called = door::call(&served.door, "tendies.start", r#"{"name":"moss"}"#.to_owned()).await;
    assert_eq!(called, Called::Answered { status: 404, body: r#"{"error":{"kind":"unknown","why":"no"}}"#.to_owned() });
    let asked = served.asked();
    assert_eq!(asked.len(), 1);
    assert!(asked[0].starts_with("POST /v1/rpc/tendies.start HTTP/1.1\r\n"), "{}", asked[0]);
    assert!(asked[0].contains("authorization: Bearer first\r\n"), "{}", asked[0]);
    assert!(asked[0].contains("content-type: application/json\r\n"), "{}", asked[0]);
    assert!(asked[0].ends_with("\r\n\r\n{\"name\":\"moss\"}"), "{}", asked[0]);
}

#[tokio::test]
async fn the_credential_is_read_again_for_every_call() {
    let served = served(Reply::Whole { status: 200, body: "[]" });
    drop(door::call(&served.door, "tendies.list", "{}".to_owned()).await);
    served.credential("second\n");
    drop(door::call(&served.door, "tendies.list", "{}".to_owned()).await);
    let bearers: Vec<bool> = served.asked().iter().map(|asked| asked.contains("Bearer second")).collect();
    assert_eq!(bearers, vec![false, true]);
}

#[tokio::test]
async fn a_missing_or_empty_credential_or_a_missing_socket_is_unreachable_and_nothing_is_sent() {
    let served = served(Reply::Whole { status: 200, body: "[]" });
    std::fs::remove_file(&served.door.credential).expect("the credential is removed");
    assert_eq!(door::call(&served.door, "tendies.list", "{}".to_owned()).await, Called::Unreachable);
    assert_eq!(followed(&served.door, Route::Data, 1024, None).await, (vec![], Ended::Unreachable));
    served.credential(" \n");
    assert_eq!(door::call(&served.door, "tendies.list", "{}".to_owned()).await, Called::Unreachable);
    assert_eq!(followed(&served.door, Route::Data, 1024, None).await, (vec![], Ended::Unreachable));
    served.credential("first\n");
    let nowhere = Door { socket: PathBuf::from("/tmp/tg-nothing-listens-here.sock"), credential: served.door.credential.clone() };
    assert_eq!(door::call(&nowhere, "tendies.list", "{}".to_owned()).await, Called::Unreachable);
    assert_eq!(followed(&nowhere, Route::Data, 1024, None).await, (vec![], Ended::Unreachable));
    assert_eq!(served.asked(), Vec::<String>::new());
}

#[tokio::test]
async fn a_name_with_a_slash_a_stray_dot_or_a_space_is_refused_in_words_and_nothing_is_sent() {
    let served = served(Reply::Whole { status: 200, body: "[]" });
    for name in ["tendies/start", "../health", "tendies.", ".start", "tendies..start", "tendies start", "", "tendies.start?x=1"] {
        let called = door::call(&served.door, name, "{}".to_owned()).await;
        assert_eq!(called, Called::Refused { why: door::name_refusal(name) });
    }
    assert!(door::name_refusal("a b").contains("nothing was sent to the daemon"));
    assert_eq!(served.asked(), Vec::<String>::new());
    assert!(matches!(door::call(&served.door, "tendies.start", "{}".to_owned()).await, Called::Answered { .. }));
}

#[tokio::test]
async fn a_stream_hands_on_whole_lines_when_one_is_split_across_reads_and_when_two_come_in_one() {
    let served = served(Reply::Pieces { pieces: vec![br#"{"sequence":0,"#, b"\"data\":1}\n{\"sequence\":1}\n\n{\"seq", b"uence\":2}\n"], then: Then::Close });
    let (seen, ended) = followed(&served.door, Route::Data, 1024, None).await;
    assert_eq!(seen, vec![r#"{"sequence":0,"data":1}"#, r#"{"sequence":1}"#, r#"{"sequence":2}"#]);
    assert_eq!(ended, Ended::Closed);
    assert!(served.asked()[0].starts_with("GET /v1/data/stream HTTP/1.1\r\n"));
    assert!(served.asked()[0].contains("authorization: Bearer first\r\n"));
}

#[tokio::test]
async fn the_bound_counts_bytes_per_line_and_only_complete_nonblank_lines_are_delivered() {
    let served = served(Reply::Pieces { pieces: vec![b"abcd\n\n \r\n\xf0", b"\x9f\x8c", b"\xb1", b"\n\xff\r\ntail"], then: Then::Close });
    let (seen, ended) = followed(&served.door, Route::Data, 4, None).await;
    assert_eq!(seen, ["abcd", "🌱", "\u{fffd}\r"]);
    assert_eq!(ended, Ended::Closed);
}

#[tokio::test]
async fn a_split_line_one_byte_over_the_bound_stops_before_the_next_line() {
    let served = served(Reply::Pieces { pieces: vec![b"ok\nab", b"cde\nnext\n"], then: Then::Close });
    assert_eq!(followed(&served.door, Route::Data, 4, None).await, (vec!["ok".to_owned()], Ended::TooLong { bound: 4 }));
}

#[tokio::test]
async fn a_reader_can_stop_before_an_overlong_line_in_the_same_response() {
    let served = served(Reply::Whole { status: 200, body: "one\ntwo\nmore\n" });
    let mut seen = Vec::new();
    let ended = door::stream(&served.door, Route::Data, 3, std::future::pending(), |line| {
        seen.push(line);
        false
    })
    .await;
    assert_eq!(seen, ["one"]);
    assert_eq!(ended, Ended::Stopped);
}

#[tokio::test]
async fn a_line_over_the_bound_ends_the_stream_and_says_the_bound() {
    let served = served(Reply::Pieces { pieces: vec![b"{\"short\":1}\n", b"{\"a line far longer than sixteen bytes\":1}\n"], then: Then::Close });
    assert_eq!(followed(&served.door, Route::Data, 16, None).await, (vec![r#"{"short":1}"#.to_owned()], Ended::TooLong { bound: 16 }));
    let unended = served_without_newline().await;
    assert_eq!(unended, Ended::TooLong { bound: 16 });
}

async fn served_without_newline() -> Ended {
    let served = served(Reply::Pieces { pieces: vec![b"{\"no end in sight", b" and still going\""], then: Then::Hold });
    let held = tokio::time::timeout(Duration::from_secs(5), followed(&served.door, Route::Data, 16, None)).await;
    held.expect("a line that never ends is cut at the bound, not read for ever").1
}

#[tokio::test]
async fn a_refused_stream_says_its_status_and_body() {
    let served = served(Reply::Whole { status: 401, body: r#"{"error":{"kind":"unauthorized","why":"no credential"}}"# });
    let (seen, ended) = followed(&served.door, Route::Data, 1024, None).await;
    assert!(seen.is_empty());
    assert_eq!(ended, Ended::Refused { status: 401, body: r#"{"error":{"kind":"unauthorized","why":"no credential"}}"#.to_owned() });
}

#[tokio::test]
async fn a_tendys_line_of_changes_posts_its_ask() {
    let served = served(Reply::Pieces { pieces: vec![b"{\"kind\":\"stand\"}\n"], then: Then::Close });
    let (seen, ended) = followed(&served.door, Route::Live { ask: r#"{"tendy":"t-moss","since":null}"#.to_owned() }, 1024, None).await;
    assert_eq!((seen, ended), (vec![r#"{"kind":"stand"}"#.to_owned()], Ended::Closed));
    let asked = &served.asked()[0];
    assert!(asked.starts_with("POST /v1/live HTTP/1.1\r\n"), "{asked}");
    assert!(asked.ends_with(r#"{"tendy":"t-moss","since":null}"#), "{asked}");
}

async fn hung_up_within(flag: &AtomicBool, wait: Duration) -> bool {
    let deadline = tokio::time::Instant::now() + wait;
    while !flag.load(Ordering::SeqCst) && tokio::time::Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    flag.load(Ordering::SeqCst)
}

#[tokio::test]
async fn a_stopped_stream_closes_its_socket_at_the_daemon() {
    let served = served(Reply::Pieces { pieces: vec![b"{\"first\":1}\n"], then: Then::Hold });
    let (stop, stopping) = oneshot::channel();
    let door = served.door.clone();
    let following = tokio::spawn(async move { followed(&door, Route::Data, 1024, Some(stopping)).await });
    tokio::time::sleep(Duration::from_millis(150)).await;
    assert!(!served.hung_up.load(Ordering::SeqCst));
    assert!(stop.send(()).is_ok());
    let (seen, ended) = following.await.expect("the stream ends");
    assert_eq!((seen, ended), (vec![r#"{"first":1}"#.to_owned()], Ended::Stopped));
    assert!(hung_up_within(&served.hung_up, Duration::from_secs(2)).await, "the daemon's side of the stream stayed open");
}

#[tokio::test]
async fn a_stream_whose_reader_no_longer_takes_lines_is_closed_at_the_daemon() {
    let served = served(Reply::Pieces { pieces: vec![b"{\"first\":1}\n", b"{\"second\":2}\n"], then: Then::Hold });
    let ended = door::stream(&served.door, Route::Data, 1024, std::future::pending::<()>(), |_| false).await;
    assert_eq!(ended, Ended::Stopped);
    assert!(hung_up_within(&served.hung_up, Duration::from_secs(2)).await, "the daemon's side of the stream stayed open");
}

#[tokio::test]
async fn a_terminals_stream_posts_its_lease_to_terminals_stream() {
    let served = served(Reply::Pieces { pieces: vec![b"{\"kind\":\"output\",\"chunks\":[\"aGk=\"]}\n"], then: Then::Close });
    let (seen, ended) = followed(&served.door, Route::Terminal { ask: r#"{"tendy":"t-moss","lease":"lease-1"}"#.to_owned() }, 1024, None).await;
    assert_eq!((seen, ended), (vec![r#"{"kind":"output","chunks":["aGk="]}"#.to_owned()], Ended::Closed));
    let asked = &served.asked()[0];
    assert!(asked.starts_with("POST /v1/terminals/stream HTTP/1.1\r\n"), "{asked}");
    assert!(asked.ends_with(r#"{"tendy":"t-moss","lease":"lease-1"}"#), "{asked}");
}

#[tokio::test]
async fn a_pool_reuses_one_socket_across_calls_and_recovers_after_credential_rotation() {
    let scratch = tempfile::Builder::new().prefix("tp").tempdir_in("/tmp").expect("a scratch folder");
    let socket = scratch.path().join("daemon.sock");
    let credential = scratch.path().join("credential");
    std::fs::write(&credential, "first\n").expect("the credential is written");
    let listener = UnixListener::bind(&socket).expect("the door listens");
    let accepts = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let expected = Arc::new(Mutex::new("Bearer first".to_owned()));
    let (keep_accepts, keep_expected) = (Arc::clone(&accepts), Arc::clone(&expected));
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            keep_accepts.fetch_add(1, Ordering::SeqCst);
            let expected = Arc::clone(&keep_expected);
            tokio::spawn(async move {
                while let Some(req) = read_request(&mut stream).await {
                    let want = expected.lock().map(|held| held.clone()).unwrap_or_default();
                    let (status, body) = if req.contains(&format!("authorization: {want}\r\n")) { (200, "ok") } else { (401, "nope") };
                    let text = format!("HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\n\r\n{body}", body.len());
                    if stream.write_all(text.as_bytes()).await.is_err() {
                        break;
                    }
                }
            });
        }
    });
    let pool = Pool::new(Door { socket, credential: credential.clone() });
    assert_eq!(pool.call("terminals.write", "{}".to_owned()).await, Called::Answered { status: 200, body: "ok".to_owned() });
    assert_eq!(pool.call("terminals.write", "{}".to_owned()).await, Called::Answered { status: 200, body: "ok".to_owned() });
    assert_eq!(accepts.load(Ordering::SeqCst), 1);

    std::fs::write(&credential, "second\n").expect("the rotated credential is written");
    if let Ok(mut held) = expected.lock() {
        *held = "Bearer second".to_owned();
    }
    assert_eq!(pool.call("terminals.write", "{}".to_owned()).await, Called::Answered { status: 200, body: "ok".to_owned() });
    assert_eq!(accepts.load(Ordering::SeqCst), 2);
}
