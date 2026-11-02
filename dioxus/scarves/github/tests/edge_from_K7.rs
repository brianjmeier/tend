//! K7's edge into S3 `github`: what D24 `tendies` needs to run the GitHub scarf as Home's code
//! Tendy. D24 runs its rules as `Hand::Tendy(id)`, hands a (re)started Tendy `Event::Started` and
//! then ticks it, and keeps its `TendyId` and the scarf's store across its one restart. So a PR is
//! placed into its garden once, by the Tendy's own hand, also across that restart; a write that
//! fails for one PR troubles that PR only and never reads as a crash D24 would count; and a tick
//! with nothing placed settles.

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Clock, HttpResponse, Method};
use tend_sdk::{Cx, Event, Hand, Outcome, RuleId, ScarfId, SettingId, TendyId};

const GITHUB: ScarfId = ScarfId::from_static("github");
const GRAPHQL: &str = "https://api.github.com/graphql";

fn setting(name: &str) -> SettingId {
    SettingId::parse(name).unwrap_or_else(|error| panic!("{error:?}"))
}

fn ok(body: Value) -> HttpResponse {
    HttpResponse { status: 200, headers: Vec::new(), body: Bytes::from(body.to_string()) }
}

fn head(n: u64) -> String {
    format!("{n:0>40}")
}

fn list_page(prs: &[u64]) -> HttpResponse {
    let nodes: Vec<Value> = prs
        .iter()
        .map(|n| {
            json!({
                "number": n, "updatedAt": "2026-01-04T00:00:00Z", "headRefOid": head(*n), "baseRefOid": head(0),
                "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
                "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
            })
        })
        .collect();
    ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2026-01-05T10:00:00Z" },
        "repository": { "pullRequests": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": nodes } },
    } }))
}

fn start_of(nodes: Vec<Value>) -> Value {
    json!({ "pageInfo": { "hasPreviousPage": false, "startCursor": null }, "nodes": nodes })
}

fn detail(n: u64) -> HttpResponse {
    ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 3999, "resetAt": "2026-01-05T10:00:00Z" },
        "viewer": { "login": "tend-agent" },
        "repository": { "pullRequest": {
            "number": n, "title": format!("PR {n}"), "url": format!("https://github.com/o/r/pull/{n}"),
            "author": { "__typename": "User", "login": "brian" }, "authorAssociation": "MEMBER", "isCrossRepository": false,
            "headRefOid": head(n), "headRefName": format!("brian/pr-{n}"), "baseRefName": "main", "baseRefOid": head(0),
            "isDraft": false, "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
            "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
            "reviewRequests": { "nodes": [] }, "reviews": start_of(Vec::new()), "timelineItems": start_of(Vec::new()),
            "comments": { "nodes": [] }, "reviewThreads": { "nodes": [] },
        } },
    } }))
}

/// Queues GitHub's answers to one tick's reads of `o/r` listing `prs`.
fn github_lists(garden: &Garden, prs: &[u64]) {
    let http = &garden.world().http;
    http.respond(Method::Post, GRAPHQL, Ok(list_page(prs)));
    for n in prs {
        http.respond(Method::Post, GRAPHQL, Ok(detail(*n)));
    }
}

/// The GitHub scarf as D24 runs it, as Tendy `github`.
fn tendy(garden: &Garden) -> Cx {
    garden.wear_as(&GITHUB, Hand::Tendy(TendyId::from_static("github"))).unwrap_or_else(|refusal| panic!("{refusal:?}"))
}

fn tick(garden: &Garden, cx: &Cx) -> Vec<(RuleId, Outcome)> {
    let at = garden.world().clock.wall();
    block_on(garden.emit(cx, Event::Tick { at }))
}

fn crashed(outcomes: &[(RuleId, Outcome)]) -> Vec<String> {
    outcomes.iter().filter(|(_, outcome)| matches!(outcome, Outcome::Crashed(_))).map(|(rule, outcome)| format!("{rule}: {outcome:?}")).collect()
}

