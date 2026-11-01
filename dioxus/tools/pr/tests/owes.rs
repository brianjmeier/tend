#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{TEND, bot, comment, dismiss, facts, person_author, review, rulings, thread};
use github::{Ci, Mergeable, ReviewState};
use pr::{ADR_LABEL, Gate, Standing, gates, owes};

fn ids(owed: &[pr::Obligation]) -> Vec<&str> {
    owed.iter().map(|each| each.id.split(':').next().unwrap()).collect()
}

fn approved() -> github::PrFacts {
    let mut f = facts();
    f.reviews.push(review("R1", person_author("ana"), ReviewState::Approved));
    f
}

// traces: T3 test "An approved PR with CI running, one bot comment and one open thread owes nothing, so no Builder push dismisses the approval"
#[test]
fn an_approved_pr_with_ci_running_a_bot_comment_and_an_open_thread_owes_nothing() {
    let mut f = approved();
    f.ci = Some(Ci::Running);
    f.comments.push(comment("C1", bot("coderabbitai")));
    f.threads.push(thread("T1", person_author("ana")));

    let owed = owes(&f, &Standing::default(), &rulings());

    assert!(owed.fix.is_empty(), "{owed:?}");
    assert_eq!(ids(&owed.followups), vec!["thread"]);
}

// traces: T3 keep "While a PR has an approval from someone other than its author, its commented reviews, standalone comments and threads owe nothing and go to follow-ups"
#[test]
fn an_outside_approval_sends_commented_reviews_standalone_comments_and_threads_to_followups() {
    let mut f = approved();
    f.reviews.push(review("R2", person_author("tarun"), ReviewState::Commented));
    f.comments.push(comment("C1", person_author("tarun")));
    f.threads.push(thread("T1", person_author("tarun")));

    let owed = owes(&f, &Standing::default(), &rulings());

    assert!(owed.fix.is_empty(), "{owed:?}");
    assert_eq!(ids(&owed.followups), vec!["comment-review", "comment", "thread"]);
}

#[test]
fn without_an_outside_approval_the_same_feedback_owes_a_fix() {
    let mut f = facts();
    f.reviews.push(review("R2", person_author("tarun"), ReviewState::Commented));
    f.comments.push(comment("C1", person_author("tarun")));
    f.threads.push(thread("T1", person_author("tarun")));

    let owed = owes(&f, &Standing::default(), &rulings());

    assert_eq!(ids(&owed.fix), vec!["comment-review", "comment", "thread"]);
    assert!(owed.followups.is_empty());
}

#[test]
fn the_authors_own_approval_is_not_an_outside_one() {
    let mut f = facts();
    f.reviews.push(review("R1", person_author("brian"), ReviewState::Approved));
    f.threads.push(thread("T1", person_author("tarun")));

    assert_eq!(ids(&owes(&f, &Standing::default(), &rulings()).fix), vec!["thread"]);
}

#[test]
fn a_change_request_after_an_approval_by_the_same_reviewer_replaces_it() {
    let mut f = approved();
    f.reviews.push(review("R2", person_author("ana"), ReviewState::ChangesRequested));
    f.threads.push(thread("T1", person_author("ana")));

    let owed = owes(&f, &Standing::default(), &rulings());

    assert_eq!(ids(&owed.fix), vec!["change", "thread"]);
}

// traces: T3 keep "change requests, red CI, conflicts, promotion, a refused rebase and an asked fix still owe (adce76ccc, UPK-214)"
#[test]
fn an_approval_still_owes_change_requests_red_ci_a_conflict_a_promotion_a_refused_rebase_and_an_asked_fix() {
    let mut f = approved();
    f.reviews.push(review("R2", person_author("tarun"), ReviewState::ChangesRequested));
    f.ci = Some(Ci::Red);
    f.mergeable = Mergeable::Conflicting;
    let standing = Standing { promotion: Some("merged-6".to_owned()), rebase_refused: true, fix_asked: true };

    let owed = owes(&f, &standing, &rulings());

    assert_eq!(ids(&owed.fix), vec!["promotion", "conflict", "ci", "change", "rebase-refused", "asked"]);
}

// traces: T3 keep "A draft GitHub reports CONFLICTING, neither promoted nor asked to fix, owes only its conflict (d83e05c85, UPK-204)"
#[test]
fn a_conflicting_draft_neither_promoted_nor_asked_to_fix_owes_only_its_conflict() {
    let mut f = facts();
    f.draft = true;
    f.mergeable = Mergeable::Conflicting;
    f.ci = Some(Ci::Red);
    f.threads.push(thread("T1", person_author("tarun")));

    let owed = owes(&f, &Standing::default(), &rulings());

    assert_eq!(ids(&owed.fix), vec!["conflict"]);
    let asked = owes(&f, &Standing { fix_asked: true, ..Standing::default() }, &rulings());
    assert_eq!(ids(&asked.fix), vec!["conflict", "ci", "asked", "thread"]);
}

