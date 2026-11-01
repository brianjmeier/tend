#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::executor::block_on;
use scarf_github::LANDER;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::wire::WorkState;
use tend_sdk::world::{Bytes, Clock, HttpResponse, Method};
use tend_sdk::{Cx, Event, GardenId, Hand, MachineId, Outcome, RosterEntry, ScarfId, SessionId, SettingId};

const GRAPHQL: &str = "https://api.github.com/graphql";
const WORK: GardenId = GardenId::from_static("work");

fn ok(status: u16, body: Value) -> HttpResponse {
    HttpResponse { status, headers: Vec::new(), body: Bytes::from(body.to_string()) }
}

fn head(n: u64, version: u32) -> String {
    format!("{n:0>20}{version:0>20}")
}

fn branch(n: u64) -> String {
    format!("brian/pr-{n}")
}

/// One open PR: `n` at head `version`, on `base`.
struct Pr {
    n: u64,
    version: u32,
    base: String,
}

fn on_main(n: u64) -> Pr {
    Pr { n, version: 1, base: "main".to_owned() }
}

fn list(prs: &[&Pr]) -> HttpResponse {
    let nodes: Vec<Value> = prs
        .iter()
        .map(|pr| json!({ "number": pr.n, "updatedAt": "2026-01-01T00:00:00Z", "headRefOid": head(pr.n, pr.version), "baseRefOid": head(0, 1), "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null, "commits": { "nodes": [] } }))
        .collect();
    ok(
        200,
        json!({ "data": { "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2030-01-01T00:00:00Z" }, "repository": { "pullRequests": { "pageInfo": { "hasNextPage": false, "endCursor": null }, "nodes": nodes } } } }),
    )
}

fn detail(pr: &Pr) -> HttpResponse {
    let start = json!({ "pageInfo": { "hasPreviousPage": false, "startCursor": null }, "nodes": [] });
    let pull = json!({
        "id": format!("PR_{}", pr.n), "number": pr.n, "title": format!("PR {}", pr.n), "url": format!("https://github.com/o/r/pull/{}", pr.n),
        "author": { "__typename": "User", "login": "brian" }, "labels": { "nodes": [] },
        "headRefOid": head(pr.n, pr.version), "headRefName": branch(pr.n), "baseRefName": pr.base, "baseRefOid": head(0, 1),
        "isDraft": false, "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null, "commits": { "nodes": [] },
        "reviewRequests": { "nodes": [] }, "reviews": start, "timelineItems": start, "comments": { "nodes": [] }, "reviewThreads": { "nodes": [] },
    });
    ok(
        200,
        json!({ "data": { "rateLimit": { "cost": 1, "remaining": 4000, "resetAt": "2030-01-01T00:00:00Z" }, "viewer": { "login": "tend-agent" }, "repository": { "pullRequest": pull } } }),
    )
}

/// GitHub answers one tick's reads: the list, then each listed PR's detail (`false`: that read
/// fails), and a placement note on each PR. Each tick is 11 minutes after the last, so every listed
/// PR is read again.
fn github_shows(garden: &Garden, prs: &[(&Pr, bool)]) {
    garden.world().clock.advance(Duration::from_secs(11 * 60));
    let http = &garden.world().http;
    http.respond(Method::Post, GRAPHQL, Ok(list(&prs.iter().map(|(pr, _)| *pr).collect::<Vec<_>>())));
    for (pr, readable) in prs {
        let answer = if *readable { detail(pr) } else { ok(502, json!({})) };
        http.respond(Method::Post, GRAPHQL, Ok(answer));
        http.respond(Method::Post, format!("https://api.github.com/repos/o/r/issues/{}/comments", pr.n), Ok(ok(201, json!({ "id": pr.n }))));
    }
}

/// A Home garden with the GitHub Tendy, `o/r` placed in `work`, and `work`'s Lander on the roster.
fn garden() -> (Garden, SessionId) {
    let garden = Garden::new(vec![pr::toolset()], vec![scarf_github::scarf(), fixture::scarf("lander", &[], Vec::new())]);
    garden.choose(SettingId::from_static("github.token"), json!("t0ken"));
    garden.choose(SettingId::from_static("pr.repositories"), json!(["o/r"]));
    garden.choose(SettingId::from_static("github.places"), json!({ "o/r": "work" }));
    let lander = garden.bind(WORK, LANDER, ScarfId::from_static("lander"));
    garden.roster().put(RosterEntry {
        id: lander.clone(),
        callsign: "lander-callsign".to_owned(),
        scarf: ScarfId::from_static("lander"),
        garden: WORK,
        host: MachineId::parse("mac").unwrap(),
        worktree: None::<PathBuf>,
        state: WorkState::Idle,
        parent: None,
    });
    (garden, lander)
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

fn placed(garden: &Garden) -> Vec<String> {
    garden.record().hand_offs.iter().map(|handed| handed.work.title.clone()).collect()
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

/// Runs `test` keeping every log line it writes.
fn logged<T>(test: impl FnOnce() -> T) -> (T, String) {
    let lines = Lines::default();
    let writer = lines.clone();
    let subscriber = tracing_subscriber::fmt().with_writer(move || writer.clone()).with_ansi(false).without_time().with_target(false).finish();
    let value = tracing::subscriber::with_default(subscriber, test);
    let text = String::from_utf8(lines.0.lock().unwrap().clone()).unwrap();
    (value, text)
}

// traces: S3 keep "One PR read that doesn't answer in 45 s skips that PR for this tick, with a log line"
#[test]
fn a_pr_whose_read_never_answers_is_skipped_this_tick_with_a_log_line_and_the_rest_are_placed() {
    let (garden, _) = garden();
    let cx = tendy(&garden);
    let (one, two, three) = (on_main(1), on_main(2), on_main(3));
    garden.world().clock.advance(Duration::from_secs(11 * 60));
    let http = &garden.world().http;
    http.respond(Method::Post, GRAPHQL, Ok(list(&[&one, &two, &three])));
    http.respond(Method::Post, GRAPHQL, Ok(detail(&one)));
    http.respond_never(Method::Post, GRAPHQL);
    http.respond(Method::Post, GRAPHQL, Ok(detail(&three)));
    for n in [1, 3] {
        http.respond(Method::Post, format!("https://api.github.com/repos/o/r/issues/{n}/comments"), Ok(ok(201, json!({ "id": n }))));
    }

    let ((outcomes, waited), log) = logged(|| tick_waiting(&garden, &cx));

    assert!(outcomes.iter().all(|outcome| *outcome == Outcome::Settled), "{outcomes:?}");
    assert!(waited <= Duration::from_secs(45), "the tick waited {waited:?}");
    assert_eq!(placed(&garden), vec!["o/r#1: PR 1", "o/r#3: PR 3"]);
    assert!(log.contains("o/r#2 was skipped this tick"), "{log}");
}

#[test]
fn a_pr_whose_read_fails_is_skipped_this_tick_and_the_rest_are_placed() {
    let (garden, _) = garden();
    let cx = tendy(&garden);
    let (one, two) = (on_main(1), on_main(2));
    github_shows(&garden, &[(&one, false), (&two, true)]);

    let (outcomes, log) = logged(|| tick(&garden, &cx));

    assert!(outcomes.iter().all(|outcome| *outcome == Outcome::Settled), "{outcomes:?}");
    assert_eq!(placed(&garden), vec!["o/r#2: PR 2"]);
    assert!(log.contains("o/r#1 was skipped this tick"), "{log}");
}

#[test]
fn a_skipped_pr_is_placed_on_the_next_tick_that_reads_it() {
    let (garden, _) = garden();
    let cx = tendy(&garden);
    let one = on_main(1);
    github_shows(&garden, &[(&one, false)]);
    tick(&garden, &cx);
    github_shows(&garden, &[(&one, true)]);

    tick(&garden, &cx);

    assert_eq!(placed(&garden), vec!["o/r#1: PR 1"]);
}

// traces: S3 test "A GitHub write that fails for one PR (a self-review reconcile, a revise) troubles that PR only; the pass goes on (UPK-192)"
#[test]
fn a_placement_note_github_refuses_for_one_pr_troubles_that_pr_alone() {
    let (garden, _) = garden();
    let cx = tendy(&garden);
    let (one, two) = (on_main(1), on_main(2));
    let http = &garden.world().http;
    http.respond(Method::Post, GRAPHQL, Ok(list(&[&one, &two])));
    http.respond(Method::Post, GRAPHQL, Ok(detail(&one)));
    http.respond(Method::Post, GRAPHQL, Ok(detail(&two)));
    http.respond(Method::Post, "https://api.github.com/repos/o/r/issues/1/comments", Ok(ok(500, json!({}))));
    http.respond(Method::Post, "https://api.github.com/repos/o/r/issues/2/comments", Ok(ok(201, json!({ "id": 2 }))));

    let (outcomes, log) = logged(|| tick(&garden, &cx));

    assert!(outcomes.iter().all(|outcome| *outcome == Outcome::Settled), "{outcomes:?}");
    assert_eq!(placed(&garden), vec!["o/r#1: PR 1", "o/r#2: PR 2"]);
    let notes: Vec<String> = http.sent().iter().filter(|sent| sent.url.ends_with("/comments")).map(|sent| sent.url.clone()).collect();
    assert_eq!(notes.len(), 2, "the second PR's note went out after the first failed: {notes:?}");
    assert!(log.contains("o/r#1: the placement note was not written"), "{log}");
    assert!(!log.contains("o/r#2"), "{log}");
}

/// PR 2 stacked on PR 1, PR 3 stacked on PR 2.
fn stack(version: u32) -> [Pr; 3] {
    [Pr { n: 1, version, base: "main".to_owned() }, Pr { n: 2, version, base: branch(1) }, Pr { n: 3, version: 1, base: branch(2) }]
}

#[test]
fn a_stacked_pr_is_told_to_restack_bottom_up_once_per_head_the_pr_below_moves_to() {
    let (garden, lander) = garden();
    let cx = tendy(&garden);
    let [a, b, c] = stack(1);
    github_shows(&garden, &[(&c, true), (&b, true), (&a, true)]);
    tick(&garden, &cx);
    assert!(garden.record().mails.is_empty(), "a stack seen for the first time is told nothing");
    let [a, b, c] = stack(2);
    github_shows(&garden, &[(&c, true), (&b, true), (&a, true)]);

    tick(&garden, &cx);
    let [a, b, c] = stack(2);
    github_shows(&garden, &[(&c, true), (&b, true), (&a, true)]);
    tick(&garden, &cx);

    let mails: Vec<String> = garden.record().mails.iter().map(|mail| mail.body.clone()).collect();
    assert_eq!(
        mails,
        vec![format!("PR o/r#1 moved to {}: rebase o/r#2 onto it.", head(1, 2)), format!("PR o/r#2 moved to {}: rebase o/r#3 onto it.", head(2, 2))]
    );
    assert!(garden.record().mails.iter().all(|mail| mail.to == lander));
}

// traces: S3 test "A tick whose state names a session that is gone gets Gone for that item, drops the reference and finishes the pass (report 145)"
#[test]
fn a_restack_for_a_session_that_is_gone_drops_its_placement_and_the_pass_goes_on() {
    let (garden, lander) = garden();
    let cx = tendy(&garden);
    let [a, b, c] = stack(1);
    github_shows(&garden, &[(&c, true), (&b, true), (&a, true)]);
    tick(&garden, &cx);
    garden.roster().remove(&lander);
    let [a, b, c] = stack(2);
    github_shows(&garden, &[(&c, true), (&b, true), (&a, true)]);

    let (outcomes, log) = logged(|| tick(&garden, &cx));

    assert!(outcomes.iter().all(|outcome| *outcome == Outcome::Settled), "{outcomes:?}");
    assert!(garden.record().mails.is_empty(), "the garden refused both mails Gone");
    assert!(
        log.contains("o/r#2") && log.contains("o/r#3") && log.contains("is gone") && log.contains("its placement is dropped"),
        "both stacked PRs were tried: {log}"
    );
    let [a, b, c] = stack(2);
    github_shows(&garden, &[(&c, true), (&b, true), (&a, true)]);
    tick(&garden, &cx);
    assert_eq!(placed(&garden).len(), 3 + 2, "the dropped PRs are placed again: {:?}", placed(&garden));
}

// traces: S3 not "Leases, the lease book, the lock keeper (KI-16 lease parts)"
#[test]
fn placing_a_pr_takes_no_lease_or_lock_and_restacks_go_to_the_session_placed_with_it() {
    let (garden, _) = garden();
    let cx = tendy(&garden);
    let one = on_main(1);
    github_shows(&garden, &[(&one, true)]);

    tick(&garden, &cx);

    let sent: Vec<String> = garden.world().http.sent().iter().map(|sent| format!("{:?} {}", sent.method, sent.url)).collect();
    assert!(sent.iter().all(|sent| !sent.contains("lock") && !sent.contains("lease")), "{sent:?}");
    let scarf = scarf_github::scarf();
    let picked: Vec<&str> = scarf.tools.iter().map(|tool| tool.as_str()).collect();
    assert_eq!(picked, vec!["github.pulls", "pr.claim", "pr.progress"]);
}
