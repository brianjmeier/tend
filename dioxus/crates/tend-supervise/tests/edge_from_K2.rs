#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
//! K2's edge into N1 supervise: what A6 desktop-shell needs from the `Supervisor` it is handed
//! (`connect(sup: &Supervisor, build)`). Written from the N1 and A6 cards and the K4 ledger's
//! agreed interface before reading the implementation.
//!
//! The daemon is a hand-written health answerer on a real Unix socket; launchd is the fake
//! `Processes` (it is a system the test cannot run). Time moves only by the fake clock.

use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::pin;
use std::sync::Arc;
use std::task::Poll;

use tend_supervise::{Daemon, Health, POLL, STARTUP, SuperviseFault, Supervisor};
use tend_wire::stream::BuildId;
use tend_world::{Bytes, Command, Exit, FakeProcesses, FakeWorld, Install, Output, Script};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixListener;

const BUILD: &str = "b-2026.10.29";
const OTHER: &str = "b-2026.10.01";
const DOMAIN: &str = "gui/501";
const LAUNCHCTL: &str = "/bin/launchctl";
const TS_LABEL: &str = "dev.michiadas.tend";

struct Setup {
    fw: FakeWorld,
    install: Install,
    daemon: Daemon,
    _dir: tempfile::TempDir,
}

fn setup() -> Setup {
    let dir = tempfile::tempdir().unwrap();
    let install = Install::under(dir.path());
    let daemon = Daemon {
        program: PathBuf::from("/Applications/Tend.app/Contents/MacOS/tend-daemon"),
        args: vec!["serve".to_owned()],
        build: BUILD.to_owned(),
        agents: dir.path().join("LaunchAgents"),
        domain: DOMAIN.to_owned(),
    };
    let fw = FakeWorld::new();
    fw.processes.script(LAUNCHCTL, Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() }));
    Setup { fw, install, daemon, _dir: dir }
}

fn supervisor(s: &Setup) -> Supervisor {
    Supervisor::new(s.install.clone(), s.daemon.clone(), s.fw.world.clone())
}

fn tend_health(build: &str) -> String {
    serde_json::json!({ "status": "ok", "protocolVersion": 1, "daemonInstanceId": "daemon-1", "buildId": build }).to_string()
}

/// A daemon on `socket` that answers every request with `answer()` as a 200 JSON body, until
/// the returned task is aborted (the daemon dies and leaves its socket file behind).
fn serve(socket: &Path, answer: impl Fn() -> String + Send + Sync + 'static) -> tokio::task::JoinHandle<()> {
    let listener = UnixListener::bind(socket).unwrap();
    let answer = Arc::new(answer);
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let answer = answer.clone();
            tokio::spawn(async move {
                let mut read = Vec::new();
                let mut buf = [0u8; 1024];
                while !read.windows(4).any(|w| w == b"\r\n\r\n") {
                    match stream.read(&mut buf).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => read.extend_from_slice(&buf[..n]),
                    }
                }
                let body = answer();
                let head = format!("HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", body.len());
                let _ = stream.write_all(head.as_bytes()).await;
                let _ = stream.write_all(body.as_bytes()).await;
                let _ = stream.shutdown().await;
            });
        }
    })
}

fn launchctl_runs(processes: &FakeProcesses) -> Vec<Command> {
    processes.ran().into_iter().filter(|cmd| cmd.program == Path::new(LAUNCHCTL)).collect()
}

fn kickstarted(processes: &FakeProcesses) -> bool {
    launchctl_runs(processes).iter().any(|cmd| cmd.args.iter().any(|arg| arg == "kickstart"))
}

/// Polls `fut` to completion, letting real socket work run between polls and moving the fake
/// clock by `POLL` at a time, never further than twice `STARTUP`. `tick` runs before each move.
async fn drive<T>(fw: &FakeWorld, fut: impl Future<Output = T>, mut tick: impl FnMut()) -> T {
    let mut fut = pin!(fut);
    let ticks = 2 * STARTUP.as_millis() / POLL.as_millis();
    for _ in 0..ticks {
        for _ in 0..64 {
            if let Poll::Ready(value) = futures::poll!(fut.as_mut()) {
                return value;
            }
            tokio::task::yield_now().await;
        }
        tick();
        fw.clock.advance(POLL);
    }
    panic!("ensure was still waiting at twice STARTUP");
}

#[test]
fn the_supervisor_and_its_ensure_can_be_held_by_the_apps_tasks() {
    fn send_sync<T: Send + Sync>() {}
    fn send<T: Send>(_: &T) {}
    send_sync::<Supervisor>();
    let s = setup();
    let sup = supervisor(&s);
    let ensuring = sup.ensure();
    send(&ensuring);
}

