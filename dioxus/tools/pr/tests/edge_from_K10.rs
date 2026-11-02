//! K10's edge tests for T3 -> D3: what the runtime needs from the PR verbs, and what the verbs may
//! count on from it. D3 admits and gates every call, runs the tool in a `Cx` carrying the allow's
//! reason (`Cx::for_call`, read with `Cx::checked`), over its toolset's one store, as the admitted
//! caller's hand, and serves calls side by side; a gate still deciding answers `Queued`. A start
//! whose brief names a tool its scarf does not pick is refused by D3 before anything starts.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll};

use futures::FutureExt;
use futures::executor::block_on;
use futures::future::{join, ready};
use pr::{FixOutcome, MergeHow, PrRef, ReviewOutcome};
use serde_json::{Value, json};
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::world::{Branch, Bytes, FakeHttp, Http, HttpFault, HttpRequest, HttpResponse, Method};
use tend_sdk::{
    Answer, Ask, AskId, BoxFuture, Brief, Caller, CheckId, Condition, Cx, GardenId, Hand, MonitorSpec, Push, Quoted, Refusal, RefusalKind, RegionId, RoleName,
    Roster, ScarfId, SessionId, SettingId, SettingValue, Settle, Store, StoreFault, Told, Tool, ToolId, View, Waits, Work, run_tool,
};

const GRAPHQL: &str = "https://api.github.com/graphql";
const REST: &str = "https://api.github.com";

fn scarf(name: &str) -> ScarfId {
    name.parse().unwrap()
}

fn setting(name: &str) -> SettingId {
    name.parse().unwrap()
}

fn tool(name: &str) -> ToolId {
    name.parse().unwrap()
}

fn pr7() -> PrRef {
    PrRef { repo: "o/r".to_owned(), number: 7 }
}

fn elsewhere() -> PrRef {
    PrRef { repo: "someone/else".to_owned(), number: 7 }
}

fn every_verb() -> Vec<&'static str> {
    pr::VERBS.to_vec()
}

/// A garden with the PR toolset, a scarf picking every verb, one picking the fix report, one the
/// review report and one picking nothing; `o/r` is managed and the token is given.
fn garden() -> Garden {
    let verbs = every_verb();
    let garden = Garden::new(
        vec![pr::toolset()],
        vec![
            fixture::scarf("lander", &verbs, Vec::new()),
            fixture::scarf("builder", &["pr.report_fix", "pr.view"], Vec::new()),
            fixture::scarf("reviewer", &["pr.report_review", "pr.view"], Vec::new()),
            fixture::scarf("reader", &[], Vec::new()),
        ],
    );
    garden.choose(setting("github.token"), json!("t0ken"));
    garden.choose(setting("github.repositories"), json!(["o/r"]));
    garden
}

fn refusal(answer: &Answer) -> &Refusal {
    match answer {
        Answer::Refused(refusal) => refusal,
        other => panic!("expected a refusal, got {other:?}"),
    }
}

fn denied(answer: &Answer) -> bool {
    matches!(answer, Answer::Refused(Refusal { kind: RefusalKind::Denied, .. }))
}

fn session_of(cx: &Cx) -> SessionId {
    match &cx.caller().who {
        Hand::Session(id) => id.clone(),
        other => panic!("not a session: {other:?}"),
    }
}

fn ok(status: u16, body: Value) -> HttpResponse {
    HttpResponse { status, headers: Vec::new(), body: Bytes::from(body.to_string()) }
}

fn head() -> String {
    format!("{:0>40}", 7)
}

/// PR 7 as GitHub's detail read answers it: approved at its head by someone but its author, CI
/// green, mergeable, on `main`, not a draft, carrying `labels`.
fn detail(labels: &[&str]) -> HttpResponse {
    let labels: Vec<Value> = labels.iter().map(|name| json!({ "name": name })).collect();
    ok(
        200,
        json!({ "data": {
            "rateLimit": { "cost": 1, "remaining": 3999, "resetAt": "2026-01-05T10:00:00Z" },
            "viewer": { "login": "tend-agent" },
            "repository": { "pullRequest": {
                "id": "PR_7", "number": 7, "title": "PR 7", "url": "https://github.com/o/r/pull/7",
                "author": { "__typename": "User", "login": "brian" },
                "labels": { "nodes": labels },
                "headRefOid": head(), "headRefName": "brian/pr-7", "baseRefName": "main", "baseRefOid": format!("{:0>40}", 1),
                "isDraft": false, "mergeable": "MERGEABLE", "mergeQueueEntry": null, "autoMergeRequest": null,
                "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS" } } }] },
                "reviewRequests": { "nodes": [] },
                "reviews": { "pageInfo": { "hasPreviousPage": false, "startCursor": null }, "nodes": [{ "id": "R1", "author": { "__typename": "User", "login": "ana" }, "state": "APPROVED", "body": "", "commit": { "oid": head() } }] },
                "timelineItems": { "pageInfo": { "hasPreviousPage": false, "startCursor": null }, "nodes": [] },
                "comments": { "nodes": [] },
                "reviewThreads": { "nodes": [] },
            } },
        } }),
    )
}

