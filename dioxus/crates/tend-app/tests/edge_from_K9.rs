#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
//! K9's edge into A6 desktop-shell: what D2 serve needs from the app that connects to it
//! (`connect`). Written from the A6, D2, C1 and C3 cards and the K2 ledger's agreed signature
//! (`connect(sup, install, files, build) -> Result<Client, Unreached>`) before reading A6.
//!
//! The daemon is D2's real `Server` on the install's socket; launchd is N1's fake `Processes`
//! (never asked here: a daemon of the app's build is joined). The fake clock never moves: joining a
//! daemon that is up waits on no timer, so no health deadline races the real socket.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::json;
use tend_app::desktop::daemon::{Unreached, connect};
use tend_client::{BoardStream, Client, ClientError};
use tend_serve::{BuildId, Server, Snapshot, Speakers};
use tend_supervise::{Daemon, Supervisor};
use tend_wire::r#gen::host;
use tend_wire::r#gen::types::{Empty, HostReleaseInput};
use tend_wire::next::SessionId;
use tend_world::{Bytes, Exit, FakeWorld, Files, Install, Output, Script};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{UnixListener, UnixStream};
use tokio::sync::watch;
use tokio::task::JoinHandle;

const BUILD: &str = "b-2026.10.29";
const OTHER: &str = "b-2026.10.01";
const APP: &str = "a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0";
const NEXT_APP: &str = "b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1";

/// No agent speaks to these daemons.
struct NoSpeakers;

impl Speakers for NoSpeakers {
    fn speaker(&self, _credential: &str) -> Option<SessionId> {
        None
    }
}

struct Setup {
    fw: FakeWorld,
    install: Install,
    sup: Supervisor,
    dir: tempfile::TempDir,
}

fn setup() -> Setup {
    let dir = tempfile::tempdir().unwrap();
    let install = Install::under(dir.path());
    let daemon = Daemon {
        program: PathBuf::from("/Applications/Tend.app/Contents/MacOS/tend-daemon"),
        args: vec!["serve".to_owned()],
        build: BUILD.to_owned(),
        agents: dir.path().join("LaunchAgents"),
        domain: "gui/501".to_owned(),
    };
    let fw = FakeWorld::new();
    fw.processes.script("/bin/launchctl", Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() }));
    let sup = Supervisor::new(install.clone(), daemon, fw.world.clone());
    Setup { fw, install, sup, dir }
}

/// What R2 does at each start: the app's credential, written privately where C3's install names it.
async fn write_credential(s: &Setup, credential: &str) {
    s.fw.files.write_private(&s.install.app_credential(), Bytes::from(credential.to_owned())).await.unwrap();
}

fn board(revision: u64) -> Snapshot {
    Snapshot { revision, stations: json!([]) }
}

/// D2 of `build` holding `app` as the app's credential, with a board and `host.release` served.
fn daemon(build: &str, app: &str, board: watch::Receiver<Snapshot>) -> Server {
    let mut server = Server::new(BuildId::parse(build).unwrap(), app.to_owned(), Arc::new(NoSpeakers));
    server.stream(board);
    server.handle::<host::Release>(|_: HostReleaseInput| async move { Ok(Empty {}) });
    server
}

/// Serves `server` on `socket` until the handle is aborted; answers once the socket listens.
async fn serve(server: Server, socket: &Path) -> JoinHandle<()> {
    let at = socket.to_path_buf();
    let serving = tokio::spawn(async move { server.serve(&at).await.unwrap() });
    while UnixStream::connect(socket).await.is_err() {
        tokio::task::yield_now().await;
    }
    serving
}

async fn connected(s: &Setup, build: &str) -> Result<(Client, BoardStream), Unreached> {
    connect(&s.sup, &s.install, &*s.fw.files, BuildId::parse(build).unwrap()).await
}

async fn the_app_is_answered(client: &Client) -> bool {
    client.call::<host::Release>(&HostReleaseInput { station_id: "home".to_owned() }).await.is_ok()
}

