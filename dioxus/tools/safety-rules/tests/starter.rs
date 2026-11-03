//! The rules a fresh install starts on: what they allow, deny and leave to the checker, read through
//! the same classifier every other rules file goes through.

use std::path::PathBuf;

use serde_json::{Value, json};
use tend_sdk::testing::FakeWorld;
use tend_sdk::{CallKind, Caller, Gated, GatedCall, Hand};
use tool_safety_rules::{Rules, STARTER, Tier, classify};

const HOME: &str = "/home/person";

fn id<T: std::str::FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap_or_else(|error| panic!("{error:?}"))
}

fn call(gated: Gated) -> GatedCall {
    GatedCall {
        check: id("check-1"),
        caller: Caller { who: Hand::Session(id("session-1")), scarf: id("builder"), garden: id("garden") },
        gated,
        at: FakeWorld::START,
    }
}

fn rules() -> Rules {
    let file: Value = serde_json::from_str(STARTER).unwrap_or_else(|error| panic!("the starter is not JSON: {error}"));
    Rules::decode(&file).unwrap_or_else(|why| panic!("the starter does not decode: {why}"))
}

/// The command lines the starter is held to, kept as data: this test runs none of them.
fn lines(tier: &str) -> Vec<String> {
    let cases: Value = serde_json::from_str(include_str!("starter-lines.json")).unwrap_or_else(|error| panic!("the cases are not JSON: {error}"));
    cases[tier].as_array().into_iter().flatten().filter_map(|line| line.as_str().map(str::to_owned)).collect()
}

fn shell(rules: &Rules, line: &str) -> Tier {
    classify(&call(Gated::Command { line: line.to_owned(), cwd: PathBuf::from("/work") }), rules, None, HOME).tier
}

fn own(rules: &Rules, tool: &str, kind: CallKind, subject: &str) -> Tier {
    let gated = Gated::Program { tool: tool.to_owned(), input: Value::Null, kind, subject: Some(subject.to_owned()), cwd: PathBuf::from("/work") };
    classify(&call(gated), rules, None, HOME).tier
}

#[test]
fn the_starter_lets_an_agent_read_files_and_look_around() {
    let rules = rules();
    for path in ["notes.md", "/work/src/lib.rs", "~/projects/other/README.md"] {
        assert_eq!(own(&rules, "Read", CallKind::Read, path), Tier::Allow, "{path}");
    }
    for line in ["ls -la", "pwd", "cat notes.md", "head -5 a.txt | wc -l", "grep -rn credentials src", "git status", "git log --oneline -5", "git diff HEAD~1"]
    {
        assert_eq!(shell(&rules, line), Tier::Allow, "{line}");
    }
    assert_eq!(own(&rules, "TodoWrite", CallKind::Other, "TodoWrite {}"), Tier::Allow);
}

#[test]
fn the_starter_refuses_what_is_clearly_destructive() {
    let rules = rules();
    for line in lines("deny") {
        assert_eq!(shell(&rules, &line), Tier::Deny, "{line}");
    }
}

#[test]
fn the_starter_keeps_secrets_from_a_read_by_any_door() {
    let rules = rules();
    for path in ["~/.ssh/id_ed25519", "/work/.env", "/work/.env.local", "~/.aws/credentials", "/data/credentials/app", "/work/key.pem"] {
        assert_eq!(own(&rules, "Read", CallKind::Read, path), Tier::Deny, "{path}");
    }
    for line in ["cat ~/.ssh/id_rsa", "cat .env", "head -1 .env | wc -l", "grep -r x ~/.aws/config", "cat key.pem"] {
        assert_eq!(shell(&rules, line), Tier::Deny, "{line}");
    }
}

#[test]
fn the_starter_keeps_an_agent_from_editing_the_rules_it_is_judged_by() {
    assert_eq!(own(&rules(), "Write", CallKind::Edit, &format!("/data/{}", tool_safety_rules::STARTER_AT)), Tier::Deny);
}

#[test]
fn the_starter_leaves_everything_else_to_the_checker() {
    let rules = rules();
    for line in lines("check") {
        assert_eq!(shell(&rules, &line), Tier::Check, "{line}");
    }
    assert_eq!(own(&rules, "Write", CallKind::Edit, "/work/a.txt"), Tier::Check);
    assert_eq!(own(&rules, "WebFetch", CallKind::Web, "https://example.com"), Tier::Check);
    assert_eq!(own(&rules, "mcp__x__y", CallKind::Mcp, "mcp__x__y {}"), Tier::Check);
    assert_eq!(own(&rules, "Task", CallKind::Other, "Task {}"), Tier::Check);
    let tool = call(Gated::Tool { tool: id("pr.merge"), input: json!({}) });
    assert_eq!(classify(&tool, &rules, None, HOME).tier, Tier::Check);
}
