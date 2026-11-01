//! D34 over D1's writer on a temp folder and D2's server on a real socket in process: an old daemon
//! started the way any daemon is, and a newcomer whose `Parts` are faked.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::io::Write as _;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::future::BoxFuture;
use tempfile::TempDir;
use tend_client::Client;
use tend_handover::{HandoverFault, Health, OldDaemon, Parts, Revived, Running, SocketClaim, WRITER_PATIENCE, WriterClaim, handover_socket, take_over};
use tend_serve::{BuildId, Server, Speakers};
use tend_state::{Change, Key, OpenRefusal, Writer};
use tend_wire::next::SessionId;
use tend_world::{FakeWorld, World};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixListener;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

struct Nobody;

impl Speakers for Nobody {
    fn speaker(&self, _credential: &str) -> Option<SessionId> {
        None
    }
}

fn server(build: &'static str) -> Server {
    Server::new(BuildId::from_static(build), "app-credential".to_owned(), Arc::new(Nobody))
}

/// One install on a temp folder: real files (sockets need real paths), the fake clock and timers.
struct Install {
    _dir: TempDir,
    state: PathBuf,
    socket: PathBuf,
    fake: FakeWorld,
    w: World,
}

fn install() -> Install {
    let dir = tempfile::tempdir().unwrap();
    let fake = World::fake();
    let w = World { files: World::real().files, ..fake.world.clone() };
    Install { state: dir.path().join("state"), socket: dir.path().join("daemon.sock"), _dir: dir, fake, w }
}

impl Install {
    fn writer(&self) -> WriterClaim {
        WriterClaim::new(self.state.clone(), self.w.clone())
    }

    fn socket(&self, build: &'static str) -> SocketClaim {
        SocketClaim::new(self.socket.clone(), server(build), self.w.files.clone())
    }

    async fn answering(&self) -> Option<String> {
        Client::new(&self.socket).health().await.ok().map(|health| health.build_id)
    }

    async fn writer_is_held(&self) -> bool {
        matches!(Writer::open(&self.state, &self.w).await, Err(OpenRefusal::Held { .. }))
    }
}

/// The old daemon: serves build "old" until a newcomer asks, then stops serving, lets go of its
/// writer and answers, naming `cut_off` as the work it stopped, and exits.
struct Old {
    exited: JoinHandle<()>,
}

/// When the old daemon's writer lets go: before it answers, or once the test drops it.
enum LetsGo {
    BeforeAnswering,
    WhenDropped(oneshot::Sender<Writer>),
}

async fn old(at: &Install, cut_off: Vec<String>, lets_go: LetsGo) -> Old {
    let writer = at.writer().take().await.unwrap();
    let (serving, standing) = at.socket("old").take().await.unwrap();
    let exited = tokio::spawn(async move {
        let asked = standing.asked().await.unwrap();
        serving.abort();
        match lets_go {
            LetsGo::BeforeAnswering => {
                drop(writer);
                asked.released(&cut_off).await.unwrap();
            }
            LetsGo::WhenDropped(to) => {
                asked.released(&cut_off).await.unwrap();
                let _ = to.send(writer);
            }
        }
    });
    Old { exited }
}

/// A newcomer's parts: healthy or not, or waiting for the test to say; each phase noted.
struct FakeParts {
    health: Mutex<Option<oneshot::Receiver<Health>>>,
    phases: Mutex<Vec<&'static str>>,
}

impl FakeParts {
    fn answering(health: Health) -> Arc<FakeParts> {
        let (tell, hear) = oneshot::channel();
        let _ = tell.send(health);
        FakeParts::told(hear)
    }

    fn told(health: oneshot::Receiver<Health>) -> Arc<FakeParts> {
        Arc::new(FakeParts { health: Mutex::new(Some(health)), phases: Mutex::new(Vec::new()) })
    }

    fn phases(&self) -> Vec<&'static str> {
        self.phases.lock().unwrap().clone()
    }

    fn note(&self, phase: &'static str) {
        self.phases.lock().unwrap().push(phase);
    }
}

impl Parts for FakeParts {
    fn health(&self) -> BoxFuture<'_, Health> {
        self.note("health");
        let told = self.health.lock().unwrap().take();
        async move {
            match told {
                Some(told) => told.await.unwrap_or(Health::Failing { why: "never told".to_owned() }),
                None => Health::Failing { why: "asked twice".to_owned() },
            }
        }
        .boxed()
    }

    /// Writes `revived` through the writer it is handed, as a revive writes each session's state.
    fn revive(&self, writer: Arc<Writer>) -> BoxFuture<'_, Revived> {
        self.note("revive");
        async move {
            let revived = writer.commit(|doc| {
                doc.put(Key::parse("revived").unwrap(), true).unwrap();
                Change::Write
            });
            revived.await.unwrap();
            Revived { sessions: 2 }
        }
        .boxed()
    }

    fn release(&self) -> BoxFuture<'_, ()> {
        self.note("release");
        futures::future::ready(()).boxed()
    }
}

