//! The fault harness for the native line (CS-07): the real `SealedLine`
//! and `LineKeeper` against an in-process mock door that drops, stalls,
//! keeps quiet and moves. Each case pins the typed state the launcher
//! shows (`ConnectionState`), the error a request hears, and that no wait
//! is unbounded. `tooling/verification/fault-harness.md` says what each
//! case proves; the loopback Bun home in `interop.rs` is the real-socket
//! counterpart.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::let_underscore_must_use, reason = "an integration test reports by panicking")]

mod mock_door;

use std::future::poll_fn;
use std::sync::Arc;
use std::time::{Duration, Instant};

use mock_door::{Behaviour, MockDoor};
use tend_native::connection::line::{LineDeadlines, LineError, LineKeeper};
use tend_native::connection::state::{ConnectionState, FailureReason, HeartbeatPolicy};

/// Every wait shortened so a case runs in well under a second; the
/// ratios between them are the production ones' shape, not their size.
fn short() -> LineDeadlines {
    LineDeadlines {
        head: Duration::from_millis(300),
        parked_head: Duration::from_millis(300),
        body_idle: Duration::from_millis(300),
        handshake: Duration::from_millis(500),
    }
}

fn keeper(door: &MockDoor, lines: Vec<String>) -> Arc<LineKeeper> {
    Arc::new(LineKeeper::with_policy(lines, door.fingerprint(), HeartbeatPolicy::DEFAULT, short()))
}

/// One request through the keeper's line, the body read to its end.
async fn request(keeper: &LineKeeper, path: &str) -> Result<(u16, Vec<u8>), LineError> {
    let line = keeper.line().await?;
    let mut response = line.request("GET", path, &[], None).await?;
    let mut body = Vec::new();
    while let Some(chunk) = poll_fn(|cx| response.body.poll_chunk(cx)).await {
        body.extend_from_slice(&chunk?);
    }
    Ok((response.status, body))
}

