//! The phone's sealed line to its home: a WebSocket through a door (the relay, or the home on the same
//! network), sealed end to end (`seal`), kept alive by a ping every `Heartbeat.every` and declared dead
//! after `Heartbeat.misses` go unanswered. Requests ride it as controls; answers come back as a head
//! and chunks. The line redials on the next request once it has died, and says how it is as Rebuild
//! 5's `LinkState`. `bridge` serves it on a Unix socket, so the app's client speaks to the home as it
//! speaks to a daemon.

mod bridge;
mod door;
pub mod seal;

use std::collections::HashMap;
use std::fmt;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tend_wire::next::LinkState;
use tend_world::{Bytes, Instant, World};
use tokio::sync::{Notify, mpsc, oneshot, watch};
use tokio::task::JoinHandle;

pub use bridge::{Bridge, bridge};
pub use door::{Dial, FakeRelay, Frame, Socket, WebSocketDial, over_websocket};
use seal::{Opener, PhoneHello, Plain, SEAL_FRAME_BOUND, SealBroken, Sealer, decode_plain, encode_control};

/// A ping every `every`; the line is dead once `misses` in a row go unanswered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Heartbeat {
    pub every: Duration,
    pub misses: u32,
}

impl Heartbeat {
    /// `connection-state.ts`'s five seconds and four misses.
    pub const STANDARD: Heartbeat = Heartbeat { every: Duration::from_secs(5), misses: 4 };
}

/// Every wait the line keeps on the home.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Deadlines {
    /// An answer's head, for an ordinary request.
    pub head: Duration,
    /// A parked call's head (`sessions.await`): its two hours on the daemon, plus a minute.
    pub parked_head: Duration,
    /// Silence on an answer's body; the daemon's streams speak every minute.
    pub body_idle: Duration,
    /// The door's welcome.
    pub handshake: Duration,
}

impl Deadlines {
    /// The relay's own head deadline, so a phone on the network and one behind the relay hear the same.
    pub const STANDARD: Deadlines = Deadlines {
        head: Duration::from_secs(30),
        parked_head: Duration::from_secs(2 * 60 * 60 + 60),
        body_idle: Duration::from_secs(5 * 60),
        handshake: Duration::from_secs(10),
    };

    /// How long a request's head may take: longer for the calls the daemon answers late, and for an
    /// upload, sixty seconds plus two per MiB on top of the hop.
    pub fn head_for(&self, method: &str, path: &str, body_bytes: usize) -> Duration {
        let route = path.split('?').next().unwrap_or(path);
        if method != "POST" {
            return self.head;
        }
        if route.starts_with("/v1/rpc/actions.") {
            return self.head.max(Duration::from_secs(12 * 60 + 20));
        }
        match route {
            "/v1/rpc/sessions.await" => self.parked_head,
            "/v1/rpc/sessions.prompt" => self.head.max(Duration::from_secs(10 * 60 + 10)),
            "/v1/rpc/machines.upload.append" => {
                let mib = u32::try_from(body_bytes.div_ceil(1024 * 1024)).unwrap_or(u32::MAX);
                self.head + Duration::from_secs(60) + Duration::from_secs(2).saturating_mul(mib)
            }
            _ => self.head,
        }
    }
}

pub struct LineConfig {
    /// The doors to try, nearest first.
    pub doors: Vec<String>,
    /// The home's fingerprint, from the QR.
    pub fingerprint: String,
    pub dial: Arc<dyn Dial>,
    pub heartbeat: Heartbeat,
    pub deadlines: Deadlines,
}

impl LineConfig {
    /// A line to the home behind `doors`, pinned to `fingerprint`, on the standard heartbeat and deadlines.
    pub fn standard(doors: Vec<String>, fingerprint: String, dial: Arc<dyn Dial>) -> LineConfig {
        LineConfig { doors, fingerprint, dial, heartbeat: Heartbeat::STANDARD, deadlines: Deadlines::STANDARD }
    }
}

/// Close codes the home and relay end a line with. A close's code and words are the relay's to forge, so
/// none signs the phone out and its words are never shown: only the home's sealed `{"t":"refused","reason":…}` does.
pub const SEAL_BROKEN: u16 = 4400;
pub const SEAL_REFUSED: u16 = 4403;
pub const SILENT: u16 = 4408;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LineFault {
    Dial(String),
    Seal(SealBroken),
    Closed {
        code: u16,
        reason: String,
    },
    /// The home's sealed refusal: the phone is signed out until it pairs again.
    Refused(String),
    Aborted,
    Timeout {
        what: &'static str,
    },
}