async fn newcomer(at: &Install, parts: &FakeParts) -> Result<Running, HandoverFault> {
    take_over(&OldDaemon::on(&at.socket), at.writer(), at.socket("new"), parts).await
}

/// Starts a newcomer in its own task, so the test can look at the install while it waits.
fn newcomer_spawned(at: &Install, parts: Arc<FakeParts>) -> JoinHandle<Result<Running, HandoverFault>> {
    let (from, writer, sock) = (OldDaemon::on(&at.socket), at.writer(), at.socket("new"));
    tokio::spawn(async move { take_over(&from, writer, sock, parts.as_ref()).await })
}

// traces: D34 test "A newcomer that fails health leaves the old daemon holding the socket and the writer, serving as before"
#[tokio::test]
async fn a_newcomer_that_fails_health_leaves_the_old_daemon_holding_the_socket_and_the_writer() {
    let at = install();
    let old = old(&at, Vec::new(), LetsGo::BeforeAnswering).await;
    let parts = FakeParts::answering(Health::Failing { why: "a scarf did not load".to_owned() });

    let refused = newcomer(&at, &parts).await;

    assert!(matches!(refused, Err(HandoverFault::Unhealthy { ref why }) if why == "a scarf did not load"), "{:?}", refused.err());
    assert_eq!(at.answering().await.as_deref(), Some("old"));
    assert!(at.writer_is_held().await);
    assert!(!old.exited.is_finished());
    assert_eq!(parts.phases(), ["health"]);
}

// traces: D34 test "a newcomer that passes takes both, and the old one exits after releasing"
#[tokio::test]
async fn a_newcomer_that_passes_health_takes_the_socket_and_the_writer_and_the_old_one_exits_after_releasing() {
    let at = install();
    let old = old(&at, Vec::new(), LetsGo::BeforeAnswering).await;
    let parts = FakeParts::answering(Health::Passing);

    let running = newcomer(&at, &parts).await.unwrap();

    old.exited.await.unwrap();
    assert_eq!(at.answering().await.as_deref(), Some("new"));
    assert!(at.writer_is_held().await);
    assert_eq!(running.revived, Revived { sessions: 2 });
    assert_eq!(parts.phases(), ["health", "revive", "release"]);
}

#[tokio::test]
async fn the_newcomer_revives_over_the_writer_it_took_and_keeps_serving_on_it() {
    let at = install();
    let _old = old(&at, Vec::new(), LetsGo::BeforeAnswering).await;

    let running = newcomer(&at, &FakeParts::answering(Health::Passing)).await.unwrap();

    assert_eq!(running.writer.watch().borrow().get::<bool>(&Key::parse("revived").unwrap()).unwrap().as_deref(), Some(&true));
}

#[tokio::test]
async fn the_newcomer_answers_the_next_handover_as_the_old_one_did() {
    let at = install();
    let _old = old(&at, Vec::new(), LetsGo::BeforeAnswering).await;
    let first = newcomer(&at, &FakeParts::answering(Health::Passing)).await.unwrap();
    let exited = tokio::spawn(async move {
        let asked = first.standing.asked().await.unwrap();
        first.serving.abort();
        drop(first.writer);
        asked.released(&[]).await.unwrap();
    });

    let second = take_over(&OldDaemon::on(&at.socket), at.writer(), at.socket("newer"), FakeParts::answering(Health::Passing).as_ref()).await;

    exited.await.unwrap();
    assert!(second.is_ok(), "{:?}", second.err());
    assert_eq!(at.answering().await.as_deref(), Some("newer"));
}

#[tokio::test]
async fn a_caller_that_asks_anything_else_is_hung_up_on_and_the_old_daemon_keeps_serving() {
    let at = install();
    let old = old(&at, Vec::new(), LetsGo::BeforeAnswering).await;
    let mut stray = tokio::net::UnixStream::connect(handover_socket(&at.socket)).await.unwrap();
    stray.write_all(b"hello\n").await.unwrap();

    let mut answer = String::new();
    stray.read_to_string(&mut answer).await.unwrap();

    assert_eq!(answer, "");
    assert_eq!(at.answering().await.as_deref(), Some("old"));
    assert!(at.writer_is_held().await);
    assert!(!old.exited.is_finished());
}

// traces: D34 not "a newcomer that takes the socket before its health passes"
#[tokio::test]
async fn a_newcomer_takes_nothing_while_its_health_is_still_being_checked() {
    let at = install();
    let old = old(&at, Vec::new(), LetsGo::BeforeAnswering).await;
    let (tell, hear) = oneshot::channel();
    let parts = FakeParts::told(hear);
    let taking = newcomer_spawned(&at, parts.clone());
    while parts.phases().is_empty() {
        tokio::task::yield_now().await;
    }

    assert_eq!(at.answering().await.as_deref(), Some("old"));
    assert!(at.writer_is_held().await);
    assert!(!old.exited.is_finished());

    tell.send(Health::Passing).unwrap();
    taking.await.unwrap().unwrap();
    assert_eq!(at.answering().await.as_deref(), Some("new"));
}

