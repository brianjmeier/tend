#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use futures::StreamExt;
use tend_attach::{AttachFault, MAX_KEYS, Size, attach};
use tend_wire::next::SessionId;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{UnixListener, UnixStream};

const CREDENTIAL: &str = "app-credential";

#[derive(Debug, PartialEq, Eq)]
enum Frame {
    Keys(Vec<u8>),
    Resize(u16, u16),
    Detach,
}

#[derive(Default)]
struct Seen {
    head: String,
    body: String,
    frames: Vec<Frame>,
}

async fn read_head(stream: &mut UnixStream) -> String {
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") && stream.read(&mut byte).await.unwrap() == 1 {
        head.push(byte[0]);
    }
    String::from_utf8(head).unwrap()
}

/// A daemon that answers one attach with `status`; on `101` it shows `screen`, records every frame
/// until detach and then ends the screen.
fn daemon(socket: &Path, status: u16, screen: &'static [u8]) -> Arc<Mutex<Seen>> {
    let seen = Arc::new(Mutex::new(Seen::default()));
    let listener = UnixListener::bind(socket).unwrap();
    let record = seen.clone();
    tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let head = read_head(&mut stream).await;
        let length: usize = head.lines().find_map(|l| l.strip_prefix("content-length: ")).unwrap().trim().parse().unwrap();
        let mut body = vec![0u8; length];
        stream.read_exact(&mut body).await.unwrap();
        *record.lock().unwrap() = Seen { head, body: String::from_utf8(body).unwrap(), frames: Vec::new() };
        if status != 101 {
            let words = "not this one";
            let _ = stream.write_all(format!("HTTP/1.1 {status} No\r\ncontent-length: {}\r\n\r\n{words}", words.len()).as_bytes()).await;
            return;
        }
        stream.write_all(b"HTTP/1.1 101 Switching Protocols\r\nconnection: Upgrade\r\nupgrade: tend-attach\r\n\r\n").await.unwrap();
        stream.write_all(screen).await.unwrap();
        loop {
            let kind = stream.read_u8().await.unwrap();
            let length = stream.read_u32().await.unwrap() as usize;
            let mut payload = vec![0u8; length];
            stream.read_exact(&mut payload).await.unwrap();
            let frame = match kind {
                0 => Frame::Keys(payload),
                1 => Frame::Resize(u16::from_be_bytes([payload[0], payload[1]]), u16::from_be_bytes([payload[2], payload[3]])),
                _ => Frame::Detach,
            };
            let done = frame == Frame::Detach;
            record.lock().unwrap().frames.push(frame);
            if done {
                return;
            }
        }
    });
    seen
}

fn socket(dir: &tempfile::TempDir) -> PathBuf {
    dir.path().join("daemon.sock")
}

fn session() -> SessionId {
    SessionId::parse("session-1").unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn an_attachment_shows_the_screen_and_carries_keys_a_resize_and_the_detach_in_order() {
    let dir = tempfile::tempdir().unwrap();
    let seen = daemon(&socket(&dir), 101, b"$ ");

    let mut attached = attach(&socket(&dir), CREDENTIAL, &session()).await.unwrap();
    let shown = attached.screen.next().await.unwrap();
    attached.keys.send(b"ls\r").await.unwrap();
    attached.keys.resize(Size { cols: 120, rows: 40 }).await.unwrap();
    attached.keys.detach().await.unwrap();

    assert_eq!(&shown[..], b"$ ");
    assert_eq!(attached.screen.next().await, None);
    let seen = seen.lock().unwrap();
    assert!(seen.head.starts_with("POST /v1/sessions/attach HTTP/1.1\r\n"));
    assert!(seen.head.contains(&format!("authorization: Bearer {CREDENTIAL}\r\n")));
    assert_eq!(seen.body, r#"{"session":"session-1"}"#);
    assert_eq!(seen.frames, [Frame::Keys(b"ls\r".to_vec()), Frame::Resize(120, 40), Frame::Detach]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_credential_the_daemon_refuses_is_denied_in_its_words() {
    let dir = tempfile::tempdir().unwrap();
    daemon(&socket(&dir), 401, b"");

    let refused = attach(&socket(&dir), CREDENTIAL, &session()).await.err();

    assert_eq!(refused, Some(AttachFault::Denied("not this one".into())));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_session_with_no_pane_is_gone() {
    let dir = tempfile::tempdir().unwrap();
    daemon(&socket(&dir), 404, b"");

    let refused = attach(&socket(&dir), CREDENTIAL, &session()).await.err();

    assert_eq!(refused, Some(AttachFault::Gone(session())));
}

#[tokio::test(flavor = "multi_thread")]
async fn no_daemon_is_unreachable() {
    let dir = tempfile::tempdir().unwrap();

    let refused = attach(&socket(&dir), CREDENTIAL, &session()).await.err();

    assert!(matches!(refused, Some(AttachFault::Unreachable(_))));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_credential_that_could_smuggle_a_header_is_refused_before_the_daemon_hears_it() {
    let dir = tempfile::tempdir().unwrap();

    let refused = attach(&socket(&dir), "app\r\nx-other: 1", &session()).await.err();

    assert!(matches!(refused, Some(AttachFault::Denied(_))));
}

#[tokio::test(flavor = "multi_thread")]
async fn keys_past_one_frame_and_sizes_out_of_bounds_are_refused_and_never_sent() {
    let dir = tempfile::tempdir().unwrap();
    let seen = daemon(&socket(&dir), 101, b"$ ");
    let mut attached = attach(&socket(&dir), CREDENTIAL, &session()).await.unwrap();

    let too_many = attached.keys.send(&vec![b'x'; MAX_KEYS + 1]).await;
    let too_small = attached.keys.resize(Size { cols: 0, rows: 40 }).await;
    let too_big = attached.keys.resize(Size { cols: 80, rows: 1_001 }).await;
    attached.keys.detach().await.unwrap();
    while attached.screen.next().await.is_some() {}

    assert_eq!(too_many, Err(AttachFault::TooLarge(MAX_KEYS + 1)));
    assert_eq!(too_small, Err(AttachFault::BadSize(Size { cols: 0, rows: 40 })));
    assert_eq!(too_big, Err(AttachFault::BadSize(Size { cols: 80, rows: 1_001 })));
    assert_eq!(seen.lock().unwrap().frames, [Frame::Detach]);
}