/// Scripts GitHub's answers to every read and write PR 7's verbs may make, a few times over.
fn script_github(http: &FakeHttp, labels: &[&str]) {
    for _ in 0..4 {
        http.respond(Method::Post, GRAPHQL, Ok(detail(labels)));
        http.respond(Method::Post, format!("{REST}/repos/o/r/pulls/7/requested_reviewers"), Ok(ok(201, json!({ "number": 7 }))));
        http.respond(Method::Put, format!("{REST}/repos/o/r/pulls/7/merge"), Ok(ok(200, json!({ "merged": true, "sha": head() }))));
        http.respond(Method::Get, format!("{REST}/repos/o/r/issues/7/comments"), Ok(ok(200, json!([]))));
        http.respond(Method::Get, format!("{REST}/repos/o/r/issues/7/comments?per_page=100"), Ok(ok(200, json!([]))));
        http.respond(Method::Patch, format!("{REST}/repos/o/r/issues/comments/99"), Ok(ok(200, json!({ "id": 99, "body": "" }))));
    }
    http.respond(Method::Post, format!("{REST}/repos/o/r/issues/7/comments"), Ok(ok(201, json!({ "id": 99, "body": "" }))));
}

fn sent_to(http: &FakeHttp, method: Method, tail: &str) -> usize {
    http.sent().iter().filter(|req| req.method == method && req.url.split('?').next().is_some_and(|url| url.ends_with(tail))).count()
}

// --- What D3 reads off the toolset -----------------------------------------------------------

#[test]
fn the_toolset_holds_t2s_read_and_every_pr_verb_once_each_with_an_object_input() {
    let toolset = pr::toolset();
    let ids: Vec<String> = toolset.tools.iter().map(|tool| tool.id().to_string()).collect();
    let mut once = ids.clone();
    once.sort();
    once.dedup();
    assert_eq!(once.len(), ids.len(), "the registry refuses two tools under one id: {ids:?}");
    assert!(ids.contains(&"github.pulls".to_owned()), "{ids:?}");
    for verb in every_verb() {
        assert!(ids.contains(&verb.to_owned()), "{verb} is not in the toolset: {ids:?}");
    }
    assert!(ids.contains(&"pr.report_fix".to_owned()) && ids.contains(&"pr.report_review".to_owned()));
    for tool in &toolset.tools {
        assert_eq!(tool.input().0["type"], "object", "{} lists a non-object input", tool.id());
    }
}

#[test]
fn every_ruling_a_verb_reads_is_declared_so_d3s_default_reading_never_panics() {
    let declared: Vec<String> = pr::toolset().settings.iter().map(|s| s.id.to_string()).collect();
    for ruling in ["github.repositories", "github.review_bots", "github.trunk", "github.reviewers"] {
        assert!(declared.contains(&ruling.to_owned()), "{ruling} is not declared: {declared:?}");
    }
}

#[test]
fn with_every_ruling_at_its_default_no_repository_is_managed_so_a_verb_is_denied_and_sends_nothing() {
    let garden = Garden::new(vec![pr::toolset()], vec![fixture::scarf("lander", &every_verb(), Vec::new())]);
    garden.choose(setting("github.token"), json!("t0ken"));
    let cx = garden.wear(&scarf("lander")).unwrap();
    let answer = block_on(pr::merge(&cx, &pr7(), MergeHow::Squash));
    assert!(denied(&answer), "{answer:?}");
    assert!(garden.world().http.sent().is_empty());
}

// --- Admission and scope ---------------------------------------------------------------------

#[test]
fn a_scarf_that_does_not_pick_a_verb_is_denied_and_nothing_is_sent() {
    let garden = garden();
    script_github(&garden.world().http, &[]);
    let cx = garden.wear(&scarf("reader")).unwrap();
    let answer = block_on(pr::merge(&cx, &pr7(), MergeHow::Squash));
    assert!(denied(&answer), "{answer:?}");
    assert!(garden.world().http.sent().is_empty());
}

