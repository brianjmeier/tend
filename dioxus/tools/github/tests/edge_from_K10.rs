//! K10's edge tests for T2 -> D3: what the runtime needs from `github.pulls`. D3 admits and gates
//! every call, runs the tool over its toolset's one store, and answers a gate still deciding
//! `Queued`; the read goes through `Cx::call`, keeps its budget in that store, and never reads a
//! park or a refusal as an empty pass (KI-3).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;

use futures::FutureExt;
use futures::executor::block_on;
use futures::future::ready;
use github::{PullsQuery, pulls};
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Branch, HttpResponse, Method, World};
use tend_sdk::{
    Answer, Ask, AskId, BoxFuture, Brief, Caller, CheckId, Condition, Cx, GardenId, Hand, MonitorSpec, Push, Refusal, RefusalKind, RegionId, RoleName, Roster,
    ScarfId, SessionId, SettingId, SettingValue, Settle, Store, StoreFault, Told, ToolId, View, Waits, Work,
};

const GRAPHQL: &str = "https://api.github.com/graphql";

fn scarf(name: &str) -> ScarfId {
    name.parse().unwrap()
}

fn garden() -> Garden {
    let garden = Garden::new(
        vec![github::toolset()],
        vec![
            fixture::scarf("lander", &["github.pulls"], Vec::new()),
            fixture::scarf("watcher", &["github.pulls"], Vec::new()),
            fixture::scarf("reader", &[], Vec::new()),
        ],
    );
    garden.choose("github.token".parse().unwrap(), json!("token-1"));
    garden
}

fn query() -> PullsQuery {
    PullsQuery { owner: "acme".to_owned(), repo: "app".to_owned() }
}

#[test]
fn the_toolset_is_github_pulls_with_an_object_input_and_its_token_declared() {
    let toolset = github::toolset();
    let ids: Vec<ToolId> = toolset.tools.iter().map(|tool| tool.id()).collect();
    assert_eq!(ids, vec![github::pulls_id()]);
    assert_eq!(github::pulls_id().to_string(), "github.pulls");
    assert_eq!(toolset.tools[0].input().0["type"], "object");
    assert!(toolset.secrets.iter().any(|secret| secret.id.as_str() == "github.token"));
}

#[test]
fn a_scarf_that_does_not_pick_github_pulls_is_denied_and_nothing_is_sent() {
    let garden = garden();
    let cx = garden.wear(&scarf("reader")).unwrap();
    let refused = block_on(pulls(&cx, query())).unwrap_err();
    assert!(matches!(refused, Answer::Refused(tend_sdk::Refusal { kind: RefusalKind::Denied, .. })), "{refused:?}");
    assert!(garden.world().http.sent().is_empty());
}

#[test]
fn with_no_token_given_the_read_is_refused_and_nothing_is_sent() {
    let garden = garden();
    garden.choose("github.token".parse().unwrap(), Value::Null);
    let cx = garden.wear(&scarf("lander")).unwrap();
    assert!(block_on(pulls(&cx, query())).is_err());
    assert!(garden.world().http.sent().is_empty());
}

#[test]
fn a_rest_one_scarfs_call_met_holds_every_scarf_that_picks_github_pulls() {
    let garden = garden();
    let limited = HttpResponse { status: 429, headers: vec![("retry-after".to_owned(), "120".to_owned())], body: Default::default() };
    garden.world().http.respond(Method::Post, GRAPHQL, Ok(limited));
    let lander = garden.wear(&scarf("lander")).unwrap();
    assert!(block_on(pulls(&lander, query())).is_err());
    let sent = garden.world().http.sent().len();
    assert_eq!(sent, 1);
    let watcher = garden.wear(&scarf("watcher")).unwrap();
    assert!(block_on(pulls(&watcher, query())).is_err());
    assert_eq!(garden.world().http.sent().len(), sent, "the rest is the toolset's, so the second scarf sends nothing");
}

/// D3 as far as T2 meets it: a gate still deciding answers `Queued` on `Cx::call`, and the tool does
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
fn a_read_the_gate_is_still_deciding_is_never_an_empty_pass() {
    let caller = Caller { who: Hand::Session("session-1".parse().unwrap()), scarf: scarf("lander"), garden: "garden".parse().unwrap() };
    let cx = Cx::new(Arc::new(Deciding), caller, World::fake().world, Arc::new(Nothing));
    assert!(block_on(pulls(&cx, query())).is_err());
}
