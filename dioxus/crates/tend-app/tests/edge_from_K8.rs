//! K8's edge into A16 `updater`: D34 keeps the update hold D2 serves at `GET /v1/update/hold`,
//! and A16 fills N3's `Hold` from it through C1's `Client::update_hold`. What D34 needs from the
//! app, from the cards and the two ledgers alone: the app swaps only once the hold says `Held`,
//! keeps the hold (one open request) until the swap ends and lets it go by hanging up, never
//! leaves the daemon held when it gives up, and never holds the daemon (which stops every turn)
//! without a build staged to swap.
//!
//! The daemon here is the far end of D2's route as the card names it: one hold per request, its
//! C2 lines as NDJSON, the caller hanging up as the hold let go. The hang-up is what D34 observes,
//! so it is what these tests assert.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::io::{ErrorKind, Read, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::PathBuf;
use std::sync::Arc;

use jiff::tz::TimeZone;
use tend_app::updater::{DaemonHold, UpdateUi, run_updates};
use tend_client::Client;
use tend_update::{CHECK_EVERY, Hold, UpdateCore, Verify};
use tend_wire::next::HoldLine;
use tend_world::{FakeWorld, Install};

/// Polls a non-blocking step, yielding to the runtime between tries, until it answers.
async fn eventually<T>(what: &str, mut step: impl FnMut() -> Option<T>) -> T {
    for _ in 0..100_000 {
        if let Some(value) = step() {
            return value;
        }
        tokio::task::yield_now().await;
    }
    panic!("never: {what}");
}

async fn settle() {
    for _ in 0..2_000 {
        tokio::task::yield_now().await;
    }
}

/// The daemon's side of the hold route, on a real socket.
struct Daemon {
    _dir: tempfile::TempDir,
    socket: PathBuf,
    listener: UnixListener,
}

impl Daemon {
    fn new() -> Daemon {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("d.sock");
        let listener = UnixListener::bind(&socket).unwrap();
        listener.set_nonblocking(true).unwrap();
        Daemon { _dir: dir, socket, listener }
    }

    fn app(&self) -> Client {
        Client::for_app(&self.socket, "app-credential").unwrap()
    }

    /// Whether any request has reached the daemon.
    fn asked(&self) -> bool {
        match self.listener.accept() {
            Ok(_) => true,
            Err(error) if error.kind() == ErrorKind::WouldBlock => false,
            Err(error) => panic!("accept: {error}"),
        }
    }

    /// The next request, read up to the end of its head.
    async fn request(&self) -> Asked {
        let stream = eventually("the app asks the daemon", || match self.listener.accept() {
            Ok((stream, _)) => Some(stream),
            Err(error) if error.kind() == ErrorKind::WouldBlock => None,
            Err(error) => panic!("accept: {error}"),
        })
        .await;
        stream.set_nonblocking(true).unwrap();
        let mut asked = Asked { stream, head: Vec::new() };
        eventually("the request's head arrives", || {
            let mut buf = [0u8; 1024];
            match asked.stream.read(&mut buf) {
                Ok(0) => panic!("the app hung up before asking"),
                Ok(n) => asked.head.extend_from_slice(&buf[..n]),
                Err(error) if error.kind() == ErrorKind::WouldBlock => {}
                Err(error) => panic!("read: {error}"),
            }
            asked.head.windows(4).any(|w| w == b"\r\n\r\n").then_some(())
        })
        .await;
        asked
    }
}

/// One request on the daemon's side.
struct Asked {
    stream: UnixStream,
    head: Vec<u8>,
}

impl Asked {
    fn line(&self) -> String {
        String::from_utf8_lossy(&self.head).lines().next().unwrap_or_default().to_owned()
    }

    fn holds(&mut self) {
        self.stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-type: application/x-ndjson\r\ntransfer-encoding: chunked\r\n\r\n").unwrap();
    }

    fn says(&mut self, line: HoldLine) {
        let mut text = serde_json::to_string(&line).unwrap();
        text.push('\n');
        self.stream.write_all(format!("{:x}\r\n{text}\r\n", text.len()).as_bytes()).unwrap();
    }