async fn until(what: &str, mut condition: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(5);
    while !condition() {
        assert!(Instant::now() < deadline, "timed out waiting for {what}");
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_dropped_socket_fails_the_request_in_flight_names_the_drop_and_the_next_request_redials() {
    let mut door = MockDoor::start().await;
    let keeper = keeper(&door, vec![door.url()]);
    assert_eq!(request(&keeper, "/v1/health").await.unwrap(), (200, b"/v1/health".to_vec()));
    assert_eq!(keeper.state(), ConnectionState::Connected);

    /* A request whose head is pending when the socket goes is failed,
       not parked: the pending request does not survive, and says so. */
    door.behave(Behaviour::StallHead);
    let line = keeper.line().await.unwrap();
    let pending = tokio::spawn(async move { line.request("GET", "/v1/slow", &[], None).await.map(|_| ()) });
    until("the request to reach the door", || door.requests() == 2).await;
    door.simulate_disconnect();
    match pending.await.unwrap() {
        Err(LineError::Closed { code, .. }) => assert!(code == 1006 || code == 1005, "the carrier went: {code}"),
        other => panic!("a request in flight fails with the line, got {other:?}"),
    }
    until("the line to read dead", || !futures_now(keeper.alive())).await;
    assert_eq!(keeper.state(), ConnectionState::ReconnectFailed { attempt: 1, reason: FailureReason::Transport });

    /* While the door refuses, every request dials, fails, and counts:
       the attempt is the number of dials since the line was last up. */
    for attempt in 1..=2 {
        match request(&keeper, "/v1/health").await {
            Err(LineError::Dial(_)) => {}
            other => panic!("a refused dial, got {other:?}"),
        }
        assert_eq!(keeper.state(), ConnectionState::ReconnectFailed { attempt, reason: FailureReason::Transport });
    }

    door.behave(Behaviour::Answer);
    door.restore().await;
    assert_eq!(request(&keeper, "/v1/health").await.unwrap().0, 200);
    assert_eq!(keeper.state(), ConnectionState::Connected);
    assert_eq!(door.hellos(), 2, "one dial before the drop, one after");
    keeper.close().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_head_that_never_comes_ends_at_the_deadline_and_the_line_carries_on() {
    let door = MockDoor::start().await;
    let keeper = keeper(&door, vec![door.url()]);
    door.behave(Behaviour::StallHead);
    let started = Instant::now();
    match request(&keeper, "/v1/never").await {
        Err(LineError::Timeout { what }) => assert_eq!(what, "the answer's head"),
        other => panic!("a head timeout, got {other:?}"),
    }
    let elapsed = started.elapsed();
    assert!(elapsed >= Duration::from_millis(250) && elapsed < Duration::from_secs(3), "the deadline answered: {elapsed:?}");
    until("the home to be told to stop", || door.aborts() == 1).await;
    assert!(keeper.alive().await, "a slow answer is not a dead line");
    assert_eq!(keeper.state(), ConnectionState::Connected);
    door.behave(Behaviour::Answer);
    assert_eq!(request(&keeper, "/v1/health").await.unwrap().0, 200);
    assert_eq!(door.hellos(), 1, "the same line answered");
    keeper.close().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_body_that_falls_silent_ends_at_the_idle_bound_and_the_home_is_told_to_stop() {
    let door = MockDoor::start().await;
    let keeper = keeper(&door, vec![door.url()]);
    door.behave(Behaviour::StallBody);
    let line = keeper.line().await.unwrap();
    let mut response = line.request("GET", "/v1/forever", &[], None).await.unwrap();
    assert_eq!(response.status, 200);
    let first = poll_fn(|cx| response.body.poll_chunk(cx)).await.unwrap().unwrap();
    assert_eq!(first.as_ref(), b"/v1/forever");
    let started = Instant::now();
    match poll_fn(|cx| response.body.poll_chunk(cx)).await {
        Some(Err(LineError::Timeout { what })) => assert_eq!(what, "the answer's body went silent"),
        other => panic!("a body timeout, got {:?}", other.map(|r| r.map(|_| ()))),
    }
    assert!(started.elapsed() < Duration::from_secs(3));
    assert!(poll_fn(|cx| response.body.poll_chunk(cx)).await.is_none(), "an ended body stays ended");
    until("the home to be told to stop", || door.aborts() == 1).await;
    assert!(keeper.alive().await);
    keeper.close().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_door_that_never_says_welcome_is_a_deadline_failure_the_state_names_while_dialing_and_after() {
    let door = MockDoor::start().await;
    let keeper = keeper(&door, vec![door.url()]);
    door.behave(Behaviour::DropHello);
    assert_eq!(keeper.state(), ConnectionState::Reconnecting { attempt: 1, reason: None });
    let dialing = {
        let keeper = keeper.clone();
        tokio::spawn(async move { keeper.line().await.map(|_| ()) })
    };
    until("the hello to reach the door", || door.hellos() == 1).await;
    assert_eq!(keeper.state(), ConnectionState::Reconnecting { attempt: 1, reason: None }, "a dial in flight");
    let started = Instant::now();
    match dialing.await.unwrap() {
        Err(LineError::Dial(why)) => assert_eq!(why, "the home did not answer the hello in time"),
        other => panic!("a hello deadline, got {other:?}"),
    }
    assert!(started.elapsed() < Duration::from_secs(3), "the handshake deadline answered");
    assert_eq!(keeper.state(), ConnectionState::ReconnectFailed { attempt: 1, reason: FailureReason::Deadline });
    /* The second dial says what the first found. */
    door.behave(Behaviour::Answer);
    let dialing = {
        let keeper = keeper.clone();
        tokio::spawn(async move { keeper.line().await.map(|_| ()) })
    };
    until("the second hello", || door.hellos() == 2).await;
    dialing.await.unwrap().unwrap();
    assert_eq!(keeper.state(), ConnectionState::Connected);
    keeper.close().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_door_that_moved_is_found_at_its_next_address_on_the_next_request() {
    let mut door = MockDoor::start().await;
    let keeper = keeper(&door, vec![door.url(), door.next_url()]);
    assert_eq!(request(&keeper, "/v1/health").await.unwrap().0, 200);
    let first = door.url();
    door.change_address().await;
    assert_ne!(door.url(), first);
    until("the line to read dead", || !futures_now(keeper.alive())).await;
    assert_eq!(keeper.state(), ConnectionState::ReconnectFailed { attempt: 1, reason: FailureReason::Transport });
    /* The nearest door refuses; the next one answers, on the one dial. */
    assert_eq!(request(&keeper, "/v1/health").await.unwrap().0, 200);
    assert_eq!(keeper.state(), ConnectionState::Connected);
    assert_eq!(door.hellos(), 2);
    keeper.close().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_home_that_stops_answering_pings_reads_missed_heartbeats_then_dead_at_the_policys_count() {
    let door = MockDoor::start().await;
    let policy = HeartbeatPolicy { interval: Duration::from_millis(100), misses_before_dead: 3 };
    let keeper = Arc::new(LineKeeper::with_policy(vec![door.url()], door.fingerprint(), policy, short()));
    assert_eq!(request(&keeper, "/v1/health").await.unwrap().0, 200);
    tokio::time::sleep(policy.dead_after() * 2).await;
    /* The mock answers pings, but a busy scheduler can observe one tolerated
       miss at this instant. The liveness contract is that the line remains
       usable until the policy's third consecutive miss. */
    assert!(keeper.alive().await, "a pinged door that answers is alive despite a transient tolerated miss");
    /* The door stops answering everything, the socket still open: every
       ping is queued behind a stalled reader. */
    door.behave(Behaviour::StallHead);
    door.pause();
    let mut missed_seen = false;
    let dead_by = Instant::now() + policy.dead_after() * 6;
    while keeper.alive().await {
        if let ConnectionState::HeartbeatMissed { missed, of } = keeper.state() {
            assert!(missed >= 1 && missed < of && of == 3);
            missed_seen = true;
        }
        assert!(Instant::now() < dead_by, "the line was never declared dead");
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert!(missed_seen, "the tolerated misses were narrated before the line died");
    match keeper.state() {
        ConnectionState::ReconnectFailed { attempt: 1, reason: FailureReason::Deadline } => {}
        other => panic!("a paused home reads as a deadline failure, got {other:?}"),
    }
    keeper.close().await;
}

/// A synchronous read of `keeper.alive()`, which takes no real await.
fn futures_now(alive: impl std::future::Future<Output = bool>) -> bool {
    let mut alive = Box::pin(alive);
    let waker = std::task::Waker::noop();
    let mut cx = std::task::Context::from_waker(waker);
    match alive.as_mut().poll(&mut cx) {
        std::task::Poll::Ready(value) => value,
        std::task::Poll::Pending => unreachable!("alive() never pends"),
    }
}
