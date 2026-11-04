#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::sync::Arc;
use std::task::Poll;

use common::{answer, created, garden, hosted, hosted_in, logged, sent, wear};
use futures::FutureExt;
use futures::executor::block_on;
use futures::future::{join, poll_fn};
use serde_json::json;
use tend_sdk::testing::FakeWorld;
use tend_sdk::world::{Http, HttpFault, HttpRequest, HttpResponse};
use tend_sdk::{Answer, BoxFuture, RefusalKind};
use tickets::{Filing, FilingKind, Project, RowsQuery, TITLE_AT_MOST, file, led, rows};

fn node(identifier: &str, priority: serde_json::Value) -> serde_json::Value {
    json!({
        "identifier": identifier, "title": format!("{identifier} title"), "url": format!("https://linear.app/t/{identifier}"), "priority": priority,
        "state": { "name": "Todo" }, "project": { "name": "Rewrite" }, "assignee": null,
    })
}

fn page(nodes: Vec<serde_json::Value>, next: Option<&str>) -> serde_json::Value {
    json!({ "data": { "issues": { "nodes": nodes, "pageInfo": { "hasNextPage": next.is_some(), "endCursor": next } } } })
}

fn flake(key: &str, title: &str) -> Filing {
    Filing {
        key: key.to_owned(),
        kind: FilingKind::Flake,
        team: "team-uuid".to_owned(),
        title: title.to_owned(),
        description: "The unit job failed twice.".to_owned(),
        follows: None,
    }
}

#[test]
fn rows_read_every_page_of_the_teams_open_tickets() {
    let garden = garden();
    answer(garden.world(), page(vec![node("THE-1", json!(2))], Some("c1")));
    answer(garden.world(), page(vec![node("THE-2", json!(0))], None));

    let read = block_on(rows(&wear(&garden), RowsQuery { team: "THE".to_owned() })).unwrap();

    assert_eq!(read.iter().map(|row| row.identifier.as_str()).collect::<Vec<_>>(), vec!["THE-1", "THE-2"]);
    assert_eq!((read[0].priority, read[0].project.as_deref(), read[0].state.as_str()), (2, Some("Rewrite"), "Todo"));
    assert_eq!(sent(garden.world(), 1)["variables"]["after"], "c1");
}

#[test]
fn one_unreadable_ticket_is_left_out_with_a_warning_naming_it() {
    let garden = garden();
    answer(garden.world(), page(vec![node("THE-1", json!(2)), node("THE-2", json!("urgent")), node("THE-3", json!(1))], None));

    let (read, logs) = logged(|| block_on(rows(&wear(&garden), RowsQuery { team: "THE".to_owned() })).unwrap());

    assert_eq!(read.len(), 2);
    assert_eq!(logs.iter().filter(|line| line.contains("THE-2")).count(), 1);
}

// traces: T7 not "KI-B: reading Workers' roster file"
#[test]
fn rows_come_from_linear_alone_and_are_refused_when_it_cannot_be_reached() {
    let garden = garden();

    let refusal = block_on(rows(&wear(&garden), RowsQuery { team: "THE".to_owned() })).map_err(common::refused).unwrap_err();

    assert_eq!(refusal.kind, RefusalKind::Unreachable);
    assert!(refusal.why.starts_with("Linear could not be reached"));
}

#[test]
fn led_answers_the_open_projects_the_person_leads() {
    let garden = garden();
    answer(garden.world(), json!({ "data": { "projects": { "nodes": [{ "id": "p1", "name": "Rewrite", "targetDate": "2026-12-01" }] } } }));

    let projects = block_on(led(&wear(&garden))).unwrap();

    assert_eq!(projects, vec![Project { id: "p1".to_owned(), name: "Rewrite".to_owned(), target_date: Some("2026-12-01".to_owned()) }]);
}

#[test]
fn a_filing_answers_its_ticket_and_filing_its_key_again_files_nothing_new() {
    let garden = garden();
    answer(garden.world(), created("THE-9"));

    let first = block_on(file(&wear(&garden), flake("flake:o/r#4097:unit", "Flaky: unit")));
    let again = block_on(file(&wear(&garden), flake("flake:o/r#4097:unit", "Flaky: unit")));

    assert_eq!((first, again), (Ok("THE-9".to_owned()), Ok("THE-9".to_owned())));
    assert_eq!(garden.world().http.sent().len(), 1);
}

/// Linear over a fake HTTP, each send yielding once before it goes, as a real request does.
struct Yielding(Arc<dyn Http>);

impl Http for Yielding {
    fn send(&self, req: HttpRequest) -> BoxFuture<'_, Result<HttpResponse, HttpFault>> {
        let mut yielded = false;
        let yield_once = poll_fn(move |task| {
            if yielded {
                return Poll::Ready(());
            }
            yielded = true;
            task.waker().wake_by_ref();
            Poll::Pending
        });
        async move {
            yield_once.await;
            self.0.send(req).await
        }
        .boxed()
    }
}

