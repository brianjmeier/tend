//! One phone's pipe: the seal's handshake for any phone that pins this home, then every sealed
//! request answered, a paired phone's by the home's daemon as the person's app. Only the home signs
//! a phone out, sealed and before it closes: the relay can forge a close, never a sealed refusal.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures::channel::mpsc::Sender;
use futures::{SinkExt, StreamExt};
use http_body_util::{BodyExt, Full};
use hyper_util::rt::TokioIo;
use serde_json::{Value, json};
use tend_line::seal::{Plain, Sealer, decode_plain, encode_chunk, encode_control};
use tend_line::{Frame, SEAL_BROKEN, SEAL_REFUSED, SILENT, Socket};
use tend_world::Bytes;
use tokio::net::UnixStream;
use tokio::sync::mpsc;
use tokio::task::{self, AbortHandle, JoinSet};

use crate::{DeviceId, Gateway, Inner, PairOffer, SIGNED_OUT, lock};

/// How long a phone has to say hello once its pipe opens.
pub const HANDSHAKE: Duration = Duration::from_secs(10);
/// Answers one phone may have running; past it the door answers busy.
pub const IN_FLIGHT: usize = 16;
const REUSED: &str = "This phone already has a request with that id in flight.";
const CHUNK: usize = 64 * 1024;
/// Headers that belong to one hop or to the phone's own credentials, never carried to the daemon.
const DROPPED: &[&str] = &[
    "authorization",
    "cookie",
    "host",
    "connection",
    "keep-alive",
    "transfer-encoding",
    "upgrade",
    "content-length",
    "x-forwarded-for",
    "x-forwarded-host",
    "x-forwarded-proto",
];

struct Request {
    method: String,
    path: String,
    headers: Vec<(String, String)>,
    body: Bytes,
}

enum Answering {
    Local(u16, Value),
    /// To the daemon, as the person's app when `as_app`, else with no credential.
    Daemon(Request, bool),
}

fn error(message: &str, code: &str) -> Value {
    json!({ "error": { "message": message, "code": code } })
}

/// A `req` control's request and the bearer it carried; `None` for a control that is not one.
fn request_of(control: &Value) -> Option<(Request, Option<String>)> {
    let headers = control["headers"].as_object()?;
    let bearer = headers.get("authorization").and_then(Value::as_str).and_then(|value| value.strip_prefix("Bearer ")).map(str::to_owned);
    let headers = headers
        .iter()
        .filter(|(name, _)| !DROPPED.contains(&name.to_ascii_lowercase().as_str()))
        .filter_map(|(name, value)| Some((name.clone(), value.as_str()?.to_owned())))
        .collect();
    let body = match control["body"].as_str() {
        Some(text) => Bytes::from(STANDARD.decode(text).ok()?),
        None => Bytes::new(),
    };
    Some((Request { method: control["method"].as_str()?.to_owned(), path: control["path"].as_str()?.to_owned(), headers, body }, bearer))
}

/// A paired phone this door has heard from, counted connected while the door is open.
struct Held {
    inner: Arc<Inner>,
    id: DeviceId,
}

impl Held {
    fn new(inner: &Arc<Inner>, id: DeviceId) -> Held {
        *lock(&inner.connected).entry(id.clone()).or_default() += 1;
        Held { inner: inner.clone(), id }
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        if let Some(open) = lock(&self.inner.connected).get_mut(&self.id) {
            *open = open.saturating_sub(1);
        }
    }
}

async fn close(send: &mut Sender<Frame>, code: u16) {
    // A pipe already gone has nobody left to tell.
    let _ = send.send(Frame::Close(code, String::new())).await;
}

async fn sealed(send: &mut Sender<Frame>, sealer: &mut Sealer, plain: &[u8]) -> bool {
    match sealer.seal(plain) {
        Ok(frame) => send.send(Frame::Binary(frame.into())).await.is_ok(),
        Err(_) => false,
    }
}

/// Signs the phone out: the sealed refusal, then the close.
async fn refuse(send: &mut Sender<Frame>, sealer: &mut Sealer) {
    let refusal = encode_control(&json!({ "t": "refused", "reason": SIGNED_OUT }).to_string());
    if sealed(send, sealer, &refusal).await {
        close(send, SEAL_REFUSED).await;
    }
}

async fn first_binary(recv: &mut futures::stream::BoxStream<'static, Frame>) -> Option<Bytes> {
    loop {
        match recv.next().await? {
            Frame::Binary(bytes) => return Some(bytes),
            Frame::Close(..) => return None,
            Frame::Text(_) | Frame::Ping | Frame::Pong => {}
        }
    }
}

/// A frame an answer gives the door to seal; its last one names the task that gave it.
struct Said {
    frame: Vec<u8>,
    last_of: Option<task::Id>,
}

async fn head(out: &mpsc::Sender<Said>, id: u32, status: u16, headers: &serde_json::Map<String, Value>) -> bool {
    let frame = encode_control(&json!({ "t": "res", "id": id, "status": status, "headers": headers }).to_string());
    out.send(Said { frame, last_of: None }).await.is_ok()
}

