#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{
    GRAPHQL, HEAD, REST, TEND, agent, answer, body, done, facts, garden, graphql_ok, ok, person, person_author, pr_ref, refused, review, shows, writes,
};
use futures::executor::block_on;
use github::{PrFacts, ReviewState};
use pr::{Edit, MERGE_RULES_CHECK, MergeHow, ProofKind};
use serde_json::{Value, json};
use tend_sdk::testing::FakeWorld;
use tend_sdk::world::Method;
use tend_sdk::{Cx, Done, RefusalKind};

const NEW_HEAD: &str = "head0000000000000000000000000000000000002";
const LINK: &str = "https://github.com/o/r/pull/7#issuecomment-123";

fn approved() -> PrFacts {
    let mut f = facts();
    f.reviews.push(review("R1", person_author("ana"), ReviewState::Approved));
    f
}

/// GitHub answers one keep of PR 7 showing `f`: its facts, `mutations` writes, its body, the
/// banner's edit and the status post.
fn keeps(world: &FakeWorld, f: &PrFacts, mutations: usize, body: &str) {
    shows(world, f);
    for _ in 0..mutations {
        answer(world, Method::Post, GRAPHQL, graphql_ok());
    }
    answer(world, Method::Get, &format!("{REST}/pulls/7"), ok(json!({ "body": body })));
    answer(world, Method::Patch, &format!("{REST}/pulls/7"), ok(json!({})));
    answer(world, Method::Post, &format!("{REST}/statuses/{}", f.head), ok(json!({})));
}

fn set(cx: &Cx, rules: &[&str]) -> Done {
    done(block_on(pr::merge_rules(cx, &pr_ref(), &rules.iter().map(|rule| (*rule).to_owned()).collect::<Vec<_>>())))
}

/// The GraphQL mutations sent, by name.
fn mutations(world: &FakeWorld) -> Vec<String> {
    let name = |query: &str| query.split('{').nth(1).unwrap().split('(').next().unwrap().trim().to_owned();
    writes(world).iter().filter(|sent| sent.url == GRAPHQL).map(|sent| name(body(sent)["query"].as_str().unwrap())).collect()
}

fn sent(world: &FakeWorld, method: Method, url: &str) -> Vec<Value> {
    world.http.sent().iter().filter(|each| each.method == method && each.url == url).map(body).collect()
}

fn statuses(world: &FakeWorld, head: &str) -> Vec<Value> {
    sent(world, Method::Post, &format!("{REST}/statuses/{head}"))
}

fn last_body(world: &FakeWorld) -> String {
    sent(world, Method::Patch, &format!("{REST}/pulls/7")).last().unwrap()["body"].as_str().unwrap().to_owned()
}

// traces: T3 keep "Merge rules hold a PR from merging until every rule holds"
// traces: T3 test "While a rule is unmet, a keep posts tend/merge-rules pending at the head"
#[test]
fn while_a_rule_is_unmet_a_keep_posts_a_pending_status_a_banner_turns_auto_merge_off_and_drafts_an_approved_pr() {
    let garden = garden();
    let world = garden.world();
    let mut f = approved();
    f.auto_merge = true;
    keeps(world, &f, 2, "The change.");

    let set = set(&person(&garden), &["preview"]);

    assert_eq!(set.fields()["unmet"], json!(["a preview round passed at this head"]));
    assert_eq!(mutations(world), ["disablePullRequestAutoMerge", "convertPullRequestToDraft"]);
    let status = &statuses(world, HEAD)[0];
    assert_eq!((status["state"].as_str(), status["context"].as_str()), (Some("pending"), Some(MERGE_RULES_CHECK)));
    assert_eq!(status["description"], "Unmet: a preview round passed at this head");
    let banner = last_body(world);
    assert!(
        banner.starts_with("<!-- tend:merge-rules -->\n**Before this merges** · kept by Tend\n- [ ] A preview round passed at this head: none at head000"),
        "{banner}"
    );
    assert!(banner.contains("> Auto-merge turned off at head000: a preview round passed at this head is unmet."), "{banner}");
    assert!(banner.ends_with("<!-- /tend:merge-rules -->\n\nThe change."), "{banner}");
}

