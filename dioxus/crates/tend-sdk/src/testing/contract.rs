//! The scenarios every garden passes, whichever `Cx` it hands out: `Garden` on every run, and the
//! daemon's runtime, whose real `Cx` answers as the fake one does. Each scenario makes its garden
//! from the tools and scarves it needs, and panics naming the promise that broke.

use std::sync::{Arc, Mutex};
use std::thread;

use futures::FutureExt;
use futures::future::ready;
use serde_json::{Value, json};
use tend_wire::next::{Answer, Condition, Done, Refusal, RefusalKind, ScarfId, Waits};
use tend_world::{Push, RefName};

use super::{fixture, id, lock};
use crate::tool::refused;
use crate::{BoxFuture, Brief, Cx, Event, EventKind, Outcome, RuleId, Scarf, StoreFault, Toolset};

/// What a scenario needs of a garden beside the `Cx` it hands out.
pub trait Bench {
    /// A new session wearing `scarf`, and the `Cx` it acts in.
    fn wear(&self, scarf: &ScarfId) -> Result<Cx, Refusal>;
    /// Runs every rule of the wearer's scarf that wakes on `event`, side by side, each in its own
    /// run, and answers how each run ended, in the order the scarf declares its rules.
    fn emit<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Vec<(RuleId, Outcome)>>;
}

fn wear(garden: &impl Bench, scarf: &str) -> Cx {
    garden.wear(&id(scarf)).unwrap_or_else(|refusal| panic!("the garden would not wear {scarf}: {refusal:?}"))
}

fn kind(answer: &Answer) -> Option<&RefusalKind> {
    match answer {
        Answer::Refused(refusal) => Some(&refusal.kind),
        _ => None,
    }
}

/// Calls: a session calls only what its scarf picks, a tool's answer reaches its caller as the tool
/// gave it (KI-3), and a rule whose call waits on what its wearer cannot change parks, never fails
/// (KI-15), even when it waits inside a named step.
pub async fn calls<B: Bench>(make: impl FnOnce(Vec<Toolset>, Vec<Scarf>) -> B) {
    let waiting = Condition { waits_for: "the checker to answer again".to_owned(), on: Waits::Gate };
    let queued = waiting.clone();
    let echo = fixture::tool("echo", |_, input| ready(Answer::Done(Done::new("echoed", input))).boxed());
    let gate = fixture::tool("gate.ask", move |_, _| ready(Answer::Queued(queued.clone())).boxed());
    let land = fixture::rule("land", &[EventKind::Started], |cx, _| {
        async move { cx.step("asking the gate", cx.call(&id("gate.ask"), json!({}))).await.into() }.boxed()
    });
    let scarves = vec![fixture::scarf("lander", &["echo", "gate.ask"], vec![land]), fixture::scarf("bystander", &[], Vec::new())];
    let garden = make(vec![fixture::toolset(vec![echo, gate])], scarves);
    let lander = wear(&garden, "lander");

    let echoed = lander.call(&id("echo"), json!("hello")).await;
    assert_eq!(echoed, Answer::Done(Done::new("echoed", "hello")), "a tool's answer did not reach its caller as the tool gave it");
    let denied = wear(&garden, "bystander").call(&id("echo"), json!({})).await;
    assert_eq!(kind(&denied), Some(&RefusalKind::Denied), "a session called a tool its scarf does not pick: {denied:?}");
    let ran = garden.emit(&lander, Event::Started).await;
    assert_eq!(ran, vec![(id("land"), Outcome::Parked(waiting))], "a rule whose call waits did not park");
}

