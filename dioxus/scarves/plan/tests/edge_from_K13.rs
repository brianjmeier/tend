//! K13's edge T1 -> S6: what the Lander takes from working hours. The Lander picks `hours.now` and
//! asks `tool_hours::now(cx)` from its rules whether the person works now, on the person's local
//! clock (devbox report 81), never UTC's. A PR meeting every land gate is merged inside the
//! person's hours and left alone outside them. A week that does not read is `Invalid` naming
//! `hours.week`; the Lander passes that refusal on as its run's failure and merges nothing on a
//! guess (agreed across this edge in step 1).

use std::time::Duration;

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::world::{Bytes, Clock, HttpResponse, Method};
use tend_sdk::{At, Cx, Event, GardenId, Outcome, RefusalKind, ScarfId, SettingId, ToolId};

const GRAPHQL: &str = "https://api.github.com/graphql";
const MERGE: &str = "https://api.github.com/repos/o/r/pulls/7/merge";
const HEAD: &str = "head0000000000000000000000000000000000007";
const WEEK: SettingId = SettingId::from_static("hours.week");
const HOUR: u64 = 3600;
const DAY: u64 = 24 * HOUR;

fn ok(body: Value) -> HttpResponse {
    HttpResponse { status: 200, headers: Vec::new(), body: Bytes::from(body.to_string()) }
}

fn rate() -> Value {
    json!({ "cost": 1, "remaining": 4000, "resetAt": "2030-01-01T00:00:00Z" })
}

