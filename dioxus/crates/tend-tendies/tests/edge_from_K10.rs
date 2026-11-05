//! K10's edges into D24: what the Tendies take from D3's runtime (every rule run goes through
//! `Runtime::emit`, under the Tendy's own hand, with admission, the gate, deadlines, panics and the
//! shutdown as D3 ends them) and from D4's registry (the scarves a Tendy may wear).
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::task::Poll;
use std::time::Duration;

use futures::FutureExt;
use futures::future::{pending, poll_fn};
use serde_json::{Value, json};
use tend_registry::Registry;
use tend_repo::FakeRepo;
use tend_runtime::{Ports, RUN_DEADLINE, RuleTable, Runtime, ToolTable};
use tend_sdk::testing::{FakeAdmit, FakeJudge, FakeLookup, FakeRoster, FakeVerbs, FakeWords, FakeWorld, fixture};
use tend_sdk::wire::{ActionId, GardenId, ScarfId, TendyId, TendyState};
use tend_sdk::{Answer, Caller, Condition, Cx, Done, Event, EventKind, Hand, MachineId, Outcome, Refusal, RefusalKind, Rule, Scarf, Tool, Verdict, Waits};
use tend_state::Writer;
use tend_tendies::{Cursor, LogKind, Parts, Tendies};

fn mac() -> MachineId {
    MachineId::parse("mac").unwrap()
}

fn home() -> GardenId {
    GardenId::parse("home").unwrap()
}

fn scarf_id(name: &str) -> ScarfId {
    ScarfId::parse(name).unwrap()
}

fn button(name: &str) -> ActionId {
    ActionId::parse(name).unwrap()
}

fn allow() -> Verdict {
    Verdict::Allow { reason: "it only reads".to_owned(), by: Hand::Person, words: None }
}

/// A code-only scarf picking `tools` and running `rules`.
fn code_scarf(name: &str, tools: &[&str], rules: Vec<Arc<dyn Rule>>) -> Scarf {
    Scarf { code_only: true, ..fixture::scarf(name, tools, rules) }
}

/// A rule on `Started` that counts its wearer's starts in its scarf's store, under `starts`, and
/// keeps the hand of each start under `hands`.
fn counts_starts() -> Arc<dyn Rule> {
    fixture::rule("count-starts", &[EventKind::Started], |cx, _| {
        async move {
            let hand = format!("{:?}", cx.caller().who);
            let counted = cx.store().update("starts", &mut |value| *value = Some(json!(value.as_ref().and_then(Value::as_u64).unwrap_or(0) + 1)));
            let kept = cx.store().update("hands", &mut |value| {
                let mut hands = value.as_ref().and_then(Value::as_array).cloned().unwrap_or_default();
                hands.push(json!(hand));
                *value = Some(Value::Array(hands));
            });
            match counted.and(kept) {
                Ok(()) => Outcome::Settled,
                Err(fault) => Outcome::Failed(Refusal { kind: RefusalKind::Unreachable, why: format!("{fault:?}") }),
            }
        }
        .boxed()
    })
}

/// A rule on `Pressed` that runs `then` with the context D3 hands it.
fn on_press<F>(then: F) -> Arc<dyn Rule>
where
    F: for<'a> Fn(&'a Cx) -> futures::future::BoxFuture<'a, Outcome> + Send + Sync + 'static,
{
    fixture::rule("on-press", &[EventKind::Pressed], move |cx, event| match event {
        Event::Pressed { by: Hand::Person, .. } => then(cx),
        other => async move { Outcome::Failed(Refusal { kind: RefusalKind::Invalid, why: format!("not pressed by the person: {other:?}") }) }.boxed(),
    })
}

fn wheel_comes_off() -> Outcome {
    panic!("the wheel came off")
}

fn tool_wheel_comes_off() -> Answer {
    panic!("the tool's wheel came off")
}