#[test]
fn two_filings_of_one_key_side_by_side_reach_linear_once() {
    let fake = FakeWorld::new();
    answer(&fake, created("THE-9"));
    let mut world = fake.world.clone();
    world.http = Arc::new(Yielding(fake.world.http.clone()));
    let (_, cx) = hosted_in(world);

    let (first, second) = block_on(join(file(&cx, flake("flake:o/r#4097:unit", "Flaky: unit")), file(&cx, flake("flake:o/r#4097:unit", "Flaky: unit"))));

    assert_eq!(fake.http.sent().len(), 1);
    assert_eq!(first, Ok("THE-9".to_owned()));
    assert!(matches!(second, Err(Answer::Queued(_))), "{second:?}");
    assert_eq!(block_on(file(&cx, flake("flake:o/r#4097:unit", "Flaky: unit"))), Ok("THE-9".to_owned()));
}

// traces: T7 test "A flake or follow-up filing is stored as the clipped request it is sent as"
// traces: T7 not "storing a raw request and clipping it only on send"
#[test]
fn a_long_filing_is_stored_as_the_clipped_request_it_is_sent_as() {
    let (fake, store, cx) = hosted();
    let title = format!("Flaky: {}🦀 and more", "x".repeat(TITLE_AT_MOST - 9));
    answer(&fake, created("THE-9"));

    block_on(file(&cx, flake("flake:o/r#4097:unit", &title))).unwrap();

    let sent_title = sent(&fake, 0)["variables"]["input"]["title"].as_str().unwrap().to_owned();
    let stored = store.0.lock().unwrap()["filings"][0]["title"].as_str().unwrap().to_owned();
    assert_eq!(stored, sent_title);
    assert_eq!(stored.chars().count(), TITLE_AT_MOST);
    assert!(stored.ends_with("🦀…"), "cut at a character boundary: {stored}");
}

#[test]
fn a_filing_linear_refused_is_kept_clipped_and_sent_again() {
    let (fake, store, cx) = hosted();
    let title = "y".repeat(TITLE_AT_MOST + 37);

    let refused = block_on(file(&cx, flake("followup:o/r#1", &title)));
    answer(&fake, created("THE-10"));
    let filed = block_on(file(&cx, flake("followup:o/r#1", &title)));

    assert!(refused.is_err());
    assert_eq!(filed, Ok("THE-10".to_owned()));
    assert_eq!(store.0.lock().unwrap()["filings"].as_array().unwrap().len(), 1);
}

// traces: T7 test "a stored collection with one unreadable filing reads the others and warns once naming it"
// traces: T7 not "one bad record rejecting the whole file"
#[test]
fn a_stored_collection_with_one_unreadable_filing_reads_the_others_and_warns_once() {
    let (fake, store, cx) = hosted();
    let good = json!({ "key": "flake:o/r#1:unit", "kind": "flake", "team": "t", "title": "Flaky: unit", "description": "", "ticket": "THE-1" });
    let long = json!({ "key": "followup:o/r#2", "kind": "followUp", "team": "t", "title": "z".repeat(237), "description": "", "ticket": "THE-2" });
    let bad = json!({ "key": "flake:o/r#3:lint", "kind": "flake", "title": 7 });
    store.0.lock().unwrap().insert("filings".to_owned(), json!([good, bad, long]));

    let (answers, logs) = logged(|| {
        let first = block_on(file(&cx, flake("flake:o/r#1:unit", "Flaky: unit")));
        let second = block_on(file(&cx, flake("followup:o/r#2", "anything")));
        (first, second)
    });

    assert_eq!(answers, (Ok("THE-1".to_owned()), Ok("THE-2".to_owned())));
    assert_eq!(logs.iter().filter(|line| line.contains("flake:o/r#3:lint")).count(), 1, "{logs:?}");
    assert!(fake.http.sent().is_empty());
    let kept = store.0.lock().unwrap()["filings"].clone();
    assert_eq!(kept.as_array().unwrap().len(), 2);
    assert_eq!(kept[1]["title"].as_str().unwrap().chars().count(), TITLE_AT_MOST);
}

#[test]
fn a_call_without_the_linear_key_is_refused_naming_it() {
    let garden = tend_sdk::testing::Garden::new(vec![tickets::toolset()], vec![tend_sdk::testing::fixture::scarf("plan", &["tickets.rows"], Vec::new())]);

    let refusal = block_on(rows(&wear(&garden), RowsQuery { team: "THE".to_owned() })).map_err(common::refused).unwrap_err();

    assert_eq!((refusal.kind, refusal.why.as_str()), (RefusalKind::Invalid, "linear.token is not given yet"));
}
