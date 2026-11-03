//! A call's one path: admitted, then judged, then run, and how it ends when cancelled, when the
//! daemon shuts down, when its tool hangs and when its tool panics.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::future::Future;
use std::pin::pin;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};

use common::*;
use futures::FutureExt;
use futures::channel::oneshot;
use futures::future::{Either, join, pending, ready, select};
use serde_json::json;
use tend_sdk::testing::{FakeJudge, fixture};
use tend_sdk::{
    Allowed, Answer, Condition, Cx, EventKind, Hand, Judgment, Outcome, Quoted, Refusal, RefusalKind, StoreFault, TOOL_DEADLINE, ToolId, Verdict, Waits,
};

fn count() -> ToolId {
    id("count")
}

// traces: D3 not "a call path that skips admission or the gate"
#[test]
fn a_refused_admission_never_reaches_the_gate_or_the_tool() {
    let (tool, reached) = counted("count");
    let bed = bed(vec![tool], vec![scarf("worker", &["count"], vec![])], FakeJudge::answering(allow()));
    let no = Refusal { kind: RefusalKind::Denied, why: "worker does not pick count".to_owned() };
    bed.admit.refuse(count(), no.clone());

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &count(), json!({})));

    assert_eq!(answer, Answer::Refused(no));
    assert!(bed.judge.asked().is_empty(), "the gate heard a call admission refused");
    assert_eq!(reached.load(Ordering::SeqCst), 0);
}

// traces: D3 not "a call path that skips admission or the gate"
#[test]
fn a_refused_verdict_never_reaches_the_tool() {
    let (tool, reached) = counted("count");
    let refuse = Verdict::Refuse { reason: "not before the person says so".to_owned(), by: Hand::Person };
    let bed = bed(vec![tool], vec![scarf("worker", &["count"], vec![])], FakeJudge::answering(refuse));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &count(), json!({})));

    assert_eq!(answer, Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "not before the person says so".to_owned() }));
    assert_eq!(bed.judge.asked().len(), 1);
    assert_eq!(reached.load(Ordering::SeqCst), 0);
}

#[test]
fn a_gate_that_cannot_answer_fails_the_call_closed() {
    let (tool, reached) = counted("count");
    let bed = bed(vec![tool], vec![scarf("worker", &["count"], vec![])], FakeJudge::answering(Verdict::Unavailable { why: "the checker is down".to_owned() }));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &count(), json!({})));

    assert_eq!(kind(&answer), &RefusalKind::Unreachable);
    assert!(refusal(&answer).why.contains("the checker is down"));
    assert_eq!(reached.load(Ordering::SeqCst), 0);
}

#[test]
fn a_call_the_gate_is_still_deciding_parks_on_what_the_gate_waits_for_and_never_runs_its_tool() {
    let (tool, reached) = counted("count");
    let deciding = Judgment::Pending { why: "the checker has not answered yet".to_owned() };
    let bed = bed(vec![tool], vec![scarf("worker", &["count"], vec![])], FakeJudge::answering(deciding));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &count(), json!({})));

    assert_eq!(answer, Answer::Queued(Condition { waits_for: "the checker has not answered yet".to_owned(), on: Waits::Gate }));
    assert_eq!(reached.load(Ordering::SeqCst), 0);
}

#[test]
fn an_allowed_call_runs_its_tool_as_the_caller_owner_state_names_now() {
    let seen: Arc<Mutex<Option<Cx>>> = Arc::default();
    let keeps = seen.clone();
    let tool = fixture::tool("whoami", move |cx, _| {
        *keeps.lock().unwrap() = Some(cx.clone());
        ready(done("scarf", json!(cx.caller().scarf.as_str()))).boxed()
    });
    let bed = bed(vec![tool], vec![scarf("worker", &["whoami"], vec![]), scarf("builder", &["whoami"], vec![])], FakeJudge::answering(allow()));
    bed.admit.wears(caller("s-1", "builder"));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("whoami"), json!({})));

    assert_eq!(answer, done("scarf", json!("builder")));
    assert_eq!(bed.judge.asked()[0].caller, caller("s-1", "builder"), "the gate judged the scarf the call claimed");
}

