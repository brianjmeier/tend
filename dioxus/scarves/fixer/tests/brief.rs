#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use github::{Author, Ci, Comment, Mergeable, PrFacts, Review, ReviewState, Thread};
use pr::brief::{self, FIXER};
use pr::{ADR_LABEL, PrRef, Standing, owes};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Brief, GardenId, Hand, ScarfId, Work};

const HEAD: &str = "head0000000000000000000000000000000000007";

fn person(login: &str) -> Author {
    Author { login: login.to_owned(), bot: false }
}

/// PR #7 by brian on main: mergeable, green, not a draft, nothing on it.
fn facts() -> PrFacts {
    PrFacts {
        id: "PR_7".to_owned(),
        number: 7,
        title: "PR 7".to_owned(),
        url: "https://github.com/o/r/pull/7".to_owned(),
        author: person("brian"),
        association: github::Association::Member,
        fork: false,
        labels: Vec::new(),
        head: HEAD.to_owned(),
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

fn rulings() -> pr::Rulings {
    pr::Rulings { repositories: vec!["o/r".to_owned()], review_bots: Vec::new(), trunk: "main".to_owned(), reviewers: Vec::new(), bot_nudge: String::new() }
}

fn fix_brief(pr: &PrFacts, standing: &Standing) -> Brief {
    brief::fix(&at(), pr, &owes(pr, standing, &rulings()))
}

/// Hands `brief` to the Fixer role as the Lander would, and answers what the hand-off answered.
fn hand_to_fixer(brief: Brief) -> Answer {
    let toolsets = vec![pr::toolset(), push::toolset(), tool_databases::toolset(), tool_tunnels::toolset()];
    let garden = Garden::new(toolsets, vec![scarf_fixer::scarf(), fixture::scarf("lander", &[], Vec::new())]);
    let here = GardenId::from_static("garden");
    garden.bind(here.clone(), FIXER, ScarfId::from_static("fixer"));
    let lander = garden.wear_as(&ScarfId::from_static("lander"), Hand::Tend).unwrap();
    block_on(lander.hand_off(here, FIXER, Work { title: "Fix o/r#7".to_owned(), brief, report: None }))
}

fn lines_naming<'a>(brief: &'a Brief, words: &[&str]) -> Vec<&'a str> {
    brief.text.lines().filter(|line| words.iter().any(|word| line.to_lowercase().contains(word))).collect()
}

// traces: S21 keep "The fixing brief on an approved PR carries no comment or thread lines (adce76ccc, UPK-214)"
#[test]
fn the_fixing_brief_on_an_approved_pr_names_no_comment_or_thread() {
    let mut pr = facts();
    pr.ci = Some(Ci::Red);
    pr.reviews.push(Review { id: "R1".to_owned(), by: person("ana"), state: ReviewState::Approved, head: Some(HEAD.to_owned()), body: String::new() });
    pr.comments.push(Comment { id: "C1".to_owned(), by: person("kim"), body: "nit".to_owned() });
    pr.threads.push(Thread { id: "T1".to_owned(), resolved: false, opened_by: person("kim") });

    let brief = fix_brief(&pr, &Standing::default());

    assert_eq!(lines_naming(&brief, &["comment", "thread", "pr.reply"]), Vec::<&str>::new(), "{}", brief.text);
    assert!(brief.text.contains("failing CI"), "{}", brief.text);
    assert!(matches!(hand_to_fixer(brief), Answer::Done(_)));
}

// traces: S21 keep "Rebase-only brief for a conflicting draft: rebase, resolve, run what the rebase touched, push; no review or CI fixes; it stays a draft (d83e05c85, UPK-204)"
#[test]
fn a_conflicting_draft_gets_the_rebase_only_brief_and_stays_a_draft() {
    let mut pr = facts();
    pr.draft = true;
    pr.mergeable = Mergeable::Conflicting;
    pr.ci = Some(Ci::Red);
    pr.threads.push(Thread { id: "T1".to_owned(), resolved: false, opened_by: person("kim") });

    let brief = fix_brief(&pr, &Standing::default());

    for asked in ["rebase-only", "rebase onto it", "resolve the conflicts", "run the tests the rebase touched", "`push`", "it stays a draft"] {
        assert!(brief.text.contains(asked), "{asked}: {}", brief.text);
    }
    assert!(brief.text.contains("Do not address review threads or CI"), "{}", brief.text);
    assert!(!brief.text.contains("It owes"), "no review or CI fix is asked: {}", brief.text);
    assert!(matches!(hand_to_fixer(brief), Answer::Done(_)));
}

#[test]
fn only_a_draft_owing_its_conflict_alone_gets_the_rebase_only_pass() {
    let mut ready = facts();
    ready.mergeable = Mergeable::Conflicting;
    let mut asked = ready.clone();
    asked.draft = true;
    asked.ci = Some(Ci::Red);
    let mut rebased = asked.clone();
    rebased.ci = Some(Ci::Green);

    let ready_brief = fix_brief(&ready, &Standing::default());
    let asked_brief = fix_brief(&asked, &Standing { fix_asked: true, ..Standing::default() });

    assert!(!ready_brief.text.contains("rebase-only") && ready_brief.text.contains("It owes: conflict with base"), "{}", ready_brief.text);
    assert!(!asked_brief.text.contains("rebase-only") && asked_brief.text.contains("It owes: failing CI"), "{}", asked_brief.text);
    assert!(fix_brief(&rebased, &Standing::default()).text.contains("Push the rebased branch with `push`"));
}

