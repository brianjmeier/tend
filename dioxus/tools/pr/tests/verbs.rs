#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::collections::BTreeSet;

use common::{
    GRAPHQL, REST, agent, answer, body, dismiss, done, facts, garden, graphql_ok, ok, person, person_author, pr_ref, refused, review, shows, thread, writes,
};
use futures::executor::block_on;
use github::{Ci, ReviewState};
use pr::{BODY_AT_MOST, Edit, FindQuery, FixOutcome, MergeHow, PrRef, Standing, Verdict};
use serde_json::{Value, json};
use tend_sdk::world::{HttpResponse, Method};
use tend_sdk::{Hand, Quoted, RefusalKind, SessionId, SettingId};

fn approved() -> github::PrFacts {
    let mut f = facts();
    f.reviews.push(review("R1", person_author("ana"), ReviewState::Approved));
    f
}

#[test]
fn every_verb_lists_an_input_that_takes_what_its_wrapper_sends() {
    let toolset = pr::toolset();
    for (verb, sample) in every_verb(&pr_ref()) {
        let tool = toolset.tools.iter().find(|tool| tool.id().as_str() == verb).unwrap();
        let schema = tool.input().0;
        assert!(schema["description"].as_str().is_some_and(|text| !text.is_empty()), "{verb}");
        let properties = schema["properties"].as_object().unwrap_or_else(|| panic!("{verb} lists no properties"));
        for field in sample.as_object().unwrap().keys() {
            assert!(properties.contains_key(field), "{verb} does not list {field}");
        }
        for required in schema["required"].as_array().unwrap() {
            assert!(sample.get(required.as_str().unwrap()).is_some(), "{verb} requires {required}, which its wrapper does not send");
        }
        if !["pr.find", "pr.place", "pr.placed"].contains(&verb) {
            assert_eq!(properties["pr"]["required"], json!(["repo", "number"]), "{verb}");
        }
    }
}

#[test]
fn a_verb_without_the_token_is_refused_as_invalid() {
    let garden = garden();
    garden.choose(SettingId::parse("github.token").unwrap(), Value::Null);

    assert_eq!(refused(block_on(pr::view(&agent(&garden), &pr_ref()))).kind, RefusalKind::Invalid);
}

#[test]
fn claims_on_two_prs_are_held_apart() {
    let garden = garden();
    let other = PrRef { repo: "o/r".to_owned(), number: 8 };

    done(block_on(pr::claim(&agent(&garden), &pr_ref(), false)));
    done(block_on(pr::claim(&agent(&garden), &other, false)));
}

#[test]
fn an_edit_of_the_title_alone_patches_the_pr_and_reads_nothing() {
    let garden = garden();
    let world = garden.world();
    answer(world, Method::Patch, &format!("{REST}/pulls/7"), ok(json!({})));

    done(block_on(pr::edit(&agent(&garden), &pr_ref(), &Edit { title: Some("Better".to_owned()), ..Edit::default() })));

    assert_eq!(world.http.sent().len(), 1);
    assert_eq!(body(&writes(world)[0]), json!({ "title": "Better" }));
}

// traces: T3 keep "A posted pr.review deletes its caller's progress comment and forgets it"
#[test]
fn a_posted_review_deletes_its_callers_progress_comment_and_the_next_line_opens_a_new_one() {
    let garden = garden();
    let world = garden.world();
    let cx = agent(&garden);
    answer(world, Method::Post, &format!("{REST}/issues/7/comments"), ok(json!({ "id": 41 })));
    answer(world, Method::Post, &format!("{REST}/pulls/7/reviews"), ok(json!({})));
    answer(world, Method::Delete, &format!("{REST}/issues/comments/41"), ok(json!({})));
    done(block_on(pr::progress(&cx, &pr_ref(), "reading the diff")));

    done(block_on(pr::review(&cx, &pr_ref(), Verdict::Comment, "looks fine")));

    let sent: Vec<(Method, String)> = writes(world).into_iter().map(|sent| (sent.method, sent.url)).collect();
    assert_eq!(sent.last(), Some(&(Method::Delete, format!("{REST}/issues/comments/41"))), "{sent:?}");
    answer(world, Method::Post, &format!("{REST}/issues/7/comments"), ok(json!({ "id": 42 })));
    done(block_on(pr::progress(&cx, &pr_ref(), "next round")));
    assert_eq!(writes(world).last().map(|sent| sent.method), Some(Method::Post), "a deleted comment was edited");
}

