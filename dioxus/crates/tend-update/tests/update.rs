#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::FutureExt;
use futures::future::BoxFuture;
use sha2::{Digest, Sha256};
use tend_supervise::BuildRead;
use tend_update::{CHECK_EVERY, Hold, Release, SwapOutcome, UpdateCore, UpdateFault, Verify};
use tend_world::{Bytes, Clock, FakeWorld, HttpResponse, Install, Method, Version};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixListener;
use tokio::task::JoinHandle;

const FEED: &str = "https://updates.tend.dev/stable.json";
const ARTIFACT_URL: &str = "https://updates.tend.dev/0.2.0/Tend.app.tar.gz";
const SIGNED: &str = "signed-by-the-app";
const NEW: Version = Version { major: 0, minor: 2, patch: 0 };

/// The app's key as a test holds it: one signature is the app's.
struct Key;

impl Verify for Key {
    fn verify(&self, _artifact: &[u8], signature: &str) -> bool {
        signature == SIGNED
    }
}

struct Daemon(Result<(), String>);

impl Hold for Daemon {
    fn idle(&self) -> BoxFuture<'_, Result<(), String>> {
        futures::future::ready(self.0.clone()).boxed()
    }
}

/// A daemon on `socket` that answers `/v1/health` as `build` with `status`.
fn daemon(socket: &Path, status: u16, build: &str) -> JoinHandle<()> {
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
            let reply = format!("HTTP/1.1 {status} X\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
            let _ = stream.write_all(reply.as_bytes()).await;
        }
    })
}

struct Bench {
    w: FakeWorld,
    install: Install,
    app: PathBuf,
    _dir: tempfile::TempDir,
}

fn bench() -> Bench {
    let dir = tempfile::tempdir().unwrap();
    Bench { w: FakeWorld::new(), install: Install::under(dir.path()), app: PathBuf::from("/Applications/Tend.app"), _dir: dir }
}

fn ok(body: impl Into<Bytes>) -> Result<HttpResponse, tend_world::HttpFault> {
    Ok(HttpResponse { status: 200, headers: Vec::new(), body: body.into() })
}

