#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::time::Duration;

use common::{answer, detail, garden, heads, list_page, ok, query, wear};
use futures::executor::block_on;
use github::{Ci, Fault, Item, Mergeable, ReviewState, pulls};
use serde_json::json;
use tend_sdk::testing::fixture;
use tend_sdk::world::{Bytes, Clock, HttpResponse, Method};
use tend_sdk::{RefusalKind, SettingId};

fn minutes(n: u64) -> Duration {
    Duration::from_secs(n * 60)
}

#[test]
fn a_pass_answers_every_open_pr_with_its_facts() {
    let garden = garden();
    let world = garden.world();
    answer(world, list_page(&[(1, 1), (2, 1)]));
    answer(world, detail(1, 1));
    answer(world, detail(2, 1));

    let items = block_on(pulls(&wear(&garden, "lander"), query())).unwrap();

    let Item::Read { facts, read_at } = &items[0] else { panic!("{items:?}") };
    assert_eq!((facts.number, facts.mergeable, facts.ci, facts.draft), (1, Mergeable::Mergeable, Some(Ci::Green), false));
    assert_eq!(facts.reviews[0].state, ReviewState::Approved);
    assert!(facts.comments[0].by.bot);
    assert_eq!(facts.threads[0].opened_by.login, "ana");
    assert_eq!(*read_at, world.clock.wall());
    assert_eq!(heads(&items).len(), 2);
}

// traces: T2 keep "The PR read is a light list (head, base, mergeable, queue, auto-merge, the CI rollup as a change signal), then a detail read only for a PR whose list fields changed or whose detail is over 10 min old"
#[test]
fn an_unchanged_pr_with_a_fresh_detail_is_not_read_again() {
    let garden = garden();
    let world = garden.world();
    let cx = wear(&garden, "lander");
    answer(world, list_page(&[(1, 1), (2, 1)]));
    answer(world, detail(1, 1));
    answer(world, detail(2, 1));
    block_on(pulls(&cx, query())).unwrap();
    world.clock.advance(minutes(9));
    answer(world, list_page(&[(1, 1), (2, 1)]));

    let items = block_on(pulls(&cx, query())).unwrap();

    assert_eq!(world.http.sent().len(), 3 + 1, "the second pass sends the list alone");
    assert_eq!(heads(&items), vec![common::head(1, 1), common::head(2, 1)]);
    assert!(items.iter().all(|item| item.caught_up(world.clock.wall() - Duration::from_secs(1))));
}

// traces: T2 keep "then a detail read only for a PR whose list fields changed"
#[test]
fn a_pr_whose_list_fields_changed_is_read_again_alone() {
    let garden = garden();
    let world = garden.world();
    let cx = wear(&garden, "lander");
    answer(world, list_page(&[(1, 1), (2, 1)]));
    answer(world, detail(1, 1));
    answer(world, detail(2, 1));
    block_on(pulls(&cx, query())).unwrap();
    answer(world, list_page(&[(1, 1), (2, 2)]));
    answer(world, detail(2, 2));

    let items = block_on(pulls(&cx, query())).unwrap();

    assert_eq!(world.http.sent().len(), 3 + 2);
    assert_eq!(heads(&items), vec![common::head(1, 1), common::head(2, 2)]);
}

// traces: T2 keep "or whose detail is over 10 min old"
#[test]
fn a_detail_over_ten_minutes_old_is_read_again() {
    let garden = garden();
    let world = garden.world();
    let cx = wear(&garden, "lander");
    answer(world, list_page(&[(1, 1)]));
    answer(world, detail(1, 1));
    block_on(pulls(&cx, query())).unwrap();
    world.clock.advance(minutes(10));
    answer(world, list_page(&[(1, 1)]));
    answer(world, detail(1, 1));

    block_on(pulls(&cx, query())).unwrap();

    assert_eq!(world.http.sent().len(), 2 + 2);
}

// traces: T2 not "KI-21 and KI-B: a pass failed by one item"
#[test]
fn one_unreadable_pr_fails_only_its_own_item() {
    let garden = garden();
    let world = garden.world();
    answer(world, list_page(&[(1, 1), (2, 1), (3, 1)]));
    answer(world, detail(1, 1));
    answer(world, HttpResponse { status: 200, headers: Vec::new(), body: Bytes::from_static(b"{\"data\": {\"repository\": \xff") });
    answer(world, detail(3, 1));

    let items = block_on(pulls(&wear(&garden, "lander"), query())).unwrap();

    assert_eq!(heads(&items), vec![common::head(1, 1), "#2 failed".to_owned(), common::head(3, 1)]);
    assert!(matches!(&items[1], Item::Failed { fault: Fault::Decode { .. }, .. }));
}

