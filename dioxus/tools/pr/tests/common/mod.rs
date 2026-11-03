#![allow(dead_code, clippy::unwrap_used, clippy::expect_used)]

use github::{Author, Ci, Comment, Dismissal, Mergeable, PrFacts, Review, ReviewState, Thread};
use pr::{PrRef, Rulings};
use serde_json::{Value, json};
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::world::{Bytes, HttpRequest, HttpResponse, Method};
use tend_sdk::{Answer, Cx, Done, Hand, Refusal, SettingId};

pub const GRAPHQL: &str = "https://api.github.com/graphql";
pub const REST: &str = "https://api.github.com/repos/o/r";
pub const HEAD: &str = "head0000000000000000000000000000000000001";
/// The login of the account behind `github.token`, as GitHub's `viewer` names it.
pub const TEND: &str = "tend-agent";

pub fn refused(answer: Answer) -> Refusal {
    let Answer::Refused(refusal) = answer else { panic!("{answer:?}") };
    refusal
}

pub fn done(answer: Answer) -> Done {
    let Answer::Done(done) = answer else { panic!("{answer:?}") };
    done
}

/// A garden with the PR toolset, a builder scarf that picks every verb, the token given and `o/r`
/// managed.
pub fn garden() -> Garden {
    let mut tools: Vec<&str> = pr::VERBS.to_vec();
    tools.push("github.pulls");
    let garden = Garden::new(vec![pr::toolset()], vec![fixture::scarf("builder", &tools, Vec::new())]);
    garden.choose(SettingId::parse("github.token").unwrap(), json!("t0ken"));
    garden.choose(SettingId::parse("github.repositories").unwrap(), json!(["o/r"]));
    garden
}

pub fn agent(garden: &Garden) -> Cx {
    garden.wear(&"builder".parse().unwrap()).unwrap()
}

pub fn person(garden: &Garden) -> Cx {
    garden.wear_as(&"builder".parse().unwrap(), Hand::Person).unwrap()
}

pub fn pr_ref() -> PrRef {
    PrRef { repo: "o/r".to_owned(), number: 7 }
}

pub fn rulings() -> Rulings {
    Rulings {
        repositories: vec!["o/r".to_owned()],
        review_bots: vec!["coderabbitai".to_owned()],
        trunk: "main".to_owned(),
        reviewers: Vec::new(),
        bot_nudge: "@coderabbitai resolve".to_owned(),
    }
}

pub fn person_author(login: &str) -> Author {
    Author { login: login.to_owned(), bot: false }
}

pub fn bot(login: &str) -> Author {
    Author { login: login.to_owned(), bot: true }
}

pub fn review(id: &str, by: Author, state: ReviewState) -> Review {
    Review { id: id.to_owned(), by, state, head: Some(HEAD.to_owned()), body: String::new() }
}

/// `review`, dismissed by `by` (`None`: an account GitHub no longer has).
pub fn dismiss(f: &mut PrFacts, review: Review, by: Option<Author>) {
    f.dismissals.push(Dismissal { review: review.id.clone(), by, was: review.state });
    f.reviews.push(Review { state: ReviewState::Dismissed, ..review });
}

pub fn comment(id: &str, by: Author) -> Comment {
    Comment { id: id.to_owned(), by, body: "a note".to_owned() }
}

pub fn thread(id: &str, by: Author) -> Thread {
    Thread { id: id.to_owned(), resolved: false, opened_by: by }
}

/// PR #7 by brian on main: mergeable, green, not a draft, with no reviews, comments or threads.
pub fn facts() -> PrFacts {
    PrFacts {
        id: "PR_node7".to_owned(),
        number: 7,
        title: "PR 7".to_owned(),
        url: "https://github.com/o/r/pull/7".to_owned(),
        author: person_author("brian"),
        association: github::Association::Member,
        fork: false,
        labels: Vec::new(),
        head: HEAD.to_owned(),
        head_ref: "brian/pr-7".to_owned(),
        base_ref: "main".to_owned(),
        base_head: "base000000000000000000000000000000000001".to_owned(),
        draft: false,
        mergeable: Mergeable::Mergeable,
        queue_position: None,
        auto_merge: false,
        ci: Some(Ci::Green),
        passed_checks: Vec::new(),
        requested_reviewers: Vec::new(),
        reviews: Vec::new(),
        dismissals: Vec::new(),
        tend: Some(TEND.to_owned()),
        whole: true,
        comments: Vec::new(),
        threads: Vec::new(),
    }
}

