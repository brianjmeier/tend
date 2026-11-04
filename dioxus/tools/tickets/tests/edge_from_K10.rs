//! K10's edge tests for T7 -> D3: what the runtime needs from the ticket tools. D3 admits and gates
//! every call and answers a gate still deciding `Queued`; the typed wrappers go through `Cx::call`,
//! read only declared secrets, and never read a park or a refusal as an empty answer (KI-3).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;

use futures::FutureExt;
use futures::executor::block_on;
use futures::future::ready;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Branch, World};
use tend_sdk::{
    Answer, Ask, AskId, BoxFuture, Brief, Caller, CheckId, Condition, Cx, GardenId, Hand, MonitorSpec, Push, Refusal, RefusalKind, RegionId, RoleName, Roster,
    ScarfId, SessionId, SettingId, SettingValue, Settle, Store, StoreFault, Told, ToolId, View, Waits, Work,
};
use tickets::{RowsQuery, led, rows};

fn scarf(name: &str) -> ScarfId {
    name.parse().unwrap()
}

fn garden() -> Garden {
    let garden = Garden::new(
        vec![tickets::toolset()],
        vec![fixture::scarf("planner", &["tickets.rows", "tickets.led", "tickets.file"], Vec::new()), fixture::scarf("reader", &[], Vec::new())],
    );
    garden.choose("linear.token".parse().unwrap(), json!("token-1"));
    garden
}

#[test]
fn the_toolset_is_the_cards_four_tools_with_object_inputs_and_its_token_declared() {
    let toolset = tickets::toolset();
    let ids: Vec<String> = toolset.tools.iter().map(|tool| tool.id().to_string()).collect();
    assert_eq!(ids, ["tickets.rows", "tickets.led", "tickets.file", "tickets.closed"]);
    for tool in &toolset.tools {
        assert_eq!(tool.input().0["type"], "object", "{} lists an input MCP can show", tool.id());
    }
    assert!(toolset.secrets.iter().any(|secret| secret.id.as_str() == "linear.token"));
}

#[test]
fn a_scarf_that_does_not_pick_tickets_rows_is_denied_and_nothing_is_sent() {
    let garden = garden();
    let cx = garden.wear(&scarf("reader")).unwrap();
    let denied = |answer: Answer| matches!(answer, Answer::Refused(Refusal { kind: RefusalKind::Denied, .. }));
    assert!(denied(block_on(rows(&cx, RowsQuery { team: "ENG".to_owned() })).unwrap_err()));
    assert!(denied(block_on(led(&cx)).unwrap_err()));
    assert!(garden.world().http.sent().is_empty());
}

#[test]
fn with_no_token_given_the_rows_are_refused_and_nothing_is_sent() {
    let garden = garden();
    garden.choose("linear.token".parse().unwrap(), Value::Null);
    let cx = garden.wear(&scarf("planner")).unwrap();
    assert!(block_on(rows(&cx, RowsQuery { team: "ENG".to_owned() })).is_err());
    assert!(garden.world().http.sent().is_empty());
}

/// D3 as far as T7 meets it: a gate still deciding answers `Queued` on `Cx::call`, and the tool does
/// not run.
struct Deciding;

fn not_here<'a>() -> BoxFuture<'a, Answer> {
    ready(Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "not in this test".to_owned() })).boxed()
}

impl tend_sdk::Host for Deciding {
    fn call<'a>(&'a self, _: &'a Cx, _: &'a ToolId, _: Value) -> BoxFuture<'a, Answer> {
        ready(Answer::Queued(Condition { waits_for: "the safety check to answer".to_owned(), on: Waits::Gate })).boxed()
    }
    fn hand_off<'a>(&'a self, _: &'a Cx, _: GardenId, _: RoleName, _: Work) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn start<'a>(&'a self, _: &'a Cx, _: &'a ScarfId, _: Brief, _: Option<&'a str>) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn end<'a>(&'a self, _: &'a Cx, _: &'a SessionId, _: String) -> BoxFuture<'a, Answer> {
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
    fn unmonitor<'a>(&'a self, _: &'a Cx, _: &'a tend_sdk::MonitorId) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn monitors(&self, _: &Cx) -> Vec<(tend_sdk::MonitorId, MonitorSpec)> {
        Vec::new()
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
    fn told<'a>(&'a self, _: &'a SessionId) -> BoxFuture<'a, Result<Told, Refusal>> {
        futures::future::ready(Err(Refusal { kind: RefusalKind::Unreachable, why: "not in this test".to_owned() })).boxed()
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
fn rows_the_gate_is_still_deciding_are_never_an_empty_list() {
    let caller = Caller { who: Hand::Session("session-1".parse().unwrap()), scarf: scarf("planner"), garden: "garden".parse().unwrap() };
    let cx = Cx::new(Arc::new(Deciding), caller, World::fake().world, Arc::new(Nothing));
    assert!(block_on(rows(&cx, RowsQuery { team: "ENG".to_owned() })).is_err());
    assert!(block_on(led(&cx)).is_err());
}
