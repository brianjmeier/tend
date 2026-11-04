#![allow(clippy::unwrap_used, clippy::expect_used)]
//! D10: one link per machine over `FakePipe`, with the far end served by `tend_link::serve` (or, to
//! count probes, read line by line), on a manual clock.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::future::{BoxFuture, join_all};
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_link::{
    Bytes, Channel, DEADLINE, FakePipe, Frame, Lane, Link, LinkCredential, LinkFault, MachineId, PROBE_WAIT, Request, Revision, SLOW_AFTER, Served, serve,
};
use tend_wire::next::{Hand, LinkState, MachineFault, MachineReason, SessionId, TendyId};
use tend_world::FakeWorld;
use tokio::sync::{Notify, watch};
use tokio::task::JoinHandle;

fn devbox() -> MachineId {
    MachineId::parse("devbox").unwrap()
}

/// The machine whose links reach the devbox.
fn laptop() -> MachineId {
    MachineId::parse("laptop").unwrap()
}

/// The machine at the far end: `echo` answers its input, `slow` never answers, `once` runs when the
/// test lets it and counts its runs, `count` counts its runs and answers how many, `whose` answers
/// the hand the call runs as, `refuse` refuses, `hold` counts its runs and never answers, counting
/// in `dropped` each one the far end lets go of; frames are what `board` holds past `from`.
#[derive(Clone)]
struct Remote {
    runs: Arc<Mutex<u32>>,
    dropped: Arc<Mutex<u32>>,
    go: Arc<Notify>,
    board: watch::Sender<Vec<Frame>>,
    asked_from: Arc<Mutex<Vec<Revision>>>,
}

impl Remote {
    fn new() -> Remote {
        Remote { runs: Arc::default(), dropped: Arc::default(), go: Arc::default(), board: watch::channel(Vec::new()).0, asked_from: Arc::default() }
    }

    fn show(&self, revision: u64) {
        self.board.send_modify(|frames| frames.push(Frame { revision: Revision(revision), body: json!({ "board": revision }) }));
    }
}