#[test]
fn every_verb_on_a_repository_the_rulings_do_not_manage_is_denied_and_sends_or_keeps_nothing() {
    let garden = garden();
    script_github(&garden.world().http, &[]);
    let cx = garden.wear(&scarf("lander")).unwrap();
    let other = elsewhere();
    let reviewers = vec!["alice".to_owned()];
    let answers = block_on(async {
        vec![
            ("view", pr::view(&cx, &other).await),
            ("merge", pr::merge(&cx, &other, MergeHow::Squash).await),
            ("close", pr::close(&cx, &other).await),
            ("request_review", pr::request_review(&cx, &other, &reviewers).await),
            ("dismiss", pr::dismiss(&cx, &other, &["R1".to_owned()], "stale").await),
            ("reply", pr::reply(&cx, &other, Some("T1"), "done", true).await),
            ("claim", pr::claim(&cx, &other, false).await),
            ("progress", pr::progress(&cx, &other, "pushed the fix").await),
            ("gates", pr::gated(&cx, &other).await),
        ]
    });
    for (verb, answer) in answers {
        assert!(denied(&answer), "pr.{verb} on an unmanaged repository answered {answer:?}");
    }
    assert!(garden.world().http.sent().is_empty(), "{:?}", garden.world().http.sent());
}

// --- The gate's answers reach the caller as D3 gave them -------------------------------------

/// D3 as far as T3 meets it while the gate is still deciding: `Cx::call` answers `Queued`, and the
/// tool does not run.
struct Deciding;

fn not_here<'a>() -> BoxFuture<'a, Answer> {
    ready(Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "not in this test".to_owned() })).boxed()
}

impl tend_sdk::Host for Deciding {
    fn call<'a>(&'a self, _: &'a Cx, _: &'a ToolId, _: Value) -> BoxFuture<'a, Answer> {
        ready(Answer::Queued(Condition { waits_for: "the safety check to answer".to_owned(), on: Waits::Gate })).boxed()
    }
    fn hand_off<'a>(&'a self, _: &'a Cx, _: GardenId, _: RoleName, _: Work) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn end<'a>(&'a self, _: &'a Cx, _: &'a SessionId, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn told<'a>(&'a self, _: &'a SessionId) -> BoxFuture<'a, Result<Told, Refusal>> {
        ready(Err(Refusal { kind: RefusalKind::Denied, why: "not in this host".to_owned() })).boxed()
    }
    fn start<'a>(&'a self, _: &'a Cx, _: &'a ScarfId, _: Brief, _: Option<&'a str>) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn ask<'a>(&'a self, _: &'a Cx, _: Ask) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn withdraw<'a>(&'a self, _: &'a Cx, _: &'a AskId, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn mail<'a>(&'a self, _: &'a Cx, _: SessionId, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn draw<'a>(&'a self, _: &'a Cx, _: RegionId, _: View) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn monitor<'a>(&'a self, _: &'a Cx, _: MonitorSpec) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn unmonitor<'a>(&'a self, _: &'a Cx, _: &'a tend_sdk::MonitorId) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn monitors(&self, _: &Cx) -> Vec<(tend_sdk::MonitorId, MonitorSpec)> {
        Vec::new()
    }
    fn push<'a>(&'a self, _: &'a Cx, _: Push) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn squash<'a>(&'a self, _: &'a Cx, _: Branch, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn verdict<'a>(&'a self, _: &'a Cx, _: &'a CheckId, _: Settle) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn step<'a>(&'a self, _: &'a Cx, _: &'a str, work: BoxFuture<'a, ()>) -> BoxFuture<'a, ()> {
        work
    }
    fn setting(&self, _: &Cx, _: &SettingId) -> Option<SettingValue> {
        None
    }
    fn roster(&self) -> Arc<Roster> {
        Arc::default()
    }
}

#[derive(Default)]
struct Mem(Mutex<BTreeMap<String, Value>>);

impl Store for Mem {
    fn get(&self, key: &str) -> Option<Value> {
        self.0.lock().unwrap().get(key).cloned()
    }
    fn put(&self, key: &str, value: Value) -> Result<(), StoreFault> {
        self.0.lock().unwrap().insert(key.to_owned(), value);
        Ok(())
    }
    fn remove(&self, key: &str) -> Result<(), StoreFault> {
        self.0.lock().unwrap().remove(key);
        Ok(())
    }
    fn keys(&self) -> Vec<String> {
        self.0.lock().unwrap().keys().cloned().collect()
    }
    fn update(&self, key: &str, f: &mut dyn FnMut(&mut Option<Value>)) -> Result<(), StoreFault> {
        let mut values = self.0.lock().unwrap();
        let mut value = values.remove(key);
        f(&mut value);
        if let Some(value) = value {
            values.insert(key.to_owned(), value);
        }
        Ok(())
    }
}

