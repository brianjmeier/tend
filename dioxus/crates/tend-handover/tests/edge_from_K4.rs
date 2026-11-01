//! K4's edges into D34: N3's stager and A16's install handover read the running build through the
//! daemon's socket (N1's `read_build`, C1's `/v1/health`) at any moment, before, during and after a
//! handover. The old daemon here follows what D34 asks of a running daemon: await `asked`, stop
//! serving, drop its writer, call `released`, exit.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::sync::Arc;

use futures::FutureExt;
use futures::future::BoxFuture;
use tempfile::TempDir;
use tend_client::Client;
use tend_handover::{HandoverFault, Health, OldDaemon, Parts, Revived, SocketClaim, WriterClaim, take_over};
use tend_serve::{BuildId, Server, Speakers};
use tend_wire::next::SessionId;
use tend_world::{FakeWorld, World};
use tokio::sync::oneshot;

struct Nobody;

impl Speakers for Nobody {
    fn speaker(&self, _credential: &str) -> Option<SessionId> {
        None
    }
}

struct Install {
    _dir: TempDir,
    _fake: FakeWorld,
    state: PathBuf,
    socket: PathBuf,
    w: World,
}

fn install() -> Install {
    let dir = tempfile::tempdir().unwrap();
    let fake = World::fake();
    let w = World { files: World::real().files, ..fake.world.clone() };
    Install { state: dir.path().join("state"), socket: dir.path().join("daemon.sock"), _dir: dir, _fake: fake, w }
}

impl Install {
    fn writer(&self) -> WriterClaim {
        WriterClaim::new(self.state.clone(), self.w.clone())
    }

    fn socket(&self, build: &'static str) -> SocketClaim {
        let server = Server::new(BuildId::from_static(build), "app-credential".to_owned(), Arc::new(Nobody));
        SocketClaim::new(self.socket.clone(), server, self.w.files.clone())
    }
}

/// What N3's stager reads: the running build on the socket, or nothing when no daemon answers.
async fn running_build(socket: &PathBuf) -> Option<String> {
    Client::new(socket).health().await.ok().map(|health| health.build_id)
}

struct Passing;

impl Parts for Passing {
    fn health(&self) -> BoxFuture<'_, Health> {
        futures::future::ready(Health::Passing).boxed()
    }

    fn revive(&self, _writer: Arc<tend_state::Writer>) -> BoxFuture<'_, Revived> {
        futures::future::ready(Revived { sessions: 0 }).boxed()
    }

    fn release(&self) -> BoxFuture<'_, ()> {
        futures::future::ready(()).boxed()
    }
}

// The install handover (A16) keeps the daemon serving through the swap: a stager reading the running
// build at the moment the old daemon has let go, before the newcomer has the socket, still reads one.
#[tokio::test]
async fn a_build_read_while_the_old_daemon_lets_go_still_answers_a_build() {
    let at = install();
    let writer = at.writer().take().await.unwrap();
    let (serving, standing) = at.socket("old").take().await.unwrap();
    let socket = at.socket.clone();
    let (tell, read_mid_handover) = oneshot::channel();
    let old = tokio::spawn(async move {
        let asked = standing.asked().await.unwrap();
        serving.abort();
        let _stopped = serving.await;
        drop(writer);
        let _ = tell.send(running_build(&socket).await);
        asked.released(&[]).await.unwrap();
    });

    let running = take_over(&OldDaemon::on(&at.socket), at.writer(), at.socket("new"), &Passing).await;

    old.await.unwrap();
    assert!(running.is_ok(), "{:?}", running.err());
    let mid = read_mid_handover.await.unwrap();
    assert!(matches!(mid.as_deref(), Some("old" | "new")), "a build read mid-handover found no daemon: {mid:?}");
    assert_eq!(running_build(&at.socket).await.as_deref(), Some("new"));
}

// N1's `ensure` replaces another build with `kickstart -k`, so the old daemon is gone before the
// newcomer starts: its socket file is left behind and nothing answers. The newcomer hears there is no
// old daemon before it takes anything, then claims the install itself and the stager reads its build.
#[tokio::test]
async fn a_newcomer_whose_old_daemon_was_killed_hears_no_old_daemon_and_then_claims_the_install() {
    let at = install();
    let writer = at.writer().take().await.unwrap();
    let (serving, standing) = at.socket("old").take().await.unwrap();
    serving.abort();
    let _stopped = serving.await;
    drop(standing);
    drop(writer);
    assert!(at.socket.exists(), "a killed daemon leaves its socket file behind");

    let refused = take_over(&OldDaemon::on(&at.socket), at.writer(), at.socket("new"), &Passing).await;

    assert!(matches!(refused, Err(HandoverFault::NoOldDaemon { .. })), "{:?}", refused.as_ref().err());
    let _writer = at.writer().take().await.unwrap();
    let (_serving, _standing) = at.socket("new").take().await.unwrap();
    assert_eq!(running_build(&at.socket).await.as_deref(), Some("new"));
}
