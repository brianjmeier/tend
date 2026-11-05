//! The checker the gate asks: the scarf whose rule wakes on a judge event answers, by a verdict
//! its rule or a later reviewer settles the check with.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::sync::Arc;

use common::*;
use futures::FutureExt;
use futures::future::{join, ready};
use serde_json::json;
use tend_runtime::{RuleTable, Runtime};
use tend_sdk::testing::{FakeJudge, fixture};
use tend_sdk::{Answer, At, CheckId, Event, EventKind, Gated, GatedCall, Hand, Outcome, Refusal, RefusalKind, Rule, Settle, VERDICT_TOOL, Verdict};

fn gated(check: &str) -> GatedCall {
    GatedCall {
        check: id(check),
        caller: caller("s-1", "worker"),
        gated: Gated::Command { line: "rm -rf build".to_owned(), cwd: "/work".into() },
        at: At::constant(1_767_603_600, 0),
    }
}

fn reads() -> Settle {
    Settle::Allow { reason: "it only reads".to_owned(), words: None }
}

/// A rule that settles every judge event with `settle`.
fn judges(settle: Settle) -> Arc<dyn Rule> {
    fixture::rule("judge", &[EventKind::Judge], move |cx, event| {
        let settle = settle.clone();
        async move {
            let Event::Judge(call) = event else { return Outcome::Settled };
            cx.verdict(&call.check, settle).await.into()
        }
        .boxed()
    })
}

/// A runtime whose `gateholder`, named to answer judge events, wears `rules`.
fn checker_over(rules: Vec<Arc<dyn Rule>>) -> Runtime {
    let scarves = vec![scarf("worker", &[], vec![]), scarf("gateholder", &[VERDICT_TOOL.as_str()], rules)];
    bed_of(vec![fixture::toolset(vec![])], scarves, Some(id("gateholder")), FakeJudge::answering(allow())).runtime
}

// traces: D3 keep "is refused when it is built, never resolved by iteration order"
#[test]
fn a_table_whose_judge_rules_are_not_exactly_the_named_scarfs_is_refused_when_built() {
    let judging = || vec![scarf("auditor", &[], vec![judges(reads())]), scarf("gateholder", &[], vec![judges(reads())])];
    let only_auditor = || vec![scarf("auditor", &[], vec![judges(reads())]), scarf("gateholder", &[], vec![])];

    let two = RuleTable::new(judging(), Some(id("gateholder")));
    let unnamed = RuleTable::new(only_auditor(), None);
    let misnamed = RuleTable::new(only_auditor(), Some(id("gateholder")));

    for built in [two, unnamed, misnamed] {
        let Err(refusal) = built else { panic!("the table was built") };
        assert_eq!(refusal.kind, RefusalKind::Invalid);
        assert!(refusal.why.contains("auditor"), "{}", refusal.why);
    }
}

// traces: D3 keep "The judging scarf has one store"
#[test]
fn the_judging_scarf_keeps_one_store_in_every_garden_and_another_scarf_one_per_garden() {
    let runtime = checker_over(vec![judges(reads())]);
    runtime.keep_stores(Arc::new(|garden: &tend_sdk::GardenId, scarf: &tend_sdk::ScarfId| match scarf.as_str() {
        "worker" => garden.clone(),
        _ => id("home"),
    }));
    let in_garden = |scarf: &str, garden: &str| runtime.cx(tend_sdk::Caller { who: Hand::Tend, scarf: id(scarf), garden: id(garden) });

    in_garden("gateholder", "home").store().put("reviewer:s-1", serde_json::json!("s-2")).unwrap();
    in_garden("worker", "home").store().put("mine", serde_json::json!(true)).unwrap();

    assert_eq!(in_garden("gateholder", "errands").store().get("reviewer:s-1"), Some(serde_json::json!("s-2")));
    assert_eq!(in_garden("worker", "errands").store().get("mine"), None);
}

// traces: D3 keep "The scarf that answers judge events is named by R2"
// traces: D3 keep "is the settling caller's hand, never a value the verdict carries"
#[test]
fn the_scarf_r2_names_answers_the_check_by_its_rules_hand() {
    let runtime = checker_over(vec![judges(Settle::Refuse { reason: "it deletes the build".to_owned() })]);

    let verdict = run(runtime.checker().check(gated("check-1")));

    assert_eq!(verdict, Verdict::Refuse { reason: "it deletes the build".to_owned(), by: Hand::Tend });
}

// traces: D3 keep "A session's check is judged standing in that session's own garden"
#[test]
fn a_sessions_check_is_judged_standing_in_its_own_garden_so_what_the_judge_starts_is_that_sessions() {
    let where_judged = fixture::rule("where", &[EventKind::Judge], |cx, event| {
        async move {
            let Event::Judge(call) = event else { return Outcome::Settled };
            cx.verdict(&call.check, Settle::Allow { reason: cx.caller().garden.to_string(), words: None }).await.into()
        }
        .boxed()
    });
    let runtime = checker_over(vec![where_judged]);

    let verdict = run(runtime.checker().check(gated("check-1")));

    assert_eq!(verdict, Verdict::Allow { reason: "s-1".to_owned(), by: Hand::Tend, words: None });
}