#[test]
fn a_verb_the_gate_is_still_deciding_answers_queued_through_its_typed_wrapper_and_sends_nothing() {
    let fake = FakeWorld::new();
    let caller = Caller { who: Hand::Session("session-1".parse().unwrap()), scarf: scarf("lander"), garden: "garden".parse().unwrap() };
    let cx = Cx::new(Arc::new(Deciding), caller, fake.world.clone(), Arc::new(Mem::default()));
    let merged = block_on(pr::merge(&cx, &pr7(), MergeHow::Squash));
    assert!(matches!(merged, Answer::Queued(_)), "a park is not a failure (KI-15): {merged:?}");
    let reported = block_on(pr::report_fix(&cx, &pr7(), FixOutcome::Pushed, "pushed the fix"));
    assert!(matches!(reported, Answer::Queued(_)), "{reported:?}");
    assert!(fake.http.sent().is_empty());
}

// --- The words verdict: the allow's typed words D3 hands the tool ----------------------------

/// The words T12 sets on its allow for a heard `Said`.
fn heard(session: &SessionId, quote: &str) -> Option<Quoted> {
    Some(Quoted { session: session.clone(), quote: quote.to_owned() })
}

#[test]
fn a_reviewer_request_the_gate_allowed_on_the_callers_own_words_goes_out() {
    let garden = garden();
    script_github(&garden.world().http, &[]);
    let cx = garden.wear(&scarf("lander")).unwrap();
    garden.allow("the person asked for this reviewer", Hand::Tend, heard(&session_of(&cx), "ask alice to review it"));
    let answer = block_on(pr::request_review(&cx, &pr7(), &["alice".to_owned()]));
    assert!(!denied(&answer), "{answer:?}");
    assert_eq!(sent_to(&garden.world().http, Method::Post, "/repos/o/r/pulls/7/requested_reviewers"), 1, "{:?}", garden.world().http.sent());
}

#[test]
fn the_cited_part_alone_in_the_allows_reason_never_counts_as_the_words_verdict() {
    let garden = garden();
    script_github(&garden.world().http, &[]);
    let cx = garden.wear(&scarf("lander")).unwrap();
    garden.allow(format!("Brian, in words to {}: “ask alice to review it”", session_of(&cx)), Hand::Tend, None);
    let answer = block_on(pr::request_review(&cx, &pr7(), &["alice".to_owned()]));
    assert!(denied(&answer), "{answer:?}");
    assert!(garden.world().http.sent().is_empty());
}

#[test]
fn a_reviewer_request_under_no_allow_reason_is_denied_with_the_ask_route_and_sends_nothing() {
    let garden = garden();
    script_github(&garden.world().http, &[]);
    let cx = garden.wear(&scarf("lander")).unwrap();
    let answer = block_on(pr::request_review(&cx, &pr7(), &["alice".to_owned()]));
    let refused = refusal(&answer);
    assert_eq!(refused.kind, RefusalKind::Denied, "{answer:?}");
    assert!(refused.why.contains("ask"), "the refusal names the route to ask the person: {}", refused.why);
    assert!(garden.world().http.sent().is_empty());
}

#[test]
fn words_another_session_heard_never_let_this_caller_request_a_reviewer() {
    let garden = garden();
    script_github(&garden.world().http, &[]);
    let cx = garden.wear(&scarf("lander")).unwrap();
    let other = garden.wear(&scarf("lander")).unwrap();
    garden.allow("the person asked for this reviewer", Hand::Tend, heard(&session_of(&other), "ask alice to review it"));
    let answer = block_on(pr::request_review(&cx, &pr7(), &["alice".to_owned()]));
    assert!(denied(&answer), "{answer:?}");
    assert!(garden.world().http.sent().is_empty());
}

#[test]
fn an_allow_reason_that_only_resembles_the_words_verdict_is_denied_and_sends_nothing() {
    let garden = garden();
    script_github(&garden.world().http, &[]);
    let cx = garden.wear(&scarf("lander")).unwrap();
    let me = session_of(&cx);
    for (reason, words) in [
        ("the person asked for this reviewer".to_owned(), None),
        (format!("the reviewer read Brian, in words to {me}, as consent"), None),
        ("the person asked".to_owned(), heard(&me, "")),
    ] {
        garden.allow(reason.clone(), Hand::Tend, words);
        let answer = block_on(pr::request_review(&cx, &pr7(), &["alice".to_owned()]));
        assert!(denied(&answer), "{reason:?} let the request through: {answer:?}");
    }
    assert!(garden.world().http.sent().is_empty());
}

#[test]
fn the_persons_own_press_requests_a_reviewer_without_any_words() {
    let garden = garden();
    script_github(&garden.world().http, &[]);
    let cx = garden.wear_as(&scarf("lander"), Hand::Person).unwrap();
    let answer = block_on(pr::request_review(&cx, &pr7(), &["alice".to_owned()]));
    assert!(!denied(&answer), "{answer:?}");
    assert_eq!(sent_to(&garden.world().http, Method::Post, "/repos/o/r/pulls/7/requested_reviewers"), 1);
}

