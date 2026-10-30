#![allow(clippy::unwrap_used, clippy::expect_used)]
//! D10: one link per machine over `FakePipe`, with the far end served by `tend_link::serve` (or, to
//! count probes, read line by line), on a manual clock.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::future::{BoxFuture, join_all};
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_link::{Channel, DEADLINE, FakePipe, Frame, Lane, Link, LinkFault, MachineId, PROBE_WAIT, Request, Revision, Served, serve};
use tend_wire::next::{LinkState, MachineFault, MachineReason};
use tend_world::FakeWorld;
use tokio::sync::{Notify, watch};
use tokio::task::JoinHandle;

fn devbox() -> MachineId {
    MachineId::parse("devbox").unwrap()
}

/// The machine at the far end: `echo` answers its input, `slow` never answers, `once` runs when the
/// test lets it and counts its runs, `refuse` refuses; frames are what `board` holds past `from`.
#[derive(Clone)]
struct Remote {
    runs: Arc<Mutex<u32>>,
    go: Arc<Notify>,
    board: watch::Sender<Vec<Frame>>,
    asked_from: Arc<Mutex<Vec<Revision>>>,
}

impl Remote {
    fn new() -> Remote {
        Remote { runs: Arc::default(), go: Arc::default(), board: watch::channel(Vec::new()).0, asked_from: Arc::default() }
    }

    fn show(&self, revision: u64) {
        self.board.send_modify(|frames| frames.push(Frame { revision: Revision(revision), body: json!({ "board": revision }) }));
    }
}

impl Served for Remote {
    fn call(&self, r: Request) -> BoxFuture<'static, Result<Value, String>> {
        let remote = self.clone();
        async move {
            match r.procedure.as_str() {
                "echo" => Ok(r.input),
                "once" => {
                    *remote.runs.lock().unwrap() += 1;
                    remote.go.notified().await;
                    Ok(json!("ran"))
                }
                "refuse" => Err("no such session".to_owned()),
                _ => futures::future::pending().await,
            }
        }
        .boxed()
    }

    fn frames(&self, from: Revision) -> BoxStream<'static, Frame> {
        self.asked_from.lock().unwrap().push(from);
        let mut board = self.board.subscribe();
        async_stream::stream! {
            let mut at = from;
            loop {
                let fresh: Vec<Frame> = board.borrow_and_update().iter().filter(|f| f.revision > at).cloned().collect();
                for frame in fresh {
                    at = frame.revision;
                    yield frame;
                }
                if board.changed().await.is_err() {
                    return;
                }
            }
        }
        .boxed()
    }
}

struct Bench {
    w: FakeWorld,
    pipe: FakePipe,
    remote: Remote,
    link: Link,
    serving: JoinHandle<()>,
}

impl Bench {
    async fn up() -> Bench {
        let w = FakeWorld::new();
        let pipe = FakePipe::default();
        let remote = Remote::new();
        let serving = tokio::spawn(serve(pipe.serve(&devbox()), Arc::new(remote.clone())));
        let link = Link::start(devbox(), Arc::new(pipe.clone()), w.world.clone());
        let bench = Bench { w, pipe, remote, link, serving };
        bench.until(|b| *b.link.state().borrow() == LinkState::Connected).await;
        bench
    }

    /// Lets every task run until `done` holds.
    async fn until(&self, done: impl Fn(&Bench) -> bool) {
        for _ in 0..10_000 {
            if done(self) {
                return;
            }
            tokio::task::yield_now().await;
        }
        panic!("never settled");
    }

    async fn settle(&self) {
        for _ in 0..200 {
            tokio::task::yield_now().await;
        }
    }

    async fn pass(&self, by: Duration) {
        self.settle().await;
        self.w.clock.advance(by);
        self.settle().await;
    }

    fn controls(&self) -> usize {
        self.pipe.opened(&devbox()).iter().filter(|lane| **lane == Lane::Control).count()
    }
}

fn ask(procedure: &str, input: Value) -> Request {
    Request { procedure: procedure.to_owned(), input }
}

#[tokio::test]
async fn a_request_goes_to_the_machine_and_comes_back_with_its_answer() {
    let b = Bench::up().await;

    let answered = b.link.request(ask("echo", json!({ "words": "hello" }))).await;

    assert_eq!(answered, Ok(json!({ "words": "hello" })));
}

#[tokio::test]
async fn a_refusal_comes_back_in_the_machines_words_naming_it_and_the_procedure() {
    let b = Bench::up().await;

    let refused = b.link.request(ask("refuse", json!({}))).await.unwrap_err();

    assert_eq!(refused.reason, MachineReason::Refused { why: "no such session".to_owned() });
    let words = refused.to_string();
    assert!(words.contains("devbox") && words.contains("refuse") && words.contains("no such session"), "{words}");
}

