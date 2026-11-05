//! K10's edges into the SDK (C5): what the runtime (D3), the registry (D4), admission (D19)
//! and the gate (D28) need from it, written from the C5 card and K1's ledger alone.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::future::BoxFuture;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeChecker, FakeRoster, Garden};
use tend_sdk::world::RefName;
use tend_sdk::*;

fn tool_id(s: &str) -> ToolId {
    ToolId::parse(s).unwrap()
}

fn scarf_id(s: &str) -> ScarfId {
    ScarfId::parse(s).unwrap()
}

fn rt() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap()
}

fn done(field: &str, value: Value) -> Answer {
    Answer::Done(Done::new(field, value))
}

/// A tool written against the card's `Tool` trait, as every tools/* crate writes one.
struct Counter {
    id: ToolId,
}

impl Tool for Counter {
    fn id(&self) -> ToolId {
        self.id.clone()
    }
    fn input(&self) -> Schema {
        Schema(json!({ "type": "object" }))
    }
    fn call<'a>(&'a self, cx: &'a Cx, _input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let seen = cx.store().get("count").and_then(|v| v.as_u64()).unwrap_or(0) + 1;
            cx.store().put("count", json!(seen)).unwrap();
            done("count", json!(seen))
        }
        .boxed()
    }
}

/// A tool that never answers: only the deadline ends its call.
struct Hangs;

impl Tool for Hangs {
    fn id(&self) -> ToolId {
        tool_id("hangs")
    }
    fn input(&self) -> Schema {
        Schema(json!({ "type": "object" }))
    }
    fn call<'a>(&'a self, _cx: &'a Cx, _input: Value) -> BoxFuture<'a, Answer> {
        futures::future::pending().boxed()
    }
}

fn scarf(id: &str, tools: &[&str], rules: Vec<Arc<dyn Rule>>) -> Scarf {
    Scarf {
        id: scarf_id(id),
        code_only: false,
        tools: tools.iter().map(|t| tool_id(t)).collect(),
        rules,
        skills: vec![],
        settings: vec![],
        secrets: vec![],
        template: TemplateId::parse("plain").unwrap(),
        helpers: Vec::new(),
    }
}

fn toolset(tools: Vec<Arc<dyn Tool>>) -> Toolset {
    Toolset { id: "edge".parse().unwrap(), tools, settings: vec![], secrets: vec![] }
}

// D3 calls every tool through `run_tool`: a call past the deadline, by the world's clock, is
// refused `Unreachable` instead of blocking the agent past its MCP timeout (KI-11).
#[test]
fn a_tool_that_never_answers_is_refused_unreachable_at_the_deadline() {
    rt().block_on(async {
        let garden = Garden::new(vec![toolset(vec![Arc::new(Hangs)])], vec![scarf("waits", &["hangs"], vec![])]);
        let cx = garden.wear(&scarf_id("waits")).unwrap();
        let clock = &garden.world().clock;
        let call = run_tool(&Hangs, &cx, json!({}));
        let advance = async {
            tokio::task::yield_now().await;
            clock.advance(TOOL_DEADLINE);
        };
        let (answer, ()) = tokio::join!(call, advance);
        match answer {
            Answer::Refused(refusal) => assert_eq!(refusal.kind, RefusalKind::Unreachable),
            other => panic!("expected a refusal, got {other:?}"),
        }
    });
}

#[test]
fn a_tool_that_answers_before_the_deadline_is_not_refused() {
    rt().block_on(async {
        let counter = Counter { id: tool_id("counter") };
        let garden = Garden::new(vec![toolset(vec![Arc::new(Counter { id: tool_id("counter") })])], vec![scarf("counts", &["counter"], vec![])]);
        let cx = garden.wear(&scarf_id("counts")).unwrap();
        let answer = run_tool(&counter, &cx, json!({})).await;
        assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    });
}

#[test]
fn the_tool_deadline_is_sixty_seconds() {
    assert_eq!(TOOL_DEADLINE, Duration::from_secs(60));
}

// A toolset's store is shared by every scarf that picks one of its tools (one budget, one pool),
// so D3's real Cx and the fake must scope `store()` to the tool's toolset, not to the scarf (KI-B).
#[test]
fn every_scarf_that_picks_a_tool_shares_its_store() {
    rt().block_on(async {
        let garden = Garden::new(
            vec![toolset(vec![Arc::new(Counter { id: tool_id("counter") })])],
            vec![scarf("first", &["counter"], vec![]), scarf("second", &["counter"], vec![])],
        );
        let first = garden.wear(&scarf_id("first")).unwrap();
        let second = garden.wear(&scarf_id("second")).unwrap();
        assert_eq!(first.call(&tool_id("counter"), json!({})).await, done("count", json!(1)));
        assert_eq!(second.call(&tool_id("counter"), json!({})).await, done("count", json!(2)));
    });
}

/// A rule that keeps a clone of its run's Cx after the run ends, the way a scarf could try to
/// detach work.
struct Detaches {
    kept: Arc<Mutex<Option<Cx>>>,
}

