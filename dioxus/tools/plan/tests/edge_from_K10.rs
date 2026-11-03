//! K10's edge tests for T6 -> D3: what the runtime needs from the plan tools. D3 refuses a start
//! whose brief names a tool the started scarf does not pick, answers what `Verbs` answers a start,
//! reads settings at their declared defaults (until D13), and ends a call by dropping it where it
//! waits; the plan tools record holders against those answers.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::pin::pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::task::Context;

use futures::FutureExt;
use futures::executor::block_on;
use futures::future::{pending, ready};
use futures::task::noop_waker;
use plan::{CellRef, Settle, board, claim, settle, start};
use serde_json::{Map, Value};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Branch, World};
use tend_sdk::{
    Answer, Ask, AskId, BoxFuture, Brief, Caller, CheckId, Condition, Cx, Done, GardenId, Hand, MonitorSpec, Push, Refusal, RefusalKind, RegionId, RoleName,
    Roster, ScarfId, SessionId, SettingId, SettingValue, Store, StoreFault, Told, ToolId, Toolset, View, Waits, Work, run_tool,
};

const PLAN_TOOLS: [&str; 5] = ["plan.start", "plan.rail", "plan.claim", "plan.settle", "plan.board"];

fn cell(ticket: &str) -> CellRef {
    CellRef { route: "main".to_owned(), ticket: ticket.to_owned(), step: "build".to_owned() }
}

fn scarf(name: &str) -> ScarfId {
    name.parse().unwrap()
}

fn garden() -> Garden {
    let forge = fixture::toolset(vec![fixture::tool("forge.pulls", |_, _| ready(Answer::Done(Done::new("pulls", 0))).boxed())]);
    Garden::new(
        vec![plan::toolset(), forge],
        vec![fixture::scarf("planner", &PLAN_TOOLS, Vec::new()), fixture::scarf("builder", &[], Vec::new()), fixture::scarf("reader", &[], Vec::new())],
    )
}

fn holders(cx: &Cx, route: &str) -> Vec<(String, Hand)> {
    block_on(board(cx, route)).unwrap().held.into_iter().map(|held| (held.ticket, held.holder)).collect()
}

#[test]
fn the_toolset_has_the_cards_tools_each_listed_with_an_object_input() {
    let toolset = plan::toolset();
    let ids: Vec<String> = toolset.tools.iter().map(|tool| tool.id().to_string()).collect();
    for id in ["plan.start", "plan.rail", "plan.claim", "plan.settle"] {
        assert!(ids.iter().any(|listed| listed == id), "{id} is missing from {ids:?}");
    }
    for tool in &toolset.tools {
        assert_eq!(tool.input().0["type"], "object", "{} lists an input MCP can show", tool.id());
    }
}

#[test]
fn every_setting_the_plan_tools_read_is_declared_with_a_default_the_runtime_can_serve() {
    let toolset = plan::toolset();
    assert_eq!(toolset.settings.iter().map(|s| s.id.clone()).collect::<Vec<_>>(), vec![plan::columns_id(), plan::steps_id(), plan::route_id()]);
    let default = &toolset.settings[0].default;
    assert!(serde_json::from_value::<std::collections::BTreeMap<String, plan::Column>>(default.clone()).is_ok(), "{default}");
}

#[test]
fn on_the_declared_default_an_agents_start_is_refused_and_nothing_is_spawned() {
    let garden = garden();
    let cx = garden.wear(&scarf("planner")).unwrap();
    let answer = block_on(start(&cx, &cell("T-1"), &scarf("builder"), &Brief::new("build T-1")));
    assert!(matches!(answer, Answer::Refused(Refusal { kind: RefusalKind::Denied, .. })), "{answer:?}");
    assert!(garden.record().starts.is_empty());
}

#[test]
fn a_start_the_runtime_refuses_for_its_brief_records_no_holder_and_the_next_start_spawns() {
    let garden = garden();
    let person = garden.wear_as(&scarf("planner"), Hand::Person).unwrap();
    let refused = block_on(start(&person, &cell("T-1"), &scarf("builder"), &Brief::new("read `forge.pulls` then build")));
    assert!(matches!(refused, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })), "{refused:?}");
    assert!(holders(&person, "main").is_empty());
    let started = block_on(start(&person, &cell("T-1"), &scarf("builder"), &Brief::new("build T-1")));
    assert!(matches!(started, Answer::Done(_)), "{started:?}");
    let spawned = garden.record().starts;
    assert_eq!(spawned.len(), 1);
    assert_eq!(holders(&person, "main"), vec![("T-1".to_owned(), Hand::Session(spawned[0].session.clone()))]);
}

