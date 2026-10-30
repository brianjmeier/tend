#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K4's edge into D2 (D2 -> N1): N1's supervisor reads the running daemon's build from D2's open
//! `/v1/health` with `tend_client::Client::new` (no credential), joins a daemon of its own build and
//! replaces any other; neither side removes a socket. Written from the D2 and N1 cards and K4/K9's
//! ledgers before reading D2's code.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::json;
use tend_client::{Client, ClientError};
use tend_serve::{BuildId, ServeFault, Server, Snapshot, Speakers};
use tend_wire::next::SessionId;
use tend_wire::stream::PROTOCOL_VERSION;
use tokio::net::UnixStream;
use tokio::sync::watch;
use tokio::task::JoinHandle;

const APP: &str = "a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0";

struct NoSessions;

impl Speakers for NoSessions {
    fn speaker(&self, _credential: &str) -> Option<SessionId> {
        None
    }
}

fn server(build: &'static str) -> Server {
    let mut server = Server::new(BuildId::from_static(build), APP.to_owned(), Arc::new(NoSessions));
    let (_board, watching) = watch::channel(Snapshot { revision: 1, stations: json!([]) });
    server.stream(watching);
    server
}

struct Serving {
    socket: PathBuf,
    task: JoinHandle<Result<(), ServeFault>>,
}

impl Drop for Serving {
    fn drop(&mut self) {
        self.task.abort();
    }
}

async fn serve_at(socket: &Path, server: Server) -> Serving {
    let at = socket.to_owned();
    let task = tokio::spawn(async move { server.serve(&at).await });
    while UnixStream::connect(socket).await.is_err() {
        assert!(!task.is_finished(), "serve ended before it listened");
        tokio::task::yield_now().await;
    }
    Serving { socket: socket.to_owned(), task }
}

#[tokio::test]
async fn the_supervisor_reads_the_build_from_the_open_health_answer_without_a_credential() {
    let dir = tempfile::tempdir().unwrap();
    let daemon = serve_at(&dir.path().join("daemon.sock"), server("0.4.0-alpha.7+rust")).await;

    let health = Client::new(&daemon.socket).health().await.unwrap();

    assert_eq!(health.build_id, "0.4.0-alpha.7+rust");
    assert!(BuildId::parse(health.build_id.as_str()).is_ok(), "the build parses by C1's one rule");
    assert_eq!(health.protocol_version.as_u64(), Some(PROTOCOL_VERSION));
    assert!(!health.daemon_instance_id.is_empty());
    assert_eq!(health.daemon_instance_id.trim(), health.daemon_instance_id);
}

#[tokio::test]
async fn the_health_answer_names_the_build_this_daemon_runs_so_another_build_is_told_apart() {
    let dir = tempfile::tempdir().unwrap();
    let old = serve_at(&dir.path().join("old.sock"), server("build-6")).await;
    let new = serve_at(&dir.path().join("new.sock"), server("build-7")).await;

    let old_build = Client::new(&old.socket).health().await.unwrap().build_id;
    let new_build = Client::new(&new.socket).health().await.unwrap().build_id;

    assert_eq!((old_build.as_str(), new_build.as_str()), ("build-6", "build-7"));
}

#[tokio::test]
async fn serve_refuses_a_socket_a_dead_daemon_left_and_never_removes_it() {
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("daemon.sock");
    drop(std::os::unix::net::UnixListener::bind(&socket).unwrap());

    let served = server("build-7").serve(&socket).await;

    assert!(matches!(served, Err(ServeFault::Bind(_))), "{served:?}");
    assert!(socket.exists(), "the stale socket is R2's to clear, not D2's");
    assert!(matches!(Client::new(&socket).health().await, Err(ClientError::Io(_))), "N1 reads it as nothing there");
}

#[tokio::test]
async fn serve_never_takes_a_live_daemons_socket() {
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("daemon.sock");
    let running = serve_at(&socket, server("build-6")).await;

    let second = server("build-7").serve(&socket).await;

    assert!(matches!(second, Err(ServeFault::Bind(_))), "{second:?}");
    assert_eq!(Client::new(&running.socket).health().await.unwrap().build_id, "build-6");
}

#[tokio::test]
async fn health_is_the_only_route_a_caller_without_a_credential_is_answered_on() {
    let dir = tempfile::tempdir().unwrap();
    let daemon = serve_at(&dir.path().join("daemon.sock"), server("build-7")).await;
    let anyone = Client::new(&daemon.socket);

    let health = anyone.health().await;
    let board = anyone.board().await;

    assert!(health.is_ok());
    assert!(matches!(&board, Err(ClientError::Refused { code, .. }) if code.as_deref() == Some("denied")), "{:?}", board.err());
}
