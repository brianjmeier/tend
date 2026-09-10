//! A sealed line: one WebSocket to a pipe door — the relay's
//! `wss://…/h/<id>/pipe`, or the Mac's own `ws://…/pipe` — with the seal on
//! it, and on the seal `request`: the relay's request vocabulary
//! (`req` / `res` / chunk / `end` / `abort`), answered as a head and a
//! stream of body chunks. The native port of `tend/apps/daemon/src/phone/seal-client.ts`.
//!
//! One task reads the socket and opens frames in order; one task seals
//! and writes in order — the seal counts, so neither side may reorder.
//! When the socket ends, every answer in flight fails and the line is dead:
//! a phone opens a new one (the launcher does, on its ladder).

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::task::{Context, Poll};

use base64::Engine;
use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::sync::mpsc::error::TrySendError;
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::tungstenite::{protocol::CloseFrame, Message};

use crate::connection::seal::{decode_plain, encode_control, PhoneHello, Plain, SealBroken};

/// Take a lock, poisoned or not. A panic while one frame was being handled
/// must not turn every later request on the line into a panic of its own:
/// each map update here is one insert or remove, so a poisoned guard holds a
/// map that is still whole, and the request that panicked has already failed.
fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Debug)]
pub enum LineError {
    /// The socket would not open, or the handshake failed.
    Dial(String),
    Seal(SealBroken),
    /// The line ended — with the close code and reason where known.
    Closed { code: u16, reason: String },
    /// The home aborted this one answer.
    Aborted,
}

impl std::fmt::Display for LineError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            LineError::Dial(why) => write!(f, "The line could not open: {why}."),
            LineError::Seal(broken) => write!(f, "{broken}"),
            LineError::Closed { code, reason } => write!(f, "The sealed line closed ({code} {reason})."),
            LineError::Aborted => write!(f, "The home aborted the answer."),
        }
    }
}

impl std::error::Error for LineError {}

/// An answer's head; the body follows on `body` until it ends.
pub struct LineResponse {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: LineBody,
}

/// An answer's chunks, and the line's way to stop them. Dropped before the
/// answer ended — the webview navigated away, or the socket went — the home
/// is told to stop sending it rather than talking to nobody.
pub struct LineBody {
    id: u32,
    chunks: mpsc::Receiver<Result<Bytes, LineError>>,
    shared: Arc<Shared>,
    out: mpsc::Sender<Vec<u8>>,
}

impl LineBody {
    /// The next chunk, the way a stream polls: `None` once the answer is over.
    pub fn poll_chunk(&mut self, cx: &mut Context<'_>) -> Poll<Option<Result<Bytes, LineError>>> {
        self.chunks.poll_recv(cx)
    }
}

impl Drop for LineBody {
    fn drop(&mut self) {
        stop_answer(&self.shared, &self.out, self.id);
    }
}

/// Forget one answer and tell the home to stop sending it. A no-op once the
/// flight is gone — the answer ended, or the whole line did.
fn stop_answer(shared: &Shared, out: &mpsc::Sender<Vec<u8>>, id: u32) {
    if locked(&shared.pending).remove(&id).is_none() {
        return;
    }
    let out = out.clone();
    let frame = encode_control(&json!({ "t": "abort", "id": id }).to_string());
    /* A body is dropped wherever its reader lives, and dropping may not
       block: the frame leaves on a task of its own. */
    tokio::spawn(async move {
        #[allow(clippy::let_underscore_must_use, reason = "a closed channel means the line already ended; there is nobody left to tell")]
        let _ = out.send(frame).await;
    });
}

struct Pending {
    head: Option<oneshot::Sender<Result<LineResponse, LineError>>>,
    body: Option<mpsc::Sender<Result<Bytes, LineError>>>,
}

struct Shared {
    pending: Mutex<HashMap<u32, Pending>>,
    dead: AtomicBool,
    end: Mutex<Option<(u16, String)>>,
    started: std::time::Instant,
}

impl Shared {
    fn fail_all(&self, error: impl Fn() -> LineError) {
        let flights: Vec<Pending> = locked(&self.pending).drain().map(|(_, p)| p).collect();
        for flight in flights {
            if let Some(head) = flight.head {
                #[allow(clippy::let_underscore_must_use, reason = "the requester has gone; an answer with no reader is dropped")]
                let _ = head.send(Err(error()));
            }
            if let Some(body) = flight.body {
                #[allow(clippy::let_underscore_must_use, reason = "the body's reader has gone or is full; either way the line is ending")]
                let _ = body.try_send(Err(error()));
            }
        }
    }