    fn says_raw(&mut self, text: &str) {
        self.stream.write_all(format!("{:x}\r\n{text}\r\n", text.len()).as_bytes()).unwrap();
    }

    fn ends(&mut self) {
        self.stream.write_all(b"0\r\n\r\n").unwrap();
    }

    fn refuses(&mut self, message: &str) {
        let body = serde_json::json!({ "error": { "message": message, "code": "forbidden" } }).to_string();
        let head = format!("HTTP/1.1 400 Bad Request\r\ncontent-type: application/json\r\ncontent-length: {}\r\n\r\n", body.len());
        self.stream.write_all(head.as_bytes()).unwrap();
        self.stream.write_all(body.as_bytes()).unwrap();
    }

    /// Whether the app has hung up, which lets the hold go.
    fn hung_up(&mut self) -> bool {
        let mut buf = [0u8; 64];
        loop {
            match self.stream.read(&mut buf) {
                Ok(0) => return true,
                Ok(_) => {}
                Err(error) if error.kind() == ErrorKind::WouldBlock => return false,
                Err(error) if error.kind() == ErrorKind::ConnectionReset => return true,
                Err(error) => panic!("read: {error}"),
            }
        }
    }

    async fn let_go(&mut self) {
        eventually("the app lets the hold go", || self.hung_up().then_some(())).await;
    }
}

type Waiting = tokio::task::JoinHandle<Result<Box<dyn Send>, String>>;

fn wait_idle(client: Client) -> Waiting {
    tokio::spawn(async move { DaemonHold(client).idle().await })
}

async fn answer(waiting: Waiting) -> Result<Box<dyn Send>, String> {
    eventually("the wait for idle answers", || waiting.is_finished().then_some(())).await;
    waiting.await.unwrap()
}

#[tokio::test]
async fn the_app_takes_the_daemons_update_hold_on_its_route() {
    let daemon = Daemon::new();
    let waiting = wait_idle(daemon.app());

    let asked = daemon.request().await;

    assert_eq!(asked.line(), "GET /v1/update/hold HTTP/1.1");
    waiting.abort();
}

#[tokio::test]
async fn the_app_waits_while_sessions_still_work_and_is_idle_only_once_the_daemon_holds() {
    let daemon = Daemon::new();
    let waiting = wait_idle(daemon.app());
    let mut asked = daemon.request().await;

    asked.holds();
    asked.says(HoldLine::Waiting { working: 2 });
    asked.says(HoldLine::Waiting { working: 1 });
    settle().await;
    assert!(!waiting.is_finished(), "idle while two, then one, session still work");

    asked.says(HoldLine::Held);
    assert!(answer(waiting).await.is_ok(), "the daemon holds, so the app may swap");
}

#[tokio::test]
async fn a_waiting_line_with_none_working_is_not_yet_the_hold() {
    let daemon = Daemon::new();
    let waiting = wait_idle(daemon.app());
    let mut asked = daemon.request().await;

    asked.holds();
    asked.says(HoldLine::Waiting { working: 0 });
    settle().await;

    assert!(!waiting.is_finished(), "only `Held` says no turn starts; a count of none does not");
    waiting.abort();
}

#[tokio::test]
async fn the_hold_stays_held_while_the_app_keeps_it_and_goes_when_it_lets_go() {
    let daemon = Daemon::new();
    let waiting = wait_idle(daemon.app());
    let mut asked = daemon.request().await;
    asked.holds();
    asked.says(HoldLine::Held);

    let hold = answer(waiting).await.unwrap();
    settle().await;
    assert!(!asked.hung_up(), "the swap runs under the hold, so the daemon keeps it");

    drop(hold);
    asked.let_go().await;
}

#[tokio::test]
async fn an_app_that_stops_waiting_never_leaves_the_daemon_held() {
    let daemon = Daemon::new();
    let waiting = wait_idle(daemon.app());
    let mut asked = daemon.request().await;
    asked.holds();
    asked.says(HoldLine::Waiting { working: 1 });
    settle().await;

    waiting.abort();

    asked.let_go().await;
}