/// Every verb with an input naming `pr`.
fn every_verb(pr: &PrRef) -> Vec<(&'static str, Value)> {
    vec![
        ("pr.find", json!({ "repo": pr.repo })),
        ("pr.view", json!({ "pr": pr })),
        ("pr.diff", json!({ "pr": pr, "page": 1 })),
        ("pr.logs", json!({ "pr": pr, "check": "test" })),
        ("pr.edit", json!({ "pr": pr, "change": { "title": "t" } })),
        ("pr.reply", json!({ "pr": pr, "thread": null, "body": "b", "resolve": false })),
        ("pr.review", json!({ "pr": pr, "verdict": "comment", "body": "b" })),
        ("pr.merge", json!({ "pr": pr, "how": "squash" })),
        ("pr.auto_merge", json!({ "pr": pr, "on": true })),
        ("pr.close", json!({ "pr": pr })),
        ("pr.request_review", json!({ "pr": pr, "reviewers": ["ana"] })),
        ("pr.dismiss", json!({ "pr": pr, "reviews": ["R1"], "why": "w" })),
        ("pr.attach", json!({ "pr": pr, "name": "n", "text": "t" })),
        ("pr.claim", json!({ "pr": pr, "release": false })),
        ("pr.progress", json!({ "pr": pr, "line": "l" })),
        ("pr.owes", json!({ "pr": pr })),
        ("pr.gates", json!({ "pr": pr })),
        ("pr.report_fix", json!({ "pr": pr, "outcome": "pushed", "why": "w" })),
        ("pr.report_review", json!({ "pr": pr, "outcome": "reviewed", "why": "w" })),
        ("pr.report_judgment", json!({ "pr": pr, "outcome": "answered", "why": "w" })),
        ("pr.merge_rules", json!({ "pr": pr, "rules": ["preview"] })),
        ("pr.rule_met", json!({ "pr": pr, "rule": "preview", "link": "https://github.com/o/r/pull/7#issuecomment-1" })),
        ("pr.keep_rules", json!({ "pr": pr })),
        ("pr.place", json!({ "repo": pr.repo, "garden": "garden", "read": [pr.number], "skipped": [] })),
        ("pr.placed", json!({ "repo": pr.repo })),
        ("pr.set_gate", json!({ "pr": pr, "name": "attack", "until": { "check": "attack-round" } })),
        ("pr.lift_gate", json!({ "pr": pr, "name": "attack" })),
        ("pr.resolve_bot", json!({ "pr": pr })),
    ]
}

// traces: T3 not "KI-5 (UPK-64): a verb that forgot scoping"
#[test]
fn every_verb_refuses_a_repository_the_person_does_not_manage_and_sends_nothing() {
    let garden = garden();
    let cx = person(&garden);
    let foreign = PrRef { repo: "evil/r".to_owned(), number: 7 };
    let verbs = every_verb(&foreign);
    assert_eq!(verbs.iter().map(|(verb, _)| *verb).collect::<Vec<_>>(), pr::VERBS.to_vec(), "every verb is tried");

    for (verb, input) in verbs {
        let refusal = refused(block_on(cx.call(&verb.parse().unwrap(), input)));
        assert_eq!(refusal.kind, RefusalKind::Denied, "{verb}: {refusal:?}");
        assert!(refusal.why.contains("evil/r"), "{verb}: {}", refusal.why);
    }
    assert!(garden.world().http.sent().is_empty());
}

// traces: T3 not "leases, the lease book, the lock keeper (KI-16 lease parts)"
#[test]
fn the_toolset_is_githubs_read_and_the_pr_verbs_alone() {
    let ids: BTreeSet<String> = pr::toolset().tools.iter().map(|tool| tool.id().to_string()).collect();
    let mut expected: BTreeSet<String> = pr::VERBS.iter().map(|verb| (*verb).to_owned()).collect();
    expected.insert("github.pulls".to_owned());

    assert_eq!(ids, expected);
}

