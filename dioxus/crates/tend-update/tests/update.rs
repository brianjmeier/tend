#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::FutureExt;
use futures::future::BoxFuture;
use sha2::{Digest, Sha256};
use tend_supervise::BuildRead;
use tend_update::{CHECK_EVERY, Hold, MinisignKey, Release, SwapOutcome, UpdateCore, UpdateFault, Verify};
use tend_world::{Bytes, Clock, FakeWorld, HttpResponse, Install, Method, Version};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixListener;
use tokio::task::JoinHandle;

const FEED: &str = "https://updates.tend.dev/stable.json";
const ARTIFACT_URL: &str = "https://updates.tend.dev/0.2.0/Tend.app.tar.gz";
const NEW: Version = Version { major: 0, minor: 2, patch: 0 };
/// `Tend.app/` (an Info.plist and `Contents/MacOS/tend`, both 0.2.0), signed once by
/// `tooling/release/test-signer.ts` as version 0.2.0, floor 0.1.0, file `Tend.app.tar.gz` and its digest.
const APP: &[u8] = include_bytes!("fixtures/Tend.app.tar.gz");
const APP_KEY: &str = include_str!("fixtures/update.pub");
const APP_SIGNATURE: &str = include_str!("fixtures/Tend.app.tar.gz.sig");
/// The same app whose own Info.plist says 0.3.0, signed by the same key as 0.2.0.
const INSIDE_030: &[u8] = include_bytes!("fixtures/Tend-0.3.0-inside.app.tar.gz");
const INSIDE_030_SIGNATURE: &str = include_str!("fixtures/Tend-0.3.0-inside.app.tar.gz.sig");

/// The app's key as a test holds it: a signature is the app's when it reads `app-signed` and then
/// the trusted comment it signs.
struct Key;

impl Verify for Key {
    fn comment(&self, signature: &str) -> Option<String> {
        signature.strip_prefix("app-signed\n").map(str::to_owned)
    }

    fn verify(&self, _artifact: &[u8], signature: &str) -> Option<String> {
        self.comment(signature)
    }
}

/// The app's signature over a release of `version` from `floor`, named `file` with digest `sha256`.
fn signature(version: &str, floor: &str, file: &str, sha256: &str) -> String {
    format!("app-signed\ntimestamp:1\tfile:{file}\tversion:{version}\tfloor:{floor}\tsha256:{sha256}")
}

struct Daemon(Result<(), String>);

impl Hold for Daemon {
    fn idle(&self) -> BoxFuture<'_, Result<Box<dyn Send>, String>> {
        futures::future::ready(self.0.clone().map(|()| Box::new(()) as Box<dyn Send>)).boxed()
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
    signed(&signature("0.2.0", "0.1.0", "Tend.app.tar.gz", &sha(artifact)))
}

fn signed(signature: &str) -> Release {
    Release { version: NEW, url: ARTIFACT_URL.into(), signature: signature.into() }
}

impl Bench {
    fn core(&self) -> UpdateCore {
        UpdateCore::new(self.w.world.clone(), self.install.clone(), FEED.into(), self.app.clone(), Arc::new(Key))
    }

    fn feed(&self, version: &str) {
        let body = serde_json::json!({ "url": ARTIFACT_URL, "signature": signature(version, "0.1.0", "Tend.app.tar.gz", &sha(APP)) });
        self.w.http.respond(Method::Get, FEED, ok(body.to_string()));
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

    assert_eq!(core.check().await, Ok(Some(release(APP))));
    assert_eq!(core.check().await, Ok(None));
    assert!(core.check().await.is_err(), "an unanswered feed is no answer that nothing is newer");
}

// traces: N3 not "The TS app's feed and alpha numbers"
#[tokio::test(flavor = "multi_thread")]
async fn the_ts_apps_alpha_line_is_never_offered_and_only_the_apps_own_feed_is_read() {
    let b = bench();
    b.feed("0.0.1-alpha.197");

    assert_eq!(b.core().check().await, Ok(None));
    assert!(b.w.http.sent().iter().all(|request| request.url == FEED));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_release_whose_digest_and_signature_hold_is_staged_in_the_apps_own_folder() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "0.1.0+c3680b54fcee");
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));

    let staged = b.core().stage(&release(APP)).await.unwrap();

    assert_eq!(staged.version, NEW);
    assert!(staged.dir.starts_with(&b.install.data_dir));
    assert_eq!(b.w.world.files.list(&staged.dir).await.unwrap(), vec![staged.dir.join("Contents")]);
    assert_eq!(&b.w.world.files.read(&staged.dir.join("Contents/MacOS/tend")).await.unwrap()[..], b"#!/bin/sh\necho tend 0.2.0\n");
    assert!(b.w.world.files.read(&staged.dir.join("Contents/Info.plist")).await.is_ok());
}