// traces: T3 keep "A review bot's standalone comment, failure reply or not, never makes a fix owed; only its formal reviews and inline threads count"
// traces: T3 not "a bot comment counted as review feedback that starts a fix (report 44)"
#[test]
fn a_review_bots_standalone_comment_never_owes_but_its_formal_review_and_threads_do() {
    let mut f = facts();
    f.comments.push(comment("C1", bot("coderabbitai")));
    f.comments.push(github::Comment { id: "C2".to_owned(), by: bot("coderabbitai"), body: "Review failed: please try again".to_owned() });
    assert!(owes(&f, &Standing::default(), &rulings()).fix.is_empty());

    f.reviews.push(review("R1", bot("coderabbitai"), ReviewState::Commented));
    f.threads.push(thread("T1", bot("coderabbitai")));

    assert_eq!(ids(&owes(&f, &Standing::default(), &rulings()).fix), vec!["comment-review", "thread"]);
}

// traces: T3 not "KI-18: rulings hard-coded instead of declared"
#[test]
fn a_bot_the_rulings_do_not_name_as_a_review_bot_raises_nothing() {
    let mut f = facts();
    f.reviews.push(review("R1", bot("dependabot"), ReviewState::Commented));
    f.threads.push(thread("T1", bot("dependabot")));
    assert!(owes(&f, &Standing::default(), &rulings()).fix.is_empty());

    let mut named = rulings();
    named.review_bots.push("dependabot".to_owned());
    assert_eq!(ids(&owes(&f, &Standing::default(), &named).fix), vec!["comment-review", "thread"]);
}

#[test]
fn an_approved_green_pr_on_the_trunk_may_land_and_leave_draft() {
    let report = gates(&approved(), &rulings());

    assert!(report.land.is_empty() && report.ready.is_empty(), "{report:?}");
}

#[test]
fn a_pr_with_nothing_met_names_every_gate() {
    let mut f = facts();
    f.reviews.push(review("R1", person_author("ana"), ReviewState::ChangesRequested));
    f.ci = Some(Ci::Running);
    f.mergeable = Mergeable::Conflicting;
    f.draft = true;
    f.base_ref = "brian/pr-6".to_owned();
    f.labels.push(ADR_LABEL.to_owned());

    let report = gates(&f, &rulings());

    assert_eq!(report.land, vec![Gate::Approval, Gate::ChangesRequested, Gate::Ci, Gate::Conflict, Gate::Draft, Gate::Stacked, Gate::Adr]);
    assert_eq!(report.ready, vec![Gate::Stacked, Gate::Ci, Gate::Adr]);
}

// traces: T3 not "KI-18: rulings hard-coded instead of declared"
#[test]
fn the_trunk_ruling_decides_which_prs_are_stacked() {
    let mut f = approved();
    f.base_ref = "develop".to_owned();
    assert_eq!(gates(&f, &rulings()).ready, vec![Gate::Stacked]);

    let mut develop = rulings();
    develop.trunk = "develop".to_owned();
    assert!(gates(&f, &develop).ready.is_empty());
}

#[test]
fn a_commented_review_owes_only_at_the_head_and_until_its_reviewer_gives_a_verdict_there() {
    let older = "older0000000000000000000000000000000000001".to_owned();
    let mut f = approved();
    f.reviews.push(review("R1", person_author("tarun"), ReviewState::Commented));
    f.reviews.push(github::Review { head: Some(older.clone()), ..review("R2", person_author("lee"), ReviewState::Commented) });
    f.reviews.push(review("R3", person_author("kim"), ReviewState::Commented));
    f.reviews.push(github::Review { head: Some(older), ..review("R4", person_author("kim"), ReviewState::ChangesRequested) });
    f.reviews.push(review("R5", person_author("tarun"), ReviewState::Approved));

    let owed: Vec<String> = owes(&f, &Standing::default(), &rulings()).followups.into_iter().map(|each| each.id).collect();

    assert_eq!(owed, vec!["comment-review:R3"]);
}

const OLDER: &str = "older0000000000000000000000000000000000001";

fn at_older(review: github::Review) -> github::Review {
    github::Review { head: Some(OLDER.to_owned()), ..review }
}

// traces: T3 keep "The land gate counts an approval only at the PR's head"
#[test]
fn an_approval_of_an_older_head_does_not_let_the_pr_land() {
    let mut f = facts();
    f.reviews.push(at_older(review("R1", person_author("ana"), ReviewState::Approved)));

    assert_eq!(gates(&f, &rulings()).land, vec![Gate::Approval]);
}

