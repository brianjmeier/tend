#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use github::{Author, Ci, Mergeable, PrFacts};
use pr::brief::{self, BUILDER, REVIEWER, Round};
use pr::{PrRef, ReviewOutcome};
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Brief, GardenId, Hand, ScarfId, SettingId, Work};

fn facts() -> PrFacts {
    let brian = Author { login: "brian".to_owned(), bot: false };
    PrFacts {
        id: "PR_7".to_owned(),
        number: 7,
        title: "PR 7".to_owned(),
        url: "https://github.com/o/r/pull/7".to_owned(),
        author: brian,
        association: github::Association::Member,
        fork: false,
        labels: Vec::new(),
        head: "head0000000000000000000000000000000000007".to_owned(),
        head_ref: "brian/pr-7".to_owned(),
        base_ref: "main".to_owned(),
        base_head: "base000000000000000000000000000000000001".to_owned(),
        draft: false,
        mergeable: Mergeable::Mergeable,
        queue_position: None,
        auto_merge: false,
        ci: Some(Ci::Green),
        passed_checks: Vec::new(),
        requested_reviewers: Vec::new(),
        reviews: Vec::new(),
        dismissals: Vec::new(),
        tend: Some("tend-agent".to_owned()),
        whole: true,
        comments: Vec::new(),
        threads: Vec::new(),
    }
}

fn at() -> PrRef {
    PrRef { repo: "o/r".to_owned(), number: 7 }
}

const HERE: GardenId = GardenId::from_static("garden");

/// A garden whose `reviewer` role the Reviewer holds and whose `builder` role a Builder holds.
fn garden() -> Garden {
    let builder = fixture::scarf("builder", &["pr.reply", "pr.report_fix", "push"], Vec::new());
    let garden = Garden::new(vec![pr::toolset(), push::toolset()], vec![scarf_reviewer::scarf(), builder, fixture::scarf("lander", &[], Vec::new())]);
    garden.choose(SettingId::from_static("github.repositories"), json!(["o/r"]));
    garden.bind(HERE, REVIEWER, ScarfId::from_static("reviewer"));
    garden.bind(HERE, BUILDER, ScarfId::from_static("builder"));
    garden
}

fn hand_to_reviewer(garden: &Garden, brief: Brief) -> Answer {
    let lander = garden.wear_as(&ScarfId::from_static("lander"), Hand::Tend).unwrap();
    block_on(lander.hand_off(HERE, REVIEWER, Work { title: "Review o/r#7".to_owned(), brief, report: None }))
}

#[test]
fn the_self_review_is_briefed_as_the_one_review_at_open_and_reaches_the_reviewer() {
    let garden = garden();
    let open = brief::review(&at(), &facts(), &Round::Open);
    let again = brief::review(&at(), &facts(), &Round::Since("abc1234".to_owned()));

    assert!(open.text.contains("its self-review, once, as it opens"), "{}", open.text);
    assert!(again.text.contains("the diff since abc1234") && !again.text.contains("self-review"), "{}", again.text);
    assert!(matches!(hand_to_reviewer(&garden, open), Answer::Done(_)));
    assert!(matches!(hand_to_reviewer(&garden, again), Answer::Done(_)));
}

#[test]
fn a_hold_is_filed_with_its_reason() {
    let review = brief::review(&at(), &facts(), &Round::Open);

    assert!(review.text.contains("`holds` when it may not, with the reason it holds"), "{}", review.text);
}

#[test]
fn a_holds_findings_go_to_the_builder_role_never_a_session_the_reviewer_picks() {
    let garden = garden();
    let reviewer = garden.wear(&ScarfId::from_static("reviewer")).unwrap();
    let review = brief::review(&at(), &facts(), &Round::Open);

    let held = block_on(pr::report_review(&reviewer, &at(), ReviewOutcome::Holds, "Holds: the migration drops a column the app still reads."));

    assert!(matches!(&held, Answer::Done(done) if done.fields()["findingsTo"] == "builder"), "{held:?}");
    let handed = &garden.record().hand_offs[0];
    assert_eq!((&handed.garden, &handed.to), (&HERE, &BUILDER));
    assert_eq!(handed.work.report.as_ref().map(|report| report.as_str()), Some("Holds: the migration drops a column the app still reads."));
    assert!(!review.text.contains("session"), "{}", review.text);
}

// traces: S9 not "HELD_EXPLANATION shape-drawing instructions"
#[test]
fn no_review_brief_asks_the_reviewer_to_draw() {
    let briefs = [brief::review(&at(), &facts(), &Round::Open), brief::review(&at(), &facts(), &Round::Since("abc1234".to_owned()))];

    for brief in &briefs {
        let text = brief.text.to_lowercase();
        assert!(["draw", "board", "shape", "diagram"].iter().all(|word| !text.contains(word)), "{text}");
    }
    assert!(scarf_reviewer::scarf().skills.is_empty());
}

// traces: S9 not "claim and post mechanics in the brief"
#[test]
fn no_review_brief_explains_claiming_or_posting_and_the_reviewer_picks_neither() {
    let scarf = scarf_reviewer::scarf();
    let brief = brief::review(&at(), &facts(), &Round::Open).text.to_lowercase();

    assert!(["claim", "post", "progress", "comment"].iter().all(|word| !brief.contains(word)), "{brief}");
    for tool in ["pr.claim", "pr.progress", "pr.review", "pr.reply"] {
        assert!(scarf.tools.iter().all(|picked| picked.as_str() != tool), "{tool}");
    }
}