#[test]
fn an_allowed_call_runs_its_tool_under_the_gates_allow_its_reason_the_hand_that_gave_it_and_the_persons_words() {
    let seen: Arc<Mutex<Option<Allowed>>> = Arc::default();
    let keeps = seen.clone();
    let tool = fixture::tool("checked", move |cx, _| {
        *keeps.lock().unwrap() = cx.checked().cloned();
        ready(done("checked", json!(true))).boxed()
    });
    let reviewer = Hand::Session(id("s-reviewer"));
    let words = Some(Quoted { session: id("s-1"), quote: "read the logs".to_owned() });
    let verdict = Verdict::Allow { reason: "it only reads".to_owned(), by: reviewer.clone(), words: words.clone() };
    let bed = bed(vec![tool], vec![scarf("worker", &["checked"], vec![])], FakeJudge::answering(verdict));

    run(bed.runtime.call(caller("s-1", "worker"), &id("checked"), json!({})));

    assert_eq!(*seen.lock().unwrap(), Some(Allowed { reason: "it only reads".to_owned(), by: reviewer, words }));
}

#[test]
fn a_call_to_a_tool_nothing_offers_is_refused_naming_the_closest_tools() {
    let (tool, _) = counted("count");
    let bed = bed(vec![tool], vec![scarf("worker", &["count"], vec![])], FakeJudge::answering(allow()));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("counts"), json!({})));

    assert_eq!(kind(&answer), &RefusalKind::Unknown { closest: vec!["count".to_owned()] });
    assert!(bed.judge.asked().is_empty());
}

#[test]
fn the_closest_tools_are_those_sharing_the_longest_start() {
    let tools = ["echo", "check", "count", "counter"].map(|name| counted(name).0).to_vec();
    let bed = bed(tools, vec![scarf("worker", &[], vec![])], FakeJudge::answering(allow()));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("coun"), json!({})));

    assert_eq!(kind(&answer), &RefusalKind::Unknown { closest: vec!["count".to_owned(), "counter".to_owned(), "check".to_owned()] });
}

// traces: D3 not "a call path that skips admission or the gate"
#[test]
fn a_rules_call_takes_the_same_path_as_an_agents() {
    let (tool, reached) = counted("count");
    let tally = fixture::rule("tally", &[EventKind::Started], |cx, _| async move { cx.call(&id("count"), json!({})).await.into() }.boxed());
    let bed = bed(vec![tool], vec![scarf("worker", &["count"], vec![tally])], FakeJudge::answering(allow()));
    let _on = automations_on(&bed);

    let ran = run(bed.runtime.emit(&caller("s-1", "worker"), tend_sdk::Event::Started));

    assert_eq!(ran, vec![(id("tally"), Outcome::Settled)]);
    assert_eq!(bed.admit.asked().len(), 1, "a rule's call skipped admission");
    assert_eq!(bed.judge.asked().len(), 1, "a rule's call skipped the gate");
    assert_eq!(reached.load(Ordering::SeqCst), 1);
}

// traces: D3 keep "A call cancelled while parked in admit or judge rejects at once with the reason"
#[test]
fn a_call_cancelled_while_the_gate_judges_it_answers_at_once_and_a_late_verdict_never_runs_the_tool() {
    let (tool, reached) = counted("count");
    let bed = bed(vec![tool], vec![scarf("worker", &["count"], vec![])], FakeJudge::held());

    let cancel = async {
        let runs = bed.runtime.runs();
        assert_eq!(runs.len(), 1, "the parked call is not listed: {runs:?}");
        bed.runtime.cancel(&runs[0].0)
    };
    let (answer, cancelled) = run(join(bed.runtime.call(caller("s-1", "worker"), &count(), json!({})), cancel));

    assert!(cancelled);
    assert_eq!(kind(&answer), &RefusalKind::Gone);
    assert!(refusal(&answer).why.contains("cancelled"), "{answer:?}");
    let check = bed.judge.asked()[0].check.clone();
    assert!(!bed.judge.answer(&check, allow()), "a verdict after the cancel still reached the call");
    assert_eq!(reached.load(Ordering::SeqCst), 0);
    assert!(bed.runtime.runs().is_empty());
}

// traces: D3 keep "A call cancelled while parked in admit or judge rejects at once with the reason"
// traces: D3 not "work a shutdown or blue-green handover cuts off logged as an error"
// traces: D3 not "each let-go is one warning that log groups never group or file"
#[test]
fn a_shutdown_ends_a_call_the_gate_holds_with_its_reason_and_one_warning() {
    let (tool, reached) = counted("count");
    let bed = bed(vec![tool], vec![scarf("worker", &["count"], vec![])], FakeJudge::held());

    let ((answer, ()), logs) = logged(|| run(join(bed.runtime.call(caller("s-1", "worker"), &count(), json!({})), async { bed.runtime.shut_down() })));

    assert_eq!(kind(&answer), &RefusalKind::Gone);
    assert!(refusal(&answer).why.contains("shutting down"), "{answer:?}");
    assert!(!bed.judge.answer(&bed.judge.asked()[0].check, allow()));
    assert_eq!(reached.load(Ordering::SeqCst), 0);
    assert_eq!(lines(&logs, "WARN", "shutdown let go of the call of count by s-1").len(), 1, "{logs:?}");
    assert_eq!(logs.len(), 1, "a let-go wrote more than its one warning: {logs:?}");
}

