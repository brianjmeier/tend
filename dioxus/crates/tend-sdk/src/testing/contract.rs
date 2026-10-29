//! The scenarios every garden passes, whichever `Cx` it hands out: `Garden` on every run, and the
//! daemon's runtime, whose real `Cx` answers as the fake one does. Each scenario makes its garden
//! from the tools and scarves it needs, and panics naming the promise that broke.

use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::future::ready;
use serde_json::json;
use tend_wire::next::{Answer, Condition, Done, Refusal, RefusalKind, ScarfId};
use tend_world::{Push, RefName};

use super::{fixture, id, lock};
use crate::{BoxFuture, Brief, Cx, Event, EventKind, Outcome, RuleId, Scarf, StoreFault, Tool, Toolset};

/// What a scenario needs of a garden beside the `Cx` it hands out.
pub trait Bench {
    /// A new session wearing `scarf`, and the `Cx` it acts in.
    fn wear(&self, scarf: &ScarfId) -> Result<Cx, Refusal>;
    /// Runs, in order, every rule of the wearer's scarf that wakes on `event`, and answers how each
    /// run ended.
    fn emit<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Vec<(RuleId, Outcome)>>;
}

fn toolset(tools: Vec<Arc<dyn Tool>>) -> Toolset {
    Toolset { tools, settings: Vec::new(), secrets: Vec::new() }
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

fn failed(why: String) -> Refusal {
    Refusal { kind: RefusalKind::Gone, why }
}

/// Calls: a session calls only what its scarf picks, a tool's answer reaches its caller as the tool
/// gave it (KI-3), and a rule whose call waits on what its wearer cannot change parks, never fails
/// (KI-15).
pub async fn calls<B: Bench>(make: impl FnOnce(Vec<Toolset>, Vec<Scarf>) -> B) {
    let waiting = Condition { waits_for: "the checker to answer again".to_owned() };
    let queued = waiting.clone();
    let echo = fixture::tool("echo", |_, input| ready(Answer::Done(Done::new("echoed", input))).boxed());
    let gate = fixture::tool("gate.ask", move |_, _| ready(Answer::Queued(queued.clone())).boxed());
    let land = fixture::rule("land", &[EventKind::Started], |cx, _| async move { cx.call(&id("gate.ask"), json!({})).await.into() }.boxed());
    let scarves = vec![fixture::scarf("lander", &["echo", "gate.ask"], vec![land]), fixture::scarf("bystander", &[], Vec::new())];
    let garden = make(vec![toolset(vec![echo, gate])], scarves);
    let lander = wear(&garden, "lander");

    let echoed = lander.call(&id("echo"), json!("hello")).await;
    assert_eq!(echoed, Answer::Done(Done::new("echoed", "hello")), "a tool's answer did not reach its caller as the tool gave it");
    let denied = wear(&garden, "bystander").call(&id("echo"), json!({})).await;
    assert_eq!(kind(&denied), Some(&RefusalKind::Denied), "a session called a tool its scarf does not pick: {denied:?}");
    let ran = garden.emit(&lander, Event::Started).await;
    assert_eq!(ran, vec![(id("land"), Outcome::Parked(waiting))], "a rule whose call waits did not park");
}

/// Stores: a tool's store is shared by every scarf that picks the tool, so a shared allowance needs
/// no primitive; a scarf's store is its own (KI-B); and once a run has ended, its context acts no
/// more and its store takes no write, so what the run left behind does nothing (KI-7).
pub async fn stores<B: Bench>(make: impl FnOnce(Vec<Toolset>, Vec<Scarf>) -> B) {
    let count = fixture::tool("count", |cx, _| {
        let seen = cx.store().get("count").and_then(|seen| seen.as_u64()).unwrap_or(0) + 1;
        let counted = cx.store().put("count", json!(seen));
        ready(counted.map_or_else(|fault| Answer::Refused(failed(format!("{fault:?}"))), |()| Answer::Done(Done::new("count", seen)))).boxed()
    });
    let kept: Arc<Mutex<Option<Cx>>> = Arc::default();
    let keeps = kept.clone();
    let note = fixture::rule("note", &[EventKind::Started], move |cx, _| {
        *lock(&keeps) = Some(cx.clone());
        let noted = cx.store().put("plan", json!({ "step": 2 }));
        ready(noted.map_or_else(|fault| Outcome::Failed(failed(format!("{fault:?}"))), |()| Outcome::Settled)).boxed()
    });
    let scarves = vec![fixture::scarf("keeper", &["count"], vec![note]), fixture::scarf("visitor", &["count"], Vec::new())];
    let garden = make(vec![toolset(vec![count])], scarves);
    let (keeper, visitor) = (wear(&garden, "keeper"), wear(&garden, "visitor"));

    let counted = [keeper.call(&id("count"), json!({})).await, visitor.call(&id("count"), json!({})).await];
    assert_eq!(counted, [1, 2].map(|seen| Answer::Done(Done::new("count", seen))), "two scarves that pick one tool do not share its store");
    let ran = garden.emit(&keeper, Event::Started).await;
    assert_eq!(ran, vec![(id("note"), Outcome::Settled)], "a rule could not write its scarf's store during its run");
    assert_eq!(wear(&garden, "keeper").store().get("plan"), Some(json!({ "step": 2 })), "a rule's write did not reach its scarf's next session");
    assert!(visitor.store().keys().is_empty(), "a scarf read another scarf's store");
    let left = lock(&kept).take().unwrap_or_else(|| panic!("the rule never ran"));
    assert_eq!(left.store().put("plan", json!({ "step": 3 })), Err(StoreFault::Closed), "a run's store took a write after its run ended");
    let push = Push { to: RefName::parse("refs/heads/tend-contract").unwrap_or_else(|error| panic!("{error}")), lease: None };
    let after = [left.push(push).await, left.start(&id("visitor"), Brief::new("carry on")).await];
    assert!(after.iter().all(|answer| kind(answer) == Some(&RefusalKind::Gone)), "a run's context acted after its run ended: {after:?}");
}

/// Briefs: a start whose brief names a tool the receiving scarf does not pick is refused, and one that
/// names only what it picks goes.
pub async fn briefs<B: Bench>(make: impl FnOnce(Vec<Toolset>, Vec<Scarf>) -> B) {
    let note = fixture::tool("notes.add", |_, _| ready(Answer::Done(Done::new("added", 1))).boxed());
    let scarves =
        vec![fixture::scarf("planner", &[], Vec::new()), fixture::scarf("helper", &[], Vec::new()), fixture::scarf("scribe", &["notes.add"], Vec::new())];
    let garden = make(vec![toolset(vec![note])], scarves);
    let planner = wear(&garden, "planner");
    let brief = || Brief::new("Write each hour down with `notes.add`.");

    let foreign = planner.start(&id("helper"), brief()).await;
    assert_eq!(kind(&foreign), Some(&RefusalKind::Invalid), "a brief that names a tool its receiver does not pick went: {foreign:?}");
    let picked = planner.start(&id("scribe"), brief()).await;
    assert_eq!(kind(&picked), None, "a brief that names only what its receiver picks was refused: {picked:?}");
}
