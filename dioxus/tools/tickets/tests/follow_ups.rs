//! Follow-ups: titled and related to the ticket they follow from (R-366), counted in generations
//! (R-408), and tickets closed under their work read with where they went (R-479).

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{answer, created, garden, logged, sent, wear};
use futures::executor::block_on;
use serde_json::json;
use tickets::{Closing, Filing, FilingKind, RowsQuery, closed, file, rows};

fn follow_up(key: &str, title: &str, follows: Option<&str>) -> Filing {
    Filing {
        key: key.to_owned(),
        kind: FilingKind::FollowUp,
        team: "team-uuid".to_owned(),
        title: title.to_owned(),
        description: "@ana approved o/r#12 and asked for this beyond the PR: retries.".to_owned(),
        follows: follows.map(str::to_owned),
    }
}

fn found(identifier: &str) -> serde_json::Value {
    json!({ "data": { "issue": { "id": format!("uuid-{identifier}") } } })
}

fn related() -> serde_json::Value {
    json!({ "data": { "issueRelationCreate": { "success": true } } })
}

// traces: T7 keep "A follow-up of a PR wearing a ticket is titled [Follow-up from THE-X] and related to THE-X in Linear"
#[test]
fn a_follow_up_of_a_pr_wearing_a_ticket_is_titled_after_it_and_related_to_it() {
    let garden = garden();
    let world = garden.world();
    answer(world, created("THE-20"));
    answer(world, found("THE-7"));
    answer(world, related());

    let ticket = block_on(file(&wear(&garden), follow_up("follow-up:o/r#12:1", "Retry the upload", Some("THE-7"))));

    assert_eq!(ticket, Ok("THE-20".to_owned()));
    assert_eq!(sent(world, 0)["variables"]["input"]["title"], "[Follow-up from THE-7] Retry the upload");
    assert_eq!(sent(world, 1)["variables"]["id"], "THE-7");
    assert_eq!(sent(world, 2)["variables"]["input"], json!({ "issueId": "uuid-THE-20", "relatedIssueId": "uuid-THE-7", "type": "related" }));
}

#[test]
fn a_title_already_naming_where_it_follows_from_is_not_named_twice_and_one_from_a_pr_with_no_ticket_relates_nothing() {
    let garden = garden();
    let world = garden.world();
    answer(world, created("THE-20"));
    answer(world, found("THE-7"));
    answer(world, related());
    answer(world, created("THE-21"));

    block_on(file(&wear(&garden), follow_up("follow-up:o/r#12:1", "[Follow-up from THE-7] Retry", Some("THE-7")))).unwrap();
    block_on(file(&wear(&garden), follow_up("follow-up:o/r#13:1", "Retry", None))).unwrap();

    assert_eq!(sent(world, 0)["variables"]["input"]["title"], "[Follow-up from THE-7] Retry");
    assert_eq!(sent(world, 3)["variables"]["input"]["title"], "Retry");
    assert_eq!(world.http.sent().len(), 4, "the second filing relates nothing");
}

#[test]
fn a_relation_linear_refuses_leaves_the_ticket_filed_and_warns() {
    let garden = garden();
    let world = garden.world();
    answer(world, created("THE-20"));
    answer(world, found("THE-7"));
    answer(world, json!({ "errors": [{ "message": "relation not allowed" }] }));

    let (ticket, logs) = logged(|| block_on(file(&wear(&garden), follow_up("follow-up:o/r#12:1", "Retry", Some("THE-7")))));
    let again = block_on(file(&wear(&garden), follow_up("follow-up:o/r#12:1", "Retry", Some("THE-7"))));

    assert_eq!((ticket, again), (Ok("THE-20".to_owned()), Ok("THE-20".to_owned())));
    assert_eq!(logs.iter().filter(|line| line.contains("THE-20") && line.contains("THE-7") && line.contains("relation not allowed")).count(), 1, "{logs:?}");
    assert_eq!(world.http.sent().len(), 3, "filed once");
}

fn row(identifier: &str) -> serde_json::Value {
    json!({
        "identifier": identifier, "title": format!("{identifier} title"), "url": format!("https://linear.app/t/{identifier}"), "priority": 2,
        "state": { "name": "Todo" }, "project": null, "assignee": null,
    })
}

// traces: T7 keep "A follow-up is one generation past the ticket it follows from"
#[test]
fn a_follow_up_is_one_generation_past_the_ticket_it_follows_from_and_rows_say_so() {
    let garden = garden();
    let world = garden.world();
    for (ticket, follows) in [("THE-20", "THE-7"), ("THE-21", "THE-20")] {
        answer(world, created(ticket));
        answer(world, found(follows));
        answer(world, related());
    }
    block_on(file(&wear(&garden), follow_up("follow-up:o/r#12:1", "Retry", Some("THE-7")))).unwrap();
    block_on(file(&wear(&garden), follow_up("follow-up:o/r#14:1", "Retry again", Some("THE-20")))).unwrap();
    answer(
        world,
        json!({ "data": { "issues": { "nodes": [row("THE-7"), row("THE-20"), row("THE-21")], "pageInfo": { "hasNextPage": false, "endCursor": null } } } }),
    );

    let read = block_on(rows(&wear(&garden), RowsQuery { team: "THE".to_owned() })).unwrap();

    assert_eq!(read.iter().map(|row| (row.identifier.as_str(), row.generation)).collect::<Vec<_>>(), vec![("THE-7", 0), ("THE-20", 1), ("THE-21", 2)]);
}

fn issue(identifier: &str, kind: &str, relations: serde_json::Value, comments: &[&str]) -> serde_json::Value {
    let comments: Vec<serde_json::Value> = comments.iter().map(|body| json!({ "body": body })).collect();
    json!({ "identifier": identifier, "state": { "type": kind }, "relations": { "nodes": relations }, "comments": { "nodes": comments } })
}

// traces: T7 keep "A ticket closed as a duplicate reads the ticket it went into: Linear's relation, else the latest squash comment"
#[test]
fn a_closed_ticket_reads_how_it_closed_and_a_duplicate_where_it_went_in_one_read() {
    let garden = garden();
    let world = garden.world();
    answer(
        world,
        json!({ "data": {
            "t0": issue("THE-1", "duplicate", json!([{ "type": "duplicate", "relatedIssue": { "identifier": "THE-9" } }]), &[]),
            "t1": issue("THE-2", "duplicate", json!([]), &["Squashed into the-113: one PR.", "Looks old."]),
            "t2": issue("THE-3", "completed", json!([]), &[]),
            "t3": issue("THE-4", "started", json!([]), &[]),
            "t4": null,
        }, "errors": [{ "message": "Entity not found: Issue", "path": ["t4"] }] }),
    );
    let asked = ["THE-1", "THE-2", "THE-3", "THE-4", "THE-5"].map(str::to_owned).to_vec();

    let read = block_on(closed(&wear(&garden), asked)).unwrap();

    assert_eq!(world.http.sent().len(), 1);
    assert_eq!(sent(world, 0)["variables"], json!({ "t0": "THE-1", "t1": "THE-2", "t2": "THE-3", "t3": "THE-4", "t4": "THE-5" }));

    let how: Vec<(&str, &Closing)> = read.iter().map(|each| (each.ticket.as_str(), &each.closing)).collect();
    assert_eq!(
        how,
        vec![
            ("THE-1", &Closing::Duplicate { of: "THE-9".to_owned() }),
            ("THE-2", &Closing::Duplicate { of: "THE-113".to_owned() }),
            ("THE-3", &Closing::Done),
            ("THE-5", &Closing::Gone),
        ],
        "an open ticket is not listed"
    );
}
