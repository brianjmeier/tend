//! The isolate as workflows and saved code run it: the child is played by hand through the world's
//! fake processes, and every call it makes comes back through a recording `IsolateApi`.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::channel::oneshot;
use futures::io::BufReader;
use futures::{AsyncBufReadExt, AsyncWriteExt, FutureExt};
use serde_json::{Value, json};
use tend_isolate::{CALLS, CPU_SECONDS, Confine, Isolate, IsolateAnswer, IsolateApi, LINE_BYTES, MEMORY_KIB, QUIET, SOURCE_BYTES, Source, StepId};
use tend_sdk::testing::{FakeLookup, FakeRoster};
use tend_sdk::world::{Command, FakeWorld, PipedProgram, Script};
use tend_sdk::{Answer, BoxFuture, Brief, Done, GardenId, MachineId, RefusalKind, RosterEntry, ScarfId, SessionId, ToolId, WorkState};

const BUN: &str = "/nix/store/bun/bin/bun";
const BWRAP: &str = "/nix/store/bwrap/bin/bwrap";
const GLIBC: &str = "/nix/store/glibc/lib";
const FILTER: &str = "/nix/store/filter/no-fork.bpf";

/// Every call the child made, in order, and the `agent()` answers a test holds back.
#[derive(Default)]
struct Recorded {
    calls: Mutex<Vec<String>>,
    held: Mutex<Option<oneshot::Receiver<Answer>>>,
}

impl IsolateApi for Recorded {
    fn call(&self, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        self.calls.lock().unwrap().push(format!("call {tool} {input}"));
        futures::future::ready(Answer::Done(Done::new("tool", tool.as_str()))).boxed()
    }

    fn agent(&self, step: StepId, scarf: ScarfId, brief: Brief) -> BoxFuture<'_, Answer> {
        self.calls.lock().unwrap().push(format!("agent {} {scarf} {}", step.0, brief.text));
        let held = self.held.lock().unwrap().take();
        async move {
            match held {
                Some(answer) => answer.await.unwrap(),
                None => Answer::Done(Done::new("step", step.0)),
            }
        }
        .boxed()
    }

    fn phase(&self, name: &str) {
        self.calls.lock().unwrap().push(format!("phase {name}"));
    }
}

impl Recorded {
    fn calls(&self) -> Vec<String> {
        self.calls.lock().unwrap().clone()
    }
}

fn session() -> SessionId {
    "s-mira".parse().unwrap()
}

struct World {
    fake: FakeWorld,
    isolate: Isolate,
    api: Arc<Recorded>,
}

fn world() -> World {
    let fake = FakeWorld::new();
    fake.processes.script("/bin/sh", Script::Runs);
    world_on(fake)
}

/// The isolate on `fake` under Seatbelt, with the session `s-mira` on the roster.
fn world_on(fake: FakeWorld) -> World {
    confined(fake, Confine::Seatbelt)
}

fn confined(fake: FakeWorld, confine: Confine) -> World {
    let isolate = Isolate::new(fake.world.clone(), PathBuf::from(BUN), confine, roster());
    World { fake, isolate, api: Arc::new(Recorded::default()) }
}

fn bwrap(filter: &str) -> Confine {
    Confine::Bwrap { bwrap: PathBuf::from(BWRAP), closure: vec![PathBuf::from(GLIBC)], seccomp: PathBuf::from(filter) }
}

/// The command the isolate started under `confine` for a run that answers at once.
async fn started_under(confine: Confine) -> Command {
    let fake = FakeWorld::new();
    fake.processes.script("/bin/sh", Script::Runs);
    let w = confined(fake, confine);
    let child = async {
        let mut child = Child::started(&w).await;
        child.heard().await;
        child.say(json!({ "t": "done", "ok": true, "value": 0 })).await;
    };
    let (_, ()) = futures::join!(run(&w, "return 0"), child);
    let [started] = w.fake.processes.ran().try_into().unwrap();
    started
}

/// The words between the shell's own and bun: the sandbox the child runs inside.
fn wrapper(started: &Command) -> &[String] {
    let bun_at = started.args.iter().rposition(|arg| arg == BUN).expect("bun is run");
    &started.args[3..bun_at]
}

fn roster() -> Arc<FakeLookup> {
    let entry = RosterEntry {
        id: session(),
        callsign: "mira".to_owned(),
        scarf: "builder".parse::<ScarfId>().unwrap(),
        garden: "billing".parse::<GardenId>().unwrap(),
        host: MachineId::parse("mac").unwrap(),
        worktree: None,
        state: WorkState::Idle,
        parent: None,
    };
    Arc::new(FakeLookup::new(FakeRoster::new(vec![entry])))
}