// traces: N3 keep "The running build's version is read from the daemon's build id (tend-daemon-<version>), and an archived program is staged runnable"
#[tokio::test(flavor = "multi_thread")]
async fn the_running_daemons_build_id_names_its_version_and_a_staged_program_stays_runnable() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "tend-daemon-0.1.0");
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));

    let staged = b.core().stage(&release(APP)).await.unwrap();

    assert!(b.w.world.files.is_program(&staged.dir.join("Contents/MacOS/tend")).await.unwrap(), "the app's program lost its x bit");
    assert!(!b.w.world.files.is_program(&staged.dir.join("Contents/Info.plist")).await.unwrap(), "a plain file became a program");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_daemon_build_id_below_the_floor_is_refused_by_its_version() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "tend-daemon-0.0.9");
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));

    let refused = b.core().stage(&release(APP)).await;

    assert_eq!(refused, Err(UpdateFault::BelowFloor { running: "tend-daemon-0.0.9".into(), floor: Version { major: 0, minor: 1, patch: 0 } }));
}

#[test]
fn a_version_reads_major_minor_patch_and_nothing_else() {
    assert_eq!(tend_update::version_of("0.2.0"), Some(NEW));
    assert_eq!(tend_update::version_of("0.2.0+c3680b54"), Some(NEW));
    assert_eq!(tend_update::version_of("0.2"), None);
    assert_eq!(tend_update::version_of("tend-daemon-0.2.0"), None, "only the running daemon's build id is read past its name");
    assert_eq!(tend_update::version_of("alpha.86"), None);
}

// traces: N3 keep "The stager's read of the running build is a typed failure (connect, timeout, unanswered, status, decode, identity, no build) that the update line names; a refused prepare of the same build is retried at the next scheduled check, and the line says when"
#[tokio::test(flavor = "multi_thread")]
async fn a_running_build_that_cannot_be_read_refuses_the_stage_naming_why_and_when_it_tries_again() {
    let b = bench();
    let core = b.core();
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));
    let retry_at = b.w.clock.wall().checked_add(CHECK_EVERY).unwrap();

    let unconnected = core.stage(&release(APP)).await.unwrap_err();
    let refusing = daemon(&b.install.socket, 503, "0.1.0");
    let refused = core.stage(&release(APP)).await.unwrap_err();
    refusing.abort();
    let _answering = daemon(&b.install.socket, 200, "0.1.0");
    b.w.clock.advance(CHECK_EVERY);
    let staged = core.stage(&release(APP)).await;

    assert!(matches!(&unconnected, UpdateFault::RunningBuild { why: BuildRead::Connect(_), retry_at: at } if *at == retry_at));
    assert_eq!(refused, UpdateFault::RunningBuild { why: BuildRead::Status(503), retry_at });
    assert_eq!(refused.to_string(), format!("Could not prepare the update: the running daemon's health read failed: status 503. Trying again at {retry_at}."));
    assert!(staged.is_ok());
    assert_eq!(b.downloads(), 1, "a refused prepare never downloaded");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_running_build_below_the_signed_floor_is_refused_and_nothing_is_staged() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "0.0.9+old");
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));

    let refused = b.core().stage(&release(APP)).await;

    assert_eq!(refused, Err(UpdateFault::BelowFloor { running: "0.0.9+old".into(), floor: Version { major: 0, minor: 1, patch: 0 } }));
    assert!(b.w.world.files.list(&b.install.data_dir.join("updates")).await.is_err());
}