#[test]
fn the_reviewer_rule_lets_a_session_request_only_the_logins_it_names() {
    let garden = garden();
    script_github(&garden.world().http, &[]);
    garden.choose(setting("github.reviewers"), json!(["alice"]));
    let cx = garden.wear(&scarf("lander")).unwrap();
    let both = block_on(pr::request_review(&cx, &pr7(), &["alice".to_owned(), "mallory".to_owned()]));
    assert!(denied(&both), "{both:?}");
    assert!(garden.world().http.sent().is_empty());
    let named = block_on(pr::request_review(&cx, &pr7(), &["alice".to_owned()]));
    assert!(!denied(&named), "{named:?}");
    assert_eq!(sent_to(&garden.world().http, Method::Post, "/repos/o/r/pulls/7/requested_reviewers"), 1);
}

// --- The hand D3 admits decides the ADR gate --------------------------------------------------

#[test]
fn a_session_merging_an_adr_is_refused_naming_the_adr_gate_and_merges_nothing() {
    let garden = garden();
    script_github(&garden.world().http, &[pr::ADR_LABEL]);
    let cx = garden.wear(&scarf("lander")).unwrap();
    let answer = block_on(pr::merge(&cx, &pr7(), MergeHow::Squash));
    let refused = refusal(&answer);
    assert!(refused.why.contains(pr::Gate::Adr.words()), "{}", refused.why);
    assert_eq!(sent_to(&garden.world().http, Method::Put, "/repos/o/r/pulls/7/merge"), 0);
}

#[test]
fn tend_merging_an_adr_is_refused_too_only_the_persons_hand_passes_it() {
    let garden = garden();
    script_github(&garden.world().http, &[pr::ADR_LABEL]);
    let cx = garden.wear_as(&scarf("lander"), Hand::Tend).unwrap();
    let answer = block_on(pr::merge(&cx, &pr7(), MergeHow::Squash));
    assert!(refusal(&answer).why.contains(pr::Gate::Adr.words()), "{answer:?}");
    assert_eq!(sent_to(&garden.world().http, Method::Put, "/repos/o/r/pulls/7/merge"), 0);
}

#[test]
fn the_person_merges_an_adr_that_meets_every_other_gate() {
    let garden = garden();
    script_github(&garden.world().http, &[pr::ADR_LABEL]);
    let cx = garden.wear_as(&scarf("lander"), Hand::Person).unwrap();
    let answer = block_on(pr::merge(&cx, &pr7(), MergeHow::Squash));
    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_eq!(sent_to(&garden.world().http, Method::Put, "/repos/o/r/pulls/7/merge"), 1);
}

// --- The report verbs: their inputs as D19 lists them, D3's brief check -----------------------

fn input_of(name: &str) -> String {
    let toolset = pr::toolset();
    let found = toolset.tools.iter().find(|t| t.id().as_str() == name).unwrap_or_else(|| panic!("no {name}"));
    found.input().0.to_string()
}

#[test]
fn each_report_verbs_input_offers_only_the_outcomes_its_work_files() {
    let fix = input_of("pr.report_fix");
    for outcome in ["pushed", "ready", "blocked", "question", "nothing", "failed"] {
        assert!(fix.contains(&format!("\"{outcome}\"")), "pr.report_fix does not offer {outcome}: {fix}");
    }
    assert!(!fix.contains("\"reviewed\""), "{fix}");
    let review = input_of("pr.report_review");
    for outcome in ["reviewed", "question", "nothing", "failed"] {
        assert!(review.contains(&format!("\"{outcome}\"")), "pr.report_review does not offer {outcome}: {review}");
    }
    for foreign in ["pushed", "ready", "blocked"] {
        assert!(!review.contains(&format!("\"{foreign}\"")), "pr.report_review offers {foreign}: {review}");
    }
}

#[test]
fn an_outcome_its_work_cannot_file_is_refused_invalid_naming_the_ones_it_takes_and_keeps_nothing() {
    let garden = garden();
    let cx = garden.wear(&scarf("reviewer")).unwrap();
    let answer = block_on(cx.call(&tool("pr.report_review"), json!({ "pr": { "repo": "o/r", "number": 7 }, "outcome": "pushed", "why": "pushed it" })));
    let refused = refusal(&answer);
    assert_eq!(refused.kind, RefusalKind::Invalid, "{answer:?}");
    for taken in ["reviewed", "question", "nothing", "failed"] {
        assert!(refused.why.contains(taken), "the refusal does not name {taken}: {}", refused.why);
    }
    let again = block_on(pr::report_review(&cx, &pr7(), ReviewOutcome::Reviewed, "read it all"));
    assert!(matches!(&again, Answer::Done(done) if !done.fields().contains_key("replaces")), "the refused report kept something: {again:?}");
}

