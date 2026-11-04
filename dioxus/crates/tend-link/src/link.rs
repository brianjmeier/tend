//! D10: one connection actor per machine. It owns the machine's liveness, read from bytes seen and
//! answered probes, never from a slow request (KI-6): a request past its deadline probes the link,
//! and only a probe that hears no bytes back redials. Calls carry request ids, so a call in flight
//! when a connection drops is sent again on the next one and the far end (`serve`) runs it once.
//! Streams resume from the last revision they delivered. Request ids live here and nowhere else.
//!
//! Its named states carry the TS link's meanings. Slow: a probe has gone a heartbeat unanswered on a
//! connection that spoke (TS `heartbeat-missed`); calls still go. Devbox busy: a lane the far end
//! took has said nothing for a heartbeat, so the machine is reached and its daemon too slow to answer
//! (TS's health check timing out on a running service); it is not down, so nobody starts the daemon
//! again over it. Updating: this daemon is moving the machine onto another build, held across the far
//! daemon going until the new one answers on a fresh connection, or the update is called off.
//!
//! The link's credential is D10's: the pipe carries its line on every lane and the machine reached
//! checks it with `LinkCredential::proves` before it hands the lane to `serve` (P7's `ends`). `serve`
//! answers one authenticated link: a call is the person's only when the near daemon says so,
//! otherwise the hand of the machine at the link's other end.
//!
//! Every message is one JSON line on a lane's channel; the shapes are a contract between two builds.

use std::collections::hash_map::Entry;
use std::collections::{HashMap, VecDeque};
use std::fmt;
use std::pin::pin;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::channel::{mpsc, oneshot};
use futures::future::{AbortHandle, Abortable, BoxFuture, Either, pending, select};
use futures::stream::{self, BoxStream, FuturesUnordered};
use futures::{FutureExt, StreamExt};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use subtle::ConstantTimeEq;
use tend_wire::next::{Hand, LinkState, MachineFault, MachineReason};
use tend_world::{At, Instant};
use tokio::sync::watch;

use crate::{Bytes, Channel, FarEnds, Lane, LinkFault, MachineId, Pipe, World};

/// How long a request waits for its answer before it is given up and the link probed.
pub const DEADLINE: Duration = Duration::from_secs(30);
/// How long a probe waits for any byte back before the link redials.
pub const PROBE_WAIT: Duration = Duration::from_secs(10);
/// How long a probe, or a fresh lane's first ping, goes unanswered before the link reads slow, or the
/// machine busy: one heartbeat, as TS spaced them.
pub const SLOW_AFTER: Duration = Duration::from_secs(5);
/// How long the control lane may be quiet before the link probes it.
const PING_AFTER: Duration = Duration::from_secs(60);
/// How long an update may keep the far daemon gone before the link reads down after all.
const UPDATE_PATIENCE: Duration = Duration::from_secs(120);
const REDIAL: [u64; 6] = [1, 2, 4, 8, 16, 30];
/// A call line this long or longer goes on the bulk lane.
const BULK_AT: usize = 256 * 1024;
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

/// The link's credential: drawn once per daemon start and held in memory on both ends, never in a
/// file or on a command line. The near end's pipe sends its `line` first on every lane, over the
/// lane itself; the far end hands a lane on only once `proves` accepts what it sent.
#[derive(Clone)]
pub struct LinkCredential(String);

impl LinkCredential {
    /// 32 bytes from the world's randomness, as 64 lowercase hex digits.
    pub fn mint(w: &World) -> LinkCredential {
        let mut secret = [0u8; 32];
        w.random.fill(&mut secret);
        LinkCredential(secret.iter().map(|byte| format!("{byte:02x}")).collect())
    }

    /// The credential the near end drew, as the far daemon D16 starts is handed it on its input:
    /// none unless `line` is 64 lowercase hex digits, as `mint` draws them.
    pub fn handed(line: &str) -> Option<LinkCredential> {
        (line.len() == 64 && line.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))).then(|| LinkCredential(line.to_owned()))
    }

    /// The line a lane carries, without its newline (P7's `SshConfig.credential`).
    pub fn line(&self) -> &str {
        &self.0
    }

    /// Whether `said` is this credential's line, compared in constant time.
    pub fn proves(&self, said: &[u8]) -> bool {
        self.0.as_bytes().ct_eq(said).into()
    }
}