/// GitHub's list of `o/r`: PR #7 alone, mergeable and green.
fn list() -> HttpResponse {
    let node = json!({
        "number": 7, "updatedAt": "2026-01-05T08:00:00Z", "headRefOid": HEAD, "baseRefOid": "base000000000000000000000000000000000001",
        "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
        "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
    });
    ok(
        json!({ "data": { "rateLimit": rate(), "repository": { "pullRequests": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": [node] } } } }),
    )
}

/// GitHub's detail of PR #7: by brian, approved by ana at its head, green, mergeable, no draft, no
/// comments or threads, its reviews read back to their start.
fn detail() -> HttpResponse {
    let start = |nodes: Value| json!({ "pageInfo": { "hasPreviousPage": false, "startCursor": null }, "nodes": nodes });
    let pull = json!({
        "id": "PR_node7", "number": 7, "title": "PR 7", "url": "https://github.com/o/r/pull/7",
        "author": { "__typename": "User", "login": "brian" }, "authorAssociation": "MEMBER", "isCrossRepository": false, "labels": { "nodes": [] },
        "headRefOid": HEAD, "headRefName": "brian/pr-7", "baseRefName": "main", "baseRefOid": "base000000000000000000000000000000000001",
        "isDraft": false, "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
        "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
        "reviewRequests": { "nodes": [] },
        "reviews": start(json!([{ "id": "R7", "author": { "__typename": "User", "login": "ana" }, "state": "APPROVED", "body": "", "commit": { "oid": HEAD } }])),
        "timelineItems": start(json!([])),
        "comments": { "nodes": [] },
        "reviewThreads": { "nodes": [] },
    });
    ok(json!({ "data": { "rateLimit": rate(), "viewer": { "login": "tend-agent" }, "repository": { "pullRequest": pull } } }))
}

/// GitHub answers one list of `o/r`, then PR #7's detail to every later read, and a merge.
fn github_shows_a_ready_pr(world: &FakeWorld) {
    world.http.respond(Method::Post, GRAPHQL, Ok(list()));
    for _ in 0..8 {
        world.http.respond(Method::Post, GRAPHQL, Ok(detail()));
    }
    world.http.respond(Method::Put, MERGE, Ok(ok(json!({ "sha": HEAD, "merged": true }))));
}

fn garden() -> Garden {
    let home = fixture::scarf("home", &["pr.place"], Vec::new());
    let garden =
        Garden::new(vec![tool_hours::toolset(), pr::toolset(), unblock::toolset(), plan::toolset(), tickets::toolset()], vec![scarf_plan::scarf(), home]);
    garden.choose(SettingId::from_static("github.token"), json!("t0ken"));
    garden.choose(SettingId::from_static("github.repositories"), json!(["o/r"]));
    let home = garden.wear(&ScarfId::from_static("home")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    block_on(pr::place(&home, "o/r", &GardenId::from_static("garden"), &[7], &[])).unwrap_or_else(|answer| panic!("{answer:?}"));
    garden
}

fn lander(garden: &Garden) -> Cx {
    garden.wear(&scarf_plan::scarf().id).unwrap_or_else(|refusal| panic!("{refusal:?}"))
}

fn tick(garden: &Garden, cx: &Cx) -> Vec<Outcome> {
    let at: At = garden.world().clock.wall();
    block_on(garden.emit(cx, Event::Tick { at })).into_iter().filter(|(rule, _)| rule.as_str().starts_with("lander.")).map(|(_, outcome)| outcome).collect()
}

fn merges(world: &FakeWorld) -> usize {
    world.http.sent().iter().filter(|sent| sent.method == Method::Put && sent.url == MERGE).count()
}

fn honolulu_weekdays_nine_to_six(garden: &Garden) {
    garden.choose(WEEK, json!({ "zone": "Pacific/Honolulu", "days": [1, 2, 3, 4, 5], "start": 9, "end": 18 }));
}

#[test]
fn the_lander_picks_hours_now() {
    assert!(scarf_plan::scarf().tools.contains(&ToolId::from_static("hours.now")));
}

#[test]
fn a_ready_pr_is_left_alone_on_a_sunday_night_in_honolulu_while_utc_is_monday_morning() {
    let garden = garden();
    honolulu_weekdays_nine_to_six(&garden);
    // FakeWorld starts Monday 2026-01-05 09:00 UTC. Sunday 2026-01-11 23:30 HST is Monday 2026-01-12
    // 09:30 UTC: inside a UTC weekday's 9–18, outside the person's week.
    garden.world().clock.advance(Duration::from_secs(7 * DAY + 30 * 60));
    github_shows_a_ready_pr(garden.world());
    let cx = lander(&garden);

    tick(&garden, &cx);

    assert_eq!(merges(garden.world()), 0, "the person's Sunday night is outside their hours, whatever UTC's weekday");
}

#[test]
fn a_ready_pr_is_merged_on_monday_morning_in_honolulu_while_utc_is_evening() {
    let garden = garden();
    honolulu_weekdays_nine_to_six(&garden);
    // Monday 2026-01-12 09:30 HST is 19:30 UTC: outside a UTC 9–18, inside the person's week.
    garden.world().clock.advance(Duration::from_secs(7 * DAY + 10 * HOUR + 30 * 60));
    github_shows_a_ready_pr(garden.world());
    let cx = lander(&garden);

    tick(&garden, &cx);

    assert_eq!(merges(garden.world()), 1, "a PR meeting every land gate is merged once inside the person's hours");
}

#[test]
fn a_week_that_does_not_read_fails_the_land_run_naming_hours_week_and_merges_nothing() {
    let garden = garden();
    garden.choose(WEEK, json!({ "zone": "Mars/Olympus", "days": [1, 2, 3, 4, 5], "start": 9, "end": 18 }));
    github_shows_a_ready_pr(garden.world());
    let cx = lander(&garden);

    let outcomes = tick(&garden, &cx);

    assert_eq!(merges(garden.world()), 0, "no merge on a guessed week");
    let failed = outcomes
        .iter()
        .any(|outcome| matches!(outcome, Outcome::Failed(refusal) if refusal.kind == RefusalKind::Invalid && refusal.why.contains("hours.week")));
    assert!(failed, "the land run fails with T1's refusal naming hours.week: {outcomes:?}");
}
