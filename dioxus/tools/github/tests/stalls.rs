//! Detail reads that stall. The fake garden's HTTP answers at once, so these run `github.pulls`
//! in a small host whose GitHub stops answering after its scripted answers.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use common::{detail, heads, list_page, query};
use futures::FutureExt;
use futures::executor::block_on;
use github::{DETAIL_STALL, Fault, Item, pulls};
use serde_json::{Value, json};
use tend_sdk::testing::FakeWorld;
use tend_sdk::world::{Clock, FakeHttp, Http, HttpFault, HttpRequest, HttpResponse, Method};
use tend_sdk::{
    Answer, Ask, AskId, BoxFuture, Brief, Caller, CheckId, Cx, GardenId, Hand, Host, MonitorSpec, Push, Refusal, RefusalKind, RegionId, RoleName, Roster,
    ScarfId, SessionId, SettingId, SettingValue, Settle, Store, StoreFault, Told, Tool, ToolId, View, Work, run_tool,
};

/// GitHub that answers its scripted answers, then stops answering.
struct Stalling {
    scripted: FakeHttp,
    answers: AtomicUsize,
    sent: AtomicUsize,
}

impl Stalling {
    fn answer(&self, response: HttpResponse) {
        self.scripted.respond(Method::Post, common::GRAPHQL, Ok(response));
        self.answers.fetch_add(1, Ordering::SeqCst);
    }
}

impl Http for Stalling {
    fn send(&self, req: HttpRequest) -> BoxFuture<'_, Result<HttpResponse, HttpFault>> {
        let sent = self.sent.fetch_add(1, Ordering::SeqCst);
        match sent < self.answers.load(Ordering::SeqCst) {
            true => self.scripted.send(req),
            false => futures::future::pending().boxed(),
        }
    }
}

#[derive(Default)]
struct Mem(Mutex<BTreeMap<String, Value>>);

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

/// Runs `github.pulls` over one store, with the token given; every other verb is refused.
struct OneTool {
    store: Arc<Mem>,
}

fn not_here<'a>() -> BoxFuture<'a, Answer> {
    futures::future::ready(Answer::Refused(tend_sdk::Refusal { kind: RefusalKind::Denied, why: "not in this host".to_owned() })).boxed()
}

impl Host for OneTool {
    fn call<'a>(&'a self, cx: &'a Cx, _tool: &'a ToolId, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let tools = github::toolset().tools;
            let (run, _open) = cx.for_run(self.store.clone());
            run_tool(tools[0].as_ref() as &dyn Tool, &run, input).await
        }
        .boxed()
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
    fn mail<'a>(&'a self, _: &'a Cx, _: SessionId, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn verdict<'a>(&'a self, _: &'a Cx, _: &'a CheckId, _: Settle) -> BoxFuture<'a, Answer> {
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
        (id.as_str() == "github.token").then(|| SettingValue { chosen: Some(json!("t0ken")), default: Value::Null })
    }
}

fn host() -> (FakeWorld, Arc<Stalling>, Cx) {
    let fake = FakeWorld::new();
    let http = Arc::new(Stalling { scripted: FakeHttp::default(), answers: AtomicUsize::new(0), sent: AtomicUsize::new(0) });
    let mut world = fake.world.clone();
    world.http = http.clone();
    let caller = Caller { who: Hand::Tend, scarf: common::scarf("lander"), garden: "garden".parse().unwrap() };
    let store = Arc::new(Mem::default());
    let cx = Cx::new(Arc::new(OneTool { store: store.clone() }), caller, world, store);
    (fake, http, cx)
}

// traces: T2 keep "four at a time"
#[test]
fn detail_reads_run_four_at_a_time() {
    let (fake, http, cx) = host();
    http.answer(list_page(&[(1, 1), (2, 1), (3, 1), (4, 1), (5, 1), (6, 1)]));
    let mut pass = Box::pin(pulls(&cx, query()));

    let (first, second) = block_on(async {
        assert!(futures::poll!(&mut pass).is_pending());
        let first = http.sent.load(Ordering::SeqCst) - 1;
        fake.clock.advance(DETAIL_STALL);
        assert!(futures::poll!(&mut pass).is_pending());
        (first, http.sent.load(Ordering::SeqCst) - 1)
    });
    fake.clock.advance(DETAIL_STALL);
    let items = block_on(pass).unwrap();

    assert_eq!((first, second), (4, 6));
    assert!(items.iter().all(|item| matches!(item, Item::Failed { fault: Fault::Timeout, .. })));
}

// traces: T2 not "KI-21 and KI-B: a pass failed by one item"
#[test]
fn a_pass_of_thirteen_stalled_details_answers_within_the_tool_deadline() {
    let (fake, http, cx) = host();
    let listed: Vec<(u64, u32)> = (1..=13).map(|number| (number, 1)).collect();
    http.answer(list_page(&listed));
    let mut pass = Box::pin(pulls(&cx, query()));

    let (step, mut waited) = (std::time::Duration::from_secs(1), std::time::Duration::ZERO);
    let answered = block_on(async {
        loop {
            if let std::task::Poll::Ready(answered) = futures::poll!(&mut pass) {
                return answered;
            }
            fake.clock.advance(step);
            waited += step;
        }
    });

    let items = answered.unwrap();
    assert!(waited < tend_sdk::TOOL_DEADLINE, "answered after {waited:?}");
    assert_eq!(items.len(), 13);
    assert!(items.iter().all(|item| matches!(item, Item::Failed { fault: Fault::Timeout, .. })));
}

// traces: T2 keep "a stalled detail read keeps that PR's last detail this pass"
#[test]
fn a_stalled_detail_read_keeps_the_prs_last_detail_this_pass() {
    let (fake, http, cx) = host();
    http.answer(list_page(&[(1, 1), (2, 1)]));
    http.answer(detail(1, 1));
    http.answer(detail(2, 1));
    block_on(pulls(&cx, query())).unwrap();
    let first_read = fake.clock.wall();
    fake.clock.advance(std::time::Duration::from_secs(60));
    http.answer(list_page(&[(1, 2), (2, 2)]));
    http.answer(detail(1, 2));
    let mut pass = Box::pin(pulls(&cx, query()));

    block_on(async { assert!(futures::poll!(&mut pass).is_pending()) });
    fake.clock.advance(DETAIL_STALL);
    let items = block_on(pass).unwrap();

    assert_eq!(heads(&items), vec![common::head(1, 2), common::head(2, 1)]);
    assert!(matches!(items[1], Item::Read { read_at, .. } if read_at == first_read), "the kept detail says when it was read");
    assert!(!items[1].caught_up(first_read));
}
