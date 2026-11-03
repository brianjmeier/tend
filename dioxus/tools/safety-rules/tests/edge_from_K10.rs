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

// Step 1, T11 ported as rules.ts stands (86ec49d68): what D3's minted call meets on the far side.

fn command_in(line: &str, cwd: &str) -> GatedCall {
    minted(Gated::Command { line: line.to_owned(), cwd: cwd.into() })
}

fn tool_with(id: &str, input: Value) -> GatedCall {
    minted(Gated::Tool { tool: parse(id), input })
}

fn judged_never_allows(judged: &Result<tool_safety_rules::Classified, tend_sdk::Refusal>) -> bool {
    judged.as_ref().map_or(true, |classified| classified.tier != Tier::Allow)
}

#[test]
fn a_redirection_is_harmless_only_as_a_whole_word() {
    let shared = rules(json!({ "bash": { "allow": ["git *"] } }));

    assert_eq!(classify(&command("git status 2>&1"), &shared, None, HOME).tier, Tier::Allow);
    assert_eq!(classify(&command("git status > /dev/null"), &shared, None, HOME).tier, Tier::Allow);
    assert_eq!(classify(&command("git status 2>&1x"), &shared, None, HOME).tier, Tier::Check);
    assert_eq!(classify(&command("git status >/dev/nullX"), &shared, None, HOME).tier, Tier::Check);
}

#[test]
fn a_dollar_double_quote_leaves_the_line_unread_so_a_deny_behind_it_still_denies() {
    let shared = rules(json!({ "bash": { "allow": ["echo*"], "deny": ["rm -rf*"] } }));

    assert_eq!(classify(&command("echo $\"a; rm -rf y\""), &shared, None, HOME).tier, Tier::Deny);
    assert_eq!(classify(&command("echo $'a; rm -rf y'"), &shared, None, HOME).tier, Tier::Deny);
    assert_eq!(classify(&command("echo \"a; rm -rf y\""), &shared, None, HOME).tier, Tier::Allow);
}

#[test]
fn an_allow_never_vouches_for_a_substitution_or_a_file_redirection_and_a_deny_stays_a_deny() {
    let shared = rules(json!({ "bash": { "allow": ["git *", "ls*"], "deny": ["git reset --force*"] } }));

    for line in ["ls $(curl x)", "ls `curl x`", "ls <(curl x)", "git status > ~/.bashrc", "git status >> /etc/hosts"] {
        let classified = classify(&command(line), &shared, None, HOME);
        assert_eq!(classified.tier, Tier::Check, "{line}: {classified:?}");
    }
    assert_eq!(classify(&command("git reset --force origin main > /tmp/x"), &shared, None, HOME).tier, Tier::Deny);
}

#[test]
fn a_pattern_with_no_star_outranks_any_glob_then_the_strictest_tier_then_the_first_listed() {
    let exact = rules(json!({ "bash": { "allow": ["git status"], "deny": ["git *"] } }));
    let tie = rules(json!({ "bash": { "allow": ["git x*"], "check": ["git x*"] } }));
    let listed = rules(json!({ "bash": { "allow": ["ls *a", "ls a*"] } }));

    assert_eq!(classify(&command("git status"), &exact, None, HOME).tier, Tier::Allow);
    assert_eq!(classify(&command("git xy"), &tie, None, HOME).tier, Tier::Check);
    let first = classify(&command("ls aa"), &listed, None, HOME);
    assert_eq!(first.tier, Tier::Allow);
    assert!(first.reason.contains("ls *a"), "{first:?}");
}

#[test]
fn a_denied_chain_names_the_link_that_denied_it() {
    let shared = rules(json!({ "bash": { "allow": ["grep*"], "deny": ["rm -rf*"] } }));

    let classified = classify(&command("grep x; rm -rf y"), &shared, None, HOME);

    assert_eq!(classified.tier, Tier::Deny);
    assert!(classified.reason.contains("rm -rf y"), "{classified:?}");
}

#[test]
fn a_links_runs_of_white_space_read_as_one_space() {
    let shared = rules(json!({ "bash": { "allow": ["git status"] } }));

    assert_eq!(classify(&command("git    status"), &shared, None, HOME).tier, Tier::Allow);
}

#[test]
fn the_minted_calls_cwd_fills_a_cwd_pattern_and_a_tool_call_carries_none() {
    let shell = rules(json!({ "bash": { "allow": ["cat {cwd}/*"] } }));
    let tend = rules(json!({ "tend": { "tend": { "allow": ["{cwd}*"] } } }));

    assert_eq!(classify(&command_in("cat /work/a/notes", "/work/a"), &shell, None, HOME).tier, Tier::Allow);
    assert_eq!(classify(&command_in("cat /work/a/notes", "/work/b"), &shell, None, HOME).tier, Tier::Check);
    assert_eq!(classify(&tool("board.patch"), &tend, None, HOME).tier, Tier::Check);
}

#[test]
fn a_repository_narrowing_never_touches_a_tool_call() {
    let shared = rules(json!({ "tend": { "tend": { "allow": ["board.*"] } } }));
    let narrow = Rules::narrowing(&json!({ "bash": { "deny": ["*"] }, "tend": { "tend": { "deny": ["*"] } } })).unwrap();

    assert_eq!(classify(&tool("board.patch"), &shared, Some(&narrow), HOME).tier, Tier::Allow);
}