#[test]
fn a_start_the_person_makes_twice_adopts_the_holder_the_runtime_started() {
    let garden = garden();
    let person = garden.wear_as(&scarf("planner"), Hand::Person).unwrap();
    block_on(start(&person, &cell("T-1"), &scarf("builder"), &Brief::new("build T-1")));
    block_on(start(&person, &cell("T-1"), &scarf("builder"), &Brief::new("build T-1")));
    assert_eq!(garden.record().starts.len(), 1);
}

#[test]
fn a_scarf_that_does_not_pick_plan_claim_is_denied_and_holds_nothing() {
    let garden = garden();
    let reader = garden.wear(&scarf("reader")).unwrap();
    let refused = block_on(claim(&reader, &cell("T-1"))).unwrap_err();
    assert!(matches!(refused, Answer::Refused(Refusal { kind: RefusalKind::Denied, .. })), "{refused:?}");
    let planner = garden.wear(&scarf("planner")).unwrap();
    assert!(holders(&planner, "main").is_empty());
}

#[test]
fn tend_settles_a_cell_another_session_holds_and_another_session_is_denied_naming_the_holder() {
    let garden = garden();
    let holder = garden.wear(&scarf("planner")).unwrap();
    block_on(claim(&holder, &cell("T-1"))).unwrap();
    let other = garden.wear(&scarf("planner")).unwrap();
    let denied = block_on(settle(&other, &cell("T-1"), Settle::Done));
    let Answer::Refused(Refusal { kind: RefusalKind::Denied, why }) = denied else { panic!("{denied:?}") };
    let Hand::Session(id) = &holder.caller().who else { panic!() };
    assert!(why.contains(id.as_str()), "{why}");
    let tend = garden.wear_as(&scarf("planner"), Hand::Tend).unwrap();
    let settled = block_on(settle(&tend, &cell("T-1"), Settle::Gone));
    assert!(matches!(settled, Answer::Done(_)), "{settled:?}");
    assert!(holders(&tend, "main").is_empty());
}

/// D3 as far as T6 meets it: `call` runs the plan tool over the toolset's one store; `start` answers
/// what `Verbs` answers once; after that, the run's next wait never ends, so a caller that drops the
/// call drops it there, as D3's cancel and deadline do.
struct Runtime {
    tools: Toolset,
    store: Arc<Mem>,
    gate: Option<Answer>,
    started: AtomicUsize,
}

impl Runtime {
    fn cx(gate: Option<Answer>, who: Hand) -> (Cx, Arc<Runtime>) {
        let runtime = Arc::new(Runtime { tools: plan::toolset(), store: Arc::default(), gate, started: AtomicUsize::new(0) });
        let caller = Caller { who, scarf: scarf("planner"), garden: "garden".parse().unwrap() };
        (Cx::new(runtime.clone(), caller, World::fake().world, Arc::new(Mem::default())), runtime)
    }
}

fn not_here<'a>() -> BoxFuture<'a, Answer> {
    ready(Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "not in this test".to_owned() })).boxed()
}