/// The child as a test plays it: what Tend sent it, line by line, and what it says back.
struct Child {
    sent: BufReader<Box<dyn futures::AsyncRead + Send + Unpin>>,
    program: PipedProgram,
}

impl Child {
    async fn started(w: &World) -> Child {
        let program = w.fake.processes.piped().await;
        let PipedProgram { group, sent, says } = program;
        Child { sent: BufReader::new(sent), program: PipedProgram { group, sent: Box::new(futures::io::empty()), says } }
    }

    async fn heard(&mut self) -> Value {
        let mut line = String::new();
        self.sent.read_line(&mut line).await.unwrap();
        serde_json::from_str(&line).unwrap()
    }

    async fn say(&mut self, said: Value) {
        self.say_raw(format!("{said}\n").as_bytes()).await;
    }

    async fn say_raw(&mut self, bytes: &[u8]) {
        self.program.says.write_all(bytes).await.unwrap();
    }
}

fn source(text: &str) -> Source {
    Source::new(text).unwrap()
}

async fn run(w: &World, text: &str) -> IsolateAnswer {
    w.isolate.run(&session(), source(text), w.api.clone()).await
}

// traces: D30 not "A runner port with one adapter"
#[tokio::test]
async fn the_isolate_starts_the_bun_it_was_given_through_the_worlds_processes_with_nothing_inherited() {
    let w = world();
    let child = async {
        let mut child = Child::started(&w).await;
        assert_eq!(child.heard().await, json!({ "source": "return 1" }));
        child.say(json!({ "t": "done", "ok": true, "value": 1 })).await;
    };

    let (answer, ()) = futures::join!(run(&w, "return 1"), child);

    assert_eq!(answer, IsolateAnswer::Returned(json!(1)));
    let [started] = w.fake.processes.ran().try_into().unwrap();
    assert_eq!(started.cwd, PathBuf::from("/"));
    assert!(started.env.is_empty(), "the child inherits no environment");
    assert!(started.args.iter().any(|arg| arg == BUN), "{:?}", started.args);
    assert!(w.fake.processes.live().is_empty(), "the child is ended once it answered");
}

