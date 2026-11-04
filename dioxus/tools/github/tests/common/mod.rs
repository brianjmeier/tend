#![allow(dead_code, clippy::unwrap_used, clippy::expect_used)]

use serde_json::{Value, json};
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::world::{Bytes, HttpResponse, Method};
use tend_sdk::{Answer, Cx, Refusal, ScarfId, SettingId};

pub const GRAPHQL: &str = "https://api.github.com/graphql";

/// The refusal a read answered; any other answer fails the test.
pub fn refused(answer: Answer) -> Refusal {
    let Answer::Refused(refusal) = answer else { panic!("{answer:?}") };
    refusal
}

pub fn scarf(id: &str) -> ScarfId {
    id.parse().unwrap()
}

/// A garden with GitHub's toolset, two scarves that pick `github.pulls` and the token given.
pub fn garden() -> Garden {
    let picks = |id| fixture::scarf(id, &["github.pulls"], Vec::new());
    let garden = Garden::new(vec![github::toolset()], vec![picks("lander"), picks("reviewer")]);
    garden.choose(SettingId::parse("github.token").unwrap(), json!("t0ken"));
    garden
}

pub fn wear(garden: &Garden, id: &str) -> Cx {
    garden.wear(&scarf(id)).unwrap()
}

pub fn ok(body: Value) -> HttpResponse {
    HttpResponse { status: 200, headers: Vec::new(), body: Bytes::from(body.to_string()) }
}

pub fn answer(world: &FakeWorld, response: HttpResponse) {
    world.http.respond(Method::Post, GRAPHQL, Ok(response));
}

pub fn head(n: u64, version: u32) -> String {
    format!("{n:0>20}{version:0>20}")
}

/// One PR's list fields, at head `version`.
pub fn listed(n: u64, version: u32) -> Value {
    json!({
        "number": n, "updatedAt": format!("2026-01-0{version}T00:00:00Z"), "headRefOid": head(n, version), "baseRefOid": head(0, 1),
        "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
        "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
    })
}

pub fn list_page(prs: &[(u64, u32)]) -> HttpResponse {
    let nodes: Vec<Value> = prs.iter().map(|(n, version)| listed(*n, *version)).collect();
    ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2026-01-05T10:00:00Z" },
        "repository": { "pullRequests": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": nodes } },
    } }))
}

pub fn pull(n: u64, version: u32) -> Value {
    json!({
        "number": n, "title": format!("PR {n}"), "url": format!("https://github.com/o/r/pull/{n}"),
        "author": { "__typename": "User", "login": "brian" }, "authorAssociation": "MEMBER", "isCrossRepository": false,
        "headRefOid": head(n, version), "headRefName": format!("brian/pr-{n}"), "baseRefName": "main", "baseRefOid": head(0, 1),
        "isDraft": false, "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
        "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
        "reviewRequests": { "nodes": [] },
        "reviews": start_of(vec![json!({ "id": format!("R{n}"), "author": { "__typename": "User", "login": "ana" }, "state": "APPROVED", "body": "", "commit": { "oid": head(n, version) } })]),
        "timelineItems": start_of(Vec::new()),
        "comments": { "nodes": [{ "id": format!("C{n}"), "author": { "__typename": "Bot", "login": "coderabbitai" }, "body": "walkthrough" }] },
        "reviewThreads": { "nodes": [{ "id": format!("T{n}"), "isResolved": false, "comments": { "nodes": [{ "author": { "__typename": "User", "login": "ana" } }] } }] },
    })
}

/// The login of the account behind `github.token`, as GitHub's `viewer` names it.
pub const TEND: &str = "tend-agent";

/// A list's last page, read back to its start.
pub fn start_of(nodes: Vec<Value>) -> Value {
    json!({ "pageInfo": { "hasPreviousPage": false, "startCursor": null }, "nodes": nodes })
}

/// A list's page with older pages before `cursor`.
pub fn page_before(cursor: &str, nodes: Vec<Value>) -> Value {
    json!({ "pageInfo": { "hasPreviousPage": true, "startCursor": cursor }, "nodes": nodes })
}

/// GitHub's detail answer showing `pull`.
pub fn detail_of(pull: Value) -> HttpResponse {
    ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 3999, "resetAt": "2026-01-05T10:00:00Z" },
        "viewer": { "login": TEND },
        "repository": { "defaultBranchRef": { "name": "main" }, "pullRequest": pull },
    } }))
}

pub fn detail(n: u64, version: u32) -> HttpResponse {
    detail_of(pull(n, version))
}

/// GitHub's answer to an older page of the PR's `field` list.
pub fn older(field: &str, page: Value) -> HttpResponse {
    ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 3998, "resetAt": "2026-01-05T10:00:00Z" },
        "repository": { "pullRequest": { field: page } },
    } }))
}

pub fn query() -> github::PullsQuery {
    github::PullsQuery { owner: "o".to_owned(), repo: "r".to_owned() }
}

pub fn heads(items: &[github::Item<github::PrFacts>]) -> Vec<String> {
    items
        .iter()
        .map(|item| match item {
            github::Item::Read { facts, .. } => facts.head.clone(),
            github::Item::Failed { number, .. } => format!("#{number} failed"),
        })
        .collect()
}