#[tokio::test]
async fn a_hold_the_daemon_ends_before_holding_is_no_hold_and_leaves_nothing_open() {
    let daemon = Daemon::new();
    let waiting = wait_idle(daemon.app());
    let mut asked = daemon.request().await;
    asked.holds();
    asked.says(HoldLine::Waiting { working: 1 });

    asked.ends();

    let why = answer(waiting).await.err().expect("an ended hold holds nothing");
    assert!(!why.is_empty());
    asked.let_go().await;
}

#[tokio::test]
async fn a_hold_the_daemon_refuses_is_no_hold_and_names_the_daemons_words() {
    let daemon = Daemon::new();
    let waiting = wait_idle(daemon.app());
    let mut asked = daemon.request().await;

    asked.refuses("only the person's app holds the daemon for an update");

    let why = answer(waiting).await.err().expect("a refused hold holds nothing");
    assert!(why.contains("only the person's app holds the daemon for an update"), "{why}");
}

#[tokio::test]
async fn a_hold_line_the_app_cannot_read_is_no_hold_and_lets_the_daemon_go() {
    let daemon = Daemon::new();
    let waiting = wait_idle(daemon.app());
    let mut asked = daemon.request().await;
    asked.holds();

    asked.says_raw("{\"held\":{\"by\":\"someone\"}}\n");

    assert!(answer(waiting).await.is_err(), "a line that is not C2's is not the hold");
    asked.let_go().await;
}

#[tokio::test]
async fn no_daemon_to_hold_is_no_hold() {
    let daemon = Daemon::new();
    let socket = daemon.socket.clone();
    drop(daemon);

    let why = answer(wait_idle(Client::for_app(&socket, "app-credential").unwrap())).await.err();

    assert!(why.is_some_and(|why| !why.is_empty()), "nothing to hold is a reason, never a hold");
}

#[tokio::test]
async fn each_wait_takes_its_own_hold_and_the_first_is_gone_before_the_second() {
    let daemon = Daemon::new();
    let first = wait_idle(daemon.app());
    let mut asked = daemon.request().await;
    asked.holds();
    asked.says(HoldLine::Held);
    drop(answer(first).await.unwrap());
    asked.let_go().await;

    let second = wait_idle(daemon.app());
    let mut again = daemon.request().await;
    again.holds();
    again.says(HoldLine::Held);

    assert!(answer(second).await.is_ok());
    again.ends();
}

struct RefusesEverySignature;

impl Verify for RefusesEverySignature {
    fn comment(&self, _signature: &str) -> Option<String> {
        None
    }

    fn verify(&self, _artifact: &[u8], _signature: &str) -> Option<String> {
        None
    }
}

#[tokio::test]
async fn the_app_never_holds_the_daemon_without_a_build_to_swap() {
    let fw = FakeWorld::new();
    let daemon = Daemon::new();
    let dir = tempfile::tempdir().unwrap();
    let install = Install::under(dir.path());
    let core = UpdateCore::new(
        fw.world.clone(),
        install,
        "https://updates.example/feed.json".to_owned(),
        dir.path().join("Tend.app"),
        Arc::new(RefusesEverySignature),
    );
    let hold: Box<dyn Hold> = Box::new(DaemonHold(daemon.app()));
    let ui = UpdateUi {
        hold,
        show: Box::new(|_| {}),
        presses: futures::channel::mpsc::unbounded().1,
        zone: TimeZone::UTC,
        clock: fw.world.clock.clone(),
        timers: fw.world.timers.clone(),
    };
    let mut updates = std::pin::pin!(run_updates(&core, ui));

    for _ in 0..3 {
        eventually("the loop sleeps until the next check", || {
            assert!(futures::FutureExt::now_or_never(updates.as_mut()).is_none(), "no update, so no relaunch");
            (fw.clock.sleeping() > 0).then_some(())
        })
        .await;
        settle().await;
        assert!(!daemon.asked(), "a feed with nothing to stage never stops a turn on the daemon");
        fw.clock.advance(CHECK_EVERY);
    }
}