// traces: D34 not "A handover from the TS daemon"
#[tokio::test]
async fn a_newcomer_never_takes_over_from_the_ts_daemon() {
    let at = install();
    let ts = UnixListener::bind(&at.socket).unwrap();
    let ts_lock = PathBuf::from(format!("{}.lock", at.socket.display()));
    let lock = r#"{"version":1,"pid":4242,"uid":501}"#;
    std::fs::File::create(&ts_lock).unwrap().write_all(lock.as_bytes()).unwrap();
    let parts = FakeParts::answering(Health::Passing);

    let refused = newcomer(&at, &parts).await;

    assert!(matches!(refused, Err(HandoverFault::NoOldDaemon { .. })), "{:?}", refused.err());
    assert_eq!(std::fs::read_to_string(&ts_lock).unwrap(), lock);
    let _caller = tokio::net::UnixStream::connect(&at.socket).await.unwrap();
    ts.accept().await.unwrap();
    assert!(!at.writer_is_held().await);
    assert_eq!(parts.phases(), ["health"]);
}

// traces: D34 not "work a shutdown or blue-green handover cuts off logged as an error"
#[tokio::test]
async fn work_a_handover_cuts_off_is_one_warning_and_never_an_error() {
    let logs = Logs::default();
    let _guard = tracing::subscriber::set_default(logs.subscriber());
    let at = install();
    let old = old(&at, vec!["mail.send for amber-otter".to_owned(), "a turn of quiet-heron".to_owned()], LetsGo::BeforeAnswering).await;

    newcomer(&at, &FakeParts::answering(Health::Passing)).await.unwrap();
    old.exited.await.unwrap();

    let lines = logs.lines();
    let warnings: Vec<_> = lines.iter().filter(|line| line.starts_with("WARN")).collect();
    assert_eq!(warnings.len(), 1, "{lines:?}");
    assert!(warnings[0].contains("mail.send for amber-otter") && warnings[0].contains("a turn of quiet-heron"), "{lines:?}");
    assert!(!lines.iter().any(|line| line.starts_with("ERROR")), "{lines:?}");
}

#[tokio::test]
async fn the_newcomer_waits_for_the_old_writer_to_let_go_before_it_serves() {
    let at = install();
    let (writer, held) = oneshot::channel();
    let _old = old(&at, Vec::new(), LetsGo::WhenDropped(writer)).await;
    let taking = newcomer_spawned(&at, FakeParts::answering(Health::Passing));
    let held = held.await.unwrap();
    waiting_on_the_clock(&at.fake).await;

    drop(held);
    at.fake.clock.advance(WRITER_PATIENCE / 2);

    taking.await.unwrap().unwrap();
    assert_eq!(at.answering().await.as_deref(), Some("new"));
}

#[tokio::test]
async fn a_writer_that_never_lets_go_fails_the_handover_and_the_newcomer_stops_serving() {
    let at = install();
    let (writer, held) = oneshot::channel();
    let _old = old(&at, Vec::new(), LetsGo::WhenDropped(writer)).await;
    let parts = FakeParts::answering(Health::Passing);
    let taking = newcomer_spawned(&at, parts.clone());
    let _held = held.await.unwrap();
    waiting_on_the_clock(&at.fake).await;

    at.fake.clock.advance(WRITER_PATIENCE);

    let refused = taking.await.unwrap();
    assert!(matches!(refused, Err(HandoverFault::Writer(OpenRefusal::Held { .. }))), "{:?}", refused.err());
    assert_eq!(at.answering().await, None);
    assert_eq!(parts.phases(), ["health"]);
}

#[test]
fn the_handover_socket_is_the_daemons_socket_name_with_handover_appended() {
    assert_eq!(handover_socket(&PathBuf::from("/run/tend.sock")), PathBuf::from("/run/tend.sock.handover"));
}

async fn waiting_on_the_clock(fake: &FakeWorld) {
    while fake.clock.sleeping() == 0 {
        tokio::task::yield_now().await;
    }
}

#[derive(Clone, Default)]
struct Logs(Arc<Mutex<Vec<u8>>>);

impl std::io::Write for Logs {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

impl Logs {
    fn subscriber(&self) -> impl tracing::Subscriber + Send + Sync {
        let to = self.clone();
        tracing_subscriber::fmt().with_writer(move || to.clone()).with_ansi(false).without_time().with_target(false).finish()
    }

    fn lines(&self) -> Vec<String> {
        String::from_utf8_lossy(&self.0.lock().unwrap()).lines().map(|line| line.trim().to_owned()).collect()
    }
}
