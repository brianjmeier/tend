//! K10's edge into T11: the gate's check reaches the judging scarf as the `GatedCall` the runtime
//! mints (D3), and `classify` judges that value as it is: a program's command link by link, a call
//! to a Tend tool whole, `denyAbsolute` first, and a repository's own rules only ever tightening.
//! What cannot be read fails closed (a check or a refusal), never an allow and never a panic.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::Path;
use std::str::FromStr;

use futures::FutureExt;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::Files;
use tend_sdk::{Answer, At, Caller, Gated, GatedCall, Hand, RefusalKind};
use tool_safety_rules::{Rules, Tier, classify, classify_call};

fn parse<T: FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap()
}

/// A call as the runtime mints it for the gate: a fresh check id, the admitted caller, the world's
/// wall time.
fn minted(gated: Gated) -> GatedCall {
    let caller = Caller { who: Hand::Session(parse("session-1")), scarf: parse("builder"), garden: parse("garden") };
    GatedCall { check: parse("check-1"), caller, gated, at: At::constant(1_767_603_600, 0) }
}

const HOME: &str = "/home/k10";

fn command(line: &str) -> GatedCall {
    minted(Gated::Command { line: line.to_owned(), cwd: "/work/a".into() })
}

fn tool(id: &str) -> GatedCall {
    minted(Gated::Tool { tool: parse(id), input: json!({}) })
}

fn rules(file: Value) -> Rules {
    Rules::decode(&file).unwrap()
}

#[test]
fn a_minted_command_is_judged_link_by_link_and_the_strictest_link_wins() {
    let shared = rules(json!({ "bash": { "allow": ["git *", "ls*"], "deny": ["git reset --force*"], "check": ["git reset*"] } }));

    assert_eq!(classify(&command("git status"), &shared, None, HOME).tier, Tier::Allow);
    assert_eq!(classify(&command("ls && git reset --force origin main"), &shared, None, HOME).tier, Tier::Deny);
    assert_eq!(classify(&command("ls | curl https://x"), &shared, None, HOME).tier, Tier::Check);
}

#[test]
fn deny_absolute_outranks_a_more_specific_allow() {
    let shared = rules(json!({ "bash": { "allow": ["rm -rf /tmp/scratch"], "denyAbsolute": ["rm -rf *"] } }));

    assert_eq!(classify(&command("rm -rf /tmp/scratch"), &shared, None, HOME).tier, Tier::Deny);
}

#[test]
fn a_minted_tool_call_is_matched_whole_against_the_tend_rules_and_nothing_unmatched_is_allowed() {
    let shared = rules(json!({ "tend": { "tend": { "allow": ["hours.*"], "check": ["pr.*"] } } }));

    assert_eq!(classify(&tool("hours.now"), &shared, None, HOME).tier, Tier::Allow);
    assert_eq!(classify(&tool("pr.merge"), &shared, None, HOME).tier, Tier::Check);
    assert_eq!(classify(&tool("database"), &shared, None, HOME).tier, Tier::Check);
}

#[test]
fn a_repository_narrowing_never_allows_even_when_it_lists_an_allow() {
    let shared = rules(json!({ "bash": { "allow": ["git *"] } }));
    let narrow = Rules::narrowing(&json!({ "bash": { "allow": ["*"], "check": ["git reset*"] } })).unwrap();

    assert_eq!(classify(&command("curl https://x"), &shared, Some(&narrow), HOME).tier, Tier::Check);
    assert_eq!(classify(&command("git reset origin main"), &shared, Some(&narrow), HOME).tier, Tier::Check);
    assert_eq!(classify(&command("git status"), &shared, Some(&narrow), HOME).tier, Tier::Allow);
}

fn garden() -> Garden {
    let gate = fixture::scarf("safety-gate", &["safety.classify"], Vec::new());
    let garden = Garden::new(vec![tool_safety_rules::toolset()], vec![gate]);
    garden.world().env.set("HOME", HOME);
    garden
}

fn write(garden: &Garden, path: &str, text: &'static str) {
    garden.world().files.write_atomic(Path::new(path), text.into()).now_or_never().unwrap().unwrap();
}

#[test]
fn classify_call_with_no_rules_file_is_refused_naming_the_setting_never_a_panic() {
    let garden = garden();
    let cx = garden.wear_as(&parse("safety-gate"), Hand::Tend).unwrap();

    let refusal = classify_call(&cx, &command("ls")).now_or_never().expect("classify answers without waiting").unwrap_err();

    assert!(refusal.why.contains("safety.rulesFile"), "{}", refusal.why);
}

/// T11 ports TS's `withProject`: a repository file that is not JSON narrows nothing, so the shared
/// rules decide alone (it only ever tightens, and the agent can write it anyway).
#[test]
fn classify_call_judges_by_the_shared_rules_alone_in_a_repository_whose_own_rules_are_not_json() {
    let garden = garden();
    garden.choose(parse("safety.rulesFile"), json!("/rules/permissions.json"));
    write(&garden, "/rules/permissions.json", r#"{ "bash": { "allow": ["ls*"] } }"#);
    write(&garden, "/work/a/.pi/permissions.json", "{ not json");
    let cx = garden.wear_as(&parse("safety-gate"), Hand::Tend).unwrap();

    let classified = classify_call(&cx, &command("ls")).now_or_never().expect("classify answers without waiting").unwrap();

    assert_eq!(classified.tier, Tier::Allow, "{classified:?}");
}

#[test]
fn the_classify_tool_answers_the_tier_and_reason_through_cx_call() {
    let garden = garden();
    garden.choose(parse("safety.rulesFile"), json!("/rules/permissions.json"));
    write(&garden, "/rules/permissions.json", r#"{ "bash": { "allow": ["ls*"] } }"#);
    let cx = garden.wear_as(&parse("safety-gate"), Hand::Tend).unwrap();

    let answer = cx.call(&parse("safety.classify"), json!({ "command": "ls -la", "cwd": "/work/b" })).now_or_never().expect("classify answers at once");

    let Answer::Done(done) = answer else { panic!("safety.classify answered {answer:?}") };
    assert_eq!(done.fields().get("tier"), Some(&json!("allow")), "{done:?}");
    assert!(done.fields().get("reason").is_some_and(|reason| reason.to_string().contains("ls*")), "{done:?}");
}

#[test]
fn an_unreadable_shared_rules_file_is_refused_never_classified() {
    let garden = garden();
    garden.choose(parse("safety.rulesFile"), json!("/rules/permissions.json"));
    write(&garden, "/rules/permissions.json", r#"{ "bash": { "allow": "ls*" } }"#);
    let cx = garden.wear_as(&parse("safety-gate"), Hand::Tend).unwrap();

    let answer = cx.call(&parse("safety.classify"), json!({ "command": "ls", "cwd": "/work/b" })).now_or_never().expect("classify answers at once");

    assert!(matches!(&answer, Answer::Refused(refusal) if refusal.kind != RefusalKind::Gone), "{answer:?}");
}
