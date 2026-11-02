#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::future::BoxFuture;

use tend_supervise::{BuildRead, Daemon, HEALTH_PATIENCE, Health, POLL, STARTUP, SuperviseFault, Supervisor, read_build};
use tend_world::{Bytes, Clock, Exit, FakeWorld, Install, Instant, ManualClock, Output, Script, Timers, World};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::UnixListener;
use tokio::task::JoinHandle;

const BUILD: &str = "0.1.0+c3680b54fcee";
const LAUNCHCTL: &str = "/bin/launchctl";

fn health(build: &str) -> String {
    format!(r#"{{"protocolVersion":1,"daemonInstanceId":"one","buildId":"{build}","status":"ready"}}"#)
}

/// A daemon on `socket` that answers every request with `status` and `body`, until aborted.
fn answer(socket: &Path, status: u16, body: String) -> JoinHandle<()> {
    let _ = std::fs::remove_file(socket);
    let listener = UnixListener::bind(socket).unwrap();
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let body = body.clone();
            tokio::spawn(async move {
                let mut head = Vec::new();
                let mut byte = [0u8; 1];
                while !head.ends_with(b"\r\n\r\n") && stream.read(&mut byte).await.unwrap_or(0) == 1 {
                    head.push(byte[0]);
                }
                let reply =
                    format!("HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
                let _ = stream.write_all(reply.as_bytes()).await;
            });
        }
    })
}

/// A socket that hangs up on every connection.
fn hang_up(socket: &Path) -> JoinHandle<()> {
    let listener = UnixListener::bind(socket).unwrap();
    tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            drop(stream)
        }
    })
}

/// A socket that takes connections and never says a word.
fn silent(socket: &Path) -> JoinHandle<()> {
    let listener = UnixListener::bind(socket).unwrap();
    tokio::spawn(async move {
        let mut held = Vec::new();
        while let Ok((stream, _)) = listener.accept().await {
            held.push(stream);
        }
    })
}

/// The fake clock's timers, knowing which sleeps someone still waits on: a dropped sleep is not one.
#[derive(Clone)]
struct Watched {
    clock: ManualClock,
    waiting: Arc<Mutex<Vec<(u64, Instant)>>>,
}

struct Waiting(u64, Arc<Mutex<Vec<(u64, Instant)>>>);

impl Drop for Waiting {
    fn drop(&mut self) {
        self.1.lock().unwrap().retain(|(id, _)| *id != self.0);
    }
}

impl Timers for Watched {
    fn sleep_until(&self, at: Instant) -> BoxFuture<'static, ()> {
        let mut waiting = self.waiting.lock().unwrap();
        let id = waiting.iter().map(|(id, _)| id + 1).max().unwrap_or(0);
        waiting.push((id, at));
        let guard = Waiting(id, self.waiting.clone());
        let sleep = self.clock.sleep_until(at);
        async move {
            sleep.await;
            drop(guard);
        }
        .boxed()
    }
}

impl Watched {
    /// The earliest moment anyone still waits for.
    fn next(&self) -> Option<Instant> {
        self.waiting.lock().unwrap().iter().map(|(_, at)| *at).min()
    }
}

struct Bench {
    w: FakeWorld,
    world: World,
    timers: Watched,
    install: Install,
    agents: PathBuf,
    _dir: tempfile::TempDir,
}

fn bench() -> Bench {
    let dir = tempfile::tempdir().unwrap();
    let w = FakeWorld::new();
    w.processes.script(LAUNCHCTL, Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() }));
    let timers = Watched { clock: w.clock.clone(), waiting: Arc::default() };
    let world = World { timers: Arc::new(timers.clone()), ..w.world.clone() };
    Bench { install: Install::under(dir.path()), agents: dir.path().join("LaunchAgents"), w, world, timers, _dir: dir }
}