// traces: D3 keep "The runtime owns the shutting-down fact"
#[test]
fn once_shutting_down_every_new_call_is_refused_at_once() {
    let (tool, reached) = counted("count");
    let bed = bed(vec![tool], vec![scarf("worker", &["count"], vec![])], FakeJudge::answering(allow()));
    assert!(!bed.runtime.is_shutting_down());

    bed.runtime.shut_down();
    let answer = run(bed.runtime.call(caller("s-1", "worker"), &count(), json!({})));

    assert!(bed.runtime.is_shutting_down());
    assert_eq!(kind(&answer), &RefusalKind::Gone);
    assert!(bed.admit.asked().is_empty());
    assert_eq!(reached.load(Ordering::SeqCst), 0);
}

/// A tool that keeps the context it ran in and never answers.
fn hangs(left: &Arc<Mutex<Option<Cx>>>) -> Arc<dyn tend_sdk::Tool> {
    let keeps = left.clone();
    fixture::tool("hangs", move |cx, _| {
        cx.store().put("started", json!(true)).unwrap();
        *keeps.lock().unwrap() = Some(cx.clone());
        pending().boxed()
    })
}

fn acts_no_more(left: &Arc<Mutex<Option<Cx>>>) {
    let cx = left.lock().unwrap().take().expect("the tool never ran");
    assert_eq!(cx.store().put("after", json!(true)), Err(StoreFault::Closed));
    assert_eq!(kind(&run(cx.call(&id("hangs"), json!({})))), &RefusalKind::Gone);
}

// traces: D3 keep "the tool's scope aborts on the caller's cancel as well as on shutdown"
// traces: D3 not "KI-7 and KI-D: opt-in cancellation"
#[test]
fn a_tool_whose_caller_cancels_stops_where_it_waits_and_acts_no_more() {
    let left = Arc::default();
    let bed = bed(vec![hangs(&left)], vec![scarf("worker", &["hangs"], vec![])], FakeJudge::answering(allow()));

    let hangs = id("hangs");
    let mut call = bed.runtime.call(caller("s-1", "worker"), &hangs, json!({})).boxed();
    assert!((&mut call).now_or_never().is_none());
    assert_eq!(bed.runtime.runs().len(), 1);
    drop(call);

    assert!(bed.runtime.runs().is_empty());
    acts_no_more(&left);
}

// traces: D3 keep "Work R2 hands the runtime to run (a workflow's pass, a call it forwards to another machine) is one listed run"
// traces: D3 not "KI-7 and KI-D: opt-in cancellation"
#[test]
fn work_handed_to_the_runtime_is_one_listed_run_whose_cancel_ends_it_gone_with_the_calls_it_waits_on() {
    let left = Arc::default();
    let bed = bed(vec![hangs(&left)], vec![scarf("worker", &["hangs"], vec![])], FakeJudge::answering(allow()));
    let cx = bed.runtime.cx(caller("s-1", "worker"));
    let work = bed.runtime.run("a workflow of s-1".to_owned(), async move { cx.call(&id("hangs"), json!({})).await });
    let cancel = async {
        yield_now().await;
        let runs = bed.runtime.runs();
        assert_eq!(runs.len(), 2, "the work and the call it waits on are each a run: {runs:?}");
        let (work, _) = runs.iter().find(|(_, what)| what.starts_with("a workflow of s-1")).unwrap();
        assert!(bed.runtime.cancel(work));
    };

    let (answer, ()) = run(join(work, cancel));

    assert_eq!(kind(&answer), &RefusalKind::Gone);
    assert!(bed.runtime.runs().is_empty(), "the call outlived the work it ran in");
    acts_no_more(&left);
}

// traces: D3 keep "the tool's scope aborts on the caller's cancel as well as on shutdown"
// traces: D3 not "KI-7 and KI-D: opt-in cancellation"
#[test]
fn a_tool_running_at_shutdown_is_let_go_and_acts_no_more() {
    let left = Arc::default();
    let bed = bed(vec![hangs(&left)], vec![scarf("worker", &["hangs"], vec![])], FakeJudge::answering(allow()));

    let ((answer, ()), logs) = logged(|| run(join(bed.runtime.call(caller("s-1", "worker"), &id("hangs"), json!({})), async { bed.runtime.shut_down() })));

    assert_eq!(kind(&answer), &RefusalKind::Gone);
    assert_eq!(lines(&logs, "WARN", "shutdown let go").len(), 1, "{logs:?}");
    assert!(lines(&logs, "ERROR", "").is_empty(), "{logs:?}");
    acts_no_more(&left);
}