/// A tool that counts the calls that reached it and refuses each, naming the caller it ran as.
fn names_its_caller() -> (Arc<dyn Tool>, Arc<AtomicUsize>) {
    let reached = Arc::new(AtomicUsize::new(0));
    let counts = reached.clone();
    let tool = fixture::tool("probe.who", move |cx, _| {
        counts.fetch_add(1, Ordering::SeqCst);
        let Caller { who, scarf, garden } = cx.caller().clone();
        async move { Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: format!("{who:?} wearing {scarf} in {garden}") }) }.boxed()
    });
    (tool, reached)
}

/// A rule that calls `probe.who` and ends as its answer does.
fn calls_probe() -> Arc<dyn Rule> {
    on_press(|cx| async move { Outcome::from(cx.call(&"probe.who".parse().unwrap(), json!({})).await) }.boxed())
}

struct Bed {
    fake: FakeWorld,
    admit: Arc<FakeAdmit>,
    runtime: Runtime,
    tendies: Tendies,
}

/// The Tendies over D3's real runtime and D4's real registry, built from the same tools and
/// scarves, on a fake world, admitting every call but those `admit` is told to refuse and judging
/// each with `judge`.
async fn bed(tools: Vec<Arc<dyn Tool>>, scarves: Vec<Scarf>, judge: FakeJudge) -> Bed {
    let fake = FakeWorld::new();
    let admit = Arc::new(FakeAdmit::default());
    let roster = FakeRoster::new(Vec::new());
    let ports = Ports {
        admit: admit.clone(),
        judge: Arc::new(judge),
        sessions: Arc::new(FakeLookup::new(roster.clone())),
        repo: Arc::new(FakeRepo::default()),
        verbs: Arc::new(FakeVerbs::answering(Answer::Done(Done::new("acted", json!(true))))),
        words: Arc::new(FakeWords::new(roster.clone())),
    };
    let writer = Arc::new(Writer::open(Path::new("/data/state"), &fake.world).await.unwrap().0);
    let toolsets = || if tools.is_empty() { Vec::new() } else { vec![fixture::toolset(tools.clone())] };
    let runtime = Runtime::new(fake.world.clone(), ToolTable::new(toolsets()), RuleTable::new(scarves.clone(), None).unwrap(), ports, writer.clone());
    let book = Arc::new(Registry::new(toolsets(), scarves).unwrap());
    let tendies = Tendies::new(Parts {
        world: fake.world.clone(),
        writer,
        runtime: runtime.clone(),
        book,
        roster: roster.watch(),
        machine: mac(),
        every: Duration::from_secs(60),
        standing: Vec::new(),
        home: tend_sdk::GardenId::from_static("home"),
    });
    Bed { fake, admit, runtime, tendies }
}

impl Bed {
    async fn start(&self, scarf: &str) -> TendyId {
        self.tendies.start(&scarf_id(scarf), &tend_sdk::GardenId::from_static("home"), &mac()).await.unwrap()
    }

    /// What the scarf's store holds under `key`, as D3 keeps it.
    fn kept(&self, scarf: &str, key: &str) -> Option<Value> {
        let caller = Caller { who: Hand::Tend, scarf: scarf_id(scarf), garden: home() };
        self.runtime.cx(caller).store().get(key)
    }

    fn faults(&self, t: &TendyId) -> usize {
        self.tendies.log(t, Cursor(0)).iter().filter(|row| row.kind == LogKind::Fault).count()
    }
}

fn refusal(answer: &Answer) -> &Refusal {
    match answer {
        Answer::Refused(refusal) => refusal,
        other => panic!("expected a refusal, got {other:?}"),
    }
}

/// Lets every other future in a `join` run once.
async fn yield_now() {
    let mut yielded = false;
    poll_fn(|cx| {
        if yielded {
            Poll::Ready(())
        } else {
            yielded = true;
            cx.waker().wake_by_ref();
            Poll::Pending
        }
    })
    .await;
}

fn run<T>(test: impl Future<Output = T>) -> T {
    futures::executor::block_on(test)
}