impl Bench {
    fn supervisor(&self) -> Arc<Supervisor> {
        let daemon = Daemon {
            program: PathBuf::from("/Applications/Tend.app/Contents/MacOS/tend-daemon"),
            args: vec!["--socket".into(), self.install.socket.to_string_lossy().into_owned()],
            build: BUILD.into(),
            agents: self.agents.clone(),
            domain: "gui/501".into(),
        };
        Arc::new(Supervisor::new(self.install.clone(), daemon, self.world.clone()))
    }

    fn launchctl(&self) -> Vec<Vec<String>> {
        self.w.processes.ran().into_iter().filter(|cmd| cmd.program == Path::new(LAUNCHCTL)).map(|cmd| cmd.args).collect()
    }

    async fn until_launchctl(&self, verb: &[&str]) {
        while !self.launchctl().iter().any(|args| args.starts_with(&verb.iter().map(|w| (*w).to_owned()).collect::<Vec<_>>())) {
            tokio::task::yield_now().await;
        }
    }

    /// Lets time pass a poll at a time until `task` ends, moving it only while the supervisor waits
    /// out a poll, never while a read is still being answered.
    async fn poll_until<T>(&self, task: JoinHandle<T>) -> T {
        while !task.is_finished() {
            if let Some(at) = self.timers.next().filter(|at| *at <= self.w.clock.now() + POLL) {
                self.w.clock.advance(at.since(self.w.clock.now()));
            }
            tokio::task::yield_now().await;
        }
        task.await.unwrap()
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_daemon_of_the_apps_build_is_joined_without_touching_launchd() {
    let b = bench();
    let _daemon = answer(&b.install.socket, 200, health(BUILD));
    let supervisor = b.supervisor();

    let socket = supervisor.ensure().await.unwrap();

    assert_eq!(socket, b.install.socket);
    assert!(b.launchctl().is_empty());
    assert_eq!(*supervisor.health().borrow(), Health::Ready);
}

// traces: N1 not "The TS app's LaunchAgent label"
#[tokio::test(flavor = "multi_thread")]
async fn with_no_daemon_the_agent_is_written_loaded_and_started_under_the_apps_own_label() {
    let b = bench();
    let supervisor = b.supervisor();

    let ensuring = tokio::spawn({
        let s = supervisor.clone();
        async move { s.ensure().await }
    });
    b.until_launchctl(&["kickstart"]).await;
    let _daemon = answer(&b.install.socket, 200, health(BUILD));

    assert_eq!(b.poll_until(ensuring).await.unwrap(), b.install.socket);
    let service = format!("gui/501/{}", b.install.launchd_label);
    let plist = b.agents.join(format!("{}.plist", b.install.launchd_label));
    assert_eq!(
        b.launchctl(),
        vec![
            vec!["bootout".to_owned(), service.clone()],
            vec!["bootstrap".to_owned(), "gui/501".to_owned(), plist.to_string_lossy().into_owned()],
            vec!["kickstart".to_owned(), service],
        ]
    );
    let written = String::from_utf8(b.w.world.files.read(&plist).await.unwrap().to_vec()).unwrap();
    assert!(written.contains(&format!("<string>{}</string>", b.install.launchd_label)));
    assert!(written.contains("<string>/Applications/Tend.app/Contents/MacOS/tend-daemon</string>"));
    assert!(!format!("{written}{:?}", b.launchctl()).contains("michiadas"));
}

impl Bench {
    /// Brings a daemon up with none answering at first, letting every wait pass, and answers the
    /// definition it wrote.
    async fn written(&self) -> String {
        let supervisor = self.supervisor();
        let ensuring = tokio::spawn({
            let s = supervisor.clone();
            async move { s.ensure().await }
        });
        while self.launchctl().iter().all(|args| args[0] != "kickstart") {
            if let Some(at) = self.timers.next() {
                self.w.clock.advance(at.since(self.w.clock.now()));
            }
            tokio::task::yield_now().await;
        }
        let _daemon = answer(&self.install.socket, 200, health(BUILD));
        self.poll_until(ensuring).await.unwrap();
        let plist = self.agents.join(format!("{}.plist", self.install.launchd_label));
        String::from_utf8(self.w.world.files.read(&plist).await.unwrap().to_vec()).unwrap()
    }
}

fn path_in(definition: &str) -> &str {
    let after = definition.split("<key>PATH</key>").nth(1).unwrap().trim_start();
    after.strip_prefix("<string>").unwrap().split("</string>").next().unwrap()
}

// traces: N1 keep "The LaunchAgent's PATH"
#[tokio::test(flavor = "multi_thread")]
async fn the_daemon_launches_programs_on_the_persons_login_shell_path() {
    let b = bench();
    b.w.env.set("SHELL", "/bin/zsh");
    b.w.env.set("HOME", "/Users/ana");
    let told = "motd\n__TEND_LAUNCH_PATH__/Users/ana/.bun/bin:/opt/homebrew/bin:/usr/bin__TEND_LAUNCH_PATH__";
    b.w.processes.script("/bin/zsh", Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from(told), stderr: Bytes::new() }));

