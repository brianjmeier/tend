//! What a board read touches. The fake garden's store counts nothing, so these run the plan tools
//! in a small host whose store keeps every key it was asked for.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::task::Poll;

use futures::FutureExt;
use futures::executor::block_on;
use futures::future::{join, poll_fn};
use plan::{CellRef, Settle, board, claim, settle, start};
use serde_json::{Value, json};
use tend_sdk::testing::FakeWorld;
use tend_sdk::{
    Answer, Ask, AskId, BoxFuture, Brief, Caller, CheckId, Cx, Done, GardenId, Hand, Host, MonitorSpec, Push, Refusal, RefusalKind, RegionId, RoleName, Roster,
    ScarfId, SessionId, SettingId, SettingValue, Settle as Verdicted, Store, StoreFault, Told, ToolId, View, Work, run_tool,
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
    fn update(&self, key: &str, f: &mut dyn FnMut(&mut Option<Value>)) -> Result<(), StoreFault> {
        let mut values = self.values.lock().unwrap();
        let mut slot = values.get(key).cloned();
        f(&mut slot);
        match slot {
            Some(value) => values.insert(key.to_owned(), value),
            None => values.remove(key),
        };
        Ok(())
    }
}

/// Runs the plan tools over one shared store, as D3 does for calls it serves side by side. A start
/// yields once before it answers, so two starts joined interleave across it.
struct Plans {
    store: Arc<Counting>,
    started: AtomicUsize,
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
    fn start<'a>(&'a self, _: &'a Cx, _: &'a ScarfId, _: Brief, _: Option<&'a str>) -> BoxFuture<'a, Answer> {
        let mut yielded = false;
        let yield_once = poll_fn(move |task| {
            if yielded {
                return Poll::Ready(());
            }
            yielded = true;
            task.waker().wake_by_ref();
            Poll::Pending
        });
        async move {
            yield_once.await;
            let n = self.started.fetch_add(1, Ordering::SeqCst) + 1;
            Answer::Done(Done::new("started", format!("session-{n}")))
        }
        .boxed()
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
    fn squash<'a>(&'a self, _: &'a Cx, _: tend_sdk::world::Branch, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn verdict<'a>(&'a self, _: &'a Cx, _: &'a CheckId, _: Verdicted) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn step<'a>(&'a self, _: &'a Cx, _: &'a str, work: BoxFuture<'a, ()>) -> BoxFuture<'a, ()> {
        work
    }
    fn told<'a>(&'a self, _: &'a SessionId) -> BoxFuture<'a, Result<Told, Refusal>> {
        futures::future::ready(Err(Refusal { kind: RefusalKind::Denied, why: "not in this host".to_owned() })).boxed()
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
    let cx = Cx::new(Arc::new(Plans { store: store.clone(), started: AtomicUsize::new(0) }), caller, fake.world.clone(), store.clone());
    for ticket in 0..300 {
        block_on(claim(&cx, &cell("big", ticket))).unwrap();
        block_on(settle(&cx, &cell("big", ticket), Settle::Done));
    }
    block_on(claim(&cx, &cell("small", 1))).unwrap();
    store.read.lock().unwrap().clear();

    let small = block_on(board(&cx, "small")).unwrap();

    assert_eq!(small.held.len(), 1);
    assert_eq!(*store.read.lock().unwrap(), vec!["route:garden/small".to_owned()]);
}

// traces: T6 keep "a live session already named for the cell is adopted, never a second one started (UPK-179)"
#[test]
fn two_starts_of_one_cell_side_by_side_spawn_once() {
    let fake = FakeWorld::new();
    let store = Arc::new(Counting::default());
    let host = Arc::new(Plans { store: store.clone(), started: AtomicUsize::new(0) });
    let caller = Caller { who: Hand::Person, scarf: "plan".parse().unwrap(), garden: "garden".parse().unwrap() };
    let cx = Cx::new(host.clone(), caller, fake.world.clone(), store);
    let (builder, brief) = ("builder".parse().unwrap(), Brief::new("Build THE-1."));

    let (first, second) = block_on(join(start(&cx, &cell("main", 1), &builder, &brief), start(&cx, &cell("main", 1), &builder, &brief)));

    assert_eq!(host.started.load(Ordering::SeqCst), 1);
    assert!(matches!(first, Answer::Done(_)), "{first:?}");
    assert!(matches!(second, Answer::Queued(_)), "{second:?}");
    let held = block_on(board(&cx, "main")).unwrap().held;
    assert_eq!(held.iter().map(|held| held.holder.clone()).collect::<Vec<_>>(), vec![Hand::Session("session-1".parse().unwrap())]);
    assert!(matches!(block_on(start(&cx, &cell("main", 1), &builder, &brief)), Answer::Done(_)), "the started session is adopted");
    assert_eq!(host.started.load(Ordering::SeqCst), 1);
}
