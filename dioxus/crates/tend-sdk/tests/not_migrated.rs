#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::future::{pending, ready};
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Condition, Cx, Event, EventKind, Outcome, Refusal, RefusalKind, ScarfId, StoreFault, TOOL_DEADLINE, Tool, ToolId, Toolset};

fn toolset(tools: Vec<Arc<dyn Tool>>) -> Toolset {
    Toolset { tools, settings: Vec::new(), secrets: Vec::new() }
}

fn scarf(id: &str) -> ScarfId {
    id.parse().unwrap()
}

fn tool(id: &str) -> ToolId {
    id.parse().unwrap()
}

fn kind(answer: &Answer) -> Option<&RefusalKind> {
    match answer {
        Answer::Refused(Refusal { kind, .. }) => Some(kind),
        _ => None,
    }
}

// traces: C5 not "KI-3 `{}` success"
#[tokio::test]
async fn a_tool_answering_a_success_that_says_nothing_reaches_its_caller_as_a_refusal() {
    for empty in [json!({}), json!([]), json!(""), json!(null), json!(true)] {
        let echo = fixture::tool("echo", move |_, _| ready(Answer::Done(empty.clone())).boxed());
        let garden = Garden::new(vec![toolset(vec![echo])], vec![fixture::scarf("caller", &["echo"], Vec::new())]);
        let caller = garden.wear(&scarf("caller")).unwrap();

        let answer = caller.call(&tool("echo"), json!({})).await;

        assert_eq!(kind(&answer), Some(&RefusalKind::Invalid), "{answer:?}");
    }
}

// traces: C5 not "KI-7 opt-in `ctx.signal`"
#[tokio::test]
async fn a_cancelled_run_stops_where_it_waits_and_what_it_leaves_behind_writes_nothing() {
    let left: Arc<Mutex<Option<Cx>>> = Arc::default();
    let keeps = left.clone();
    let tally = fixture::rule("tally", &[EventKind::Started], move |cx, _| {
        let keeps = keeps.clone();
        async move {
            *keeps.lock().unwrap() = Some(cx.clone());
            cx.world().timers.sleep_until(cx.world().clock.now() + Duration::from_secs(60)).await;
            cx.store().put("tally", json!(1)).unwrap();
            Outcome::Settled
        }
        .boxed()
    });
    let garden = Garden::new(Vec::new(), vec![fixture::scarf("counter", &[], vec![tally])]);
    let counter = garden.wear(&scarf("counter")).unwrap();

    let mut run = Box::pin(garden.emit(&counter, Event::Started));
    assert!((&mut run).now_or_never().is_none());
    drop(run);
    garden.world().clock.advance(Duration::from_secs(60));
    let leftover = left.lock().unwrap().take().unwrap();

    assert_eq!(leftover.store().put("tally", json!(2)), Err(StoreFault::Closed));
    assert_eq!(counter.store().get("tally"), None);
}

// traces: C5 not "KI-11 actions that block"
#[tokio::test]
async fn a_tool_that_never_answers_is_refused_at_the_deadline() {
    let seed = fixture::tool("seed", |_, _| pending().boxed());
    let garden = Garden::new(vec![toolset(vec![seed])], vec![fixture::scarf("cook", &["seed"], Vec::new())]);
    let cook = garden.wear(&scarf("cook")).unwrap();
    let seed = tool("seed");

    let mut call = Box::pin(cook.call(&seed, json!({})));
    assert!((&mut call).now_or_never().is_none());
    garden.world().clock.advance(TOOL_DEADLINE - Duration::from_secs(1));
    assert!((&mut call).now_or_never().is_none());
    garden.world().clock.advance(Duration::from_secs(1));

    let answer = (&mut call).now_or_never().expect("the call answers at its deadline");
    assert_eq!(kind(&answer), Some(&RefusalKind::Unreachable));
}

