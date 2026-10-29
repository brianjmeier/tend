#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::future::pending;
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Condition, Cx, Done, Event, EventKind, Outcome, Refusal, RefusalKind, ScarfId, StoreFault, TOOL_DEADLINE, Tool, ToolId, Toolset};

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

// traces: C5 not "KI-15 parks counted as failures"
#[test]
fn an_answer_that_waits_ends_a_run_parked_and_only_a_refusal_ends_one_failed() {
    let waiting = Condition { waits_for: "the checker to answer again".to_owned() };
    let refusal = Refusal { kind: RefusalKind::Denied, why: "lander does not pick gate.ask".to_owned() };

    assert_eq!(Outcome::from(Answer::Queued(waiting.clone())), Outcome::Parked(waiting));
    assert_eq!(Outcome::from(Answer::Done(Done::new("landed", 1))), Outcome::Settled);
    assert_eq!(Outcome::from(Answer::Refused(refusal.clone())), Outcome::Failed(refusal));
}

// traces: C5 not "a budget primitive"
#[test]
fn the_sdk_offers_no_budget_primitive() {
    // A missing type has no behaviour to run, so the crate's surface is read instead.
    let surface = include_str!("../src/lib.rs").to_ascii_lowercase();

    assert!(!surface.contains("budget"));
}
