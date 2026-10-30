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

// Step 1, third round: launchd as it answers. The scripted launchctl above answers every command
// with success; real launchd refuses to boot out or kickstart a job it does not hold, refuses to
// bootstrap one it already holds or one still draining after a boot-out, and a kickstart runs the
// program named by the definition it loaded, not the one the app now hands N1. The model below
// plays those answers, as the TS shell's `LaunchdModel` (`desktop/launch_agent.rs`) does, so A6's
// three launch paths meet them: a first launch, a re-ensure after the daemon died, and a launch of
// a copy of the app whose daemon program is not the one launchd still holds.

/// The program `setup()`'s `Daemon` names.
const THIS_PROGRAM: &str = "/Applications/Tend.app/Contents/MacOS/tend-daemon";
const OLD_PROGRAM: &str = "/Users/someone/Downloads/Tend.app/Contents/MacOS/tend-daemon";
const NOT_HELD: &str = "Could not find service in domain for user gui: 501";
const EIO: &str = "Bootstrap failed: 5: Input/output error";

/// launchd for the install's one label: the definition it holds, how many bootstraps it refuses
/// while a booted-out job drains, and the daemon it runs (a health answerer of the build the held
/// definition's program is).
struct Launchd {
    held: Option<String>,
    draining: usize,
    running: Option<tokio::task::JoinHandle<()>>,
}

fn answered(code: i32, stderr: &str) -> Output {
    Output { exit: Exit::Code(code), stdout: Bytes::new(), stderr: Bytes::from(stderr.to_owned()) }
}

async fn stop_daemon(launchd: &mut Launchd) {
    if let Some(running) = launchd.running.take() {
        running.abort();
        let _ = running.await;
    }
}

async fn start_daemon(launchd: &mut Launchd, socket: &Path) {
    stop_daemon(launchd).await;
    let _ = std::fs::remove_file(socket);
    let build = if launchd.held.as_deref().is_some_and(|held| held.contains(THIS_PROGRAM)) { BUILD } else { OTHER };
    launchd.running = Some(serve(socket, move || tend_health(build)));
}

async fn launchd_answers(launchd: &mut Launchd, cmd: &Command, s: &Setup) -> Output {
    let holds = launchd.held.is_some();
    match cmd.args.first().map(String::as_str) {
        Some("print" | "kickstart") if !holds => answered(113, NOT_HELD),
        Some("bootout") if holds => {
            launchd.held = None;
            launchd.draining = 2;
            stop_daemon(launchd).await;
            answered(0, "")
        }
        Some("bootout") => answered(3, "Boot-out failed: 3: No such process"),
        Some("bootstrap") if holds || launchd.draining > 0 => {
            launchd.draining = launchd.draining.saturating_sub(1);
            answered(5, EIO)
        }
        Some("bootstrap") => {
            let Some(path) = cmd.args.get(2) else { return answered(64, "Usage: launchctl bootstrap <domain-target> <path>") };
            let Ok(definition) = s.fw.world.files.read(Path::new(path)).await else { return answered(2, "Bootstrap failed: 2: No such file or directory") };
            launchd.held = Some(String::from_utf8_lossy(&definition).into_owned());
            start_daemon(launchd, &s.install.socket).await;
            answered(0, "")
        }
        Some("kickstart") => {
            if cmd.args.iter().any(|arg| arg == "-k") || launchd.running.is_none() {
                start_daemon(launchd, &s.install.socket).await;
            }
            answered(0, "")
        }
        _ => answered(0, ""),
    }
}

fn launchctl_args(s: &Setup) -> Vec<Vec<String>> {
    launchctl_runs(&s.fw.processes).into_iter().map(|cmd| cmd.args).collect()
}

