#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{TEND, answer, detail_of, garden, list_page, older, page_before, pull, query, start_of, wear};
use futures::executor::block_on;
use github::{Item, PrFacts, ReviewState, pulls};
use serde_json::{Value, json};

fn review(id: &str, login: &str, state: &str) -> Value {
    json!({ "id": id, "author": { "__typename": "User", "login": login }, "state": state, "body": "", "commit": { "oid": common::head(1, 1) } })
}

fn dismissal(review: &str, actor: Value, was: &str) -> Value {
    json!({ "actor": actor, "previousReviewState": was, "review": { "id": review } })
}

fn user(login: &str) -> Value {
    json!({ "__typename": "User", "login": login })
}

/// PR 1 with `reviews` and `dismissals` as its detail read's lists.
fn pr_with(reviews: Value, dismissals: Value) -> Value {
    let mut pull = pull(1, 1);
    pull["reviews"] = reviews;
    pull["timelineItems"] = dismissals;
    pull
}

/// The one PR a pass over `o/r` read, answering `answers` after the list.
fn read(answers: Vec<tend_sdk::world::HttpResponse>) -> (PrFacts, Vec<Value>) {
    let garden = garden();
    let world = garden.world();
    answer(world, list_page(&[(1, 1)]));
    for each in answers {
        answer(world, each);
    }
    let items = block_on(pulls(&wear(&garden, "lander"), query())).unwrap();
    let Some(Item::Read { facts, .. }) = items.into_iter().next() else { panic!("no PR read") };
    let sent = world.http.sent().iter().map(|request| serde_json::from_slice(&request.body).unwrap()).collect();
    (facts, sent)
}

fn ids(facts: &PrFacts) -> Vec<&str> {
    facts.reviews.iter().map(|review| review.id.as_str()).collect()
}

// traces: T2 keep "A PR's reviews and dismissals are read whole or not trusted: each list is paged to its start"
#[test]
fn a_prs_reviews_and_dismissals_are_paged_back_to_their_start() {
    let newest = pr_with(
        page_before("r-cursor", vec![review("R3", "kim", "APPROVED")]),
        page_before("d-cursor", vec![dismissal("R2", user("lee"), "CHANGES_REQUESTED")]),
    );
    let (facts, sent) = read(vec![
        detail_of(newest),
        older("reviews", start_of(vec![review("R1", "lee", "DISMISSED"), review("R2", "lee", "DISMISSED")])),
        older("timelineItems", start_of(vec![dismissal("R1", user("lee"), "APPROVED")])),
    ]);

    assert_eq!(ids(&facts), vec!["R1", "R2", "R3"]);
    let dismissed: Vec<&str> = facts.dismissals.iter().map(|each| each.review.as_str()).collect();
    assert_eq!(dismissed, vec!["R1", "R2"]);
    assert!(facts.whole);
    assert_eq!(facts.tend.as_deref(), Some(TEND));
    let befores: Vec<&Value> = sent.iter().filter_map(|body| body["variables"].get("before")).collect();
    assert_eq!(befores, vec![&json!("r-cursor"), &json!("d-cursor")]);
}

// traces: T2 keep "a list GitHub cut short counts as unknown, which keeps the land gate shut"
#[test]
fn a_review_or_dismissal_list_github_cut_short_is_not_read_whole() {
    let no_cursor = json!({ "pageInfo": { "hasPreviousPage": true, "startCursor": null }, "nodes": [] });
    let (facts, _) = read(vec![detail_of(pr_with(no_cursor, start_of(Vec::new())))]);
    assert!(!facts.whole, "more reviews and no cursor to them");

    let (facts, _) =
        read(vec![detail_of(pr_with(start_of(Vec::new()), page_before("d-cursor", Vec::new()))), older("timelineItems", page_before("d-cursor", Vec::new()))]);
    assert!(!facts.whole, "an older page that answers the same cursor again");

    let mut no_page_info = pull(1, 1);
    no_page_info["reviews"] = json!({ "nodes": [] });
    let (facts, _) = read(vec![detail_of(no_page_info)]);
    assert!(!facts.whole, "a list that does not say where it starts");

    let mut unnamed = common::detail(1, 1);
    let mut body: Value = serde_json::from_slice(&unnamed.body).unwrap();
    body["data"]["viewer"] = Value::Null;
    unnamed.body = body.to_string().into();
    let (facts, _) = read(vec![unnamed]);
    assert!(!facts.whole && facts.tend.is_none(), "a read that did not name Tend's own login");
}

// traces: T2 keep "A dismissal clears a change request only when a human did it, by login compared without case and without a `[bot]` suffix, and that login is not Tend's own"
#[test]
fn a_dismissal_counts_as_a_persons_only_when_a_human_other_than_tend_made_it() {
    let dismissals = vec![
        dismissal("R1", user("kim"), "CHANGES_REQUESTED"),
        dismissal("R2", json!({ "__typename": "Bot", "login": "mergify" }), "CHANGES_REQUESTED"),
        dismissal("R3", user("Tend-Agent"), "CHANGES_REQUESTED"),
        dismissal("R4", user("TEND-AGENT[bot]"), "CHANGES_REQUESTED"),
        dismissal("R5", Value::Null, "CHANGES_REQUESTED"),
    ];
    let reviews = ["R1", "R2", "R3", "R4", "R5"].map(|id| review(id, "lee", "DISMISSED")).to_vec();
    let (facts, _) = read(vec![detail_of(pr_with(start_of(reviews), start_of(dismissals)))]);

    let by_person: Vec<bool> = ["R1", "R2", "R3", "R4", "R5"].map(|id| facts.dismissed_by_person(id)).to_vec();

    assert_eq!(by_person, vec![true, false, false, false, false]);
    assert_eq!(facts.dismissal("R1").map(|each| each.was), Some(ReviewState::ChangesRequested));
}