// traces: T3 not "KI-18: rulings hard-coded instead of declared"
#[test]
fn the_pr_rulings_are_declared_settings_with_their_defaults() {
    let declared: Vec<(String, Value)> = pr::toolset().settings.iter().map(|s| (s.id.to_string(), s.default.clone())).collect();

    assert_eq!(
        declared,
        vec![
            ("github.repositories".to_owned(), json!([])),
            ("github.review_bots".to_owned(), json!(["coderabbitai"])),
            ("github.trunk".to_owned(), json!("main")),
            ("github.reviewers".to_owned(), json!([])),
            ("github.bot_nudge".to_owned(), json!("@coderabbitai resolve")),
        ]
    );
}

#[test]
fn the_rulings_the_person_chooses_are_the_ones_the_gates_read() {
    let garden = garden();
    garden.choose(SettingId::parse("github.trunk").unwrap(), json!("develop"));
    let cx = agent(&garden);
    shows(garden.world(), &approved());

    let gates = done(block_on(pr::gated(&cx, &pr_ref())));

    assert_eq!(gates.fields()["gates"]["ready"], json!(["stacked"]));
}

#[test]
fn a_merge_on_tends_own_approval_and_its_own_dismissal_of_a_change_request_is_refused_and_sends_nothing() {
    let garden = garden();
    let world = garden.world();
    let mut f = facts();
    f.reviews.push(review("R1", person_author("Tend-Agent"), ReviewState::Approved));
    dismiss(&mut f, review("R2", person_author("kim"), ReviewState::ChangesRequested), Some(person_author(common::TEND)));
    dismiss(&mut f, review("R3", person_author("lee"), ReviewState::Approved), Some(person_author("brian")));
    dismiss(&mut f, review("R4", person_author("max"), ReviewState::ChangesRequested), Some(person_author("brian")));
    shows(world, &f);
    let gates = done(block_on(pr::gated(&agent(&garden), &pr_ref())));
    shows(world, &f);

    let refusal = refused(block_on(pr::merge(&agent(&garden), &pr_ref(), MergeHow::Squash)));

    assert_eq!(gates.fields()["gates"]["land"], json!(["approval", "changesRequested"]));
    assert!(refusal.why.contains("no approval") && refusal.why.contains("changes are requested"), "{}", refusal.why);
    assert!(writes(world).is_empty());
}

#[test]
fn a_change_request_a_person_dismissed_on_github_no_longer_blocks_the_land() {
    let garden = garden();
    let mut f = approved();
    dismiss(&mut f, review("R2", person_author("kim"), ReviewState::ChangesRequested), Some(person_author("brian")));
    shows(garden.world(), &f);

    let gates = done(block_on(pr::gated(&agent(&garden), &pr_ref())));

    assert_eq!(gates.fields()["gates"]["land"], json!([]));
}

// traces: T2 keep "A PR's reviews and dismissals are read whole or not trusted"
#[test]
fn a_merge_of_a_pr_whose_reviews_github_cut_short_is_refused_and_sends_nothing() {
    let garden = garden();
    let world = garden.world();
    let mut f = approved();
    f.whole = false;
    shows(world, &f);

    let refusal = refused(block_on(pr::merge(&agent(&garden), &pr_ref(), MergeHow::Squash)));

    assert!(refusal.why.contains("not read whole"), "{}", refusal.why);
    assert!(writes(world).is_empty());
}

#[test]
fn a_verbs_github_read_is_charged_to_the_one_budget_githubs_read_rests_on() {
    let garden = garden();
    let cx = agent(&garden);
    let limited = HttpResponse { status: 429, headers: vec![("retry-after".to_owned(), "600".to_owned())], body: Default::default() };
    answer(garden.world(), Method::Post, GRAPHQL, limited);
    block_on(github::pulls(&cx, github::PullsQuery { owner: "o".to_owned(), repo: "r".to_owned() })).unwrap_err();

    let refusal = refused(block_on(pr::view(&cx, &pr_ref())));

    assert!(refusal.why.contains("resting"), "{}", refusal.why);
    assert_eq!(garden.world().http.sent().len(), 1, "the view sends nothing while the budget rests");
}