// traces: D30 keep "it runs under the OS sandbox"
#[tokio::test]
async fn the_child_runs_under_the_os_sandbox_with_caps_set_before_it() {
    for confine in [Confine::Seatbelt, bwrap(FILTER)] {
        let started = started_under(confine).await;

        assert_eq!(started.program, PathBuf::from("/bin/sh"));
        assert_eq!(started.args.first().map(String::as_str), Some("-c"));
        let script = &started.args[1];
        assert!(script.contains(&format!("ulimit -t {CPU_SECONDS}")), "{script}");
        assert!(script.contains(&format!("ulimit -v {MEMORY_KIB}")), "{script}");
        assert!(script.contains(r#"exec "$@""#), "{script}");
        assert!(!wrapper(&started).is_empty(), "the sandbox runs before bun, not bun directly: {:?}", started.args);
    }
}

// traces: D30 keep "it runs under the OS sandbox"
#[tokio::test]
async fn seatbelt_denies_by_default_and_lets_only_bun_run() {
    let started = started_under(Confine::Seatbelt).await;

    let seatbelt = wrapper(&started);
    assert_eq!(seatbelt.first().map(String::as_str), Some("/usr/bin/sandbox-exec"));
    let profile = seatbelt.last().expect("a profile");
    assert!(profile.contains("(deny default)"), "{profile}");
    assert!(profile.contains(&format!("process-exec* (literal {BUN:?})")), "{profile}");
    assert!(!profile.contains("network"), "no network is allowed: {profile}");
    assert!(!profile.contains("process-fork"), "no child process is allowed: {profile}");
    assert!(!profile.contains("file-write"), "no file is written: {profile}");
}

// traces: D30 keep "it runs under the OS sandbox"
#[tokio::test]
async fn bubblewrap_binds_only_buns_own_closure_read_only_and_hands_its_seccomp_filter_on_fd_3() {
    let started = started_under(bwrap(FILTER)).await;

    let bwrap = wrapper(&started);
    assert_eq!(bwrap.first().map(String::as_str), Some(BWRAP));
    assert!(bwrap.iter().any(|arg| arg == "--unshare-all"), "no network, a fresh process tree: {bwrap:?}");
    assert!(bwrap.windows(2).any(|pair| pair == ["--cap-drop", "ALL"]), "{bwrap:?}");
    let bound: Vec<Vec<&str>> = bwrap
        .windows(3)
        .filter(|three| three[0].ends_with("bind") || three[0] == "--dev" || three[0] == "--proc" || three[0] == "--tmpfs")
        .map(|three| three.iter().map(String::as_str).collect())
        .collect();
    assert_eq!(bound, [["--ro-bind", BUN, BUN], ["--ro-bind", GLIBC, GLIBC]], "bun and its closure are the only files, read-only: {bwrap:?}");
    assert!(!bwrap.iter().any(|arg| arg.starts_with("--share")), "nothing is shared back: {bwrap:?}");
    assert!(bwrap.windows(2).any(|pair| pair == ["--seccomp", "3"]), "{bwrap:?}");
    assert!(started.args[1].ends_with(&format!(r#"exec "$@" 3<'{FILTER}'"#)), "the filter is read on fd 3: {}", started.args[1]);
}

// traces: D30 keep "it runs under the OS sandbox"
#[tokio::test]
async fn a_filter_path_that_would_break_out_of_the_shell_stays_one_quoted_word() {
    let started = started_under(bwrap("/nix/store/x'; touch /tmp/owned; '")).await;

    let script = &started.args[1];
    assert!(script.ends_with(r#"exec "$@" 3<'/nix/store/x'\''; touch /tmp/owned; '\'''"#), "{script}");
}

#[tokio::test]
async fn a_tool_call_goes_through_isolate_api_and_its_answer_back_to_the_child() {
    let w = world();
    let child = async {
        let mut child = Child::started(&w).await;
        child.heard().await;
        child.say(json!({ "t": "call", "id": 1, "tool": "hours.now", "input": { "zone": "UTC" } })).await;
        assert_eq!(child.heard().await, json!({ "id": 1, "answer": { "done": { "tool": "hours.now" } } }));
        child.say(json!({ "t": "done", "ok": true, "value": "nine" })).await;
    };

    let (answer, ()) = futures::join!(run(&w, "return await call('hours.now', { zone: 'UTC' })"), child);

    assert_eq!(answer, IsolateAnswer::Returned(json!("nine")));
    assert_eq!(w.api.calls(), [r#"call hours.now {"zone":"UTC"}"#]);
}

#[tokio::test]
async fn agent_steps_are_numbered_in_the_order_the_child_makes_them_and_phases_are_reported() {
    let w = world();
    let child = async {
        let mut child = Child::started(&w).await;
        child.heard().await;
        child.say(json!({ "t": "phase", "name": "build" })).await;
        child.say(json!({ "t": "agent", "id": 1, "scarf": "builder", "brief": "write it" })).await;
        child.say(json!({ "t": "agent", "id": 2, "scarf": "reviewer", "brief": "read it" })).await;
        let mut replies = vec![child.heard().await, child.heard().await];
        replies.sort_by_key(|reply| reply["id"].as_u64());
        assert_eq!(replies, [json!({ "id": 1, "answer": { "done": { "step": 1 } } }), json!({ "id": 2, "answer": { "done": { "step": 2 } } })]);
        child.say(json!({ "t": "done", "ok": true, "value": null })).await;
    };

    let (answer, ()) = futures::join!(run(&w, "phase('build'); await parallel(...)"), child);

    assert_eq!(answer, IsolateAnswer::Returned(Value::Null));
    assert_eq!(w.api.calls(), ["phase build", "agent 1 builder write it", "agent 2 reviewer read it"]);
}

#[tokio::test]
async fn a_call_naming_no_tool_id_is_answered_invalid_and_the_run_goes_on() {
    let w = world();
    let child = async {
        let mut child = Child::started(&w).await;
        child.heard().await;
        child.say(json!({ "t": "call", "id": 1, "tool": "Not A Tool", "input": {} })).await;
        let reply = child.heard().await;
        assert_eq!(reply["answer"]["refused"]["kind"], json!("invalid"), "{reply}");
        child.say(json!({ "t": "done", "ok": false, "message": "no such tool" })).await;
    };

    let (answer, ()) = futures::join!(run(&w, "await call('Not A Tool')"), child);

    assert_eq!(answer, IsolateAnswer::Threw("no such tool".to_owned()));
    assert!(w.api.calls().is_empty());
}

#[tokio::test]
async fn code_of_a_session_not_on_the_roster_never_starts() {
    let w = world();

    let answer = w.isolate.run(&"s-gone".parse().unwrap(), source("return 1"), w.api.clone()).await;

    assert!(matches!(answer, IsolateAnswer::Refused(ref refusal) if refusal.kind == RefusalKind::Gone), "{answer:?}");
    assert!(w.fake.processes.ran().is_empty());
}

#[tokio::test]
async fn a_bun_that_cannot_start_refuses_the_run_unreachable() {
    let w = world_on(FakeWorld::new());

    let answer = run(&w, "return 1").await;

    assert!(matches!(answer, IsolateAnswer::Refused(ref refusal) if refusal.kind == RefusalKind::Unreachable), "{answer:?}");
}

#[test]
fn a_source_longer_than_the_size_limit_is_refused_invalid() {
    assert!(Source::new("x".repeat(SOURCE_BYTES)).is_ok());

    let refused = Source::new("x".repeat(SOURCE_BYTES + 1)).unwrap_err();

    assert_eq!(refused.kind, RefusalKind::Invalid);
}

#[tokio::test]
async fn a_run_that_makes_more_calls_than_the_limit_is_cut_and_its_child_ended() {
    let w = world();
    let child = async {
        let mut child = Child::started(&w).await;
        child.heard().await;
        for id in 1..=CALLS + 1 {
            child.say(json!({ "t": "call", "id": id, "tool": "hours.now", "input": {} })).await;
        }
        child
    };

    let (answer, _child) = futures::join!(run(&w, "for (;;) call('hours.now')"), child);

    assert!(matches!(&answer, IsolateAnswer::Cut(why) if why.contains(&CALLS.to_string())), "{answer:?}");
    assert!(w.fake.processes.live().is_empty());
}

#[tokio::test]
async fn a_line_longer_than_the_limit_is_cut() {
    let w = world();
    let child = async {
        let mut child = Child::started(&w).await;
        child.heard().await;
        child.say_raw(&vec![b'x'; LINE_BYTES + 1]).await;
    };

    let (answer, ()) = futures::join!(run(&w, "return 'x'.repeat(1e6)"), child);

    assert!(matches!(answer, IsolateAnswer::Cut(_)), "{answer:?}");
}

/// Waits until the run has armed a sleep, then moves the clock by `by`.
async fn advance_once_asleep(fake: &FakeWorld, by: Duration) {
    while fake.clock.sleeping() == 0 {
        tokio::task::yield_now().await;
    }
    fake.clock.advance(by);
}

#[tokio::test]
async fn a_child_silent_past_the_quiet_limit_is_cut_and_ended() {
    let w = world();
    let child = async {
        let mut child = Child::started(&w).await;
        child.heard().await;
        advance_once_asleep(&w.fake, QUIET).await;
        child
    };

    let (answer, _child) = futures::join!(run(&w, "await new Promise(() => {})"), child);

    assert!(matches!(answer, IsolateAnswer::Cut(_)), "{answer:?}");
    assert!(w.fake.processes.live().is_empty());
}

#[tokio::test]
async fn a_step_waiting_on_its_agent_stops_the_quiet_clock() {
    let w = world();
    let (answer_step, held) = oneshot::channel();
    *w.api.held.lock().unwrap() = Some(held);
    let child = async {
        let mut child = Child::started(&w).await;
        child.heard().await;
        child.say(json!({ "t": "agent", "id": 1, "scarf": "builder", "brief": "write it" })).await;
        while w.api.calls().is_empty() {
            tokio::task::yield_now().await;
        }
        w.fake.clock.advance(QUIET * 12);
        answer_step.send(Answer::Done(Done::new("step", 1))).unwrap();
        assert_eq!(child.heard().await["id"], json!(1));
        child.say(json!({ "t": "done", "ok": true, "value": "built" })).await;
    };

    let (answer, ()) = futures::join!(run(&w, "return await agent({ scarf: 'builder', brief: 'write it' })"), child);

    assert_eq!(answer, IsolateAnswer::Returned(json!("built")));
}

#[tokio::test]
async fn a_child_that_ends_before_it_answers_has_crashed() {
    let w = world();
    let child = async {
        let mut child = Child::started(&w).await;
        child.heard().await;
        drop(child);
    };

    let (answer, ()) = futures::join!(run(&w, "return 1"), child);

    assert!(matches!(answer, IsolateAnswer::Crashed(_)), "{answer:?}");
}

#[tokio::test]
async fn a_child_saying_what_tend_cannot_read_has_crashed() {
    let w = world();
    let child = async {
        let mut child = Child::started(&w).await;
        child.heard().await;
        child.say(json!({ "t": "shout" })).await;
    };

    let (answer, ()) = futures::join!(run(&w, "return 1"), child);

    assert!(matches!(answer, IsolateAnswer::Crashed(_)), "{answer:?}");
}

#[tokio::test]
async fn dropping_a_run_ends_its_child() {
    let w = world();
    let mut running = Box::pin(run(&w, "await new Promise(() => {})"));
    let started = futures::select! {
        _ = running.as_mut().fuse() => panic!("the run answered on its own"),
        child = Child::started(&w).fuse() => child,
    };
    assert_eq!(w.fake.processes.live(), [started.program.group]);

    drop(running);

    assert!(w.fake.processes.live().is_empty());
}

/// The real Bun at `TEND_BUN` (the flake's, or `mise which bun`) runs the shim on a tiny
/// deterministic script: steps in parallel, a phase, a tool call and a pipeline, in a realm that
/// reaches nothing of Bun's.
#[tokio::test]
#[ignore = "manual lane: runs the Bun at TEND_BUN on the real machine, under Seatbelt on macOS"]
async fn the_real_bun_runs_a_tiny_script_through_the_shim() {
    let world = tend_sdk::world::World::real();
    let bun = world.env.var("TEND_BUN").expect("TEND_BUN names the Bun to run");
    let isolate = Isolate::new(world, PathBuf::from(bun), Confine::Seatbelt, roster());
    let api = Arc::new(Recorded::default());
    let script = r#"
        phase("build");
        const [a, b] = await parallel(() => agent({ scarf: "builder", brief: "one" }), () => agent({ scarf: "reviewer", brief: "two" }));
        const t = await call("hours.now", { zone: "UTC" });
        const sum = await pipeline(() => a.step + b.step, (n) => n * 10);
        return { sum, tool: t.tool, reaches: typeof process + " " + typeof require + " " + typeof Bun };
    "#;

    let answer = isolate.run(&session(), source(script), api.clone()).await;

    assert_eq!(answer, IsolateAnswer::Returned(json!({ "sum": 30, "tool": "hours.now", "reaches": "undefined undefined undefined" })));
    assert_eq!(api.calls(), ["phase build", "agent 1 builder one", "agent 2 reviewer two", r#"call hours.now {"zone":"UTC"}"#]);
    let threw = isolate.run(&session(), source("throw new Error('no')"), api).await;
    assert_eq!(threw, IsolateAnswer::Threw("no".to_owned()));
}

/// The sandbox is the boundary, not the realm. This script escapes the `node:vm` realm — a
/// host-thrown error carries the host realm's constructors, through which it reaches the real
/// `process` and `require` — and yet, run under the OS sandbox, still reads no file, spawns no
/// child and opens no socket. Run without the sandbox the same escape reads and spawns freely,
/// which is why the realm alone cannot be trusted.
// traces: D30 keep "it runs under the OS sandbox"
#[tokio::test]
#[ignore = "manual lane: runs the Bun at TEND_BUN on the real machine, under Seatbelt on macOS"]
async fn code_that_escapes_the_realm_reaches_nothing_but_isolate_api() {
    let world = tend_sdk::world::World::real();
    let bun = world.env.var("TEND_BUN").expect("TEND_BUN names the Bun to run");
    let isolate = Isolate::new(world, PathBuf::from(bun), Confine::Seatbelt, roster());
    let api = Arc::new(Recorded::default());
    let escape = r#"
        let host;
        try { await import("node:fs") } catch (e) { host = e.constructor.constructor("return globalThis")(); }
        const grab = (f) => { try { f(); return "reached" } catch (e) { return "blocked:" + (e.code || "x") } };
        return {
            escaped: typeof host.process === "object" && typeof host.process.pid === "number",
            read: grab(() => host.require("fs").readFileSync("/etc/hosts")),
            spawn: grab(() => host.require("child_process").execSync("echo hi")),
            net: await (async () => { try { await host.fetch("http://127.0.0.1:9/"); return "reached" } catch (e) { return "blocked:" + (e.code || ("" + e).slice(0, 24)) } })(),
        };
    "#;

    let answer = isolate.run(&session(), source(escape), api).await;

    let IsolateAnswer::Returned(value) = answer else { panic!("the escape script returned, got {answer:?}") };
    assert_eq!(value["escaped"], json!(true), "the script does escape the realm to the host process");
    assert!(value["read"].as_str().unwrap().starts_with("blocked"), "no file is read: {}", value["read"]);
    assert!(value["spawn"].as_str().unwrap().starts_with("blocked"), "no child is spawned: {}", value["spawn"]);
    assert!(value["net"].as_str().unwrap().starts_with("blocked"), "no socket is opened: {}", value["net"]);
}