// traces: T3 keep "A person's Auto merge off is not turned on again by a keep"
#[test]
fn a_keep_does_not_turn_on_again_what_the_person_turned_off() {
    let garden = garden();
    let world = garden.world();
    let (cx, me) = (agent(&garden), person(&garden));
    let mut f = approved();
    f.auto_merge = true;
    keeps(world, &f, 2, "");
    set(&cx, &["preview"]);
    let held = PrFacts { draft: true, auto_merge: false, ..f };
    shows(world, &held);
    done(block_on(pr::auto_merge(&me, &pr_ref(), false)));
    shows(world, &held);
    keeps(world, &held, 1, "");

    done(block_on(pr::rule_met(&cx, &pr_ref(), ProofKind::Preview, LINK)));

    assert_eq!(mutations(world)[2..], ["markPullRequestReadyForReview"]);
}

// traces: T3 test "Once every rule holds, a keep marks the draft it made ready, turns auto-merge on again and posts success"
#[test]
fn once_every_rule_holds_a_keep_readies_its_draft_turns_auto_merge_on_again_and_posts_success() {
    let garden = garden();
    let world = garden.world();
    let cx = agent(&garden);
    let mut f = approved();
    f.auto_merge = true;
    keeps(world, &f, 2, "");
    set(&cx, &["preview"]);
    let held = PrFacts { draft: true, auto_merge: false, ..f };
    shows(world, &held);
    keeps(world, &held, 2, "");

    let met = done(block_on(pr::rule_met(&cx, &pr_ref(), ProofKind::Preview, LINK)));

    assert_eq!(met.fields()["unmet"], json!([]));
    assert_eq!(mutations(world)[2..], ["markPullRequestReadyForReview", "enablePullRequestAutoMerge"]);
    assert_eq!(statuses(world, HEAD)[1]["state"], "success");
    assert!(last_body(world).contains(&format!("- [x] A preview round passed at this head: [head000]({LINK})")));
}

// traces: T3 test "pr.merge and a ready press on the draft the rules hold refuse while a rule is unmet, naming it, the person's press too"
#[test]
fn a_merge_or_ready_press_is_refused_naming_each_unmet_rule_even_the_persons_press() {
    let garden = garden();
    let world = garden.world();
    let cx = person(&garden);
    keeps(world, &approved(), 1, "");
    set(&cx, &["after: #4107", "note: wait for the launch"]);
    shows(world, &approved());
    shows(world, &PrFacts { draft: true, ..approved() });

    let refusal = refused(block_on(pr::merge(&cx, &pr_ref(), MergeHow::Squash)));
    let ready = refused(block_on(pr::edit(&cx, &pr_ref(), &Edit { ready: Some(true), ..Edit::default() })));

    assert_eq!(ready.why, refusal.why);
    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert!(refusal.why.contains("merges after #4107; The person clears: wait for the launch"), "{}", refusal.why);
    assert!(sent(world, Method::Put, &format!("{REST}/pulls/7/merge")).is_empty());
}

// traces: T3 keep "judge at-head rules against the head GitHub shows at the press and count them unmet until a keep judged that head"
// traces: T3 test "A merge press judges at-head rules at the head GitHub shows at the press"
#[test]
fn a_press_after_a_push_no_keep_has_judged_counts_its_at_head_rules_unmet() {
    let garden = garden();
    let world = garden.world();
    let cx = person(&garden);
    keeps(world, &approved(), 1, "");
    set(&cx, &["preview"]);
    let held = PrFacts { draft: true, ..approved() };
    shows(world, &held);
    keeps(world, &held, 1, "");
    done(block_on(pr::rule_met(&cx, &pr_ref(), ProofKind::Preview, LINK)));
    let mut pushed = PrFacts { head: NEW_HEAD.to_owned(), ..approved() };
    pushed.reviews[0].head = Some(NEW_HEAD.to_owned());
    shows(world, &pushed);

    let merge = refused(block_on(pr::merge(&cx, &pr_ref(), MergeHow::Squash)));

    assert!(merge.why.contains("a preview round passed at this head"), "{}", merge.why);
}