#[test]
fn a_start_whose_brief_asks_for_the_other_works_report_is_refused_before_it_starts() {
    let garden = garden();
    let lead = garden.wear(&scarf("lander")).unwrap();
    let wrong = block_on(lead.start(&scarf("builder"), Brief::new("Fix PR 7, then file what happened with `pr.report_review`.")));
    assert!(matches!(&wrong, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })), "{wrong:?}");
    assert!(garden.record().starts.is_empty());
    let right = block_on(lead.start(&scarf("builder"), Brief::new("Fix PR 7, then file what happened with `pr.report_fix`.")));
    assert!(matches!(right, Answer::Done(_)), "{right:?}");
}

#[test]
fn only_a_session_files_a_report_and_a_hand_that_is_not_one_keeps_nothing() {
    let garden = garden();
    for who in [Hand::Tend, Hand::Person] {
        let cx = garden.wear_as(&scarf("builder"), who.clone()).unwrap();
        let answer = block_on(pr::report_fix(&cx, &pr7(), FixOutcome::Pushed, "pushed"));
        assert!(denied(&answer), "{who:?} filed: {answer:?}");
    }
    let cx = garden.wear(&scarf("builder")).unwrap();
    let first = block_on(pr::report_fix(&cx, &pr7(), FixOutcome::Pushed, "pushed"));
    assert!(matches!(&first, Answer::Done(done) if !done.fields().contains_key("replaces")), "{first:?}");
}

#[test]
fn a_report_on_an_unmanaged_repository_is_denied_and_keeps_nothing() {
    let garden = garden();
    let cx = garden.wear(&scarf("builder")).unwrap();
    let answer = block_on(pr::report_fix(&cx, &elsewhere(), FixOutcome::Pushed, "pushed"));
    assert!(denied(&answer), "{answer:?}");
}

// --- Side by side, as D3 serves calls ---------------------------------------------------------

/// Yields once before it is ready, as a real request does: two calls D3 runs side by side then
/// interleave at every request.
struct YieldOnce(bool);

impl Future for YieldOnce {
    type Output = ();
    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        match self.0 {
            true => Poll::Ready(()),
            false => {
                self.0 = true;
                cx.waker().wake_by_ref();
                Poll::Pending
            }
        }
    }
}

struct Yielding(Arc<FakeHttp>);

impl Http for Yielding {
    fn send(&self, req: HttpRequest) -> BoxFuture<'_, Result<HttpResponse, HttpFault>> {
        async move {
            YieldOnce(false).await;
            self.0.send(req).await
        }
        .boxed()
    }
}

/// D3 as far as concurrency goes: each call runs its tool through `run_tool` over the toolset's one
/// store, with the declared settings, and nothing serialises two calls.
struct SideBySide {
    tools: BTreeMap<ToolId, Arc<dyn Tool>>,
    settings: BTreeMap<SettingId, SettingValue>,
    store: Arc<Mem>,
}

impl SideBySide {
    fn new(chosen: &[(&str, Value)]) -> SideBySide {
        let toolset = pr::toolset();
        let mut settings: BTreeMap<SettingId, SettingValue> =
            toolset.settings.iter().map(|s| (s.id.clone(), SettingValue { chosen: None, default: s.default.clone() })).collect();
        for secret in &toolset.secrets {
            settings.insert(secret.id.clone(), SettingValue { chosen: None, default: Value::Null });
        }
        for (id, value) in chosen {
            settings.entry(setting(id)).and_modify(|s| s.chosen = Some(value.clone()));
        }
        let tools = toolset.tools.into_iter().map(|tool| (tool.id(), tool)).collect();
        SideBySide { tools, settings, store: Arc::new(Mem::default()) }
    }
}

impl tend_sdk::Host for SideBySide {
    fn call<'a>(&'a self, cx: &'a Cx, tool: &'a ToolId, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let Some(found) = self.tools.get(tool) else { return not_here().await };
            let (run, _open) = cx.for_run(self.store.clone());
            run_tool(found.as_ref(), &run, input).await
        }
        .boxed()
    }
    fn hand_off<'a>(&'a self, _: &'a Cx, _: GardenId, _: RoleName, _: Work) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn end<'a>(&'a self, _: &'a Cx, _: &'a SessionId, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn told<'a>(&'a self, _: &'a SessionId) -> BoxFuture<'a, Result<Told, Refusal>> {
        ready(Err(Refusal { kind: RefusalKind::Denied, why: "not in this host".to_owned() })).boxed()
    }
    fn start<'a>(&'a self, _: &'a Cx, _: &'a ScarfId, _: Brief, _: Option<&'a str>) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn ask<'a>(&'a self, _: &'a Cx, _: Ask) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn withdraw<'a>(&'a self, _: &'a Cx, _: &'a AskId, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn mail<'a>(&'a self, _: &'a Cx, _: SessionId, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn draw<'a>(&'a self, _: &'a Cx, _: RegionId, _: View) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn monitor<'a>(&'a self, _: &'a Cx, _: MonitorSpec) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn unmonitor<'a>(&'a self, _: &'a Cx, _: &'a tend_sdk::MonitorId) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn monitors(&self, _: &Cx) -> Vec<(tend_sdk::MonitorId, MonitorSpec)> {
        Vec::new()
    }
    fn push<'a>(&'a self, _: &'a Cx, _: Push) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn squash<'a>(&'a self, _: &'a Cx, _: Branch, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn verdict<'a>(&'a self, _: &'a Cx, _: &'a CheckId, _: Settle) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn step<'a>(&'a self, _: &'a Cx, _: &'a str, work: BoxFuture<'a, ()>) -> BoxFuture<'a, ()> {
        work
    }
    fn setting(&self, _: &Cx, id: &SettingId) -> Option<SettingValue> {
        self.settings.get(id).cloned()
    }
    fn roster(&self) -> Arc<Roster> {
        Arc::default()
    }
}