#[test]
fn a_pr_github_no_longer_has_open_is_left_out() {
    let garden = garden();
    let world = garden.world();
    answer(world, list_page(&[(1, 1), (2, 1)]));
    answer(world, detail(1, 1));
    answer(world, ok(json!({ "data": { "repository": { "pullRequest": null } } })));

    let items = block_on(pulls(&wear(&garden, "lander"), query())).unwrap();

    assert_eq!(heads(&items), vec![common::head(1, 1)]);
}

// traces: T2 not "failures classified by stderr text"
#[test]
fn a_rate_limit_is_read_from_what_github_answers_never_from_its_words() {
    let garden = garden();
    let world = garden.world();
    let cx = wear(&garden, "lander");
    let says_rate_limit = HttpResponse { status: 502, headers: Vec::new(), body: Bytes::from_static(b"API rate limit exceeded") };
    answer(world, says_rate_limit);
    answer(world, list_page(&[]));

    let first = block_on(pulls(&cx, query())).map_err(common::refused).unwrap_err();
    let second = block_on(pulls(&cx, query()));

    assert_eq!(first.why, "GitHub answered HTTP 502");
    assert_eq!(second, Ok(Vec::new()), "a 502 that says rate limit starts no rest");
}

#[test]
fn a_named_retry_after_rests_every_call_until_then() {
    let garden = garden();
    let world = garden.world();
    let cx = wear(&garden, "lander");
    let refused = HttpResponse { status: 403, headers: vec![("Retry-After".to_owned(), "120".to_owned())], body: Bytes::new() };
    answer(world, refused);
    answer(world, list_page(&[]));

    let refusal = block_on(pulls(&cx, query())).map_err(common::refused).unwrap_err();
    world.clock.advance(Duration::from_secs(119));
    let resting = block_on(pulls(&cx, query())).map_err(common::refused).unwrap_err();
    world.clock.advance(Duration::from_secs(1));
    let after = block_on(pulls(&cx, query()));

    assert_eq!(refusal.kind, RefusalKind::Unreachable);
    assert_eq!(refusal.why, "GitHub rate limit hit, resting until 2026-01-05T09:02:00Z");
    assert_eq!(resting.why, refusal.why);
    assert_eq!(after, Ok(Vec::new()));
    assert_eq!(world.http.sent().len(), 2, "nothing is sent while resting");
}

#[test]
fn blind_rests_double_up_to_thirty_minutes() {
    let garden = garden();
    let world = garden.world();
    let cx = wear(&garden, "lander");
    let mut rests = Vec::new();
    for _ in 0..5 {
        answer(world, HttpResponse { status: 429, headers: Vec::new(), body: Bytes::new() });
        let start = world.clock.wall();
        let refusal = block_on(pulls(&cx, query())).map_err(common::refused).unwrap_err();
        let until: tend_sdk::At = refusal.why.rsplit(' ').next().unwrap().parse().unwrap();
        rests.push(until.duration_since(start).as_secs() / 60);
        world.clock.advance(until.duration_since(start).unsigned_abs());
    }

    assert_eq!(rests, vec![5, 10, 20, 30, 30]);
}

#[test]
fn an_answer_ends_the_run_of_refusals() {
    let garden = garden();
    let world = garden.world();
    let cx = wear(&garden, "lander");
    answer(world, HttpResponse { status: 429, headers: Vec::new(), body: Bytes::new() });
    block_on(pulls(&cx, query())).map_err(common::refused).unwrap_err();
    world.clock.advance(minutes(5));
    answer(world, list_page(&[]));
    block_on(pulls(&cx, query())).unwrap();
    answer(world, HttpResponse { status: 429, headers: Vec::new(), body: Bytes::new() });

    let refusal = block_on(pulls(&cx, query())).map_err(common::refused).unwrap_err();

    assert_eq!(refusal.why, "GitHub rate limit hit, resting until 2026-01-05T09:10:00Z", "five minutes again, not ten");
}