// traces: N3 keep "A signature counts only for the release it names: the release tooling signs the version, floor, file name and digest in the signature's trusted comment, every one is read from there rather than the unsigned feed"
#[tokio::test(flavor = "multi_thread")]
async fn the_version_floor_file_and_digest_are_read_from_the_signature_never_from_the_feed() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "0.1.0");
    let core = b.core();
    b.w.http.respond(
        Method::Get,
        FEED,
        ok(serde_json::json!({ "url": ARTIFACT_URL, "signature": signature("0.2.0", "0.1.0", "Tend.app.tar.gz", &sha(APP)), "version": "9.9.9" }).to_string()),
    );
    let refused = [
        (signature("0.2.0", "0.1.0", "Tend.app.tar.gz", &sha(b"another build")), UpdateFault::Digest),
        (
            signature("0.2.0", "0.1.5", "Tend.app.tar.gz", &sha(APP)),
            UpdateFault::BelowFloor { running: "0.1.0".into(), floor: Version { major: 0, minor: 1, patch: 5 } },
        ),
        (
            signature("0.2.0", "0.1.0", "Tend-0.1.1.app.tar.gz", &sha(APP)),
            UpdateFault::Mismatch("the signature names Tend-0.1.1.app.tar.gz, not Tend.app.tar.gz".into()),
        ),
        ("app-signed\ntimestamp:1\tfile:Tend.app.tar.gz".into(), UpdateFault::Signature),
    ];

    assert!(core.check().await.is_err(), "a feed carrying its own version is not the app's feed");
    b.feed("0.3.0");
    assert_eq!(core.check().await.map(|release| release.map(|r| r.version)), Ok(Some(Version { major: 0, minor: 3, patch: 0 })));
    for (signature, fault) in refused {
        b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));
        assert_eq!(core.stage(&signed(&signature)).await, Err(fault));
    }
    assert!(b.w.world.files.list(&b.install.data_dir.join("updates")).await.is_err());
}

// traces: N3 keep "an update whose unpacked build's own version differs from the signed version is refused"
#[tokio::test(flavor = "multi_thread")]
async fn an_unpacked_build_whose_own_version_differs_from_the_signed_one_is_refused() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "0.1.0");
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(INSIDE_030));
    let core = UpdateCore::new(b.w.world.clone(), b.install.clone(), FEED.into(), b.app.clone(), Arc::new(MinisignKey::new(APP_KEY).unwrap()));

    let refused = core.stage(&signed(INSIDE_030_SIGNATURE)).await;

    assert_eq!(refused, Err(UpdateFault::Mismatch("the build inside is 0.3.0, not the signed 0.2.0".into())));
    assert!(b.w.world.files.list(&b.install.data_dir.join("updates")).await.is_err());
}

// traces: N3 keep "no update installs a version at or below the one running"
#[tokio::test(flavor = "multi_thread")]
async fn no_update_installs_a_version_at_or_below_the_one_running() {
    let b = bench();
    let core = b.core();
    let _daemon = daemon(&b.install.socket, 200, "0.2.0+c3680b54fcee");
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));

    let same = core.stage(&release(APP)).await;
    let older = core.stage(&signed(&signature("0.1.0", "0.1.0", "Tend.app.tar.gz", &sha(APP)))).await;

    assert_eq!(same, Err(UpdateFault::NotNewer { running: "0.2.0+c3680b54fcee".into(), signed: NEW }));
    assert_eq!(older, Err(UpdateFault::NotNewer { running: "0.2.0+c3680b54fcee".into(), signed: Version { major: 0, minor: 1, patch: 0 } }));
    assert!(b.w.world.files.list(&b.install.data_dir.join("updates")).await.is_err());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_download_that_is_not_the_named_build_or_not_signed_by_the_app_is_never_staged() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "0.1.0");
    let core = b.core();
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(&b"tampered"[..]));
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));
    let unsigned = signed("someone-else");

    assert_eq!(core.stage(&release(APP)).await, Err(UpdateFault::Digest));
    assert_eq!(core.stage(&unsigned).await, Err(UpdateFault::Signature));
    assert!(b.w.world.files.list(&b.install.data_dir.join("updates")).await.is_err());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_swap_waits_for_the_hold_and_keeps_the_build_it_replaces() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "0.1.0");
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));
    b.w.world.files.write_atomic(&b.app.join("artifact"), Bytes::from_static(b"old app")).await.unwrap();
    let core = b.core();
    let staged = core.stage(&release(APP)).await.unwrap();

    let held = core.swap(staged.clone(), &Daemon(Err("a session is working".into()))).await;
    let unchanged = b.w.world.files.read(&b.app.join("artifact")).await.unwrap();
    let swapped = core.swap(staged, &Daemon(Ok(()))).await;

    assert_eq!(held, SwapOutcome::Held("a session is working".into()));
    assert_eq!(&unchanged[..], b"old app");
    assert_eq!(swapped, SwapOutcome::Swapped(NEW));
    assert_eq!(&b.w.world.files.read(&b.app.join("Contents/MacOS/tend")).await.unwrap()[..], b"#!/bin/sh\necho tend 0.2.0\n");
    assert!(b.w.world.files.read(&b.app.join("artifact")).await.is_err(), "nothing of the old build is left in the app");
    let previous = b.install.data_dir.join("updates/previous/artifact");
    assert_eq!(&b.w.world.files.read(&previous).await.unwrap()[..], b"old app");
}