#[test]
fn view_answers_the_prs_facts() {
    let garden = garden();
    shows(garden.world(), &approved());

    let view = done(block_on(pr::view(&agent(&garden), &pr_ref())));

    assert_eq!(view.fields()["pr"]["reviews"][0]["id"], "R1");
}

#[test]
fn find_lists_a_managed_repositorys_prs() {
    let garden = garden();
    answer(garden.world(), Method::Post, GRAPHQL, ok(json!({ "data": { "repository": { "pullRequests": { "nodes": [{ "number": 7 }] } } } })));

    let found = done(block_on(pr::find(&agent(&garden), &FindQuery { repo: "o/r".to_owned(), ..FindQuery::default() })));

    assert_eq!(found.fields()["prs"], json!([{ "number": 7 }]));
    assert_eq!(body(&garden.world().http.sent()[0])["variables"]["states"], json!(["OPEN"]));
}

// traces: T3 test "resolve, reply, dismiss and every other write that takes a GitHub node id check each id against the named PR's threads, reviews or comments in its managed repository, and refuse a foreign id per item, touching nothing outside the PR"
#[test]
fn a_dismiss_refuses_a_foreign_review_id_per_item_and_dismisses_the_prs_own() {
    let garden = garden();
    let world = garden.world();
    shows(world, &approved());
    answer(world, Method::Post, GRAPHQL, graphql_ok());

    let items = done(block_on(pr::dismiss(&agent(&garden), &pr_ref(), &["R1".to_owned(), "R_other_pr".to_owned()], "stale")));

    assert_eq!(items.fields()["items"][0], json!({ "review": "R1", "dismissed": true }));
    assert!(items.fields()["items"][1]["refused"].as_str().unwrap().contains("not one of #7's reviews"));
    let sent = writes(world);
    assert_eq!(sent.len(), 1);
    assert_eq!(body(&sent[0])["variables"]["review"], "R1");
}

// traces: T3 test "resolve, reply, dismiss and every other write that takes a GitHub node id check each id against the named PR's threads"
#[test]
fn a_reply_or_resolve_on_a_thread_of_another_pr_is_refused_and_sends_nothing() {
    let garden = garden();
    let world = garden.world();
    let mut f = facts();
    f.threads.push(thread("T1", person_author("ana")));
    shows(world, &f);

    let refusal = refused(block_on(pr::reply(&agent(&garden), &pr_ref(), Some("T_other_pr"), "done", true)));

    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert!(writes(world).is_empty());
}

#[test]
fn a_reply_on_the_prs_own_thread_replies_and_resolves_it() {
    let garden = garden();
    let world = garden.world();
    let mut f = facts();
    f.threads.push(thread("T1", person_author("ana")));
    shows(world, &f);
    answer(world, Method::Post, GRAPHQL, graphql_ok());
    answer(world, Method::Post, GRAPHQL, graphql_ok());

    let replied = done(block_on(pr::reply(&agent(&garden), &pr_ref(), Some("T1"), "fixed in a1b2", true)));

    assert_eq!(replied.fields()["resolved"], true);
    let sent = writes(world);
    assert_eq!((body(&sent[0])["variables"]["thread"].clone(), body(&sent[1])["variables"]["thread"].clone()), (json!("T1"), json!("T1")));
}