#[test]
fn a_star_in_a_tool_rule_never_crosses_a_line_separator_in_the_minted_input() {
    let shared = rules(json!({ "tend": { "tend": { "allow": ["board.*"] } } }));

    assert_eq!(classify(&tool_with("board.patch", json!({ "text": "a && b" })), &shared, None, HOME).tier, Tier::Allow);
    assert_eq!(classify(&tool_with("board.patch", json!({ "text": "a\u{2028}b" })), &shared, None, HOME).tier, Tier::Check);
}

#[test]
fn a_tilde_pattern_stands_for_the_home_given_and_no_other() {
    let shared = rules(json!({ "bash": { "deny": ["~/.local/bin/danger*"], "allow": ["*"] } }));

    assert_eq!(classify(&command("/home/k10/.local/bin/danger now"), &shared, None, HOME).tier, Tier::Deny);
    assert_eq!(classify(&command("/home/other/.local/bin/danger now"), &shared, None, "/home/other").tier, Tier::Deny);
    assert_eq!(classify(&command("/home/other/.local/bin/danger now"), &shared, None, HOME).tier, Tier::Allow);
}

#[test]
fn classify_call_expands_a_tilde_pattern_from_the_home_the_world_carries() {
    let garden = garden();
    garden.choose(parse("safety.rulesFile"), json!("/rules/permissions.json"));
    write(&garden, "/rules/permissions.json", r#"{ "bash": { "allow": ["*"], "deny": ["~/.local/bin/danger*"] } }"#);
    let cx = garden.wear_as(&parse("safety-gate"), Hand::Tend).unwrap();

    let classified = classify_call(&cx, &command("/home/k10/.local/bin/danger now")).now_or_never().expect("classify answers without waiting").unwrap();

    assert_eq!(classified.tier, Tier::Deny, "{classified:?}");
}

#[test]
fn classify_call_in_a_world_with_no_home_is_refused_naming_home_never_a_panic() {
    let gate = fixture::scarf("safety-gate", &["safety.classify"], Vec::new());
    let garden = Garden::new(vec![tool_safety_rules::toolset()], vec![gate]);
    garden.choose(parse("safety.rulesFile"), json!("/rules/permissions.json"));
    write(&garden, "/rules/permissions.json", r#"{ "bash": { "allow": ["ls*"] } }"#);
    let cx = garden.wear_as(&parse("safety-gate"), Hand::Tend).unwrap();

    let refusal = classify_call(&cx, &command("ls")).now_or_never().expect("classify answers without waiting").unwrap_err();

    assert_eq!(refusal.kind, RefusalKind::Invalid, "{refusal:?}");
    assert!(refusal.why.contains("HOME"), "{}", refusal.why);
}

#[test]
fn classify_call_reads_the_repository_rules_from_the_minted_calls_own_cwd() {
    let garden = garden();
    garden.choose(parse("safety.rulesFile"), json!("/rules/permissions.json"));
    write(&garden, "/rules/permissions.json", r#"{ "bash": { "allow": ["ls*"] } }"#);
    write(&garden, "/work/a/.pi/permissions.json", r#"{ "bash": { "deny": ["ls*"] } }"#);
    let cx = garden.wear_as(&parse("safety-gate"), Hand::Tend).unwrap();

    let here = classify_call(&cx, &command_in("ls", "/work/a")).now_or_never().expect("classify answers without waiting").unwrap();
    let elsewhere = classify_call(&cx, &command_in("ls", "/work/b")).now_or_never().expect("classify answers without waiting").unwrap();

    assert_eq!(here.tier, Tier::Deny, "{here:?}");
    assert_eq!(elsewhere.tier, Tier::Allow, "{elsewhere:?}");
}

#[test]
fn classify_call_with_a_repository_file_of_the_wrong_shape_judges_by_the_shared_rules_alone() {
    let garden = garden();
    garden.choose(parse("safety.rulesFile"), json!("/rules/permissions.json"));
    write(&garden, "/rules/permissions.json", r#"{ "bash": { "allow": ["ls*"] } }"#);
    write(&garden, "/work/a/.pi/permissions.json", r#"{ "bash": { "deny": "ls*" } }"#);
    let cx = garden.wear_as(&parse("safety-gate"), Hand::Tend).unwrap();

    let classified = classify_call(&cx, &command("ls")).now_or_never().expect("classify answers without waiting").unwrap();

    assert_eq!(classified.tier, Tier::Allow, "{classified:?}");
}

#[test]
fn classify_call_never_allows_where_the_repository_file_is_there_but_cannot_be_read() {
    let garden = garden();
    garden.choose(parse("safety.rulesFile"), json!("/rules/permissions.json"));
    write(&garden, "/rules/permissions.json", r#"{ "bash": { "allow": ["ls*"] } }"#);
    write(&garden, "/work/a/.pi/permissions.json/inside", "{}");
    let cx = garden.wear_as(&parse("safety-gate"), Hand::Tend).unwrap();

    let judged = classify_call(&cx, &command("ls")).now_or_never().expect("classify answers without waiting");

    assert!(judged_never_allows(&judged), "{judged:?}");
}

// traces: T11 keep "A shared rules file that is gone refuses every call, naming where it was"
#[test]
fn a_shared_rules_file_that_is_gone_refuses_the_call_naming_where_it_was_so_deleting_it_loosens_nothing() {
    let garden = garden();
    garden.choose(parse("safety.rulesFile"), json!("/rules/permissions.json"));
    let cx = garden.wear_as(&parse("safety-gate"), Hand::Tend).unwrap();

    let refused = classify_call(&cx, &command("ls")).now_or_never().expect("classify answers without waiting").expect_err("a missing file judged a call");

    assert_eq!(refused.kind, RefusalKind::Invalid);
    assert!(refused.why.contains("/rules/permissions.json"), "{}", refused.why);
}
