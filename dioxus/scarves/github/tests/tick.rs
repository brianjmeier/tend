#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::cell::RefCell;
use std::sync::{Arc, Mutex, Once};
use std::time::Duration;

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Clock, HttpResponse, Method};
use tend_sdk::{Cx, Event, Hand, Outcome, ScarfId, SettingId};

const GRAPHQL: &str = "https://api.github.com/graphql";

fn ok(status: u16, body: Value) -> HttpResponse {
    HttpResponse { status, headers: Vec::new(), body: Bytes::from(body.to_string()) }
}

fn head(n: u64) -> String {
    format!("{n:0>40}")
}

fn list(prs: &[u64]) -> HttpResponse {
    let nodes: Vec<Value> = prs
        .iter()
        .map(|n| json!({ "number": n, "updatedAt": "2026-01-01T00:00:00Z", "headRefOid": head(*n), "baseRefOid": head(0), "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null, "commits": { "nodes": [] } }))
        .collect();
    ok(
        200,
        json!({ "data": { "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2030-01-01T00:00:00Z" }, "repository": { "pullRequests": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": nodes } } } }),
    )
}

fn detail(n: u64) -> HttpResponse {
    detail_by(n, false, "MEMBER")
}

/// PR `n`'s detail, from a fork or not, by an author GitHub ties to the repository as `association`.
fn detail_by(n: u64, fork: bool, association: &str) -> HttpResponse {
    let start = json!({ "pageInfo": { "hasPreviousPage": false, "startCursor": null }, "nodes": [] });
    let pull = json!({
        "id": format!("PR_{n}"), "number": n, "title": format!("PR {n}"), "url": format!("https://github.com/o/r/pull/{n}"),
        "author": { "__typename": "User", "login": "brian" }, "authorAssociation": association, "isCrossRepository": fork, "labels": { "nodes": [] },
        "headRefOid": head(n), "headRefName": format!("brian/pr-{n}"), "baseRefName": "main", "baseRefOid": head(0),
        "isDraft": false, "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null, "commits": { "nodes": [] },
        "reviewRequests": { "nodes": [] }, "reviews": start, "timelineItems": start, "comments": { "nodes": [] }, "reviewThreads": { "nodes": [] },
    });
    ok(
        200,
        json!({ "data": { "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2030-01-01T00:00:00Z" }, "viewer": { "login": "tend-agent" }, "repository": { "pullRequest": pull } } }),
    )
}

fn note_url(n: u64) -> String {
    format!("https://api.github.com/repos/o/r/issues/{n}/comments")
}

/// GitHub answers one tick's reads: the list, then each listed PR's detail (`false`: that read
/// fails), and a placement note on each PR. Each tick is 11 minutes after the last, so every listed
/// PR is read again.
fn github_shows(garden: &Garden, prs: &[(u64, bool)]) {
    garden.world().clock.advance(Duration::from_secs(11 * 60));
    let http = &garden.world().http;
    http.respond(Method::Post, GRAPHQL, Ok(list(&prs.iter().map(|(n, _)| *n).collect::<Vec<_>>())));
    for (n, readable) in prs {
        let answer = if *readable { detail(*n) } else { ok(502, json!({})) };
        http.respond(Method::Post, GRAPHQL, Ok(answer));
        http.respond(Method::Post, note_url(*n), Ok(ok(201, json!({ "id": n }))));
    }
}

/// A Home garden with the GitHub Tendy and `o/r` placed in the garden its Lander reads from.
fn garden() -> Garden {
    let garden = Garden::new(vec![pr::toolset()], vec![scarf_github::scarf(), fixture::scarf("lander", &["pr.placed"], Vec::new())]);
    garden.choose(SettingId::from_static("github.token"), json!("t0ken"));
    garden.choose(SettingId::from_static("github.repositories"), json!(["o/r"]));
    garden.choose(SettingId::from_static("github.places"), json!({ "o/r": "garden" }));
    garden
}

fn tendy(garden: &Garden) -> Cx {
    garden.wear_as(&ScarfId::from_static("github"), Hand::Tend).unwrap()
}

fn tick(garden: &Garden, cx: &Cx) -> Vec<Outcome> {
    let at = garden.world().clock.wall();
    block_on(garden.emit(cx, Event::Tick { at })).into_iter().map(|(_, outcome)| outcome).collect()
}

/// A tick whose reads may stall: the clock moves a second each time the tick waits. Answers its
/// outcomes and how long the tick waited.
fn tick_waiting(garden: &Garden, cx: &Cx) -> (Vec<Outcome>, Duration) {
    let clock = &garden.world().clock;
    let mut emitted = Box::pin(garden.emit(cx, Event::Tick { at: clock.wall() }));
    let (step, mut waited) = (Duration::from_secs(1), Duration::ZERO);
    let outcomes = block_on(async {
        loop {
            if let std::task::Poll::Ready(outcomes) = futures::poll!(&mut emitted) {
                return outcomes;
            }
            clock.advance(step);
            waited += step;
        }
    });
    (outcomes.into_iter().map(|(_, outcome)| outcome).collect(), waited)
}

/// The PRs of `o/r` the garden's Lander reads as placed with it.
fn placed(garden: &Garden) -> Vec<u64> {
    let lander = garden.wear(&ScarfId::from_static("lander")).unwrap();
    block_on(pr::placed(&lander, "o/r")).unwrap()
}

/// The PRs a placement note was sent on, in order.
fn noted(garden: &Garden) -> Vec<String> {
    garden.world().http.sent().iter().filter(|sent| sent.url.ends_with("/comments")).map(|sent| sent.url.clone()).collect()
}

#[derive(Clone, Default)]
struct Lines(Arc<Mutex<Vec<u8>>>);

impl std::io::Write for Lines {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

thread_local! {
    /// Where this thread's log lines go while `logged` keeps them.
    static KEPT: RefCell<Option<Lines>> = const { RefCell::new(None) };
}

/// Writes each line to the thread's `KEPT`, and drops it when nothing keeps lines there.
struct ToKept;

impl std::io::Write for ToKept {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        KEPT.with(|kept| kept.borrow_mut().as_mut().map(|lines| std::io::Write::write(lines, bytes)).unwrap_or(Ok(bytes.len())))
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Runs `test` keeping every log line it writes. One subscriber serves the whole binary, so every
/// log site is always of interest: a test that logs with no subscriber of its own can never have
/// a site cached as uninteresting while another test keeps its lines.
fn logged<T>(test: impl FnOnce() -> T) -> (T, String) {
    static SUBSCRIBED: Once = Once::new();
    SUBSCRIBED.call_once(|| {
        let subscriber = tracing_subscriber::fmt().with_writer(|| ToKept).with_ansi(false).without_time().with_target(false).finish();
        tracing::subscriber::set_global_default(subscriber).unwrap();
    });
    let lines = Lines::default();
    KEPT.with(|kept| *kept.borrow_mut() = Some(lines.clone()));
    let value = test();
    KEPT.with(|kept| *kept.borrow_mut() = None);
    let text = String::from_utf8(lines.0.lock().unwrap().clone()).unwrap();
    (value, text)
}

// traces: S3 keep "One PR read that doesn't answer in 45 s skips that PR for this tick, with a log line"
#[test]
fn a_pr_whose_read_never_answers_is_skipped_this_tick_with_a_log_line_and_the_rest_are_placed() {
    let garden = garden();
    let cx = tendy(&garden);
    garden.world().clock.advance(Duration::from_secs(11 * 60));
    let http = &garden.world().http;
    http.respond(Method::Post, GRAPHQL, Ok(list(&[1, 2, 3])));
    http.respond(Method::Post, GRAPHQL, Ok(detail(1)));
    http.respond_never(Method::Post, GRAPHQL);
    http.respond(Method::Post, GRAPHQL, Ok(detail(3)));
    for n in [1, 3] {
        http.respond(Method::Post, note_url(n), Ok(ok(201, json!({ "id": n }))));
    }

    let ((outcomes, waited), log) = logged(|| tick_waiting(&garden, &cx));

    assert_eq!(outcomes, vec![Outcome::Settled]);
    assert!(waited <= Duration::from_secs(45), "the tick waited {waited:?}");
    assert_eq!(placed(&garden), vec![1, 3]);
    assert!(log.contains("o/r#2 was skipped this tick"), "{log}");
}

#[test]
fn a_pr_whose_read_fails_is_skipped_this_tick_and_the_rest_are_placed() {
    let garden = garden();
    let cx = tendy(&garden);
    github_shows(&garden, &[(1, false), (2, true)]);

    let (outcomes, log) = logged(|| tick(&garden, &cx));

    assert_eq!(outcomes, vec![Outcome::Settled]);
    assert_eq!(placed(&garden), vec![2]);
    assert_eq!(noted(&garden), vec![note_url(2)]);
    assert!(log.contains("o/r#1 was skipped this tick"), "{log}");
}

#[test]
fn a_skipped_pr_is_placed_on_the_next_tick_that_reads_it() {
    let garden = garden();
    let cx = tendy(&garden);
    github_shows(&garden, &[(1, false)]);
    tick(&garden, &cx);
    github_shows(&garden, &[(1, true)]);

    tick(&garden, &cx);

    assert_eq!(placed(&garden), vec![1]);
    assert_eq!(noted(&garden), vec![note_url(1)]);
}

#[test]
fn a_placed_pr_is_noted_once_keeps_its_place_through_a_failed_read_and_leaves_its_garden_once_closed() {
    let garden = garden();
    let cx = tendy(&garden);
    github_shows(&garden, &[(1, true), (2, true)]);
    tick(&garden, &cx);
    github_shows(&garden, &[(1, false), (2, true)]);
    tick(&garden, &cx);
    assert_eq!(placed(&garden), vec![1, 2], "a read that failed this tick keeps its PR's place");

    github_shows(&garden, &[(2, true)]);
    tick(&garden, &cx);

    assert_eq!(placed(&garden), vec![2], "PR 1 closed, so it is placed nowhere");
    assert_eq!(noted(&garden), vec![note_url(1), note_url(2)], "each PR is noted once, as it is first placed");
}

// traces: S3 test "A GitHub write that fails for one PR (a self-review reconcile, a revise) troubles that PR only; the pass goes on (UPK-192)"
#[test]
fn a_placement_note_github_refuses_for_one_pr_troubles_that_pr_alone() {
    let garden = garden();
    let cx = tendy(&garden);
    let http = &garden.world().http;
    http.respond(Method::Post, GRAPHQL, Ok(list(&[1, 2])));
    http.respond(Method::Post, GRAPHQL, Ok(detail(1)));
    http.respond(Method::Post, GRAPHQL, Ok(detail(2)));
    http.respond(Method::Post, note_url(1), Ok(ok(500, json!({}))));
    http.respond(Method::Post, note_url(2), Ok(ok(201, json!({ "id": 2 }))));

    let (outcomes, log) = logged(|| tick(&garden, &cx));

    assert_eq!(outcomes, vec![Outcome::Settled]);
    assert_eq!(placed(&garden), vec![1, 2]);
    assert_eq!(noted(&garden), vec![note_url(1), note_url(2)], "the second PR's note went out after the first failed");
    assert!(log.contains("o/r#1: the placement note was not written"), "{log}");
    assert!(!log.contains("o/r#2"), "{log}");
}

#[test]
fn a_repository_placed_in_another_garden_is_not_read_as_placed_with_this_one() {
    let garden = garden();
    garden.choose(SettingId::from_static("github.places"), json!({ "o/r": "elsewhere" }));
    let cx = tendy(&garden);
    github_shows(&garden, &[(1, true)]);

    tick(&garden, &cx);

    assert_eq!(placed(&garden), Vec::<u64>::new());
    assert_eq!(noted(&garden), vec![note_url(1)], "PR 1 is placed in elsewhere");
}

// traces: S3 not "Leases, the lease book, the lock keeper (KI-16 lease parts)"
#[test]
fn placing_a_pr_takes_no_lease_or_lock() {
    let garden = garden();
    let cx = tendy(&garden);
    github_shows(&garden, &[(1, true)]);

    tick(&garden, &cx);

    let sent: Vec<String> = garden.world().http.sent().iter().map(|sent| format!("{:?} {}", sent.method, sent.url)).collect();
    assert!(sent.iter().all(|sent| !sent.contains("lock") && !sent.contains("lease")), "{sent:?}");
    let scarf = scarf_github::scarf();
    let picked: Vec<&str> = scarf.tools.iter().map(|tool| tool.as_str()).collect();
    assert_eq!(picked, vec!["github.pulls", "pr.claim", "pr.progress", "pr.place"]);
}

// traces: S6 keep "Only a trusted PR reaches an agent"
#[test]
fn only_a_pr_from_the_repository_itself_by_an_owner_member_or_collaborator_is_placed() {
    let garden = garden();
    let prs: [(u64, bool, &str); 5] = [(1, false, "OWNER"), (2, false, "MEMBER"), (3, false, "COLLABORATOR"), (4, true, "OWNER"), (5, false, "CONTRIBUTOR")];
    garden.world().clock.advance(Duration::from_secs(11 * 60));
    let http = &garden.world().http;
    http.respond(Method::Post, GRAPHQL, Ok(list(&prs.map(|(n, _, _)| n))));
    for (n, fork, association) in prs {
        http.respond(Method::Post, GRAPHQL, Ok(detail_by(n, fork, association)));
        http.respond(Method::Post, note_url(n), Ok(ok(201, json!({ "id": n }))));
    }

    assert_eq!(tick(&garden, &tendy(&garden)), vec![Outcome::Settled]);

    assert_eq!(placed(&garden), vec![1, 2, 3], "a fork's PR and a contributor's are left unplaced");
    assert_eq!(noted(&garden), vec![note_url(1), note_url(2), note_url(3)], "nothing is noted on a PR left unplaced");
}
