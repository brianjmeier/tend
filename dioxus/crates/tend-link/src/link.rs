//! D10: one connection actor per machine. It owns the machine's liveness, read from bytes seen and
//! answered probes, never from a slow request (KI-6): a request past its deadline probes the link,
//! and only a probe that hears no bytes back redials. Calls carry request ids, so a call in flight
//! when a connection drops is sent again on the next one and the far end (`serve`) runs it once.
//! Streams resume from the last revision they delivered. Request ids live here and nowhere else.
//!
//! Every message is one JSON line on a lane's channel; the shapes are a contract between two builds.

use std::collections::hash_map::Entry;
use std::collections::{HashMap, VecDeque};
use std::fmt;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::channel::{mpsc, oneshot};
use futures::future::{BoxFuture, Either, pending, select};
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;
use tend_wire::next::LinkState;
use tend_world::{At, Instant};
use tokio::sync::watch;

use crate::{Bytes, Channel, Lane, LinkFault, MachineId, Pipe, World};

/// How long a request waits for its answer before it is given up and the link probed.
pub const DEADLINE: Duration = Duration::from_secs(30);
/// How long a probe waits for any byte back before the link redials.
pub const PROBE_WAIT: Duration = Duration::from_secs(10);
/// How long the control lane may be quiet before the link probes it.
const PING_AFTER: Duration = Duration::from_secs(60);
const REDIAL: [u64; 6] = [1, 2, 4, 8, 16, 30];
/// How many finished answers the far end keeps for calls sent again.
const KEPT: usize = 4096;

/// Where a stream stands: frames past it are new to its reader.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct Revision(pub u64);

/// A procedure to run on the machine.
#[derive(Debug, Clone, PartialEq)]
pub struct Request {
    pub procedure: String,
    pub input: Value,
}

/// One revision of what a machine streams.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Frame {
    pub revision: Revision,
    pub body: Value,
}

/// Why a call to a machine did not get its answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "reason", rename_all = "camelCase", deny_unknown_fields)]
pub enum Reason {
    SignedOut,
    Unreachable,
    Refused {
        why: String,
    },
    /// Sent, unanswered within the deadline; it may have run.
    Deadline,
}

impl From<LinkFault> for Reason {
    fn from(fault: LinkFault) -> Reason {
        match fault {
            LinkFault::SignedOut => Reason::SignedOut,
            LinkFault::Unreachable => Reason::Unreachable,
            LinkFault::Refused(why) => Reason::Refused { why },
        }
    }
}

/// A call's link failure as it crosses the wire: the machine, the procedure, why, and how long the
/// call waited. Its words name the machine and the procedure, never the caller's own daemon.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CallFault {
    #[serde(serialize_with = "machine_out", deserialize_with = "machine_in")]
    pub machine: MachineId,
    pub procedure: String,
    pub reason: Reason,
    #[serde(with = "tend_wire::next::ms")]
    pub waited: Duration,
}

fn machine_out<S: Serializer>(m: &MachineId, s: S) -> Result<S::Ok, S::Error> {
    s.serialize_str(m.as_str())
}

fn machine_in<'de, D: Deserializer<'de>>(d: D) -> Result<MachineId, D::Error> {
    MachineId::parse(&String::deserialize(d)?).map_err(serde::de::Error::custom)
}

impl fmt::Display for CallFault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let CallFault { machine, procedure, .. } = self;
        match &self.reason {
            Reason::SignedOut => write!(f, "{machine} is signed out, so {procedure} did not reach it; sign in to {machine} again"),
            Reason::Unreachable => write!(f, "the link to {machine} is down, so {procedure} got no answer"),
            Reason::Refused { why } => write!(f, "{machine} refused {procedure}: {why}"),
            Reason::Deadline => write!(f, "{machine} did not answer {procedure} within {} s; it may have run", self.waited.as_secs()),
        }
    }
}

impl std::error::Error for CallFault {}

#[derive(Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum ToFar {
    Call { id: String, procedure: String, input: Value },
    Ping,
    From { revision: Revision },
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum FromFar {
    Answer { id: String, output: Value },
    Refused { id: String, why: String },
    Pong,
    Frame { revision: Revision, body: Value },
}

fn line(message: &impl Serialize) -> Bytes {
    let mut bytes = serde_json::to_vec(message).unwrap_or_default();
    bytes.push(b'\n');
    Bytes::from(bytes)
}

/// Bytes in, whole messages out. shortcut: a line that does not decode is dropped unseen, so a call
/// it answered waits out its deadline; log it once D7's log reaches this crate.
#[derive(Default)]
struct Lines(Vec<u8>);

