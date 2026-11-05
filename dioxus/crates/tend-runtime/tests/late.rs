//! A read the checker allows after its call stopped waiting runs then, and its answer is mailed.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use common::*;
use futures::FutureExt;
use futures::future::ready;
use serde_json::{Value, json};
use tend_sdk::testing::FakeJudge;
use tend_sdk::{Answer, BoxFuture, Cx, Hand, Judgment, Schema, Tool, ToolId, Verb, Verdict, Waits};

/// A tool that only reads, counting the calls that reached it.
struct Reads(Arc<AtomicUsize>);

impl Tool for Reads {
    fn id(&self) -> ToolId {
        id("peek")
    }

    fn input(&self) -> Schema {
        Schema(json!({ "type": "object" }))
    }

    fn call<'a>(&'a self, _: &'a Cx, _: Value) -> BoxFuture<'a, Answer> {
        ready(done("seen", json!(self.0.fetch_add(1, Ordering::SeqCst) + 1))).boxed()
    }

    fn only_reads(&self) -> bool {
        true
    }
}

fn pending() -> Judgment {
    Judgment::Pending { why: "make the same call again later".to_owned() }
}

async fn settle() {
    for _ in 0..200 {
        tokio::task::yield_now().await;
    }
}

fn mails(bed: &Bed) -> Vec<(Hand, String)> {
    let mailed = bed.verbs.asked().into_iter().filter_map(|(caller, verb)| match verb {
        Verb::Mail { body, .. } => Some((caller.who, body)),
        _ => None,
    });
    mailed.collect()
}

// traces: D3 keep "A read the checker allows after its call stopped waiting runs once and its answer is mailed"
#[tokio::test]
async fn a_read_allowed_late_runs_once_and_its_answer_is_mailed_in_tends_voice() {
    let reached = Arc::new(AtomicUsize::new(0));
    let bed = bed(vec![Arc::new(Reads(reached.clone()))], vec![scarf("worker", &["peek"], vec![])], FakeJudge::answering(pending()).late(allow()));

    let answer = bed.runtime.call(caller("s-1", "worker"), &id("peek"), json!({ "item": 7 })).await;
    let Answer::Queued(waits) = answer else { panic!("{answer:?}") };
    assert_eq!(waits.on, Waits::Gate);
    assert!(waits.waits_for.contains("mails you its answer") && waits.waits_for.contains("Do not make it again"), "{}", waits.waits_for);

    settle().await;
    assert_eq!(reached.load(Ordering::SeqCst), 1, "the read ran once");
    let mailed = mails(&bed);
    assert_eq!(mailed.len(), 1, "{mailed:?}");
    assert_eq!(mailed[0].0, Hand::Tend);
    assert!(mailed[0].1.starts_with("The checker allowed `peek {\"item\":7}` after your call stopped waiting; here is its answer:"), "{}", mailed[0].1);
}

#[tokio::test]
async fn a_read_refused_late_runs_not_and_the_refusal_is_mailed() {
    let reached = Arc::new(AtomicUsize::new(0));
    let refuse = Verdict::Refuse { reason: "not yours".to_owned(), by: Hand::Person };
    let bed = bed(vec![Arc::new(Reads(reached.clone()))], vec![scarf("worker", &["peek"], vec![])], FakeJudge::answering(pending()).late(refuse));

    bed.runtime.call(caller("s-1", "worker"), &id("peek"), json!({})).await;
    settle().await;
    assert_eq!(reached.load(Ordering::SeqCst), 0);
    assert!(mails(&bed)[0].1.contains("refused `peek {}` after your call stopped waiting: not yours"));
}

#[tokio::test]
async fn late_reads_of_one_session_reach_it_as_one_mail() {
    let reached = Arc::new(AtomicUsize::new(0));
    let bed = bed(vec![Arc::new(Reads(reached.clone()))], vec![scarf("worker", &["peek"], vec![])], FakeJudge::answering(pending()).late(allow()));

    let peek: ToolId = id("peek");
    let (first, second) = futures::join!(
        bed.runtime.call(caller("s-1", "worker"), &peek, json!({ "item": 1 })),
        bed.runtime.call(caller("s-1", "worker"), &peek, json!({ "item": 2 }))
    );
    assert!(matches!((&first, &second), (Answer::Queued(_), Answer::Queued(_))));
    settle().await;
    let mailed = mails(&bed);
    assert_eq!(mailed.len(), 1, "{mailed:?}");
    assert!(mailed[0].1.contains("peek {\"item\":1}") && mailed[0].1.contains("peek {\"item\":2}"));
}

#[tokio::test]
async fn a_call_that_writes_keeps_the_gates_words_and_runs_not_late() {
    let (tool, reached) = counted("count");
    let bed = bed(vec![tool], vec![scarf("worker", &["count"], vec![])], FakeJudge::answering(pending()).late(allow()));

    let answer = bed.runtime.call(caller("s-1", "worker"), &id("count"), json!({})).await;
    let Answer::Queued(waits) = answer else { panic!("{answer:?}") };
    assert_eq!(waits.waits_for, "make the same call again later");
    settle().await;
    assert_eq!(reached.load(Ordering::SeqCst), 0);
    assert!(mails(&bed).is_empty());
}