#[test]
fn a_tendys_rule_calls_a_tool_as_the_tendy_start_named_wearing_its_scarf_in_home() {
    run(async {
        let (tool, reached) = names_its_caller();
        let bed = bed(vec![tool], vec![code_scarf("watcher", &["probe.who"], vec![calls_probe()])], FakeJudge::answering(allow())).await;
        let t = bed.start("watcher").await;

        let pressed = bed.tendies.press(&t, &button("look"), serde_json::Value::Null).await;

        assert_eq!(reached.load(Ordering::SeqCst), 1);
        assert_eq!(refusal(&pressed).why, format!("{:?} wearing watcher in home", Hand::Tendy(t)));
    });
}

#[test]
fn a_tendys_tool_call_the_gate_refuses_never_reaches_its_tool() {
    run(async {
        let (tool, reached) = names_its_caller();
        let refuse = Verdict::Refuse { reason: "not from a Tendy".to_owned(), by: Hand::Person };
        let bed = bed(vec![tool], vec![code_scarf("watcher", &["probe.who"], vec![calls_probe()])], FakeJudge::answering(refuse)).await;
        let t = bed.start("watcher").await;

        let pressed = bed.tendies.press(&t, &button("look"), serde_json::Value::Null).await;

        assert_eq!(refusal(&pressed).kind, RefusalKind::Denied);
        assert!(refusal(&pressed).why.contains("not from a Tendy"), "{pressed:?}");
        assert_eq!(reached.load(Ordering::SeqCst), 0);
    });
}

#[test]
fn a_tendys_tool_call_admission_refuses_never_reaches_its_tool() {
    run(async {
        let (tool, reached) = names_its_caller();
        let bed = bed(vec![tool], vec![code_scarf("watcher", &["probe.who"], vec![calls_probe()])], FakeJudge::answering(allow())).await;
        bed.admit.refuse("probe.who".parse().unwrap(), Refusal { kind: RefusalKind::Denied, why: "the scarf does not pick it".to_owned() });
        let t = bed.start("watcher").await;

        let pressed = bed.tendies.press(&t, &button("look"), serde_json::Value::Null).await;

        assert_eq!(refusal(&pressed), &Refusal { kind: RefusalKind::Denied, why: "the scarf does not pick it".to_owned() });
        assert_eq!(reached.load(Ordering::SeqCst), 0);
    });
}

#[test]
fn a_tendy_answers_its_start_once_its_rules_heard_started_as_its_own_hand() {
    run(async {
        let bed = bed(Vec::new(), vec![code_scarf("holder", &[], vec![counts_starts()])], FakeJudge::answering(allow())).await;

        let t = bed.start("holder").await;

        assert_eq!(bed.kept("holder", "starts"), Some(json!(1)));
        assert_eq!(bed.kept("holder", "hands"), Some(json!([format!("{:?}", Hand::Tendy(t))])));
    });
}

#[test]
fn a_rule_that_panics_restarts_its_tendy_once_as_the_same_hand_over_the_same_store_and_a_second_stops_it() {
    run(async {
        let crashes = on_press(|_| async { wheel_comes_off() }.boxed());
        let bed = bed(Vec::new(), vec![code_scarf("holder", &[], vec![counts_starts(), crashes])], FakeJudge::answering(allow())).await;
        let t = bed.start("holder").await;

        let first = bed.tendies.press(&t, &button("go"), serde_json::Value::Null).await;

        assert_eq!(refusal(&first).kind, RefusalKind::Unreachable);
        assert!(refusal(&first).why.contains("the wheel came off"), "{first:?}");
        assert_eq!(bed.kept("holder", "starts"), Some(json!(2)));
        let hand = format!("{:?}", Hand::Tendy(t.clone()));
        assert_eq!(bed.kept("holder", "hands"), Some(json!([hand, hand])));
        assert!(!matches!(bed.tendies.state(&t), Some(TendyState::Stopped { .. })), "{:?}", bed.tendies.state(&t));
        assert_eq!(bed.faults(&t), 1);

        let second = bed.tendies.press(&t, &button("go"), serde_json::Value::Null).await;

        assert_eq!(refusal(&second).kind, RefusalKind::Unreachable);
        assert!(matches!(bed.tendies.state(&t), Some(TendyState::Stopped { .. })), "{:?}", bed.tendies.state(&t));
        assert_eq!(bed.kept("holder", "starts"), Some(json!(2)));
        assert_eq!(bed.faults(&t), 2);
        assert_eq!(refusal(&bed.tendies.press(&t, &button("go"), serde_json::Value::Null).await).kind, RefusalKind::Gone);
    });
}

