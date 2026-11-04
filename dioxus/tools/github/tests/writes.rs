//! Writes that meet a fault that may pass: sent again when that is safe, and only after a read of
//! whether they landed when they must land once (R-354).

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::future::Future;
use std::rc::Rc;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use common::{garden, ok, wear};
use futures::FutureExt;
use futures::executor::LocalPool;
use futures::task::LocalSpawnExt;
use github::{Again, Fault, WRITE_TRIES, client};
use serde_json::{Value, json};
use tend_sdk::testing::FakeWorld;
use tend_sdk::world::{Bytes, HttpFault, HttpResponse, Method};

const MERGE_AUTO: &str = "https://api.github.com/repos/o/r/pulls/1/merge";
const COMMENTS: &str = "https://api.github.com/repos/o/r/issues/1/comments";

fn status(status: u16) -> HttpResponse {
    HttpResponse { status, headers: Vec::new(), body: Bytes::new() }
}

/// Runs `call` to its end, moving the fake clock a second at a time while it waits.
fn drive<T: 'static>(world: &FakeWorld, call: impl Future<Output = T> + 'static) -> T {
    let mut pool = LocalPool::new();
    let out = Rc::new(RefCell::new(None));
    let kept = out.clone();
    pool.spawner().spawn_local(async move { *kept.borrow_mut() = Some(call.await) }).unwrap();
    for _ in 0..600 {
        pool.run_until_stalled();
        if let Some(answer) = out.borrow_mut().take() {
            return answer;
        }
        world.clock.advance(Duration::from_secs(1));
    }
    panic!("the write never ended")
}

fn sent_to(world: &FakeWorld, url: &str) -> usize {
    world.http.sent().iter().filter(|sent| sent.url == url).count()
}

// traces: T2 keep "A write that meets a fault that may pass is sent again when sending it twice ends as once"
#[test]
fn a_safe_write_that_meets_a_gateway_fault_is_sent_again() {
    let garden = garden();
    let world = garden.world();
    world.http.respond(Method::Put, MERGE_AUTO, Ok(status(504)));
    world.http.respond(Method::Put, MERGE_AUTO, Ok(ok(json!({ "merged": true }))));
    let client = client(&wear(&garden, "lander"));

    let answer = drive(world, async move { client.rest_write(Method::Put, "/repos/o/r/pulls/1/merge", None, Again::Safe).await });

    assert_eq!(answer, Ok(json!({ "merged": true })));
    assert_eq!(sent_to(world, MERGE_AUTO), 2);
}

#[test]
fn a_safe_write_that_never_answers_fails_naming_its_tries() {
    let garden = garden();
    let world = garden.world();
    for _ in 0..WRITE_TRIES {
        world.http.respond_never(Method::Put, MERGE_AUTO);
    }
    let client = client(&wear(&garden, "lander"));

    let answer = drive(world, async move { client.rest_write(Method::Put, "/repos/o/r/pulls/1/merge", None, Again::Safe).await });

    assert_eq!(answer, Err(Fault::Tried { tries: WRITE_TRIES, last: Box::new(Fault::Timeout) }));
    assert_eq!(answer.unwrap_err().to_string(), "GitHub did not answer in time, 3 times");
}

#[test]
fn a_fault_that_will_not_pass_is_never_sent_again() {
    let garden = garden();
    let world = garden.world();
    world.http.respond(Method::Put, MERGE_AUTO, Ok(status(422)));
    let client = client(&wear(&garden, "lander"));

    let answer = drive(world, async move { client.rest_write(Method::Put, "/repos/o/r/pulls/1/merge", None, Again::Safe).await });

    assert_eq!(answer, Err(Fault::Status { status: 422 }));
    assert_eq!(sent_to(world, MERGE_AUTO), 1);
}

/// A comment post whose landing is read by `found`, counting the reads.
async fn post_once(client: github::Client, found: Vec<Option<Value>>, reads: Arc<AtomicUsize>) -> Result<Value, Fault> {
    let found = std::sync::Mutex::new(found.into_iter());
    let landed = move || {
        reads.fetch_add(1, Ordering::SeqCst);
        let next = found.lock().unwrap().next().flatten();
        async move { Ok(next) }.boxed()
    };
    client.rest_write(Method::Post, "/repos/o/r/issues/1/comments", Some(json!({ "body": "hi" })), Again::Unless(&landed)).await
}

// traces: T2 keep "a write that must land once is sent again only after a read says it did not land"
#[test]
fn a_comment_post_that_timed_out_but_landed_is_not_posted_twice() {
    let garden = garden();
    let world = garden.world();
    world.http.respond_never(Method::Post, COMMENTS);
    let client = client(&wear(&garden, "lander"));
    let reads = Arc::new(AtomicUsize::new(0));

    let posted = json!({ "html_url": "https://github.com/o/r/pull/1#issuecomment-7" });
    let answer = drive(world, post_once(client, vec![Some(posted.clone())], reads.clone()));

    assert_eq!(answer, Ok(posted));
    assert_eq!(sent_to(world, COMMENTS), 1, "posted once");
    assert_eq!(reads.load(Ordering::SeqCst), 1);
}

#[test]
fn a_comment_post_that_did_not_land_is_posted_again() {
    let garden = garden();
    let world = garden.world();
    world.http.respond(Method::Post, COMMENTS, Err(HttpFault::Unreachable("reset".to_owned())));
    world.http.respond(Method::Post, COMMENTS, Ok(ok(json!({ "id": 8 }))));
    let client = client(&wear(&garden, "lander"));

    let answer = drive(world, post_once(client, vec![None], Arc::new(AtomicUsize::new(0))));

    assert_eq!(answer, Ok(json!({ "id": 8 })));
    assert_eq!(sent_to(world, COMMENTS), 2);
}

#[test]
fn a_comment_post_whose_landing_cannot_be_read_is_not_posted_again() {
    let garden = garden();
    let world = garden.world();
    world.http.respond(Method::Post, COMMENTS, Ok(status(502)));
    let client = client(&wear(&garden, "lander"));

    let answer = drive(world, async move {
        let landed = || async { Err(Fault::Unreachable { why: "down".to_owned() }) }.boxed();
        client.rest_write(Method::Post, "/repos/o/r/issues/1/comments", None, Again::Unless(&landed)).await
    });

    assert_eq!(answer, Err(Fault::Status { status: 502 }));
    assert_eq!(sent_to(world, COMMENTS), 1);
}