/// A session's `Cx` on the side-by-side host, over a world whose requests yield once.
fn side_by_side(host: &Arc<SideBySide>, session: &str, fake: &FakeWorld) -> Cx {
    let mut world = fake.world.clone();
    world.http = Arc::new(Yielding(fake.http.clone()));
    let caller = Caller { who: Hand::Session(session.parse().unwrap()), scarf: scarf("lander"), garden: "garden".parse().unwrap() };
    Cx::new(host.clone(), caller, world, Arc::new(Mem::default()))
}

fn managed() -> Vec<(&'static str, Value)> {
    vec![("github.token", json!("t0ken")), ("github.repositories", json!(["o/r"]))]
}

#[test]
fn one_callers_progress_lines_one_after_the_other_keep_one_comment_edited_in_place() {
    let fake = FakeWorld::new();
    script_github(&fake.http, &[]);
    let host = Arc::new(SideBySide::new(&managed()));
    let cx = side_by_side(&host, "session-1", &fake);
    let first = block_on(pr::progress(&cx, &pr7(), "rebased on main"));
    let second = block_on(pr::progress(&cx, &pr7(), "pushed the fix"));
    assert!(matches!(first, Answer::Done(_)) && matches!(second, Answer::Done(_)), "{first:?} / {second:?}");
    assert_eq!(sent_to(&fake.http, Method::Post, "/repos/o/r/issues/7/comments"), 1, "{:?}", fake.http.sent());
}

#[test]
fn one_callers_progress_lines_side_by_side_keep_one_comment_edited_in_place() {
    let fake = FakeWorld::new();
    script_github(&fake.http, &[]);
    let host = Arc::new(SideBySide::new(&managed()));
    let cx = side_by_side(&host, "session-1", &fake);
    let (first, second) = block_on(join(pr::progress(&cx, &pr7(), "rebased on main"), pr::progress(&cx, &pr7(), "pushed the fix")));
    assert!(!matches!(first, Answer::Refused(_)) || !matches!(second, Answer::Refused(_)), "{first:?} / {second:?}");
    assert_eq!(
        sent_to(&fake.http, Method::Post, "/repos/o/r/issues/7/comments"),
        1,
        "two progress lines D3 ran side by side opened two comments: {:?}",
        fake.http.sent()
    );
}

#[test]
fn two_sessions_claiming_one_pr_side_by_side_leave_exactly_one_holder() {
    let fake = FakeWorld::new();
    script_github(&fake.http, &[]);
    let host = Arc::new(SideBySide::new(&managed()));
    let a = side_by_side(&host, "session-1", &fake);
    let b = side_by_side(&host, "session-2", &fake);
    let (first, second) = block_on(join(pr::claim(&a, &pr7(), false), pr::claim(&b, &pr7(), false)));
    let held = [&first, &second].iter().filter(|answer| matches!(answer, Answer::Done(_))).count();
    assert_eq!(held, 1, "{first:?} / {second:?}");
    let loser = if matches!(first, Answer::Done(_)) { &second } else { &first };
    assert!(denied(loser), "{loser:?}");
}

#[test]
fn one_callers_two_reports_side_by_side_keep_one_report_the_later_replacing_the_earlier() {
    let fake = FakeWorld::new();
    let host = Arc::new(SideBySide::new(&managed()));
    let cx = side_by_side(&host, "session-1", &fake);
    let (first, second) =
        block_on(join(pr::report_fix(&cx, &pr7(), FixOutcome::Pushed, "pushed"), pr::report_fix(&cx, &pr7(), FixOutcome::Ready, "ready to land")));
    let replaced = [&first, &second].iter().filter(|answer| matches!(answer, Answer::Done(done) if done.fields().contains_key("replaces"))).count();
    assert!(matches!(first, Answer::Done(_)) && matches!(second, Answer::Done(_)), "{first:?} / {second:?}");
    assert_eq!(replaced, 1, "{first:?} / {second:?}");
}

