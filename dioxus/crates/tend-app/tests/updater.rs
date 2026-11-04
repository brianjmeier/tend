#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::channel::oneshot;
use futures::future::{BoxFuture, Either, select};
use jiff::tz::{Offset, TimeZone};
use sha2::{Digest, Sha256};
use tend_app::catalog::settings::updates::{NO_CHANNEL, UpdatesView};
use tend_app::updater::{Channel, DaemonHold, UpdateOutcome, UpdateUi, Updating, bundle_of, relaunch, run_updates};
use tend_client::Client;
use tend_update::{CHECK_EVERY, Hold, UpdateCore, Verify};
use tend_world::{Bytes, FakeWorld, HttpResponse, Install, Method, Version};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{UnixListener, UnixStream};
use tokio::sync::mpsc;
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
    daemon_keeping(socket, build).0
}

/// What the test makes one of the daemon's update holds say, line by line; `END` ends the hold
/// without holding.
type Says = mpsc::UnboundedSender<&'static str>;
type Kept = (mpsc::UnboundedReceiver<&'static str>, oneshot::Sender<()>);
const END: &str = "end";
const HELD: &str = r#""held""#;

/// The update holds the daemon keeps, in the order the app asks for them; a hold no test scripted
/// is refused.
#[derive(Clone, Default)]
struct Keeps(Arc<Mutex<VecDeque<Kept>>>);

impl Keeps {
    /// The next hold: what it says, and a signal that resolves once the app lets it go.
    fn next(&self) -> (Says, oneshot::Receiver<()>) {
        let (says, said) = mpsc::unbounded_channel();
        let (let_go, heard) = oneshot::channel();
        self.0.lock().unwrap().push_back((said, let_go));
        (says, heard)
    }
}

/// A daemon on `socket` whose health names `build` and whose update holds say what the test sends.
fn daemon_keeping(socket: &Path, build: &str) -> (JoinHandle<()>, Keeps) {
    let _ = std::fs::remove_file(socket);
    let listener = UnixListener::bind(socket).unwrap();
    let body = format!(r#"{{"protocolVersion":1,"daemonInstanceId":"one","buildId":"{build}","status":"ready"}}"#);
    let keeps = Keeps::default();
    let kept = keeps.clone();
    let served = tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let mut head = Vec::new();
            let mut byte = [0u8; 1];
            while !head.ends_with(b"\r\n\r\n") && stream.read(&mut byte).await.unwrap_or(0) == 1 {
                head.push(byte[0]);
            }
            let reply = if !head.starts_with(b"GET /v1/update/hold ") {
                format!("HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len())
            } else if let Some(hold) = kept.0.lock().unwrap().pop_front() {
                tokio::spawn(keep(stream, hold));
                continue;
            } else {
                let refused = r#"{"error":{"message":"another update holds this daemon"}}"#;
                format!("HTTP/1.1 409 Conflict\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{refused}", refused.len())
            };
            let _ = stream.write_all(reply.as_bytes()).await;
        }
    });
    (served, keeps)
}

/// Keeps one hold open, saying each line the test sends, until the test ends it or the app hangs up.
async fn keep(mut stream: UnixStream, (mut said, let_go): Kept) {
    stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-type: application/x-ndjson\r\ntransfer-encoding: chunked\r\n\r\n").await.unwrap();
    let mut hang_up = [0u8; 1];
    loop {
        tokio::select! {
            line = said.recv() => match line {
                Some(END) | None => return stream.write_all(b"0\r\n\r\n").await.unwrap(),
                Some(line) => stream.write_all(format!("{:x}\r\n{line}\n\r\n", line.len() + 1).as_bytes()).await.unwrap(),
            },
            _ = stream.read(&mut hang_up) => {
                let _ = let_go.send(());
                return;
            }
        }
    }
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
    fn idle(&self) -> BoxFuture<'_, Result<Box<dyn Send>, String>> {
        let next = self.0.lock().unwrap().pop_front();
        async move {
            let answer = match next {
                Some(answer) => answer.await.unwrap_or_else(|_| Err("the daemon went away".into())),
                None => Err("no answer scripted".into()),
            };
            answer.map(|()| Box::new(()) as Box<dyn Send>)
        }
        .boxed()
    }
}