/// Stores: an update reads and writes its key with no other write between, so two at once both
/// land; a toolset's store is shared by its tools on every call, a session's or a rule's, from any
/// scarf that picks one, so a shared allowance needs no primitive; a scarf's store is its own
/// (KI-B); and once a run has ended, its context acts no more and its store takes no write, so what
/// the run left behind does nothing (KI-7).
pub async fn stores<B: Bench>(make: impl FnOnce(Vec<Toolset>, Vec<Scarf>) -> B) {
    let count = fixture::tool("count", |cx, _| {
        let seen = cx.store().get("count").and_then(|seen| seen.as_u64()).unwrap_or(0) + 1;
        let counted = cx.store().put("count", json!(seen));
        ready(counted.map_or_else(|fault| refused(RefusalKind::Gone, format!("{fault:?}")), |()| Answer::Done(Done::new("count", seen)))).boxed()
    });
    let peek = |name| fixture::tool(name, |cx, _| ready(Answer::Done(Done::new("count", cx.store().get("count").unwrap_or_default()))).boxed());
    let kept: Arc<Mutex<Option<Cx>>> = Arc::default();
    let keeps = kept.clone();
    let note = fixture::rule("note", &[EventKind::Started], move |cx, _| {
        *lock(&keeps) = Some(cx.clone());
        async move {
            match cx.store().put("plan", json!({ "step": 2 })) {
                Ok(()) => cx.call(&id("count"), json!({})).await.into(),
                Err(fault) => refused(RefusalKind::Gone, format!("{fault:?}")).into(),
            }
        }
        .boxed()
    });
    let scarves = vec![fixture::scarf("keeper", &["count"], vec![note]), fixture::scarf("visitor", &["count", "count.peek", "other.peek"], Vec::new())];
    let garden = make(vec![fixture::toolset(vec![count, peek("count.peek")]), fixture::toolset(vec![peek("other.peek")])], scarves);
    let (keeper, visitor) = (wear(&garden, "keeper"), wear(&garden, "visitor"));

    let tally = || keeper.store().update("tally", &mut |slot| *slot = Some(json!(slot.as_ref().and_then(Value::as_u64).unwrap_or(0) + 1)));
    thread::scope(|threads| {
        threads.spawn(tally);
        threads.spawn(tally);
    });
    assert_eq!(keeper.store().get("tally"), Some(json!(2)), "two updates of one key at the same time did not both land");
    let cleared = keeper.store().update("tally", &mut |slot| *slot = None);
    assert_eq!((cleared, keeper.store().get("tally")), (Ok(()), None), "an update that left nothing kept its key");
    let counted = [keeper.call(&id("count"), json!({})).await, visitor.call(&id("count"), json!({})).await];
    assert_eq!(counted, [1, 2].map(|seen| Answer::Done(Done::new("count", seen))), "two scarves that pick one tool do not share its store");
    let peeked = visitor.call(&id("count.peek"), json!({})).await;
    assert_eq!(peeked, Answer::Done(Done::new("count", 2)), "two tools of one toolset do not share its store");
    let elsewhere = visitor.call(&id("other.peek"), json!({})).await;
    assert_eq!(elsewhere, Answer::Done(Done::new("count", json!(null))), "a tool read another toolset's store");
    let ran = garden.emit(&keeper, Event::Started).await;
    assert_eq!(ran, vec![(id("note"), Outcome::Settled)], "a rule could not write its scarf's store or call a tool its scarf picks during its run");
    let tallied = visitor.call(&id("count.peek"), json!({})).await;
    assert_eq!(tallied, Answer::Done(Done::new("count", 3)), "a rule's call did not reach the store its toolset shares with every scarf that picks one");
    assert_eq!(wear(&garden, "keeper").store().get("plan"), Some(json!({ "step": 2 })), "a rule's write did not reach its scarf's next session");
    assert!(visitor.store().keys().is_empty(), "a scarf read another scarf's store");
    let left = lock(&kept).take().unwrap_or_else(|| panic!("the rule never ran"));
    let late = [left.store().put("plan", json!({ "step": 3 })), left.store().update("plan", &mut |slot| *slot = None)];
    assert_eq!(late, [Err(StoreFault::Closed), Err(StoreFault::Closed)], "a run's store took a write after its run ended");
    let push = Push { to: RefName::parse("refs/heads/tend-contract").unwrap_or_else(|error| panic!("{error}")), lease: None };
    let after = [left.push(push).await, left.start(&id("visitor"), Brief::new("carry on")).await];
    assert!(after.iter().all(|answer| kind(answer) == Some(&RefusalKind::Gone)), "a run's context acted after its run ended: {after:?}");
}

/// Rules: every rule that wakes on one event runs side by side with the others, each in its own run,
/// so none waits for another to end, and each outcome is answered in the order the scarf declares
/// its rules.
pub async fn rules<B: Bench>(make: impl FnOnce(Vec<Toolset>, Vec<Scarf>) -> B) {
    let said: Arc<Mutex<Vec<String>>> = Arc::default();
    let waits_a_turn = |name: &'static str| {
        let said = said.clone();
        fixture::rule(name, &[EventKind::Started], move |cx, _| {
            let said = said.clone();
            async move {
                lock(&said).push(format!("{name} began"));
                cx.step("waiting a turn", tokio::task::yield_now()).await;
                lock(&said).push(format!("{name} ended"));
                Outcome::Settled
            }
            .boxed()
        })
    };
    let garden = make(Vec::new(), vec![fixture::scarf("pair", &[], vec![waits_a_turn("first"), waits_a_turn("second")])]);

    let ran = garden.emit(&wear(&garden, "pair"), Event::Started).await;

    assert_eq!(
        ran,
        vec![(id("first"), Outcome::Settled), (id("second"), Outcome::Settled)],
        "the outcomes were not answered in the order the scarf declares its rules"
    );
    let said = lock(&said).clone();
    assert!(said.iter().take(2).all(|line| line.ends_with("began")), "rules that wake on one event ran one after another: {said:?}");
}

/// Briefs: a start whose brief names a tool the receiving scarf does not pick is refused, and one that
/// names only what it picks goes.
pub async fn briefs<B: Bench>(make: impl FnOnce(Vec<Toolset>, Vec<Scarf>) -> B) {
    let note = fixture::tool("notes.add", |_, _| ready(Answer::Done(Done::new("added", 1))).boxed());
    let scarves =
        vec![fixture::scarf("planner", &[], Vec::new()), fixture::scarf("helper", &[], Vec::new()), fixture::scarf("scribe", &["notes.add"], Vec::new())];
    let garden = make(vec![fixture::toolset(vec![note])], scarves);
    let planner = wear(&garden, "planner");
    let brief = || Brief::new("Write each hour down with `notes.add`.");

    let foreign = planner.start(&id("helper"), brief()).await;
    assert_eq!(kind(&foreign), Some(&RefusalKind::Invalid), "a brief that names a tool its receiver does not pick went: {foreign:?}");
    let picked = planner.start(&id("scribe"), brief()).await;
    assert_eq!(kind(&picked), None, "a brief that names only what its receiver picks was refused: {picked:?}");
}
