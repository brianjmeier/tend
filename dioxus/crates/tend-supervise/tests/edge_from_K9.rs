//! K9's edge onto N1: D2 serves the health answer N1 reads to decide whether the daemon on the
//! socket is the app's build. The daemon here answers `/v1/health` with exactly the bytes D2 writes
//! (the generated `Health`: status, protocolVersion, daemonInstanceId, buildId), on a real Unix
//! socket; launchd is a fake `Processes`.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};

use serde_json::json;
use tend_supervise::{BuildRead, Daemon, Health, POLL, STARTUP, SuperviseFault, Supervisor, read_build};
use tend_world::{FakeWorld, Install};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixListener;

/// The health answer D2 (`tend-serve`) writes for a daemon of `build`.
fn d2_health(build: &str) -> String {
    json!({"status": "ok", "protocolVersion": 1, "daemonInstanceId": build, "buildId": build}).to_string()
}

/// A daemon that answers every request on `socket` as D2 answers `GET /v1/health`.
fn serve_d2_health(socket: &Path, build: &str) -> tokio::task::JoinHandle<()> {
    let listener = UnixListener::bind(socket).unwrap();
    let body = d2_health(build);
    tokio::spawn(async move {
        loop {
            let Ok((mut stream, _)) = listener.accept().await else { return };
            let body = body.clone();
            tokio::spawn(async move {
                let mut head = Vec::new();
                let mut byte = [0_u8; 1];
                while !head.ends_with(b"\r\n\r\n") {
                    match stream.read(&mut byte).await {
                        Ok(1) => head.push(byte[0]),
                        _ => return,
                    }
                }
                let reply = format!("HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\n\r\n{body}", body.len());
                let _ = stream.write_all(reply.as_bytes()).await;
            });
        }
    })
}

fn daemon(dir: &Path, build: &str) -> Daemon {
    Daemon {
        program: dir.join("tend-daemon"),
        args: vec!["serve".to_owned()],
        build: build.to_owned(),
        agents: dir.join("LaunchAgents"),
        domain: "gui/501".to_owned(),
    }
}

/// Runs `ensure` with the manual clock moving on by `POLL` whenever the supervisor waits.
async fn ensure_driven(w: &FakeWorld, supervisor: &Supervisor) -> Result<PathBuf, SuperviseFault> {
    let ensured = supervisor.ensure();
    tokio::pin!(ensured);
    let steps = (STARTUP.as_millis() / POLL.as_millis()) * 4;
    for _ in 0..steps {
        tokio::select! {
            biased;
            done = &mut ensured => return done,
            () = tokio::task::yield_now() => {}
        }
        for _ in 0..16 {
            tokio::task::yield_now().await;
        }
        w.clock.advance(POLL);
    }
    ensured.await
}

#[tokio::test]
async fn read_build_reads_the_build_from_d2s_health_answer() {
    let w = FakeWorld::new();
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("daemon.sock");
    let _daemon = serve_d2_health(&socket, "0.1.0-dev.7+3f2a9c1");

    let build = read_build(&socket, &w.world).await;

    assert_eq!(build, Ok("0.1.0-dev.7+3f2a9c1".to_owned()));
}

#[tokio::test]
async fn a_socket_a_dead_daemon_left_behind_reads_as_nothing_to_connect_to() {
    // D2's serve never removes a socket file: a daemon that died leaves one with no listener.
    let w = FakeWorld::new();
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("daemon.sock");
    drop(std::os::unix::net::UnixListener::bind(&socket).unwrap());

    let build = read_build(&socket, &w.world).await;

    assert!(matches!(build, Err(BuildRead::Connect(_))), "a stale socket read as {build:?}");
}

#[tokio::test]
async fn a_d2_daemon_of_the_apps_build_is_joined_without_asking_launchd() {
    let w = FakeWorld::new();
    let dir = tempfile::tempdir().unwrap();
    let install = Install::under(dir.path());
    let _daemon = serve_d2_health(&install.socket, "b-app");
    let supervisor = Supervisor::new(install.clone(), daemon(dir.path(), "b-app"), w.world.clone());

    let ensured = ensure_driven(&w, &supervisor).await;

    assert_eq!(ensured, Ok(install.socket.clone()));
    assert!(w.processes.ran().is_empty(), "launchd was asked: {:?}", w.processes.ran());
    assert_eq!(*supervisor.health().borrow(), Health::Ready);
}

#[tokio::test]
async fn a_stale_socket_from_a_dead_daemon_is_started_over_through_launchd_not_read_as_unreadable() {
    let w = FakeWorld::new();
    let dir = tempfile::tempdir().unwrap();
    let install = Install::under(dir.path());
    drop(std::os::unix::net::UnixListener::bind(&install.socket).unwrap());
    let supervisor = Supervisor::new(install.clone(), daemon(dir.path(), "b-app"), w.world.clone());

    let ensured = ensure_driven(&w, &supervisor).await;

    assert!(!matches!(ensured, Err(SuperviseFault::Unreadable(_))), "a stale socket was left alone: {ensured:?}");
    assert!(
        w.processes.ran().iter().any(|cmd| cmd.args.iter().any(|arg| arg == "bootstrap" || arg == "kickstart")),
        "launchd was never asked to start the daemon: {:?}",
        w.processes.ran()
    );
}

#[tokio::test]
async fn a_d2_daemon_of_another_build_is_replaced_not_joined() {
    let w = FakeWorld::new();
    let dir = tempfile::tempdir().unwrap();
    let install = Install::under(dir.path());
    let _daemon = serve_d2_health(&install.socket, "b-old");
    let supervisor = Supervisor::new(install.clone(), daemon(dir.path(), "b-app"), w.world.clone());

    let ensured = ensure_driven(&w, &supervisor).await;

    assert_ne!(ensured, Ok(install.socket.clone()), "the app joined a daemon of another build");
    assert!(
        w.processes.ran().iter().any(|cmd| cmd.args.iter().any(|arg| arg == "kickstart" || arg == "bootout")),
        "the other build was never replaced: {:?}",
        w.processes.ran()
    );
}
