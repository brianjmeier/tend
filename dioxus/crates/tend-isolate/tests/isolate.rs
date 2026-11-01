//! The isolate as workflows and saved code run it: real scripts run in the embedded engine, and
//! every call they make comes back through a recording `IsolateApi`.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::channel::oneshot;
use futures::{FutureExt, poll};
use serde_json::{Value, json};
use tend_isolate::{AgentCall, BUSY, CALLS, Isolate, IsolateAnswer, IsolateApi, LINE_BYTES, SENT_BYTES, SOURCE_BYTES, Source, StepId};
use tend_sdk::testing::{FakeLookup, FakeRoster};
use tend_sdk::world::{At, Clock, FakeWorld, Instant, ManualClock};
use tend_sdk::{Answer, BoxFuture, Done, GardenId, MachineId, RefusalKind, RosterEntry, ScarfId, SessionId, ToolId, WorkState};

/// Every call the code made, in order, and the `agent()` answer a test holds back.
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

    fn agent(&self, step: StepId, call: AgentCall) -> BoxFuture<'_, Answer> {
        let AgentCall { scarf, brief, model, schema, after } = call;
        let after = (!after.is_empty()).then(|| format!(" after {:?}", after.iter().map(|step| step.0).collect::<Vec<_>>()));
        let named: String = [model.map(|m| format!(" model {m}")), schema.map(|s| format!(" schema {s}")), after].into_iter().flatten().collect();
        self.calls.lock().unwrap().push(format!("agent {} {scarf} {}{named}", step.0, brief.text));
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

