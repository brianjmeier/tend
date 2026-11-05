//! Saved code as an agent reaches it: the code toolset in a fake garden, each program run in the
//! embedded engine, calling the garden's real tools as the session that saved it, and the shelves
//! in D1 on the garden's in-memory files.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::Path;
use std::sync::Arc;

use futures::FutureExt;
use futures::channel::oneshot;
use serde_json::{Value, json};
use tend_isolate::Isolate;
use tend_isolate::saved::{self, Late, Saved};
use tend_sdk::testing::{FakeLookup, Garden, input, input_mismatches, no_input};
use tend_sdk::wire::closest;
use tend_sdk::{
    Answer, BoxFuture, Cx, Done, GardenId, Hand, MachineId, RefusalKind, RosterEntry, Scarf, ScarfId, Schema, SessionId, TemplateId, Tool, ToolId, Toolset,
    WorkState,
};
use tend_state::Writer;
use tend_wire::r#gen::types::{CodeGetInput, CodeRemoveInput, CodeRunInput, CodeSaveInput};

const SAY: ToolId = ToolId::from_static("echo.say");
const HANG: ToolId = ToolId::from_static("echo.hang");
const UNPICKED: ToolId = ToolId::from_static("echo.unpicked");
const BLOCKED: ToolId = ToolId::from_static("echo.blocked");
const BLOCK: &str = "PERMISSION_BLOCK\n5 refusals this turn (limit 5). This turn is stopped.";

/// Refused as the gate refuses the call that reaches its limit: Tend stops the session's turn,
/// then the call answers the block.
struct Blocks(Arc<std::sync::OnceLock<Arc<Saved>>>);

impl Tool for Blocks {
    fn id(&self) -> ToolId {
        BLOCKED
    }

    fn input(&self) -> Schema {
        Schema(json!({ "type": "object" }))
    }

    fn call<'a>(&'a self, _cx: &'a Cx, _input: Value) -> BoxFuture<'a, Answer> {
        if let Some(saved) = self.0.get() {
            saved.turn_stopped(&mira());
        }
        futures::future::ready(Answer::Refused(tend_sdk::Refusal { kind: RefusalKind::Denied, why: BLOCK.to_owned() })).boxed()
    }
}

/// Answers with what it was sent; `echo.hang` never answers.
struct Echo(ToolId);

impl Tool for Echo {
    fn id(&self) -> ToolId {
        self.0.clone()
    }

    fn input(&self) -> Schema {
        Schema(json!({ "type": "object" }))
    }

    fn call<'a>(&'a self, _cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        match self.0 == HANG {
            true => futures::future::pending().boxed(),
            false => futures::future::ready(Answer::Done(Done::new("said", input))).boxed(),
        }
    }
}

fn mira() -> SessionId {
    SessionId::parse("s-mira").unwrap()
}

fn worker() -> ScarfId {
    ScarfId::parse("worker").unwrap()
}

struct Bench {
    garden: Garden,
    saved: Arc<Saved>,
    cx: Cx,
}

impl Bench {
    async fn new() -> Bench {
        let late = Arc::new(Late::default());
        let stops = Arc::new(std::sync::OnceLock::new());
        let mut tools = [SAY, HANG, UNPICKED].map(|id| Arc::new(Echo(id)) as Arc<dyn Tool>).to_vec();
        tools.push(Arc::new(Blocks(stops.clone())));
        let echo = Toolset { id: "echo".parse().unwrap(), tools, settings: Vec::new(), secrets: Vec::new() };
        let scarf = Scarf {
            id: worker(),
            code_only: false,
            tools: [SAY, HANG, BLOCKED].into_iter().chain(saved::TOOLS).collect(),
            rules: Vec::new(),
            skills: Vec::new(),
            settings: Vec::new(),
            secrets: Vec::new(),
            template: TemplateId::from_static("agent"),
            helpers: Vec::new(),
        };
        let garden = Garden::new(vec![saved::toolset(late.clone()), echo], vec![scarf]);
        garden.roster().put(RosterEntry {
            id: mira(),
            callsign: "mira".to_owned(),
            scarf: worker(),
            garden: GardenId::parse("garden").unwrap(),
            host: MachineId::parse("mac").unwrap(),
            worktree: None,
            state: WorkState::Idle,
            parent: None,
        });
        let world = garden.world().world.clone();
        let isolate = Arc::new(Isolate::new(world.clone(), Arc::new(FakeLookup::new(garden.roster().clone()))));
        let (writer, _) = Writer::open(Path::new("/data/state"), &world).await.unwrap();
        let saved = Arc::new(Saved::new(isolate, Arc::new(writer)));
        late.serve(saved.clone());
        let _ = stops.set(saved.clone());
        let cx = garden.wear_as(&worker(), Hand::Session(mira())).unwrap();
        Bench { garden, saved, cx }
    }