impl fmt::Display for LineFault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Dial(why) => write!(f, "The line could not open: {why}."),
            Self::Seal(broken) => write!(f, "{broken}"),
            Self::Closed { code, reason } => write!(f, "The sealed line closed ({code} {reason})."),
            Self::Refused(reason) => write!(f, "Tend at home signed this phone out: {reason}"),
            Self::Aborted => f.write_str("The home aborted the answer."),
            Self::Timeout { what } => write!(f, "Tend at home did not answer in time ({what})."),
        }
    }
}

impl std::error::Error for LineFault {}

/// One request to the home.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Request {
    pub method: String,
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<Bytes>,
}

/// An answer's head; its body follows on `body`.
pub struct Answer {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Body,
}

const ACK_AFTER: usize = 64 * 1024;
const ACK_MOST: usize = 2 * SEAL_FRAME_BOUND;
const BODY_BUFFER: usize = 512;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The relay counts what the phone has not read yet; the phone tells it what it has, in pieces the
/// relay's backlog bound accepts.
fn acks(mut bytes: usize) -> Vec<String> {
    let mut frames = Vec::new();
    while bytes > 0 {
        let piece = bytes.min(ACK_MOST);
        frames.push(json!({ "t": "ack", "bytes": piece }).to_string());
        bytes -= piece;
    }
    frames
}

struct Pending {
    head: Option<oneshot::Sender<Result<Answer, LineFault>>>,
    body: Option<mpsc::Sender<Result<Bytes, LineFault>>>,
}

/// How the line is, as the person sees it. A line already down stays down since it first went.
struct Status {
    state: watch::Sender<LinkState>,
    refused: Mutex<Option<String>>,
    w: World,
}

impl Status {
    fn set(&self, state: LinkState) {
        self.state.send_if_modified(|now| {
            let changed = *now != state;
            *now = state;
            changed
        });
    }

    fn fault(&self, fault: &LineFault) {
        match fault {
            LineFault::Refused(reason) => {
                *lock(&self.refused) = Some(reason.clone());
                self.set(LinkState::SignedOut);
            }
            _ => {
                let since = match *self.state.borrow() {
                    LinkState::Down { since } => since,
                    _ => self.w.clock.wall(),
                };
                self.set(LinkState::Down { since });
            }
        }
    }
}

/// One sealed socket, from its handshake until it ends.
struct Shared {
    pending: Mutex<HashMap<u32, Pending>>,
    end: Mutex<Option<LineFault>>,
    ended: watch::Sender<bool>,
    unanswered: AtomicU32,
    pong_seen: AtomicBool,
    timed_out: AtomicBool,
    unacked: AtomicUsize,
    ack: Notify,
    status: Arc<Status>,
    w: World,
    heartbeat: Heartbeat,
    deadlines: Deadlines,
}

impl Shared {
    fn is_dead(&self) -> bool {
        lock(&self.end).is_some()
    }

    fn closed(&self) -> LineFault {
        lock(&self.end).clone().unwrap_or(LineFault::Closed { code: 1006, reason: "the line ended".into() })
    }

    fn end(&self, fault: LineFault) {
        {
            let mut end = lock(&self.end);
            if end.is_some() {
                return;
            }
            *end = Some(fault.clone());
        }
        self.ended.send_replace(true);
        self.status.fault(&fault);
        for (_, flight) in lock(&self.pending).drain() {
            if let Some(head) = flight.head {
                let _ = head.send(Err(fault.clone()));
            }
            if let Some(body) = flight.body {
                let _ = body.try_send(Err(fault.clone()));
            }
        }
    }

    /// Ever heard a pong, or a wait ran out: only then do unanswered pings count, so a door that is
    /// still saying hello is not declared silent.
    fn counting(&self) -> bool {
        self.pong_seen.load(Ordering::SeqCst) || self.timed_out.load(Ordering::SeqCst)
    }

    fn read(&self, bytes: usize) {
        if self.unacked.fetch_add(bytes, Ordering::SeqCst) + bytes >= ACK_AFTER {
            self.ack.notify_one();
        }
    }
}

/// Tells the home to stop answer `id`, when it is still in flight.
fn stop(shared: &Shared, out: &mpsc::UnboundedSender<Vec<u8>>, id: u32) {
    if lock(&shared.pending).remove(&id).is_none() {
        return;
    }
    // A closed channel means the line already ended; there is nobody left to tell.
    let _ = out.send(encode_control(&json!({ "t": "abort", "id": id }).to_string()));
}