/// As `drive`, but every launchctl run is held until the model answers it, and the clock moves
/// only while no run waits on launchd.
async fn drive_launchd<T>(s: &Setup, launchd: &mut Launchd, fut: impl Future<Output = T>) -> T {
    s.fw.processes.script(LAUNCHCTL, Script::Runs);
    let mut answered_runs = launchctl_runs(&s.fw.processes).len();
    let mut fut = pin!(fut);
    let ticks = 2 * STARTUP.as_millis() / POLL.as_millis();
    let mut moved = 0;
    while moved < ticks {
        for _ in 0..64 {
            if let Poll::Ready(value) = futures::poll!(fut.as_mut()) {
                return value;
            }
            tokio::task::yield_now().await;
        }
        if let Some(cmd) = launchctl_runs(&s.fw.processes).get(answered_runs) {
            let output = launchd_answers(launchd, cmd, s).await;
            s.fw.processes.script(LAUNCHCTL, Script::Ends(output));
            s.fw.processes.script(LAUNCHCTL, Script::Runs);
            answered_runs += 1;
        } else {
            s.fw.clock.advance(POLL);
            moved += 1;
        }
    }
    panic!("ensure was still waiting at twice STARTUP; launchctl ran {:?}", launchctl_args(s));
}

#[tokio::test]
async fn a_first_launch_starts_the_daemon_though_launchd_holds_no_job_to_boot_out_or_kickstart() {
    // The app's first launch on this Mac: launchd holds nothing under the label, so it refuses a
    // boot-out or a kickstart that comes before the bootstrap.
    let s = setup();
    let mut launchd = Launchd { held: None, draining: 0, running: None };
    let sup = supervisor(&s);
    let health = sup.health();

    let socket = drive_launchd(&s, &mut launchd, sup.ensure()).await;

    assert_eq!(socket, Ok(s.install.socket.clone()), "launchctl ran {:?}", launchctl_args(&s));
    assert_eq!(*health.borrow(), Health::Ready);
}

#[tokio::test]
async fn ensure_again_after_the_daemon_died_restarts_the_job_launchd_still_holds() {
    // A6 calls `ensure` again when its stream ends. The daemon died and launchd has not restarted
    // it (it throttles a crash loop); the job and its unchanged definition are still loaded, so
    // launchd refuses a second bootstrap of it.
    let s = setup();
    let mut launchd = Launchd { held: None, draining: 0, running: None };
    let sup = supervisor(&s);
    let health = sup.health();
    drive_launchd(&s, &mut launchd, sup.ensure()).await.unwrap();
    stop_daemon(&mut launchd).await;

    let socket = drive_launchd(&s, &mut launchd, sup.ensure()).await;

    assert_eq!(socket, Ok(s.install.socket.clone()), "launchctl ran {:?}", launchctl_args(&s));
    assert_eq!(*health.borrow(), Health::Ready);
}

#[tokio::test]
async fn a_copy_of_the_app_elsewhere_replaces_the_daemon_launchd_runs_from_the_old_copy() {
    // Tend ran from Downloads, then a newer copy went to /Applications. launchd still holds the
    // old copy's definition and runs its daemon (another build); a kickstart alone restarts that
    // same old program. `ensure` must hand A6 this copy's daemon, from this copy's definition.
    let s = setup();
    let plist = s.daemon.agents.join(format!("{}.plist", s.install.launchd_label));
    let old = format!(
        "<plist><dict><key>Label</key><string>{}</string><key>ProgramArguments</key><array><string>{OLD_PROGRAM}</string></array></dict></plist>",
        s.install.launchd_label
    );
    s.fw.world.files.write_atomic(&plist, Bytes::from(old.clone())).await.unwrap();
    let running = serve(&s.install.socket, || tend_health(OTHER));
    let mut launchd = Launchd { held: Some(old), draining: 0, running: Some(running) };
    let sup = supervisor(&s);
    let health = sup.health();

    let socket = drive_launchd(&s, &mut launchd, sup.ensure()).await;

    assert_eq!(socket, Ok(s.install.socket.clone()), "launchctl ran {:?}", launchctl_args(&s));
    assert_eq!(*health.borrow(), Health::Ready);
    let held = launchd.held.unwrap_or_default();
    assert!(held.contains(THIS_PROGRAM) && !held.contains(OLD_PROGRAM), "launchd holds {held}");
}
