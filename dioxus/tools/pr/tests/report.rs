#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{done, pr_ref, refused};
use futures::executor::block_on;
use pr::{FixOutcome, JudgmentOutcome, ReviewOutcome};
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Brief, Cx, Hand, RefusalKind, ScarfId, SettingId, ToolId};

fn scarf(id: &str) -> ScarfId {
    id.parse().unwrap()
}

fn tool(id: &str) -> ToolId {
    ToolId::parse(id).unwrap()
}

/// A builder that files a fix's report and a reviewer that files a review's, on managed `o/r`.
fn garden() -> Garden {
    let garden = Garden::new(
        vec![pr::toolset()],
        vec![
            fixture::scarf("builder", &["pr.report_fix"], Vec::new()),
            fixture::scarf("reviewer", &["pr.report_review"], Vec::new()),
            fixture::scarf("scout", &["pr.report_judgment"], Vec::new()),
            fixture::scarf("lead", &[], Vec::new()),
        ],
    );
    garden.choose(SettingId::parse("github.repositories").unwrap(), json!(["o/r"]));
    garden
}

fn outcomes(verb: &str) -> Value {
    let toolset = pr::toolset();
    let listed = toolset.tools.iter().find(|each| each.id() == tool(verb)).unwrap();
    listed.input().0["properties"]["outcome"]["enum"].clone()
}

fn file(cx: &Cx, verb: &str, outcome: &str) -> Answer {
    block_on(cx.call(&tool(verb), json!({ "pr": pr_ref(), "outcome": outcome, "why": "the fix is pushed" })))
}

// traces: T3 keep "The report verb's input offers only the outcomes the caller's current work can file"
#[test]
fn each_report_verb_offers_only_the_outcomes_its_work_files() {
    assert_eq!(outcomes("pr.report_fix"), json!(["pushed", "ready", "blocked", "question", "nothing", "failed"]));
    assert_eq!(outcomes("pr.report_review"), json!(["reviewed", "holds", "question", "nothing", "failed"]));
    assert_eq!(outcomes("pr.report_judgment"), json!(["answered", "question", "failed"]));
}

#[test]
fn a_scout_files_its_judgment_as_its_report_and_a_reviews_outcome_is_refused() {
    let garden = garden();
    let cx = garden.wear(&scarf("scout")).unwrap();

    let filed = done(block_on(pr::report_judgment(&cx, &pr_ref(), JudgmentOutcome::Answered, "flaky: the runner timed out")));
    let refusal = refused(file(&cx, "pr.report_judgment", "reviewed"));

    assert_eq!(filed.fields()["filed"], "answered");
    assert_eq!(refusal.kind, RefusalKind::Invalid);
}

// traces: T3 keep "a mismatched outcome is refused naming the ones it takes"
#[test]
fn a_fixer_filing_a_reviews_outcome_is_refused_naming_the_outcomes_a_fix_files() {
    let garden = garden();
    let cx = garden.wear(&scarf("builder")).unwrap();

    let refusal = refused(file(&cx, "pr.report_fix", "reviewed"));

    assert_eq!(refusal.kind, RefusalKind::Invalid);
    for takes in ["pushed", "ready", "blocked", "question", "nothing", "failed"] {
        assert!(refusal.why.contains(&format!("`{takes}`")), "{}", refusal.why);
    }
}

#[test]
fn a_reviewer_filing_a_fixs_outcome_is_refused_naming_the_outcomes_a_review_files() {
    let garden = garden();
    let cx = garden.wear(&scarf("reviewer")).unwrap();

    let refusal = refused(file(&cx, "pr.report_review", "pushed"));

    assert_eq!(refusal.kind, RefusalKind::Invalid);
    for takes in ["reviewed", "question", "nothing", "failed"] {
        assert!(refusal.why.contains(&format!("`{takes}`")), "{}", refusal.why);
    }
}

#[test]
fn a_filed_report_is_kept_as_the_callers_and_a_later_one_replaces_it() {
    let garden = garden();
    let cx = garden.wear(&scarf("builder")).unwrap();

    let first = done(block_on(pr::report_fix(&cx, &pr_ref(), FixOutcome::Ready, "held for the person's eyes")));
    let second = done(block_on(pr::report_fix(&cx, &pr_ref(), FixOutcome::Pushed, "the fix is pushed")));

    assert_eq!(first.fields()["filed"], "ready");
    assert!(first.fields().get("replaces").is_none());
    assert_eq!(second.fields()["filed"], "pushed");
    assert_eq!(second.fields()["replaces"], "ready");
}

#[test]
fn a_report_on_a_repository_tend_does_not_manage_is_refused() {
    let garden = garden();
    let cx = garden.wear(&scarf("reviewer")).unwrap();
    let elsewhere = pr::PrRef { repo: "x/y".to_owned(), number: 7 };

    let refusal = refused(block_on(pr::report_review(&cx, &elsewhere, ReviewOutcome::Reviewed, "approved")));

    assert_eq!(refusal.kind, RefusalKind::Denied);
}

#[test]
fn only_a_session_files_a_report() {
    let garden = garden();
    let cx = garden.wear_as(&scarf("builder"), Hand::Tend).unwrap();

    let refusal = refused(block_on(pr::report_fix(&cx, &pr_ref(), FixOutcome::Nothing, "nothing to do")));

    assert_eq!(refusal.kind, RefusalKind::Denied);
}

// traces: T3 keep "no brief asks for an outcome its work cannot file (reports 9, 10)"
#[test]
fn a_brief_asking_a_builder_for_a_reviews_report_is_refused_and_one_asking_for_its_own_starts() {
    let garden = garden();
    let lead = garden.wear_as(&scarf("lead"), Hand::Person).unwrap();

    let wrong = block_on(lead.start(&scarf("builder"), Brief::new("Fix #7, then file `pr.report_review` with reviewed.")));
    let right = block_on(lead.start(&scarf("builder"), Brief::new("Fix #7, then file `pr.report_fix` with pushed.")));

    let refusal = refused(wrong);
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("pr.report_review"), "{}", refusal.why);
    assert!(matches!(right, Answer::Done(_)), "{right:?}");
}
