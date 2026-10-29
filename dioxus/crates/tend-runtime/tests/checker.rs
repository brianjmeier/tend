//! The checker the gate asks: the scarf whose rule wakes on a judge event answers, by a verdict
//! its rule or a later reviewer settles the check with.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::sync::Arc;

use common::*;
use futures::FutureExt;
use futures::future::{join, ready};
use serde_json::json;
use tend_runtime::Runtime;
use tend_sdk::testing::{FakeJudge, fixture};
use tend_sdk::{Answer, At, CheckId, Event, EventKind, Gated, GatedCall, Hand, Outcome, Refusal, RefusalKind, Rule, Verdict};

fn gated(check: &str) -> GatedCall {
    GatedCall {
        check: id(check),
        caller: caller("s-1", "worker"),
        gated: Gated::Command { line: "rm -rf build".to_owned(), cwd: "/work".into() },
        at: At::constant(1_767_603_600, 0),
    }
}

/// A rule that answers every judge event with `verdict`.
fn judges(verdict: Verdict) -> Arc<dyn Rule> {
    fixture::rule("judge", &[EventKind::Judge], move |cx, event| {
        let verdict = verdict.clone();
        async move {
            let Event::Judge(call) = event else { return Outcome::Settled };
            cx.verdict(&call.check, verdict).await.into()
        }
        .boxed()
    })
}

fn checker_over(rules: Vec<Arc<dyn Rule>>) -> Runtime {
    bed(vec![], vec![scarf("worker", &[], vec![]), scarf("gatekeeper", &[], rules)], FakeJudge::answering(allow())).runtime
}

#[test]
fn the_scarf_whose_rule_wakes_on_the_judge_event_answers_the_check() {
    let refuse = Verdict::Refuse { reason: "it deletes the build".to_owned(), by: Hand::Tend };
    let runtime = checker_over(vec![judges(refuse.clone())]);

    let verdict = run(runtime.checker().check(gated("check-1")));

    assert_eq!(verdict, refuse);
}

#[test]
fn a_check_waits_for_a_verdict_given_after_its_rule_has_ended() {
    let parks = fixture::rule("ask", &[EventKind::Judge], |_, _| ready(Outcome::Parked(tend_sdk::Condition { waits_for: "a reviewer".to_owned() })).boxed());
    let runtime = checker_over(vec![parks]);
    let reviewer = runtime.cx(caller("s-9", "gatekeeper"));

    let later = async {
        yield_now().await;
        run_verdict(&reviewer, "check-1", allow()).await
    };
    let (verdict, settled) = run(join(runtime.checker().check(gated("check-1")), later));

    assert_eq!(verdict, allow());
    assert_eq!(settled, done("settled", json!("check-1")));
}

async fn run_verdict(cx: &tend_sdk::Cx, check: &str, verdict: Verdict) -> Answer {
    cx.verdict(&id::<CheckId, _>(check), verdict).await
}

#[test]
fn a_verdict_on_a_settled_check_is_gone_and_on_no_check_unknown() {
    let runtime = checker_over(vec![judges(allow())]);
    run(runtime.checker().check(gated("check-1")));
    let reviewer = runtime.cx(caller("s-9", "gatekeeper"));

    let again = run(run_verdict(&reviewer, "check-1", allow()));
    let never = run(run_verdict(&reviewer, "check-2", allow()));

    assert_eq!(kind(&again), &RefusalKind::Gone);
    assert_eq!(kind(&never), &RefusalKind::Unknown { closest: vec![] });
}

#[test]
fn a_check_the_gate_gave_up_on_answers_a_late_verdict_gone() {
    let parks = fixture::rule("ask", &[EventKind::Judge], |_, _| ready(Outcome::Parked(tend_sdk::Condition { waits_for: "a reviewer".to_owned() })).boxed());
    let runtime = checker_over(vec![parks]);
    let checker = runtime.checker();
    let mut check = checker.check(gated("check-1"));
    assert!((&mut check).now_or_never().is_none());
    let reviewer = runtime.cx(caller("s-9", "gatekeeper"));
    assert_eq!(kind(&run(run_verdict(&reviewer, "check-2", allow()))), &RefusalKind::Unknown { closest: vec!["check-1".to_owned()] });

    drop(check);

    assert_eq!(kind(&run(run_verdict(&reviewer, "check-1", allow()))), &RefusalKind::Gone);
}

#[test]
fn with_no_scarf_to_judge_or_a_judge_rule_that_fails_the_check_is_unavailable() {
    let fails = fixture::rule("broken", &[EventKind::Judge], |_, _| {
        ready(Outcome::Failed(Refusal { kind: RefusalKind::Unreachable, why: "the reviewer is gone".to_owned() })).boxed()
    });

    let nobody = run(checker_over(vec![]).checker().check(gated("check-1")));
    let broken = run(checker_over(vec![fails]).checker().check(gated("check-1")));

    assert!(matches!(nobody, Verdict::Unavailable { .. }), "{nobody:?}");
    assert!(matches!(&broken, Verdict::Unavailable { why } if why.contains("the reviewer is gone")), "{broken:?}");
}