#[test]
fn an_exhausted_graphql_budget_rests_until_its_reset() {
    let garden = garden();
    let world = garden.world();
    let cx = wear(&garden, "lander");
    answer(
        world,
        ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 0, "resetAt": "2026-01-05T09:30:00Z" },
        "repository": { "pullRequests": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": [] } },
    } })),
    );
    block_on(pulls(&cx, query())).unwrap();

    let refusal = block_on(pulls(&cx, query())).map_err(common::refused).unwrap_err();

    assert_eq!(refusal.why, "GitHub rate limit hit, resting until 2026-01-05T09:30:00Z");
}

// traces: T2 not "a budget primitive in core"
#[test]
fn every_scarf_that_picks_github_pulls_shares_one_budget() {
    let garden = garden();
    let world = garden.world();
    answer(world, HttpResponse { status: 429, headers: Vec::new(), body: Bytes::new() });
    block_on(pulls(&wear(&garden, "lander"), query())).map_err(common::refused).unwrap_err();

    let other = block_on(pulls(&wear(&garden, "reviewer"), query())).map_err(common::refused).unwrap_err();

    assert_eq!(other.why, "GitHub rate limit hit, resting until 2026-01-05T09:05:00Z");
}

#[test]
fn a_read_before_the_last_act_is_not_caught_up() {
    let garden = garden();
    let world = garden.world();
    answer(world, list_page(&[(1, 1)]));
    answer(world, detail(1, 1));
    let acted_at = world.clock.wall();
    let before = block_on(pulls(&wear(&garden, "lander"), query())).unwrap();
    world.clock.advance(Duration::from_secs(1));

    assert!(!before[0].caught_up(acted_at), "read in the same moment as the act");
    assert!(before[0].caught_up(acted_at - Duration::from_secs(1)));
    assert!(!Item::<()>::Failed { number: 1, fault: Fault::Timeout }.caught_up(acted_at - minutes(60)));
}

#[test]
fn a_read_without_the_token_is_refused_naming_it() {
    let garden = tend_sdk::testing::Garden::new(vec![github::toolset()], vec![fixture::scarf("lander", &["github.pulls"], Vec::new())]);

    let refusal = block_on(pulls(&wear(&garden, "lander"), query())).map_err(common::refused).unwrap_err();

    assert_eq!((refusal.kind, refusal.why.as_str()), (RefusalKind::Invalid, "github.token is not given yet"));
    assert!(garden.world().http.sent().is_empty());
}

#[test]
fn the_token_goes_to_github_as_a_bearer_header() {
    let garden = garden();
    answer(garden.world(), list_page(&[]));
    garden.choose(SettingId::parse("github.token").unwrap(), json!("s3cret"));

    block_on(pulls(&wear(&garden, "lander"), query())).unwrap();

    let sent = garden.world().http.sent();
    assert!(sent[0].headers.contains(&("authorization".to_owned(), "bearer s3cret".to_owned())));
}

#[test]
fn a_scarf_that_does_not_pick_github_pulls_is_refused() {
    let garden = tend_sdk::testing::Garden::new(vec![github::toolset()], vec![fixture::scarf("scout", &[], Vec::new())]);

    let refusal = block_on(pulls(&wear(&garden, "scout"), query())).map_err(common::refused).unwrap_err();

    assert_eq!(refusal.kind, RefusalKind::Denied);
}

#[test]
fn a_graphql_rate_limited_error_rests_and_doubles_like_any_refusal() {
    let garden = garden();
    let world = garden.world();
    let cx = wear(&garden, "lander");
    let limited = || ok(json!({ "data": null, "errors": [{ "type": "RATE_LIMITED", "message": "API rate limit exceeded" }] }));
    answer(world, limited());
    let first = block_on(pulls(&cx, query())).map_err(common::refused).unwrap_err();
    world.clock.advance(minutes(5));
    answer(world, limited());

    let second = block_on(pulls(&cx, query())).map_err(common::refused).unwrap_err();

    assert_eq!(first.why, "GitHub rate limit hit, resting until 2026-01-05T09:05:00Z");
    assert_eq!(second.why, "GitHub rate limit hit, resting until 2026-01-05T09:15:00Z");
}

#[test]
fn an_answer_beside_a_refusal_keeps_the_rest_in_force() {
    let garden = garden();
    let world = garden.world();
    let cx = wear(&garden, "lander");
    answer(world, list_page(&[(1, 1), (2, 1)]));
    answer(world, HttpResponse { status: 429, headers: Vec::new(), body: Bytes::new() });
    answer(world, detail(2, 1));

    let items = block_on(pulls(&cx, query())).unwrap();
    let after = block_on(pulls(&cx, query())).map_err(common::refused).unwrap_err();

    assert!(matches!(&items[0], Item::Failed { fault: Fault::Resting { .. }, .. }));
    assert_eq!(after.why, "GitHub rate limit hit, resting until 2026-01-05T09:05:00Z");
}