struct Bench {
    w: FakeWorld,
    install: Install,
    app: PathBuf,
    holds: Holds,
    shown: Arc<Mutex<Vec<UpdatesView>>>,
    presses: futures::channel::mpsc::UnboundedSender<()>,
    pressed: Mutex<Option<futures::channel::mpsc::UnboundedReceiver<()>>>,
    _dir: tempfile::TempDir,
}

async fn bench() -> Bench {
    let dir = tempfile::tempdir().unwrap();
    let (presses, pressed) = futures::channel::mpsc::unbounded();
    let b = Bench {
        w: FakeWorld::new(),
        install: Install::under(dir.path()),
        app: PathBuf::from("/Applications/Tend.app"),
        holds: Holds::default(),
        shown: Arc::default(),
        presses,
        pressed: Mutex::new(Some(pressed)),
        _dir: dir,
    };
    b.w.world.files.write_atomic(&b.app.join("artifact"), Bytes::from_static(OLD_APP)).await.unwrap();
    b.w.http.respond(Method::Get, ARTIFACT_URL, ok(APP));
    b
}

const READY: &str = "0.2.0 is ready. You're on 0.1.0.";
const INSTALLS: &str = "0.2.0 installs once no agent is working.";
const INSTALLED: &str = "0.2.0 is installed; restarting into it.";

impl Bench {
    fn core(&self) -> UpdateCore {
        UpdateCore::new(self.w.world.clone(), self.install.clone(), FEED.into(), self.app.clone(), Arc::new(Key))
    }

    /// The person's zone: two hours east of UTC, so the fake clock's 09:00Z reads 11:00.
    fn ui(&self) -> UpdateUi {
        let shown = self.shown.clone();
        UpdateUi {
            hold: Box::new(self.holds.clone()),
            show: Box::new(move |view| shown.lock().unwrap().push(view)),
            presses: self.pressed.lock().unwrap().take().expect("one loop per bench"),
            zone: TimeZone::fixed(Offset::constant(2)),
            clock: self.w.world.clock.clone(),
            timers: self.w.world.timers.clone(),
        }
    }