#[test]
fn a_rule_that_hands_on_a_real_tools_panic_fails_and_never_restarts_its_tendy() {
    run(async {
        let tool = fixture::tool("probe.boom", |_, _| async { tool_wheel_comes_off() }.boxed());
        let hands_on = on_press(|cx| async move { Outcome::from(cx.call(&"probe.boom".parse().unwrap(), json!({})).await) }.boxed());
        let bed = bed(vec![tool], vec![code_scarf("holder", &["probe.boom"], vec![counts_starts(), hands_on])], FakeJudge::answering(allow())).await;
        let t = bed.start("holder").await;

        for _ in 0..3 {
            let pressed = bed.tendies.press(&t, &button("go"), serde_json::Value::Null).await;
            assert_eq!(refusal(&pressed).kind, RefusalKind::Unreachable);
            assert!(refusal(&pressed).why.contains("the tool's wheel came off"), "{pressed:?}");
        }

        assert!(matches!(bed.tendies.state(&t), Some(TendyState::Outage { failed: 3, .. })), "{:?}", bed.tendies.state(&t));
        assert_eq!(bed.kept("holder", "starts"), Some(json!(1)));
        assert_eq!(bed.faults(&t), 0);
    });
}

#[test]
fn a_run_d3_cancels_at_its_deadline_is_a_failure_never_a_restart() {
    run(async {
        let waits = on_press(|_| async { pending::<Outcome>().await }.boxed());
        let bed = bed(Vec::new(), vec![code_scarf("holder", &[], vec![counts_starts(), waits])], FakeJudge::answering(allow())).await;
        let t = bed.start("holder").await;

        for _ in 0..2 {
            let go = button("go");
            let (pressed, ()) = futures::join!(bed.tendies.press(&t, &go, serde_json::Value::Null), async {
                yield_now().await;
                bed.fake.clock.advance(RUN_DEADLINE);
            });
            assert_eq!(refusal(&pressed).kind, RefusalKind::Unreachable);
            assert!(refusal(&pressed).why.contains("waited past 180 s"), "{pressed:?}");
        }

        assert!(matches!(bed.tendies.state(&t), Some(TendyState::Outage { failed: 2, .. })), "{:?}", bed.tendies.state(&t));
        assert_eq!(bed.kept("holder", "starts"), Some(json!(1)));
        assert_eq!(bed.faults(&t), 0);
    });
}

#[test]
fn a_shutdown_that_lets_go_of_a_tendys_run_neither_restarts_nor_faults_it() {
    run(async {
        let waits = on_press(|_| async { pending::<Outcome>().await }.boxed());
        let bed = bed(Vec::new(), vec![code_scarf("holder", &[], vec![counts_starts(), waits])], FakeJudge::answering(allow())).await;
        let t = bed.start("holder").await;

        let go = button("go");
        let (pressed, ()) = futures::join!(bed.tendies.press(&t, &go, serde_json::Value::Null), async {
            yield_now().await;
            bed.runtime.shut_down();
        });

        assert_eq!(refusal(&pressed).kind, RefusalKind::Gone);
        assert_eq!(bed.kept("holder", "starts"), Some(json!(1)));
        assert_eq!(bed.faults(&t), 0);
        assert!(!matches!(bed.tendies.state(&t), Some(TendyState::Stopped { .. } | TendyState::Restarting { .. })), "{:?}", bed.tendies.state(&t));
    });
}