    /// The line ended: remember how, and fail every answer in flight. The
    /// first recorded reason stands — the writer's seal failure is more
    /// telling than the close frame the reader sees afterwards — but every
    /// end fails the flights it finds: a request admitted between the
    /// writer's end and the reader's must not wait for a head that never comes.
    fn ended(&self, code: u16, reason: String) {
        let (code, reason, first) = {
            let mut end = locked(&self.end);
            match end.as_ref() {
                Some((code, reason)) => (*code, reason.clone(), false),
                None => {
                    *end = Some((code, reason.clone()));
                    (code, reason, true)
                }
            }
        };
        if first {
            eprintln!(
                "[tend connection] transport=seal outcome=closed code={} reason={:?} elapsed_ms={} pending_requests={}",
                code,
                reason,
                self.started.elapsed().as_millis(),
                locked(&self.pending).len(),
            );
        }
        self.dead.store(true, Ordering::SeqCst);
        self.fail_all(|| LineError::Closed { code, reason: reason.clone() });
    }
}

/// A close frame's code and reason; 1005 is "closed without one".
fn end_of(frame: Option<CloseFrame>) -> (u16, String) {
    frame.map(|f| (u16::from(f.code), f.reason.to_string())).unwrap_or((1005, String::new()))
}

pub struct SealedLine {
    shared: Arc<Shared>,
    out: mpsc::Sender<Vec<u8>>,
    next_id: AtomicU32,
    reader: tokio::task::JoinHandle<()>,
    writer: tokio::task::JoinHandle<()>,
}

pub const HANDSHAKE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

impl SealedLine {
    /// Dial `url`, say hello to the home behind `fingerprint`, hold the line.
    pub async fn connect(url: &str, fingerprint: &str) -> Result<SealedLine, LineError> {
        let hello = PhoneHello::new(fingerprint).map_err(LineError::Seal)?;
        let (socket, _) = tokio::time::timeout(HANDSHAKE_TIMEOUT, tokio_tungstenite::connect_async(url))
            .await
            .map_err(|_| LineError::Dial("the door did not answer in time".into()))?
            .map_err(|error| LineError::Dial(error.to_string()))?;
        let (mut sink, mut stream) = socket.split();
        sink.send(Message::Binary(Bytes::from(hello.hello().to_vec())))
            .await
            .map_err(|error| LineError::Dial(error.to_string()))?;
        let welcome = loop {
            let next = tokio::time::timeout(HANDSHAKE_TIMEOUT, stream.next())
                .await
                .map_err(|_| LineError::Dial("the home did not answer the hello in time".into()))?;
            match next {
                Some(Ok(Message::Binary(bytes))) => break bytes,
                Some(Ok(Message::Close(frame))) => {
                    let (code, reason) = end_of(frame);
                    return Err(LineError::Closed { code, reason });
                }
                Some(Ok(Message::Ping(_))) | Some(Ok(Message::Pong(_))) => continue,
                Some(Ok(_)) => return Err(LineError::Dial("a text frame is not a welcome".into())),
                Some(Err(error)) => return Err(LineError::Dial(error.to_string())),
                None => return Err(LineError::Closed { code: 1006, reason: "the door closed".into() }),
            }
        };
        let (mut sealer, mut opener) = hello.finish(&welcome).map_err(LineError::Seal)?;

        let shared = Arc::new(Shared {
            pending: Mutex::new(HashMap::new()),
            dead: AtomicBool::new(false),
            end: Mutex::new(None),
            started: std::time::Instant::now(),
        });
        let (out, mut outgoing) = mpsc::channel::<Vec<u8>>(64);

        let writer = {
            let shared = shared.clone();
            tokio::spawn(async move {
                while let Some(plain) = outgoing.recv().await {
                    let sealed = match sealer.seal(&plain) {
                        Ok(sealed) => sealed,
                        Err(broken) => {
                            /* The seal itself failed — a counter exhausted, a
                               frame too large — so the line ends here, with
                               the reason recorded before the socket closes
                               and the reader sees only a close frame. */
                            shared.ended(4400, format!("the seal failed: {}", broken.0));
                            break;
                        }
                    };
                    if sink.send(Message::Binary(Bytes::from(sealed))).await.is_err() {
                        break;
                    }
                }
                #[allow(clippy::let_underscore_must_use, reason = "the socket is already going; a close frame it will not take changes nothing")]
                let _ = sink.close().await;
                shared.dead.store(true, Ordering::SeqCst);
            })
        };

        let reader = {
            let shared = shared.clone();
            let out = out.clone();
            tokio::spawn(async move {
                let mut end = (1006u16, String::from("the line ended"));
                while let Some(next) = stream.next().await {
                    match next {
                        Ok(Message::Binary(bytes)) => {
                            let plain = match opener.open(&bytes) {
                                Ok(plain) => plain,
                                Err(broken) => {
                                    end = (4400, broken.0);
                                    break;
                                }
                            };
                            match decode_plain(&plain) {
                                Some(Plain::Control(text)) => hear(&shared, &out, text),
                                Some(Plain::Chunk { id, data }) => {
                                    let sender = locked(&shared.pending).get(&id).and_then(|p| p.body.clone());
                                    /* Never waited on: one answer nobody reads
                                       must not stall the line for the others. */
                                    if let Some(sender) = sender {
                                        match sender.try_send(Ok(Bytes::copy_from_slice(data))) {
                                            Ok(()) => {}
                                            Err(TrySendError::Full(_)) => stop_answer(&shared, &out, id),
                                            /* The reader left; its body's drop said so already. */
                                            Err(TrySendError::Closed(_)) => {
                                                locked(&shared.pending).remove(&id);
                                            }
                                        }
                                    }
                                }
                                None => {
                                    end = (4400, "a frame that is not one".into());
                                    break;
                                }
                            }
                        }
                        Ok(Message::Close(frame)) => {
                            end = end_of(frame);
                            break;
                        }
                        Ok(_) => continue,
                        Err(error) => {
                            end = (1006, error.to_string());
                            break;
                        }
                    }
                }
                let (code, reason) = end;
                shared.ended(code, reason);
            })
        };

        Ok(SealedLine { shared, out, next_id: AtomicU32::new(1), reader, writer })
    }