fn author_json(author: &Author) -> Value {
    json!({ "__typename": if author.bot { "Bot" } else { "User" }, "login": author.login })
}

/// GitHub's detail answer showing `f`.
pub fn detail(f: &PrFacts) -> HttpResponse {
    let ci = match f.ci {
        Some(Ci::Green) if !f.passed_checks.is_empty() => {
            json!({ "state": "SUCCESS", "contexts": { "pageInfo": { "hasNextPage": false }, "nodes": f.passed_checks.iter().map(|name| json!({
            "__typename": "CheckRun", "name": name, "status": "COMPLETED", "conclusion": "SUCCESS", "startedAt": "2026-01-01T00:00:00Z",
        })).collect::<Vec<_>>() } })
        }
        Some(Ci::Green) => json!({ "state": "SUCCESS" }),
        Some(Ci::Red) => json!({ "state": "FAILURE" }),
        Some(Ci::Running) => json!({ "state": "PENDING" }),
        None => Value::Null,
    };
    let page = json!({ "hasPreviousPage": !f.whole, "startCursor": null });
    let pull = json!({
        "id": f.id, "number": f.number, "title": f.title, "url": f.url, "author": author_json(&f.author), "authorAssociation": f.association, "isCrossRepository": f.fork,
        "labels": { "nodes": f.labels.iter().map(|name| json!({ "name": name })).collect::<Vec<_>>() },
        "headRefOid": f.head, "headRefName": f.head_ref, "baseRefName": f.base_ref, "baseRefOid": f.base_head,
        "isDraft": f.draft, "mergeable": f.mergeable, "mergeQueueEntry": null, "autoMergeRequest": f.auto_merge.then(|| json!({ "enabledAt": "2026-01-01T00:00:00Z" })),
        "commits": { "nodes": [{ "commit": { "statusCheckRollup": ci } }] },
        "reviewRequests": { "nodes": [] },
        "reviews": { "pageInfo": page, "nodes": f.reviews.iter().map(|r| json!({ "id": r.id, "author": author_json(&r.by), "state": r.state, "body": r.body, "commit": { "oid": r.head } })).collect::<Vec<_>>() },
        "timelineItems": { "pageInfo": page, "nodes": f.dismissals.iter().map(|d| json!({
            "actor": d.by.as_ref().map(author_json), "previousReviewState": d.was, "review": { "id": d.review },
        })).collect::<Vec<_>>() },
        "comments": { "nodes": f.comments.iter().map(|c| json!({ "id": c.id, "author": author_json(&c.by), "body": c.body })).collect::<Vec<_>>() },
        "reviewThreads": { "nodes": f.threads.iter().map(|t| json!({ "id": t.id, "isResolved": t.resolved, "comments": { "nodes": [{ "author": author_json(&t.opened_by) }] } })).collect::<Vec<_>>() },
    });
    ok(
        json!({ "data": { "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2030-01-01T00:00:00Z" }, "viewer": { "login": f.tend }, "repository": { "pullRequest": pull } } }),
    )
}

pub fn ok(body: Value) -> HttpResponse {
    HttpResponse { status: 200, headers: Vec::new(), body: Bytes::from(body.to_string()) }
}

pub fn graphql_ok() -> HttpResponse {
    ok(json!({ "data": { "done": { "clientMutationId": null } } }))
}

pub fn answer(world: &FakeWorld, method: Method, url: &str, response: HttpResponse) {
    world.http.respond(method, url, Ok(response));
}

pub fn shows(world: &FakeWorld, f: &PrFacts) {
    answer(world, Method::Post, GRAPHQL, detail(f));
}

pub fn body(request: &HttpRequest) -> Value {
    serde_json::from_slice(&request.body).unwrap()
}

/// What reached GitHub other than reads: every REST write and every GraphQL mutation.
pub fn writes(world: &FakeWorld) -> Vec<HttpRequest> {
    world
        .http
        .sent()
        .into_iter()
        .filter(|sent| match sent.method {
            Method::Get => false,
            _ if sent.url == GRAPHQL => body(sent)["query"].as_str().unwrap().trim_start().starts_with("mutation"),
            _ => true,
        })
        .collect()
}