/// A daemon swapped after the supervisor's look: its health still names `health_at`'s build, every
/// other request reaches `rest_at`.
fn swapped(socket: &Path, health_at: PathBuf, rest_at: PathBuf) -> JoinHandle<()> {
    let listener = UnixListener::bind(socket).unwrap();
    tokio::spawn(async move {
        while let Ok((mut near, _)) = listener.accept().await {
            let (health_at, rest_at) = (health_at.clone(), rest_at.clone());
            tokio::spawn(async move {
                let mut head = Vec::new();
                let mut buf = [0u8; 1024];
                while !head.windows(4).any(|w| w == b"\r\n\r\n") {
                    match near.read(&mut buf).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => head.extend_from_slice(&buf[..n]),
                    }
                }
                let to = if head.starts_with(b"GET /v1/health") { health_at } else { rest_at };
                let Ok(mut far) = UnixStream::connect(&to).await else { return };
                if far.write_all(&head).await.is_err() {
                    return;
                }
                let _ = tokio::io::copy_bidirectional(&mut near, &mut far).await;
            });
        }
    })
}

#[tokio::test]
async fn connect_to_a_daemon_of_the_apps_build_answers_a_client_the_daemon_serves_as_the_app() {
    let s = setup();
    write_credential(&s, APP).await;
    let (_board, watching) = watch::channel(board(1));
    let _d2 = serve(daemon(BUILD, APP, watching), &s.install.socket).await;

    let (client, _board) = connected(&s, BUILD).await.unwrap();

    assert!(the_app_is_answered(&client).await, "D2 answers procedures only for the app's credential; connect's client must carry it");
}

#[tokio::test]
async fn a_daemon_swapped_for_another_build_after_the_supervisors_look_is_skew_naming_both_builds() {
    let s = setup();
    write_credential(&s, APP).await;
    let (_board, watching) = watch::channel(board(1));
    let ours = s.dir.path().join("ours.sock");
    let theirs = s.dir.path().join("theirs.sock");
    let _d2_ours = serve(daemon(BUILD, APP, watching.clone()), &ours).await;
    let _d2_theirs = serve(daemon(OTHER, APP, watching), &theirs).await;
    let _swap = swapped(&s.install.socket, ours, theirs);

    let unreached = connected(&s, BUILD).await.err().expect("a hello naming another build is not a client");

    match &unreached {
        Unreached::Skew { app, daemon } => {
            assert_eq!(app.to_string(), BUILD);
            assert_eq!(daemon.to_string(), OTHER, "the build D2's hello names");
        }
        other => panic!("expected Skew, got {other:?}"),
    }
    assert!(unreached.to_string().contains("different Tend build"), "the skew warning: {unreached}");
}

#[tokio::test]
async fn no_credential_where_the_install_names_it_is_not_a_client() {
    let s = setup();
    let (_board, watching) = watch::channel(board(1));
    let _d2 = serve(daemon(BUILD, APP, watching), &s.install.socket).await;

    let unreached = connected(&s, BUILD).await.err().expect("no person's client without the app's credential");

    assert!(matches!(unreached, Unreached::Credential(_)), "{unreached:?}");
}

#[tokio::test]
async fn connect_after_a_daemon_restart_reads_the_credential_that_start_minted() {
    let s = setup();
    write_credential(&s, APP).await;
    let (_board, watching) = watch::channel(board(1));
    let first = serve(daemon(BUILD, APP, watching.clone()), &s.install.socket).await;
    let (before, _) = connected(&s, BUILD).await.unwrap();
    assert!(the_app_is_answered(&before).await);

    first.abort();
    let _ = first.await;
    // R2 clears the dead daemon's socket and mints a fresh credential at the next start.
    std::fs::remove_file(&s.install.socket).unwrap();
    write_credential(&s, NEXT_APP).await;
    let _second = serve(daemon(BUILD, NEXT_APP, watching), &s.install.socket).await;

    let (after, _) = connected(&s, BUILD).await.unwrap();

    assert!(the_app_is_answered(&after).await, "the second start's credential, read again, not the first one kept");
}