#[tokio::test]
async fn health_reads_unknown_before_ensure_runs() {
    let s = setup();
    let sup = supervisor(&s);

    assert_eq!(*sup.health().borrow(), Health::Unknown);
}

#[tokio::test]
async fn a_daemon_of_the_apps_build_is_joined_at_the_installs_socket_without_asking_launchd() {
    let s = setup();
    serve(&s.install.socket, || tend_health(BUILD));
    let sup = supervisor(&s);
    let health = sup.health();

    let socket = drive(&s.fw, sup.ensure(), || {}).await;

    assert_eq!(socket, Ok(s.install.socket.clone()));
    assert_eq!(*health.borrow(), Health::Ready);
    assert!(launchctl_runs(&s.fw.processes).is_empty(), "joining a running daemon of the app's build is the launch path; launchd is not touched");
}

#[tokio::test]
async fn a_daemon_of_another_build_is_replaced_and_ensure_answers_once_the_apps_build_answers() {
    let s = setup();
    let processes = s.fw.processes.clone();
    serve(&s.install.socket, move || tend_health(if kickstarted(&processes) { BUILD } else { OTHER }));
    let sup = supervisor(&s);
    let health = sup.health();

    let socket = drive(&s.fw, sup.ensure(), || {}).await;

    assert_eq!(socket, Ok(s.install.socket.clone()));
    assert_eq!(*health.borrow(), Health::Ready);
}

#[tokio::test]
async fn launchd_is_asked_only_about_the_installs_own_label_never_the_ts_apps() {
    // Contract pin: launchd reads the service target and the agent's label, and the test
    // cannot run launchd. A6 must never start, stop or replace the TS app's daemon.
    let s = setup();
    let processes = s.fw.processes.clone();
    serve(&s.install.socket, move || tend_health(if kickstarted(&processes) { BUILD } else { OTHER }));
    let sup = supervisor(&s);

    drive(&s.fw, sup.ensure(), || {}).await.unwrap();

    let target = format!("{DOMAIN}/{}", s.install.launchd_label);
    let runs = launchctl_runs(&s.fw.processes);
    assert!(runs.iter().any(|cmd| cmd.args.contains(&"kickstart".to_owned()) && cmd.args.contains(&target)));
    for cmd in &runs {
        assert!(!cmd.args.iter().any(|arg| arg.contains(TS_LABEL)), "launchctl {:?} names the TS app", cmd.args);
    }
}

#[tokio::test]
async fn an_absent_daemon_is_started_from_a_definition_under_the_installs_label() {
    let s = setup();
    let sup = supervisor(&s);
    let mut started = false;
    let socket_path = s.install.socket.clone();
    let processes = s.fw.processes.clone();

    let socket = drive(&s.fw, sup.ensure(), || {
        if !started && kickstarted(&processes) {
            serve(&socket_path, || tend_health(BUILD));
            started = true;
        }
    })
    .await;

    assert_eq!(socket, Ok(s.install.socket.clone()));
    // Contract pin: launchd reads this file; the label, program and socket-independent args are
    // what it runs. It is written through the world's files, so the app's fake `Files` sees it.
    let plist = s.daemon.agents.join(format!("{}.plist", s.install.launchd_label));
    let written = s.fw.world.files.read(&plist).await.expect("the agent's definition is written through World.files");
    let text = String::from_utf8(written.to_vec()).unwrap();
    assert!(text.contains(&s.install.launchd_label));
    assert!(text.contains("/Applications/Tend.app/Contents/MacOS/tend-daemon"));
    assert!(!text.contains(TS_LABEL));
}