// traces: T3 keep "a change request keeps blocking until its reviewer approves later or a person dismisses it; a new commit never clears one"
#[test]
fn a_change_request_on_an_older_head_blocks_until_its_reviewer_approves_or_a_person_dismisses_it() {
    let mut f = approved();
    f.reviews.push(at_older(review("R2", person_author("kim"), ReviewState::ChangesRequested)));
    assert_eq!(gates(&f, &rulings()).land, vec![Gate::ChangesRequested]);

    let mut approved_later = f.clone();
    approved_later.reviews.push(review("R3", person_author("kim"), ReviewState::Approved));
    assert!(gates(&approved_later, &rulings()).land.is_empty());

    let mut dismissed = approved();
    dismiss(&mut dismissed, at_older(review("R2", person_author("kim"), ReviewState::ChangesRequested)), Some(person_author("lee")));
    assert!(gates(&dismissed, &rulings()).land.is_empty());
}

// traces: T3 keep "Tend never counts its own hand toward its gates"
#[test]
fn an_approval_through_tends_own_token_does_not_let_the_pr_land() {
    let mut f = facts();
    f.reviews.push(review("R1", person_author(TEND), ReviewState::Approved));

    assert_eq!(gates(&f, &rulings()).land, vec![Gate::Approval]);
}

// traces: T3 keep "an approval or a dismissal made through Tend's token (an agent's `pr.review` or `pr.dismiss`) does not satisfy the land gate, so an agent can review and answer, but never vouch for its own landing"
#[test]
fn a_change_request_tends_own_token_dismissed_still_blocks_the_land() {
    let mut f = approved();
    dismiss(&mut f, review("R2", person_author("kim"), ReviewState::ChangesRequested), Some(person_author(TEND)));

    assert_eq!(gates(&f, &rulings()).land, vec![Gate::ChangesRequested]);
}

// traces: T3 keep "the land gate reads the login of Tend's token from GitHub and ignores every approval that login wrote"
#[test]
fn an_approval_by_tends_login_in_any_case_or_with_a_bot_suffix_never_lets_the_pr_land() {
    for login in ["Tend-Agent", "TEND-AGENT", "tend-agent[bot]"] {
        let mut f = facts();
        f.reviews.push(review("R1", person_author(login), ReviewState::Approved));

        assert_eq!(gates(&f, &rulings()).land, vec![Gate::Approval], "{login}");
    }
}

// traces: T3 keep "and every dismissal it made (the dismissal event's actor), however it was made"
#[test]
fn a_change_request_dismissed_by_tends_login_a_bot_or_a_lost_account_still_blocks_the_land() {
    for by in [Some(person_author("Tend-Agent[bot]")), Some(bot("mergify")), None] {
        let mut f = approved();
        dismiss(&mut f, review("R2", person_author("kim"), ReviewState::ChangesRequested), by.clone());

        assert_eq!(gates(&f, &rulings()).land, vec![Gate::ChangesRequested], "{by:?}");
    }
}

// traces: T3 keep "whether or not Tend's call saw an answer, so a lost reply never turns Tend's approval into a person's"
#[test]
fn an_approval_tends_token_wrote_counts_as_tends_from_its_login_alone() {
    let mut f = facts();
    f.reviews.push(review("R1", person_author(TEND), ReviewState::Approved));
    f.reviews.push(review("R2", person_author("ana"), ReviewState::Commented));

    assert_eq!(gates(&f, &rulings()).land, vec![Gate::Approval], "nothing but the login tells Tend's approval");
}

// traces: T2 keep "a list GitHub cut short counts as unknown, which keeps the land gate shut"
#[test]
fn a_pr_whose_reviews_were_not_read_whole_never_lands() {
    let mut cut_short = approved();
    cut_short.whole = false;
    let mut tend_unknown = approved();
    tend_unknown.tend = None;

    assert_eq!(gates(&cut_short, &rulings()).land, vec![Gate::Unread]);
    assert!(gates(&tend_unknown, &rulings()).land.contains(&Gate::Approval), "unknown, anyone might be Tend");
}

// traces: S6 keep "Only a trusted PR reaches an agent"
#[test]
fn a_pr_is_trusted_only_from_the_repository_itself_by_its_owner_a_member_or_a_collaborator() {
    use github::Association::{Collaborator, Member, Other, Owner};
    let by = |association, fork| pr::trusted(&github::PrFacts { association, fork, ..facts() });

    assert!(by(Owner, false) && by(Member, false) && by(Collaborator, false));
    assert!(!by(Owner, true), "a fork's PR is never trusted, whoever wrote it");
    assert!(!by(Other, false), "a contributor, a first-timer or no tie at all is not trusted");
}