    /// The person presses Install and restart.
    fn press(&self) {
        self.presses.unbounded_send(()).unwrap();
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

    fn shown(&self) -> Vec<UpdatesView> {
        self.shown.lock().unwrap().clone()
    }

    fn lines(&self) -> Vec<String> {
        self.shown().into_iter().map(|view| view.line).collect()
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
        self.until(|b| b.shown.lock().unwrap().len() >= n && b.w.clock.sleeping() > 0).await;
    }

    /// Lets the loop run until it says `line`.
    async fn says(&self, line: &str) {
        self.until(|b| b.lines().iter().any(|said| said == line)).await;
    }

    /// Waits for the ready line and presses Install and restart.
    async fn install(&self) {
        self.says(READY).await;
        self.press();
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

// traces: A16 keep "A staged build swaps only after the person's Install and restart"
#[tokio::test(flavor = "multi_thread")]
async fn a_staged_build_waits_for_the_persons_press_and_then_for_the_daemon_to_hold_idle() {
    let b = bench().await;
    let _daemon = daemon(&b.install.socket, "tend-daemon-0.1.0");
    b.feed("app-signed");
    let idle = b.holds.later();

    let core = b.core();
    let run = run_updates(&core, b.ui());
    let drive = async {
        b.says(READY).await;
        b.w.clock.advance(CHECK_EVERY);
        b.until(|b| b.w.clock.sleeping() > 0).await;
        let unpressed = b.running_app().await;
        b.press();
        b.says(INSTALLS).await;
        let while_working = b.running_app().await;
        idle.send(Ok(())).unwrap();
        (unpressed, while_working)
    };
    let (outcome, (unpressed, while_working)) = futures::join!(run, drive);

    assert_eq!(unpressed, OLD_APP, "nothing swaps before the person presses");
    assert_eq!(while_working, OLD_APP, "nothing swaps while an agent works");
    assert_eq!(outcome, UpdateOutcome::Relaunch(NEW));
    assert_eq!(&b.w.world.files.read(&b.app.join("Contents/MacOS/tend")).await.unwrap()[..], b"#!/bin/sh\necho tend 0.2.0\n");
    assert!(b.w.world.files.is_program(&b.app.join("Contents/MacOS/tend")).await.unwrap(), "the swapped build's program cannot run");
    assert_eq!(b.lines(), [READY, INSTALLS, INSTALLED]);
    assert!(b.shown()[0].ready, "the ready line offers Install and restart");
    assert!(!b.shown()[1].ready, "a pressed install offers it no more");
    assert_eq!(b.feed_reads(), 1, "a staged build is not looked for again");
}

// traces: A16 keep "a press made before a build is ready installs nothing"
#[tokio::test(flavor = "multi_thread")]
async fn a_press_made_before_a_build_is_ready_installs_nothing() {
    let b = bench().await;
    let _daemon = daemon(&b.install.socket, "0.1.0");
    b.feed("app-signed");
    b.holds.answer(Ok(()));
    b.press();

    let outcome = run_beside(&b, b.said(1)).await;

    assert_eq!(outcome, None);
    assert_eq!(b.lines(), [READY]);
    assert_eq!(b.running_app().await, OLD_APP);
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
        b.install().await;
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
async fn a_daemon_that_will_not_hold_keeps_the_staged_build_and_the_next_check_swaps_it_without_a_second_press_or_download() {
    let b = bench().await;
    let _daemon = daemon(&b.install.socket, "0.1.0");
    b.feed("app-signed");
    b.holds.answer(Err("a deploy is running".into()));
    b.holds.answer(Ok(()));

    let outcome = run_beside(&b, async {
        b.install().await;
        b.said(3).await;
        b.w.clock.advance(CHECK_EVERY);
        futures::future::pending::<()>().await;
    })
    .await;

    assert_eq!(outcome, Some(UpdateOutcome::Relaunch(NEW)));
    assert_eq!(b.lines()[2], "0.2.0 waits: a deploy is running. Trying again at 11:10.");
    assert_eq!(b.downloads(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_running_build_under_the_version_floor_is_refused_and_nothing_swaps() {
    let b = bench().await;
    let _daemon = daemon(&b.install.socket, "tend-daemon-0.0.9");
    b.feed("app-signed");
    b.holds.answer(Ok(()));

    let outcome = run_beside(&b, b.said(1)).await;

    assert_eq!(outcome, None);
    assert_eq!(b.lines(), ["The running build tend-daemon-0.0.9 is older than 0.1.0, the oldest this update moves from."]);
    assert_eq!(b.running_app().await, OLD_APP);
}

#[tokio::test(flavor = "multi_thread")]
async fn with_no_newer_release_it_reads_the_feed_again_every_check_and_says_once_that_tend_is_up_to_date() {
    let b = bench().await;
    let running =
        serde_json::json!({ "url": ARTIFACT_URL, "signature": "app-signed\ntimestamp:1\tfile:Tend.app.tar.gz\tversion:0.1.0\tfloor:0.1.0\tsha256:0" });
    for _ in 0..2 {
        b.w.http.respond(Method::Get, FEED, ok(running.to_string()));
    }

    let outcome = run_beside(&b, async {
        b.until(|b| b.feed_reads() == 1 && b.w.clock.sleeping() > 0).await;
        b.w.clock.advance(CHECK_EVERY);
        b.until(|b| b.feed_reads() == 2 && b.w.clock.sleeping() > 0).await;
    })
    .await;

    assert_eq!(outcome, None);
    assert_eq!(b.shown(), [UpdatesView { line: "Tend is up to date.".into(), ready: false, current: Some("0.1.0".into()) }]);
}

// traces: A16 keep "A feed that cannot be read says so, never \"up to date\""
#[tokio::test(flavor = "multi_thread")]
async fn a_feed_that_cannot_be_read_says_so_and_never_that_tend_is_up_to_date() {
    let b = bench().await;
    b.w.http.respond(Method::Get, FEED, Ok(HttpResponse { status: 503, headers: Vec::new(), body: Bytes::new() }));

    let outcome = run_beside(&b, b.said(1)).await;

    assert_eq!(outcome, None);
    assert_eq!(b.lines(), ["Could not read the update feed: status 503. Trying again at 11:10."]);
}

impl Bench {
    /// The loop's settings with the daemon's own update hold, taken over the app's client.
    fn ui_holding(&self) -> UpdateUi {
        UpdateUi { hold: Box::new(DaemonHold(Client::for_app(&self.install.socket, "app-credential").unwrap())), ..self.ui() }
    }

    async fn staged(&self) -> bool {
        self.w.world.files.read(&self.install.data_dir.join("updates/0.2.0/Contents/MacOS/tend")).await.is_ok()
    }

    /// Runs the loop on the daemon's own hold beside `drive`, as `run_beside` does.
    async fn run_holding(&self, drive: impl Future<Output = ()>) -> Option<UpdateOutcome> {
        let core = self.core();
        match select(Box::pin(run_updates(&core, self.ui_holding())), Box::pin(drive)).await {
            Either::Left((outcome, _)) => Some(outcome),
            Either::Right(((), _)) => None,
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_daemons_hold_swaps_only_once_it_says_held_and_lets_the_daemon_go_once_the_build_is_in_place() {
    let b = bench().await;
    let (_daemon, keeps) = daemon_keeping(&b.install.socket, "0.1.0");
    b.feed("app-signed");
    let (says, let_go) = keeps.next();
    says.send(r#"{"waiting":{"working":2}}"#).unwrap();

    let core = b.core();
    let run = run_updates(&core, b.ui_holding());
    let drive = async {
        b.install().await;
        b.says(INSTALLS).await;
        says.send(r#"{"waiting":{"working":1}}"#).unwrap();
        tokio::task::yield_now().await;
        let while_working = b.running_app().await;
        says.send(HELD).unwrap();
        while_working
    };
    let (outcome, while_working) = futures::join!(run, drive);

    assert_eq!(while_working, OLD_APP, "nothing swaps while the daemon still has sessions working");
    assert_eq!(outcome, UpdateOutcome::Relaunch(NEW));
    assert_eq!(&b.w.world.files.read(&b.app.join("Contents/MacOS/tend")).await.unwrap()[..], b"#!/bin/sh\necho tend 0.2.0\n");
    assert_eq!(let_go.await, Ok(()), "the daemon hears the app let its hold go");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_hold_the_daemon_ends_before_holding_swaps_nothing_and_keeps_the_staged_build() {
    let b = bench().await;
    let (_daemon, keeps) = daemon_keeping(&b.install.socket, "0.1.0");
    b.feed("app-signed");
    let (says, _let_go) = keeps.next();
    says.send(r#"{"waiting":{"working":1}}"#).unwrap();
    says.send(END).unwrap();

    let outcome = b
        .run_holding(async {
            b.install().await;
            b.said(3).await;
        })
        .await;

    assert_eq!(outcome, None);
    assert_eq!(b.lines()[2], "0.2.0 waits: the daemon ended its hold before holding. Trying again at 11:10.");
    assert_eq!(b.running_app().await, OLD_APP);
    assert!(b.staged().await, "the staged build stays for the next check");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_daemon_that_refuses_the_hold_swaps_nothing_and_says_why() {
    let b = bench().await;
    let _daemon = daemon(&b.install.socket, "0.1.0");
    b.feed("app-signed");

    let outcome = b
        .run_holding(async {
            b.install().await;
            b.said(3).await;
        })
        .await;

    assert_eq!(outcome, None);
    let waits = &b.lines()[2];
    assert!(waits.starts_with("0.2.0 waits: ") && waits.contains("another update holds this daemon"), "{waits}");
    assert_eq!(b.running_app().await, OLD_APP);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_swap_that_fails_after_the_hold_lets_the_daemon_go_at_once_and_keeps_the_running_build() {
    let b = bench().await;
    let (_daemon, keeps) = daemon_keeping(&b.install.socket, "0.1.0");
    b.feed("app-signed");
    let (says, let_go) = keeps.next();

    let outcome = b
        .run_holding(async {
            b.install().await;
            b.says(INSTALLS).await;
            b.w.world.files.remove(&b.install.data_dir.join("updates/0.2.0")).await.unwrap();
            says.send(HELD).unwrap();
            b.said(3).await;
            // The loop still runs, asleep until its next check: the hold must be gone already.
            let_go.await.unwrap();
        })
        .await;

    assert_eq!(outcome, None);
    let failed = &b.lines()[2];
    assert!(failed.starts_with("0.2.0 did not install: "), "{failed}");
    assert_eq!(b.running_app().await, OLD_APP);
}

// traces: A16 keep "relaunches into the swapped bundle once this app has ended"
#[test]
fn a_relaunch_waits_for_this_app_to_end_then_opens_the_new_build_with_the_same_arguments() {
    let command = relaunch(Path::new("/Applications/Tend.app"), 4242, &["--under".into(), "/tmp/t w".into()]);

    assert_eq!(command.program, PathBuf::from("/bin/sh"));
    let [flag, script, name, pid, app, rest @ ..] = command.args.as_slice() else { panic!("{:?}", command.args) };
    assert_eq!((flag.as_str(), name.as_str(), pid.as_str(), app.as_str()), ("-c", "tend-relaunch", "4242", "/Applications/Tend.app"));
    assert_eq!(rest, ["--under", "/tmp/t w"]);
    assert!(script.contains("kill -0 \"$pid\"") && script.contains("open -n \"$app\" --args \"$@\""), "{script}");
}

// traces: A16 keep "R1 runs the loop only for a build whose channel (TEND_UPDATE_FEED, TEND_UPDATE_KEY) is compiled in and that runs from a .app bundle"
#[test]
fn only_a_build_with_both_halves_of_its_channel_runs_from_its_bundle() {
    let exe = Path::new("/Applications/Tend.app/Contents/MacOS/tend-app");

    assert_eq!(bundle_of(exe), Some(PathBuf::from("/Applications/Tend.app")));
    assert_eq!(bundle_of(Path::new("/work/target/debug/tend-app")), None);
    assert!(matches!(Channel::of(None, None), Ok(None)));
    assert!(matches!(Channel::of(Some("https://u/latest.json"), None), Err(_)), "a feed with no key is a broken build, not a quiet one");
    assert!(matches!(Channel::of(Some("https://u/latest.json"), Some("not a key")), Err(_)));
    let key = include_str!("../../tend-update/tests/fixtures/update.pub");
    assert!(matches!(Channel::of(Some("https://u/latest.json"), Some(key)), Ok(Some(channel)) if channel.feed == "https://u/latest.json"));

    let resolve = |exe: &Path| Updating::resolve(Channel::of(Some("https://u/latest.json"), Some(key)), exe, vec!["--under".into(), "/u".into()]);
    assert_eq!(Updating::resolve(Ok(None), exe, Vec::new()).err().as_deref(), Some(NO_CHANNEL));
    assert!(resolve(Path::new("/work/target/release/tend-app")).is_err(), "a build outside its bundle has nothing to swap");
    let updating = resolve(exe).unwrap();
    assert_eq!((updating.app, updating.args), (PathBuf::from("/Applications/Tend.app"), vec!["--under".to_owned(), "/u".to_owned()]));
}