impl Lines {
    fn push<T: DeserializeOwned>(&mut self, bytes: &[u8]) -> Vec<T> {
        self.0.extend_from_slice(bytes);
        let mut messages = Vec::new();
        while let Some(end) = self.0.iter().position(|b| *b == b'\n') {
            let whole: Vec<u8> = self.0.drain(..=end).collect();
            messages.extend(serde_json::from_slice(&whole[..end]).ok());
        }
        messages
    }
}

fn redial_after(tries: usize) -> Duration {
    Duration::from_secs(REDIAL[tries.min(REDIAL.len() - 1)])
}

type Answer = oneshot::Sender<Result<Value, Reason>>;

enum Ask {
    Call { id: String, line: Bytes, answer: Answer },
    GaveUp { id: String },
}

/// The link to one machine. Dropping it ends the actor and its connections.
pub struct Link {
    machine: MachineId,
    pipe: Arc<dyn Pipe>,
    w: World,
    asks: mpsc::UnboundedSender<Ask>,
    state: watch::Receiver<LinkState>,
}

impl Link {
    /// Starts the machine's actor on the current tokio runtime; it dials the control lane at once.
    pub fn start(m: MachineId, pipe: Arc<dyn Pipe>, w: World) -> Link {
        let (asks, asked) = mpsc::unbounded();
        let (said, state) = watch::channel(LinkState::Down { since: w.clock.wall() });
        let actor = Actor {
            machine: m.clone(),
            pipe: pipe.clone(),
            w: w.clone(),
            state: said,
            asks: asked,
            wire: None,
            lines: Lines::default(),
            pending: HashMap::new(),
            heard: w.clock.now(),
            probe: None,
            failed: None,
            lost_since: None,
            redial_at: w.clock.now(),
            tries: 0,
        };
        tokio::spawn(actor.run());
        Link { machine: m, pipe, w, asks, state }
    }

    pub fn state(&self) -> watch::Receiver<LinkState> {
        self.state.clone()
    }

    /// Runs `r` on the machine. A call made while the machine cannot be reached fails at once; one
    /// in flight across a reconnect is sent again under its id; one unanswered past `DEADLINE` fails
    /// `Deadline` and probes the link.
    pub async fn request(&self, r: Request) -> Result<Value, CallFault> {
        let started = self.w.clock.now();
        let id = self.w.ids.mint().as_str().to_owned();
        let fault = |reason| CallFault { machine: self.machine.clone(), procedure: r.procedure.clone(), reason, waited: self.w.clock.now().since(started) };
        let (answer, answered) = oneshot::channel();
        let call = line(&ToFar::Call { id: id.clone(), procedure: r.procedure.clone(), input: r.input.clone() });
        if self.asks.unbounded_send(Ask::Call { id: id.clone(), line: call, answer }).is_err() {
            return Err(fault(Reason::Unreachable));
        }
        match select(answered, self.w.timers.sleep_until(started + DEADLINE)).await {
            Either::Left((Ok(Ok(output)), _)) => Ok(output),
            Either::Left((Ok(Err(reason)), _)) => Err(fault(reason)),
            Either::Left((Err(_), _)) => Err(fault(Reason::Unreachable)),
            Either::Right(((), _)) => {
                let _ = self.asks.unbounded_send(Ask::GaveUp { id });
                Err(CallFault { waited: DEADLINE, ..fault(Reason::Deadline) })
            }
        }
    }

    /// Every frame past `from`, across reconnects: each redial asks from the last frame delivered.
    pub fn stream(&self, from: Revision) -> BoxStream<'_, Frame> {
        async_stream::stream! {
            let mut at = from;
            let mut tries = 0;
            loop {
                let opened = match self.pipe.open(&self.machine, Lane::Streams).await {
                    Ok(mut channel) => channel.outgoing.send(line(&ToFar::From { revision: at })).await.map(|()| channel),
                    Err(fault) => Err(fault),
                };
                let Ok(Channel { mut incoming, .. }) = opened else {
                    self.w.timers.sleep_until(self.w.clock.now() + redial_after(tries)).await;
                    tries += 1;
                    continue;
                };
                tries = 0;
                let mut lines = Lines::default();
                while let Some(bytes) = incoming.next().await {
                    for message in lines.push(&bytes) {
                        if let FromFar::Frame { revision, body } = message && revision > at {
                            at = revision;
                            yield Frame { revision, body };
                        }
                    }
                }
            }
        }
        .boxed()
    }
}