impl Rule for Detaches {
    fn id(&self) -> RuleId {
        RuleId::parse("detaches").unwrap()
    }
    fn wakes_on(&self) -> &[EventKind] {
        &[EventKind::Tick]
    }
    fn run<'a>(&'a self, cx: &'a Cx, _event: Event) -> BoxFuture<'a, Outcome> {
        async move {
            cx.store().put("during", json!(true)).unwrap();
            *self.kept.lock().unwrap() = Some(cx.clone());
            Outcome::Settled
        }
        .boxed()
    }
}

// Cancellation is structural (KI-7): once a run has ended its store refuses writes, so work a
// rule detached writes nothing after. D3 hands each run its store; the store owns the refusal.
#[test]
fn a_store_refuses_writes_once_its_run_has_ended() {
    rt().block_on(async {
        let kept = Arc::new(Mutex::new(None));
        let rule: Arc<dyn Rule> = Arc::new(Detaches { kept: kept.clone() });
        let garden = Garden::new(vec![], vec![scarf("holder", &[], vec![rule])]);
        let cx = garden.wear(&scarf_id("holder")).unwrap();
        garden.emit(&cx, Event::Tick { at: tend_sdk::world::FakeWorld::START }).await;
        let detached = kept.lock().unwrap().take().expect("the rule ran");
        assert_eq!(detached.store().put("after", json!(true)), Err(StoreFault::Closed));
    });
}

// KI-7 is "writes nothing after", and a push, a start or a draw is a write as much as a store's
// put. The Cx a run detached must be refused by every verb once its run has ended, so the
// runtime (D3) can keep that rule without every Host re-deriving which run a Cx belongs to.
#[test]
fn a_context_kept_past_its_run_pushes_and_starts_nothing() {
    rt().block_on(async {
        let kept = Arc::new(Mutex::new(None));
        let rule: Arc<dyn Rule> = Arc::new(Detaches { kept: kept.clone() });
        let garden = Garden::new(vec![], vec![scarf("holder", &[], vec![rule])]);
        let cx = garden.wear(&scarf_id("holder")).unwrap();
        garden.emit(&cx, Event::Tick { at: tend_sdk::world::FakeWorld::START }).await;
        let detached = kept.lock().unwrap().take().expect("the rule ran");

        let push = Push { to: RefName::parse("refs/heads/topic").unwrap(), lease: None };
        let pushed = detached.push(push).await;
        let started = detached.start(&scarf_id("holder"), Brief::new("carry on")).await;

        assert!(matches!(pushed, Answer::Refused(_)), "a detached push answered {pushed:?}");
        assert!(matches!(started, Answer::Refused(_)), "a detached start answered {started:?}");
        assert!(garden.record().pushes.is_empty());
        assert!(garden.record().starts.is_empty());
    });
}

// The C5 card's Test bullet, on the edge D3 shares: a brief that names a tool the receiving
// scarf does not pick is refused, never delivered (devbox reports 24, 42, 45).
#[test]
fn a_start_whose_brief_names_a_tool_the_receiver_does_not_pick_is_refused() {
    rt().block_on(async {
        let garden = Garden::new(
            vec![toolset(vec![Arc::new(Counter { id: tool_id("counter") }), Arc::new(Hangs)])],
            vec![scarf("sender", &["counter"], vec![]), scarf("worker", &["hangs"], vec![])],
        );
        let sender = garden.wear(&scarf_id("sender")).unwrap();
        let answer = sender.start(&scarf_id("worker"), Brief::new("use `counter` to count")).await;
        assert!(matches!(answer, Answer::Refused(_)), "{answer:?}");
        assert!(garden.record().starts.is_empty());
    });
}

#[test]
fn a_start_whose_brief_names_only_picked_tools_is_recorded() {
    rt().block_on(async {
        let garden = Garden::new(
            vec![toolset(vec![Arc::new(Counter { id: tool_id("counter") })])],
            vec![scarf("sender", &[], vec![]), scarf("worker", &["counter"], vec![])],
        );
        let sender = garden.wear(&scarf_id("sender")).unwrap();
        let answer = sender.start(&scarf_id("worker"), Brief::new("use `counter` to count")).await;
        assert!(!matches!(answer, Answer::Refused(_)), "{answer:?}");
        assert_eq!(garden.record().starts.len(), 1);
    });
}

// D3's real Cx sends a push to the Repo port; the fake records it, so a tool's test sees it.
#[test]
fn a_push_through_the_context_is_recorded() {
    rt().block_on(async {
        let garden = Garden::new(vec![], vec![scarf("pusher", &[], vec![])]);
        let cx = garden.wear(&scarf_id("pusher")).unwrap();
        let push = Push { to: RefName::parse("refs/heads/topic").unwrap(), lease: None };
        let _ = cx.push(push.clone()).await;
        assert_eq!(garden.record().pushes.into_iter().map(|(_, p)| p).collect::<Vec<_>>(), vec![push]);
    });
}

