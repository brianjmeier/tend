#![allow(dead_code, clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::world::{Bytes, HttpResponse, Method, World};
use tend_sdk::{
    Answer, Ask, AskId, BoxFuture, Brief, Caller, CheckId, Cx, GardenId, Hand, Host, MonitorSpec, Push, Refusal, RefusalKind, RegionId, RoleName, Roster,
    ScarfId, SessionId, SettingId, SettingValue, Settle, Store, StoreFault, Told, ToolId, View, Work, run_tool,
};

pub const LINEAR: &str = "https://api.linear.app/graphql";

pub fn garden() -> Garden {
    let garden =
        Garden::new(vec![tickets::toolset()], vec![fixture::scarf("plan", &["tickets.rows", "tickets.led", "tickets.file", "tickets.closed"], Vec::new())]);
    garden.choose(SettingId::parse("linear.token").unwrap(), json!("lin_key"));
    garden
}

pub fn wear(garden: &Garden) -> Cx {
    garden.wear(&"plan".parse::<ScarfId>().unwrap()).unwrap()
}

pub fn ok(body: Value) -> HttpResponse {
    HttpResponse { status: 200, headers: Vec::new(), body: Bytes::from(body.to_string()) }
}

pub fn answer(world: &FakeWorld, body: Value) {
    world.http.respond(Method::Post, LINEAR, Ok(ok(body)));
}

pub fn created(identifier: &str) -> Value {
    json!({ "data": { "issueCreate": { "success": true, "issue": { "id": format!("uuid-{identifier}"), "identifier": identifier } } } })
}

/// The JSON body of the `n`th request sent to Linear.
pub fn sent(world: &FakeWorld, n: usize) -> Value {
    serde_json::from_slice(&world.http.sent()[n].body).unwrap()
}

#[derive(Default)]
pub struct Mem(pub Mutex<BTreeMap<String, Value>>);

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

/// Runs the ticket tools over one store a test can seed and read; every other verb is refused.
struct Tickets {
    store: Arc<Mem>,
}

fn not_here<'a>() -> BoxFuture<'a, Answer> {
    futures::future::ready(Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "not in this host".to_owned() })).boxed()
}

impl Host for Tickets {
    fn call<'a>(&'a self, cx: &'a Cx, tool: &'a ToolId, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let tools = tickets::toolset().tools;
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
        (id.as_str() == "linear.token").then(|| SettingValue { chosen: Some(json!("lin_key")), default: Value::Null })
    }
}

/// The refusal a call answered; any other answer fails the test.
pub fn refused(answer: Answer) -> Refusal {
    let Answer::Refused(refusal) = answer else { panic!("{answer:?}") };
    refusal
}

/// A context whose ticket tools keep their filings in the store this answers.
pub fn hosted() -> (FakeWorld, Arc<Mem>, Cx) {
    let fake = FakeWorld::new();
    let (store, cx) = hosted_in(fake.world.clone());
    (fake, store, cx)
}

/// `hosted` in `world`.
pub fn hosted_in(world: World) -> (Arc<Mem>, Cx) {
    let store = Arc::new(Mem::default());
    let caller = Caller { who: Hand::Tend, scarf: "plan".parse().unwrap(), garden: "garden".parse().unwrap() };
    let cx = Cx::new(Arc::new(Tickets { store: store.clone() }), caller, world, store.clone());
    (store, cx)
}

/// Where a test's log lines go.
#[derive(Clone, Default)]
struct Kept(Arc<Mutex<Vec<u8>>>);

impl std::io::Write for Kept {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Runs `test` keeping every log line, and answers its value and the lines.
pub fn logged<T>(test: impl FnOnce() -> T) -> (T, Vec<String>) {
    let kept = Kept::default();
    let writer = kept.clone();
    let subscriber = tracing_subscriber::fmt().with_writer(move || writer.clone()).with_ansi(false).without_time().with_target(false).finish();
    let value = tracing::subscriber::with_default(subscriber, test);
    let text = String::from_utf8(kept.0.lock().unwrap().clone()).unwrap();
    (value, text.lines().map(|line| line.trim().to_owned()).collect())
}