/// An answer's chunks. Dropped before the answer ended, the home is told to stop sending it.
pub struct Body {
    id: u32,
    chunks: mpsc::Receiver<Result<Bytes, LineFault>>,
    shared: Arc<Shared>,
    out: mpsc::UnboundedSender<Vec<u8>>,
    ended: bool,
}

impl Body {
    /// The next chunk; `None` once the answer has ended.
    pub async fn next(&mut self) -> Option<Result<Bytes, LineFault>> {
        if self.ended {
            return None;
        }
        let idle = self.shared.w.timers.sleep_until(self.shared.w.clock.now() + self.shared.deadlines.body_idle);
        tokio::select! {
            next = self.chunks.recv() => {
                self.ended = !matches!(next, Some(Ok(_)));
                next
            }
            () = idle => {
                self.ended = true;
                self.shared.timed_out.store(true, Ordering::SeqCst);
                stop(&self.shared, &self.out, self.id);
                Some(Err(LineFault::Timeout { what: "the answer's body went silent" }))
            }
        }
    }
}

impl Drop for Body {
    fn drop(&mut self) {
        stop(&self.shared, &self.out, self.id);
    }
}

struct Conn {
    shared: Arc<Shared>,
    out: mpsc::UnboundedSender<Vec<u8>>,
    next_id: AtomicU32,
    tasks: [JoinHandle<()>; 2],
}

impl Drop for Conn {
    fn drop(&mut self) {
        self.tasks.iter().for_each(JoinHandle::abort);
    }
}

fn hear(shared: &Arc<Shared>, out: &mpsc::UnboundedSender<Vec<u8>>, control: &Value) {
    let (Some(kind), Some(id)) = (control["t"].as_str(), control["id"].as_u64().and_then(|id| u32::try_from(id).ok())) else { return };
    shared.timed_out.store(false, Ordering::SeqCst);
    let mut pending = lock(&shared.pending);
    match kind {
        "res" => {
            let Some(head) = pending.get_mut(&id).and_then(|flight| flight.head.take()) else { return };
            let status = control["status"].as_u64().and_then(|status| u16::try_from(status).ok()).unwrap_or(502);
            let headers = control["headers"]
                .as_object()
                .map(|map| map.iter().filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_owned()))).collect())
                .unwrap_or_default();
            let (sender, chunks) = mpsc::channel(BODY_BUFFER);
            if let Some(flight) = pending.get_mut(&id) {
                flight.body = Some(sender);
            }
            drop(pending);
            let body = Body { id, chunks, shared: shared.clone(), out: out.clone(), ended: false };
            let _ = head.send(Ok(Answer { status, headers, body }));
        }
        "end" => {
            if let Some(head) = pending.remove(&id).and_then(|flight| flight.head) {
                let _ = head.send(Err(LineFault::Closed { code: 1006, reason: "the answer ended before its head".into() }));
            }
        }
        "abort" => {
            if let Some(flight) = pending.remove(&id) {
                if let Some(head) = flight.head {
                    let _ = head.send(Err(LineFault::Aborted));
                }
                if let Some(body) = flight.body {
                    let _ = body.try_send(Err(LineFault::Aborted));
                }
            }
        }
        _ => {}
    }
}

fn chunk(shared: &Shared, out: &mpsc::UnboundedSender<Vec<u8>>, id: u32, data: &[u8]) {
    let Some(body) = lock(&shared.pending).get(&id).and_then(|flight| flight.body.clone()) else { return };
    match body.try_send(Ok(Bytes::copy_from_slice(data))) {
        Ok(()) => {}
        // A reader this far behind is not reading; the home stops rather than fill the phone.
        Err(mpsc::error::TrySendError::Full(_)) => stop(shared, out, id),
        Err(mpsc::error::TrySendError::Closed(_)) => {
            lock(&shared.pending).remove(&id);
        }
    }
}

