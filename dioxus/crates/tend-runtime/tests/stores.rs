#![allow(clippy::unwrap_used, clippy::expect_used)]
//! Every store is kept for the next daemon: this one lets go of the document, the next opens it.

mod common;

use std::path::Path;
use std::sync::Arc;

use common::{allow, caller, id, ports};
use futures::FutureExt;
use serde_json::{Value, json};
use tend_repo::FakeRepo;
use tend_runtime::{RuleTable, Runtime, ToolTable};
use tend_sdk::testing::{FakeAdmit, FakeJudge, FakeRoster, FakeVerbs, FakeWords, FakeWorld, fixture};
use tend_sdk::{Answer, Caller, Done, Event, EventKind, Hand, Outcome, Scarf, Tool, Toolset};
use tend_state::Writer;

const STATE: &str = "/state";

fn bump(name: &str) -> Arc<dyn Tool> {
    fixture::tool(name, |cx, _| {
        async move {
            let mut count = 0;
            cx.store()
                .update("count", &mut |slot| {
                    count = slot.as_ref().and_then(Value::as_u64).unwrap_or_default() + 1;
                    *slot = Some(json!(count));
                })
                .unwrap();
            Answer::Done(Done::new("count", count))
        }
        .boxed()
    })
}

fn wipe(name: &str) -> Arc<dyn Tool> {
    fixture::tool(name, |cx, _| {
        async move {
            cx.store().remove("count").unwrap();
            Answer::Done(Done::new("wiped", true))
        }
        .boxed()
    })
}

fn set(name: &str, tools: Vec<Arc<dyn Tool>>) -> Toolset {
    Toolset { id: id(name), ..fixture::toolset(tools) }
}

fn noted() -> Scarf {
    let note = fixture::rule("note", &[EventKind::Started], |cx, _| {
        async move {
            cx.store().put("noted", json!(true)).unwrap();
            Outcome::Settled
        }
        .boxed()
    });
    fixture::scarf("noter", &[], vec![note])
}

/// One daemon's runtime, over the state folder it holds.
struct Daemon {
    fake: FakeWorld,
    writer: Arc<Writer>,
    runtime: Runtime,
}

async fn daemon(fake: FakeWorld, toolsets: Vec<Toolset>) -> Daemon {
    let writer = Arc::new(Writer::open(Path::new(STATE), &fake.world).await.unwrap().0);
    let roster = FakeRoster::new(Vec::new());
    let (verbs, words) = (Arc::new(FakeVerbs::answering(Answer::Done(Done::new("acted", true)))), Arc::new(FakeWords::new(roster.clone())));
    let ports = ports(Arc::new(FakeAdmit::default()), Arc::new(FakeJudge::answering(allow())), &roster, &FakeRepo::default(), verbs, words);
    let runtime = Runtime::new(fake.world.clone(), ToolTable::new(toolsets), RuleTable::new(vec![noted()], None).unwrap(), ports, writer.clone());
    Daemon { fake, writer, runtime }
}

impl Daemon {
    /// The next daemon: this one lets go of the document and the next opens it.
    async fn next(self, toolsets: Vec<Toolset>) -> Daemon {
        self.writer.let_go();
        daemon(self.fake, toolsets).await
    }

    async fn count(&self, tool: &str) -> Answer {
        self.runtime.call(caller("s-1", "worker"), &id(tool), json!({})).await
    }

    fn kept(&self, prefix: &str) -> usize {
        self.writer.watch().borrow().keys(prefix).count()
    }
}

fn counted(answer: &Answer) -> u64 {
    let Answer::Done(done) = answer else { panic!("{answer:?}") };
    done.fields()["count"].as_u64().unwrap()
}

#[tokio::test]
async fn a_read_of_a_toolsets_state_sees_what_its_calls_kept_and_what_it_forgets_is_gone_from_the_next_daemon() {
    let tools = || vec![set("counter", vec![bump("counter.bump")])];
    let first = daemon(FakeWorld::new(), tools()).await;
    first.count("counter.bump").await;
    let counter = id("counter");

    let read = first.runtime.reading(caller("s-1", "worker"), &counter);
    assert_eq!(read.store().get("count"), Some(json!(1)));

    read.store().remove("count").unwrap();
    first.runtime.keep(&counter).await;
    let second = first.next(tools()).await;
    assert_eq!(second.runtime.reading(caller("s-1", "worker"), &id("counter")).store().get("count"), None);
}