fn outcome_of(answer: Answer) -> Outcome {
    match answer {
        Answer::Done(_) => Outcome::Settled,
        Answer::Queued(condition) => Outcome::Parked(condition),
        Answer::Refused(refusal) => Outcome::Failed(refusal),
    }
}

// traces: C5 not "KI-15 parks counted as failures"
#[tokio::test]
async fn work_waiting_on_what_its_wearer_cannot_change_parks_and_is_never_a_failure() {
    let waiting = Condition { waits_for: "the checker to answer again".to_owned() };
    let queued = waiting.clone();
    let gate = fixture::tool("gate.ask", move |_, _| ready(Answer::Queued(queued.clone())).boxed());
    let land = fixture::rule("land", &[EventKind::Started], |cx, _| async move { outcome_of(cx.call(&tool("gate.ask"), json!({})).await) }.boxed());
    let garden = Garden::new(vec![toolset(vec![gate])], vec![fixture::scarf("lander", &["gate.ask"], vec![land])]);
    let lander = garden.wear(&scarf("lander")).unwrap();

    let ran = garden.emit(&lander, Event::Started).await;

    assert_eq!(ran, vec![("land".parse().unwrap(), Outcome::Parked(waiting))]);
}

// traces: C5 not "KI-B reading another scarf's files"
#[tokio::test]
async fn a_scarf_never_reads_another_scarfs_state() {
    let note = fixture::rule("note", &[EventKind::Started], |cx, _| {
        async move {
            cx.store().put("plan", json!({ "step": 2 })).unwrap();
            Outcome::Settled
        }
        .boxed()
    });
    let garden = Garden::new(Vec::new(), vec![fixture::scarf("keeper", &[], vec![note]), fixture::scarf("visitor", &[], Vec::new())]);
    garden.emit(&garden.wear(&scarf("keeper")).unwrap(), Event::Started).await;

    let visitor = garden.wear(&scarf("visitor")).unwrap();
    let another_keeper = garden.wear(&scarf("keeper")).unwrap();

    assert_eq!(visitor.store().get("plan"), None);
    assert!(visitor.store().keys().is_empty());
    assert_eq!(another_keeper.store().get("plan"), Some(json!({ "step": 2 })));
}

fn spend() -> Arc<dyn Tool> {
    fixture::tool("spend", |cx, _| {
        async move {
            let left = cx.store().get("left").and_then(|left| left.as_u64()).unwrap_or(2);
            match left.checked_sub(1) {
                None => Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "nothing is left to spend".to_owned() }),
                Some(now) => match cx.store().put("left", Value::from(now)) {
                    Ok(()) => Answer::Done(json!({ "left": now })),
                    Err(fault) => Answer::Refused(Refusal { kind: RefusalKind::Gone, why: format!("{fault:?}") }),
                },
            }
        }
        .boxed()
    })
}

// traces: C5 not "a budget primitive"
#[tokio::test]
async fn a_shared_allowance_is_its_tools_own_store_so_every_scarf_that_picks_the_tool_spends_from_one() {
    let garden = Garden::new(vec![toolset(vec![spend()])], vec![fixture::scarf("one", &["spend"], Vec::new()), fixture::scarf("two", &["spend"], Vec::new())]);
    let one = garden.wear(&scarf("one")).unwrap();
    let two = garden.wear(&scarf("two")).unwrap();

    assert_eq!(one.call(&tool("spend"), json!({})).await, Answer::Done(json!({ "left": 1 })));
    assert_eq!(two.call(&tool("spend"), json!({})).await, Answer::Done(json!({ "left": 0 })));
    assert_eq!(kind(&one.call(&tool("spend"), json!({})).await), Some(&RefusalKind::Denied));
}

// traces: C5 not "a budget primitive"
#[test]
fn the_sdk_offers_no_budget_primitive() {
    // A missing type has no behaviour to run, so the crate's surface is read instead.
    let surface = include_str!("../src/lib.rs").to_ascii_lowercase();

    assert!(!surface.contains("budget"));
}