// D4 fills ScarfBook over the toolsets and scarves it compiled; D19 reads it as `&dyn ScarfBook`,
// and lists each tool a scarf picks with the input the book gives it.
struct Book(Vec<Scarf>, Vec<Arc<dyn Tool>>);

impl ScarfBook for Book {
    fn scarf(&self, s: &ScarfId) -> Option<&Scarf> {
        self.0.iter().find(|scarf| &scarf.id == s)
    }

    fn scarves(&self) -> Vec<&ScarfId> {
        let mut ids: Vec<&ScarfId> = self.0.iter().map(|scarf| &scarf.id).collect();
        ids.sort();
        ids
    }

    fn input(&self, t: &ToolId) -> Option<Schema> {
        self.1.iter().find(|tool| &tool.id() == t).map(|tool| tool.input())
    }
}

#[test]
fn a_registry_outside_the_sdk_can_fill_the_scarf_book() {
    let book = Book(vec![scarf("sender", &["counter"], vec![])], vec![Arc::new(Counter { id: tool_id("counter") })]);
    let dynamic: &dyn ScarfBook = &book;
    assert_eq!(dynamic.scarf(&scarf_id("sender")).map(|s| s.tools.clone()), Some(vec![tool_id("counter")]));
    assert!(dynamic.scarf(&scarf_id("nobody")).is_none());
    assert_eq!(dynamic.input(&tool_id("counter")), Some(Schema(json!({ "type": "object" }))));
    assert!(dynamic.input(&tool_id("nobody")).is_none());
}

// D3, D19 and D28 hand each other these ports as trait objects across threads; R2 composes them.
#[test]
fn the_shared_ports_are_thread_safe_trait_objects() {
    fn shared<T: ?Sized + Send + Sync>() {}
    shared::<dyn Admit>();
    shared::<dyn Judge>();
    shared::<dyn Checker>();
    shared::<dyn McpTools>();
    shared::<dyn SessionLookup>();
    shared::<dyn ScarfBook>();
    shared::<dyn Tool>();
    shared::<dyn Rule>();
}

// D28's gate reads sessions from `watch::Receiver<Arc<Roster>>`; D19 reads one `&Roster`. Both
// test against FakeRoster: a roster a test writes, seen by every watcher.
#[test]
fn every_watcher_sees_the_roster_a_test_writes() {
    let fake = FakeRoster::new(vec![]);
    let gate_side: tokio::sync::watch::Receiver<Arc<Roster>> = fake.watch();
    let other = fake.watch();
    fake.put(entry("session-1", "sender"));
    assert!(gate_side.has_changed().unwrap());
    assert!(other.has_changed().unwrap());
    assert_eq!(gate_side.borrow().find(&SessionRef::new("session-1")).map(|e| e.scarf.clone()), Some(scarf_id("sender")));
}

fn entry(id: &str, scarf: &str) -> RosterEntry {
    RosterEntry {
        id: SessionId::parse(id).unwrap(),
        callsign: format!("{id}-sign"),
        scarf: scarf_id(scarf),
        garden: GardenId::parse("garden").unwrap(),
        host: MachineId::parse("mac").unwrap(),
        worktree: None,
        state: WorkState::Idle,
        parent: None,
    }
}

fn gated_call() -> GatedCall {
    GatedCall {
        check: CheckId::parse("check-1").unwrap(),
        caller: Caller { who: Hand::Session(SessionId::parse("session-1").unwrap()), scarf: scarf_id("sender"), garden: GardenId::parse("garden").unwrap() },
        gated: Gated::Tool { tool: tool_id("counter"), input: json!({}) },
        at: tend_sdk::world::FakeWorld::START,
    }
}

// The gate waits on the checker; a checker that never answers is how its 45 s wait and fail
// closed are tested, and one that answers is how a verdict is.
#[test]
fn a_silent_checker_never_answers() {
    let checker: Arc<dyn Checker> = Arc::new(FakeChecker::silent());
    let mut check = checker.check(gated_call());
    assert!((&mut check).now_or_never().is_none());
}

#[test]
fn an_answering_checker_answers_its_verdict_and_records_the_call() {
    let fake = Arc::new(FakeChecker::answering(Verdict::Allow { reason: "it only reads".to_owned(), by: Hand::Person, words: None }));
    let checker: Arc<dyn Checker> = fake.clone();
    let call = gated_call();
    let verdict = checker.check(call.clone()).now_or_never().expect("answers at once");
    assert_eq!(verdict, Verdict::Allow { reason: "it only reads".to_owned(), by: Hand::Person, words: None });
    assert_eq!(fake.asked(), vec![call]);
}

// A parked rule is not a failure (KI-15): Outcome keeps the three apart for the runtime.
#[test]
fn outcome_tells_settled_parked_and_failed_apart() {
    fn kind(o: &Outcome) -> &'static str {
        match o {
            Outcome::Settled => "settled",
            Outcome::Parked(_) => "parked",
            Outcome::Failed(_) => "failed",
            Outcome::Crashed(_) => "crashed",
        }
    }
    assert_eq!(kind(&Outcome::Settled), "settled");
}