    pub fn is_dead(&self) -> bool {
        self.shared.dead.load(Ordering::SeqCst)
    }

    fn closed_error(&self) -> LineError {
        match locked(&self.shared.end).clone() {
            Some((code, reason)) => LineError::Closed { code, reason },
            None => LineError::Closed { code: 1006, reason: "the line ended".into() },
        }
    }

    /// One request through the seal, answered as a head and a body stream.
    pub async fn request(
        &self,
        method: &str,
        path: &str,
        headers: &[(String, String)],
        body: Option<&[u8]>,
    ) -> Result<LineResponse, LineError> {
        if self.is_dead() {
            return Err(self.closed_error());
        }
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let (head_tx, head_rx) = oneshot::channel();
        locked(&self.shared.pending).insert(id, Pending { head: Some(head_tx), body: None });
        let mut header_map = serde_json::Map::new();
        for (key, value) in headers {
            header_map.insert(key.to_ascii_lowercase(), Value::String(value.clone()));
        }
        let mut frame = json!({ "t": "req", "id": id, "method": method, "path": path, "headers": header_map });
        if let Some(bytes) = body {
            frame["body"] = Value::String(base64::engine::general_purpose::STANDARD.encode(bytes));
        }
        if self.out.send(encode_control(&frame.to_string())).await.is_err() {
            locked(&self.shared.pending).remove(&id);
            return Err(self.closed_error());
        }
        match head_rx.await {
            Ok(answer) => answer,
            Err(_) => Err(self.closed_error()),
        }
    }

    pub fn close(&self) {
        self.reader.abort();
        self.writer.abort();
        self.shared.dead.store(true, Ordering::SeqCst);
        self.shared.fail_all(|| LineError::Closed { code: 1000, reason: "the phone hung up".into() });
    }
}

impl Drop for SealedLine {
    fn drop(&mut self) {
        self.reader.abort();
        self.writer.abort();
    }
}

/// Chunks a slow reader may leave unread — a count, not the relay's byte bound;
/// the loopback socket's kernel buffer is the real backpressure, and 512 is past
/// any stutter a live webview makes. Past it the answer is dropped and the home
/// told to stop (`RELAY_ANSWER_BUFFER_BOUND`'s posture), so one webview that
/// stopped reading never pins the line.
const BODY_BUFFER: usize = 512;