impl fmt::Debug for LinkCredential {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("LinkCredential(..)")
    }
}

impl From<LinkFault> for MachineReason {
    fn from(fault: LinkFault) -> MachineReason {
        match fault {
            LinkFault::SignedOut => MachineReason::SignedOut,
            LinkFault::Unreachable => MachineReason::Unreachable,
            LinkFault::Refused(why) => MachineReason::Refused { why },
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum ToFar {
    Call {
        id: String,
        procedure: String,
        input: Value,
        person: bool,
    },
    /// The near end let go of the call: the far end drops its run where it waits.
    Cancel {
        id: String,
    },
    Ping,
    From {
        revision: Revision,
    },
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

type Answer = oneshot::Sender<Result<Value, MachineReason>>;

enum Ask {
    Call { id: String, line: Bytes, answer: Answer },
    GaveUp { id: String },
    Cancel { id: String },
    Updating(bool),
    Redial,
}

/// Cancels its call at the far end when the request is dropped before it is answered.
struct Asked<'a> {
    asks: &'a mpsc::UnboundedSender<Ask>,
    id: Option<String>,
}

impl Drop for Asked<'_> {
    fn drop(&mut self) {
        if let Some(id) = self.id.take() {
            let _ = self.asks.unbounded_send(Ask::Cancel { id });
        }
    }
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
            marked: false,
            updating: false,
            failed: None,
            spoke: false,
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

    /// Marks the machine updating (`true`) while this daemon moves it onto another build: it reads
    /// `Updating` until its new daemon answers on a fresh connection. `false` calls the update off,
    /// and the link reads as it stands.
    pub fn updating(&self, on: bool) {
        let _ = self.asks.unbounded_send(Ask::Updating(on));
    }

    /// Dials now, past the wait its redials have grown to, or probes a connection that is up: the
    /// person's Reconnect (TS `connections.rearm`).
    pub fn redial(&self) {
        let _ = self.asks.unbounded_send(Ask::Redial);
    }

    /// Runs `r` on the machine, asked by `by` on this one: the far end learns only whether `by` is
    /// the person. A call made while the machine cannot be reached fails at once; one in flight
    /// across a reconnect is sent again under its id; one unanswered past `DEADLINE` fails
    /// `Deadline` and probes the link. Dropping the request before its answer cancels the call:
    /// the far end drops its run where it waits.
    pub async fn request(&self, by: &Hand, Request { procedure, input }: Request) -> Result<Value, MachineFault> {
        let started = self.w.clock.now();
        let id = self.w.ids.mint().as_str().to_owned();
        let call = line(&ToFar::Call { id: id.clone(), procedure: procedure.clone(), input, person: *by == Hand::Person });
        let fault = |reason| MachineFault { id: self.machine.as_str().to_owned(), procedure, reason, waited: self.w.clock.now().since(started) };
        if call.len() >= BULK_AT {
            let ended = select(self.over_bulk(&id, call).boxed(), self.w.timers.sleep_until(started + DEADLINE)).await;
            return match ended {
                Either::Left((answered, _)) => answered.map_err(fault),
                Either::Right(((), _)) => Err(MachineFault { waited: DEADLINE, ..fault(MachineReason::Deadline) }),
            };
        }
        let (answer, answered) = oneshot::channel();
        if self.asks.unbounded_send(Ask::Call { id: id.clone(), line: call, answer }).is_err() {
            return Err(fault(MachineReason::Unreachable));
        }
        let mut asked = Asked { asks: &self.asks, id: Some(id.clone()) };
        let ended = select(answered, self.w.timers.sleep_until(started + DEADLINE)).await;
        asked.id = None;
        match ended {
            Either::Left((Ok(Ok(output)), _)) => Ok(output),
            Either::Left((Ok(Err(reason)), _)) => Err(fault(reason)),
            Either::Left((Err(_), _)) => Err(fault(MachineReason::Unreachable)),
            Either::Right(((), _)) => {
                let _ = self.asks.unbounded_send(Ask::GaveUp { id });
                Err(MachineFault { waited: DEADLINE, ..fault(MachineReason::Deadline) })
            }
        }
    }

    /// Sends one call whose body is large on a bulk channel of its own, so it never queues in front
    /// of the control lane's calls, and answers what the far end answers on it.
    /// shortcut: a bulk call is not sent again across a reconnect; a dropped channel answers `Unreachable`.
    async fn over_bulk(&self, id: &str, call: Bytes) -> Result<Value, MachineReason> {
        let Channel { incoming, mut outgoing } = self.pipe.open(&self.machine, Lane::Bulk).await?;
        outgoing.send(call).await?;
        let mut lines = Lines::default();
        let mut heard = incoming.flat_map(|bytes| stream::iter(lines.push::<FromFar>(&bytes)));
        while let Some(message) = heard.next().await {
            match message {
                FromFar::Answer { id: answered, output } if answered == id => return Ok(output),
                FromFar::Refused { id: answered, why } if answered == id => return Err(MachineReason::Refused { why }),
                _ => {}
            }
        }
        Err(MachineReason::Unreachable)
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
                let Ok(Channel { mut incoming, outgoing: _held }) = opened else {
                    self.w.timers.sleep_until(self.w.clock.now() + redial_after(tries)).await;
                    tries += 1;
                    continue;
                };
                let mut lines = Lines::default();
                while let Some(bytes) = incoming.next().await {
                    for message in lines.push(&bytes) {
                        if let FromFar::Frame { revision, body } = message && revision > at {
                            at = revision;
                            tries = 0;
                            yield Frame { revision, body };
                        }
                    }
                }
                // A far end that took the lane and let go with nothing said is a dial that failed.
                if tries > 0 {
                    self.w.timers.sleep_until(self.w.clock.now() + redial_after(tries - 1)).await;
                }
                tries += 1;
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
    /// When the connection now was opened.
    /// When the probe out now was sent.
    probe: Option<Instant>,
    /// Whether this silence was read as slow or busy already.
    marked: bool,
    /// Whether the machine is being moved onto another build.
    updating: bool,
    /// Why the last dial failed, until one succeeds.
    failed: Option<MachineReason>,
    /// Whether the far end has said anything on this connection: until it does, the link is not up.
    spoke: bool,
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
            let unmarked = |at: Instant, then: Instant| if self.marked { then } else { at.min(then) };
            let wake = match (&self.wire, self.probe) {
                (None, _) => self.redial_at,
                (Some(_), Some(sent)) => unmarked(sent + SLOW_AFTER, sent + PROBE_WAIT),
                (Some(_), None) if !self.spoke => unmarked(self.heard + SLOW_AFTER, self.heard + PING_AFTER),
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
                Event::Ask(Some(Ask::Cancel { id })) => {
                    if self.pending.remove(&id).is_some() {
                        self.send(line(&ToFar::Cancel { id })).await;
                    }
                }
                Event::Ask(Some(Ask::GaveUp { id })) => {
                    self.pending.remove(&id);
                    if self.probe.is_none() {
                        self.send_probe().await;
                    }
                }
                Event::Ask(Some(Ask::Updating(on))) => self.set_updating(on),
                Event::Ask(Some(Ask::Redial)) => self.redial().await,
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
                (self.probe, self.failed, self.spoke, self.marked) = (None, None, false, false);
                // The far end's first answer says a daemon took the lane: only then is the link up.
                self.send(line(&ToFar::Ping)).await;
                self.pending.retain(|_, call| !call.answer.is_canceled());
                let resend: Vec<Bytes> = self.pending.values().map(|call| call.line.clone()).collect();
                for line in resend {
                    self.send(line).await;
                }
            }
            Err(fault) => self.failed_dial(MachineReason::from(fault)),
        }
    }

    /// The machine could not be reached: every call waiting fails, and the next dial waits longer.
    fn failed_dial(&mut self, reason: MachineReason) {
        self.wire = None;
        let since = *self.lost_since.get_or_insert_with(|| self.w.clock.wall());
        let gone = Duration::try_from(self.w.clock.wall().duration_since(since)).unwrap_or_default();
        self.updating &= gone < UPDATE_PATIENCE;
        if !self.updating {
            self.state.send_replace(if reason == MachineReason::SignedOut { LinkState::SignedOut } else { LinkState::Down { since } });
        }
        for (_, call) in self.pending.drain() {
            let _ = call.answer.send(Err(reason.clone()));
        }
        self.failed = Some(reason);
        self.redial_at = self.w.clock.now() + redial_after(self.tries);
        self.tries += 1;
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

    /// The machine is being moved onto another build, or the move is called off.
    fn set_updating(&mut self, on: bool) {
        self.updating = on;
        let standing = match (&self.wire, self.spoke, &self.failed) {
            _ if on => LinkState::Updating,
            (Some(_), true, _) => LinkState::Connected,
            (_, _, Some(MachineReason::SignedOut)) => LinkState::SignedOut,
            _ => LinkState::Down { since: *self.lost_since.get_or_insert_with(|| self.w.clock.wall()) },
        };
        self.state.send_replace(standing);
    }

    async fn redial(&mut self) {
        if self.wire.is_none() {
            (self.redial_at, self.tries) = (self.w.clock.now(), 0);
        } else if self.probe.is_none() {
            self.send_probe().await;
        }
    }

    /// A probe, or a fresh lane's first ping, went a heartbeat unanswered: slow once the far end has
    /// spoken on this connection, else busy. An update under way says so instead.
    fn mark(&mut self) {
        if !self.marked {
            self.marked = true;
            if !self.updating {
                self.state.send_replace(if self.spoke { LinkState::Slow } else { LinkState::DevboxBusy });
            }
        }
    }

    fn heard(&mut self, bytes: &[u8]) {
        self.heard = self.w.clock.now();
        self.probe = None;
        let fresh = !self.spoke;
        if fresh {
            (self.spoke, self.lost_since, self.tries, self.updating) = (true, None, 0, false);
        }
        if (fresh || self.marked) && !self.updating {
            self.state.send_replace(LinkState::Connected);
        }
        self.marked = false;
        for message in self.lines.push(bytes) {
            let (id, answered) = match message {
                FromFar::Answer { id, output } => (id, Ok(output)),
                FromFar::Refused { id, why } => (id, Err(MachineReason::Refused { why })),
                FromFar::Pong | FromFar::Frame { .. } => continue,
            };
            if let Some(call) = self.pending.remove(&id) {
                let _ = call.answer.send(answered);
            }
        }
    }

    /// The connection is gone: redial at once. One the far end let go of before it said anything
    /// (ssh reached the machine, but no daemon took the lane) is a dial that failed.
    fn lose(&mut self) {
        if !self.spoke {
            return self.failed_dial(MachineReason::Unreachable);
        }
        self.wire = None;
        self.lost_since.get_or_insert_with(|| self.w.clock.wall());
        self.redial_at = self.w.clock.now();
    }

    async fn tick(&mut self) {
        let now = self.w.clock.now();
        match self.probe {
            Some(sent) if now >= sent + PROBE_WAIT => self.lose(),
            Some(sent) if now >= sent + SLOW_AFTER => self.mark(),
            None if self.wire.is_some() && now >= self.heard + PING_AFTER => self.send_probe().await,
            None if self.wire.is_some() && !self.spoke && now >= self.heard + SLOW_AFTER => self.mark(),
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
    /// Runs `r` as `by`: the person when the near daemon vouched the person asked, else the hand of
    /// the machine at the link's other end, never a hand the call's input names.
    fn call(&self, by: Hand, r: Request) -> BoxFuture<'static, Result<Value, String>>;
    fn frames(&self, from: Revision) -> BoxStream<'static, Frame>;
}

enum Kept {
    /// Every lane waiting on the run's answer, and how to drop the run.
    Running(Vec<mpsc::UnboundedSender<Bytes>>, AbortHandle),
    Done(Bytes),
}

#[derive(Default)]
struct Calls {
    by_id: HashMap<String, Kept>,
    done: VecDeque<String>,
}

/// The far end of one authenticated link to this machine, from the machine `from`: `ends` are its
/// channels, each with its lane, each proved before it was handed on. A call sent again on this link
/// under an id it has seen is answered from the run already under way or done, never run twice; ids
/// on another link are that link's own. Every lane runs inside this future: dropping it lets go of
/// them all.
pub async fn serve(ends: FarEnds, from: MachineId, served: Arc<dyn Served>) {
    let calls = Arc::new(Mutex::new(Calls::default()));
    ends.for_each_concurrent(None, |(lane, channel)| {
        let (from, served, calls) = (from.clone(), served.clone(), calls.clone());
        async move {
            match lane {
                Lane::Control | Lane::Bulk => control(channel, from, served, calls).await,
                Lane::Streams => frames(channel, served).await,
            }
        }
    })
    .await;
}

/// Answers one control lane until the near end lets go and the calls it began have run: a call's
/// answer goes to every lane that asked for it, so one begun here outlives this lane's near end.
async fn control(Channel { incoming, mut outgoing }: Channel, from: MachineId, served: Arc<dyn Served>, calls: Arc<Mutex<Calls>>) {
    let (to_near, mut answers) = mpsc::unbounded::<Bytes>();
    let mut runs = FuturesUnordered::new();
    let mut lines = Lines::default();
    let mut heard = incoming.flat_map(|bytes| stream::iter(lines.push::<ToFar>(&bytes)));
    let mut listening = true;
    while listening || !runs.is_empty() {
        tokio::select! {
            message = heard.next(), if listening => match message {
                None => listening = false,
                Some(ToFar::Ping) => drop(to_near.unbounded_send(line(&FromFar::Pong))),
                Some(ToFar::Call { id, procedure, input, person }) => match lock(&calls).by_id.entry(id.clone()) {
                    Entry::Occupied(mut kept) => match kept.get_mut() {
                        Kept::Done(answer) => drop(to_near.unbounded_send(answer.clone())),
                        Kept::Running(waiting, _) => waiting.push(to_near.clone()),
                    },
                    Entry::Vacant(slot) => {
                        let (stop, stopped) = AbortHandle::new_pair();
                        slot.insert(Kept::Running(vec![to_near.clone()], stop));
                        let by = if person { Hand::Person } else { Hand::Machine(from.as_str().to_owned()) };
                        runs.push(run(id, Abortable::new(served.call(by, Request { procedure, input }), stopped), calls.clone()));
                    }
                },
                Some(ToFar::Cancel { id }) => {
                    let mut held = lock(&calls);
                    if let Some(Kept::Running(_, stop)) = held.by_id.get(&id) {
                        stop.abort();
                        held.by_id.remove(&id);
                    }
                }
                Some(ToFar::From { .. }) => {}
            },
            Some(bytes) = answers.next() => drop(outgoing.send(bytes).await),
            Some(()) = runs.next() => {}
        }
    }
}

/// Runs one call and answers every lane waiting on it; a cancelled run answers none.
async fn run(id: String, call: Abortable<BoxFuture<'static, Result<Value, String>>>, calls: Arc<Mutex<Calls>>) {
    let Ok(answered) = call.await else { return };
    let answer = match answered {
        Ok(output) => line(&FromFar::Answer { id: id.clone(), output }),
        Err(why) => line(&FromFar::Refused { id: id.clone(), why }),
    };
    let waiting = {
        let mut held = lock(&calls);
        let waiting = match held.by_id.insert(id.clone(), Kept::Done(answer.clone())) {
            Some(Kept::Running(waiting, _)) => waiting,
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

/// Streams frames past the revision the near end asks from, until it lets go.
async fn frames(Channel { mut incoming, mut outgoing }: Channel, served: Arc<dyn Served>) {
    let mut lines = Lines::default();
    let from = loop {
        let Some(bytes) = incoming.next().await else { return };
        if let Some(ToFar::From { revision }) = lines.push(&bytes).into_iter().next() {
            break revision;
        }
    };
    let let_go = async move { while incoming.next().await.is_some() {} };
    let mut frames = pin!(served.frames(from).take_until(let_go));
    while let Some(Frame { revision, body }) = frames.next().await {
        if outgoing.send(line(&FromFar::Frame { revision, body })).await.is_err() {
            return;
        }
    }
}