async fn body(out: &mpsc::Sender<Said>, id: u32, data: &[u8]) -> bool {
    for piece in data.chunks(CHUNK) {
        if out.send(Said { frame: encode_chunk(id, piece), last_of: None }).await.is_err() {
            return false;
        }
    }
    true
}

async fn end(out: &mpsc::Sender<Said>, id: u32, kind: &str) {
    let frame = encode_control(&json!({ "t": kind, "id": id }).to_string());
    // The door ending first means the phone is gone too.
    let _ = out.send(Said { frame, last_of: Some(task::id()) }).await;
}

async fn local(out: &mpsc::Sender<Said>, id: u32, status: u16, answer: &Value) {
    let headers = serde_json::Map::from_iter([("content-type".to_owned(), Value::from("application/json"))]);
    if head(out, id, status, &headers).await && body(out, id, answer.to_string().as_bytes()).await {
        end(out, id, "end").await;
    }
}

/// `request` to the daemon and its answer back to the phone, streamed as it comes.
async fn forward(inner: &Inner, out: &mpsc::Sender<Said>, id: u32, request: Request, as_app: bool) {
    let unavailable = || error("Tend at home is not running its daemon now.", "unavailable");
    let Ok(stream) = UnixStream::connect(&inner.daemon.socket).await else { return local(out, id, 502, &unavailable()).await };
    let Ok((mut sender, connection)) = hyper::client::conn::http1::handshake(TokioIo::new(stream)).await else {
        return local(out, id, 502, &unavailable()).await;
    };
    let mut built = hyper::Request::builder().method(request.method.as_str()).uri(request.path.as_str()).header("host", "tend.local");
    for (name, value) in &request.headers {
        built = built.header(name, value);
    }
    if as_app {
        built = built.header("authorization", format!("Bearer {}", inner.daemon.app));
    }
    let Ok(built) = built.body(Full::new(request.body)) else { return local(out, id, 400, &error("That request is not one HTTP carries.", "invalid")).await };
    let relay = async move {
        let Ok(response) = sender.send_request(built).await else { return local(out, id, 502, &unavailable()).await };
        let headers = response.headers().iter().filter_map(|(name, value)| Some((name.as_str().to_owned(), Value::from(value.to_str().ok()?)))).collect();
        if !head(out, id, response.status().as_u16(), &headers).await {
            return;
        }
        let mut answer = response.into_body();
        while let Some(frame) = answer.frame().await {
            let Ok(frame) = frame else { return end(out, id, "abort").await };
            if let Some(data) = frame.data_ref()
                && !body(out, id, data).await
            {
                return;
            }
        }
        end(out, id, "end").await;
    };
    // The connection ends once the relay lets its sender go; a failure on it reaches the relay.
    let ((), _) = tokio::join!(relay, connection);
}

fn offer_of(offered: &[u8]) -> Option<PairOffer> {
    let offer = serde_json::from_slice::<Value>(offered).ok()?;
    Some(PairOffer { code: offer["code"].as_str()?.to_owned(), name: offer["name"].as_str()?.to_owned() })
}

async fn answer(gateway: Gateway, out: mpsc::Sender<Said>, id: u32, answering: Answering) {
    match answering {
        Answering::Local(status, answer) => local(&out, id, status, &answer).await,
        Answering::Daemon(request, as_app) => forward(&gateway.0, &out, id, request, as_app).await,
    }
}

/// What one sealed control asks of the door.
enum Heard {
    Nothing,
    Abort(u32),
    Answer(u32, Answering),
    SignOut,
    Broken,
}