/// The keeper of a line: which doors to try and which home to expect, and
/// the line itself, redialed whenever a request finds it dead. This is the
/// autossh in the shell — the door in front never changes, the line behind
/// it comes back on the next request, and the page's own retry ladder
/// paces the attempts.
pub struct LineKeeper {
    lines: Vec<String>,
    fingerprint: String,
    current: tokio::sync::Mutex<KeeperState>,
}

#[derive(Default)]
struct KeeperState {
    line: Option<Arc<SealedLine>>,
    closed: bool,
}

impl LineKeeper {
    pub fn new(lines: Vec<String>, fingerprint: String) -> Self {
        Self { lines, fingerprint, current: tokio::sync::Mutex::new(KeeperState::default()) }
    }

    /// The live line, dialing the doors nearest first when there is none.
    pub async fn line(&self) -> Result<Arc<SealedLine>, LineError> {
        let mut slot = self.current.lock().await;
        if slot.closed {
            return Err(LineError::Closed { code: 1000, reason: "the connection was retired".into() });
        }
        if let Some(line) = slot.line.as_ref() {
            if !line.is_dead() {
                return Ok(line.clone());
            }
        }
        let mut last = LineError::Dial("no line to try".into());
        for url in &self.lines {
            match SealedLine::connect(url, &self.fingerprint).await {
                Ok(opened) => {
                    let line = Arc::new(opened);
                    slot.line = Some(line.clone());
                    return Ok(line);
                }
                Err(error) => last = error,
            }
        }
        Err(last)
    }

    pub async fn alive(&self) -> bool {
        self.current.lock().await.line.as_ref().is_some_and(|line| !line.is_dead())
    }

    pub async fn close(&self) {
        let mut slot = self.current.lock().await;
        slot.closed = true;
        if let Some(line) = slot.line.take() {
            line.close();
        }
    }
}

/// A control's kind and flight id, when it names one: the head both
/// `hear` below and `frames.ts`'s `parseControl` read the same way.
pub(crate) fn control_head(text: &str) -> Option<(Value, String, u32)> {
    let control: Value = serde_json::from_str(text).ok()?;
    let kind = control.get("t")?.as_str()?.to_owned();
    let id = u32::try_from(control.get("id")?.as_u64()?).ok()?;
    Some((control, kind, id))
}