fn sha(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

fn release(artifact: &[u8]) -> Release {
    Release { version: NEW, url: ARTIFACT_URL.into(), sha256: sha(artifact), signature: SIGNED.into(), floor: Version { major: 0, minor: 1, patch: 0 } }
}

impl Bench {
    fn core(&self) -> UpdateCore {
        UpdateCore::new(self.w.world.clone(), self.install.clone(), FEED.into(), self.app.clone(), Arc::new(Key))
    }

    fn feed(&self, version: &str) {
        let body = format!(r#"{{"version":"{version}","url":"{ARTIFACT_URL}","sha256":"{}","signature":"{SIGNED}","floor":"0.1.0"}}"#, sha(b"new app"));
        self.w.http.respond(Method::Get, FEED, ok(body));
    }

    fn downloads(&self) -> usize {
        self.w.http.sent().iter().filter(|request| request.url == ARTIFACT_URL).count()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn check_offers_a_release_newer_than_the_app_and_nothing_else() {
    let b = bench();
    let core = b.core();
    b.feed("0.2.0");
    b.feed("0.1.0");

    assert_eq!(core.check().await, Some(release(b"new app")));
    assert_eq!(core.check().await, None);
    assert_eq!(core.check().await, None, "an unanswered feed offers nothing");
}

// traces: N3 not "The TS app's feed and alpha numbers"
#[tokio::test(flavor = "multi_thread")]
async fn the_ts_apps_alpha_line_is_never_offered_and_only_the_apps_own_feed_is_read() {
    let b = bench();
    b.feed("0.0.1-alpha.197");

    assert_eq!(b.core().check().await, None);
    assert!(b.w.http.sent().iter().all(|request| request.url == FEED));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_release_whose_digest_and_signature_hold_is_staged_in_the_apps_own_folder() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "0.1.0+c3680b54fcee");
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(&b"new app"[..]));

    let staged = b.core().stage(&release(b"new app")).await.unwrap();

    assert_eq!(staged.version, NEW);
    assert!(staged.dir.starts_with(&b.install.data_dir));
    assert_eq!(&b.w.world.files.read(&staged.dir.join("artifact")).await.unwrap()[..], b"new app");
}

// traces: N3 keep "The stager's read of the running build is a typed failure (connect, timeout, unanswered, status, decode, identity, no build) that the update line names; a refused prepare of the same build is retried at the next scheduled check, and the line says when"
#[tokio::test(flavor = "multi_thread")]
async fn a_running_build_that_cannot_be_read_refuses_the_stage_naming_why_and_when_it_tries_again() {
    let b = bench();
    let core = b.core();
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(&b"new app"[..]));
    let retry_at = b.w.clock.wall().checked_add(CHECK_EVERY).unwrap();

    let unconnected = core.stage(&release(b"new app")).await.unwrap_err();
    let refusing = daemon(&b.install.socket, 503, "0.1.0");
    let refused = core.stage(&release(b"new app")).await.unwrap_err();
    refusing.abort();
    let _answering = daemon(&b.install.socket, 200, "0.1.0");
    b.w.clock.advance(CHECK_EVERY);
    let staged = core.stage(&release(b"new app")).await;

    assert!(matches!(&unconnected, UpdateFault::RunningBuild { why: BuildRead::Connect(_), retry_at: at } if *at == retry_at));
    assert_eq!(refused, UpdateFault::RunningBuild { why: BuildRead::Status(503), retry_at });
    assert_eq!(refused.to_string(), format!("Could not prepare the update: the running daemon's health read failed: status 503. Trying again at {retry_at}."));
    assert!(staged.is_ok());
    assert_eq!(b.downloads(), 1, "a refused prepare never downloaded");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_running_build_below_the_releases_floor_is_refused_before_any_download() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "0.0.9+old");

    let refused = b.core().stage(&release(b"new app")).await;

    assert_eq!(refused, Err(UpdateFault::BelowFloor { running: "0.0.9+old".into(), floor: Version { major: 0, minor: 1, patch: 0 } }));
    assert_eq!(b.downloads(), 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_download_that_is_not_the_named_build_or_not_signed_by_the_app_is_never_staged() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "0.1.0");
    let core = b.core();
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(&b"tampered"[..]));
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(&b"new app"[..]));
    let unsigned = Release { signature: "someone-else".into(), ..release(b"new app") };

    assert_eq!(core.stage(&release(b"new app")).await, Err(UpdateFault::Digest));
    assert_eq!(core.stage(&unsigned).await, Err(UpdateFault::Signature));
    assert!(b.w.world.files.list(&b.install.data_dir.join("updates")).await.is_err());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_swap_waits_for_the_hold_and_keeps_the_build_it_replaces() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "0.1.0");
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(&b"new app"[..]));
    b.w.world.files.write_atomic(&b.app.join("artifact"), Bytes::from_static(b"old app")).await.unwrap();
    let core = b.core();
    let staged = core.stage(&release(b"new app")).await.unwrap();

    let held = core.swap(staged.clone(), &Daemon(Err("a session is working".into()))).await;
    let unchanged = b.w.world.files.read(&b.app.join("artifact")).await.unwrap();
    let swapped = core.swap(staged, &Daemon(Ok(()))).await;

    assert_eq!(held, SwapOutcome::Held("a session is working".into()));
    assert_eq!(&unchanged[..], b"old app");
    assert_eq!(swapped, SwapOutcome::Swapped(NEW));
    assert_eq!(&b.w.world.files.read(&b.app.join("artifact")).await.unwrap()[..], b"new app");
    let previous = b.install.data_dir.join("updates/previous/artifact");
    assert_eq!(&b.w.world.files.read(&previous).await.unwrap()[..], b"old app");
}