#[test]
fn a_tendy_stopped_by_its_crashes_leaves_another_tendys_rules_running() {
    run(async {
        let crashes = on_press(|_| async { wheel_comes_off() }.boxed());
        let settles = on_press(|_| async { Outcome::Settled }.boxed());
        let bed = bed(Vec::new(), vec![code_scarf("holder", &[], vec![crashes]), code_scarf("other", &[], vec![settles])], FakeJudge::answering(allow())).await;
        let (holder, other) = (bed.start("holder").await, bed.start("other").await);

        bed.tendies.press(&holder, &button("go"), serde_json::Value::Null).await;
        bed.tendies.press(&holder, &button("go"), serde_json::Value::Null).await;

        assert!(matches!(bed.tendies.state(&holder), Some(TendyState::Stopped { .. })), "{:?}", bed.tendies.state(&holder));
        assert!(matches!(bed.tendies.press(&other, &button("go"), serde_json::Value::Null).await, Answer::Done(_)));
        assert!(matches!(bed.tendies.state(&other), Some(TendyState::Working { .. })), "{:?}", bed.tendies.state(&other));
    });
}

#[test]
fn a_press_answers_as_d3_ended_its_run_queued_on_a_park_and_done_on_a_settle() {
    run(async {
        let condition = Condition { waits_for: "the window to open".to_owned(), on: Waits::Authored };
        let parked = condition.clone();
        let parks = on_press(move |_| {
            let parked = parked.clone();
            async move { Outcome::Parked(parked) }.boxed()
        });
        let settles = on_press(|_| async { Outcome::Settled }.boxed());
        let bed = bed(Vec::new(), vec![code_scarf("waiter", &[], vec![parks]), code_scarf("doer", &[], vec![settles])], FakeJudge::answering(allow())).await;
        let (waiter, doer) = (bed.start("waiter").await, bed.start("doer").await);

        assert_eq!(bed.tendies.press(&waiter, &button("go"), serde_json::Value::Null).await, Answer::Queued(condition));
        assert!(matches!(bed.tendies.press(&doer, &button("go"), serde_json::Value::Null).await, Answer::Done(_)));
    });
}

#[test]
fn start_refuses_an_agent_scarf_the_registry_holds() {
    run(async {
        let bed = bed(Vec::new(), vec![fixture::scarf("talker", &[], Vec::new())], FakeJudge::answering(allow())).await;

        let started = bed.tendies.start(&scarf_id("talker"), &tend_sdk::GardenId::from_static("home"), &mac()).await;

        assert_eq!(started.map_err(|refusal| refusal.kind), Err(RefusalKind::Invalid));
    });
}

#[test]
fn start_refuses_a_scarf_the_registry_lacks_as_unknown_and_starts_nothing() {
    run(async {
        let bed = bed(Vec::new(), vec![code_scarf("holder", &[], vec![counts_starts()])], FakeJudge::answering(allow())).await;

        let started = bed.tendies.start(&scarf_id("keepr"), &tend_sdk::GardenId::from_static("home"), &mac()).await;

        assert!(matches!(started, Err(Refusal { kind: RefusalKind::Unknown { .. }, .. })), "{started:?}");
        assert_eq!(bed.kept("holder", "starts"), None);
    });
}

#[test]
fn a_second_start_of_a_scarf_whose_tendy_runs_starts_no_second_tendy_over_its_scarfs_one_store() {
    run(async {
        let bed = bed(Vec::new(), vec![code_scarf("holder", &[], vec![counts_starts()])], FakeJudge::answering(allow())).await;
        let first = bed.start("holder").await;

        let again = bed.tendies.start(&scarf_id("holder"), &tend_sdk::GardenId::from_static("home"), &mac()).await;

        match again {
            Ok(t) => assert_eq!(t, first, "a second Tendy wears holder"),
            Err(refusal) => assert_eq!(refusal.kind, RefusalKind::Invalid, "{refusal:?}"),
        }
        assert_eq!(bed.kept("holder", "starts"), Some(json!(1)));
    });
}