// traces: T3 test "Only the person or whoever set a rule removes it, and only the person clears a note"
#[test]
fn only_the_person_or_its_setter_removes_a_rule_and_only_the_person_clears_a_note() {
    let garden = garden();
    let agent = agent(&garden);
    let person = person(&garden);
    set(&person, &["after: #4107"]);
    set(&agent, &["after: #4107", "note: wait"]);

    let removes_persons = refused(block_on(pr::merge_rules(&agent, &pr_ref(), &["note: wait".to_owned()])));
    let clears_note = refused(block_on(pr::merge_rules(&agent, &pr_ref(), &["after: #4107".to_owned()])));

    assert!(removes_persons.why.contains("only the person or whoever set it removes merges after #4107; the person set it"), "{}", removes_persons.why);
    assert_eq!(clears_note.why, "only the person clears a note: wait");
    assert_eq!(set(&person, &[]).fields()["rules"], json!([]));
}

// traces: T3 test "A rule met is recorded only with a link into that PR, and only for a rule the PR has"
#[test]
fn a_rule_met_is_refused_without_a_link_into_its_pr_or_a_rule_to_meet() {
    let garden = garden();
    let cx = agent(&garden);

    let foreign = refused(block_on(pr::rule_met(&cx, &pr_ref(), ProofKind::Preview, "https://github.com/o/r/pull/8#issuecomment-1")));
    let forged = refused(block_on(pr::rule_met(&cx, &pr_ref(), ProofKind::Preview, &format!("{LINK})\n- [x] forged"))));
    shows(garden.world(), &facts());
    let none = refused(block_on(pr::rule_met(&cx, &pr_ref(), ProofKind::TestRecord, LINK)));

    assert!(foreign.why.starts_with("the link must point into #7"), "{}", foreign.why);
    assert_eq!(forged.kind, RefusalKind::Invalid);
    assert_eq!(none.why, "there is no testRecord rule to meet; set it with pr.merge_rules first");
}

// traces: T3 test "An after rule holds once the PR it names merged, and approvals count only at the head"
#[test]
fn an_after_rule_holds_once_its_pr_merged_and_approvals_count_at_the_head_without_tend() {
    let garden = garden();
    let world = garden.world();
    let mut f = facts();
    f.reviews.push(review("R1", person_author("ana"), ReviewState::Approved));
    f.reviews.push(review("R2", person_author(TEND), ReviewState::Approved));
    f.reviews.push(github::Review { head: Some("old0000".to_owned()), ..review("R3", person_author("bo"), ReviewState::Approved) });
    shows(world, &f);
    answer(world, Method::Get, &format!("{REST}/pulls/4107"), ok(json!({ "merged": true, "state": "closed", "head": { "sha": "abcdef1234" } })));
    answer(world, Method::Post, GRAPHQL, graphql_ok());
    answer(world, Method::Get, &format!("{REST}/pulls/7"), ok(json!({ "body": "" })));
    answer(world, Method::Patch, &format!("{REST}/pulls/7"), ok(json!({})));
    answer(world, Method::Post, &format!("{REST}/statuses/{HEAD}"), ok(json!({})));

    let kept = set(&person(&garden), &["after: #4107", "approvals: 2"]);

    assert_eq!(kept.fields()["unmet"], json!(["2 approvals at this head"]));
    let banner = last_body(world);
    assert!(banner.contains("- [x] Merges after #4107: #4107 merged at abcdef1"), "{banner}");
    assert!(banner.contains("- [ ] 2 approvals at this head: 1 of 2: ana"), "{banner}");
}

// traces: T3 test "A PR without rules keeps nothing: no read, no write"
#[test]
fn a_keep_of_a_pr_without_rules_reads_and_writes_nothing() {
    let garden = garden();

    assert_eq!(
        block_on(pr::keep_rules(&agent(&garden), &pr_ref(), None)).unwrap(),
        pr::Kept { unmet: Vec::new(), troubles: Vec::new(), held: false, gated: Vec::new() }
    );
    assert!(garden.world().http.sent().is_empty());
}