// traces: D3 keep "is the settling caller's hand, never a value the verdict carries"
#[test]
fn a_check_waits_for_a_verdict_given_after_its_rule_has_ended_and_takes_the_reviewers_hand_and_its_reason() {
    let parks = fixture::rule("ask", &[EventKind::Judge], |_, _| {
        ready(Outcome::Parked(tend_sdk::Condition { waits_for: "a reviewer".to_owned(), on: tend_sdk::Waits::Authored })).boxed()
    });
    let runtime = checker_over(vec![parks]);
    let reviewer = runtime.cx(caller("s-9", "gateholder"));

    let later = async {
        yield_now().await;
        run_verdict(&reviewer, "check-1", reads()).await
    };
    let (verdict, settled) = run(join(runtime.checker().check(gated("check-1")), later));

    assert_eq!(verdict, Verdict::Allow { reason: "it only reads".to_owned(), by: Hand::Session(id("s-9")), words: None });
    assert_eq!(settled, done("settled", json!("check-1")));
}

async fn run_verdict(cx: &tend_sdk::Cx, check: &str, settle: Settle) -> Answer {
    cx.verdict(&id::<CheckId, _>(check), settle).await
}

// traces: D3 keep "is the settling caller's hand, never a value the verdict carries"
#[test]
fn a_verdict_from_a_scarf_that_does_not_pick_the_verdict_tool_is_refused_and_leaves_the_check_waiting() {
    let parks = fixture::rule("ask", &[EventKind::Judge], |_, _| {
        ready(Outcome::Parked(tend_sdk::Condition { waits_for: "a reviewer".to_owned(), on: tend_sdk::Waits::Authored })).boxed()
    });
    let runtime = checker_over(vec![parks]);
    let (worker, reviewer) = (runtime.cx(caller("s-1", "worker")), runtime.cx(caller("s-9", "gateholder")));

    let later = async {
        yield_now().await;
        let refused = run_verdict(&worker, "check-1", reads()).await;
        run_verdict(&reviewer, "check-1", Settle::Refuse { reason: "not this".to_owned() }).await;
        refused
    };
    let (verdict, refused) = run(join(runtime.checker().check(gated("check-1")), later));

    assert!(matches!(&refused, Answer::Refused(r) if r.kind == RefusalKind::Denied), "{refused:?}");
    assert!(matches!(verdict, Verdict::Refuse { .. }), "{verdict:?}");
}

#[test]
fn a_verdict_on_a_settled_check_is_gone_and_on_no_check_unknown() {
    let runtime = checker_over(vec![judges(reads())]);
    run(runtime.checker().check(gated("check-1")));
    let reviewer = runtime.cx(caller("s-9", "gateholder"));

    let again = run(run_verdict(&reviewer, "check-1", reads()));
    let never = run(run_verdict(&reviewer, "check-2", reads()));

    assert_eq!(kind(&again), &RefusalKind::Gone);
    assert_eq!(kind(&never), &RefusalKind::Unknown { closest: vec![] });
}

#[test]
fn a_check_the_gate_gave_up_on_answers_a_late_verdict_gone_and_an_unknown_one_names_no_waiting_check() {
    let parks = fixture::rule("ask", &[EventKind::Judge], |_, _| {
        ready(Outcome::Parked(tend_sdk::Condition { waits_for: "a reviewer".to_owned(), on: tend_sdk::Waits::Authored })).boxed()
    });
    let runtime = checker_over(vec![parks]);
    let checker = runtime.checker();
    let mut check = checker.check(gated("check-1"));
    assert!((&mut check).now_or_never().is_none());
    let reviewer = runtime.cx(caller("s-9", "gateholder"));
    assert_eq!(kind(&run(run_verdict(&reviewer, "check-2", reads()))), &RefusalKind::Unknown { closest: vec![] });

    drop(check);

    assert_eq!(kind(&run(run_verdict(&reviewer, "check-1", reads()))), &RefusalKind::Gone);
}

#[test]
fn with_no_scarf_to_judge_or_a_judge_rule_that_fails_or_crashes_the_check_is_unavailable() {
    let fails = fixture::rule("broken", &[EventKind::Judge], |_, _| {
        ready(Outcome::Failed(Refusal { kind: RefusalKind::Unreachable, why: "the reviewer is gone".to_owned() })).boxed()
    });
    let crashes = fixture::rule("crashes", &[EventKind::Judge], |cx, _| {
        let _limit = cx.setting::<u32>(&id("undeclared"));
        ready(Outcome::Settled).boxed()
    });

    let nobody = run(bed(vec![], vec![scarf("worker", &[], vec![])], FakeJudge::answering(allow())).runtime.checker().check(gated("check-1")));
    let broken = run(checker_over(vec![fails]).checker().check(gated("check-1")));
    let crashed = run(checker_over(vec![crashes]).checker().check(gated("check-1")));

    assert!(matches!(nobody, Verdict::Unavailable { .. }), "{nobody:?}");
    assert!(matches!(&broken, Verdict::Unavailable { why } if why.contains("the reviewer is gone")), "{broken:?}");
    assert!(matches!(&crashed, Verdict::Unavailable { why } if why.contains("nothing declares the setting undeclared")), "{crashed:?}");
}