// --- Step 2 recheck: the typed allow D3 hands on, and progress lines side by side -------------

#[test]
fn the_persons_allow_once_of_a_refused_request_lets_the_sessions_retry_go_out_without_words() {
    let garden = garden();
    script_github(&garden.world().http, &[]);
    let cx = garden.wear(&scarf("lander")).unwrap();
    garden.allow("allowed once", Hand::Person, None);
    let answer = block_on(pr::request_review(&cx, &pr7(), &["alice".to_owned()]));
    assert!(!denied(&answer), "the person's allow-once is their choice, yet the retry was refused: {answer:?}");
    assert_eq!(sent_to(&garden.world().http, Method::Post, "/repos/o/r/pulls/7/requested_reviewers"), 1);
}

#[test]
fn a_request_on_the_callers_own_words_answers_with_the_words_it_rests_on() {
    let garden = garden();
    script_github(&garden.world().http, &[]);
    let cx = garden.wear(&scarf("lander")).unwrap();
    garden.allow("the person asked for this reviewer", Hand::Tend, heard(&session_of(&cx), "ask alice to review it"));
    let answer = block_on(pr::request_review(&cx, &pr7(), &["alice".to_owned()]));
    let Answer::Done(done) = &answer else { panic!("expected the request to go out: {answer:?}") };
    let recorded = Value::Object(done.fields().clone()).to_string();
    assert!(recorded.contains("ask alice to review it"), "the request does not record its source: {recorded}");
}

#[test]
fn words_heard_with_another_sessions_id_never_count_even_when_the_reason_names_the_caller() {
    let garden = garden();
    script_github(&garden.world().http, &[]);
    let cx = garden.wear(&scarf("lander")).unwrap();
    let other = garden.wear(&scarf("lander")).unwrap();
    let reason = format!("Brian, in words to {}: “ask alice to review it”", session_of(&cx));
    garden.allow(reason, Hand::Tend, heard(&session_of(&other), "ask alice to review it"));
    let answer = block_on(pr::request_review(&cx, &pr7(), &["alice".to_owned()]));
    assert!(denied(&answer), "{answer:?}");
    assert!(garden.world().http.sent().is_empty());
}

fn comment_writes(http: &FakeHttp) -> Vec<String> {
    http.sent()
        .iter()
        .filter(|req| {
            let url = req.url.split('?').next().unwrap_or_default();
            (req.method == Method::Post && url.ends_with("/repos/o/r/issues/7/comments"))
                || (req.method == Method::Patch && url.ends_with("/repos/o/r/issues/comments/99"))
        })
        .map(|req| String::from_utf8_lossy(&req.body).into_owned())
        .collect()
}

#[test]
fn one_callers_progress_lines_side_by_side_both_reach_the_one_comment() {
    let fake = FakeWorld::new();
    script_github(&fake.http, &[]);
    let host = Arc::new(SideBySide::new(&managed()));
    let cx = side_by_side(&host, "session-1", &fake);
    let (first, second) = block_on(join(pr::progress(&cx, &pr7(), "rebased on main"), pr::progress(&cx, &pr7(), "pushed the fix")));
    assert!(!matches!(first, Answer::Refused(_)) && !matches!(second, Answer::Refused(_)), "{first:?} / {second:?}");
    let writes = comment_writes(&fake.http);
    let last = writes.last().expect("no progress comment was written");
    assert!(last.contains("rebased on main") && last.contains("pushed the fix"), "a line D3 ran side by side was lost: {writes:?}");
}

#[test]
fn two_sessions_progress_lines_side_by_side_each_keep_their_own_comment() {
    let fake = FakeWorld::new();
    script_github(&fake.http, &[]);
    fake.http.respond(Method::Post, format!("{REST}/repos/o/r/issues/7/comments"), Ok(ok(201, json!({ "id": 98, "body": "" }))));
    let host = Arc::new(SideBySide::new(&managed()));
    let a = side_by_side(&host, "session-1", &fake);
    let b = side_by_side(&host, "session-2", &fake);
    let (first, second) = block_on(join(pr::progress(&a, &pr7(), "rebased on main"), pr::progress(&b, &pr7(), "pushed the fix")));
    assert!(!matches!(first, Answer::Refused(_)) && !matches!(second, Answer::Refused(_)), "{first:?} / {second:?}");
    assert_eq!(sent_to(&fake.http, Method::Post, "/repos/o/r/issues/7/comments"), 2, "{:?}", fake.http.sent());
    let writes = comment_writes(&fake.http);
    assert!(
        writes.iter().all(|body| !(body.contains("rebased on main") && body.contains("pushed the fix"))),
        "one session's line reached another's comment: {writes:?}"
    );
}