    let written = b.written().await;

    assert_eq!(path_in(&written), "/Users/ana/.bun/bin:/opt/homebrew/bin:/usr/bin:/usr/local/bin:/bin:/usr/sbin:/sbin");
    let asked = b.w.processes.ran().into_iter().find(|cmd| cmd.program == Path::new("/bin/zsh")).unwrap();
    assert_eq!(asked.args[..1], ["-ilc"]);
    assert!(asked.env.contains(&("HOME".to_owned(), "/Users/ana".to_owned())));
}

// traces: N1 keep "the system folders alone when no shell is named or it does not answer within 10 s"
#[tokio::test(flavor = "multi_thread")]
async fn a_login_shell_that_does_not_answer_in_time_leaves_the_system_path() {
    let b = bench();
    b.w.env.set("SHELL", "/bin/zsh");
    b.w.processes.script("/bin/zsh", Script::Runs);

    let written = b.written().await;

    assert_eq!(path_in(&written), "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_daemon_of_another_build_is_replaced_and_the_new_one_joined() {
    let b = bench();
    let old = answer(&b.install.socket, 200, health("0.0.9+old"));
    let supervisor = b.supervisor();

    let ensuring = tokio::spawn({
        let s = supervisor.clone();
        async move { s.ensure().await }
    });
    b.until_launchctl(&["kickstart", "-k"]).await;
    old.abort();
    let _new = answer(&b.install.socket, 200, health(BUILD));

    assert!(b.poll_until(ensuring).await.is_ok());
}

#[tokio::test(flavor = "multi_thread")]
async fn an_unchanged_definition_is_loaded_again_without_a_bootout() {
    let b = bench();
    let supervisor = b.supervisor();
    let first = tokio::spawn({
        let s = supervisor.clone();
        async move { s.ensure().await }
    });
    b.until_launchctl(&["kickstart"]).await;
    let daemon = answer(&b.install.socket, 200, health(BUILD));
    b.poll_until(first).await.unwrap();
    daemon.abort();
    let _ = std::fs::remove_file(&b.install.socket);
    let before = b.launchctl().len();

    let second = tokio::spawn({
        let s = supervisor.clone();
        async move { s.ensure().await }
    });
    while b.launchctl().len() < before + 2 {
        tokio::task::yield_now().await;
    }
    let _daemon = answer(&b.install.socket, 200, health(BUILD));
    b.poll_until(second).await.unwrap();

    let again: Vec<String> = b.launchctl()[before..].iter().map(|args| args[0].clone()).collect();
    assert_eq!(again, ["bootstrap", "kickstart"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn launchd_refusing_the_agent_is_a_fault_in_its_words() {
    let b = bench();
    let refusal = Output { exit: Exit::Code(5), stdout: Bytes::new(), stderr: Bytes::from_static(b"Bootstrap failed: 5: Input/output error\n") };
    b.w.processes.script(LAUNCHCTL, Script::Ends(refusal));
    let supervisor = b.supervisor();

    let ensuring = tokio::spawn({
        let s = supervisor.clone();
        async move { s.ensure().await }
    });
    let fault = SuperviseFault::Launchd("Bootstrap failed: 5: Input/output error".into());

    assert_eq!(b.poll_until(ensuring).await, Err(fault.clone()));
    assert_eq!(*supervisor.health().borrow(), Health::Down(fault));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_started_daemon_that_never_answers_is_no_answer_once_startup_has_passed() {
    let b = bench();
    let supervisor = b.supervisor();
    let start = b.w.clock.now();
    let ensuring = tokio::spawn({
        let s = supervisor.clone();
        async move { s.ensure().await }
    });

    let ended = b.poll_until(ensuring).await;

    assert!(matches!(ended, Err(SuperviseFault::NoAnswer { last: Err(BuildRead::Connect(_)) })));
    assert!(b.w.clock.now().since(start) >= STARTUP);
}

#[tokio::test(flavor = "multi_thread")]
async fn something_on_the_socket_that_is_not_a_tend_daemon_is_unreadable_and_left_alone() {
    let b = bench();
    let _other = answer(&b.install.socket, 200, r#"{"hello":"world"}"#.to_owned());

    let ended = b.supervisor().ensure().await;

    assert!(matches!(ended, Err(SuperviseFault::Unreadable(BuildRead::Decode(_)))));
    assert!(b.launchctl().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn every_health_case_the_wire_holds_reads_as_its_build() {
    let cases: serde_json::Value = serde_json::from_str(include_str!("../../tend-wire/fixtures/health-cases.json")).unwrap();
    for case in cases["cases"].as_array().unwrap() {
        let b = bench();
        let _daemon = answer(&b.install.socket, 200, case["health"].to_string());

        let read = read_build(&b.install.socket, &b.world).await;

        assert_eq!(read.ok().as_deref(), case["health"]["buildId"].as_str(), "{}", case["name"]);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_health_read_names_each_way_it_fails() {
    let b = bench();
    let socket = &b.install.socket;
    let read = || read_build(socket, &b.world);
    let cases = [
        (500, health(BUILD), BuildRead::Status(500)),
        (
            200,
            r#"{"protocolVersion":2,"daemonInstanceId":"one","buildId":"x","status":"ready"}"#.to_owned(),
            BuildRead::Identity("protocolVersion", "2".into()),
        ),
        (
            200,
            r#"{"protocolVersion":1,"daemonInstanceId":" one","buildId":"x","status":"ready"}"#.to_owned(),
            BuildRead::Identity("daemonInstanceId", " one".into()),
        ),
        (200, health("-bad"), BuildRead::Identity("buildId", "-bad".into())),
        (200, health(""), BuildRead::NoBuild),
    ];

    assert!(matches!(read().await, Err(BuildRead::Connect(_))));
    for (status, body, failure) in cases {
        let daemon = answer(socket, status, body);
        assert_eq!(read().await, Err(failure));
        daemon.abort();
    }
    let _ = std::fs::remove_file(socket);
    let closer = hang_up(socket);
    assert!(matches!(read().await, Err(BuildRead::Unanswered(_))));
    closer.abort();
    let _ = std::fs::remove_file(socket);
    let _silent = silent(socket);
    let reading = tokio::spawn({
        let (socket, world) = (socket.clone(), b.world.clone());
        async move { read_build(&socket, &world).await }
    });
    while b.timers.next().is_none() {
        tokio::task::yield_now().await;
    }
    b.w.clock.advance(HEALTH_PATIENCE);
    assert_eq!(reading.await.unwrap(), Err(BuildRead::Timeout));
}