// traces: S21 keep "A fix round rebases or force-pushes only for a conflict, a stack promotion or a refused rebase; a fix with nothing to change leaves the head alone (report 44)"
#[test]
fn a_fix_round_asks_for_a_rebase_only_for_a_conflict_a_promotion_or_a_refused_rebase() {
    let mut red = facts();
    red.ci = Some(Ci::Red);
    let mut conflicting = facts();
    conflicting.mergeable = Mergeable::Conflicting;
    let promoted = Standing { promotion: Some("o/r#6 merged".to_owned()), ..Standing::default() };
    let refused = Standing { rebase_refused: true, ..Standing::default() };

    let red_only = fix_brief(&red, &Standing::default());

    assert!(red_only.text.starts_with("Fix PR o/r#7 (brian/pr-7 → main) at head head00000000."), "{}", red_only.text);
    assert!(red_only.text.contains("Push with `push`, then file `pushed`."), "{}", red_only.text);
    assert!(!red_only.text.contains("rebase onto it"), "{}", red_only.text);
    assert!(red_only.text.contains("never because the branch is behind its base"), "{}", red_only.text);
    assert!(red_only.text.contains("With nothing to change, file `nothing` with `pr.report_fix` and leave the head exactly as it is"), "{}", red_only.text);
    for (pr, standing) in [(&conflicting, &Standing::default()), (&facts(), &promoted), (&facts(), &refused)] {
        let brief = fix_brief(pr, standing);
        assert!(brief.text.contains("rebase onto it"), "{standing:?}: {}", brief.text);
    }
}

// traces: S21 test "Every push on an ADR PR is held for Push, including a rebase-only pass (cfd70bb04)"
#[test]
fn every_push_on_an_adr_pr_waits_for_the_persons_push_it_including_a_rebase_only_pass() {
    let mut red = facts();
    red.labels.push(ADR_LABEL.to_owned());
    red.ci = Some(Ci::Red);
    let mut draft = red.clone();
    draft.draft = true;
    draft.mergeable = Mergeable::Conflicting;

    for brief in [fix_brief(&red, &Standing::default()), fix_brief(&draft, &Standing::default())] {
        assert!(brief.text.contains("do not push") && brief.text.contains("`Push it.`"), "{}", brief.text);
        assert!(!brief.text.contains("Push with `push`") && !brief.text.contains("Push the rebased branch"), "{}", brief.text);
        assert!(matches!(hand_to_fixer(brief), Answer::Done(_)));
    }
}

// traces: S21 keep "The Fixer picks what a fix round calls"
#[test]
fn the_fixer_picks_what_a_fix_round_calls_and_leaves_the_authors_rules_and_plan_to_the_builder() {
    let scarf = scarf_fixer::scarf();
    let picked: Vec<&str> = scarf.tools.iter().map(|tool| tool.as_str()).collect();

    let declared: Vec<&str> = scarf.settings.iter().map(|setting| setting.id.as_str()).collect();
    assert_eq!(declared, ["fixer.repository"], "the Fixer declares a setting besides the repository its worktrees check out");
    assert!(scarf.secrets.is_empty());
    for tool in [
        "pr.view",
        "pr.diff",
        "pr.logs",
        "pr.owes",
        "pr.reply",
        "pr.progress",
        "pr.report_fix",
        "pr.edit",
        "pr.attach",
        "squash",
        "push",
        "database",
        "releaseDatabase",
        "tunnel",
        "closeTunnel",
        "messages.mail",
        "messages.ask",
    ] {
        assert!(picked.contains(&tool), "{tool}");
    }
    for tool in ["pr.merge_rules", "pr.rule_met", "pr.set_gate", "plan.rows", "workflows.run", "pr.merge"] {
        assert!(!picked.contains(&tool), "{tool} is the author's or the Lander's, not a fix round's");
    }
    assert!(!scarf.code_only);
    assert_eq!(scarf.helpers.iter().map(|helper| helper.as_str()).collect::<Vec<_>>(), ["fixer"]);
    assert_eq!(scarf.skills.iter().map(|skill| skill.name.as_str()).collect::<Vec<_>>(), vec!["fixing"]);
}

// traces: S21 not "revise requests"
#[test]
fn nothing_the_fixer_picks_or_is_told_asks_for_a_revise() {
    let scarf = scarf_fixer::scarf();
    let mut pr = facts();
    pr.ci = Some(Ci::Red);
    let told = [fix_brief(&pr, &Standing::default()).text, scarf.skills[0].body.clone()];

    assert!(scarf.rules.is_empty());
    assert!(scarf.tools.iter().all(|tool| !tool.as_str().contains("revise")));
    assert!(told.iter().all(|text| !text.to_lowercase().contains("revise")), "{told:?}");
}