fn ci_of(state: &str, more: bool, checks: serde_json::Value) -> Option<Ci> {
    let garden = garden();
    let world = garden.world();
    let mut pull = common::pull(1, 1);
    pull["commits"] =
        json!({ "nodes": [{ "commit": { "statusCheckRollup": { "state": state, "contexts": { "pageInfo": { "hasNextPage": more }, "nodes": checks } } } }] });
    answer(world, list_page(&[(1, 1)]));
    answer(world, common::detail_of(pull));
    let items = block_on(pulls(&wear(&garden, "lander"), query())).unwrap();
    let Item::Read { facts, .. } = &items[0] else { panic!("{items:?}") };
    facts.ci
}

fn run(name: &str, status: &str, conclusion: Option<&str>, started: &str) -> serde_json::Value {
    json!({ "__typename": "CheckRun", "name": name, "status": status, "conclusion": conclusion, "startedAt": started })
}

// traces: T2 keep "CI is the latest run of each check by start"
#[test]
fn ci_reads_the_latest_run_of_each_check_and_the_rollup_only_when_the_check_page_is_cut_short() {
    let cancelled = run("adr-gate", "COMPLETED", Some("CANCELLED"), "2026-01-01T10:00:00Z");
    let rerun = run("adr-gate", "COMPLETED", Some("SUCCESS"), "2026-01-01T10:00:13Z");
    let status = json!({ "__typename": "StatusContext", "context": "deploy", "state": "SUCCESS" });
    assert_eq!(ci_of("FAILURE", false, json!([rerun, cancelled, status])), Some(Ci::Green), "a cancelled run a later one replaced is not CI failing");
    let going = run("adr-gate", "IN_PROGRESS", None, "2026-01-01T09:00:00Z");
    assert_eq!(ci_of("FAILURE", false, json!([cancelled, going])), Some(Ci::Running), "a run still going is the newest");
    let failed = run("test", "COMPLETED", Some("FAILURE"), "2026-01-01T10:00:00Z");
    assert_eq!(ci_of("PENDING", false, json!([rerun, failed])), Some(Ci::Red));
    assert_eq!(ci_of("FAILURE", true, json!([rerun])), Some(Ci::Red), "an incomplete check page falls back to the rollup");
}

fn check_runs_url(head: &str, page: u32) -> String {
    format!("https://api.github.com/repos/o/r/commits/{head}/check-runs?per_page=100&page={page}")
}

fn rest_run(name: &str, conclusion: &str, started: &str) -> serde_json::Value {
    json!({ "name": name, "status": "completed", "conclusion": conclusion, "started_at": started })
}

fn stacked(rollup: serde_json::Value) -> serde_json::Value {
    let mut pull = common::pull(1, 1);
    pull["baseRefName"] = json!("brian/pr-0");
    pull["commits"] = json!({ "nodes": [{ "commit": { "statusCheckRollup": rollup } }] });
    pull
}

// traces: T2 keep "A PR whose base is not the repository's default branch adds its head's check runs to the rollup's"
#[test]
fn a_stacked_pr_whose_dispatched_required_ci_failed_reads_failing_though_the_rollup_says_passing() {
    let garden = garden();
    let world = garden.world();
    let unit = run("unit", "COMPLETED", Some("SUCCESS"), "2026-01-01T10:00:00Z");
    answer(world, list_page(&[(1, 1)]));
    answer(world, common::detail_of(stacked(json!({ "state": "SUCCESS", "contexts": { "pageInfo": { "hasNextPage": false }, "nodes": [unit] } }))));
    let runs = json!({ "total_count": 2, "check_runs": [
        rest_run("required-ci", "failure", "2026-01-01T10:05:00Z"),
        rest_run("unit", "success", "2026-01-01T10:00:00Z"),
    ] });
    world.http.respond(Method::Get, check_runs_url(&common::head(1, 1), 1), Ok(ok(runs)));

    let items = block_on(pulls(&wear(&garden, "lander"), query())).unwrap();

    let Item::Read { facts, .. } = &items[0] else { panic!("{items:?}") };
    assert_eq!(facts.ci, Some(Ci::Red));
    assert_eq!(facts.passed_checks, vec!["unit".to_owned()]);
}

