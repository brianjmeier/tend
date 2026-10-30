#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K4's edge into D10 (P7 -> D10): what P7's `ends(at)` hands D10's `serve` is C7's `FarEnds`, one
//! `(Lane, Channel)` per connection the near link opens, in whatever order and at whatever time they
//! arrive. Written from the D10 and P7 cards and K4/K9's ledgers before reading D10's code.

use std::future::Future;
use std::pin::pin;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::stream::{self, BoxStream, StreamExt};
use serde_json::{Value, json};
use tend_link::{
    BoxFuture, Bytes, Channel, FakePipe, FarEnds, Frame, Lane, Link, LinkCredential, LinkFault, MachineId, Outgoing, Request, Revision, Served, World, serve,
};
use tend_wire::next::{Hand, LinkState, MachineReason};
use tend_world::{FakeWorld, ManualClock};

fn devbox() -> MachineId {
    MachineId::parse("devbox").unwrap()
}

/// The machine whose link reaches the devbox.
fn laptop() -> MachineId {
    MachineId::parse("laptop").unwrap()
}

fn ask(procedure: &str) -> Request {
    Request { procedure: procedure.to_owned(), input: json!({ "n": 1 }) }
}

/// The far end's procedures and frames: counts each run and each `frames(from)` asked, holds a run
/// while `gate` is shut, and answers each `frames(from)` with the next two frames past `from`.
#[derive(Default)]
struct Machine {
    runs: AtomicUsize,
    asked_from: Mutex<Vec<Revision>>,
    gate: Mutex<Option<tokio::sync::watch::Receiver<bool>>>,
    frames: Vec<Frame>,
}

impl Served for Machine {
    fn call(&self, _by: Hand, r: Request) -> BoxFuture<'static, Result<Value, String>> {
        self.runs.fetch_add(1, Ordering::SeqCst);
        let gate = self.gate.lock().unwrap().clone();
        async move {
            if let Some(mut gate) = gate {
                while !*gate.borrow() {
                    gate.changed().await.unwrap();
                }
            }
            Ok(json!({ "ran": r.procedure, "input": r.input }))
        }
        .boxed()
    }

    fn frames(&self, from: Revision) -> BoxStream<'static, Frame> {
        self.asked_from.lock().unwrap().push(from);
        let past: Vec<Frame> = self.frames.iter().filter(|frame| frame.revision > from).take(2).cloned().collect();
        stream::iter(past).chain(stream::pending()).boxed()
    }
}

/// Lets every task run, a second of the world's time at a time, until `fut` is done; never past
/// `limit` of the world's time, so no deadline of the link's is crossed unless the test means it.
async fn settle<T>(clock: &ManualClock, limit: Duration, fut: impl Future<Output = T>) -> T {
    let mut fut = pin!(fut);
    let mut spent = Duration::ZERO;
    loop {
        for _ in 0..64 {
            if let Some(done) = fut.as_mut().now_or_never() {
                return done;
            }
            tokio::task::yield_now().await;
        }
        assert!(spent < limit, "not done within {limit:?} of the world's time");
        clock.advance(Duration::from_secs(1));
        spent += Duration::from_secs(1);
    }
}

async fn spin() {
    for _ in 0..256 {
        tokio::task::yield_now().await;
    }
}

struct Wired {
    fw: FakeWorld,
    pipe: FakePipe,
    machine: Arc<Machine>,
    link: Link,
}

fn wire(machine: Machine, ends: impl FnOnce(&FakePipe) -> FarEnds) -> Wired {
    let fw = World::fake();
    let pipe = FakePipe::default();
    let machine = Arc::new(machine);
    tokio::spawn(serve(ends(&pipe), laptop(), machine.clone()));
    let link = Link::start(devbox(), Arc::new(pipe.clone()), fw.world.clone());
    Wired { fw, pipe, machine, link }
}

#[tokio::test]
async fn a_call_over_the_control_lane_p7_delivers_is_answered_by_what_the_far_end_serves() {
    let w = wire(Machine::default(), |pipe| pipe.serve(&devbox()));

    let answer = settle(&w.fw.clock, Duration::from_secs(5), w.link.request(&Hand::Tend, ask("sessions.list"))).await;

    assert_eq!(answer.unwrap(), json!({ "ran": "sessions.list", "input": { "n": 1 } }));
    assert_eq!(w.machine.runs.load(Ordering::SeqCst), 1);
    assert!(w.pipe.opened(&devbox()).contains(&Lane::Control));
}