impl Served for Remote {
    fn call(&self, by: Hand, r: Request) -> BoxFuture<'static, Result<Value, String>> {
        let remote = self.clone();
        async move {
            match r.procedure.as_str() {
                "echo" => Ok(r.input),
                "whose" => Ok(json!(by)),
                "count" => {
                    let mut runs = remote.runs.lock().unwrap();
                    *runs += 1;
                    Ok(json!(*runs))
                }
                "once" => {
                    *remote.runs.lock().unwrap() += 1;
                    remote.go.notified().await;
                    Ok(json!("ran"))
                }
                "refuse" => Err("no such session".to_owned()),
                "hold" => {
                    *remote.runs.lock().unwrap() += 1;
                    let _held = Held(remote.dropped.clone());
                    futures::future::pending().await
                }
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

/// Counts its run as let go when the far end drops it.
struct Held(Arc<Mutex<u32>>);

impl Drop for Held {
    fn drop(&mut self) {
        *self.0.lock().unwrap() += 1;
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
        let serving = tokio::spawn(serve(pipe.serve(&devbox()), laptop(), Arc::new(remote.clone())));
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

// traces: D10 keep "A request whose body is 256 KB or more travels on the bulk lane"
#[tokio::test]
async fn a_request_of_256_kb_or_more_travels_on_the_bulk_lane_and_a_smaller_one_on_control() {
    let b = Bench::up().await;
    let big = json!({ "words": "x".repeat(256 * 1024) });

    let small = b.link.request(&Hand::Tend, ask("echo", json!({ "words": "hello" }))).await;
    let answered = b.link.request(&Hand::Tend, ask("echo", big.clone())).await;
    let refused = b.link.request(&Hand::Tend, ask("refuse", json!({ "pad": "x".repeat(256 * 1024) }))).await;

    assert_eq!((small, answered), (Ok(json!({ "words": "hello" })), Ok(big)));
    assert!(matches!(refused, Err(ref fault) if fault.reason == MachineReason::Refused { why: "no such session".to_owned() }), "{refused:?}");
    let bulk = b.pipe.opened(&devbox()).iter().filter(|lane| **lane == Lane::Bulk).count();
    assert_eq!((bulk, b.controls()), (2, 1), "each big body opened the bulk lane and the control lane stayed one");
}

#[tokio::test]
async fn a_request_goes_to_the_machine_and_comes_back_with_its_answer() {
    let b = Bench::up().await;

    let answered = b.link.request(&Hand::Tend, ask("echo", json!({ "words": "hello" }))).await;

    assert_eq!(answered, Ok(json!({ "words": "hello" })));
}

#[tokio::test]
async fn a_refusal_comes_back_in_the_machines_words_naming_it_and_the_procedure() {
    let b = Bench::up().await;

    let refused = b.link.request(&Hand::Tend, ask("refuse", json!({}))).await.unwrap_err();

    assert_eq!(refused.reason, MachineReason::Refused { why: "no such session".to_owned() });
    let words = refused.to_string();
    assert!(words.contains("devbox") && words.contains("refuse") && words.contains("no such session"), "{words}");
}

// traces: D10 test "A request timeout with the link answering leaves the machine connected, with no redial"
// traces: D10 not "a slow request marking the machine reconnecting (UPK-227)"
#[tokio::test]
async fn a_request_timeout_with_the_link_answering_leaves_the_machine_connected_with_no_redial() {
    let b = Bench::up().await;
    let slow = b.link.request(&Hand::Tend, ask("slow", json!({})));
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
    assert_eq!(b.link.request(&Hand::Tend, ask("echo", json!(1))).await, Ok(json!(1)));
}

// traces: D10 not "KI-6: deadline-miss counters that retire the link"
#[tokio::test]
async fn timeouts_in_a_row_never_retire_a_link_that_answers() {
    let b = Bench::up().await;

    for _ in 0..12 {
        let slow = b.link.request(&Hand::Tend, ask("slow", json!({})));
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
    let stuck = b.link.request(&Hand::Tend, ask("echo", json!("stuck")));
    let timing = async {
        b.pass(DEADLINE).await;
        b.pass(PROBE_WAIT).await;
    };

    let (timed_out, ()) = futures::join!(stuck, timing);
    b.until(|b| b.controls() == 2).await;
    b.pipe.flow(&devbox());

    assert_eq!(timed_out.unwrap_err().reason, MachineReason::Deadline);
    assert_eq!(b.link.request(&Hand::Tend, ask("echo", json!("back"))).await, Ok(json!("back")));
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
    let calls = join_all((0..8).map(|n| link.request(&Hand::Tend, ask("echo", json!(n)))));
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
    assert_eq!(*probes.lock().unwrap(), 2, "one ping as the link dialled, and one probe for the eight timeouts");
}

// traces: D10 keep "crosses the wire with machine id, reason and wait; the answer names that machine and the procedure"
#[tokio::test]
async fn a_machine_fault_crosses_the_wire_with_machine_reason_and_wait_and_names_the_machine_and_procedure() {
    let b = Bench::up().await;
    let slow = b.link.request(&Hand::Tend, ask("sessions.prompt", json!({})));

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

    let fault = link.request(&Hand::Tend, ask("sessions.prompt", json!({}))).await.unwrap_err();

    assert_eq!(fault.id, "devbox");
    assert_eq!(fault.reason, MachineReason::Unreachable);
    let words = fault.to_string();
    assert!(words.contains("devbox") && words.contains("sessions.prompt") && !words.contains("daemon"), "{words}");
}

// traces: D10 keep "A lane the far end lets go of before it says anything is a dial that failed: the link is Down"
#[tokio::test]
async fn a_machine_whose_lanes_open_and_end_before_the_far_end_says_anything_is_down() {
    let w = FakeWorld::new();
    let pipe = FakePipe::default();
    let mut ends = pipe.serve(&devbox());
    // The machine answers ssh, but no daemon takes the lane: each one ends at once.
    tokio::spawn(async move {
        while let Some(end) = ends.next().await {
            drop(end)
        }
    });
    let link = Link::start(devbox(), Arc::new(pipe.clone()), w.world.clone());
    let mut state = link.state();

    state.wait_for(|s| matches!(s, LinkState::Down { .. })).await.unwrap();
    let refused = link.request(&Hand::Tend, ask("echo", json!(1))).await.unwrap_err();
    let opened = pipe.opened(&devbox()).len();
    for _ in 0..1_000 {
        tokio::task::yield_now().await;
    }

    assert_eq!(refused.reason, MachineReason::Unreachable);
    assert_eq!(pipe.opened(&devbox()).len(), opened, "the link redialled at once, without waiting");
}

#[tokio::test]
async fn a_signed_out_machine_shows_signed_out_until_it_is_admitted_and_the_redial_connects() {
    let w = FakeWorld::new();
    let pipe = FakePipe::default();
    let _serving = tokio::spawn(serve(pipe.serve(&devbox()), laptop(), Arc::new(Remote::new())));
    pipe.refuse(&devbox(), LinkFault::SignedOut);
    let link = Link::start(devbox(), Arc::new(pipe.clone()), w.world.clone());
    let mut state = link.state();

    state.wait_for(|s| *s == LinkState::SignedOut).await.unwrap();
    let refused = link.request(&Hand::Tend, ask("echo", json!(1))).await.unwrap_err();
    pipe.admit(&devbox());
    w.clock.advance(Duration::from_secs(60));

    assert_eq!(refused.reason, MachineReason::SignedOut);
    state.wait_for(|s| *s == LinkState::Connected).await.unwrap();
}

#[tokio::test]
async fn a_call_in_flight_when_the_connection_drops_is_sent_again_and_runs_once() {
    let b = Bench::up().await;
    let call = b.link.request(&Hand::Tend, ask("once", json!({})));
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

// traces: D10 keep "A request dropped before its answer sends Cancel { id }, and the far end drops that call's run where it waits"
#[tokio::test]
async fn a_call_its_caller_drops_is_let_go_at_the_far_end_and_the_link_still_answers() {
    let b = Bench::up().await;
    let held = b.link.request(&Hand::Tend, ask("hold", json!({}))).boxed();
    let running = b.until(|b| *b.remote.runs.lock().unwrap() == 1).boxed();
    drop(futures::future::select(held, running).await);

    b.until(|b| *b.remote.dropped.lock().unwrap() == 1).await;
    let answered = b.link.request(&Hand::Tend, ask("echo", json!("still here"))).await;

    assert_eq!(answered, Ok(json!("still here")));
    assert_eq!(b.controls(), 1, "a cancel redials nothing");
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
async fn a_stream_whose_far_end_ends_with_nothing_said_waits_longer_before_each_dial() {
    let w = FakeWorld::new();
    let pipe = FakePipe::default();
    let mut far = pipe.serve(&devbox());
    tokio::spawn(async move { while far.next().await.is_some() {} });
    let link = Link::start(devbox(), Arc::new(pipe.clone()), w.world.clone());
    let opens = || pipe.opened(&devbox()).iter().filter(|lane| **lane == Lane::Streams).count();
    let settle = async || {
        for _ in 0..200 {
            tokio::task::yield_now().await;
        }
    };
    let mut frames = link.stream(Revision(0));
    let next = frames.next();
    tokio::pin!(next);

    let mut counts = Vec::new();
    for _ in 0..4 {
        tokio::select! {
            frame = &mut next => panic!("{frame:?}"),
            () = settle() => {}
        }
        counts.push(opens());
        w.clock.advance(Duration::from_secs(1));
    }

    assert_eq!(counts, [2, 3, 3, 4], "it dials again at once, then after 1 second, then after 2");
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
    let call = b.link.request(&Hand::Tend, ask("once", json!({})));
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

// traces: D10 keep "A lane is served only after it proves the link's credential"
// traces: D10 keep "compared in constant time before any channel is handed out"
// traces: D10 keep "a peer of the same user that cannot prove it (a session's process) is dropped"
#[test]
fn a_lane_proves_the_link_only_with_that_links_whole_credential() {
    let w = FakeWorld::new();
    let (ours, theirs) = (LinkCredential::mint(&w.world), LinkCredential::mint(&w.world));
    let line = ours.line();

    assert!(ours.proves(line.as_bytes()));
    assert!(!ours.proves(theirs.line().as_bytes()), "another link's credential proved this one");
    assert!(!ours.proves(&line.as_bytes()[..line.len() - 1]), "a credential cut short proved the link");
    assert!(!ours.proves(format!("{line}0").as_bytes()), "a credential with more after it proved the link");
    assert!(!ours.proves(b""), "a lane that said nothing proved the link");
    assert!(!ours.proves(line.to_uppercase().as_bytes()), "a credential spelled another way proved the link");
}

#[test]
fn the_far_daemon_holds_the_credential_the_near_end_drew_and_nothing_else() {
    let w = FakeWorld::new();
    let near = LinkCredential::mint(&w.world);

    let handed = LinkCredential::handed(near.line()).expect("the near end's line was not taken");

    assert!(handed.proves(near.line().as_bytes()), "the far daemon's copy does not prove the near end's lanes");
    for said in ["", "abc", &near.line().to_uppercase(), &format!("{}\n", near.line()), &format!("{}0", near.line())] {
        assert!(LinkCredential::handed(said).is_none(), "{said:?} was taken as a credential");
    }
}

// traces: D10 keep "one per daemon start, kept in memory on both ends and carried over the ssh channel"
#[test]
fn each_start_draws_its_own_credential_and_its_line_is_one_line_a_lane_carries() {
    let w = FakeWorld::new();
    let (first, second) = (LinkCredential::mint(&w.world), LinkCredential::mint(&w.world));

    assert_ne!(first.line(), second.line(), "two starts drew the same credential");
    assert_eq!(first.line(), first.clone().line(), "both ends of one link hold the same credential");
    assert!(first.line().len() <= 256 && first.line().bytes().all(|byte| byte.is_ascii_hexdigit()), "the line is not one ssh-iap carries: {}", first.line());
}

// traces: D10 keep "never written to a file a session can read"
#[tokio::test]
async fn the_links_credential_is_written_nowhere_a_session_can_read() {
    let w = FakeWorld::new();
    w.world.files.write_private(Path::new("/home/notes"), Bytes::from_static(b"kept")).await.unwrap();

    let credential = LinkCredential::mint(&w.world);

    assert_eq!(format!("{credential:?}"), "LinkCredential(..)", "a credential printed would reach a log a session reads");
    assert_eq!(w.world.files.list(Path::new("/home")).await.unwrap(), vec![PathBuf::from("/home/notes")], "minting the credential wrote a file");
}

// traces: D10 keep "A call's id counts once per authenticated link, never across links"
#[tokio::test]
async fn a_calls_id_counts_once_per_authenticated_link_never_across_links() {
    let pipe = FakePipe::default();
    let remote = Remote::new();
    let mut links = Vec::new();
    for (at, from) in [(devbox(), laptop()), (MachineId::parse("devbox-two").unwrap(), MachineId::parse("phone").unwrap())] {
        // Each link's own world mints the same request ids, so both calls go out as `id-1`.
        let w = FakeWorld::new();
        tokio::spawn(serve(pipe.serve(&at), from, Arc::new(remote.clone())));
        links.push(Link::start(at, Arc::new(pipe.clone()), w.world.clone()));
    }

    let first = links[0].request(&Hand::Tend, ask("count", json!({}))).await;
    let second = links[1].request(&Hand::Tend, ask("count", json!({}))).await;

    assert_eq!((first, second), (Ok(json!(1)), Ok(json!(2))), "a call under the same id on another link was answered from the first link's run");
}

// traces: D10 keep "A forwarded call acts as the machine that sent it, never as the person"
#[tokio::test]
async fn a_forwarded_call_reaches_the_verb_as_the_hand_of_the_machine_whose_link_it_came_over() {
    let b = Bench::up().await;
    let near = [
        Hand::Session(SessionId::parse("quiet-heron").unwrap()),
        Hand::Tendy(TendyId::parse("pool-watcher").unwrap()),
        Hand::Tend,
        Hand::Machine("phone".to_owned()),
    ];

    for by in near {
        let whose = b.link.request(&by, ask("whose", json!({ "by": "person", "hand": { "machine": "phone" } }))).await;

        assert_eq!(whose, Ok(json!(Hand::Machine("laptop".to_owned()))), "a call asked by {by:?} reached the verb as another hand");
    }
}

// traces: D10 keep "only what the person did on that machine, as that machine's daemon vouches over the authenticated link, counts as the person"
#[tokio::test]
async fn a_call_the_near_daemon_vouches_the_person_asked_reaches_the_verb_as_the_person() {
    let b = Bench::up().await;

    let whose = b.link.request(&Hand::Person, ask("whose", json!({}))).await;

    assert_eq!(whose, Ok(json!(Hand::Person)), "the person's call on the near machine did not count as the person");
}

// traces: D10 keep "slow is a probe a heartbeat unanswered on a connection that spoke"
#[tokio::test]
async fn a_probe_a_heartbeat_unanswered_reads_slow_and_connected_once_bytes_come_back() {
    let b = Bench::up().await;
    b.pipe.stall(&devbox());
    let stuck = b.link.request(&Hand::Tend, ask("echo", json!("stuck")));
    let timing = async {
        b.pass(DEADLINE).await;
        b.pass(SLOW_AFTER).await;
    };

    let (timed_out, ()) = futures::join!(stuck, timing);
    let slow = b.link.state().borrow().clone();
    b.pipe.flow(&devbox());
    b.until(|b| *b.link.state().borrow() == LinkState::Connected).await;

    assert_eq!(timed_out.unwrap_err().reason, MachineReason::Deadline);
    assert_eq!(slow, LinkState::Slow);
    assert_eq!(b.controls(), 1, "a slow link that answered was redialled");
}

// traces: D10 keep "devbox busy is a lane its daemon took and has said nothing on for a heartbeat, never down"
#[tokio::test]
async fn a_machine_whose_daemon_takes_the_lane_and_says_nothing_reads_busy_never_down() {
    let w = FakeWorld::new();
    let pipe = FakePipe::default();
    let _probes = counting_probes(&pipe);
    let link = Link::start(devbox(), Arc::new(pipe.clone()), w.world.clone());
    let mut state = link.state();
    for _ in 0..200 {
        tokio::task::yield_now().await;
    }
    let dialled = state.borrow().clone();

    w.clock.advance(SLOW_AFTER);
    state.wait_for(|s| *s == LinkState::DevboxBusy).await.unwrap();

    assert!(matches!(dialled, LinkState::Down { .. }), "a lane that has said nothing is not up: {dialled:?}");
}

// traces: D10 keep "updating lasts from the update's start, across the far daemon going"
#[tokio::test]
async fn updating_holds_while_the_far_daemon_goes_and_ends_when_the_new_one_answers() {
    let b = Bench::up().await;

    b.link.updating(true);
    b.until(|b| *b.link.state().borrow() == LinkState::Updating).await;
    let read = b.link.request(&Hand::Tend, ask("echo", json!("old build"))).await;
    b.pipe.cut(&devbox());
    b.pipe.refuse(&devbox(), LinkFault::Unreachable);
    b.pass(Duration::from_secs(4)).await;
    let while_gone = b.link.state().borrow().clone();
    b.pipe.admit(&devbox());
    b.pass(Duration::from_secs(30)).await;

    assert_eq!(read, Ok(json!("old build")), "the old daemon still answers while it updates");
    assert_eq!(while_gone, LinkState::Updating, "the far daemon going while it updates is not an outage");
    b.until(|b| *b.link.state().borrow() == LinkState::Connected).await;
}

// traces: D10 keep "or the far daemon has been gone two minutes, when it reads down"
#[tokio::test]
async fn an_update_whose_far_daemon_stays_gone_two_minutes_reads_down() {
    let b = Bench::up().await;

    b.link.updating(true);
    b.until(|b| *b.link.state().borrow() == LinkState::Updating).await;
    b.pipe.cut(&devbox());
    b.pipe.refuse(&devbox(), LinkFault::Unreachable);
    b.pass(Duration::from_secs(150)).await;

    b.until(|b| matches!(*b.link.state().borrow(), LinkState::Down { .. })).await;
}

// traces: D10 keep "or the update is called off"
#[tokio::test]
async fn an_update_called_off_leaves_the_link_as_it_stands() {
    let b = Bench::up().await;

    b.link.updating(true);
    b.until(|b| *b.link.state().borrow() == LinkState::Updating).await;
    b.link.updating(false);

    b.until(|b| *b.link.state().borrow() == LinkState::Connected).await;
}

// traces: D10 keep "The person's Reconnect dials at once"
#[tokio::test]
async fn reconnect_dials_at_once_past_the_wait_its_redials_have_grown_to() {
    let w = FakeWorld::new();
    let pipe = FakePipe::default();
    let _serving = tokio::spawn(serve(pipe.serve(&devbox()), laptop(), Arc::new(Remote::new())));
    pipe.refuse(&devbox(), LinkFault::Unreachable);
    let link = Link::start(devbox(), Arc::new(pipe.clone()), w.world.clone());
    let mut state = link.state();
    for _ in 0..4 {
        w.clock.advance(Duration::from_secs(16));
        for _ in 0..200 {
            tokio::task::yield_now().await;
        }
    }
    pipe.admit(&devbox());

    link.redial();

    state.wait_for(|s| *s == LinkState::Connected).await.unwrap();
}