// traces: T3 test "Text clipped to a limit cuts at a char boundary: a finding with an emoji across the cut posts whole (UPK-192)"
#[test]
fn a_review_whose_emoji_falls_across_the_cut_posts_whole() {
    let garden = garden();
    let world = garden.world();
    answer(world, Method::Post, &format!("{REST}/pulls/7/reviews"), ok(json!({ "id": 1 })));
    let finding = format!("{}🦀🦀 and more", "a".repeat(BODY_AT_MOST - 1));

    done(block_on(pr::review(&agent(&garden), &pr_ref(), Verdict::RequestChanges, &finding)));

    let posted = body(&writes(world)[0])["body"].as_str().unwrap().to_owned();
    assert!(posted.starts_with(&format!("{}🦀\n", "a".repeat(BODY_AT_MOST - 1))), "the emoji at the cut posts whole");
    assert!(posted.contains("(10 more characters cut)\n\nBye for now"), "{}", &posted[posted.len() - 80..]);
}

#[test]
fn clip_and_tail_keep_short_text_whole_and_cut_long_text_on_a_character() {
    assert_eq!(pr::clip("héllo", 5), "héllo");
    assert_eq!(pr::clip("héllo", 2), "hé\n\n… (3 more characters cut)");
    assert_eq!(pr::tail("héllo", 5), "héllo");
    assert_eq!(pr::tail("héllo", 2), "… (3 earlier characters cut)\nlo");
}

// traces: T3 test "A request review carrying the words verdict requests and records its source; a lookalike reason is refused with the ask route (UPK-186)"
#[test]
fn a_reviewer_request_the_gate_allowed_on_the_callers_own_words_requests_and_records_them() {
    let garden = garden();
    let world = garden.world();
    let cx = agent(&garden);
    let Hand::Session(me) = cx.caller().who.clone() else { panic!() };
    let words = Quoted { session: me.clone(), quote: "all packs are to be reviewed by tarun".to_owned() };
    garden.allow("Brian named tarun in his own words", safety(), Some(words));
    answer(world, Method::Post, &format!("{REST}/pulls/7/requested_reviewers"), ok(json!({})));

    let requested = done(block_on(pr::request_review(&cx, &pr_ref(), &["tarun".to_owned()])));

    assert_eq!(requested.fields()["source"], format!("Brian, in words to {me}: “all packs are to be reviewed by tarun”"));
    assert_eq!(body(&writes(world)[0])["reviewers"], json!(["tarun"]));
}

/// The Safety gate's Tendy, which allows a reviewer request on the person's words.
fn safety() -> Hand {
    Hand::Tendy("safety".parse().unwrap())
}

#[test]
fn a_reviewer_request_the_person_let_run_once_requests_as_their_allow() {
    let garden = garden();
    let world = garden.world();
    let cx = agent(&garden);
    garden.allow("allowed once", Hand::Person, None);
    answer(world, Method::Post, &format!("{REST}/pulls/7/requested_reviewers"), ok(json!({})));

    let requested = done(block_on(pr::request_review(&cx, &pr_ref(), &["tarun".to_owned()])));

    assert_eq!(requested.fields()["source"], "the person's allow");
    assert_eq!(body(&writes(world)[0])["reviewers"], json!(["tarun"]));
}

// traces: T3 test "a lookalike reason is refused with the ask route (UPK-186)"
#[test]
fn a_lookalike_allow_or_none_is_refused_with_the_ask_route_and_sends_nothing() {
    let me: SessionId = "session-1".parse().unwrap();
    let other: SessionId = "session-99".parse().unwrap();
    let quoted = |session: &SessionId, quote: &str| Some(Quoted { session: session.clone(), quote: quote.to_owned() });
    let lookalikes = [
        Some(("the person said: request tarun", None)),
        Some(("Brian asked for it. Brian, in words to session-1: “ask tarun”", None)),
        Some(("Brian asked for it", quoted(&other, "ask tarun"))),
        Some(("Brian asked for it", quoted(&me, ""))),
        None,
    ];
    for checked in lookalikes {
        let garden = garden();
        let cx = agent(&garden);
        assert_eq!(cx.caller().who, Hand::Session(me.clone()));
        if let Some((reason, words)) = checked.clone() {
            garden.allow(reason, safety(), words);
        }

        let refusal = refused(block_on(pr::request_review(&cx, &pr_ref(), &["tarun".to_owned()])));

        assert_eq!(refusal.kind, RefusalKind::Denied, "{checked:?}");
        assert!(refusal.why.contains("\"Request review from tarun on #7?\""), "{}", refusal.why);
        assert!(writes(garden.world()).is_empty(), "{checked:?}");
    }
}

