#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

use futures::executor::block_on;
use pr::brief::{BUILDER, REVIEWER};
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::wire::{ActionId, WorkState};
use tend_sdk::world::{Bytes, Clock, HttpResponse, Method};
use tend_sdk::{Cx, Event, GardenId, Hand, Outcome, RoleName, ScarfId, SessionId, SettingId};

const GRAPHQL: &str = "https://api.github.com/graphql";
const HERE: GardenId = GardenId::from_static("garden");

fn ok(status: u16, body: Value) -> HttpResponse {
    HttpResponse { status, headers: Vec::new(), body: Bytes::from(body.to_string()) }
}

fn head(n: u64) -> String {
    format!("{n:0>40}")
}

/// One open PR as GitHub shows it.
#[derive(Clone)]
struct Pr {
    n: u64,
    approved: bool,
    ci: &'static str,
    mergeable: &'static str,
}

fn red(n: u64) -> Pr {
    Pr { n, approved: false, ci: "FAILURE", mergeable: "MERGEABLE" }
}

fn landable(n: u64) -> Pr {
    Pr { n, approved: true, ci: "SUCCESS", mergeable: "MERGEABLE" }
}

fn detail(pr: &Pr) -> HttpResponse {
    let page = json!({ "hasPreviousPage": false, "startCursor": null });
    let approval = json!({ "id": format!("R{}", pr.n), "author": { "__typename": "User", "login": "ana" }, "state": "APPROVED", "body": "", "commit": { "oid": head(pr.n) } });
    let reviews: Vec<Value> = pr.approved.then_some(approval).into_iter().collect();
    let pull = json!({
        "id": format!("PR_{}", pr.n), "number": pr.n, "title": format!("PR {}", pr.n), "url": format!("https://github.com/o/r/pull/{}", pr.n),
        "author": { "__typename": "User", "login": "brian" }, "labels": { "nodes": [] },
        "headRefOid": head(pr.n), "headRefName": format!("brian/pr-{}", pr.n), "baseRefName": "main", "baseRefOid": head(1000),
        "isDraft": false, "mergeable": pr.mergeable, "mergeQueueEntry": null, "autoMergeRequest": null,
        "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": pr.ci } } }] },
        "reviewRequests": { "nodes": [] }, "reviews": { "pageInfo": page, "nodes": reviews }, "timelineItems": { "pageInfo": page, "nodes": [] },
        "comments": { "nodes": [] }, "reviewThreads": { "nodes": [] },
    });
    ok(
        200,
        json!({ "data": { "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2030-01-01T00:00:00Z" }, "viewer": { "login": "tend-agent" }, "repository": { "pullRequest": pull } } }),
    )
}

