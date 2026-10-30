//! What a board read touches. The fake garden's store counts nothing, so these run the plan tools
//! in a small host whose store keeps every key it was asked for.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::executor::block_on;
use plan::{CellRef, Settle, board, claim, settle};
use serde_json::{Value, json};
use tend_sdk::testing::FakeWorld;
use tend_sdk::{
    Answer, Ask, AskId, BoxFuture, Brief, Caller, CheckId, Cx, GardenId, Hand, Host, MonitorSpec, Push, Refusal, RefusalKind, RegionId, RoleName, Roster,
    ScarfId, SessionId, SettingId, SettingValue, Settle as Verdicted, Store, StoreFault, ToolId, View, Work, run_tool,
};

#[derive(Default)]
struct Counting {
    values: Mutex<BTreeMap<String, Value>>,
    read: Mutex<Vec<String>>,
}

impl Store for Counting {
    fn get(&self, key: &str) -> Option<Value> {
        self.read.lock().unwrap().push(key.to_owned());
        self.values.lock().unwrap().get(key).cloned()
    }
    fn put(&self, key: &str, value: Value) -> Result<(), StoreFault> {
        self.values.lock().unwrap().insert(key.to_owned(), value);
        Ok(())
    }
    fn remove(&self, key: &str) -> Result<(), StoreFault> {
        self.values.lock().unwrap().remove(key);
        Ok(())
    }
    fn keys(&self) -> Vec<String> {
        self.values.lock().unwrap().keys().cloned().collect()
    }
}

struct Plans {
    store: Arc<Counting>,
}

fn not_here<'a>() -> BoxFuture<'a, Answer> {
    futures::future::ready(Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "not in this host".to_owned() })).boxed()
}

impl Host for Plans {
    fn call<'a>(&'a self, cx: &'a Cx, tool: &'a ToolId, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let tools = plan::toolset().tools;
            let Some(found) = tools.iter().find(|each| &each.id() == tool) else { return not_here().await };
            let (run, _open) = cx.for_run(self.store.clone());
            run_tool(found.as_ref(), &run, input).await
        }
        .boxed()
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
    fn squash<'a>(&'a self, _: &'a Cx, _: tend_sdk::world::Branch, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn verdict<'a>(&'a self, _: &'a Cx, _: &'a CheckId, _: Verdicted) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn step<'a>(&'a self, _: &'a Cx, _: &'a str, work: BoxFuture<'a, ()>) -> BoxFuture<'a, ()> {
        work
    }
    fn roster(&self) -> Arc<Roster> {
        Arc::default()
    }
    fn setting(&self, _: &Cx, id: &SettingId) -> Option<SettingValue> {
        (id == &plan::columns_id()).then(|| SettingValue { chosen: None, default: json!({}) })
    }
}

fn cell(route: &str, ticket: usize) -> CellRef {
    CellRef { route: route.to_owned(), ticket: format!("THE-{ticket}"), step: "build".to_owned() }
}

// traces: T6 keep "Settled assignments and receipts are indexed by route once per revision; a board read touches only its own route"
#[test]
fn a_board_read_touches_only_its_own_route() {
    let fake = FakeWorld::new();
    let store = Arc::new(Counting::default());
    let caller = Caller { who: Hand::Tend, scarf: "plan".parse().unwrap(), garden: "garden".parse().unwrap() };
    let cx = Cx::new(Arc::new(Plans { store: store.clone() }), caller, fake.world.clone(), store.clone());
    for ticket in 0..300 {
        block_on(claim(&cx, &cell("big", ticket))).unwrap();
        block_on(settle(&cx, &cell("big", ticket), Settle::Done));
    }
    block_on(claim(&cx, &cell("small", 1))).unwrap();
    store.read.lock().unwrap().clear();

    let small = block_on(board(&cx, "small")).unwrap();

    assert_eq!(small.held.len(), 1);
    assert_eq!(*store.read.lock().unwrap(), vec!["route:small".to_owned()]);
}