#[test]
fn edge_github_is_a_code_tendy_scarf_d24_ticks_and_whose_rules_it_can_tell_apart() {
    let scarf = scarf_github::scarf();

    assert_eq!(scarf.id, GITHUB);
    assert!(scarf.code_only, "D24 runs the GitHub scarf's rules; D11 never launches a program for it");
    let mut ids: Vec<RuleId> = scarf.rules.iter().map(|rule| rule.id()).collect();
    let all = ids.len();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), all, "D24 logs and counts each run by its rule id, so no two rules share one");
    assert!(scarf.rules.iter().all(|rule| !rule.wakes_on().is_empty()), "a rule that wakes on nothing never runs");
    assert!(scarf.rules.iter().any(|rule| rule.wakes_on().contains(&tend_sdk::EventKind::Tick)), "the card's tick is D24's tick");
}

#[test]
fn edge_github_a_tick_with_nothing_placed_settles_and_reads_nothing() {
    let garden = Garden::new(vec![pr::toolset()], vec![scarf_github::scarf()]);
    let github = tendy(&garden);

    let outcomes = tick(&garden, &github);

    let unsettled: Vec<String> =
        outcomes.iter().filter(|(_, outcome)| *outcome != Outcome::Settled).map(|(rule, outcome)| format!("{rule}: {outcome:?}")).collect();
    assert_eq!(unsettled, Vec::<String>::new(), "a quiet tick is no row of trouble in D24's log");
    assert!(garden.world().http.sent().is_empty(), "with no repository placed there is nothing to read");
}

#[test]
fn edge_github_places_each_pr_once_by_the_tendys_own_hand_across_d24s_restart() {
    let garden = Garden::new(vec![pr::toolset()], vec![scarf_github::scarf(), fixture::scarf("lander", &["pr.placed"], Vec::new())]);
    garden.choose(setting("github.token"), json!("t0ken"));
    garden.choose(setting("github.repositories"), json!(["o/r"]));
    garden.choose(setting("github.places"), json!({ "o/r": "garden" }));
    github_lists(&garden, &[1, 2]);

    let first = tick(&garden, &tendy(&garden));
    let restarted = tendy(&garden);
    let on_start = block_on(garden.emit(&restarted, Event::Started));
    github_lists(&garden, &[1, 2]);
    let second = tick(&garden, &restarted);

    assert_eq!(
        crashed(&[first, on_start, second].concat()),
        Vec::<String>::new(),
        "a progress note GitHub never answered is that PR's trouble, never a crash D24 restarts for"
    );
    let lander = garden.wear(&ScarfId::from_static("lander")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    assert_eq!(block_on(pr::placed(&lander, "o/r")), Ok(vec![1, 2]), "the garden's Lander reads PRs 1 and 2 as placed with it");
    let notes: Vec<String> = garden.world().http.sent().into_iter().filter(|sent| sent.url.ends_with("/comments")).map(|sent| sent.url).collect();
    assert_eq!(
        notes,
        vec!["https://api.github.com/repos/o/r/issues/1/comments", "https://api.github.com/repos/o/r/issues/2/comments"],
        "PRs 1 and 2 are each placed once, whatever the restart"
    );
}

/// GitHub's detail answer for PR `n` of `o/r` by an author GitHub ties to the repository as
/// `association`, from a fork or not.
fn detail_by(n: u64, association: &str, fork: bool) -> HttpResponse {
    ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 3999, "resetAt": "2026-01-05T10:00:00Z" },
        "viewer": { "login": "tend-agent" },
        "repository": { "pullRequest": {
            "number": n, "title": format!("PR {n}"), "url": format!("https://github.com/o/r/pull/{n}"),
            "author": { "__typename": "User", "login": "someone" }, "authorAssociation": association, "isCrossRepository": fork,
            "headRefOid": head(n), "headRefName": format!("someone/pr-{n}"), "baseRefName": "main", "baseRefOid": head(0),
            "isDraft": false, "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
            "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
            "reviewRequests": { "nodes": [] }, "reviews": start_of(Vec::new()), "timelineItems": start_of(Vec::new()),
            "comments": { "nodes": [] }, "reviewThreads": { "nodes": [] },
        } },
    } }))
}