#[tokio::test]
async fn the_board_stream_connect_reads_its_hello_from_is_the_one_d2_serves_the_app_and_lets_go_when_it_drops() {
    let s = setup();
    write_credential(&s, APP).await;
    let (board_tx, watching) = watch::channel(board(1));
    let _d2 = serve(daemon(BUILD, APP, watching), &s.install.socket).await;
    let holding = board_tx.receiver_count();

    let (_client, mut checked) = connected(&s, BUILD).await.unwrap();
    board_tx.send(board(2)).unwrap();

    assert_eq!(checked.next().await.unwrap().map(|board| board.revision), Some(2), "the checked stream carries the next board, not a second whole start");
    assert_eq!(board_tx.receiver_count(), holding + 1, "connect leaves D2 serving one board subscription: the one it hands back");
    drop(checked);
    board_tx.send(board(3)).unwrap();

    for _ in 0..10_000 {
        if board_tx.receiver_count() == holding {
            return;
        }
        tokio::task::yield_now().await;
    }
    panic!("D2 still holds {} board subscriptions after the checked stream dropped, {holding} before connect", board_tx.receiver_count());
}

/// A daemon that dies between accepting the board stream and naming its build: it answers the
/// stream `200` and ends it with no line.
fn ends_before_its_hello(socket: &Path) -> JoinHandle<()> {
    let listener = UnixListener::bind(socket).unwrap();
    tokio::spawn(async move {
        while let Ok((mut near, _)) = listener.accept().await {
            tokio::spawn(async move {
                let mut head = Vec::new();
                let mut buf = [0u8; 1024];
                while !head.windows(4).any(|w| w == b"\r\n\r\n") {
                    match near.read(&mut buf).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => head.extend_from_slice(&buf[..n]),
                    }
                }
                let _ = near.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n").await;
            });
        }
    })
}

#[tokio::test]
async fn the_stream_connect_hands_back_already_holds_the_board_d2_served_first() {
    let s = setup();
    write_credential(&s, APP).await;
    let (_board, watching) = watch::channel(board(7));
    let _d2 = serve(daemon(BUILD, APP, watching), &s.install.socket).await;

    let (_client, checked) = connected(&s, BUILD).await.unwrap();

    assert_eq!(checked.latest().map(|board| board.revision), Some(7), "the shell draws the first board without waiting for a change");
    assert_eq!(checked.build_id().map(ToString::to_string).as_deref(), Some(BUILD), "the stream is the one whose hello was checked");
}

#[tokio::test]
async fn a_stream_that_ends_before_d2_names_its_build_is_no_hello_not_skew() {
    let s = setup();
    write_credential(&s, APP).await;
    let (_board, watching) = watch::channel(board(1));
    let healthy = s.dir.path().join("healthy.sock");
    let silent = s.dir.path().join("silent.sock");
    let _d2 = serve(daemon(BUILD, APP, watching), &healthy).await;
    let _silent = ends_before_its_hello(&silent);
    let _swap = swapped(&s.install.socket, healthy, silent);

    let unreached = connected(&s, BUILD).await.err().expect("a stream that names no build is not a client");

    assert!(matches!(unreached, Unreached::NoHello), "{unreached:?}");
}

#[tokio::test]
async fn a_refused_stream_carries_d2s_own_words() {
    let s = setup();
    write_credential(&s, NEXT_APP).await;
    let (_board, watching) = watch::channel(board(1));
    let _d2 = serve(daemon(BUILD, APP, watching), &s.install.socket).await;

    let unreached = connected(&s, BUILD).await.err().expect("D2 refuses the board stream to a stranger's bearer");

    match &unreached {
        Unreached::Stream(ClientError::Refused { code, .. }) => assert_eq!(code.as_deref(), Some("denied")),
        other => panic!("expected D2's refusal, got {other:?}"),
    }
    assert!(unreached.to_string().contains("answers only the person's app"), "the line the shell shows names why D2 refused: {unreached}");
}

#[tokio::test]
async fn a_credential_file_that_is_not_text_is_credential_never_a_bearer_d2_refuses() {
    let s = setup();
    s.fw.files.write_private(&s.install.app_credential(), Bytes::from_static(b"a0a0\xffa0a0")).await.unwrap();
    let (_board, watching) = watch::channel(board(1));
    let _d2 = serve(daemon(BUILD, APP, watching), &s.install.socket).await;

    let unreached = connected(&s, BUILD).await.err().expect("an unreadable key is not a client");

    assert!(matches!(unreached, Unreached::Credential(_)), "the key file is named, not a refused stream: {unreached:?}");
}
