//! K7's edge into S6 `lander`: what D24 `tendies` needs to run the Lander as a garden's code
//! Tendy. D24 runs its rules as `Hand::Tendy(id)`, ticks it, hands it every session change on the
//! roster, and keeps its `TendyId` and the scarf's store across its one restart. So a quiet tick
//! or a change of a session the Lander gave nothing settles (never a row of trouble, never a
//! crash D24 counts), and the self-review the Reviewer role is handed once per PR stays once
//! across that restart.

use std::time::Duration;

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Clock, HttpResponse, Method};
use tend_sdk::{Cx, Event, EventKind, GardenId, Hand, Outcome, RoleName, RuleId, ScarfId, SessionId, SettingId, TendyId, WorkState};

const LANDER: ScarfId = ScarfId::from_static("lander");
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

fn start_of(nodes: Vec<Value>) -> Value {
    json!({ "pageInfo": { "hasPreviousPage": false, "startCursor": null }, "nodes": nodes })
}

/// GitHub's answers to one read of `o/r` listing PR 1, open, green and mergeable, with no review
/// yet: it owes its self-review before it may land.
fn github_lists_an_unreviewed_pr(garden: &Garden) {
    let list = ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2026-01-05T10:00:00Z" },
        "repository": { "pullRequests": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": [{
            "number": 1, "updatedAt": "2026-01-04T00:00:00Z", "headRefOid": head(1), "baseRefOid": head(0),
            "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
            "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
        }] } },
    } }));
    let detail = ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 3999, "resetAt": "2026-01-05T10:00:00Z" },
        "viewer": { "login": "tend-agent" },
        "repository": { "pullRequest": {
            "number": 1, "title": "PR 1", "url": "https://github.com/o/r/pull/1",
            "author": { "__typename": "User", "login": "brian" }, "authorAssociation": "MEMBER", "isCrossRepository": false,
            "headRefOid": head(1), "headRefName": "brian/pr-1", "baseRefName": "main", "baseRefOid": head(0),
            "isDraft": false, "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
            "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
            "reviewRequests": { "nodes": [] }, "reviews": start_of(Vec::new()), "timelineItems": start_of(Vec::new()),
            "comments": { "nodes": [] }, "reviewThreads": { "nodes": [] },
        } },
    } }));
    garden.world().http.respond(Method::Post, GRAPHQL, Ok(list));
    garden.world().http.respond(Method::Post, GRAPHQL, Ok(detail));
}

/// Places PR 1 of `o/r` in the Lander's garden, as Home's GitHub Tendy does (T3's `pr.place`).
fn placed_here(garden: &Garden) {
    let home = garden.wear(&ScarfId::from_static("reviewer")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    block_on(pr::place(&home, "o/r", &GardenId::from_static("garden"), &[1], &[])).unwrap_or_else(|answer| panic!("{answer:?}"));
}

fn garden() -> Garden {
    let toolsets = vec![pr::toolset(), tool_hours::toolset(), unblock::toolset()];
    let picks: Vec<&str> = pr::VERBS.into_iter().chain(["push"]).collect();
    let receivers = ["reviewer", "builder"].map(|role| fixture::scarf(role, &picks, Vec::new()));
    Garden::new(toolsets, [vec![scarf_lander::scarf()], receivers.to_vec()].concat())
}

/// The Lander as D24 runs it, as Tendy `lander`.
fn tendy(garden: &Garden) -> Cx {
    garden.wear_as(&LANDER, Hand::Tendy(TendyId::from_static("lander"))).unwrap_or_else(|refusal| panic!("{refusal:?}"))
}

fn tick(garden: &Garden, cx: &Cx) -> Vec<(RuleId, Outcome)> {
    let at = garden.world().clock.wall();
    block_on(garden.emit(cx, Event::Tick { at }))
}

fn unsettled(outcomes: &[(RuleId, Outcome)]) -> Vec<String> {
    outcomes.iter().filter(|(_, outcome)| *outcome != Outcome::Settled).map(|(rule, outcome)| format!("{rule}: {outcome:?}")).collect()
}

#[test]
fn edge_lander_is_a_code_tendy_scarf_d24_ticks_and_hands_session_changes() {
    let scarf = scarf_lander::scarf();

    assert_eq!(scarf.id, LANDER);
    assert!(scarf.code_only, "D24 runs the Lander's rules; D11 never launches a program for it");
    let mut ids: Vec<RuleId> = scarf.rules.iter().map(|rule| rule.id()).collect();
    let all = ids.len();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), all, "D24 logs and counts each run by its rule id, so no two rules share one");
    let wakes: Vec<EventKind> = scarf.rules.iter().flat_map(|rule| rule.wakes_on().to_vec()).collect();
    assert!(wakes.contains(&EventKind::Tick) && wakes.contains(&EventKind::SessionChanged), "land on D24's tick, progress on a session's change: {wakes:?}");
}