#[test]
fn the_apps_key_verifies_its_own_signature_and_nothing_else() {
    let key = MinisignKey::new(APP_KEY).unwrap();
    let comment = format!("timestamp:1767603600\tfile:Tend.app.tar.gz\tversion:0.2.0\tfloor:0.1.0\tsha256:{}", sha(APP));

    assert_eq!(key.verify(APP, APP_SIGNATURE), Some(comment.clone()));
    assert_eq!(key.comment(APP_SIGNATURE), Some(comment));
    assert_eq!(key.verify(b"another build", APP_SIGNATURE), None);
    assert_eq!(key.verify(APP, "not a signature"), None);
    assert!(MinisignKey::new("not a key").is_err());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_release_signed_by_the_apps_key_stages_through_the_minisign_adapter() {
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "0.1.0");
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));
    let core = UpdateCore::new(b.w.world.clone(), b.install.clone(), FEED.into(), b.app.clone(), Arc::new(MinisignKey::new(APP_KEY).unwrap()));

    let staged = core.stage(&signed(APP_SIGNATURE)).await;

    assert!(staged.is_ok(), "{staged:?}");
}

/// A `.tar.gz` of `entries`: (path, kind, bytes), written raw so a path may leave its folder.
fn archive(entries: &[(&str, tar::EntryType, &[u8])]) -> Vec<u8> {
    let mut tar = tar::Builder::new(flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default()));
    for (path, kind, bytes) in entries {
        let mut header = tar::Header::new_gnu();
        header.as_gnu_mut().unwrap().name[..path.len()].copy_from_slice(path.as_bytes());
        header.set_entry_type(*kind);
        header.set_size(bytes.len() as u64);
        header.set_mode(0o644);
        header.set_cksum();
        tar.append(&header, *bytes).unwrap();
    }
    tar.into_inner().unwrap().finish().unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn an_archive_that_is_not_one_app_folder_of_plain_files_is_never_staged() {
    use tar::EntryType::{Regular, Symlink};
    let b = bench();
    let _daemon = daemon(&b.install.socket, 200, "0.1.0");
    let core = b.core();
    let refused = [
        archive(&[("Tend.app/../../escape", Regular, b"x")]),
        archive(&[("/etc/escape", Regular, b"x")]),
        archive(&[("Tend.app/link", Symlink, b"")]),
        archive(&[("Tend.app/a", Regular, b"x"), ("Other.app/b", Regular, b"y")]),
        archive(&[]),
        b"not gzip".to_vec(),
    ];

    for artifact in &refused {
        b.w.http.respond(Method::Get, ARTIFACT_URL, ok(artifact.clone()));
        let staged = core.stage(&release(artifact)).await;
        assert!(matches!(staged, Err(UpdateFault::Unpack(_))), "{staged:?}");
    }
    assert!(b.w.world.files.list(&b.install.data_dir.join("updates")).await.is_err());
}