#[tokio::test]
async fn a_far_end_keeps_serving_the_connections_p7_delivers_after_one_it_was_handed_dies() {
    let w = wire(Machine::default(), |pipe| pipe.serve(&devbox()));
    settle(&w.fw.clock, Duration::from_secs(5), w.link.request(&Hand::Tend, ask("first"))).await.unwrap();

    w.pipe.cut(&devbox());
    let again = settle(&w.fw.clock, Duration::from_secs(20), w.link.request(&Hand::Tend, ask("second"))).await;

    assert_eq!(again.unwrap()["ran"], "second");
    let controls = w.pipe.opened(&devbox()).iter().filter(|lane| **lane == Lane::Control).count();
    assert!(controls >= 2, "the link redialled the control lane: {:?}", w.pipe.opened(&devbox()));
}

#[tokio::test]
async fn a_call_in_flight_when_p7s_connection_drops_runs_once_on_the_far_end_and_answers_the_caller() {
    let (open, shut) = tokio::sync::watch::channel(false);
    let machine = Machine { gate: Mutex::new(Some(shut)), ..Machine::default() };
    let w = wire(machine, |pipe| pipe.serve(&devbox()));

    let mut asking = pin!(w.link.request(&Hand::Tend, ask("worktrees.create")));
    for _ in 0..8 {
        if w.machine.runs.load(Ordering::SeqCst) == 1 {
            break;
        }
        assert!(asking.as_mut().now_or_never().is_none());
        spin().await;
    }
    assert_eq!(w.machine.runs.load(Ordering::SeqCst), 1, "the far end began the call");

    w.pipe.cut(&devbox());
    open.send(true).unwrap();
    let answer = settle(&w.fw.clock, Duration::from_secs(20), asking).await;

    assert_eq!(answer.unwrap()["ran"], "worktrees.create");
    assert_eq!(w.machine.runs.load(Ordering::SeqCst), 1, "a call sent again under its id never runs twice");
}

#[tokio::test]
async fn a_silent_streams_lane_on_the_far_end_never_holds_up_the_control_lane() {
    let w = wire(Machine::default(), |pipe| pipe.serve(&devbox()));
    let mut frames = w.link.stream(Revision(0));
    assert!(frames.next().now_or_never().is_none());
    spin().await;

    let answer = settle(&w.fw.clock, Duration::from_secs(5), w.link.request(&Hand::Tend, ask("ping.me"))).await;

    assert_eq!(answer.unwrap()["ran"], "ping.me");
}

#[tokio::test]
async fn the_streams_lane_resumes_past_the_last_frame_after_p7s_connection_drops() {
    let frame = |revision: u64| Frame { revision: Revision(revision), body: json!({ "r": revision }) };
    let machine = Machine { frames: (1..=5).map(frame).collect(), ..Machine::default() };
    let w = wire(machine, |pipe| pipe.serve(&devbox()));
    let mut frames = w.link.stream(Revision(1));

    let first = settle(&w.fw.clock, Duration::from_secs(5), frames.next()).await.unwrap();
    let second = settle(&w.fw.clock, Duration::from_secs(5), frames.next()).await.unwrap();
    w.pipe.cut(&devbox());
    let resumed = settle(&w.fw.clock, Duration::from_secs(20), frames.next()).await.unwrap();

    assert_eq!([first.revision, second.revision, resumed.revision], [Revision(2), Revision(3), Revision(4)]);
    assert_eq!(*w.machine.asked_from.lock().unwrap(), [Revision(1), Revision(3)]);
}

/// A connection P7 handed over whose far command already ended: nothing comes in, and sends are
/// refused.
struct Gone;

impl Outgoing for Gone {
    fn send(&mut self, _bytes: Bytes) -> BoxFuture<'_, Result<(), LinkFault>> {
        async { Err(LinkFault::Unreachable) }.boxed()
    }
}

#[tokio::test]
async fn a_dead_connection_p7_hands_over_never_stops_the_far_end_serving_the_next_ones() {
    let dead = |lane| (lane, Channel { incoming: stream::empty().boxed(), outgoing: Box::new(Gone) as Box<dyn Outgoing> });
    let w = wire(Machine::default(), |pipe| stream::iter([dead(Lane::Control), dead(Lane::Streams), dead(Lane::Bulk)]).chain(pipe.serve(&devbox())).boxed());

    let answer = settle(&w.fw.clock, Duration::from_secs(5), w.link.request(&Hand::Tend, ask("still.here"))).await;

    assert_eq!(answer.unwrap()["ran"], "still.here");
}

