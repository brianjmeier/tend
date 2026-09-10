use std::{
    io::{Cursor, Read, Write},
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Duration,
};

use serde::Serialize;
use tauri::ipc::Channel;

use crate::desktop::uds::BridgeIssue;

const BOARD_STREAM_PATH: &str = "/v1/board/stream";

fn ndjson_request(path: &str) -> Vec<u8> {
    format!(
        "GET {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
    )
    .into_bytes()
}

/// The daemon's shape for a conversation session id, mirrored: opens
/// alphanumeric, then up to 63 more of [A-Za-z0-9_-]. Anything else never
/// reaches the socket.
fn is_conversation_session_id(id: &str) -> bool {
    let mut bytes = id.bytes();
    let Some(first) = bytes.next() else {
        return false;
    };
    id.len() <= 64
        && first.is_ascii_alphanumeric()
        && bytes.all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
}
const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_LINE_BYTES: usize = 1024;
const BODY_CHUNK_BYTES: usize = 8 * 1024;
const STARTUP_CONNECT_RETRY: Duration = Duration::from_millis(50);

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum NativeBoardTransportEvent {
    Chunk { bytes: Vec<u8> },
    Closed,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum StreamFailure {
    Bridge,
    Cancelled,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum BodyFraming {
    Chunked,
    ContentLength(u64),
    UntilEof,
}

fn read_some<R: Read>(
    reader: &mut R,
    buffer: &mut [u8],
    cancelled: &impl Fn() -> bool,
) -> Result<usize, StreamFailure> {
    loop {
        if cancelled() {
            return Err(StreamFailure::Cancelled);
        }
        match reader.read(buffer) {
            Ok(read) => return Ok(read),
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                if cancelled() {
                    return Err(StreamFailure::Cancelled);
                }
            }
            Err(_) => return Err(StreamFailure::Bridge),
        }
    }
}

fn read_exact_bounded<R: Read>(
    reader: &mut R,
    buffer: &mut [u8],
    cancelled: &impl Fn() -> bool,
) -> Result<(), StreamFailure> {
    let mut offset = 0;
    while offset < buffer.len() {
        let read = read_some(reader, &mut buffer[offset..], cancelled)?;
        if read == 0 {
            return Err(StreamFailure::Bridge);
        }
        offset += read;
    }
    Ok(())
}

fn response_head<R: Read>(
    reader: &mut R,
    cancelled: &impl Fn() -> bool,
) -> Result<(BodyFraming, Vec<u8>), StreamFailure> {
    let mut received = Vec::with_capacity(4096);
    let mut scratch = [0_u8; 4096];
    let body_start = loop {
        if let Some(index) = received.windows(4).position(|window| window == b"\r\n\r\n") {
            break index + 4;
        }
        if received.len() >= MAX_HEADER_BYTES {
            return Err(StreamFailure::Bridge);
        }
        let allowed = (MAX_HEADER_BYTES + 1 - received.len()).min(scratch.len());
        let read = read_some(reader, &mut scratch[..allowed], cancelled)?;
        if read == 0 {
            return Err(StreamFailure::Bridge);
        }
        received.extend_from_slice(&scratch[..read]);
        if received.len() > MAX_HEADER_BYTES {
            return Err(StreamFailure::Bridge);
        }
    };

    let headers =
        std::str::from_utf8(&received[..body_start]).map_err(|_| StreamFailure::Bridge)?;
    let mut lines = headers.split("\r\n");
    let mut status = lines
        .next()
        .ok_or(StreamFailure::Bridge)?
        .split_whitespace();
    if status.next() != Some("HTTP/1.1") || status.next() != Some("200") {
        return Err(StreamFailure::Bridge);
    }

    let mut content_type: Option<&str> = None;
    let mut transfer_encoding: Option<&str> = None;
    let mut content_length: Option<u64> = None;
    for line in lines.filter(|line| !line.is_empty()) {
        let (name, value) = line.split_once(':').ok_or(StreamFailure::Bridge)?;
        let value = value.trim();
        if name.eq_ignore_ascii_case("content-type") {
            if content_type.replace(value).is_some() {
                return Err(StreamFailure::Bridge);
            }
        } else if name.eq_ignore_ascii_case("transfer-encoding") {
            if transfer_encoding.replace(value).is_some() {
                return Err(StreamFailure::Bridge);
            }
        } else if name.eq_ignore_ascii_case("content-length") {
            if content_length.is_some() {
                return Err(StreamFailure::Bridge);
            }
            content_length = Some(value.parse().map_err(|_| StreamFailure::Bridge)?);
        }
    }
    let media_type = content_type
        .and_then(|value| value.split(';').next())
        .map(str::trim);
    if media_type != Some("application/x-ndjson") {
        return Err(StreamFailure::Bridge);
    }
    let framing = match (transfer_encoding, content_length) {
        (Some(encoding), None) if encoding.eq_ignore_ascii_case("chunked") => BodyFraming::Chunked,
        (None, Some(length)) => BodyFraming::ContentLength(length),
        (None, None) => BodyFraming::UntilEof,
        _ => return Err(StreamFailure::Bridge),
    };
    Ok((framing, received[body_start..].to_vec()))
}

fn read_line<R: Read>(
    reader: &mut R,
    cancelled: &impl Fn() -> bool,
) -> Result<Vec<u8>, StreamFailure> {
    let mut line = Vec::new();
    let mut byte = [0_u8; 1];
    loop {
        if line.len() >= MAX_LINE_BYTES {
            return Err(StreamFailure::Bridge);
        }
        if read_some(reader, &mut byte, cancelled)? == 0 {
            return Err(StreamFailure::Bridge);
        }
        line.push(byte[0]);
        if line.ends_with(b"\r\n") {
            line.truncate(line.len() - 2);
            return Ok(line);
        }
    }
}

fn send_body<R: Read>(
    reader: &mut R,
    mut remaining: Option<u64>,
    send: &mut impl FnMut(NativeBoardTransportEvent) -> Result<(), ()>,
    cancelled: &impl Fn() -> bool,
) -> Result<(), StreamFailure> {
    let mut buffer = [0_u8; BODY_CHUNK_BYTES];
    loop {
        let limit = remaining
            .map(|bytes| bytes.min(buffer.len() as u64) as usize)
            .unwrap_or(buffer.len());
        if limit == 0 {
            return Ok(());
        }
        let read = read_some(reader, &mut buffer[..limit], cancelled)?;
        if read == 0 {
            return if remaining.is_none() {
                Ok(())
            } else {
                Err(StreamFailure::Bridge)
            };
        }
        send(NativeBoardTransportEvent::Chunk {
            bytes: buffer[..read].to_vec(),
        })
        .map_err(|_| StreamFailure::Bridge)?;
        if let Some(bytes) = &mut remaining {
            *bytes -= read as u64;
        }
    }
}

fn send_chunked<R: Read>(
    reader: &mut R,
    send: &mut impl FnMut(NativeBoardTransportEvent) -> Result<(), ()>,
    cancelled: &impl Fn() -> bool,
) -> Result<(), StreamFailure> {
    loop {
        let size_line = read_line(reader, cancelled)?;
        let size = std::str::from_utf8(&size_line)
            .map_err(|_| StreamFailure::Bridge)?
            .split(';')
            .next()
            .and_then(|value| u64::from_str_radix(value, 16).ok())
            .ok_or(StreamFailure::Bridge)?;
        if size == 0 {
            let mut trailer_bytes = 0;
            loop {
                let trailer = read_line(reader, cancelled)?;
                trailer_bytes += trailer.len() + 2;
                if trailer_bytes > MAX_HEADER_BYTES {
                    return Err(StreamFailure::Bridge);
                }
                if trailer.is_empty() {
                    return Ok(());
                }
            }
        }
        send_body(reader, Some(size), send, cancelled)?;
        let mut terminator = [0_u8; 2];
        read_exact_bounded(reader, &mut terminator, cancelled)?;
        if terminator != *b"\r\n" {
            return Err(StreamFailure::Bridge);
        }
    }
}

fn forward_response<R: Read>(
    reader: &mut R,
    send: &mut impl FnMut(NativeBoardTransportEvent) -> Result<(), ()>,
    cancelled: &impl Fn() -> bool,
) -> Result<(), StreamFailure> {
    let (framing, prefix) = response_head(reader, cancelled)?;
    let mut body = Cursor::new(prefix).chain(reader);
    match framing {
        BodyFraming::Chunked => send_chunked(&mut body, send, cancelled)?,
        BodyFraming::ContentLength(length) => send_body(&mut body, Some(length), send, cancelled)?,
        BodyFraming::UntilEof => send_body(&mut body, None, send, cancelled)?,
    }
    send(NativeBoardTransportEvent::Closed).map_err(|_| StreamFailure::Bridge)
}

fn stream_ndjson(
    socket_path: &Path,
    request_path: &str,
    channel: Channel<NativeBoardTransportEvent>,
    shutdown: Arc<AtomicBool>,
) -> Result<(), BridgeIssue> {
    #[cfg(unix)]
    {
        use std::os::unix::net::UnixStream;

        let mut stream = loop {
            if shutdown.load(Ordering::Acquire) {
                return Ok(());
            }
            match UnixStream::connect(socket_path) {
                Ok(stream) => break stream,
                Err(_) if crate::desktop::daemon::daemon_lock_is_live(socket_path) => {
                    thread::sleep(STARTUP_CONNECT_RETRY);
                }
                Err(_) => return Err(BridgeIssue::unavailable()),
            }
        };
        stream
            .set_write_timeout(Some(Duration::from_secs(5)))
            .and_then(|()| stream.set_read_timeout(Some(Duration::from_millis(500))))
            .map_err(|_| BridgeIssue::unavailable())?;
        stream
            .write_all(&ndjson_request(request_path))
            .map_err(|_| BridgeIssue::unavailable())?;
        let started = std::time::Instant::now();
        let mut received_bytes = 0_u64;
        let outcome = forward_response(
            &mut stream,
            &mut |event| {
                if let NativeBoardTransportEvent::Chunk { ref bytes } = event {
                    received_bytes = received_bytes.saturating_add(bytes.len() as u64);
                }
                channel.send(event).map_err(|_| ())
            },
            &|| shutdown.load(Ordering::Acquire),
        );
        // Deliberately omit socket paths, session IDs and payloads. A quiet EOF
        // and a bridge failure used to collapse into the same retry banner.
        if !matches!(&outcome, Err(StreamFailure::Cancelled)) {
            eprintln!(
                "[tend connection] transport=uds stream={} outcome={} elapsed_ms={} received_bytes={}",
                if request_path == BOARD_STREAM_PATH { "board" } else { "chat" },
                if outcome.is_ok() { "closed" } else { "transport-error" },
                started.elapsed().as_millis(),
                received_bytes,
            );
        }
        match outcome {
            Ok(()) | Err(StreamFailure::Cancelled) => Ok(()),
            Err(StreamFailure::Bridge) => Err(BridgeIssue::unavailable()),
        }
    }
    #[cfg(not(unix))]
    {
        let _ = (socket_path, request_path, channel, shutdown);
        Err(BridgeIssue::unavailable())
    }
}

pub fn stream_board(
    socket_path: &Path,
    channel: Channel<NativeBoardTransportEvent>,
    shutdown: Arc<AtomicBool>,
) -> Result<(), BridgeIssue> {
    stream_ndjson(socket_path, BOARD_STREAM_PATH, channel, shutdown)
}

/// One conversation's stream (chat-surface S5): the same NDJSON forwarding
/// as the board, on the session's route. The id is validated here so the
/// renderer can never smuggle path bytes into the request line.
pub fn stream_conversation(
    socket_path: &Path,
    session_id: &str,
    channel: Channel<NativeBoardTransportEvent>,
    shutdown: Arc<AtomicBool>,
) -> Result<(), BridgeIssue> {
    if !is_conversation_session_id(session_id) {
        return Err(BridgeIssue::invalid_request());
    }
    stream_ndjson(
        socket_path,
        &format!("/v1/sessions/{session_id}/conversation/stream"),
        channel,
        shutdown,
    )
}

#[cfg(test)]
mod tests {
    #![allow(clippy::let_underscore_must_use, reason = "fixture cleanup, reaping and channel sends in tests are best effort")]
    use std::{
        io::{Cursor, Read, Write},
        os::unix::net::UnixListener,
        sync::{Arc, atomic::AtomicBool, mpsc},
        thread,
        time::Duration,
    };

    use serde_json::json;
    use tauri::ipc::Channel;

    use super::{
        BODY_CHUNK_BYTES, NativeBoardTransportEvent, StreamFailure, forward_response, stream_board,
    };

    #[test]
    fn a_live_early_lock_keeps_the_board_bridge_waiting_for_startup() {
        let directory =
            std::env::temp_dir().join(format!("tend-native-board-startup-{}", std::process::id(),));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).expect("create startup fixture");
        let socket_path = directory.join("tend.sock");
        let lock_path = directory.join("tend.sock.lock");
        std::fs::write(
            &lock_path,
            format!(
                r#"{{"version":1,"pid":{},"uid":{}}}"#,
                std::process::id(),
                crate::desktop::daemon::current_uid(),
            ),
        )
        .expect("write early daemon lock");

        let (events_tx, events_rx) = mpsc::channel();
        let bridge_socket = socket_path.clone();
        let bridge = thread::spawn(move || {
            stream_board(
                &bridge_socket,
                Channel::new(move |event| {
                    let _ = events_tx.send(event);
                    Ok(())
                }),
                Arc::new(AtomicBool::new(false)),
            )
        });

        thread::sleep(Duration::from_millis(100));
        assert!(!bridge.is_finished(), "the live starter was abandoned");
        let listener = UnixListener::bind(&socket_path).expect("bind delayed socket");
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept delayed bridge");
            let mut request = [0_u8; 1024];
            let _ = stream.read(&mut request).expect("read board request");
            stream
                .write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Type: application/x-ndjson\r\nContent-Length: 6\r\n\r\n{\"a\"}\n",
                )
                .expect("write board response");
        });

        assert_eq!(bridge.join().expect("join board bridge"), Ok(()));
        server.join().expect("join delayed server");
        assert_eq!(events_rx.into_iter().count(), 2);
        std::fs::remove_dir_all(directory).expect("remove startup fixture");
    }

    #[test]
    fn cancelling_a_board_bridge_releases_a_live_startup_wait() {
        let directory = std::env::temp_dir().join(format!(
            "tend-native-board-startup-cancel-{}",
            std::process::id(),
        ));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).expect("create cancellation fixture");
        let socket_path = directory.join("tend.sock");
        std::fs::write(
            directory.join("tend.sock.lock"),
            format!(
                r#"{{"version":1,"pid":{},"uid":{}}}"#,
                std::process::id(),
                crate::desktop::daemon::current_uid(),
            ),
        )
        .expect("write early daemon lock");
        let cancellation = Arc::new(AtomicBool::new(false));
        let bridge_cancellation = cancellation.clone();
        let bridge = thread::spawn(move || {
            stream_board(&socket_path, Channel::new(|_| Ok(())), bridge_cancellation)
        });

        thread::sleep(Duration::from_millis(100));
        assert!(!bridge.is_finished(), "the live starter was abandoned");
        cancellation.store(true, std::sync::atomic::Ordering::Release);
        assert_eq!(bridge.join().expect("join cancelled bridge"), Ok(()));
        std::fs::remove_dir_all(directory).expect("remove cancellation fixture");
    }

    #[test]
    fn chunked_ndjson_is_forwarded_as_bytes_then_closed() {
        let mut response = Cursor::new(
            b"HTTP/1.1 200 OK\r\nContent-Type: application/x-ndjson\r\nTransfer-Encoding: chunked\r\n\r\n6\r\n{\"a\"}\n\r\n0\r\n\r\n",
        );
        let mut events = Vec::new();

        assert_eq!(
            forward_response(
                &mut response,
                &mut |event| {
                    events.push(event);
                    Ok(())
                },
                &|| false
            ),
            Ok(()),
        );
        assert_eq!(
            events,
            vec![
                NativeBoardTransportEvent::Chunk {
                    bytes: b"{\"a\"}\n".to_vec(),
                },
                NativeBoardTransportEvent::Closed,
            ],
        );
        assert_eq!(
            serde_json::to_value(&events[0]).expect("serialize chunk"),
            json!({ "kind": "chunk", "bytes": [123, 34, 97, 34, 125, 10] }),
        );
        assert_eq!(
            serde_json::to_value(&events[1]).expect("serialize close"),
            json!({ "kind": "closed" }),
        );
    }

    #[test]
    fn invalid_status_or_content_type_is_rejected_without_payload_events() {
        for response in [
            b"HTTP/1.1 503 Service Unavailable\r\nContent-Type: application/x-ndjson\r\n\r\n"
                .as_slice(),
            b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n".as_slice(),
        ] {
            let mut events = Vec::new();
            assert_eq!(
                forward_response(
                    &mut Cursor::new(response),
                    &mut |event| {
                        events.push(event);
                        Ok(())
                    },
                    &|| false
                ),
                Err(StreamFailure::Bridge),
            );
            assert!(events.is_empty());
        }
    }

    #[test]
    fn forwarding_is_bounded_and_stops_on_receiver_failure() {
        let payload = vec![b'x'; BODY_CHUNK_BYTES * 3];
        let mut response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/x-ndjson\r\nContent-Length: {}\r\n\r\n",
            payload.len(),
        )
        .into_bytes();
        response.extend_from_slice(&payload);
        let mut delivered = Vec::new();

        let outcome = forward_response(
            &mut Cursor::new(response),
            &mut |event| match event {
                NativeBoardTransportEvent::Chunk { bytes } if delivered.is_empty() => {
                    delivered.push(bytes);
                    Ok(())
                }
                _ => Err(()),
            },
            &|| false,
        );

        assert_eq!(outcome, Err(StreamFailure::Bridge));
        assert_eq!(delivered.len(), 1);
        assert!(delivered[0].len() <= BODY_CHUNK_BYTES);
    }

    #[test]
    fn cancellation_stops_without_reporting_a_clean_close() {
        let mut response =
            Cursor::new(b"HTTP/1.1 200 OK\r\nContent-Type: application/x-ndjson\r\n\r\n{\"a\"}\n");
        let mut events = Vec::new();

        assert_eq!(
            forward_response(
                &mut response,
                &mut |event| {
                    events.push(event);
                    Ok(())
                },
                &|| true
            ),
            Err(StreamFailure::Cancelled),
        );
        assert!(events.is_empty());
    }

    #[test]
    fn uds_failures_return_only_the_safe_bridge_issue() {
        let missing = std::env::temp_dir().join(format!(
            "tend-native-missing-board-{}.sock",
            std::process::id(),
        ));
        let channel = Channel::new(|_| Ok(()));

        let issue = stream_board(&missing, channel, Arc::new(AtomicBool::new(false)))
            .expect_err("missing socket must fail");

        assert_eq!(issue.code, "bridge-unavailable");
        assert_eq!(issue.message, "The Tend daemon bridge is unavailable.");
        assert!(!issue.message.contains(missing.to_string_lossy().as_ref()));
    }
}