#[tokio::test]
async fn something_on_the_socket_that_is_not_a_tend_daemon_is_left_alone_and_reported() {
    let s = setup();
    serve(&s.install.socket, || r#"{"hello":"world"}"#.to_owned());
    let sup = supervisor(&s);
    let health = sup.health();

    let result = drive(&s.fw, sup.ensure(), || {}).await;

    let Err(fault @ SuperviseFault::Unreadable(_)) = result else { panic!("expected Unreadable, got {result:?}") };
    assert_eq!(*health.borrow(), Health::Down(fault));
    assert!(launchctl_runs(&s.fw.processes).is_empty(), "a stranger on the socket is never replaced");
}

#[tokio::test]
async fn a_daemon_that_never_becomes_the_apps_build_is_down_naming_the_build_it_found() {
    let s = setup();
    serve(&s.install.socket, || tend_health(OTHER));
    let sup = supervisor(&s);
    let health = sup.health();
    let mut seen = Vec::new();
    let watching = health.clone();

    let result = drive(&s.fw, sup.ensure(), || seen.push(watching.borrow().clone())).await;

    let expected = SuperviseFault::NoAnswer { last: Ok(OTHER.to_owned()) };
    assert_eq!(result, Err(expected.clone()));
    assert!(seen.contains(&Health::Starting), "A6 shows the daemon starting while ensure waits; saw {seen:?}");
    assert_eq!(*health.borrow(), Health::Down(expected));
}

#[test]
fn a_supervise_fault_reads_in_words_the_shell_can_show() {
    // A6 shows `Health::Down(fault)` to the person; the words belong to the fault's owner.
    let found_other = SuperviseFault::NoAnswer { last: Ok(OTHER.to_owned()) };
    let refused = SuperviseFault::Launchd("Bootstrap failed: 5: Input/output error".to_owned());

    let words: &dyn std::error::Error = &found_other;

    assert!(words.to_string().contains(OTHER));
    assert!(refused.to_string().contains("Input/output error"));
}

#[tokio::test]
async fn the_build_a6_holds_as_c1s_build_id_is_the_build_the_supervisor_joins() {
    // A6 holds one `BuildId` for `connect(sup, build)`; R1 hands the same value to N1's `Daemon`.
    let build = BuildId::parse(BUILD).unwrap();
    let mut s = setup();
    s.daemon.build = build.clone().into();
    serve(&s.install.socket, move || tend_health(build.as_str()));
    let sup = supervisor(&s);

    let socket = drive(&s.fw, sup.ensure(), || {}).await;

    assert_eq!(socket, Ok(s.install.socket.clone()));
    assert!(launchctl_runs(&s.fw.processes).is_empty());
}

#[tokio::test]
async fn a_tend_daemon_too_old_to_name_its_build_is_replaced_never_left_alone() {
    // C1 Must keep: the supervisor never leaves a daemon alone for a build it cannot read. A
    // daemon that names no build at all is still a Tend daemon (the TS shell's
    // `a_daemon_too_old_to_name_its_build_is_still_a_tend_daemon`), so it is another build.
    let s = setup();
    let processes = s.fw.processes.clone();
    serve(&s.install.socket, move || {
        if kickstarted(&processes) {
            tend_health(BUILD)
        } else {
            serde_json::json!({ "status": "ok", "protocolVersion": 1, "daemonInstanceId": "daemon-1" }).to_string()
        }
    });
    let sup = supervisor(&s);
    let health = sup.health();

    let socket = drive(&s.fw, sup.ensure(), || {}).await;

    assert_eq!(socket, Ok(s.install.socket.clone()));
    assert_eq!(*health.borrow(), Health::Ready);
    assert!(kickstarted(&s.fw.processes), "the old daemon is replaced by the app's build");
}

#[tokio::test]
async fn a_daemon_of_another_protocol_is_never_handed_to_the_shell() {
    // A6 builds its client on whatever socket `ensure` answers; a daemon speaking another
    // protocol version is never answered as ready, whatever build it names.
    let s = setup();
    serve(&s.install.socket, || serde_json::json!({ "status": "ok", "protocolVersion": 2, "daemonInstanceId": "daemon-1", "buildId": BUILD }).to_string());
    let sup = supervisor(&s);
    let health = sup.health();

    let result = drive(&s.fw, sup.ensure(), || {}).await;

    let Err(fault) = result else { panic!("a protocol 2 daemon was answered as ready") };
    assert_eq!(*health.borrow(), Health::Down(fault));
}

#[tokio::test]
async fn ensure_again_after_the_daemon_died_starts_it_and_is_ready_again() {
    // A6 calls `ensure` again when its stream to the daemon ends; the daemon that died left its
    // socket file behind.
    let s = setup();
    let first = serve(&s.install.socket, || tend_health(BUILD));
    let sup = supervisor(&s);
    let health = sup.health();
    drive(&s.fw, sup.ensure(), || {}).await.unwrap();
    first.abort();
    let _ = first.await;
    let socket_path = s.install.socket.clone();
    let processes = s.fw.processes.clone();
    let watching = health.clone();
    let mut seen = Vec::new();
    let mut started = false;

    let socket = drive(&s.fw, sup.ensure(), || {
        seen.push(watching.borrow().clone());
        if !started && kickstarted(&processes) {
            std::fs::remove_file(&socket_path).unwrap();
            serve(&socket_path, || tend_health(BUILD));
            started = true;
        }
    })
    .await;

    assert_eq!(socket, Ok(s.install.socket.clone()));
    assert!(seen.contains(&Health::Starting), "A6 shows the daemon starting again; saw {seen:?}");
    assert_eq!(*health.borrow(), Health::Ready);
}