#[tokio::test]
async fn p7s_signed_out_reaches_the_caller_as_the_machines_fault_and_the_link_reads_signed_out() {
    let fw = World::fake();
    let pipe = FakePipe::default();
    pipe.refuse(&devbox(), LinkFault::SignedOut);
    let link = Link::start(devbox(), Arc::new(pipe.clone()), fw.world.clone());

    let fault = settle(&fw.clock, Duration::from_secs(5), link.request(&Hand::Tend, ask("sessions.list"))).await.unwrap_err();

    assert_eq!(fault.id, "devbox");
    assert_eq!(fault.procedure, "sessions.list");
    assert_eq!(fault.reason, MachineReason::SignedOut);
    assert_eq!(*link.state().borrow(), LinkState::SignedOut);
}

#[tokio::test]
async fn p7s_unreachable_and_refused_cross_as_their_machine_reasons_with_the_words_kept() {
    for (fault, reason) in [
        (LinkFault::Unreachable, MachineReason::Unreachable),
        (LinkFault::Refused("not a Tend daemon".to_owned()), MachineReason::Refused { why: "not a Tend daemon".to_owned() }),
    ] {
        let fw = World::fake();
        let pipe = FakePipe::default();
        pipe.refuse(&devbox(), fault);
        let link = Link::start(devbox(), Arc::new(pipe.clone()), fw.world.clone());

        let answered = settle(&fw.clock, Duration::from_secs(5), link.request(&Hand::Tend, ask("boards.read"))).await.unwrap_err();

        assert_eq!(answered.reason, reason);
        assert!(matches!(*link.state().borrow(), LinkState::Down { .. }), "{:?}", *link.state().borrow());
    }
}

/// Notes when the far end lets go of the frames it was handed.
struct Watched(Arc<AtomicUsize>);

impl Drop for Watched {
    fn drop(&mut self) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }
}

/// A board that never moves.
struct Quiet(Arc<AtomicUsize>);

impl Served for Quiet {
    fn call(&self, _by: Hand, r: Request) -> BoxFuture<'static, Result<Value, String>> {
        async move { Ok(json!({ "ran": r.procedure })) }.boxed()
    }

    fn frames(&self, _from: Revision) -> BoxStream<'static, Frame> {
        let watched = Watched(self.0.clone());
        stream::pending::<Frame>()
            .map(move |frame| {
                let _held = &watched;
                frame
            })
            .boxed()
    }
}

#[tokio::test]
async fn a_quiet_streams_lane_the_near_end_lets_go_of_is_let_go_on_the_far_end_too() {
    let fw = World::fake();
    let pipe = FakePipe::default();
    let dropped = Arc::new(AtomicUsize::new(0));
    tokio::spawn(serve(pipe.serve(&devbox()), laptop(), Arc::new(Quiet(dropped.clone()))));
    let link = Link::start(devbox(), Arc::new(pipe.clone()), fw.world.clone());
    let mut frames = link.stream(Revision(0));
    assert!(frames.next().now_or_never().is_none());
    spin().await;

    drop(frames);
    spin().await;

    assert_eq!(dropped.load(Ordering::SeqCst), 1, "P7's far command for the lane ends only once the far end lets go");
}

#[tokio::test]
async fn stopping_the_far_end_lets_go_of_every_connection_p7_handed_it() {
    let fw = World::fake();
    let pipe = FakePipe::default();
    let machine = Arc::new(Machine::default());
    let serving = tokio::spawn(serve(pipe.serve(&devbox()), laptop(), machine.clone()));
    let link = Link::start(devbox(), Arc::new(pipe.clone()), fw.world.clone());
    settle(&fw.clock, Duration::from_secs(5), link.request(&Hand::Tend, ask("before"))).await.unwrap();

    serving.abort();
    spin().await;
    let after = settle(&fw.clock, Duration::from_secs(40), link.request(&Hand::Tend, ask("after"))).await;

    assert_eq!(machine.runs.load(Ordering::SeqCst), 1, "a stopped far end still ran a call: {after:?}");
}

// P7 -> D10, the credential (K9's ledger, 1101eabf7): P7's far side is
// `ends(w, at, move |said| credential.proves(said))`, where `said` is the line a lane sends after its
// name, without its newline, of at most P7's `CREDENTIAL_MOST` (256) bytes; the near side is
// `SshConfig { credential: credential.line().to_owned(), .. }`, refused by P7 when it is empty, longer
// than that, or holds a newline.