impl tend_sdk::Host for Runtime {
    fn call<'a>(&'a self, cx: &'a Cx, tool: &'a ToolId, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            if let Some(answer) = &self.gate {
                return answer.clone();
            }
            let found = self.tools.tools.iter().find(|candidate| &candidate.id() == tool).expect("a plan tool");
            let (run, _open) = cx.for_run(self.store.clone());
            run_tool(found.as_ref(), &run, input).await
        }
        .boxed()
    }
    fn hand_off<'a>(&'a self, _: &'a Cx, _: GardenId, _: RoleName, _: Work) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn start<'a>(&'a self, _: &'a Cx, _: &'a ScarfId, _: Brief, _: Option<&'a str>) -> BoxFuture<'a, Answer> {
        self.started.fetch_add(1, Ordering::SeqCst);
        ready(Answer::Done(Done::new("started", "session-77"))).boxed()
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
    fn verdict<'a>(&'a self, _: &'a Cx, _: &'a CheckId, _: tend_sdk::Settle) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn step<'a>(&'a self, _: &'a Cx, _: &'a str, work: BoxFuture<'a, ()>) -> BoxFuture<'a, ()> {
        match self.started.load(Ordering::SeqCst) {
            0 => work,
            _ => pending().boxed(),
        }
    }
    fn setting(&self, _: &Cx, id: &SettingId) -> Option<SettingValue> {
        let declared = self.tools.settings.iter().find(|s| &s.id == id)?;
        Some(SettingValue { chosen: None, default: declared.default.clone() })
    }
    fn told<'a>(&'a self, _: &'a SessionId) -> BoxFuture<'a, Result<Told, Refusal>> {
        futures::future::ready(Err(Refusal { kind: RefusalKind::Unreachable, why: "not in this test".to_owned() })).boxed()
    }
    fn roster(&self) -> Arc<Roster> {
        Arc::default()
    }
}

#[derive(Default)]
struct Mem(std::sync::Mutex<Map<String, Value>>);

impl Store for Mem {
    fn get(&self, key: &str) -> Option<Value> {
        self.0.lock().unwrap().get(key).cloned()
    }
    fn put(&self, key: &str, value: Value) -> Result<(), StoreFault> {
        self.0.lock().unwrap().insert(key.to_owned(), value);
        Ok(())
    }
    fn remove(&self, key: &str) -> Result<(), StoreFault> {
        self.0.lock().unwrap().remove(key);
        Ok(())
    }
    fn keys(&self) -> Vec<String> {
        self.0.lock().unwrap().keys().cloned().collect()
    }
    fn update(&self, key: &str, f: &mut dyn FnMut(&mut Option<Value>)) -> Result<(), StoreFault> {
        let mut values = self.0.lock().unwrap();
        let mut slot = values.get(key).cloned();
        f(&mut slot);
        match slot {
            Some(value) => values.insert(key.to_owned(), value),
            None => values.remove(key),
        };
        Ok(())
    }
}

#[test]
fn a_start_dropped_by_the_runtime_right_after_its_spawn_answered_still_records_its_holder() {
    let (cx, runtime) = Runtime::cx(None, Hand::Person);
    let (t1, builder, brief) = (cell("T-1"), scarf("builder"), Brief::new("build T-1"));
    {
        let mut call = pin!(start(&cx, &t1, &builder, &brief));
        let _ = call.as_mut().poll(&mut Context::from_waker(&noop_waker()));
    }
    assert_eq!(runtime.started.load(Ordering::SeqCst), 1);
    assert_eq!(holders(&cx, "main"), vec![("T-1".to_owned(), Hand::Session("session-77".parse().unwrap()))]);
    let again = block_on(start(&cx, &cell("T-1"), &scarf("builder"), &Brief::new("build T-1")));
    assert!(matches!(again, Answer::Done(_)), "{again:?}");
    assert_eq!(runtime.started.load(Ordering::SeqCst), 1, "the recorded holder is adopted, never a second one started");
}

#[test]
fn a_claim_the_gate_is_still_deciding_is_not_read_as_held() {
    let queued = Answer::Queued(Condition { waits_for: "the safety check to answer".to_owned(), on: Waits::Gate });
    let (cx, _) = Runtime::cx(Some(queued.clone()), Hand::Session("session-1".parse().unwrap()));
    assert!(block_on(claim(&cx, &cell("T-1"))).is_err());
    assert_eq!(block_on(settle(&cx, &cell("T-1"), Settle::Done)), queued);
    assert_eq!(block_on(start(&cx, &cell("T-1"), &scarf("builder"), &Brief::new("build T-1"))), queued);
}

#[test]
fn a_board_read_answers_the_routes_own_holders_only() {
    let garden = garden();
    let cx = garden.wear(&scarf("planner")).unwrap();
    block_on(claim(&cx, &CellRef { route: "other".to_owned(), ticket: "T-9".to_owned(), step: "build".to_owned() })).unwrap();
    block_on(claim(&cx, &cell("T-1"))).unwrap();
    assert_eq!(holders(&cx, "main"), vec![("T-1".to_owned(), cx.caller().who.clone())]);
}