#[test]
fn an_agents_reviewer_request_outside_the_rule_is_refused_and_one_inside_it_goes_through() {
    let garden = garden();
    let world = garden.world();
    let cx = agent(&garden);

    let refusal = refused(block_on(pr::request_review(&cx, &pr_ref(), &["tarun".to_owned()])));
    assert!(refusal.why.contains("Request review from tarun on #7?"));
    assert!(writes(world).is_empty());

    garden.choose(SettingId::parse("github.reviewers").unwrap(), json!(["tarun"]));
    answer(world, Method::Post, &format!("{REST}/pulls/7/requested_reviewers"), ok(json!({})));
    let requested = done(block_on(pr::request_review(&cx, &pr_ref(), &["tarun".to_owned()])));

    assert_eq!(requested.fields()["source"], "the person's reviewer rule");
    assert_eq!(body(&writes(world)[0])["reviewers"], json!(["tarun"]));
}

#[test]
fn a_merge_is_refused_naming_each_unmet_gate_and_sends_nothing() {
    let garden = garden();
    let world = garden.world();
    let mut f = facts();
    f.ci = Some(Ci::Red);
    shows(world, &f);

    let refusal = refused(block_on(pr::merge(&agent(&garden), &pr_ref(), MergeHow::Squash)));

    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert!(refusal.why.contains("no approval") && refusal.why.contains("CI is not green"), "{}", refusal.why);
    assert!(writes(world).is_empty());
}

#[test]
fn a_pr_that_may_land_merges_at_the_head_tend_read() {
    let garden = garden();
    let world = garden.world();
    shows(world, &approved());
    answer(world, Method::Put, &format!("{REST}/pulls/7/merge"), ok(json!({ "merged": true })));

    done(block_on(pr::merge(&agent(&garden), &pr_ref(), MergeHow::Squash)));

    assert_eq!(body(&writes(world)[0]), json!({ "merge_method": "squash", "sha": common::HEAD }));
}

#[test]
fn only_the_person_merges_an_adr() {
    let garden = garden();
    let world = garden.world();
    let mut adr = approved();
    adr.labels.push(pr::ADR_LABEL.to_owned());
    shows(world, &adr);
    shows(world, &adr);
    answer(world, Method::Put, &format!("{REST}/pulls/7/merge"), ok(json!({ "merged": true })));

    let refusal = refused(block_on(pr::merge(&agent(&garden), &pr_ref(), MergeHow::Squash)));
    assert!(refusal.why.contains("adr"), "{}", refusal.why);

    done(block_on(pr::merge(&person(&garden), &pr_ref(), MergeHow::Squash)));
    assert_eq!(writes(world).len(), 1);
}

#[test]
fn a_stacked_draft_stays_a_draft() {
    let garden = garden();
    let world = garden.world();
    let mut stacked = approved();
    stacked.draft = true;
    stacked.base_ref = "brian/pr-6".to_owned();
    shows(world, &stacked);

    let refusal = refused(block_on(pr::edit(&person(&garden), &pr_ref(), &Edit { ready: Some(true), ..Edit::default() })));

    assert!(refusal.why.contains("stacked"), "{}", refusal.why);
    assert!(writes(world).is_empty());
}

#[test]
fn a_draft_on_the_trunk_with_green_ci_is_marked_ready() {
    let garden = garden();
    let world = garden.world();
    let mut draft = facts();
    draft.draft = true;
    shows(world, &draft);
    answer(world, Method::Post, GRAPHQL, graphql_ok());

    done(block_on(pr::edit(&agent(&garden), &pr_ref(), &Edit { ready: Some(true), ..Edit::default() })));

    let sent = writes(world);
    assert!(body(&sent[0])["query"].as_str().unwrap().contains("markPullRequestReadyForReview"));
    assert_eq!(body(&sent[0])["variables"]["id"], "PR_node7");
}