#[test]
fn edge_lander_a_tick_with_no_repository_settles_and_reads_nothing() {
    let garden = garden();

    let outcomes = tick(&garden, &tendy(&garden));

    assert_eq!(unsettled(&outcomes), Vec::<String>::new(), "a quiet tick is no row of trouble in D24's log");
    assert!(garden.world().http.sent().is_empty(), "no repository is managed, so there is nothing to read");
}

#[test]
fn edge_lander_a_change_of_a_session_the_lander_gave_nothing_settles_whatever_its_state() {
    let garden = garden();
    let lander = tendy(&garden);
    let states = [
        WorkState::Idle,
        WorkState::Stalled { silent_for: Duration::from_secs(1800) },
        WorkState::StoppedByDaemon,
        WorkState::Done { handed_to: None },
        WorkState::Working { verb: "building".to_owned() },
    ];

    let outcomes: Vec<(RuleId, Outcome)> = states
        .into_iter()
        .flat_map(|state| block_on(garden.emit(&lander, Event::SessionChanged { session: SessionId::from_static("s-other"), state })))
        .collect();

    assert_eq!(unsettled(&outcomes), Vec::<String>::new(), "D24 hands the Lander every change on the roster; one it holds nothing for is not a failure");
    assert!(garden.record().hand_offs.is_empty(), "nothing is handed for a session the Lander never gave work");
}

#[test]
fn edge_lander_hands_a_prs_self_review_once_by_its_own_hand_across_d24s_restart() {
    let garden = garden();
    garden.choose(setting("github.token"), json!("t0ken"));
    garden.choose(setting("pr.repositories"), json!(["o/r"]));
    placed_here(&garden);
    for role in ["reviewer", "builder"] {
        garden.bind(GardenId::from_static("garden"), RoleName::from_static(role), ScarfId::from_static(role));
    }
    github_lists_an_unreviewed_pr(&garden);

    let first = tick(&garden, &tendy(&garden));
    let restarted = tendy(&garden);
    let on_start = block_on(garden.emit(&restarted, Event::Started));
    github_lists_an_unreviewed_pr(&garden);
    let second = tick(&garden, &restarted);

    let crashes: Vec<String> =
        [first, on_start, second].concat().into_iter().filter(|(_, o)| matches!(o, Outcome::Crashed(_))).map(|(rule, o)| format!("{rule}: {o:?}")).collect();
    assert_eq!(crashes, Vec::<String>::new());
    let reviews: Vec<Hand> = garden.record().hand_offs.into_iter().filter(|handed| handed.to == pr::brief::REVIEWER).map(|handed| handed.by).collect();
    assert_eq!(reviews, vec![Hand::Tendy(TendyId::from_static("lander"))], "the self-review is briefed once, at open, whatever D24's restart");
}

#[test]
fn edge_lander_a_self_review_its_receiver_refused_is_handed_again_on_d24s_next_tick() {
    let picks: Vec<&str> = pr::VERBS.into_iter().chain(["push"]).collect();
    let garden = Garden::new(
        vec![pr::toolset(), tool_hours::toolset(), unblock::toolset()],
        vec![scarf_lander::scarf(), fixture::scarf("reviewer", &picks, Vec::new()), fixture::scarf("reads-nothing", &[], Vec::new())],
    );
    garden.choose(setting("github.token"), json!("t0ken"));
    garden.choose(setting("pr.repositories"), json!(["o/r"]));
    placed_here(&garden);
    garden.bind(GardenId::from_static("garden"), pr::brief::REVIEWER, ScarfId::from_static("reads-nothing"));
    let lander = tendy(&garden);
    github_lists_an_unreviewed_pr(&garden);
    let refused = tick(&garden, &lander);

    garden.bind(GardenId::from_static("garden"), pr::brief::REVIEWER, ScarfId::from_static("reviewer"));
    github_lists_an_unreviewed_pr(&garden);
    let handed = tick(&garden, &lander);

    let crashes: Vec<String> =
        [refused, handed].concat().into_iter().filter(|(_, o)| matches!(o, Outcome::Crashed(_))).map(|(rule, o)| format!("{rule}: {o:?}")).collect();
    assert_eq!(crashes, Vec::<String>::new());
    let reviews = garden.record().hand_offs.into_iter().filter(|handed| handed.to == pr::brief::REVIEWER).count();
    assert_eq!(reviews, 1, "a self-review no Reviewer received is still owed; once means once received");
}