/// GitHub answers one tick 11 minutes after the last, so every PR is read again: the list, each
/// PR's detail (`None` for a read that fails) and, for a PR that may land, the merge's own read and
/// the merge.
fn github_shows(garden: &Garden, prs: &[Option<Pr>]) {
    garden.world().clock.advance(Duration::from_secs(11 * 60));
    let http = &garden.world().http;
    let listed: Vec<Value> = prs
        .iter()
        .enumerate()
        .map(|(at, pr)| {
            let n = pr.as_ref().map_or(900 + at as u64, |pr| pr.n);
            json!({ "number": n, "updatedAt": "2026-01-01T00:00:00Z", "headRefOid": head(n), "baseRefOid": head(1000), "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null, "commits": { "nodes": [] } })
        })
        .collect();
    let list = json!({ "data": { "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2030-01-01T00:00:00Z" }, "repository": { "pullRequests": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": listed } } } });
    http.respond(Method::Post, GRAPHQL, Ok(ok(200, list)));
    for pr in prs {
        http.respond(Method::Post, GRAPHQL, Ok(pr.as_ref().map_or_else(|| ok(502, json!({})), detail)));
    }
    for pr in prs.iter().flatten().filter(|pr| pr.approved && pr.ci == "SUCCESS") {
        http.respond(Method::Post, GRAPHQL, Ok(detail(pr)));
        http.respond(Method::Put, format!("https://api.github.com/repos/o/r/pulls/{}/merge", pr.n), Ok(ok(200, json!({ "merged": true }))));
    }
}

/// A garden with the Lander, `o/r` managed, and a Builder and a Reviewer holding their roles.
fn garden() -> (Garden, SessionId) {
    let builder = fixture::scarf("builder", &["pr.view", "pr.logs", "pr.reply", "pr.progress", "pr.report_fix", "push"], Vec::new());
    let reviewer = fixture::scarf("reviewer", &["pr.view", "pr.diff", "pr.logs", "pr.owes", "pr.gates", "pr.report_review"], Vec::new());
    let toolsets = vec![pr::toolset(), push::toolset(), tool_hours::toolset(), unblock::toolset()];
    let garden = Garden::new(toolsets, vec![scarf_lander::scarf(), builder, reviewer]);
    garden.choose(SettingId::from_static("github.token"), json!("t0ken"));
    garden.choose(SettingId::from_static("pr.repositories"), json!(["o/r"]));
    let fixer = garden.bind(HERE, BUILDER, ScarfId::from_static("builder"));
    garden.bind(HERE, REVIEWER, ScarfId::from_static("reviewer"));
    (garden, fixer)
}

fn lander(garden: &Garden) -> Cx {
    garden.wear_as(&ScarfId::from_static("lander"), Hand::Tend).unwrap()
}

fn emit(garden: &Garden, event: Event) -> Vec<Outcome> {
    block_on(garden.emit(&lander(garden), event)).into_iter().map(|(_, outcome)| outcome).collect()
}

fn tick(garden: &Garden) -> Vec<Outcome> {
    let at = garden.world().clock.wall();
    emit(garden, Event::Tick { at })
}

fn handed(garden: &Garden) -> Vec<(RoleName, String)> {
    garden.record().hand_offs.iter().map(|handed| (handed.to.clone(), handed.work.title.clone())).collect()
}

fn merges(garden: &Garden) -> usize {
    garden.world().http.sent().iter().filter(|sent| sent.method == Method::Put && sent.url.ends_with("/merge")).count()
}

#[test]
fn a_pr_meeting_every_gate_lands_in_working_hours_and_waits_outside_them() {
    let (garden, _) = garden();
    github_shows(&garden, &[Some(landable(7))]);
    assert_eq!(tick(&garden), vec![Outcome::Settled]);
    assert_eq!(merges(&garden), 1);

    let (garden, _) = self::garden();
    garden.choose(SettingId::from_static("hours.week"), json!({ "zone": "UTC", "days": [1, 2, 3, 4, 5], "start": 14, "end": 18 }));
    github_shows(&garden, &[Some(landable(7))]);
    tick(&garden);
    assert_eq!(merges(&garden), 0, "09:00 is outside 14 to 18");
    assert!(handed(&garden).is_empty(), "a PR that may land owes nothing");
}

#[test]
fn a_pr_owing_a_fix_goes_to_the_builder_once_per_set_of_obligations_after_its_one_self_review() {
    let (garden, _) = garden();
    github_shows(&garden, &[Some(red(7))]);
    tick(&garden);
    github_shows(&garden, &[Some(red(7))]);
    tick(&garden);
    assert_eq!(handed(&garden), vec![(REVIEWER, "o/r#7".to_owned()), (BUILDER, "o/r#7".to_owned())]);
    assert!(garden.record().hand_offs[1].work.brief.text.contains("It owes: failing CI"));

    github_shows(&garden, &[Some(Pr { mergeable: "CONFLICTING", ..red(7) })]);
    tick(&garden);

    assert_eq!(handed(&garden).len(), 3, "the conflict is new to it, the self-review is not: {:?}", handed(&garden));
    assert_eq!(handed(&garden)[2].0, BUILDER);
}

#[test]
fn one_pr_that_cannot_be_read_troubles_no_other() {
    let (garden, _) = garden();
    github_shows(&garden, &[None, Some(red(7))]);

    assert_eq!(tick(&garden), vec![Outcome::Settled]);

    assert_eq!(handed(&garden), vec![(REVIEWER, "o/r#7".to_owned()), (BUILDER, "o/r#7".to_owned())]);
}

#[test]
fn a_stalled_builder_is_aborted_then_its_fix_is_handed_again() {
    let (garden, fixer) = garden();
    github_shows(&garden, &[Some(red(7))]);
    tick(&garden);
    let stalled = || Event::SessionChanged { session: fixer.clone(), state: WorkState::Stalled { silent_for: Duration::from_secs(30 * 60) } };

    assert_eq!(emit(&garden, stalled()), vec![Outcome::Settled]);
    assert_eq!(handed(&garden).len(), 2, "the first rung aborts; nothing is handed again");
    emit(&garden, stalled());
    emit(&garden, Event::SessionChanged { session: fixer.clone(), state: WorkState::StoppedByDaemon });

    let hand_offs = garden.record().hand_offs;
    assert_eq!(hand_offs.len(), 3, "the retry hands the fix again, a daemon stop climbs nothing: {hand_offs:?}");
    assert_eq!((&hand_offs[2].to, &hand_offs[2].work.brief), (&BUILDER, &hand_offs[1].work.brief));
}

// traces: S6 not "Leases"
#[test]
fn the_lander_takes_no_lease_on_a_pr_it_hands_on() {
    let (garden, _) = garden();
    github_shows(&garden, &[Some(red(7))]);
    tick(&garden);

    let cx = lander(&garden);
    let kept = cx.store().keys();
    assert!(kept.iter().all(|key| !key.contains("lease") && !key.contains("lock")), "{kept:?}");
    let scarf = scarf_lander::scarf();
    assert!(scarf.tools.iter().all(|tool| tool.as_str() != "pr.claim"));
}

// traces: S6 not "revise requests"
#[test]
fn a_revise_asked_by_mail_or_press_moves_nothing() {
    let (garden, _) = garden();
    let pressed = Event::Pressed { action: ActionId::from_static("revise"), input: json!({ "pr": 7 }), by: Hand::Person };

    assert_eq!(emit(&garden, Event::Mail { from: Hand::Person, body: "revise o/r#7".to_owned() }), Vec::<Outcome>::new());
    assert_eq!(emit(&garden, pressed), Vec::<Outcome>::new());
    assert!(handed(&garden).is_empty());
    assert!(scarf_lander::scarf().tools.iter().all(|tool| !tool.as_str().contains("revise")));
}

// traces: S6 not "the lead"
#[test]
fn work_goes_to_the_builder_and_reviewer_roles_never_to_a_lead() {
    let (garden, _) = garden();
    github_shows(&garden, &[Some(red(7)), Some(red(8))]);

    tick(&garden);

    let roles: Vec<RoleName> = handed(&garden).into_iter().map(|(role, _)| role).collect();
    assert_eq!(roles.len(), 4);
    assert!(roles.iter().all(|role| *role == BUILDER || *role == REVIEWER), "{roles:?}");
}

// traces: S6 not "KI-3 empty presses"
#[test]
fn the_lander_offers_no_press_so_none_answers_an_empty_success() {
    let (garden, _) = garden();
    let pressed = Event::Pressed { action: ActionId::from_static("land"), input: json!({}), by: Hand::Person };

    assert_eq!(emit(&garden, pressed), Vec::<Outcome>::new(), "no rule of the Lander wakes on a press");
    let wakes: Vec<_> = scarf_lander::scarf().rules.iter().flat_map(|rule| rule.wakes_on().to_vec()).collect();
    assert!(!wakes.contains(&tend_sdk::EventKind::Pressed), "{wakes:?}");
}