impl Gateway {
    /// Serves one phone's pipe until it ends, the phone is signed out, or phone access goes off.
    pub async fn door(&self, socket: Socket) {
        let Socket { mut send, mut recv } = socket;
        let mut gate = self.0.gate.subscribe();
        let seal = {
            let gate = gate.borrow_and_update();
            gate.enabled.then(|| gate.seal.clone())
        };
        let Some(seal) = seal else { return close(&mut send, SILENT).await };
        let w = &self.0.w;
        let hello = tokio::select! {
            hello = first_binary(&mut recv) => hello,
            () = w.timers.sleep_until(w.clock.now() + HANDSHAKE) => None,
        };
        let Some(hello) = hello else { return close(&mut send, SILENT).await };
        let Ok((welcome, mut sealer, mut opener)) = seal.welcome(&hello, w.random.as_ref()) else { return close(&mut send, SEAL_REFUSED).await };
        if send.send(Frame::Binary(welcome.into())).await.is_err() {
            return;
        }
        let (out, mut plain) = mpsc::channel::<Said>(64);
        let mut answers = JoinSet::new();
        let mut flights: HashMap<u32, AbortHandle> = HashMap::new();
        let mut held: Option<Held> = None;
        loop {
            tokio::select! {
                // Finished answers leave before the next request is counted, and a revocation is
                // heard before anything else the phone sends.
                biased;
                Some(joined) = answers.join_next_with_id() => {
                    let task = joined.map_or_else(|failed| failed.id(), |(task, ())| task);
                    flights.retain(|_, flight| flight.id() != task);
                }
                changed = gate.changed() => {
                    let Ok(()) = changed else { return };
                    let (open, signed_out) = {
                        let gate = gate.borrow_and_update();
                        let signed_out = held.as_ref().is_some_and(|held| !gate.devices.iter().any(|device| device.id == held.id));
                        (gate.enabled && Arc::ptr_eq(&gate.seal, &seal), signed_out)
                    };
                    match (open, signed_out) {
                        (false, _) => return close(&mut send, SILENT).await,
                        (true, true) => return refuse(&mut send, &mut sealer).await,
                        (true, false) => {}
                    }
                }
                Some(said) = plain.recv() => {
                    // Its flight leaves before the phone can hear it ended, so the request that
                    // hearing sends is never counted against an answer the phone knows is over.
                    if let Some(task) = said.last_of {
                        flights.retain(|_, flight| flight.id() != task);
                    }
                    if !sealed(&mut send, &mut sealer, &said.frame).await {
                        return close(&mut send, SEAL_BROKEN).await;
                    }
                }
                frame = recv.next() => match frame {
                    Some(Frame::Binary(bytes)) => {
                        let control = opener.open(&bytes).ok().and_then(|text| match decode_plain(&text) {
                            Some(Plain::Control(text)) => serde_json::from_str::<Value>(text).ok(),
                            Some(Plain::Chunk { .. }) => Some(Value::Null),
                            None => None,
                        });
                        let heard = match control {
                            Some(control) => self.hear(&control, flights.len() >= IN_FLIGHT, &mut held).await,
                            None => Heard::Broken,
                        };
                        match heard {
                            Heard::Nothing => {}
                            Heard::Abort(id) => flights.remove(&id).iter().for_each(AbortHandle::abort),
                            Heard::Answer(id, _) if flights.contains_key(&id) => {
                                answers.spawn(answer(self.clone(), out.clone(), id, Answering::Local(409, error(REUSED, "invalid"))));
                            }
                            Heard::Answer(id, answering) => {
                                flights.insert(id, answers.spawn(answer(self.clone(), out.clone(), id, answering)));
                            }
                            Heard::SignOut => return refuse(&mut send, &mut sealer).await,
                            Heard::Broken => return close(&mut send, SEAL_BROKEN).await,
                        }
                    }
                    Some(Frame::Text(_) | Frame::Ping | Frame::Pong) => {}
                    Some(Frame::Close(..)) | None => return,
                },
            }
        }
    }

    async fn hear(&self, control: &Value, busy: bool, held: &mut Option<Held>) -> Heard {
        let Some(id) = control["id"].as_u64().and_then(|id| u32::try_from(id).ok()) else { return Heard::Nothing };
        match control["t"].as_str() {
            Some("abort") => Heard::Abort(id),
            Some("req") => match request_of(control) {
                None => Heard::Broken,
                Some((request, bearer)) => self.route(id, request, bearer, busy, held).await,
            },
            _ => Heard::Nothing,
        }
    }

    async fn route(&self, id: u32, request: Request, bearer: Option<String>, busy: bool, held: &mut Option<Held>) -> Heard {
        let path = request.path.split('?').next().unwrap_or_default().to_owned();
        let answering = match (request.method.as_str(), path.as_str(), bearer) {
            _ if busy => Answering::Local(503, error("Tend at home is answering all it takes from this phone; try again.", "busy")),
            ("POST", "/v1/pair", _) => match offer_of(&request.body) {
                None => Answering::Local(400, error("A pairing offer takes a code and a name.", "invalid")),
                Some(offer) => match self.paired(offer).await {
                    Ok((device, done)) => {
                        self.hold(held, device);
                        Answering::Local(200, Value::Object(done.fields().clone()))
                    }
                    Err(refusal) => Answering::Local(403, error(&refusal.why, "denied")),
                },
            },
            ("GET", "/v1/health", _) => Answering::Daemon(request, false),
            (_, _, None) => Answering::Local(401, error("This phone is not paired with Tend.", "unpaired")),
            (_, _, Some(bearer)) => {
                let device = self.0.gate.borrow().holder(&bearer).map(|device| device.id.clone());
                let Some(device) = device else { return Heard::SignOut };
                self.seen(&device);
                self.hold(held, device);
                Answering::Daemon(request, true)
            }
        };
        Heard::Answer(id, answering)
    }

    /// Counts `device` connected on this door, the one phone it holds from now on.
    fn hold(&self, held: &mut Option<Held>, device: DeviceId) {
        if held.as_ref().is_none_or(|held| held.id != device) {
            *held = Some(Held::new(&self.0, device));
        }
    }

    fn seen(&self, device: &DeviceId) {
        let at = self.0.w.clock.wall();
        // Last seen is for the status; it wakes no door.
        self.0.gate.send_if_modified(|gate| {
            if let Some(known) = gate.devices.iter_mut().find(|known| known.id == *device) {
                known.last_seen_at = Some(at);
            }
            false
        });
        self.keep_seen();
    }
}