fn hear(shared: &Arc<Shared>, out: &mpsc::Sender<Vec<u8>>, text: &str) {
    let Some((control, kind, id)) = control_head(text) else { return };
    let kind = kind.as_str();
    let mut pending = locked(&shared.pending);
    match kind {
        "res" => {
            let Some(flight) = pending.get_mut(&id) else { return };
            let Some(head) = flight.head.take() else { return };
            let status = control.get("status").and_then(Value::as_u64).unwrap_or(502) as u16;
            let headers = control
                .get("headers")
                .and_then(Value::as_object)
                .map(|map| {
                    map.iter()
                        .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string())))
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let (body_tx, chunks) = mpsc::channel(BODY_BUFFER);
            flight.body = Some(body_tx);
            let body = LineBody { id, chunks, shared: shared.clone(), out: out.clone() };
            /* The lock goes before the head does: a head nobody is waiting for
               drops the body, and that drop wants this same lock. */
            drop(pending);
            #[allow(clippy::let_underscore_must_use, reason = "the requester has gone; dropping the answer tells the home to stop")]
            let _ = head.send(Ok(LineResponse { status, headers, body }));
        }
        "end" => {
            if let Some(flight) = pending.remove(&id) {
                if let Some(head) = flight.head {
                    #[allow(clippy::let_underscore_must_use, reason = "the requester has gone; an answer with no reader is dropped")]
                    let _ = head.send(Err(LineError::Closed { code: 1006, reason: "the answer ended before its head".into() }));
                }
                /* Dropping the body sender closes the stream cleanly. */
            }
        }
        "abort" => {
            if let Some(flight) = pending.remove(&id) {
                if let Some(head) = flight.head {
                    #[allow(clippy::let_underscore_must_use, reason = "the requester has gone; an answer with no reader is dropped")]
                    let _ = head.send(Err(LineError::Aborted));
                }
                if let Some(body) = flight.body {
                    #[allow(clippy::let_underscore_must_use, reason = "the body's reader has gone or is full; the abort already ended the answer")]
                    let _ = body.try_send(Err(LineError::Aborted));
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shared() -> Arc<Shared> {
        Arc::new(Shared {
            pending: Mutex::new(HashMap::new()),
            dead: AtomicBool::new(false),
            end: Mutex::new(None),
            started: std::time::Instant::now(),
        })
    }

    /// Poison a mutex the way a panic mid-update would.
    fn poison<T: Send + 'static>(mutex: &Mutex<T>) {
        let poisoned = std::thread::scope(|scope| {
            scope
                .spawn(|| {
                    let _guard = mutex.lock().unwrap();
                    panic!("a hostile frame");
                })
                .join()
                .is_err()
        });
        assert!(poisoned);
        assert!(mutex.lock().is_err(), "the lock is poisoned");
    }

    #[test]
    fn a_poisoned_pending_map_still_serves_later_requests() {
        let shared = shared();
        let (out, _outgoing) = mpsc::channel::<Vec<u8>>(4);
        let (head, _head_rx) = oneshot::channel();
        locked(&shared.pending).insert(7, Pending { head: Some(head), body: None });
        poison(&shared.pending);

        // Control frames, cleanup and the line's end all take the lock again.
        hear(&shared, &out, r#"{"t":"end","id":7}"#);
        assert!(locked(&shared.pending).get(&7).is_none());
        stop_answer(&shared, &out, 7);
        shared.ended(1006, "the line ended".into());
        assert!(shared.dead.load(Ordering::SeqCst));
    }

    #[test]
    fn a_flight_admitted_between_two_ends_is_failed_with_the_first_reason() {
        let shared = shared();
        shared.ended(4400, "the seal failed: counter exhausted".into());
        // The writer ended the line; the reader has not seen the close yet.
        let (head, head_rx) = oneshot::channel();
        locked(&shared.pending).insert(2, Pending { head: Some(head), body: None });

        shared.ended(1006, "the line ended".into());

        assert!(locked(&shared.pending).is_empty(), "the second end drains the late flight");
        match head_rx.blocking_recv().unwrap() {
            Err(LineError::Closed { code, reason }) => {
                assert_eq!(code, 4400);
                assert_eq!(reason, "the seal failed: counter exhausted");
            }
            other => panic!("unexpected answer: {:?}", other.map(|_| ())),
        }
    }

    #[test]
    fn the_first_recorded_end_stands_and_fails_every_flight_once() {
        let shared = shared();
        let (head, head_rx) = oneshot::channel();
        locked(&shared.pending).insert(1, Pending { head: Some(head), body: None });

        shared.ended(4400, "the seal failed: counter exhausted".into());
        shared.ended(1005, String::new());

        assert_eq!(locked(&shared.end).clone(), Some((4400, "the seal failed: counter exhausted".to_string())));
        match head_rx.blocking_recv().unwrap() {
            Err(LineError::Closed { code, reason }) => {
                assert_eq!(code, 4400);
                assert_eq!(reason, "the seal failed: counter exhausted");
            }
            other => panic!("unexpected answer: {:?}", other.map(|_| ())),
        }
    }

    /// The control heads both ends read, from the table `seal-framing.test.ts` reads too.
    #[test]
    fn control_heads_match_the_cross_language_vectors() {
        let cases: serde_json::Value =
            serde_json::from_str(include_str!("../../../../packages/protocol/src/seal-framing-cases.json"))
                .expect("packages/protocol/src/seal-framing-cases.json is not the shape both sides read");
        let rows = cases["controls"].as_array().expect("controls rows");
        assert!(rows.len() > 3);
        for row in rows {
            let text = row["text"].as_str().expect("text");
            let head = super::control_head(text);
            let expected_id = row["id"].as_u64().map(|id| id as u32);
            let expected_kind = row["t"].as_str();
            match (head, expected_id) {
                (None, None) => {}
                (Some((_, kind, id)), Some(expected)) => {
                    assert_eq!(id, expected, "{}", row["name"]);
                    assert_eq!(Some(kind.as_str()), expected_kind, "{}", row["name"]);
                }
                (head, expected) => panic!("{}: {head:?} vs id {expected:?}", row["name"]),
            }
        }
    }
}
