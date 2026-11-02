//! Two steps of one item served side by side, as D3 serves calls: a host whose ask yields once,
//! over a store that keeps each update whole.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::task::Poll;
use std::time::Duration;

use futures::FutureExt;
use futures::executor::block_on;
use futures::future::{join, poll_fn, ready};
use serde_json::{Value, json};
use tend_sdk::testing::FakeWorld;
use tend_sdk::world::{Branch, CommitId, World};
use tend_sdk::{
    Answer, Ask, AskId, BoxFuture, Brief, Caller, CheckId, Condition, Cx, GardenId, Hand, MonitorSpec, Push, Refusal, RefusalKind, RegionId, RoleName, Roster,
    ScarfId, SessionId, SettingId, SettingValue, Settle, Store, StoreFault, Told, ToolId, View, Waits, Work,
};
use unblock::{Holder, ItemId, Rung, StuckReason, WorkRef};

const A: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

/// Records each ask and answers it after yielding once; the first is refused when `refuse_first`.
#[derive(Default)]
struct Asks {
    asked: Mutex<Vec<Ask>>,
    refuse_first: bool,
}

fn elsewhere<'a>() -> BoxFuture<'a, Answer> {
    ready(Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "not in this test".to_owned() })).boxed()
}

impl tend_sdk::Host for Asks {
    fn call<'a>(&'a self, _: &'a Cx, _: &'a ToolId, _: Value) -> BoxFuture<'a, Answer> {
        elsewhere()
    }
    fn hand_off<'a>(&'a self, _: &'a Cx, _: GardenId, _: RoleName, _: Work) -> BoxFuture<'a, Answer> {
        elsewhere()
    }
    fn start<'a>(&'a self, _: &'a Cx, _: &'a ScarfId, _: Brief, _: Option<&'a str>) -> BoxFuture<'a, Answer> {
        elsewhere()
    }
    fn end<'a>(&'a self, _: &'a Cx, _: &'a SessionId, _: String) -> BoxFuture<'a, Answer> {
        elsewhere()
    }
    fn ask<'a>(&'a self, _: &'a Cx, ask: Ask) -> BoxFuture<'a, Answer> {
        let mut asked = self.asked.lock().unwrap();
        let id = ask.id.clone();
        asked.push(ask);
        let refused = self.refuse_first && asked.len() == 1;
        drop(asked);
        let mut yielded = false;
        poll_fn(move |task| {
            if yielded && refused {
                return Poll::Ready(Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "the person's devices are away".to_owned() }));
            }
            if yielded {
                return Poll::Ready(Answer::Queued(Condition { waits_for: "the person to answer".to_owned(), on: Waits::Ask(id.clone()) }));
            }
            yielded = true;
            task.waker().wake_by_ref();
            Poll::Pending
        })
        .boxed()
    }
    fn withdraw<'a>(&'a self, _: &'a Cx, _: &'a AskId, _: String) -> BoxFuture<'a, Answer> {
        elsewhere()
    }
    fn mail<'a>(&'a self, _: &'a Cx, _: SessionId, _: String) -> BoxFuture<'a, Answer> {
        elsewhere()
    }
    fn draw<'a>(&'a self, _: &'a Cx, _: RegionId, _: View) -> BoxFuture<'a, Answer> {
        elsewhere()
    }
    fn monitor<'a>(&'a self, _: &'a Cx, _: MonitorSpec) -> BoxFuture<'a, Answer> {
        elsewhere()
    }
    fn unmonitor<'a>(&'a self, _: &'a Cx, _: &'a tend_sdk::MonitorId) -> BoxFuture<'a, Answer> {
        elsewhere()
    }
    fn monitors(&self, _: &Cx) -> Vec<(tend_sdk::MonitorId, MonitorSpec)> {
        Vec::new()
    }
    fn push<'a>(&'a self, _: &'a Cx, _: Push) -> BoxFuture<'a, Answer> {
        elsewhere()
    }
    fn squash<'a>(&'a self, _: &'a Cx, _: Branch, _: String) -> BoxFuture<'a, Answer> {
        elsewhere()
    }
    fn verdict<'a>(&'a self, _: &'a Cx, _: &'a CheckId, _: Settle) -> BoxFuture<'a, Answer> {
        elsewhere()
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

/// Holds its lock through an update, as every host's store must.
#[derive(Default)]
struct Whole(Mutex<BTreeMap<String, Value>>);

impl Store for Whole {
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
        let mut slot = values.remove(key);
        f(&mut slot);
        if let Some(value) = slot {
            values.insert(key.to_owned(), value);
        }
        Ok(())
    }
}

/// A quiet holder's step on its brief's head, over `host`, on a clock past `QUIET`.
fn quiet_step(host: Arc<Asks>) -> (Cx, Value) {
    let caller = Caller { who: Hand::Session("session-1".parse().unwrap()), scarf: "lander".parse().unwrap(), garden: "garden".parse().unwrap() };
    let quiet = Holder {
        session: "session-9".parse().unwrap(),
        running: false,
        reported: false,
        open_ask: false,
        parked: false,
        idle_since: FakeWorld::START,
        briefed_at: CommitId::parse(A).unwrap(),
    };
    let fake = World::fake();
    fake.clock.advance(Duration::from_secs(10 * 60));
    let item = WorkRef { item: ItemId::parse("o/r#4101").unwrap(), head: CommitId::parse(A).unwrap(), holder: Some(quiet) };
    (Cx::new(host, caller, fake.world, Arc::new(Whole::default())), json!({ "item": item, "why": StuckReason::Quiet }))
}

fn rung(answer: Answer) -> Option<Value> {
    answer.into_done().ok().and_then(|done| done.fields().get("step").cloned())
}

// traces: T5 test "an unmoved head asks once"
#[test]
fn two_steps_of_one_quiet_item_side_by_side_ask_once() {
    let host = Arc::new(Asks::default());
    let (cx, input) = quiet_step(host.clone());
    let step = &unblock::toolset().tools[0];

    let (first, second) = block_on(join(step.call(&cx, input.clone()), step.call(&cx, input)));

    assert_eq!((rung(first), rung(second)), (Some(json!(Rung::Asked)), Some(json!(Rung::Asked))));
    assert_eq!(host.asked.lock().unwrap().len(), 1, "one ask for the item and reason");
}

// traces: T5 test "an unmoved head asks once"
#[test]
fn a_refused_ask_is_asked_again_on_the_next_step() {
    let host = Arc::new(Asks { refuse_first: true, ..Asks::default() });
    let (cx, input) = quiet_step(host.clone());
    let step = &unblock::toolset().tools[0];

    let refused = block_on(step.call(&cx, input.clone()));
    let again = block_on(step.call(&cx, input));

    assert!(matches!(refused, Answer::Refused(_)), "{refused:?}");
    assert_eq!(rung(again), Some(json!(Rung::Asked)));
    assert_eq!(host.asked.lock().unwrap().len(), 2);
}