#[test]
fn a_claim_is_its_holders_until_they_or_the_person_let_go() {
    let garden = garden();
    let (first, second) = (agent(&garden), agent(&garden));

    done(block_on(pr::claim(&first, &pr_ref(), false)));
    done(block_on(pr::claim(&first, &pr_ref(), false)));
    let refusal = refused(block_on(pr::claim(&second, &pr_ref(), false)));
    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert!(refusal.why.contains("claimed by session"), "{}", refusal.why);
    refused(block_on(pr::claim(&second, &pr_ref(), true)));

    done(block_on(pr::claim(&person(&garden), &pr_ref(), true)));
    done(block_on(pr::claim(&second, &pr_ref(), false)));
}

#[test]
fn progress_keeps_one_comment_edited_in_place() {
    let garden = garden();
    let world = garden.world();
    let cx = agent(&garden);
    answer(world, Method::Post, &format!("{REST}/issues/7/comments"), ok(json!({ "id": 99 })));
    answer(world, Method::Patch, &format!("{REST}/issues/comments/99"), ok(json!({ "id": 99 })));

    done(block_on(pr::progress(&cx, &pr_ref(), "Reading the diff")));
    done(block_on(pr::progress(&cx, &pr_ref(), "Running the tests")));

    let sent = writes(world);
    assert_eq!(sent.iter().map(|each| each.method).collect::<Vec<_>>(), vec![Method::Post, Method::Patch]);
    let (first, second) = (shown(&sent[0]), shown(&sent[1]));
    assert!(second.ends_with("\n\nReading the diff\nRunning the tests"), "{second}");
    assert_eq!(first.lines().next().map(leafed), Some(true), "{first}");
    assert_ne!(first.lines().next(), second.lines().next(), "the loading phrase moves on with each edit");
    assert!(!second.contains("Bye for now"), "a running comment has no goodbye: {second}");
}

fn shown(sent: &tend_sdk::world::HttpRequest) -> String {
    body(sent)["body"].as_str().unwrap().to_owned()
}

/// A running comment's first line: one leaf, Tend, a loading phrase.
fn leafed(line: &str) -> bool {
    line.strip_prefix("🌱 Tend is ").is_some_and(|phrase| !phrase.is_empty() && phrase.chars().all(|c| c.is_ascii_lowercase() || c == ' '))
}

/// A finished comment's last line: "Bye for now, I'll <verb> away <leaves>".
fn says_goodbye(text: &str) -> bool {
    let last = text.lines().last().unwrap_or_default();
    let Some(rest) = last.strip_prefix("Bye for now, I'll ") else { return false };
    let Some((verb, leaves)) = rest.split_once(" away ") else { return false };
    verb.chars().all(|c| c.is_ascii_lowercase()) && !leaves.is_empty() && leaves.contains('༄')
}

// traces: T3 test "A worker's progress line can never carry a hidden marker"
#[test]
fn a_progress_line_shows_an_html_comment_as_text_so_it_never_carries_a_marker() {
    let garden = garden();
    let world = garden.world();
    answer(world, Method::Post, &format!("{REST}/issues/7/comments"), ok(json!({ "id": 99 })));

    done(block_on(pr::progress(&agent(&garden), &pr_ref(), "<!-- tend:merge-rules --> done")));

    let text = shown(&writes(world)[0]);
    assert!(!text.contains("<!--"), "{text}");
    assert!(text.ends_with("&lt;!-- tend:merge-rules --> done"), "{text}");
}

// traces: T3 test "A finished progress comment says how the work ended and closes with Tend's goodbye"
#[test]
fn a_report_closes_its_callers_progress_comment_with_tends_goodbye_and_the_next_line_opens_a_new_one() {
    let garden = garden();
    let world = garden.world();
    let cx = agent(&garden);
    answer(world, Method::Post, &format!("{REST}/issues/7/comments"), ok(json!({ "id": 99 })));
    answer(world, Method::Patch, &format!("{REST}/issues/comments/99"), ok(json!({ "id": 99 })));
    done(block_on(pr::progress(&cx, &pr_ref(), "Rebased on main")));

    done(block_on(pr::report_fix(&cx, &pr_ref(), FixOutcome::Pushed, "the fix is pushed")));

    let closed = shown(writes(world).last().unwrap());
    assert!(closed.starts_with("🌿 Tend is done here\n\nRebased on main\n\n"), "{closed}");
    assert!(says_goodbye(&closed), "{closed}");
    answer(world, Method::Post, &format!("{REST}/issues/7/comments"), ok(json!({ "id": 100 })));
    done(block_on(pr::progress(&cx, &pr_ref(), "Next round")));
    assert_eq!(writes(world).last().map(|sent| sent.method), Some(Method::Post), "a closed comment was edited again");
}