    async fn call(&self, tool: &str, input: Value) -> Answer {
        self.cx.call(&ToolId::parse(tool).unwrap(), input).await
    }

    async fn save(&self, name: &str, kind: &str, source: &str) -> Answer {
        self.call("code.save", json!({ "name": name, "kind": kind, "source": source })).await
    }
}

fn fields(answer: Answer) -> Value {
    match answer {
        Answer::Done(done) => Value::Object(done.fields().clone()),
        other => panic!("expected done, got {other:?}"),
    }
}

fn why(answer: Answer) -> (RefusalKind, String) {
    match answer {
        Answer::Refused(refusal) => (refusal.kind, refusal.why),
        other => panic!("expected a refusal, got {other:?}"),
    }
}

#[test]
fn every_code_tools_schema_declares_the_input_its_call_decodes() {
    let inputs = [
        ("code.save", input::<CodeSaveInput>()),
        ("code.list", no_input()),
        ("code.get", input::<CodeGetInput>()),
        ("code.remove", input::<CodeRemoveInput>()),
        ("code.run", input::<CodeRunInput>()),
    ];

    assert_eq!(input_mismatches(&saved::toolset(Arc::new(Late::default())), &inputs), Vec::<String>::new());
}

// traces: D30 test "A saved program run with args calls a Tend tool by its id"
#[tokio::test]
async fn a_saved_program_runs_its_calls_as_the_session_and_answers_its_result_and_log() {
    let bench = Bench::new().await;
    let source = r#"async (tools, args) => {
        const plain = await tools.echo_say({ n: args.n });
        const mcp = await tools.mcp__tend_8a8b0e95__echo_say({ n: args.n + 1 });
        const named = await tool("echo.say", { n: args.n + 2 });
        return [plain.result.said.n, mcp.result.said.n, named.text];
    }"#;

    let entry = fields(bench.save("count-up", "program", source).await);
    let ran = fields(bench.call("code.run", json!({ "name": "count-up", "args": { "n": 1 } })).await);

    assert_eq!((entry["revision"].clone(), entry["savedBy"].clone()), (json!(1), json!({ "session": "s-mira", "callsign": "mira" })));
    assert_eq!(ran["result"], json!([1, 2, r#"{"said":{"n":3}}"#]));
    assert_eq!(ran["log"], json!(vec![json!({ "tool": "echo.say", "isError": false }); 3]));
    let listed = fields(bench.call("code.list", json!({})).await);
    assert_eq!(listed["code"][0]["runs"]["count"], json!(1));
    assert_eq!(listed["code"][0]["runs"]["recent"][0]["ok"], json!(true));
    assert!(listed["code"][0].get("source").is_none(), "{listed}");
}

// traces: D30 keep "A saved program's every call is the saving session's own"
#[tokio::test]
async fn a_call_the_session_could_not_make_comes_back_as_an_error_and_the_program_goes_on() {
    let bench = Bench::new().await;
    let source = r#"async (tools) => {
        const refused = await tools.echo_unpicked({});
        const run = await tools.code_run({ name: "again" });
        const unknown = await tool("not a tool", {});
        return { refused: [refused.isError, refused.text], run: run.isError, unknown: unknown.isError };
    }"#;
    bench.save("again", "program", source).await;

    let ran = fields(bench.call("code.run", json!({ "name": "again" })).await);

    assert_eq!(ran["result"], json!({ "refused": [true, "worker does not pick echo.unpicked"], "run": true, "unknown": true }));
    assert_eq!(
        ran["log"],
        json!([
            { "tool": "echo.unpicked", "isError": true },
            { "tool": "(not a Tend tool)", "isError": true },
        ])
    );
}

#[tokio::test]
async fn saving_a_name_again_bumps_its_revision_keeps_its_kind_and_only_a_program_runs() {
    let bench = Bench::new().await;
    bench.save("page", "render", "async () => 1").await;

    let again = fields(bench.save("page", "render", "async () => 2").await);
    let other_kind = why(bench.save("page", "program", "async () => 3").await);
    let ran = why(bench.call("code.run", json!({ "name": "page" })).await);
    let got = fields(bench.call("code.get", json!({ "name": "page" })).await);

    assert_eq!(again["revision"], json!(2));
    assert_eq!(other_kind.0, RefusalKind::Invalid);
    assert!(other_kind.1.contains("keeps its kind"), "{}", other_kind.1);
    assert_eq!(ran, (RefusalKind::Invalid, "\"page\" is a render; only a program runs".to_owned()));
    assert_eq!(got["source"], json!("async () => 2"));
}

#[tokio::test]
async fn a_name_outside_the_grammar_and_a_missing_name_are_refused_saying_so() {
    let bench = Bench::new().await;
    bench.save("todo-page", "program", "async () => 1").await;

    let badly = why(bench.save("Todo Page", "program", "async () => 1").await);
    let missing = why(bench.call("code.get", json!({ "name": "todo-pag" })).await);
    let removed = fields(bench.call("code.remove", json!({ "name": "todo-page" })).await);
    let gone = why(bench.call("code.run", json!({ "name": "todo-page" })).await);

    assert_eq!(badly.0, RefusalKind::Invalid);
    assert_eq!(missing.0, RefusalKind::Unknown { closest: closest("todo-pag", ["todo-page"]) });
    assert_eq!(removed, json!({ "removed": "todo-page" }));
    assert_eq!(gone.0, RefusalKind::Unknown { closest: Vec::new() });
    assert!(bench.saved.held(&mira()).is_empty());
}

#[tokio::test]
async fn a_program_that_throws_is_refused_and_the_failure_is_noted_on_its_ledger() {
    let bench = Bench::new().await;
    bench.save("boom", "program", "async () => { throw new Error('no page\\nsecond line') }").await;

    let refused = why(bench.call("code.run", json!({ "name": "boom" })).await);
    let held = bench.saved.held(&mira());

    assert_eq!(refused, (RefusalKind::Invalid, "the saved program \"boom\" threw: no page\nsecond line".to_owned()));
    let recent = &held[0].runs.as_ref().unwrap().recent[0];
    assert_eq!((recent.ok, recent.error.as_deref()), (false, Some("the saved program \"boom\" threw: no page")));
    assert_eq!(held[0].source, "async () => { throw new Error('no page\\nsecond line') }");
}

// traces: D30 keep "A refusal that stops the session's turn cuts the session's running `code.run`"
#[tokio::test]
async fn a_refusal_that_stops_the_turn_cuts_the_running_program_which_answers_the_block() {
    let bench = Bench::new().await;
    bench.save("blocked", "program", "async (tools) => { await tools.echo_blocked({}); return (await tools.echo_hang({})).result }").await;
    bench.save("refused", "program", "async (tools) => { await tools.echo_unpicked({}); return 1 }").await;

    let cut = bench.call("code.run", json!({ "name": "blocked" })).await;
    let carried_on = bench.call("code.run", json!({ "name": "refused" })).await;

    assert_eq!(why(cut), (RefusalKind::Denied, BLOCK.to_owned()), "the program ran on past the block, or answered other words");
    assert_eq!(fields(carried_on)["result"], json!(1), "a refusal that stops no turn lets the program go on");
    assert_eq!(
        bench.saved.held(&mira()).iter().find(|code| code.name == "blocked").and_then(|code| code.runs.as_ref()).map(|runs| runs.recent[0].ok),
        Some(false)
    );
}

// traces: D30 test "A second run while one runs is refused"
#[tokio::test]
async fn a_session_runs_one_program_at_a_time_and_a_run_past_a_minute_is_cut() {
    let bench = Bench::new().await;
    bench.save("waits", "program", "async (tools) => (await tools.echo_hang({})).result").await;
    let (started, waiting) = oneshot::channel();
    let first = async {
        let answer = bench.call("code.run", json!({ "name": "waits" }));
        let _ = started.send(());
        answer.await
    };
    let second = async {
        waiting.await.unwrap();
        while bench.garden.world().clock.sleeping() == 0 {
            tokio::task::yield_now().await;
        }
        let busy = bench.call("code.run", json!({ "name": "waits" })).await;
        bench.garden.world().clock.advance(saved::RUN_WITHIN);
        busy
    };

    let (cut, busy) = futures::join!(first, second);

    assert_eq!(why(busy), (RefusalKind::Invalid, "your session is already running a saved program; run the next when it answers".to_owned()));
    assert_eq!(why(cut), (RefusalKind::Invalid, "the saved program \"waits\" was stopped: it ran past 55 s".to_owned()));
    assert_eq!(bench.saved.held(&mira())[0].runs.as_ref().map(|runs| runs.recent[0].ok), Some(false), "the cut run is noted");
}

#[tokio::test]
async fn only_a_session_reaches_saved_code() {
    let bench = Bench::new().await;
    let person = bench.garden.wear_as(&worker(), Hand::Person).unwrap();

    let refused = person.call(&ToolId::from_static("code.list"), json!({})).await;

    assert_eq!(why(refused).0, RefusalKind::Denied);
}

#[tokio::test]
async fn saved_code_goes_with_its_sessions_archive() {
    let bench = Bench::new().await;
    bench.save("page", "program", "async () => 1").await;

    bench.saved.forget(&[mira()]).await;

    assert!(bench.saved.held(&mira()).is_empty());
}