/// P7's `CREDENTIAL_MOST`: the longest credential line a lane carries.
const P7_CREDENTIAL_MOST: usize = 256;

#[test]
fn the_line_p7_carries_is_one_line_p7_accepts_and_proves_the_link_back_at_p7s_far_side() {
    let fw = World::fake();
    let credential = LinkCredential::mint(&fw.world);
    let line = credential.line();

    assert!(!line.is_empty() && line.len() <= P7_CREDENTIAL_MOST, "{} bytes", line.len());
    assert!(!line.contains('\n') && !line.contains('\r'), "one line, as P7 sends it");
    assert!(credential.proves(line.as_bytes()));
}

#[test]
fn p7s_far_side_admits_only_the_whole_line_never_a_part_a_longer_one_or_another_links() {
    let fw = World::fake();
    let credential = LinkCredential::mint(&fw.world);
    let other = LinkCredential::mint(&fw.world);
    let line = credential.line().as_bytes();

    assert!(!credential.proves(b""));
    assert!(!credential.proves(&line[..line.len() - 1]));
    assert!(!credential.proves(&[line, b"\n"].concat()));
    assert!(!credential.proves(&[line, b"0"].concat()));
    assert!(!credential.proves(other.line().as_bytes()), "each start draws its own credential");
}

#[test]
fn a_credential_held_for_p7s_check_never_shows_its_line_in_debug_output() {
    let fw = World::fake();
    let credential = LinkCredential::mint(&fw.world);
    let held = credential.clone();

    assert!(held.proves(credential.line().as_bytes()), "the copy P7's check holds is the same credential");
    assert!(!format!("{held:?}").contains(credential.line()));
}

/// Remembers which machine's hand every call reached the verb as.
#[derive(Default)]
struct Hands(Mutex<Vec<(Hand, String)>>);

impl Served for Hands {
    fn call(&self, by: Hand, r: Request) -> BoxFuture<'static, Result<Value, String>> {
        self.0.lock().unwrap().push((by, r.procedure.clone()));
        let ran = r.procedure;
        async move { Ok(json!({ "ran": ran })) }.boxed()
    }

    fn frames(&self, _from: Revision) -> BoxStream<'static, Frame> {
        stream::pending().boxed()
    }
}

#[tokio::test]
async fn a_call_over_the_lanes_p7_hands_one_serve_reaches_the_verb_as_the_machine_that_serve_was_told() {
    let fw = World::fake();
    let pipe = FakePipe::default();
    let hands = Arc::new(Hands::default());
    tokio::spawn(serve(pipe.serve(&devbox()), laptop(), hands.clone()));
    let link = Link::start(devbox(), Arc::new(pipe.clone()), fw.world.clone());

    settle(&fw.clock, Duration::from_secs(5), link.request(&Hand::Tend, ask("sessions.list"))).await.unwrap();

    assert_eq!(*hands.0.lock().unwrap(), [(Hand::Machine("laptop".to_owned()), "sessions.list".to_owned())]);
}

#[tokio::test]
async fn two_links_into_one_far_daemon_each_run_their_own_calls_under_their_own_machines_hand() {
    let mac = MachineId::parse("mac-mini").unwrap();
    let fw = World::fake();
    let (from_laptop, from_mac) = (FakePipe::default(), FakePipe::default());
    let hands = Arc::new(Hands::default());
    tokio::spawn(serve(from_laptop.serve(&devbox()), laptop(), hands.clone()));
    tokio::spawn(serve(from_mac.serve(&devbox()), mac.clone(), hands.clone()));
    let laptops = Link::start(devbox(), Arc::new(from_laptop.clone()), fw.world.clone());
    let macs = Link::start(devbox(), Arc::new(from_mac.clone()), fw.world.clone());

    let first = settle(&fw.clock, Duration::from_secs(5), laptops.request(&Hand::Tend, ask("from.laptop"))).await.unwrap();
    let second = settle(&fw.clock, Duration::from_secs(5), macs.request(&Hand::Tend, ask("from.mac"))).await.unwrap();

    assert_eq!([&first["ran"], &second["ran"]], [&json!("from.laptop"), &json!("from.mac")], "a call id counts once per link, never across links");
    assert_eq!(
        *hands.0.lock().unwrap(),
        [(Hand::Machine("laptop".to_owned()), "from.laptop".to_owned()), (Hand::Machine(mac.as_str().to_owned()), "from.mac".to_owned())]
    );
}