struct Pending {
    line: Bytes,
    answer: Answer,
}

enum Event {
    Ask(Option<Ask>),
    Bytes(Bytes),
    Lost,
    Tick,
}

struct Actor {
    machine: MachineId,
    pipe: Arc<dyn Pipe>,
    w: World,
    state: watch::Sender<LinkState>,
    asks: mpsc::UnboundedReceiver<Ask>,
    wire: Option<Channel>,
    lines: Lines,
    pending: HashMap<String, Pending>,
    heard: Instant,
    /// When the probe out now was sent.
    probe: Option<Instant>,
    /// Why the last dial failed, until one succeeds.
    failed: Option<Reason>,
    lost_since: Option<At>,
    redial_at: Instant,
    tries: usize,
}

impl Actor {
    async fn run(mut self) {
        loop {
            if self.wire.is_none() && self.w.clock.now() >= self.redial_at {
                self.dial().await;
            }
            let wake = match (&self.wire, self.probe) {
                (None, _) => self.redial_at,
                (Some(_), Some(sent)) => sent + PROBE_WAIT,
                (Some(_), None) => self.heard + PING_AFTER,
            };
            let event = {
                let heard = match &mut self.wire {
                    Some(wire) => wire.incoming.next().map(|bytes| bytes.map_or(Event::Lost, Event::Bytes)).left_future(),
                    None => pending().right_future(),
                };
                let asked = self.asks.next().map(Event::Ask);
                let tick = self.w.timers.sleep_until(wake).map(|()| Event::Tick);
                tokio::select! {
                    event = heard => event,
                    event = asked => event,
                    event = tick => event,
                }
            };
            match event {
                Event::Ask(None) => return,
                Event::Ask(Some(Ask::Call { id, line, answer })) => self.call(id, line, answer).await,
                Event::Ask(Some(Ask::GaveUp { id })) => {
                    self.pending.remove(&id);
                    if self.probe.is_none() {
                        self.send_probe().await;
                    }
                }
                Event::Bytes(bytes) => self.heard(&bytes),
                Event::Lost => self.lose(),
                Event::Tick => self.tick().await,
            }
        }
    }

    async fn dial(&mut self) {
        match self.pipe.open(&self.machine, Lane::Control).await {
            Ok(wire) => {
                self.wire = Some(wire);
                self.lines = Lines::default();
                self.heard = self.w.clock.now();
                (self.probe, self.failed, self.lost_since, self.tries) = (None, None, None, 0);
                self.state.send_replace(LinkState::Connected);
                self.pending.retain(|_, call| !call.answer.is_canceled());
                let resend: Vec<Bytes> = self.pending.values().map(|call| call.line.clone()).collect();
                for line in resend {
                    self.send(line).await;
                }
            }
            Err(fault) => {
                let reason = Reason::from(fault);
                let since = *self.lost_since.get_or_insert_with(|| self.w.clock.wall());
                self.state.send_replace(if reason == Reason::SignedOut { LinkState::SignedOut } else { LinkState::Down { since } });
                for (_, call) in self.pending.drain() {
                    let _ = call.answer.send(Err(reason.clone()));
                }
                self.failed = Some(reason);
                self.redial_at = self.w.clock.now() + redial_after(self.tries);
                self.tries += 1;
            }
        }
    }

    async fn call(&mut self, id: String, line: Bytes, answer: Answer) {
        if let (None, Some(reason)) = (&self.wire, &self.failed) {
            let _ = answer.send(Err(reason.clone()));
            return;
        }
        self.pending.insert(id, Pending { line: line.clone(), answer });
        self.send(line).await;
    }

    /// A send that fails drops the connection; what is pending goes again on the next one.
    async fn send(&mut self, line: Bytes) {
        if let Some(wire) = &mut self.wire
            && wire.outgoing.send(line).await.is_err()
        {
            self.lose();
        }
    }

    async fn send_probe(&mut self) {
        if self.wire.is_some() {
            self.probe = Some(self.w.clock.now());
            self.send(line(&ToFar::Ping)).await;
        }
    }

    fn heard(&mut self, bytes: &[u8]) {
        self.heard = self.w.clock.now();
        self.probe = None;
        for message in self.lines.push(bytes) {
            let (id, answered) = match message {
                FromFar::Answer { id, output } => (id, Ok(output)),
                FromFar::Refused { id, why } => (id, Err(Reason::Refused { why })),
                FromFar::Pong | FromFar::Frame { .. } => continue,
            };
            if let Some(call) = self.pending.remove(&id) {
                let _ = call.answer.send(answered);
            }
        }
    }

