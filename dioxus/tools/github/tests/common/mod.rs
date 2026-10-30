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
        "author": { "__typename": "User", "login": "brian" },
        "headRefOid": head(n, version), "headRefName": format!("brian/pr-{n}"), "baseRefName": "main", "baseRefOid": head(0, 1),
        "isDraft": false, "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
        "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
        "reviewRequests": { "nodes": [] },
        "reviews": { "nodes": [{ "id": format!("R{n}"), "author": { "__typename": "User", "login": "ana" }, "state": "APPROVED", "body": "", "commit": { "oid": head(n, version) } }] },
        "comments": { "nodes": [{ "id": format!("C{n}"), "author": { "__typename": "Bot", "login": "coderabbitai" }, "body": "walkthrough" }] },
        "reviewThreads": { "nodes": [{ "id": format!("T{n}"), "isResolved": false, "comments": { "nodes": [{ "author": { "__typename": "User", "login": "ana" } }] } }] },
    })
}

pub fn detail(n: u64, version: u32) -> HttpResponse {
    ok(json!({ "data": {
        "rateLimit": { "cost": 1, "remaining": 3999, "resetAt": "2026-01-05T10:00:00Z" },
        "repository": { "pullRequest": pull(n, version) },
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
