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
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::task::{Context, Poll};
use std::time::Duration;

use base64::Engine;
use bytes::Bytes;
use futures_util::future::{FutureExt, Shared};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::sync::mpsc::error::TrySendError;
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::tungstenite::{protocol::CloseFrame, Message};

use crate::connection::seal::{decode_plain, encode_control, PhoneHello, Plain, SealBroken};
use crate::connection::state::{ConnectionState, FailureReason, HeartbeatPolicy};

/// How long one request waits for the home's response head before the
/// line answers for it — `RELAY_HEAD_DEADLINE_MS` on the relay, so a phone
/// on the direct LAN line and one behind the relay hear the same 504.
pub const REQUEST_HEAD_DEADLINE: Duration = Duration::from_secs(30);
/// A parked call (`sessions.await`) is answered only when its wait ends:
/// two hours at most on the daemon, plus a minute for the hop.
pub const PARKED_HEAD_DEADLINE: Duration = Duration::from_secs(2 * 60 * 60 + 60);
/// Silence on an answer's body before it is dropped and the home told to
/// stop: the daemon's streams say "still here" every minute, so five quiet
/// minutes is a dead tunnel, not a quiet one (the daemon's own idle bound).
pub const BODY_IDLE_DEADLINE: Duration = Duration::from_secs(5 * 60);
/// An upload's head waits for the home to forward the body to its machine,
/// which the home does under `uploadDeadlineMs` (`request-limits.ts`: sixty
/// seconds plus two per MiB); the line gives it that, plus the ordinary head
/// deadline for the hop, so a large upload is not cut off at thirty seconds.
pub const UPLOAD_DEADLINE_FLOOR: Duration = Duration::from_secs(60);
pub const UPLOAD_DEADLINE_PER_MIB: Duration = Duration::from_secs(2);

/// Every wait a line keeps on the home, as one record a test can shorten.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct LineDeadlines {
    pub head: Duration,
    pub parked_head: Duration,
    pub body_idle: Duration,
    /// The dial and the welcome, each: a door that opens and never greets
    /// is a dead hop, not a slow one.
    pub handshake: Duration,
}

impl LineDeadlines {
    pub const DEFAULT: LineDeadlines = LineDeadlines {
        head: REQUEST_HEAD_DEADLINE,
        parked_head: PARKED_HEAD_DEADLINE,
        body_idle: BODY_IDLE_DEADLINE,
        handshake: HANDSHAKE_TIMEOUT,
    };

    /// The head deadline a request gets, by the route it asks for and the
    /// body it carries: the parked call its own, authored actions enough for
    /// a revive followed by an in-turn compaction, an upload one sized to
    /// its body, everything else `head`.
    pub fn head_for(&self, method: &str, path: &str, body_bytes: usize) -> Duration {
        let route = path.split('?').next().unwrap_or(path);
        if method != "POST" {
            return self.head;
        }
        if route.starts_with("/v1/rpc/actions.") {
            // An authored action may revive, then prompt an agent whose
            // extension compacts before acknowledging. The daemon's remote
            // action bound is 12m10s; this head needs another hop margin.
            return self.head.max(Duration::from_secs(12 * 60 + 20));
        }
        match route {
            "/v1/rpc/sessions.await" => self.parked_head,
            // A prompt can wait for an extension's in-turn compaction before
            // pi acknowledges it. Match the daemon's ten-minute prompt bound
            // with room for the response to cross the sealed line.
            "/v1/rpc/sessions.prompt" => self.head.max(Duration::from_secs(10 * 60 + 10)),
            "/v1/rpc/machines.upload" => self.head + upload_deadline(body_bytes),
            _ => self.head,
        }
    }
}

/// `uploadDeadlineMs` in `request-limits.ts`: the floor plus two seconds per
/// MiB of the body, rounded up.
pub fn upload_deadline(body_bytes: usize) -> Duration {
    let mib = 1024 * 1024;
    let whole = body_bytes / mib;
    let partial = usize::from(body_bytes % mib != 0);
    UPLOAD_DEADLINE_FLOOR + UPLOAD_DEADLINE_PER_MIB * u32::try_from(whole + partial).unwrap_or(u32::MAX)
}