    /// The connection is gone: redial at once.
    fn lose(&mut self) {
        self.wire = None;
        self.lost_since.get_or_insert_with(|| self.w.clock.wall());
        self.redial_at = self.w.clock.now();
    }

    async fn tick(&mut self) {
        let now = self.w.clock.now();
        match self.probe {
            Some(sent) if now >= sent + PROBE_WAIT => self.lose(),
            None if self.wire.is_some() && now >= self.heard + PING_AFTER => self.send_probe().await,
            _ => {}
        }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What a machine does for the links to it: runs calls (a refusal in its own words) and streams the
/// frames past a revision.
pub trait Served: Send + Sync + 'static {
    fn call(&self, r: Request) -> BoxFuture<'static, Result<Value, String>>;
    fn frames(&self, from: Revision) -> BoxStream<'static, Frame>;
}

enum Kept {
    Running(Vec<mpsc::UnboundedSender<Bytes>>),
    Done(Bytes),
}

#[derive(Default)]
struct Calls {
    by_id: HashMap<String, Kept>,
    done: VecDeque<String>,
}

/// The far end of every link to this machine: `ends` are the channels opened to it, each with its
/// lane. A call sent again under an id it has seen is answered from the run already under way or
/// done, never run twice.
pub async fn serve(mut ends: BoxStream<'static, (Lane, Channel)>, served: Arc<dyn Served>) {
    let calls = Arc::new(Mutex::new(Calls::default()));
    while let Some((lane, channel)) = ends.next().await {
        match lane {
            Lane::Control => drop(tokio::spawn(control(channel, served.clone(), calls.clone()))),
            Lane::Streams => drop(tokio::spawn(frames(channel, served.clone()))),
            Lane::Bulk => {}
        }
    }
}

async fn control(Channel { mut incoming, mut outgoing }: Channel, served: Arc<dyn Served>, calls: Arc<Mutex<Calls>>) {
    let (to_near, mut sending) = mpsc::unbounded::<Bytes>();
    tokio::spawn(async move {
        while let Some(bytes) = sending.next().await {
            if outgoing.send(bytes).await.is_err() {
                return;
            }
        }
    });
    let mut lines = Lines::default();
    while let Some(bytes) = incoming.next().await {
        for message in lines.push(&bytes) {
            match message {
                ToFar::Ping => drop(to_near.unbounded_send(line(&FromFar::Pong))),
                ToFar::Call { id, procedure, input } => {
                    let mut held = lock(&calls);
                    match held.by_id.entry(id.clone()) {
                        Entry::Occupied(mut kept) => match kept.get_mut() {
                            Kept::Done(answer) => drop(to_near.unbounded_send(answer.clone())),
                            Kept::Running(waiting) => waiting.push(to_near.clone()),
                        },
                        Entry::Vacant(slot) => {
                            slot.insert(Kept::Running(vec![to_near.clone()]));
                            tokio::spawn(run(id, Request { procedure, input }, served.clone(), calls.clone()));
                        }
                    }
                }
                ToFar::From { .. } => {}
            }
        }
    }
}

async fn run(id: String, r: Request, served: Arc<dyn Served>, calls: Arc<Mutex<Calls>>) {
    let answer = match served.call(r).await {
        Ok(output) => line(&FromFar::Answer { id: id.clone(), output }),
        Err(why) => line(&FromFar::Refused { id: id.clone(), why }),
    };
    let waiting = {
        let mut held = lock(&calls);
        let waiting = match held.by_id.insert(id.clone(), Kept::Done(answer.clone())) {
            Some(Kept::Running(waiting)) => waiting,
            _ => Vec::new(),
        };
        held.done.push_back(id);
        while held.done.len() > KEPT {
            if let Some(old) = held.done.pop_front() {
                held.by_id.remove(&old);
            }
        }
        waiting
    };
    for near in waiting {
        let _ = near.unbounded_send(answer.clone());
    }
}

async fn frames(Channel { mut incoming, mut outgoing }: Channel, served: Arc<dyn Served>) {
    let mut lines = Lines::default();
    let from = loop {
        let Some(bytes) = incoming.next().await else { return };
        if let Some(ToFar::From { revision }) = lines.push(&bytes).into_iter().next() {
            break revision;
        }
    };
    let mut frames = served.frames(from);
    while let Some(Frame { revision, body }) = frames.next().await {
        if outgoing.send(line(&FromFar::Frame { revision, body })).await.is_err() {
            return;
        }
    }
}