// traces: D10 test "A request timeout with the link answering leaves the machine connected, with no redial"
// traces: D10 not "a slow request marking the machine reconnecting (UPK-227)"
#[tokio::test]
async fn a_request_timeout_with_the_link_answering_leaves_the_machine_connected_with_no_redial() {
    let b = Bench::up().await;
    let slow = b.link.request(ask("slow", json!({})));
    let timing = async {
        b.pass(DEADLINE).await;
        b.pass(PROBE_WAIT).await;
        b.pass(PROBE_WAIT).await;
    };

    let (timed_out, ()) = futures::join!(slow, timing);

    let fault = timed_out.unwrap_err();
    assert_eq!(fault.reason, MachineReason::Deadline);
    assert_eq!(fault.waited, DEADLINE);
    assert_eq!(*b.link.state().borrow(), LinkState::Connected);
    assert_eq!(b.controls(), 1, "the link redialled a machine that answered");
    assert_eq!(b.link.request(ask("echo", json!(1))).await, Ok(json!(1)));
}

// traces: D10 not "KI-6: deadline-miss counters that retire the link"
#[tokio::test]
async fn timeouts_in_a_row_never_retire_a_link_that_answers() {
    let b = Bench::up().await;

    for _ in 0..12 {
        let slow = b.link.request(ask("slow", json!({})));
        let (timed_out, ()) = futures::join!(slow, b.pass(DEADLINE));
        assert_eq!(timed_out.unwrap_err().reason, MachineReason::Deadline);
    }
    b.pass(PROBE_WAIT).await;

    assert_eq!(b.controls(), 1);
    assert_eq!(*b.link.state().borrow(), LinkState::Connected);
}

// traces: D10 test "an unanswered probe redials once"
#[tokio::test]
async fn an_unanswered_probe_redials_once() {
    let b = Bench::up().await;
    b.pipe.stall(&devbox());
    let stuck = b.link.request(ask("echo", json!("stuck")));
    let timing = async {
        b.pass(DEADLINE).await;
        b.pass(PROBE_WAIT).await;
    };

    let (timed_out, ()) = futures::join!(stuck, timing);
    b.until(|b| b.controls() == 2).await;
    b.pipe.flow(&devbox());

    assert_eq!(timed_out.unwrap_err().reason, MachineReason::Deadline);
    assert_eq!(b.link.request(ask("echo", json!("back"))).await, Ok(json!("back")));
    b.pass(PROBE_WAIT).await;
    assert_eq!(b.controls(), 2, "an unanswered probe redialled more than once");
    assert_eq!(*b.link.state().borrow(), LinkState::Connected);
}

/// A machine that reads each control line itself and counts the probes, answering none of them:
/// the link-to-link messages are a contract between two builds, so the probe's shape is pinned here.
/// It holds each channel's outgoing while it reads: dropping it would be letting go (C7).
fn counting_probes(pipe: &FakePipe) -> Arc<Mutex<u32>> {
    let probes = Arc::new(Mutex::new(0));
    let mut ends = pipe.serve(&devbox());
    let counted = probes.clone();
    tokio::spawn(async move {
        while let Some((_, Channel { incoming, outgoing })) = ends.next().await {
            let counted = counted.clone();
            tokio::spawn(incoming.for_each(move |bytes| {
                let _held = &outgoing;
                for line in bytes.split(|b| *b == b'\n').filter(|l| !l.is_empty()) {
                    let message: Value = serde_json::from_slice(line).unwrap();
                    if message["kind"] == "ping" {
                        *counted.lock().unwrap() += 1;
                    }
                }
                futures::future::ready(())
            }));
        }
    });
    probes
}

// traces: D10 test "eight concurrent timeouts send one probe"
#[tokio::test]
async fn eight_concurrent_timeouts_send_one_probe() {
    let w = FakeWorld::new();
    let pipe = FakePipe::default();
    let probes = counting_probes(&pipe);
    let link = Link::start(devbox(), Arc::new(pipe.clone()), w.world.clone());
    let calls = join_all((0..8).map(|n| link.request(ask("echo", json!(n)))));
    let timing = async {
        for _ in 0..200 {
            tokio::task::yield_now().await;
        }
        w.clock.advance(DEADLINE);
        for _ in 0..200 {
            tokio::task::yield_now().await;
        }
    };

    let (answers, ()) = futures::join!(calls, timing);

    assert!(answers.iter().all(|a| matches!(a, Err(MachineFault { reason: MachineReason::Deadline, .. }))));
    assert_eq!(*probes.lock().unwrap(), 1);
}

