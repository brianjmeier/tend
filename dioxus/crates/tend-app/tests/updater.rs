#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::channel::oneshot;
use futures::future::{BoxFuture, Either, select};
use jiff::tz::{Offset, TimeZone};
use sha2::{Digest, Sha256};
use tend_app::updater::{UpdateOutcome, UpdateUi, run_updates};
use tend_update::{CHECK_EVERY, Hold, UpdateCore, Verify};
use tend_world::{Bytes, FakeWorld, HttpResponse, Install, Method, Version};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixListener;
use tokio::task::JoinHandle;

const FEED: &str = "https://updates.tend.dev/stable.json";
const ARTIFACT_URL: &str = "https://updates.tend.dev/0.2.0/Tend.app.tar.gz";
const NEW: Version = Version { major: 0, minor: 2, patch: 0 };
/// N3's fixture: `Tend.app/` whose Info.plist and `Contents/MacOS/tend` are 0.2.0.
const APP: &[u8] = include_bytes!("../../tend-update/tests/fixtures/Tend.app.tar.gz");
const OLD_APP: &[u8] = b"old app";

/// The app's key as a test holds it: a signature is the app's when it reads `app-signed`; one that
/// reads `forged` names a release but holds over nothing.
struct Key;

impl Verify for Key {
    fn comment(&self, signature: &str) -> Option<String> {
        signature.strip_prefix("app-signed\n").or_else(|| signature.strip_prefix("forged\n")).map(str::to_owned)
    }

    fn verify(&self, _artifact: &[u8], signature: &str) -> Option<String> {
        signature.strip_prefix("app-signed\n").map(str::to_owned)
    }
}

fn sha(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

fn signature(by: &str) -> String {
    format!("{by}\ntimestamp:1\tfile:Tend.app.tar.gz\tversion:0.2.0\tfloor:0.1.0\tsha256:{}", sha(APP))
}

fn ok(body: impl Into<Bytes>) -> Result<HttpResponse, tend_world::HttpFault> {
    Ok(HttpResponse { status: 200, headers: Vec::new(), body: body.into() })
}

/// A daemon on `socket` whose health names `build`.
fn daemon(socket: &Path, build: &str) -> JoinHandle<()> {
    let _ = std::fs::remove_file(socket);
    let listener = UnixListener::bind(socket).unwrap();
    let body = format!(r#"{{"protocolVersion":1,"daemonInstanceId":"one","buildId":"{build}","status":"ready"}}"#);
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let mut head = Vec::new();
            let mut byte = [0u8; 1];
            while !head.ends_with(b"\r\n\r\n") && stream.read(&mut byte).await.unwrap_or(0) == 1 {
                head.push(byte[0]);
            }
            let reply = format!("HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
            let _ = stream.write_all(reply.as_bytes()).await;
        }
    })
}

type Answer = oneshot::Receiver<Result<(), String>>;

/// The daemon's update hold: each swap takes the next answer, waiting on it until the test gives it.
#[derive(Clone, Default)]
struct Holds(Arc<Mutex<VecDeque<Answer>>>);

impl Holds {
    fn answer(&self, answer: Result<(), String>) {
        let (give, take) = oneshot::channel();
        give.send(answer).unwrap();
        self.0.lock().unwrap().push_back(take);
    }

    /// An answer the daemon gives once nothing is working: when the test sends it.
    fn later(&self) -> oneshot::Sender<Result<(), String>> {
        let (give, take) = oneshot::channel();
        self.0.lock().unwrap().push_back(take);
        give
    }
}

impl Hold for Holds {
    fn idle(&self) -> BoxFuture<'_, Result<(), String>> {
        let next = self.0.lock().unwrap().pop_front();
        async move {
            match next {
                Some(answer) => answer.await.unwrap_or_else(|_| Err("the daemon went away".into())),
                None => Err("no answer scripted".into()),
            }
        }
        .boxed()
    }
}

struct Bench {
    w: FakeWorld,
    install: Install,
    app: PathBuf,
    holds: Holds,
    lines: Arc<Mutex<Vec<String>>>,
    _dir: tempfile::TempDir,
}

async fn bench() -> Bench {
    let dir = tempfile::tempdir().unwrap();
    let b = Bench {
        w: FakeWorld::new(),
        install: Install::under(dir.path()),
        app: PathBuf::from("/Applications/Tend.app"),
        holds: Holds::default(),
        lines: Arc::default(),
        _dir: dir,
    };
    b.w.world.files.write_atomic(&b.app.join("artifact"), Bytes::from_static(OLD_APP)).await.unwrap();
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));
    b
}

impl Bench {
    fn core(&self) -> UpdateCore {
        UpdateCore::new(self.w.world.clone(), self.install.clone(), FEED.into(), self.app.clone(), Arc::new(Key))
    }

    /// The person's zone: two hours east of UTC, so the fake clock's 09:00Z reads 11:00.
    fn ui(&self) -> UpdateUi {
        let lines = self.lines.clone();
        UpdateUi {
            hold: Box::new(self.holds.clone()),
            show: Box::new(move |line| lines.lock().unwrap().push(line)),
            zone: TimeZone::fixed(Offset::constant(2)),
            clock: self.w.world.clock.clone(),
            timers: self.w.world.timers.clone(),
        }
    }

    fn feed(&self, by: &str) {
        let body = serde_json::json!({ "url": ARTIFACT_URL, "signature": signature(by) });
        self.w.http.respond(Method::Get, FEED, ok(body.to_string()));
    }

    fn feed_reads(&self) -> usize {
        self.w.http.sent().iter().filter(|request| request.url == FEED).count()
    }

    fn downloads(&self) -> usize {
        self.w.http.sent().iter().filter(|request| request.url == ARTIFACT_URL).count()
    }