// traces: D3 not "KI-11: calls past the tool timeout"
#[test]
fn a_tool_that_never_answers_is_refused_at_the_tool_deadline() {
    let left = Arc::default();
    let bed = bed(vec![hangs(&left)], vec![scarf("worker", &["hangs"], vec![])], FakeJudge::answering(allow()));

    let advance = async {
        yield_now().await;
        bed.fake.clock.advance(TOOL_DEADLINE);
    };
    let (answer, ()) = run(join(bed.runtime.call(caller("s-1", "worker"), &id("hangs"), json!({})), advance));

    assert_eq!(kind(&answer), &RefusalKind::Unreachable);
    acts_no_more(&left);
}

// traces: D3 keep "A rule or tool that panics (an undeclared setting, a wrong setting type) ends its run"
#[test]
fn a_tool_that_panics_is_refused_with_its_message_logged_once_and_the_next_call_runs() {
    let reads = fixture::tool("reads", |cx, _| {
        let limit: u32 = cx.setting(&id("undeclared")).unwrap();
        ready(done("limit", json!(limit))).boxed()
    });
    let (tool, reached) = counted("count");
    let bed = bed(vec![reads, tool], vec![scarf("worker", &["reads", "count"], vec![])], FakeJudge::answering(allow()));

    let ((panicked, next), logs) = logged(|| {
        let panicked = run(bed.runtime.call(caller("s-1", "worker"), &id("reads"), json!({})));
        (panicked, run(bed.runtime.call(caller("s-1", "worker"), &count(), json!({}))))
    });

    assert_eq!(kind(&panicked), &RefusalKind::Unreachable);
    assert!(refusal(&panicked).why.contains("nothing declares the setting undeclared"), "{panicked:?}");
    assert_eq!(lines(&logs, "ERROR", "nothing declares the setting undeclared").len(), 1, "{logs:?}");
    assert_eq!(next, done("count", json!(1)));
    assert_eq!(reached.load(Ordering::SeqCst), 1);
    assert!(bed.runtime.runs().is_empty());
}

/// Where a call came from: this machine's own caller, or another machine's through the link.
#[derive(Debug, Clone, Copy)]
enum Origin {
    ThisMachine,
    AnotherMachine,
}

/// Serves a call another machine forwarded: it runs here until it answers or the link carries the
/// remote caller's cancel, which drops it where it waits.
async fn served_until_the_link_cancels(call: impl Future<Output = Answer>, link: oneshot::Receiver<()>) -> Option<Answer> {
    match select(pin!(call), link).await {
        Either::Left((answer, _)) => Some(answer),
        Either::Right(_) => None,
    }
}

// traces: D3 test "The cancel table includes a call forwarded from another machine: the cancel crosses the link and the remote call's scope ends within the grace, as a local call's does"
// traces: D3 not "KI-7 and KI-D: opt-in cancellation"
#[test]
fn a_call_forwarded_from_another_machine_ends_its_scope_on_the_cancel_the_link_carries_as_a_local_call_does() {
    for origin in [Origin::ThisMachine, Origin::AnotherMachine] {
        let left = Arc::default();
        let bed = bed(vec![hangs(&left)], vec![scarf("worker", &["hangs"], vec![])], FakeJudge::answering(allow()));
        let started = bed.fake.world.clock.now();
        let hangs = id("hangs");
        let call = bed.runtime.call(caller("s-1", "worker"), &hangs, json!({}));

        match origin {
            Origin::ThisMachine => {
                let mut call = call.boxed();
                assert!((&mut call).now_or_never().is_none());
                drop(call);
            }
            Origin::AnotherMachine => {
                let (cancel, link) = oneshot::channel();
                let remote = async {
                    yield_now().await;
                    assert_eq!(bed.runtime.runs().len(), 1, "the forwarded call is not one of this machine's runs");
                    cancel.send(()).unwrap();
                };
                let (answer, ()) = run(join(served_until_the_link_cancels(call, link), remote));
                assert_eq!(answer, None, "the forwarded call answered before its cancel crossed the link");
            }
        }

        assert!(bed.runtime.runs().is_empty(), "{origin:?}: the call outlived its cancel");
        assert_eq!(bed.fake.world.clock.now(), started, "{origin:?}: the scope ended only after time passed");
        acts_no_more(&left);
    }
}
