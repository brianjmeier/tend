//! K10's edge tests for T5 -> D3: what the runtime needs from the unblock ladder. D3 hands each
//! hand-off, ask and withdrawal to `Verbs` with its caller and answers what `Verbs` answers; the
//! ladder raises and withdraws its own asks through those verbs and goes through `Cx::call`.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use futures::executor::block_on;
use futures::future::ready;
use serde_json::Value;
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::world::{Branch, CommitId, World};
use tend_sdk::{
    Answer, Ask, AskId, BoxFuture, Brief, Caller, CheckId, Condition, Cx, GardenId, Hand, MonitorSpec, Push, Refusal, RefusalKind, RegionId, RoleName, Roster,
    ScarfId, SessionId, SettingId, SettingValue, Settle, Store, StoreFault, ToolId, View, Work,
};
use unblock::{Holder, ItemId, Rung, StuckReason, WorkRef, step};

const A1: &str = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
const B2: &str = "b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2";

fn scarf(name: &str) -> ScarfId {
    name.parse().unwrap()
}

fn garden() -> Garden {
    let garden = Garden::new(
        vec![unblock::toolset()],
        vec![
            fixture::scarf("lander", &["unblock.step", "unblock.clear"], Vec::new()),
            fixture::scarf("home", &["unblock.step", "unblock.clear"], Vec::new()),
            fixture::scarf("reader", &[], Vec::new()),
        ],
    );
    let (home_garden, home_role) = unblock::home();
    garden.bind(home_garden, home_role, scarf("home"));
    garden
}

fn item(head: &str, holder: Option<Holder>) -> WorkRef {
    WorkRef { item: ItemId::parse("pr-42").unwrap(), head: CommitId::parse(head).unwrap(), holder }
}

fn quiet_holder(session: &str, briefed_at: &str) -> Holder {
    Holder {
        session: session.parse().unwrap(),
        running: false,
        reported: false,
        open_ask: false,
        parked: false,
        idle_since: FakeWorld::START,
        briefed_at: CommitId::parse(briefed_at).unwrap(),
    }
}

#[test]
fn the_toolset_has_unblock_step_listed_with_an_object_input() {
    let toolset = unblock::toolset();
    assert!(toolset.tools.iter().any(|tool| tool.id() == unblock::step_id()));
    for tool in &toolset.tools {
        assert_eq!(tool.input().0["type"], "object", "{} lists an input MCP can show", tool.id());
    }
}

#[test]
fn a_scarf_that_does_not_pick_unblock_step_is_denied() {
    let garden = garden();
    let cx = garden.wear(&scarf("reader")).unwrap();
    let refused = block_on(step(&cx, &item(A1, None), StuckReason::Stalled)).unwrap_err();
    assert!(matches!(refused, Answer::Refused(Refusal { kind: RefusalKind::Denied, .. })), "{refused:?}");
}

#[test]
fn a_stalled_item_climbs_to_one_hand_off_to_home_through_the_runtime_naming_item_and_head() {
    let garden = garden();
    let cx = garden.wear(&scarf("lander")).unwrap();
    let rungs: Vec<Rung> = (0..7).map(|_| block_on(step(&cx, &item(A1, None), StuckReason::Stalled)).unwrap()).collect();
    assert_eq!(
        rungs,
        vec![Rung::Abort, Rung::Retry { attempt: 1 }, Rung::Retry { attempt: 2 }, Rung::Retry { attempt: 3 }, Rung::GiveBack, Rung::ToHome, Rung::ToHome]
    );
    let handed = garden.record().hand_offs;
    assert_eq!(handed.len(), 1, "one hand-off per item and head");
    let (home_garden, home_role) = unblock::home();
    assert_eq!((handed[0].garden.clone(), handed[0].to.clone()), (home_garden, home_role));
    assert_eq!(handed[0].by, cx.caller().who);
    assert!(handed[0].work.brief.text.contains("pr-42") && handed[0].work.brief.text.contains(A1), "{}", handed[0].work.brief.text);
}

