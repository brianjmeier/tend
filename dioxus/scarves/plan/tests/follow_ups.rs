//! Follow-ups gather per project and build as one batch once ten wait or none was added for a day,
//! never more than thirty at once (R-488).

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::ops::Range;
use std::time::Duration;

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Clock, HttpResponse, Method};
use tend_sdk::{Cx, Event, Hand, ScarfId, SettingId, TendyId};
use tickets::{Filing, FilingKind};

const LINEAR: &str = "https://api.linear.app/graphql";

fn scarf(id: &str) -> ScarfId {
    id.parse().unwrap()
}

/// A garden wearing the plan scarf, its build column off Auto and taking batches of up to thirty.
fn garden() -> Garden {
    let garden = Garden::new(
        vec![plan::toolset(), tickets::toolset(), pr::toolset(), tool_hours::toolset(), unblock::toolset()],
        vec![scarf_plan::scarf(), fixture::scarf("builder", &[], Vec::new()), fixture::scarf("filer", &["tickets.file"], Vec::new())],
    );
    garden.choose(SettingId::parse("linear.token").unwrap(), json!("lin_key"));
    garden.choose(SettingId::parse("plan.team").unwrap(), json!("THE"));
    garden.choose(plan::steps_id(), json!(["spec", "build", "review"]));
    garden.choose(plan::columns_id(), json!({ "build": { "auto": false, "scarf": "builder", "batch": 30 } }));
    garden
}

fn linear(garden: &Garden, body: Value) {
    garden.world().http.respond(Method::Post, LINEAR, Ok(HttpResponse { status: 200, headers: Vec::new(), body: Bytes::from(body.to_string()) }));
}

fn ticket(n: usize) -> String {
    format!("THE-{n}")
}

/// Tend files each of `tickets` as a follow-up of a PR wearing no ticket.
fn filed(garden: &Garden, tickets: Range<usize>) {
    let filer = garden.wear(&scarf("filer")).unwrap();
    for n in tickets {
        linear(garden, json!({ "data": { "issueCreate": { "success": true, "issue": { "id": format!("uuid-{n}"), "identifier": ticket(n) } } } }));
        let filing = Filing {
            key: format!("follow-up:o/r#{n}:1"),
            kind: FilingKind::FollowUp,
            team: "team-uuid".to_owned(),
            title: "Retry the upload".to_owned(),
            description: "asked beyond the PR".to_owned(),
            follows: None,
        };
        block_on(tickets::file(&filer, filing)).unwrap();
    }
}

fn planner(garden: &Garden) -> Cx {
    garden.wear_as(&scarf("plan"), Hand::Tendy(TendyId::parse("planner").unwrap())).unwrap()
}

/// One tick of the plan's rules, Linear showing `open` on the Packs project and no project led.
fn tick(garden: &Garden, cx: &Cx, open: Range<usize>) {
    linear(garden, json!({ "data": { "projects": { "nodes": [] } } }));
    let row = |n: usize| json!({ "identifier": ticket(n), "title": "t", "url": "u", "priority": 2, "state": { "name": "Todo" }, "project": { "name": "Packs" }, "assignee": null });
    let nodes: Vec<Value> = open.map(row).collect();
    linear(garden, json!({ "data": { "issues": { "nodes": nodes, "pageInfo": { "hasNextPage": false, "endCursor": null } } } }));
    block_on(garden.emit(cx, Event::Tick { at: garden.world().clock.wall() }));
}

fn held_at_build(cx: &Cx) -> Vec<(String, Hand)> {
    block_on(plan::board(cx, "plan")).unwrap().held.into_iter().filter(|held| held.step == "build").map(|held| (held.ticket, held.holder)).collect()
}

// traces: S2 keep "Follow-ups gather instead of starting on their own: a project's unstarted follow-ups build as one batch once ten wait or none was added for 24 hours, never more than thirty at once, in the first column that takes batches, Auto or not (9d3d6f97f9, R-488)"
#[test]
fn nine_queued_follow_ups_start_nothing_and_a_tenth_starts_one_batch_holder() {
    let garden = garden();
    let cx = planner(&garden);
    filed(&garden, 0..10);

    tick(&garden, &cx, 0..9);
    assert!(garden.record().starts.is_empty(), "nine wait");

    tick(&garden, &cx, 0..10);
    let starts = garden.record().starts;
    assert_eq!(starts.len(), 1);
    assert_eq!(starts[0].scarf, scarf("builder"), "the build column's scarf, though it is off Auto");
    assert!(
        (0..10).all(|n| starts[0].brief.text.contains(&format!("{},", ticket(n))) || starts[0].brief.text.contains(&format!("{}.", ticket(n)))),
        "{}",
        starts[0].brief.text
    );
    let held = held_at_build(&cx);
    assert_eq!(held.len(), 10);
    assert!(held.iter().all(|(_, holder)| *holder == held[0].1), "one holder: {held:?}");

    tick(&garden, &cx, 0..10);
    assert_eq!(garden.record().starts.len(), 1, "a started batch is not started again");
}

#[test]
fn three_queued_follow_ups_start_one_batch_after_a_day_with_none_added() {
    let garden = garden();
    let cx = planner(&garden);
    filed(&garden, 0..3);

    tick(&garden, &cx, 0..3);
    garden.world().clock.advance(Duration::from_hours(23));
    tick(&garden, &cx, 0..3);
    assert!(garden.record().starts.is_empty(), "not before a quiet day");

    garden.world().clock.advance(Duration::from_hours(1));
    tick(&garden, &cx, 0..3);
    assert_eq!(garden.record().starts.len(), 1);
    assert_eq!(held_at_build(&cx).len(), 3);
}

#[test]
fn a_batch_never_passes_thirty_and_the_rest_wait() {
    let garden = garden();
    let cx = planner(&garden);
    filed(&garden, 0..35);

    tick(&garden, &cx, 0..35);

    assert_eq!(garden.record().starts.len(), 1);
    assert_eq!(held_at_build(&cx).len(), 30);
    tick(&garden, &cx, 0..35);
    assert_eq!(garden.record().starts.len(), 1, "five left wait for more or a quiet day");
}

#[test]
fn tickets_tend_did_not_file_as_follow_ups_never_queue() {
    let garden = garden();
    let cx = planner(&garden);

    tick(&garden, &cx, 0..12);

    assert!(garden.record().starts.is_empty());
}

#[test]
fn a_batch_takes_no_more_than_its_column_takes() {
    let garden = garden();
    garden.choose(plan::columns_id(), json!({ "build": { "auto": false, "scarf": "builder", "batch": 5 } }));
    let cx = planner(&garden);
    filed(&garden, 0..10);

    tick(&garden, &cx, 0..10);

    assert_eq!(garden.record().starts.len(), 1);
    assert_eq!(held_at_build(&cx).len(), 5);
}
