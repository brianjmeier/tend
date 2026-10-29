//! What every runtime test builds: a runtime over a fake world, fake admission and a fake gate,
//! and the log lines it wrote.
#![allow(dead_code, clippy::unwrap_used, clippy::expect_used)]

use std::fmt::Debug;
use std::future::Future;
use std::str::FromStr;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::task::Poll;

use futures::FutureExt;
use futures::future::{poll_fn, ready};
use serde_json::{Value, json};
use tend_runtime::{RuleTable, Runtime, ToolTable};
use tend_sdk::testing::{FakeAdmit, FakeJudge, FakeWorld, fixture};
use tend_sdk::{Admit, Answer, Caller, Done, Hand, Judge, Refusal, RefusalKind, Rule, Scarf, Tool, Toolset, Verdict};

pub fn id<T: FromStr<Err = E>, E: Debug>(text: &str) -> T {
    text.parse().unwrap()
}

/// A session wearing `scarf` in the one garden every test uses.
pub fn caller(session: &str, scarf: &str) -> Caller {
    Caller { who: Hand::Session(id(session)), scarf: id(scarf), garden: id("garden") }
}

pub fn allow() -> Verdict {
    Verdict::Allow { by: Hand::Person }
}

pub fn done(field: &str, value: Value) -> Answer {
    Answer::Done(Done::new(field, value))
}

pub fn refusal(answer: &Answer) -> &Refusal {
    match answer {
        Answer::Refused(refusal) => refusal,
        other => panic!("expected a refusal, got {other:?}"),
    }
}

pub fn kind(answer: &Answer) -> &RefusalKind {
    &refusal(answer).kind
}

/// A tool that counts the calls that reached it and answers each with its count.
pub fn counted(name: &str) -> (Arc<dyn Tool>, Arc<AtomicUsize>) {
    let reached = Arc::new(AtomicUsize::new(0));
    let counts = reached.clone();
    let tool = fixture::tool(name, move |_, _| ready(done("count", json!(counts.fetch_add(1, Ordering::SeqCst) + 1))).boxed());
    (tool, reached)
}

pub fn scarf(name: &str, tools: &[&str], rules: Vec<Arc<dyn Rule>>) -> Scarf {
    fixture::scarf(name, tools, rules)
}

pub struct Bed {
    pub fake: FakeWorld,
    pub admit: Arc<FakeAdmit>,
    pub judge: Arc<FakeJudge>,
    pub runtime: Runtime,
}

/// A runtime over a fake world, admitting every call and judging each with `judge`.
pub fn bed(tools: Vec<Arc<dyn Tool>>, scarves: Vec<Scarf>, judge: FakeJudge) -> Bed {
    let fake = FakeWorld::new();
    let admit = Arc::new(FakeAdmit::default());
    let judge = Arc::new(judge);
    let toolsets: Vec<Toolset> = vec![fixture::toolset(tools)];
    let runtime =
        Runtime::new(fake.world.clone(), ToolTable::new(toolsets), RuleTable::new(scarves), admit.clone() as Arc<dyn Admit>, judge.clone() as Arc<dyn Judge>);
    Bed { fake, admit, judge, runtime }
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

/// Runs `test` with a subscriber that keeps every log line, and answers its value and the lines.
pub fn logged<T>(test: impl FnOnce() -> T) -> (T, Vec<String>) {
    let kept = Kept::default();
    let writer = kept.clone();
    let subscriber = tracing_subscriber::fmt().with_writer(move || writer.clone()).with_ansi(false).without_time().with_target(false).finish();
    let value = tracing::subscriber::with_default(subscriber, test);
    let text = String::from_utf8(kept.0.lock().unwrap().clone()).unwrap();
    (value, text.lines().map(|line| line.trim().to_owned()).collect())
}

/// The lines at `level` (`WARN`, `ERROR`) that contain `words`.
pub fn lines<'a>(logs: &'a [String], level: &str, words: &str) -> Vec<&'a String> {
    logs.iter().filter(|line| line.starts_with(level) && line.contains(words)).collect()
}

/// Lets every other future in a `join` run once.
pub async fn yield_now() {
    let mut yielded = false;
    poll_fn(|cx| {
        if yielded {
            Poll::Ready(())
        } else {
            yielded = true;
            cx.waker().wake_by_ref();
            Poll::Pending
        }
    })
    .await;
}

pub fn run<T>(test: impl Future<Output = T>) -> T {
    futures::executor::block_on(test)
}