/// A garden where Home's GitHub Tendy places `o/r` in `garden`, and the `lander` fixture there
/// reads what is placed with it.
fn placing_garden() -> Garden {
    let garden = Garden::new(vec![pr::toolset()], vec![scarf_github::scarf(), fixture::scarf("lander", &["pr.placed"], Vec::new())]);
    garden.choose(setting("github.token"), json!("t0ken"));
    garden.choose(setting("github.repositories"), json!(["o/r"]));
    garden.choose(setting("github.places"), json!({ "o/r": "garden" }));
    garden
}

fn placed_with_the_lander(garden: &Garden) -> Result<Vec<u64>, tend_sdk::Answer> {
    let lander = garden.wear(&ScarfId::from_static("lander")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    block_on(pr::placed(&lander, "o/r"))
}

fn noted(garden: &Garden) -> Vec<String> {
    garden.world().http.sent().into_iter().filter(|sent| sent.url.ends_with("/comments")).map(|sent| sent.url).collect()
}

#[test]
fn edge_github_a_trusted_pr_is_placed_and_noted_on_the_one_tick_that_first_reads_it() {
    let garden = placing_garden();
    github_lists(&garden, &[1]);

    let outcomes = tick(&garden, &tendy(&garden));

    assert_eq!(crashed(&outcomes), Vec::<String>::new());
    assert_eq!(
        placed_with_the_lander(&garden),
        Ok(vec![1]),
        "D24 runs one event's rules side by side, so a placement that waits on another rule's read lags a tick"
    );
    assert_eq!(noted(&garden), vec!["https://api.github.com/repos/o/r/issues/1/comments"], "the PR is noted as placed on the same tick");
}

#[test]
fn edge_github_a_pr_from_a_fork_or_by_an_outside_author_is_left_unplaced_and_unnoted() {
    let garden = placing_garden();
    let http = &garden.world().http;
    http.respond(Method::Post, GRAPHQL, Ok(list_page(&[1, 2, 3])));
    http.respond(Method::Post, GRAPHQL, Ok(detail_by(1, "COLLABORATOR", false)));
    http.respond(Method::Post, GRAPHQL, Ok(detail_by(2, "MEMBER", true)));
    http.respond(Method::Post, GRAPHQL, Ok(detail_by(3, "CONTRIBUTOR", false)));

    let outcomes = tick(&garden, &tendy(&garden));

    assert_eq!(crashed(&outcomes), Vec::<String>::new());
    assert_eq!(placed_with_the_lander(&garden), Ok(vec![1]), "only a trusted PR reaches the garden's Lander, and so an agent");
    assert_eq!(noted(&garden), vec!["https://api.github.com/repos/o/r/issues/1/comments"], "an untrusted PR stays on the board, unplaced and unnoted");
}

#[test]
fn edge_github_a_pr_no_longer_listed_leaves_its_garden_on_the_next_tick() {
    let garden = placing_garden();
    let github = tendy(&garden);
    github_lists(&garden, &[1, 2]);
    let placing = tick(&garden, &github);
    github_lists(&garden, &[1]);

    let closing = tick(&garden, &github);

    assert_eq!(crashed(&[placing, closing].concat()), Vec::<String>::new());
    assert_eq!(placed_with_the_lander(&garden), Ok(vec![1]), "a PR that closed is no work for the garden's Lander, whatever order D24 ran the rules in");
}

#[test]
fn edge_github_a_tick_that_cannot_read_a_placed_repository_at_all_fails_so_d24_shows_the_outage() {
    let garden = placing_garden();

    let outcomes = tick(&garden, &tendy(&garden));

    assert_eq!(crashed(&outcomes), Vec::<String>::new());
    let failed = outcomes.iter().any(|(_, outcome)| matches!(outcome, Outcome::Failed(_)));
    assert!(failed, "GitHub answered nothing for o/r, so nothing was placed; D24 shows an outage only for a run that failed: {outcomes:?}");
}