#[test]
fn a_quiet_holder_that_pushed_nothing_is_asked_once_as_the_calling_session_and_the_ask_is_withdrawn_when_the_head_moves() {
    let garden = garden();
    let cx = garden.wear(&scarf("lander")).unwrap();
    garden.world().clock.advance(Duration::from_secs(11 * 60));
    let holder = quiet_holder("session-50", A1);
    assert_eq!(block_on(step(&cx, &item(A1, Some(holder.clone())), StuckReason::Quiet)).unwrap(), Rung::Asked);
    assert_eq!(block_on(step(&cx, &item(A1, Some(holder.clone())), StuckReason::Quiet)).unwrap(), Rung::Asked);
    let asks = garden.record().asks;
    assert_eq!(asks.len(), 1, "asks once");
    assert_eq!(Hand::Session(asks[0].session.clone()), cx.caller().who);
    assert_eq!(block_on(step(&cx, &item(B2, Some(holder)), StuckReason::Quiet)).unwrap(), Rung::Pushed);
    let withdrawn = garden.record().withdrawals;
    assert_eq!(withdrawn.len(), 1);
    assert_eq!(withdrawn[0].0, asks[0].id);
    assert!(!withdrawn[0].1.is_empty(), "a withdrawal says why");
}

#[test]
fn a_running_holder_is_never_settled() {
    let garden = garden();
    let cx = garden.wear(&scarf("lander")).unwrap();
    garden.world().clock.advance(Duration::from_secs(11 * 60));
    let holder = Holder { running: true, ..quiet_holder("session-50", A1) };
    assert_eq!(block_on(step(&cx, &item(B2, Some(holder)), StuckReason::Quiet)).unwrap(), Rung::Wait);
    assert!(garden.record().asks.is_empty());
}

/// D3 as far as T5 meets it: a gate still deciding answers `Queued` on `Cx::call`, and the tool does
/// not run.
struct Deciding;

fn not_here<'a>() -> BoxFuture<'a, Answer> {
    ready(Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "not in this test".to_owned() })).boxed()
}

impl tend_sdk::Host for Deciding {
    fn call<'a>(&'a self, _: &'a Cx, _: &'a ToolId, _: Value) -> BoxFuture<'a, Answer> {
        ready(Answer::Queued(Condition { waits_for: "the safety check to answer".to_owned() })).boxed()
    }
    fn hand_off<'a>(&'a self, _: &'a Cx, _: GardenId, _: RoleName, _: Work) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn start<'a>(&'a self, _: &'a Cx, _: &'a ScarfId, _: Brief) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn ask<'a>(&'a self, _: &'a Cx, _: Ask) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn withdraw<'a>(&'a self, _: &'a Cx, _: &'a AskId, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn mail<'a>(&'a self, _: &'a Cx, _: SessionId, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn draw<'a>(&'a self, _: &'a Cx, _: RegionId, _: View) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn monitor<'a>(&'a self, _: &'a Cx, _: MonitorSpec) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn push<'a>(&'a self, _: &'a Cx, _: Push) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn squash<'a>(&'a self, _: &'a Cx, _: Branch, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn verdict<'a>(&'a self, _: &'a Cx, _: &'a CheckId, _: Settle) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn step<'a>(&'a self, _: &'a Cx, _: &'a str, work: BoxFuture<'a, ()>) -> BoxFuture<'a, ()> {
        work
    }
    fn setting(&self, _: &Cx, _: &SettingId) -> Option<SettingValue> {
        None
    }
    fn roster(&self) -> Arc<Roster> {
        Arc::default()
    }
}

struct Nothing;

impl Store for Nothing {
    fn get(&self, _: &str) -> Option<Value> {
        None
    }
    fn put(&self, _: &str, _: Value) -> Result<(), StoreFault> {
        Ok(())
    }
    fn remove(&self, _: &str) -> Result<(), StoreFault> {
        Ok(())
    }
    fn keys(&self) -> Vec<String> {
        Vec::new()
    }
    fn update(&self, _: &str, _: &mut dyn FnMut(&mut Option<Value>)) -> Result<(), StoreFault> {
        Ok(())
    }
}

#[test]
fn a_step_the_gate_is_still_deciding_is_never_read_as_a_rung() {
    let caller = Caller { who: Hand::Session("session-1".parse().unwrap()), scarf: scarf("lander"), garden: "garden".parse().unwrap() };
    let cx = Cx::new(Arc::new(Deciding), caller, World::fake().world, Arc::new(Nothing));
    assert!(block_on(step(&cx, &item(A1, None), StuckReason::Stalled)).is_err());
}