    fn lines(&self) -> Vec<String> {
        self.lines.lock().unwrap().clone()
    }

    async fn running_app(&self) -> Vec<u8> {
        self.w.world.files.read(&self.app.join("artifact")).await.map(|bytes| bytes.to_vec()).unwrap_or_default()
    }

    /// Lets the loop run until `ready` holds.
    async fn until(&self, ready: impl Fn(&Bench) -> bool) {
        while !ready(self) {
            tokio::task::yield_now().await;
        }
    }

    /// Lets the loop run until it has said `n` lines and sleeps for its next check.
    async fn said(&self, n: usize) {
        self.until(|b| b.lines.lock().unwrap().len() >= n && b.w.clock.sleeping() > 0).await;
    }
}

/// Runs the loop beside `drive`; the loop's outcome when it returned first, none when `drive` did.
async fn run_beside(b: &Bench, drive: impl Future<Output = ()>) -> Option<UpdateOutcome> {
    let core = b.core();
    match select(Box::pin(run_updates(&core, b.ui())), Box::pin(drive)).await {
        Either::Left((outcome, _)) => Some(outcome),
        Either::Right(((), _)) => None,
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_update_stages_while_an_agent_works_and_swaps_only_once_the_daemon_holds_idle() {
    let b = bench().await;
    let _daemon = daemon(&b.install.socket, "0.1.0");
    b.feed("app-signed");
    let idle = b.holds.later();

    let core = b.core();
    let run = run_updates(&core, b.ui());
    let drive = async {
        b.until(|b| !b.lines().is_empty()).await;
        let while_working = b.running_app().await;
        idle.send(Ok(())).unwrap();
        while_working
    };
    let (outcome, while_working) = futures::join!(run, drive);

    assert_eq!(while_working, OLD_APP, "nothing swaps while an agent works");
    assert_eq!(outcome, UpdateOutcome::Relaunch(NEW));
    assert_eq!(&b.w.world.files.read(&b.app.join("Contents/MacOS/tend")).await.unwrap()[..], b"#!/bin/sh\necho tend 0.2.0\n");
    assert_eq!(b.lines(), ["Tend 0.2.0 is ready and installs once no agent is working.", "Tend 0.2.0 is installed; restarting into it."]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_signature_leaves_the_running_build_and_the_same_release_is_not_downloaded_again() {
    let b = bench().await;
    let _daemon = daemon(&b.install.socket, "0.1.0");
    b.feed("forged");
    b.feed("forged");

    let outcome = run_beside(&b, async {
        b.said(1).await;
        b.w.clock.advance(CHECK_EVERY);
        b.until(|b| b.feed_reads() == 2 && b.w.clock.sleeping() > 0).await;
    })
    .await;

    assert_eq!(outcome, None);
    assert_eq!(b.lines(), ["The download's signature is not the app's."]);
    assert_eq!(b.downloads(), 1);
    assert_eq!(b.running_app().await, OLD_APP);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_running_build_that_cannot_be_read_says_in_local_time_when_it_tries_again_and_then_does() {
    let b = bench().await;
    b.feed("app-signed");
    b.feed("app-signed");
    b.holds.answer(Ok(()));

    let outcome = run_beside(&b, async {
        b.said(1).await;
        let _daemon = daemon(&b.install.socket, "0.1.0");
        b.w.clock.advance(CHECK_EVERY);
        futures::future::pending::<()>().await;
    })
    .await;

    assert_eq!(outcome, Some(UpdateOutcome::Relaunch(NEW)));
    let first = &b.lines()[0];
    assert!(first.starts_with("Could not prepare the update: "), "{first}");
    assert!(first.ends_with("Trying again at 11:10."), "{first}");
    assert_eq!(b.downloads(), 1, "the refused prepare never downloaded");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_daemon_that_will_not_hold_keeps_the_staged_build_and_the_next_check_swaps_it_without_a_second_download() {
    let b = bench().await;
    let _daemon = daemon(&b.install.socket, "0.1.0");
    b.feed("app-signed");
    b.holds.answer(Err("a deploy is running".into()));
    b.holds.answer(Ok(()));

    let outcome = run_beside(&b, async {
        b.said(2).await;
        b.w.clock.advance(CHECK_EVERY);
        futures::future::pending::<()>().await;
    })
    .await;

    assert_eq!(outcome, Some(UpdateOutcome::Relaunch(NEW)));
    assert_eq!(b.lines()[1], "Tend 0.2.0 waits: a deploy is running. Trying again at 11:10.");
    assert_eq!(b.downloads(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_running_build_under_the_version_floor_is_refused_and_nothing_swaps() {
    let b = bench().await;
    let _daemon = daemon(&b.install.socket, "0.0.9");
    b.feed("app-signed");
    b.holds.answer(Ok(()));

    let outcome = run_beside(&b, b.said(1)).await;

    assert_eq!(outcome, None);
    assert_eq!(b.lines(), ["The running build 0.0.9 is older than 0.1.0, the oldest this update moves from."]);
    assert_eq!(b.running_app().await, OLD_APP);
}

#[tokio::test(flavor = "multi_thread")]
async fn with_no_newer_release_it_reads_the_feed_again_every_check_and_says_nothing() {
    let b = bench().await;

    let outcome = run_beside(&b, async {
        b.until(|b| b.feed_reads() == 1 && b.w.clock.sleeping() > 0).await;
        b.w.clock.advance(CHECK_EVERY);
        b.until(|b| b.feed_reads() == 2 && b.w.clock.sleeping() > 0).await;
    })
    .await;

    assert_eq!(outcome, None);
    assert!(b.lines().is_empty());
}