// traces: D10 keep "crosses the wire with machine id, reason and wait; the answer names that machine and the procedure"
#[tokio::test]
async fn a_machine_fault_crosses_the_wire_with_machine_reason_and_wait_and_names_the_machine_and_procedure() {
    let b = Bench::up().await;
    let slow = b.link.request(ask("sessions.prompt", json!({})));

    let (fault, ()) = futures::join!(slow, b.pass(DEADLINE));
    let fault = fault.unwrap_err();
    let wire = serde_json::to_value(&fault).unwrap();

    assert_eq!(wire, json!({ "id": "devbox", "procedure": "sessions.prompt", "reason": { "reason": "deadline" }, "waited": 30_000 }));
    assert_eq!(serde_json::from_value::<MachineFault>(wire).unwrap(), fault);
    assert_eq!(fault.to_string(), "devbox did not answer sessions.prompt within 30 s; it may have run");
}

// traces: D10 not "a forwarded call's link failure reaching the caller as its own daemon being down (d01c5d09a, UPK-222)"
#[tokio::test]
async fn a_call_to_a_machine_the_link_cannot_reach_names_that_machine_never_the_daemon() {
    let w = FakeWorld::new();
    let pipe = FakePipe::default();
    let link = Link::start(devbox(), Arc::new(pipe.clone()), w.world.clone());
    let mut state = link.state();
    state.wait_for(|s| matches!(s, LinkState::Down { .. })).await.unwrap();

    let fault = link.request(ask("sessions.prompt", json!({}))).await.unwrap_err();

    assert_eq!(fault.id, "devbox");
    assert_eq!(fault.reason, MachineReason::Unreachable);
    let words = fault.to_string();
    assert!(words.contains("devbox") && words.contains("sessions.prompt") && !words.contains("daemon"), "{words}");
}

#[tokio::test]
async fn a_signed_out_machine_shows_signed_out_until_it_is_admitted_and_the_redial_connects() {
    let w = FakeWorld::new();
    let pipe = FakePipe::default();
    let _ends = pipe.serve(&devbox());
    pipe.refuse(&devbox(), LinkFault::SignedOut);
    let link = Link::start(devbox(), Arc::new(pipe.clone()), w.world.clone());
    let mut state = link.state();

    state.wait_for(|s| *s == LinkState::SignedOut).await.unwrap();
    let refused = link.request(ask("echo", json!(1))).await.unwrap_err();
    pipe.admit(&devbox());
    w.clock.advance(Duration::from_secs(60));

    assert_eq!(refused.reason, MachineReason::SignedOut);
    state.wait_for(|s| *s == LinkState::Connected).await.unwrap();
}

#[tokio::test]
async fn a_call_in_flight_when_the_connection_drops_is_sent_again_and_runs_once() {
    let b = Bench::up().await;
    let call = b.link.request(ask("once", json!({})));
    let cut = async {
        b.until(|b| *b.remote.runs.lock().unwrap() == 1).await;
        b.pipe.cut(&devbox());
        b.until(|b| b.controls() == 2).await;
        b.settle().await;
        b.remote.go.notify_one();
    };

    let (answered, ()) = futures::join!(call, cut);

    assert_eq!(answered, Ok(json!("ran")));
    assert_eq!(*b.remote.runs.lock().unwrap(), 1);
}

#[tokio::test]
async fn a_stream_resumes_from_its_last_revision_after_the_connection_drops() {
    let b = Bench::up().await;
    b.remote.show(1);
    b.remote.show(2);
    let mut frames = b.link.stream(Revision(0));

    let first: Vec<u64> = frames.by_ref().take(2).map(|f| f.revision.0).collect().await;
    b.pipe.cut(&devbox());
    b.remote.show(3);
    let next = frames.next().await.unwrap();

    assert_eq!(first, [1, 2]);
    assert_eq!(next.revision, Revision(3));
    assert_eq!(next.body, json!({ "board": 3 }));
    assert_eq!(*b.remote.asked_from.lock().unwrap(), [Revision(0), Revision(2)]);
}

#[tokio::test]
async fn the_far_end_lets_go_of_a_stream_its_reader_drops() {
    let b = Bench::up().await;
    b.remote.show(1);
    let mut frames = b.link.stream(Revision(0));
    frames.next().await.unwrap();
    b.settle().await;
    assert_eq!(b.remote.board.receiver_count(), 1, "the far end follows the board while the stream is read");

    drop(frames);
    b.settle().await;

    assert_eq!(b.remote.board.receiver_count(), 0);
}

#[tokio::test]
async fn stopping_the_far_end_lets_go_of_its_streams_and_answers_no_call_in_flight() {
    let b = Bench::up().await;
    b.remote.show(1);
    let mut frames = b.link.stream(Revision(0));
    frames.next().await.unwrap();
    let call = b.link.request(ask("once", json!({})));
    let stop = async {
        b.until(|b| *b.remote.runs.lock().unwrap() == 1).await;
        b.serving.abort();
        b.settle().await;
        b.remote.go.notify_one();
        b.pass(DEADLINE).await;
    };

    let (answered, ()) = futures::join!(call, stop);

    assert_eq!(b.remote.board.receiver_count(), 0, "a stopped far end follows no board");
    assert!(answered.is_err(), "a stopped far end answers nothing: {answered:?}");
}