impl Default for LineDeadlines {
    fn default() -> Self {
        Self::DEFAULT
    }
}

/// The head deadline a request gets under the default deadlines.
pub fn head_deadline_for(method: &str, path: &str, body_bytes: usize) -> Duration {
    LineDeadlines::DEFAULT.head_for(method, path, body_bytes)
}

/// Take a lock, poisoned or not. A panic while one frame was being handled
/// must not turn every later request on the line into a panic of its own:
/// each map update here is one insert or remove, so a poisoned guard holds a
/// map that is still whole, and the request that panicked has already failed.
fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Clone, Debug)]
pub enum LineError {
    /// The socket would not open, or the handshake failed.
    Dial(String),
    Seal(SealBroken),
    /// The line ended — with the close code and reason where known.
    Closed { code: u16, reason: String },
    /// The home aborted this one answer.
    Aborted,
    /// The home did not answer in time: its head under the request's
    /// deadline, or its body's next chunk under the idle bound. The line
    /// itself carries on; the pinger decides whether it is dead.
    Timeout { what: &'static str },
}

impl std::fmt::Display for LineError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            LineError::Dial(why) => write!(f, "The line could not open: {why}."),
            LineError::Seal(broken) => write!(f, "{broken}"),
            LineError::Closed { code, reason } => write!(f, "The sealed line closed ({code} {reason})."),
            LineError::Aborted => write!(f, "The home aborted the answer."),
            LineError::Timeout { what } => write!(f, "Tend at home did not answer in time ({what})."),
        }
    }
}

