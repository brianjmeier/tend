//! K9's edge onto D34: D2 (`serve`) is the server D34 binds on the daemon's socket. These tests stand a
//! running daemon up as R2 will (D1's writer on a temp folder, D2 served through `SocketClaim`, R2's
//! part of a handover played by `old_daemon_lets_go_when_asked`) and check what a caller of D2's socket
//! sees across a handover: the old build until the newcomer is healthy and holds everything, the new
//! build after, and never a socket taken from a daemon that cannot hand over.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_client::Client;
use tend_handover::{Health, OldDaemon, Parts, Revived, Running, Serving, SocketClaim, Standing, WriterClaim, take_over};
use tend_serve::{BuildId, Server, Speakers};
use tend_state::Writer;
use tend_wire::next::SessionId;
use tend_world::{FakeWorld, World};
use tokio::task::JoinHandle;

const OLD: &str = "build-old";
const NEW: &str = "build-new";
const APP: &str = "a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0";

struct Nobody;

impl Speakers for Nobody {
    fn speaker(&self, _credential: &str) -> Option<SessionId> {
        None
    }
}

fn server(build: &'static str) -> Server {
    Server::new(BuildId::from_static(build), APP.to_owned(), Arc::new(Nobody))
}

/// The fake world with real files: D1's writer lock and D2's socket live on a temp folder.
fn world() -> World {
    let fake = FakeWorld::new();
    World { files: World::real().files, ..fake.world }
}

struct Install {
    _dir: tempfile::TempDir,
    state: PathBuf,
    socket: PathBuf,
}

fn install() -> Install {
    let dir = tempfile::tempdir().unwrap();
    let state = dir.path().join("state");
    let socket = dir.path().join("d.sock");
    Install { _dir: dir, state, socket }
}

/// What the socket answers a caller asking its health: the build serving it, or why nothing does.
async fn build_on(socket: &Path) -> Result<String, String> {
    Client::new(socket).health().await.map(|health| health.build_id).map_err(|fault| fault.to_string())
}

/// A daemon's first boot: the writer, then the socket.
async fn first_boot(at: &Install, w: &World, build: &'static str) -> (Arc<Writer>, Serving, Standing) {
    let writer = Arc::new(WriterClaim::new(at.state.clone(), w.clone()).take().await.unwrap());
    let (serving, standing) = SocketClaim::new(at.socket.clone(), server(build), w.files.clone()).take().await.unwrap();
    (writer, serving, standing)
}

/// R2's part when a newcomer asks: stop serving, drop the writer, answer, and exit.
fn old_daemon_lets_go_when_asked(writer: Arc<Writer>, serving: Serving, standing: Standing) -> JoinHandle<()> {
    tokio::spawn(async move {
        let asked = standing.asked().await.unwrap();
        serving.abort();
        let _ = serving.await;
        drop(writer);
        asked.released(&[]).await.unwrap();
    })
}

/// A newcomer's boot phases: healthy or not, and what the socket answered while health was checked.
struct Newcomer {
    socket: PathBuf,
    health: Health,
    seen_during_health: Mutex<Vec<Result<String, String>>>,
}

impl Newcomer {
    fn new(socket: &Path, health: Health) -> Newcomer {
        Newcomer { socket: socket.to_owned(), health, seen_during_health: Mutex::new(Vec::new()) }
    }

    fn seen_during_health(&self) -> Vec<Result<String, String>> {
        self.seen_during_health.lock().unwrap().clone()
    }
}

impl Parts for Newcomer {
    fn health(&self) -> BoxFuture<'_, Health> {
        async move {
            let seen = build_on(&self.socket).await;
            self.seen_during_health.lock().unwrap().push(seen);
            self.health.clone()
        }
        .boxed()
    }

    fn revive(&self, _writer: Arc<tend_state::Writer>) -> BoxFuture<'_, Revived> {
        async { Revived { sessions: 0 } }.boxed()
    }

    fn release(&self) -> BoxFuture<'_, ()> {
        async {}.boxed()
    }
}

async fn hand_over(at: &Install, w: &World, build: &'static str, parts: &Newcomer) -> Result<Running, tend_handover::HandoverFault> {
    let from = OldDaemon::on(&at.socket);
    let writer = WriterClaim::new(at.state.clone(), w.clone());
    let sock = SocketClaim::new(at.socket.clone(), server(build), w.files.clone());
    take_over(&from, writer, sock, parts).await
}