// traces: D3 keep "Every toolset's store and every scarf's in a garden is kept over the state writer"
#[tokio::test]
async fn a_toolsets_store_is_kept_by_the_time_its_call_answers_and_the_next_daemon_reads_it() {
    let tools = || vec![set("counter", vec![bump("counter.bump"), wipe("counter.wipe")])];
    let first = daemon(FakeWorld::new(), tools()).await;
    first.count("counter.bump").await;

    assert_eq!(first.kept("stores/toolset/counter"), 1, "the call answered before what it wrote landed");
    let second = first.next(tools()).await;
    assert_eq!(counted(&second.count("counter.bump").await), 2, "the next daemon lost the store");

    second.count("counter.wipe").await;
    let third = second.next(tools()).await;
    assert_eq!(counted(&third.count("counter.bump").await), 1, "a key removed came back");
}

// traces: D3 keep "Every toolset's store and every scarf's in a garden is kept over the state writer"
#[tokio::test]
async fn a_toolset_keeps_its_store_when_the_toolsets_come_in_another_order() {
    let (a, b) = (|| set("a", vec![bump("a.bump")]), || set("b", vec![bump("b.bump")]));
    let first = daemon(FakeWorld::new(), vec![a(), b()]).await;
    first.count("a.bump").await;

    let second = first.next(vec![b(), a()]).await;

    assert_eq!(counted(&second.count("a.bump").await), 2);
    assert_eq!(counted(&second.count("b.bump").await), 1, "one toolset read another's store");
}

// traces: D3 keep "Every toolset's store and every scarf's in a garden is kept over the state writer"
#[tokio::test]
async fn a_scarfs_store_in_a_garden_is_kept_and_another_gardens_is_its_own() {
    let wearer = |garden: &str| Caller { who: Hand::Tend, scarf: id("noter"), garden: id(garden) };
    let first = daemon(FakeWorld::new(), Vec::new()).await;
    let ran = first.runtime.emit(&wearer("billing"), Event::Started).await;
    assert!(matches!(ran[..], [(_, Outcome::Settled)]), "{ran:?}");
    assert_eq!(first.kept("stores/scarf/billing/noter"), 1, "the run answered before what it wrote landed");

    let second = first.next(Vec::new()).await;

    assert_eq!(second.runtime.cx(wearer("billing")).store().get("noted"), Some(json!(true)));
    assert_eq!(second.runtime.cx(wearer("docs")).store().get("noted"), None, "one garden read another's");
}

// traces: D3 keep "Every toolset's store and every scarf's in a garden is kept over the state writer"
#[tokio::test]
async fn a_write_outside_any_run_lands_soon_after_it() {
    let first = daemon(FakeWorld::new(), Vec::new()).await;
    let wearer = Caller { who: Hand::Tend, scarf: id("noter"), garden: id("billing") };

    let cx = first.runtime.cx(wearer.clone());
    cx.store().put("said", json!("so")).unwrap();
    cx.store().put("and", json!("this")).unwrap();
    tokio::task::yield_now().await;
    let before = first.writer.watch().borrow().revision();
    first.fake.clock.advance(std::time::Duration::from_secs(1));
    for _ in 0..20 {
        tokio::task::yield_now().await;
    }
    assert_eq!(first.kept("stores/scarf/billing/noter"), 2, "a write outside any run did not land");
    assert!(first.writer.watch().borrow().revision() > before);

    let second = first.next(Vec::new()).await;
    assert_eq!(second.runtime.cx(wearer).store().get("said"), Some(json!("so")));
}

// traces: D3 keep "Every toolset's store and every scarf's in a garden is kept over the state writer"
#[tokio::test]
async fn a_write_the_document_refused_leaves_the_answer_standing_and_any_key_text_is_kept() {
    let keyed = fixture::tool("keys.long", |cx, _| {
        async move {
            cx.store().put(&"note/418 héllo ".repeat(40), json!(1)).unwrap();
            Answer::Done(Done::new("count", 1))
        }
        .boxed()
    });
    let tools = move || vec![set("keys", vec![keyed.clone()])];
    let first = daemon(FakeWorld::new(), tools()).await;
    first.count("keys.long").await;
    let second = first.next(tools()).await;
    assert_eq!(second.kept("stores/toolset/keys"), 1, "a key of any text is kept");

    second.writer.let_go();
    let answer = second.count("keys.long").await;

    assert_eq!(counted(&answer), 1, "a write the document refused took the answer with it");
}