async fn writer(
    shared: Arc<Shared>,
    mut sealer: Sealer,
    mut send: futures::channel::mpsc::Sender<Frame>,
    mut plain: mpsc::UnboundedReceiver<Vec<u8>>,
    mut tick: Instant,
) {
    let mut ended = shared.ended.subscribe();
    loop {
        let frame = tokio::select! {
            next = plain.recv() => {
                let Some(next) = next else { break };
                match sealer.seal(&next) {
                    Ok(sealed) => vec![Frame::Binary(sealed.into())],
                    Err(broken) => {
                        shared.end(LineFault::Closed { code: SEAL_BROKEN, reason: format!("the seal failed: {}", broken.0) });
                        break;
                    }
                }
            }
            () = shared.ack.notified() => acks(shared.unacked.swap(0, Ordering::SeqCst)).into_iter().map(Frame::Text).collect(),
            () = shared.w.timers.sleep_until(tick) => {
                tick = tick + shared.heartbeat.every;
                let unanswered = shared.unanswered.load(Ordering::SeqCst);
                if shared.counting() && unanswered >= shared.heartbeat.misses {
                    shared.end(LineFault::Closed { code: SILENT, reason: format!("the home stopped answering pings ({unanswered} missed)") });
                    break;
                }
                if shared.counting() && unanswered > 0 {
                    shared.status.set(LinkState::Slow);
                }
                shared.unanswered.fetch_add(1, Ordering::SeqCst);
                vec![Frame::Ping]
            }
            _ = ended.wait_for(|ended| *ended) => break,
        };
        let give_up = shared.w.clock.now() + shared.heartbeat.every * shared.heartbeat.misses;
        for frame in frame {
            tokio::select! {
                sent = send.send(frame) => {
                    if sent.is_err() {
                        shared.end(LineFault::Closed { code: 1006, reason: "the door stopped taking frames".into() });
                        return;
                    }
                }
                () = shared.w.timers.sleep_until(give_up) => {
                    shared.end(LineFault::Closed { code: SILENT, reason: "the door stopped reading".into() });
                    return;
                }
                _ = ended.wait_for(|ended| *ended) => return,
            }
        }
    }
    let _ = send.close().await;
}

async fn reader(shared: Arc<Shared>, mut opener: Opener, mut recv: futures::stream::BoxStream<'static, Frame>, out: mpsc::UnboundedSender<Vec<u8>>) {
    let fault = loop {
        match recv.next().await {
            Some(Frame::Binary(bytes)) => {
                shared.read(bytes.len());
                let plain = match opener.open(&bytes) {
                    Ok(plain) => plain,
                    Err(broken) => break LineFault::Closed { code: SEAL_BROKEN, reason: broken.0 },
                };
                match decode_plain(&plain) {
                    Some(Plain::Control(text)) => {
                        let Ok(control) = serde_json::from_str::<Value>(text) else { continue };
                        if control["t"] == "refused" {
                            break LineFault::Refused(control["reason"].as_str().unwrap_or("this phone is not paired").to_owned());
                        }
                        hear(&shared, &out, &control);
                    }
                    Some(Plain::Chunk { id, data }) => chunk(&shared, &out, id, data),
                    None => break LineFault::Closed { code: SEAL_BROKEN, reason: "a frame that is not one".into() },
                }
            }
            Some(Frame::Pong) => {
                shared.pong_seen.store(true, Ordering::SeqCst);
                shared.timed_out.store(false, Ordering::SeqCst);
                shared.unanswered.store(0, Ordering::SeqCst);
                shared.status.set(LinkState::Connected);
            }
            Some(Frame::Text(_) | Frame::Ping) => {}
            Some(Frame::Close(code, _)) => break LineFault::Closed { code, reason: "the line dropped".into() },
            None => break LineFault::Closed { code: 1006, reason: "the line ended".into() },
        }
    };
    shared.end(fault);
}

async fn handshake(cfg: &LineConfig, w: &World, url: &str) -> Result<(Socket, Sealer, Opener), LineFault> {
    let hello = PhoneHello::new(&cfg.fingerprint, w.random.as_ref()).map_err(LineFault::Seal)?;
    let deadline = w.clock.now() + cfg.deadlines.handshake;
    let welcomed = async {
        let mut socket = cfg.dial.dial(url).await.map_err(LineFault::Dial)?;
        socket.send.send(Frame::Binary(hello.hello().to_vec().into())).await.map_err(|_| LineFault::Dial("the door closed".into()))?;
        loop {
            match socket.recv.next().await {
                Some(Frame::Binary(welcome)) => return Ok((socket, welcome)),
                Some(Frame::Close(code, _)) => return Err(LineFault::Closed { code, reason: "the line dropped".into() }),
                Some(Frame::Text(_)) => return Err(LineFault::Dial("a text frame is not a welcome".into())),
                Some(Frame::Ping | Frame::Pong) => {}
                None => return Err(LineFault::Closed { code: 1006, reason: "the door closed".into() }),
            }
        }
    };
    let (socket, welcome) = tokio::select! {
        welcomed = welcomed => welcomed?,
        () = w.timers.sleep_until(deadline) => return Err(LineFault::Dial("the home did not answer the hello in time".into())),
    };
    let (sealer, opener) = hello.finish(&welcome).map_err(LineFault::Seal)?;
    Ok((socket, sealer, opener))
}