/// The isolate on a fake world, with the session `s-mira` on the roster.
fn world() -> World {
    let fake = FakeWorld::new();
    let isolate = Isolate::new(fake.world.clone(), roster());
    World { fake, isolate, api: Arc::new(Recorded::default()) }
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

fn source(text: &str) -> Source {
    Source::new(text).unwrap()
}

async fn run(w: &World, text: &str) -> IsolateAnswer {
    w.isolate.run(&session(), source(text), w.api.clone()).await
}

fn cut(answer: &IsolateAnswer) -> &str {
    match answer {
        IsolateAnswer::Cut(why) => why,
        other => panic!("the run was not cut: {other:?}"),
    }
}

// traces: D30 not "A runner port with one adapter"
#[tokio::test]
async fn a_tiny_workflow_runs_its_steps_phases_tool_calls_and_pipeline_through_isolate_api() {
    let w = world();
    let script = r#"
        phase("build");
        const [a, b] = await parallel(() => agent({ scarf: "builder", brief: "write it" }), () => agent({ scarf: "reviewer", brief: "read it" }));
        const t = await call("hours.now", { zone: "UTC" });
        const sum = await pipeline(() => a.step + b.step, (n) => n * 10);
        return { sum, tool: t.tool };
    "#;

    let answer = run(&w, script).await;

    assert_eq!(answer, IsolateAnswer::Returned(json!({ "sum": 30, "tool": "hours.now" })));
    assert_eq!(w.api.calls(), ["phase build", "agent 1 builder write it", "agent 2 reviewer read it", r#"call hours.now {"zone":"UTC"}"#]);
}

#[tokio::test]
async fn an_agent_steps_model_and_answer_schema_reach_isolate_api_with_it() {
    let w = world();

    run(&w, "await agent({ scarf: 'builder', brief: 'sum it', model: 'deepseek/flash', schema: { type: 'object', required: ['total'] } })").await;

    assert_eq!(w.api.calls(), [r#"agent 1 builder sum it model deepseek/flash schema {"type":"object","required":["total"]}"#]);
}

#[tokio::test]
async fn a_step_waits_on_the_steps_whose_answers_the_code_heard_before_making_it_however_soon_they_answered() {
    let w = world();
    let script = r#"
        const first = agent({ scarf: "builder", brief: "part 1" });
        await parallel(() => first, () => agent({ scarf: "builder", brief: "part 2" }));
        await parallel(() => agent({ scarf: "reviewer", brief: "join" }), () => agent({ scarf: "reviewer", brief: "also join" }));
        await agent({ scarf: "reviewer", brief: "last" });
    "#;

    run(&w, script).await;

    assert_eq!(
        w.api.calls(),
        [
            "agent 1 builder part 1",
            "agent 2 builder part 2",
            "agent 3 reviewer join after [1, 2]",
            "agent 4 reviewer also join after [1, 2]",
            "agent 5 reviewer last after [3, 4]"
        ]
    );
}

#[tokio::test]
async fn code_that_throws_or_does_not_parse_ends_with_its_message() {
    let w = world();

    assert_eq!(run(&w, "throw new Error('no')").await, IsolateAnswer::Threw("no".to_owned()));
    assert!(matches!(run(&w, "return (").await, IsolateAnswer::Threw(_)));
    assert!(matches!(run(&w, "return 1n").await, IsolateAnswer::Threw(ref why) if why.starts_with("the answer is not JSON")));
}

#[tokio::test]
async fn a_call_naming_no_tool_id_is_refused_invalid_and_the_run_goes_on() {
    let w = world();

    let answer = run(&w, "try { await call('Not A Tool') } catch (e) { return 'refused: ' + e.message }").await;

    assert!(matches!(&answer, IsolateAnswer::Returned(Value::String(said)) if said.starts_with("refused: ")), "{answer:?}");
    assert!(w.api.calls().is_empty());
}

#[tokio::test]
async fn code_of_a_session_not_on_the_roster_never_starts() {
    let w = world();

    let answer = w.isolate.run(&"s-gone".parse().unwrap(), source("phase('ran')"), w.api.clone()).await;

    assert!(matches!(answer, IsolateAnswer::Refused(ref refusal) if refusal.kind == RefusalKind::Gone), "{answer:?}");
    assert!(w.api.calls().is_empty());
}

#[test]
fn a_source_longer_than_the_size_limit_is_refused_invalid() {
    assert!(Source::new("x".repeat(SOURCE_BYTES)).is_ok());

    let refused = Source::new("x".repeat(SOURCE_BYTES + 1)).unwrap_err();

    assert_eq!(refused.kind, RefusalKind::Invalid);
}

#[tokio::test]
async fn a_run_that_makes_more_calls_than_the_limit_is_cut() {
    let w = world();

    let answer = run(&w, &format!("for (let i = 0; i <= {CALLS}; i++) await call('hours.now')")).await;

    assert!(cut(&answer).contains(&CALLS.to_string()), "{answer:?}");
    assert_eq!(w.api.calls().len(), CALLS);
}

#[tokio::test]
async fn a_run_that_calls_without_end_and_never_waits_is_cut() {
    let w = world();

    let answer = run(&w, "for (;;) call('hours.now')").await;

    assert!(cut(&answer).contains(&CALLS.to_string()), "{answer:?}");
    assert!(w.api.calls().is_empty(), "nothing it sent was called");
}

#[tokio::test]
async fn a_message_longer_than_the_limit_is_cut() {
    let w = world();

    let answer = run(&w, &format!("await call('hours.now', {{ text: 'x'.repeat({LINE_BYTES}) }})")).await;

    cut(&answer);
    assert!(w.api.calls().is_empty());
}

#[tokio::test]
async fn a_run_that_holds_more_than_the_memory_limit_is_cut() {
    let w = world();

    let answer = run(&w, "const held = []; for (;;) held.push('x'.repeat(1 << 20) + held.length)").await;

    assert!(cut(&answer).contains("MiB"), "{answer:?}");
}

/// A clock that moves a second each time it is read, so code that never yields sees time pass.
struct Ticking(ManualClock);

impl Clock for Ticking {
    fn now(&self) -> Instant {
        self.0.advance(Duration::from_secs(1));
        self.0.now()
    }

    fn wall(&self) -> At {
        self.0.wall()
    }
}

#[tokio::test]
async fn code_that_runs_past_the_time_limit_without_yielding_is_cut_even_if_it_catches() {
    let fake = FakeWorld::new();
    let world = tend_sdk::World { clock: Arc::new(Ticking(fake.clock.clone())), ..fake.world.clone() };
    let w = World { isolate: Isolate::new(world, roster()), fake, api: Arc::new(Recorded::default()) };

    let answer = run(&w, "for (;;) { try { for (;;) {} } catch {} }").await;

    assert!(cut(&answer).contains(&BUSY.as_secs().to_string()), "{answer:?}");
}

#[tokio::test]
async fn time_a_step_waits_on_its_agent_does_not_count_against_the_code() {
    let w = world();
    let (answer_step, held) = oneshot::channel();
    *w.api.held.lock().unwrap() = Some(held);
    let mut running = Box::pin(run(&w, "return await agent({ scarf: 'builder', brief: 'write it' })"));
    until_called(&mut running, &w.api).await;

    w.fake.clock.advance(BUSY * 12);
    answer_step.send(Answer::Done(Done::new("step", 1))).unwrap();

    assert_eq!(running.await, IsolateAnswer::Returned(json!({ "step": 1 })));
}

#[tokio::test]
async fn code_that_waits_on_nothing_that_can_answer_is_cut() {
    let w = world();

    let answer = run(&w, "await new Promise(() => {})").await;

    cut(&answer);
}

#[tokio::test]
async fn a_message_too_long_is_never_kept_and_cuts_the_run_though_the_code_catches() {
    let w = world();

    let answer = run(&w, &format!("for (;;) {{ try {{ phase('x'.repeat({})) }} catch {{}} }}", LINE_BYTES + 1)).await;

    assert!(cut(&answer).contains("KiB"), "{answer:?}");
    assert!(w.api.calls().is_empty());
}

#[tokio::test]
async fn a_run_that_sends_more_than_the_byte_limit_before_it_waits_is_cut() {
    let w = world();
    let count = SENT_BYTES / (LINE_BYTES / 2) + 1;

    let answer =
        run(&w, &format!("for (let i = 0; i < {count}; i++) call('hours.now', {{ text: 'x'.repeat({}) }}); await new Promise(() => {{}})", LINE_BYTES / 2))
            .await;

    assert!(count < CALLS);
    assert!(cut(&answer).contains("sent more than"), "{answer:?}");
    assert!(w.api.calls().is_empty());
}

#[tokio::test]
async fn recursion_without_end_throws_a_range_error_instead_of_overflowing_its_thread() {
    let w = world();

    let answer = run(&w, "const f = (n) => f(n + 1) + 1; return f(0)").await;

    assert!(matches!(&answer, IsolateAnswer::Threw(why) if why.contains("stack")), "{answer:?}");
}

/// Code that never yields holds its own thread, not the daemon's: another run finishes beside it
/// on one worker, and dropping it ends its engine, whose clock it then lets go.
#[tokio::test]
async fn a_run_whose_code_never_yields_holds_no_worker_and_ends_when_dropped() {
    let fake = FakeWorld::new();
    let clock = Arc::new(fake.clock.clone());
    let world = tend_sdk::World { clock: clock.clone(), ..fake.world.clone() };
    let w = World { isolate: Isolate::new(world, roster()), fake, api: Arc::new(Recorded::default()) };
    let held = Arc::strong_count(&clock);
    let mut spinning = Box::pin(run(&w, "phase('spin'); for (;;) {}"));
    assert!(poll!(spinning.as_mut()).is_pending());

    assert_eq!(run(&w, "return 1").await, IsolateAnswer::Returned(json!(1)));
    drop(spinning);

    while Arc::strong_count(&clock) > held {
        std::thread::yield_now();
    }
}

/// Polls `running` until the code's first call reached the api.
async fn until_called(running: &mut std::pin::Pin<Box<impl std::future::Future<Output = IsolateAnswer>>>, api: &Recorded) {
    while api.calls().is_empty() {
        assert!(poll!(running.as_mut()).is_pending());
        tokio::task::yield_now().await;
    }
}

#[tokio::test]
async fn dropping_a_run_while_a_step_waits_drops_its_engine() {
    let w = world();
    let (_answer_step, held) = oneshot::channel();
    *w.api.held.lock().unwrap() = Some(held);
    let mut running = Box::pin(run(&w, "return await agent({ scarf: 'builder', brief: 'write it' })"));
    until_called(&mut running, &w.api).await;
    assert_eq!(w.api.calls(), ["agent 1 builder write it"]);

    drop(running);

    assert_eq!(run(&w, "return 2").await, IsolateAnswer::Returned(json!(2)), "the next run starts fresh");
}

/// Code that reaches for the host finds nothing: no process, module loader, Bun, network, console,
/// timers or clock, and the global behind `Function` is the same bare global. All it holds beyond
/// the language's own intrinsics is nothing, so it acts only through calls `IsolateApi` sees.
// traces: D30 keep "The engine is the boundary"
#[tokio::test]
async fn code_that_reaches_for_the_host_finds_nothing_and_acts_only_through_isolate_api() {
    let w = world();
    let script = r#"
        const names = ["process", "require", "Bun", "Deno", "fetch", "XMLHttpRequest", "WebSocket", "console", "setTimeout", "setInterval", "Date", "performance", "os", "std", "scriptArgs", "print", "WebAssembly", "importScripts"];
        const reached = names.filter((name) => typeof globalThis[name] !== "undefined");
        const outer = globalThis.constructor.constructor("return this")();
        const viaFunction = Function("return this")();
        let imported;
        try { await import("fs"); imported = "loaded" } catch (e) { imported = "refused" }
        const globals = Object.getOwnPropertyNames(outer).sort();
        await call("hours.now", {});
        return { reached, same: outer === globalThis && viaFunction === globalThis, imported, globals };
    "#;

    let answer = run(&w, script).await;

    let IsolateAnswer::Returned(value) = answer else { panic!("the script returned, got {answer:?}") };
    assert_eq!(value["reached"], json!([]), "no host binding is in reach");
    assert_eq!(value["same"], json!(true), "the global behind Function is the run's own");
    assert_eq!(value["imported"], json!("refused"), "there is no module loader");
    let globals: Vec<&str> = value["globals"].as_array().unwrap().iter().map(|name| name.as_str().unwrap()).collect();
    let standard = [
        "AggregateError",
        "Array",
        "ArrayBuffer",
        "AsyncDisposableStack",
        "Atomics",
        "BigInt",
        "BigInt64Array",
        "BigUint64Array",
        "Boolean",
        "DataView",
        "DisposableStack",
        "Error",
        "EvalError",
        "FinalizationRegistry",
        "Float16Array",
        "Float32Array",
        "Float64Array",
        "Function",
        "Infinity",
        "Int16Array",
        "Int32Array",
        "Int8Array",
        "InternalError",
        "Iterator",
        "JSON",
        "Map",
        "Math",
        "NaN",
        "Number",
        "Object",
        "Promise",
        "Proxy",
        "RangeError",
        "queueMicrotask",
        "ReferenceError",
        "Reflect",
        "RegExp",
        "Set",
        "SharedArrayBuffer",
        "String",
        "SuppressedError",
        "Symbol",
        "SyntaxError",
        "TypeError",
        "URIError",
        "Uint16Array",
        "Uint32Array",
        "Uint8Array",
        "Uint8ClampedArray",
        "WeakMap",
        "WeakRef",
        "WeakSet",
        "decodeURI",
        "decodeURIComponent",
        "encodeURI",
        "encodeURIComponent",
        "escape",
        "eval",
        "globalThis",
        "isFinite",
        "isNaN",
        "parseFloat",
        "parseInt",
        "undefined",
        "unescape",
    ];
    let unknown: Vec<&&str> = globals.iter().filter(|name| !standard.contains(name)).collect();
    assert!(unknown.is_empty(), "every global is the language's own: {unknown:?}");
    assert_eq!(w.api.calls(), [r#"call hours.now {}"#], "the only act is a call IsolateApi saw");
}