#[tokio::test(flavor = "multi_thread")]
async fn a_newcomer_that_fails_health_leaves_the_socket_answering_the_old_build() {
    let at = install();
    let w = world();
    let (writer, serving, standing) = first_boot(&at, &w, OLD).await;
    let old = old_daemon_lets_go_when_asked(writer, serving, standing);

    let parts = Newcomer::new(&at.socket, Health::Failing { why: "the registry would not load".to_owned() });
    let fault = hand_over(&at, &w, NEW, &parts).await.err().expect("a newcomer failing health is refused");

    assert!(fault.to_string().contains("the registry would not load"), "the refusal names why: {fault}");
    assert_eq!(build_on(&at.socket).await, Ok(OLD.to_owned()));
    assert!(!old.is_finished(), "the old daemon was never asked to let go");
}

#[tokio::test(flavor = "multi_thread")]
async fn while_the_newcomer_checks_its_health_the_socket_answers_the_old_build() {
    let at = install();
    let w = world();
    let (writer, serving, standing) = first_boot(&at, &w, OLD).await;
    let _old = old_daemon_lets_go_when_asked(writer, serving, standing);

    let parts = Newcomer::new(&at.socket, Health::Passing);
    hand_over(&at, &w, NEW, &parts).await.unwrap();

    assert_eq!(parts.seen_during_health(), vec![Ok(OLD.to_owned())]);
}

#[tokio::test(flavor = "multi_thread")]
async fn after_a_handover_the_socket_answers_the_new_build() {
    let at = install();
    let w = world();
    let (writer, serving, standing) = first_boot(&at, &w, OLD).await;
    let old = old_daemon_lets_go_when_asked(writer, serving, standing);

    let parts = Newcomer::new(&at.socket, Health::Passing);
    let running = hand_over(&at, &w, NEW, &parts).await.unwrap();

    assert_eq!(build_on(&at.socket).await, Ok(NEW.to_owned()));
    old.await.unwrap();
    assert!(!running.serving.is_finished(), "the newcomer serves on");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_daemon_a_handover_started_hands_its_socket_over_again() {
    let at = install();
    let w = world();
    let (writer, serving, standing) = first_boot(&at, &w, OLD).await;
    let _old = old_daemon_lets_go_when_asked(writer, serving, standing);
    let running = hand_over(&at, &w, NEW, &Newcomer::new(&at.socket, Health::Passing)).await.unwrap();
    let _middle = old_daemon_lets_go_when_asked(running.writer, running.serving, running.standing);

    hand_over(&at, &w, "build-third", &Newcomer::new(&at.socket, Health::Passing)).await.unwrap();

    assert_eq!(build_on(&at.socket).await, Ok("build-third".to_owned()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_newcomer_never_takes_a_socket_from_a_daemon_that_cannot_hand_over() {
    let at = install();
    let w = world();
    let foreign = server(OLD);
    let socket = at.socket.clone();
    let _foreign = tokio::spawn(async move { foreign.serve(&socket).await });
    while build_on(&at.socket).await.is_err() {
        tokio::task::yield_now().await;
    }

    let fault = hand_over(&at, &w, NEW, &Newcomer::new(&at.socket, Health::Passing)).await;

    assert!(fault.is_err(), "no handover from a daemon with no handover to give");
    assert_eq!(build_on(&at.socket).await, Ok(OLD.to_owned()));
}

/// The socket's folder, closed to new entries (the running daemon's socket still answers), and
/// opened again when dropped so the temp folder can go.
struct ClosedFolder(PathBuf);

impl ClosedFolder {
    fn of(folder: &Path) -> ClosedFolder {
        std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o555)).unwrap();
        ClosedFolder(folder.to_owned())
    }
}

impl Drop for ClosedFolder {
    fn drop(&mut self) {
        let _ = std::fs::set_permissions(&self.0, std::fs::Permissions::from_mode(0o755));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_newcomer_that_cannot_bind_d2_leaves_the_old_daemon_serving() {
    let at = install();
    let w = world();
    let (writer, serving, standing) = first_boot(&at, &w, OLD).await;
    let _old = old_daemon_lets_go_when_asked(writer, serving, standing);
    let _closed = ClosedFolder::of(at.socket.parent().unwrap());

    let fault = hand_over(&at, &w, NEW, &Newcomer::new(&at.socket, Health::Passing)).await;

    assert!(fault.is_err(), "the newcomer can bind nothing in the socket's folder");
    assert_eq!(build_on(&at.socket).await, Ok(OLD.to_owned()), "a newcomer that fails keeps the old one serving");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_first_boot_serves_over_the_socket_a_dead_daemon_left() {
    let at = install();
    let w = world();
    drop(std::os::unix::net::UnixListener::bind(&at.socket).unwrap());
    assert!(at.socket.exists());

    let (_writer, _serving, _standing) = first_boot(&at, &w, NEW).await;

    assert_eq!(build_on(&at.socket).await, Ok(NEW.to_owned()));
}