async fn connect(cfg: &LineConfig, w: &World, status: &Arc<Status>) -> Result<Conn, LineFault> {
    let mut last = LineFault::Dial("no door to try".into());
    for url in &cfg.doors {
        match handshake(cfg, w, url).await {
            Ok((socket, sealer, opener)) => {
                let shared = Arc::new(Shared {
                    pending: Mutex::new(HashMap::new()),
                    end: Mutex::new(None),
                    ended: watch::Sender::new(false),
                    unanswered: AtomicU32::new(0),
                    pong_seen: AtomicBool::new(false),
                    timed_out: AtomicBool::new(false),
                    unacked: AtomicUsize::new(0),
                    ack: Notify::new(),
                    status: status.clone(),
                    w: w.clone(),
                    heartbeat: cfg.heartbeat,
                    deadlines: cfg.deadlines,
                });
                // Unbounded so a stop never waits and keeps its place among the frames; each live request
                // or body has at most one frame here, so the callers bound it.
                let (out, plain) = mpsc::unbounded_channel();
                let tasks = [
                    tokio::spawn(writer(shared.clone(), sealer, socket.send, plain, w.clock.now() + cfg.heartbeat.every)),
                    tokio::spawn(reader(shared.clone(), opener, socket.recv, out.clone())),
                ];
                status.set(LinkState::Connected);
                return Ok(Conn { shared, out, next_id: AtomicU32::new(1), tasks });
            }
            Err(fault) => last = fault,
        }
    }
    status.fault(&last);
    Err(last)
}

pub struct Line {
    cfg: LineConfig,
    w: World,
    status: Arc<Status>,
    conn: tokio::sync::Mutex<Arc<Conn>>,
}

impl Line {
    /// Dials the doors nearest first and seals the first that welcomes as the fingerprint's home.
    ///
    /// # Errors
    /// The last door's fault when none does.
    pub async fn open(cfg: LineConfig, w: &World) -> Result<Line, LineFault> {
        let status = Arc::new(Status { state: watch::Sender::new(LinkState::Down { since: w.clock.wall() }), refused: Mutex::new(None), w: w.clone() });
        let conn = connect(&cfg, w, &status).await?;
        Ok(Line { cfg, w: w.clone(), status, conn: tokio::sync::Mutex::new(Arc::new(conn)) })
    }

    pub fn state(&self) -> watch::Receiver<LinkState> {
        self.status.state.subscribe()
    }

    /// The live socket, redialed once when it has died; every request that finds it dead waits on the
    /// one redial.
    async fn conn(&self) -> Result<Arc<Conn>, LineFault> {
        let mut conn = self.conn.lock().await;
        if let Some(reason) = lock(&self.status.refused).clone() {
            return Err(LineFault::Refused(reason));
        }
        if conn.shared.is_dead() {
            *conn = Arc::new(connect(&self.cfg, &self.w, &self.status).await?);
        }
        Ok(conn.clone())
    }

    /// Sends `r` to the home and waits for its answer's head, as long as `Deadlines::head_for` allows.
    ///
    /// # Errors
    /// The line could not be redialed, ended before the head, or the head did not come in time.
    pub async fn request(&self, r: Request) -> Result<Answer, LineFault> {
        let conn = self.conn().await?;
        let shared = &conn.shared;
        let id = conn.next_id.fetch_add(1, Ordering::SeqCst);
        let headers: serde_json::Map<String, Value> = r.headers.iter().map(|(k, v)| (k.to_ascii_lowercase(), Value::String(v.clone()))).collect();
        let mut frame = json!({ "t": "req", "id": id, "method": r.method, "path": r.path, "headers": headers });
        if let Some(body) = &r.body {
            frame["body"] = Value::String(STANDARD.encode(body));
        }
        let plain = encode_control(&frame.to_string());
        // Sealing it would fail and end the line for every request on it.
        if plain.len() > SEAL_FRAME_BOUND {
            return Err(LineFault::Seal(SealBroken("a request larger than the seal carries".into())));
        }
        let (head, answered) = oneshot::channel();
        lock(&shared.pending).insert(id, Pending { head: Some(head), body: None });
        if conn.out.send(plain).is_err() {
            lock(&shared.pending).remove(&id);
            return Err(shared.closed());
        }
        let deadline = self.w.clock.now() + shared.deadlines.head_for(&r.method, &r.path, r.body.as_ref().map_or(0, Bytes::len));
        tokio::select! {
            answer = answered => answer.unwrap_or_else(|_| Err(shared.closed())),
            () = self.w.timers.sleep_until(deadline) => {
                shared.timed_out.store(true, Ordering::SeqCst);
                stop(shared, &conn.out, id);
                Err(LineFault::Timeout { what: "the answer's head" })
            }
        }
    }
}