#[test]
fn a_report_that_stopped_says_so_and_one_with_no_progress_writes_nothing() {
    let garden = garden();
    let world = garden.world();
    let cx = agent(&garden);
    done(block_on(pr::report_fix(&cx, &pr_ref(), FixOutcome::Nothing, "nothing to do")));
    assert!(writes(world).is_empty(), "{:?}", writes(world));

    answer(world, Method::Post, &format!("{REST}/issues/7/comments"), ok(json!({ "id": 99 })));
    answer(world, Method::Patch, &format!("{REST}/issues/comments/99"), ok(json!({ "id": 99 })));
    done(block_on(pr::progress(&cx, &pr_ref(), "Ran the tests")));
    done(block_on(pr::report_fix(&cx, &pr_ref(), FixOutcome::Blocked, "CI is down")));

    assert!(shown(writes(world).last().unwrap()).starts_with("🍂 Tend stopped here"));
}

#[test]
fn a_posted_review_closes_with_tends_goodbye() {
    let garden = garden();
    let world = garden.world();
    answer(world, Method::Post, &format!("{REST}/pulls/7/reviews"), ok(json!({})));

    done(block_on(pr::review(&agent(&garden), &pr_ref(), Verdict::Approve, "Looks right.")));

    let posted = shown(writes(world).last().unwrap());
    assert!(posted.starts_with("Looks right.\n\n"), "{posted}");
    assert!(says_goodbye(&posted), "{posted}");
}

#[test]
fn owes_reads_the_pr_and_answers_what_it_owes_with_the_lanes_standing() {
    let garden = garden();
    shows(garden.world(), &facts());

    let owed = done(block_on(pr::owed(&agent(&garden), &pr_ref(), &Standing { fix_asked: true, ..Standing::default() })));

    assert_eq!(owed.fields()["owed"]["fix"][0]["id"], format!("asked:{}", common::HEAD));
}

#[test]
fn logs_answers_the_latest_run_of_the_named_check_with_its_output_tail() {
    let garden = garden();
    let world = garden.world();
    shows(world, &facts());
    let cancelled = json!({ "name": "test", "status": "completed", "conclusion": "cancelled", "started_at": "2026-01-01T10:00:00Z", "html_url": "old", "output": { "summary": "", "text": "" } });
    let latest = json!({ "name": "test", "status": "completed", "conclusion": "failure", "started_at": "2026-01-01T10:00:13Z", "html_url": "u", "output": { "summary": "1 failed", "text": "boom" } });
    let runs = json!({ "check_runs": [cancelled, latest] });
    answer(world, Method::Get, &format!("{REST}/commits/{}/check-runs?per_page=100", common::HEAD), ok(runs));

    let check = done(block_on(pr::logs(&agent(&garden), &pr_ref(), "test")));

    assert_eq!((check.fields()["conclusion"].clone(), check.fields()["log"].clone()), (json!("failure"), json!("1 failed\nboom")));
}

#[test]
fn an_attachment_is_fenced_past_every_backtick_run_in_it() {
    let garden = garden();
    let world = garden.world();
    answer(world, Method::Post, &format!("{REST}/issues/7/comments"), ok(json!({ "html_url": "u" })));

    done(block_on(pr::attach(&agent(&garden), &pr_ref(), "trace", "a ```` b")));

    let posted = body(&writes(world)[0])["body"].as_str().unwrap().to_owned();
    assert!(posted.contains("`````text\na ```` b\n`````"), "{posted}");
}