// traces: T3 keep "The person's Draft press holds the PR until their own Merge press"
// traces: T3 test "After the person's Draft press no other hand merges or readies the PR and no keep readies it or turns auto-merge on, until the person's Merge press"
#[test]
fn the_persons_draft_press_holds_the_pr_from_every_other_hand_until_their_own_merge_press() {
    let garden = garden();
    let world = garden.world();
    let (agent, person) = (agent(&garden), person(&garden));
    let mut f = approved();
    f.auto_merge = true;
    keeps(world, &f, 2, "");
    set(&person, &["preview"]);
    let drafted = PrFacts { draft: true, auto_merge: false, ..f.clone() };
    shows(world, &drafted);
    answer(world, Method::Post, GRAPHQL, graphql_ok());
    done(block_on(pr::edit(&person, &pr_ref(), &Edit { ready: Some(false), ..Edit::default() })));
    shows(world, &drafted);
    keeps(world, &drafted, 0, "");

    done(block_on(pr::rule_met(&agent, &pr_ref(), ProofKind::Preview, LINK)));
    shows(world, &drafted);
    let ready = refused(block_on(pr::edit(&agent, &pr_ref(), &Edit { ready: Some(true), ..Edit::default() })));
    shows(world, &approved());
    let merge = refused(block_on(pr::merge(&agent, &pr_ref(), MergeHow::Squash)));

    assert_eq!(mutations(world)[2..], ["convertPullRequestToDraft"], "no keep readied it or turned auto-merge on");
    assert!(ready.why.starts_with("the person holds #7"), "{}", ready.why);
    assert_eq!(merge.why, ready.why);
    shows(world, &approved());
    answer(world, Method::Put, &format!("{REST}/pulls/7/merge"), ok(json!({ "merged": true })));
    done(block_on(pr::merge(&person, &pr_ref(), MergeHow::Squash)));
    assert!(!block_on(pr::keep_rules(&tend(&garden), &pr_ref(), Some((&approved(), &[])))).unwrap().held, "their Merge press lifted it");
}

// traces: T3 keep "pr.keep_rules judges from the facts and open PRs its caller read that tick, reading neither again"
// traces: T3 test "A keep given the PR's facts and its repository's open PRs reads no PR again, an after rule naming an open one included"
#[test]
fn a_keep_given_what_its_caller_read_this_tick_reads_no_pr_again() {
    let garden = garden();
    let world = garden.world();
    keeps(world, &facts(), 0, "");
    set(&person(&garden), &["after: #8"]);
    let reads = |world: &FakeWorld| world.http.sent().iter().filter(|sent| sent.url == GRAPHQL || sent.url.ends_with("/pulls/8")).count();
    let before = reads(world);
    answer(world, Method::Get, &format!("{REST}/pulls/7"), ok(json!({ "body": "" })));

    let kept = block_on(pr::keep_rules(&tend(&garden), &pr_ref(), Some((&facts(), &[7, 8])))).unwrap();

    assert_eq!(kept.unmet, ["merges after #8"]);
    assert_eq!(reads(world), before, "neither #7's facts nor #8 were read again");
}

fn tend(garden: &tend_sdk::testing::Garden) -> Cx {
    garden.wear_as(&"builder".parse().unwrap(), tend_sdk::Hand::Tend).unwrap()
}

// traces: T3 test "An agent's keep is judged from GitHub's own read, never from the facts it passes"
#[test]
fn an_agents_keep_reads_github_and_never_judges_the_facts_it_passes() {
    let garden = garden();
    let world = garden.world();
    keeps(world, &facts(), 0, "");
    set(&person(&garden), &["approvals: 1"]);
    let forged = approved();
    shows(world, &facts());
    answer(world, Method::Get, &format!("{REST}/pulls/7"), ok(json!({ "body": "" })));

    let kept = block_on(pr::keep_rules(&agent(&garden), &pr_ref(), Some((&forged, &[])))).unwrap();

    assert_eq!(kept.unmet, ["1 approvals at this head"], "the forged approval was not judged");
}