// traces: T2 keep "A PR on the default branch reads the rollup alone"
#[test]
fn a_pr_on_the_default_branch_reads_no_check_runs() {
    let garden = garden();
    let world = garden.world();
    answer(world, list_page(&[(1, 1)]));
    answer(world, detail(1, 1));

    let items = block_on(pulls(&wear(&garden, "lander"), query())).unwrap();

    assert!(matches!(&items[0], Item::Read { facts, .. } if facts.ci == Some(Ci::Green)));
    assert_eq!(world.http.sent().len(), 2, "the list and the detail, nothing more");
}

// traces: T2 keep "read page by page"
#[test]
fn a_stacked_pr_reads_its_check_runs_page_by_page_even_when_its_rollup_page_was_cut() {
    let garden = garden();
    let world = garden.world();
    answer(world, list_page(&[(1, 1)]));
    answer(world, common::detail_of(stacked(json!({ "state": "SUCCESS", "contexts": { "pageInfo": { "hasNextPage": true }, "nodes": [] } }))));
    let page: Vec<serde_json::Value> = (1..=100).map(|at| rest_run(&format!("job-{at}"), "success", "2026-01-01T10:00:00Z")).collect();
    world.http.respond(Method::Get, check_runs_url(&common::head(1, 1), 1), Ok(ok(json!({ "total_count": 101, "check_runs": page }))));
    let last = json!({ "total_count": 101, "check_runs": [rest_run("required-ci", "failure", "2026-01-01T10:05:00Z")] });
    world.http.respond(Method::Get, check_runs_url(&common::head(1, 1), 2), Ok(ok(last)));

    let items = block_on(pulls(&wear(&garden, "lander"), query())).unwrap();

    assert!(
        matches!(&items[0], Item::Read { facts, .. } if facts.ci == Some(Ci::Red) && facts.passed_checks.is_empty()),
        "a cut rollup names no check passed: {items:?}"
    );
}

/// The CI of a stacked PR whose rollup reads `rollup` and whose check runs read `pages`.
fn stacked_ci(rollup: serde_json::Value, pages: &[serde_json::Value]) -> (Option<Ci>, Vec<String>) {
    let garden = garden();
    let world = garden.world();
    answer(world, list_page(&[(1, 1)]));
    answer(world, common::detail_of(stacked(rollup)));
    for (at, page) in pages.iter().enumerate() {
        world.http.respond(Method::Get, check_runs_url(&common::head(1, 1), u32::try_from(at).unwrap() + 1), Ok(ok(page.clone())));
    }
    let items = block_on(pulls(&wear(&garden, "lander"), query())).unwrap();
    let Item::Read { facts, .. } = &items[0] else { panic!("{items:?}") };
    (facts.ci, facts.passed_checks.clone())
}

// traces: T2 keep "A read of the checks cut short never reads better than the worst it saw or the rollup says"
#[test]
fn a_check_read_cut_short_never_reads_better_than_the_rollup_or_the_worst_run_it_saw() {
    let unit = rest_run("unit", "success", "2026-01-01T10:00:00Z");
    let whole_failing_rollup = json!({ "state": "FAILURE", "contexts": { "pageInfo": { "hasNextPage": false }, "nodes": [] } });
    let cut_runs = [json!({ "total_count": 2, "check_runs": [unit.clone()] }), json!({ "total_count": 2, "check_runs": [] })];
    assert_eq!(stacked_ci(whole_failing_rollup, &cut_runs), (Some(Ci::Red), Vec::new()), "runs that stopped before their count keep the rollup's red");

    let cut_passing_rollup = json!({ "state": "SUCCESS", "contexts": { "pageInfo": { "hasNextPage": true }, "nodes": [] } });
    let going = json!({ "total_count": 1, "check_runs": [{ "name": "required-ci", "status": "in_progress", "conclusion": null, "started_at": "2026-01-01T10:05:00Z" }] });
    assert_eq!(stacked_ci(cut_passing_rollup, &[going]), (Some(Ci::Running), Vec::new()));

    let whole_rollup = json!({ "state": "SUCCESS", "contexts": { "pageInfo": { "hasNextPage": false }, "nodes": [] } });
    assert_eq!(stacked_ci(whole_rollup, &[json!({ "total_count": 1, "check_runs": [unit] })]), (Some(Ci::Green), vec!["unit".to_owned()]));
}