impl LineError {
    /// Which kind of failure this is, for the connection state.
    pub fn reason(&self) -> FailureReason {
        match self {
            LineError::Dial(why) if why.contains("in time") => FailureReason::Deadline,
            LineError::Dial(_) | LineError::Aborted => FailureReason::Transport,
            LineError::Seal(_) => FailureReason::Refused,
            LineError::Closed { code: 4400 | 4403, .. } => FailureReason::Refused,
            LineError::Closed { code: 4502, .. } => FailureReason::DaemonNotRunning,
            LineError::Closed { code: 4408, .. } => FailureReason::Deadline,
            LineError::Closed { .. } => FailureReason::Transport,
            LineError::Timeout { .. } => FailureReason::Deadline,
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
    shared: Arc<LineShared>,
    out: mpsc::Sender<Vec<u8>>,
    /// Re-armed on every chunk; elapsed, the answer is dropped as timed out.
    idle: Pin<Box<tokio::time::Sleep>>,
    ended: bool,
}

impl LineBody {
    /// The next chunk, the way a stream polls: `None` once the answer is over.
    /// A body silent past `BODY_IDLE_DEADLINE` ends with a timeout and the
    /// home is told to stop, so a dead tunnel never parks a reader.
    pub fn poll_chunk(&mut self, cx: &mut Context<'_>) -> Poll<Option<Result<Bytes, LineError>>> {
        if self.ended {
            return Poll::Ready(None);
        }
        match self.chunks.poll_recv(cx) {
            Poll::Ready(next) => {
                self.idle.as_mut().reset(tokio::time::Instant::now() + self.shared.deadlines.body_idle);
                Poll::Ready(next)
            }
            Poll::Pending => match self.idle.as_mut().poll(cx) {
                Poll::Ready(()) => {
                    self.ended = true;
                    self.shared.timed_out.store(true, Ordering::SeqCst);
                    stop_answer(&self.shared, &self.out, self.id);
                    Poll::Ready(Some(Err(LineError::Timeout { what: "the answer's body went silent" })))
                }
                Poll::Pending => Poll::Pending,
            },
        }
    }
}

impl Drop for LineBody {
    fn drop(&mut self) {
        stop_answer(&self.shared, &self.out, self.id);
    }
}

/// Forget one answer and tell the home to stop sending it. A no-op once the
/// flight is gone — the answer ended, or the whole line did.
fn stop_answer(shared: &LineShared, out: &mpsc::Sender<Vec<u8>>, id: u32) {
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

struct LineShared {
    pending: Mutex<HashMap<u32, Pending>>,
    dead: AtomicBool,
    end: Mutex<Option<(u16, String)>>,
    started: std::time::Instant,
    /// Pings sent since the last pong; the writer counts up, the reader
    /// resets on a pong, and the writer ends the line at the policy's count.
    unanswered_pings: AtomicU32,
    /// Whether this peer has ever answered a ping. A carrier that never
    /// does is not declared dead for that alone — the per-request deadlines
    /// still bound every wait — rather than a line torn down every twenty
    /// seconds; but see `timed_out`.
    pong_seen: AtomicBool,
    /// Whether a request on this line timed out since the peer last spoke
    /// (a pong, a head, a chunk). Unanswered pings on a peer that never
    /// ponged are ambiguous; unanswered pings *and* a request nobody
    /// answered are a dead line, whatever the peer thinks of pings — a
    /// roam inside the first interval, or a hop that swallows pings, must
    /// still end in a redial rather than a thirty-second timeout forever.
    timed_out: AtomicBool,
    policy: HeartbeatPolicy,
    deadlines: LineDeadlines,
}

impl LineShared {
    fn new(policy: HeartbeatPolicy, deadlines: LineDeadlines) -> LineShared {
        LineShared {
            pending: Mutex::new(HashMap::new()),
            dead: AtomicBool::new(false),
            end: Mutex::new(None),
            started: std::time::Instant::now(),
            unanswered_pings: AtomicU32::new(0),
            pong_seen: AtomicBool::new(false),
            timed_out: AtomicBool::new(false),
            policy,
            deadlines,
        }
    }

    /// Whether the pinger should declare the line dead on this tick, before
    /// it counts the ping it is about to send.
    fn heartbeat_dead(&self) -> bool {
        (self.pong_seen.load(Ordering::SeqCst) || self.timed_out.load(Ordering::SeqCst))
            && self.unanswered_pings.load(Ordering::SeqCst) >= self.policy.misses_before_dead
    }

    /// The peer spoke — a pong, a head, a chunk: a request timeout before
    /// this no longer counts against it.
    fn heard(&self) {
        self.timed_out.store(false, Ordering::SeqCst);
    }

    /// Misses so far, when the line is under a tolerated silence. Never
    /// the policy's own count: at that count the next tick ends the line,
    /// and `heartbeat-missed` is a state below it (the union refuses
    /// `missed >= of`, and so would the desk decoding it).
    fn heartbeat_missed(&self) -> Option<(u32, u32)> {
        let unanswered = self.unanswered_pings.load(Ordering::SeqCst);
        let of = self.policy.misses_before_dead;
        (self.pong_seen.load(Ordering::SeqCst) && unanswered > 0).then_some((unanswered.min(of.saturating_sub(1).max(1)), of))
    }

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
    shared: Arc<LineShared>,
    out: mpsc::Sender<Vec<u8>>,
    next_id: AtomicU32,
    reader: Mutex<Option<tokio::task::JoinHandle<()>>>,
    writer: Mutex<Option<tokio::task::JoinHandle<()>>>,
}

pub const HANDSHAKE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

impl SealedLine {
    /// Dial `url`, say hello to the home behind `fingerprint`, hold the line
    /// under the default heartbeat policy.
    pub async fn connect(url: &str, fingerprint: &str) -> Result<SealedLine, LineError> {
        SealedLine::connect_with(url, fingerprint, HeartbeatPolicy::DEFAULT, LineDeadlines::DEFAULT).await
    }

    /// `connect`, pinging on `policy`'s cadence and declaring the line dead
    /// at its count of unanswered pings — several, never one — with every
    /// per-request wait bounded by `deadlines`.
    pub async fn connect_with(
        url: &str,
        fingerprint: &str,
        policy: HeartbeatPolicy,
        deadlines: LineDeadlines,
    ) -> Result<SealedLine, LineError> {
        let hello = PhoneHello::new(fingerprint).map_err(LineError::Seal)?;
        let (socket, _) = tokio::time::timeout(deadlines.handshake, tokio_tungstenite::connect_async(url))
            .await
            .map_err(|_| LineError::Dial("the door did not answer in time".into()))?
            .map_err(|error| LineError::Dial(error.to_string()))?;
        let (mut sink, mut stream) = socket.split();
        sink.send(Message::Binary(Bytes::from(hello.hello().to_vec())))
            .await
            .map_err(|error| LineError::Dial(error.to_string()))?;
        let welcome = loop {
            let next = tokio::time::timeout(deadlines.handshake, stream.next())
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

        let shared = Arc::new(LineShared::new(policy, deadlines));
        let (out, mut outgoing) = mpsc::channel::<Vec<u8>>(64);

        let writer = {
            let shared = shared.clone();
            tokio::spawn(async move {
                /* The writer is also the pinger: every `policy.interval` a
                   WebSocket ping leaves on the same sink, so a roamed
                   socket that accepts writes and never answers is found
                   within the policy's misses — the wait no request had. */
                let mut ticker = tokio::time::interval(policy.interval);
                ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
                ticker.tick().await;
                loop {
                    tokio::select! {
                        next = outgoing.recv() => {
                            let Some(plain) = next else { break };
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
                        _ = ticker.tick() => {
                            if shared.heartbeat_dead() {
                                shared.ended(4408, format!(
                                    "the home stopped answering pings ({} missed)",
                                    shared.policy.misses_before_dead
                                ));
                                break;
                            }
                            shared.unanswered_pings.fetch_add(1, Ordering::SeqCst);
                            if sink.send(Message::Ping(Bytes::new())).await.is_err() {
                                break;
                            }
                        }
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
                        Ok(Message::Pong(_)) => {
                            shared.pong_seen.store(true, Ordering::SeqCst);
                            shared.unanswered_pings.store(0, Ordering::SeqCst);
                            shared.heard();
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

        Ok(SealedLine { shared, out, next_id: AtomicU32::new(1), reader: Mutex::new(Some(reader)), writer: Mutex::new(Some(writer)) })
    }

    pub fn is_dead(&self) -> bool {
        self.shared.dead.load(Ordering::SeqCst)
    }

    /// `(missed, of)` while pings go unanswered under the policy's tolerance.
    pub fn heartbeat_missed(&self) -> Option<(u32, u32)> {
        self.shared.heartbeat_missed()
    }

    fn closed_error(&self) -> LineError {
        match locked(&self.shared.end).clone() {
            Some((code, reason)) => LineError::Closed { code, reason },
            None => LineError::Closed { code: 1006, reason: "the line ended".into() },
        }
    }

    /// One request through the seal, answered as a head and a body stream.
    /// The head has a deadline (`head_deadline_for`): past it the request
    /// is over — the home is told to stop — and the caller hears a timeout
    /// it can answer 504 with, while the line itself carries on.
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
        let deadline = self.shared.deadlines.head_for(method, path, body.map_or(0, <[u8]>::len));
        match tokio::time::timeout(deadline, head_rx).await {
            Ok(Ok(answer)) => answer,
            Ok(Err(_)) => Err(self.closed_error()),
            Err(_elapsed) => {
                self.shared.timed_out.store(true, Ordering::SeqCst);
                stop_answer(&self.shared, &self.out, id);
                Err(LineError::Timeout { what: "the answer's head" })
            }
        }
    }

    pub fn close(&self) {
        if let Some(reader) = locked(&self.reader).as_ref() { reader.abort(); }
        if let Some(writer) = locked(&self.writer).as_ref() { writer.abort(); }
        self.shared.dead.store(true, Ordering::SeqCst);
        self.shared.fail_all(|| LineError::Closed { code: 1000, reason: "the phone hung up".into() });
    }

    pub async fn close_joined(&self) -> Result<(), String> {
        self.close();
        let mut failure = None;
        let reader = locked(&self.reader).take();
        let writer = locked(&self.writer).take();
        for task in [reader, writer].into_iter().flatten() {
            if let Err(error) = task.await {
                if !error.is_cancelled() { failure = Some(format!("The sealed connection could not drain: {error}")); }
            }
        }
        failure.map_or(Ok(()), Err)
    }

}

impl Drop for SealedLine {
    fn drop(&mut self) {
        if let Some(reader) = locked(&self.reader).as_ref() { reader.abort(); }
        if let Some(writer) = locked(&self.writer).as_ref() { writer.abort(); }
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
/// paces the attempts. The dial runs outside the keeper's lock and is shared:
/// every request that finds the line dead awaits the one dial in flight
/// rather than queueing behind it or starting its own.
pub struct LineKeeper {
    lines: Vec<String>,
    fingerprint: String,
    /// `<route>.<fingerprint>`: who a proof made over this line is for.
    audience: Option<String>,
    policy: HeartbeatPolicy,
    deadlines: LineDeadlines,
    state: Mutex<KeeperState>,
}

type Dial = Shared<Pin<Box<dyn Future<Output = Result<Arc<SealedLine>, LineError>> + Send>>>;

#[derive(Default)]
struct KeeperState {
    line: Option<Arc<SealedLine>>,
    closed: bool,
    /// The dial in flight, numbered so a late result installs nothing over
    /// a newer dial's line.
    dialing: Option<(u64, Dial)>,
    dials: u64,
    /// Dials since the line was last up.
    attempts: u32,
    /// Why the last dial failed, until one succeeds.
    failed: Option<LineError>,
}

impl LineKeeper {
    pub fn endpoint_key(&self) -> String {
        let mut lines = self.lines.clone(); lines.sort(); lines.dedup();
        format!("{}#{}", lines.join(","), self.fingerprint)
    }

    pub fn new(lines: Vec<String>, fingerprint: String) -> Self {
        Self::with_policy(lines, fingerprint, HeartbeatPolicy::DEFAULT, LineDeadlines::DEFAULT)
    }

    pub fn with_policy(lines: Vec<String>, fingerprint: String, policy: HeartbeatPolicy, deadlines: LineDeadlines) -> Self {
        let audience = super::line_audience(&lines, &fingerprint);
        Self { lines, fingerprint, audience, policy, deadlines, state: Mutex::new(KeeperState::default()) }
    }

    /// The audience the door names on the session nonce this keeper
    /// carries: the route its lines serve and the seal they pinned (LD-10a).
    pub fn audience(&self) -> Option<&str> {
        self.audience.as_deref()
    }

    /// Whether these lines serve the installation's home. A machine's line,
    /// or lines naming no single route, share the door's origin with the
    /// home, so nothing they answer may stay in its HTTP cache.
    pub fn serves_home(&self) -> bool {
        self.audience.as_deref().and_then(|audience| audience.split_once('.')).is_some_and(|(route, _)| route == super::HOME_ROUTE)
    }

    fn retired() -> LineError {
        LineError::Closed { code: 1000, reason: "the connection was retired".into() }
    }

    /// The live line, dialing the doors nearest first when there is none.
    pub async fn line(&self) -> Result<Arc<SealedLine>, LineError> {
        let (generation, dial) = {
            let mut state = locked(&self.state);
            if state.closed {
                return Err(Self::retired());
            }
            if let Some(line) = state.line.as_ref() {
                if !line.is_dead() {
                    return Ok(line.clone());
                }
            }
            match state.dialing.as_ref() {
                Some((generation, dial)) => (*generation, dial.clone()),
                None => {
                    state.dials += 1;
                    state.attempts += 1;
                    let generation = state.dials;
                    let lines = self.lines.clone();
                    let fingerprint = self.fingerprint.clone();
                    let policy = self.policy;
                    let deadlines = self.deadlines;
                    let attempt: Pin<Box<dyn Future<Output = Result<Arc<SealedLine>, LineError>> + Send>> =
                        Box::pin(async move {
                            let mut last = LineError::Dial("no line to try".into());
                            for url in &lines {
                                match SealedLine::connect_with(url, &fingerprint, policy, deadlines).await {
                                    Ok(opened) => return Ok(Arc::new(opened)),
                                    Err(error) => last = error,
                                }
                            }
                            Err(last)
                        });
                    let dial: Dial = attempt.shared();
                    state.dialing = Some((generation, dial.clone()));
                    (generation, dial)
                }
            }
        };
        let outcome = dial.await;
        let mut state = locked(&self.state);
        let current = state.dialing.as_ref().is_some_and(|(pending, _)| *pending == generation);
        if current {
            state.dialing = None;
        }
        if state.closed {
            /* Retired while dialing: a line opened late is closed, not kept. */
            if let Ok(line) = &outcome {
                line.close();
            }
            return Err(Self::retired());
        }
        match outcome {
            Ok(line) => {
                if current {
                    state.line = Some(line.clone());
                    state.attempts = 0;
                    state.failed = None;
                }
                Ok(line)
            }
            Err(error) => {
                if current {
                    state.failed = Some(error.clone());
                }
                Err(error)
            }
        }
    }

    pub async fn alive(&self) -> bool {
        locked(&self.state).line.as_ref().is_some_and(|line| !line.is_dead())
    }

    /// The typed state the launcher shows: `connection-state.ts`'s union.
    pub fn state(&self) -> ConnectionState {
        let state = locked(&self.state);
        if state.closed {
            return ConnectionState::Exhausted { attempts: state.attempts.max(1) };
        }
        if let Some(line) = state.line.as_ref() {
            if !line.is_dead() {
                return match line.heartbeat_missed() {
                    Some((missed, of)) => ConnectionState::HeartbeatMissed { missed, of },
                    None => ConnectionState::Connected,
                };
            }
        }
        let attempt = state.attempts.max(1);
        if state.dialing.is_some() {
            return ConnectionState::Reconnecting { attempt, reason: state.failed.as_ref().map(LineError::reason) };
        }
        match state.failed.as_ref() {
            Some(error) => ConnectionState::ReconnectFailed { attempt, reason: error.reason() },
            /* The line dropped and nobody has asked for it since: the next
               request redials, and the drop's own reason names the failure. */
            None => match state.line.as_ref() {
                Some(line) => ConnectionState::ReconnectFailed { attempt, reason: line.closed_error().reason() },
                None => ConnectionState::Reconnecting { attempt: 1, reason: None },
            },
        }
    }

    pub async fn close(&self) {
        if let Err(error) = self.close_checked().await { eprintln!("[tend connection] {error}"); }
    }

    pub async fn close_checked(&self) -> Result<(), String> {
        let line = {
            let mut state = locked(&self.state);
            state.closed = true;
            drop(state.dialing.take());
            state.line.take()
        };
        if let Some(line) = line {
            line.close_joined().await?;
        }
        Ok(())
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

fn hear(shared: &Arc<LineShared>, out: &mpsc::Sender<Vec<u8>>, text: &str) {
    let Some((control, kind, id)) = control_head(text) else { return };
    /* A control frame is the peer speaking, whatever it says. */
    shared.heard();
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
            let body = LineBody {
                id,
                chunks,
                shared: shared.clone(),
                out: out.clone(),
                idle: Box::pin(tokio::time::sleep(shared.deadlines.body_idle)),
                ended: false,
            };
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

    fn shared() -> Arc<LineShared> {
        Arc::new(LineShared::new(HeartbeatPolicy::DEFAULT, LineDeadlines::DEFAULT))
    }

    #[test]
    fn every_wait_on_the_home_has_a_deadline_and_the_parked_call_names_its_own() {
        assert_eq!(head_deadline_for("GET", "/v1/board/stream", 0), Duration::from_secs(30));
        assert_eq!(head_deadline_for("POST", "/v1/rpc/contexts.load", 512), Duration::from_secs(30));
        assert_eq!(head_deadline_for("POST", "/v1/rpc/sessions.await?x=1", 64), Duration::from_secs(2 * 60 * 60 + 60));
        assert_eq!(head_deadline_for("POST", "/v1/rpc/sessions.prompt", 64), Duration::from_secs(10 * 60 + 10));
        assert_eq!(head_deadline_for("POST", "/v1/rpc/actions.workers.replyToWorker", 64), Duration::from_secs(12 * 60 + 20));
        assert_eq!(head_deadline_for("GET", "/v1/rpc/actions.workers.replyToWorker", 0), Duration::from_secs(30));
        /* An upload's head waits for the home's own body-sized forward
           (`uploadDeadlineMs`: 60 s + 2 s/MiB) plus the hop's thirty. */
        assert_eq!(upload_deadline(0), Duration::from_secs(60));
        assert_eq!(upload_deadline(6 * 1024 * 1024), Duration::from_secs(60 + 12));
        assert_eq!(upload_deadline(6 * 1024 * 1024 + 1), Duration::from_secs(60 + 14));
        assert_eq!(head_deadline_for("POST", "/v1/rpc/machines.upload", 16 * 1024 * 1024), Duration::from_secs(30 + 60 + 32));
        assert_eq!(head_deadline_for("GET", "/v1/rpc/machines.upload", 16 * 1024 * 1024), Duration::from_secs(30));
        assert_eq!(LineDeadlines::DEFAULT.body_idle, Duration::from_secs(300));
        assert_eq!(LineDeadlines::DEFAULT.handshake, Duration::from_secs(10));
    }

    #[test]
    fn a_line_error_names_the_failure_reason_the_state_shows() {
        assert_eq!(LineError::Timeout { what: "the answer's head" }.reason(), FailureReason::Deadline);
        assert_eq!(LineError::Dial("the door did not answer in time".into()).reason(), FailureReason::Deadline);
        assert_eq!(LineError::Dial("connection refused".into()).reason(), FailureReason::Transport);
        assert_eq!(LineError::Closed { code: 4502, reason: "home-away".into() }.reason(), FailureReason::DaemonNotRunning);
        assert_eq!(LineError::Closed { code: 4403, reason: "another home".into() }.reason(), FailureReason::Refused);
        assert_eq!(LineError::Seal(SealBroken("bad frame".into())).reason(), FailureReason::Refused);
        assert_eq!(LineError::Closed { code: 1006, reason: String::new() }.reason(), FailureReason::Transport);
    }

    #[test]
    fn a_keeper_reads_reconnecting_before_its_first_dial_and_exhausted_once_retired() {
        let keeper = LineKeeper::new(vec!["ws://127.0.0.1:1/pipe".into()], "abcdefghijklmnopqrstuvwxyz234567".into());
        assert_eq!(keeper.state(), ConnectionState::Reconnecting { attempt: 1, reason: None });
        locked(&keeper.state).closed = true;
        assert_eq!(keeper.state(), ConnectionState::Exhausted { attempts: 1 });
    }

    #[test]
    fn missed_pings_count_only_once_the_peer_has_ever_answered_one() {
        let shared = LineShared::new(HeartbeatPolicy { interval: Duration::from_secs(5), misses_before_dead: 4 }, LineDeadlines::DEFAULT);
        shared.unanswered_pings.store(4, Ordering::SeqCst);
        assert!(!shared.heartbeat_dead(), "a carrier that never pongs is not declared dead for that alone");
        assert_eq!(shared.heartbeat_missed(), None);
        shared.pong_seen.store(true, Ordering::SeqCst);
        shared.unanswered_pings.store(2, Ordering::SeqCst);
        assert_eq!(shared.heartbeat_missed(), Some((2, 4)));
        assert!(!shared.heartbeat_dead());
        shared.unanswered_pings.store(4, Ordering::SeqCst);
        assert!(shared.heartbeat_dead());
        /* At the policy's count the line is about to end; the state read in
           between is still one the union allows (`missed < of`). */
        assert_eq!(shared.heartbeat_missed(), Some((3, 4)));
    }

    /// A peer that never ponged and never answered a request either is a
    /// dead line, not an ambiguous one: the roam that happens inside the
    /// first interval, or a hop that swallows pings, still ends in a redial.
    #[test]
    fn unanswered_pings_beside_a_request_nobody_answered_are_a_dead_line_even_without_a_pong() {
        let shared = LineShared::new(HeartbeatPolicy { interval: Duration::from_secs(5), misses_before_dead: 4 }, LineDeadlines::DEFAULT);
        shared.unanswered_pings.store(4, Ordering::SeqCst);
        shared.timed_out.store(true, Ordering::SeqCst);
        assert!(shared.heartbeat_dead(), "a timed-out request plus the policy's misses is dead");
        shared.unanswered_pings.store(3, Ordering::SeqCst);
        assert!(!shared.heartbeat_dead(), "the misses still count; one timeout alone is a slow home");
        shared.unanswered_pings.store(4, Ordering::SeqCst);
        shared.heard();
        assert!(!shared.heartbeat_dead(), "the peer speaking again clears the timeout's evidence");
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
