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

/// One JSON file holds both lists and has no way to name a pattern twice, so this holds them together:
/// a path one door refuses, the other refuses too.
#[test]
fn a_secret_the_read_door_refuses_a_shell_read_of_it_is_refused_too() {
    let rules = rules();
    for path in [
        "/work/.env",
        "/work/.env.local",
        "/work/.env.production",
        "/work/.ssh/id_rsa",
        "/work/.aws/credentials",
        "/work/.gnupg/key",
        "/work/gcloud/token",
        "/work/key.pem",
        "/work/.netrc",
        "/work/credentials/app",
        "/work/.credentials.json",
        "/work/.claude.json",
    ] {
        assert_eq!(own(&rules, "Read", CallKind::Read, path), Tier::Deny, "the Read tool on {path}");
        for line in [format!("cat {path}"), format!("cat \"{path}\""), format!("cat '{path}'"), format!("head -1 {path} notes.md")] {
            assert_eq!(shell(&rules, &line), Tier::Deny, "{line}");
        }
    }
    for line in ["cat .env.local", "cat \".env.local\"", "cat .env.local | wc -l", "grep -n KEY .env.production", "cat .env", "cat \".env\"", "cat 'key.pem'"] {
        assert_eq!(shell(&rules, line), Tier::Deny, "{line}");
    }
}

#[test]
fn a_line_that_only_mentions_env_is_not_a_dotenv_read() {
    let rules = rules();
    for line in ["grep process.env.NODE_ENV src", "cat config.env.ts", "rg -n process.env src"] {
        assert_eq!(shell(&rules, line), Tier::Allow, "{line}");
    }
}

#[test]
fn a_dotenv_file_stays_refused_however_it_is_spelled() {
    let rules = rules();
    for line in [
        "cat .env.example",
        "cat ./.env.example",
        "cat \".env.example\"",
        "cat ./.env",
        "cat './.env'",
        "cat \"./.env\"",
        "cat '.env'",
        "head -1 .env notes.md",
        "head -1 ./.env notes.md",
        "grep -n KEY .env.local src",
        "git show HEAD:.env",
        "git show HEAD:.env.local",
        "git show HEAD:.env notes.md",
        "cmd --env-file=.env",
        "cmd --env-file=.env.production",
        "cmd --env-file=.env -v",
    ] {
        assert_eq!(shell(&rules, line), Tier::Deny, "{line}");
    }
    assert_eq!(own(&rules, "Read", CallKind::Read, ".env.example"), Tier::Deny);
    assert_eq!(own(&rules, "Read", CallKind::Read, ".env"), Tier::Deny);
}

// traces: T11 keep "An absolute deny judges a shell link with its quoting gone"
#[test]
fn an_absolute_deny_cannot_be_quoted_around() {
    let rules = rules();
    for line in ["cat .e\"nv\"", "cat .e\\nv", "\"rm\" -rf build", "'sudo' ls"] {
        assert_eq!(shell(&rules, line), Tier::Deny, "{line}");
    }
    assert_eq!(shell(&rules, "grep -n \"rm -rf\" notes.md"), Tier::Allow, "words merely mentioned inside a quote were denied");
}

// traces: T11 keep "A pattern cannot vouch for what it cannot read"
#[test]
fn a_spelling_no_pattern_can_read_goes_to_the_checker_and_is_never_allowed() {
    let rules = rules();
    for line in [
        "cat ~/.s?h/id_x",
        "cat .en*",
        "cat .e?v",
        "cat .[e]nv",
        "cat .{env,x}",
        "cat $F",
        "cat \"$F\"",
        "cat ${F}",
        "rg --p\"re\"=x y",
        "rg --p\\re=x y",
        "cat a\\\nb",
        "cat .env</dev/null",
        "cat (a)",
        "cat a)",
        "cat \"a",
        "cat 'a",
        "cat a#b",
        "cat a\u{feff}b",
    ] {
        assert_eq!(shell(&rules, line), Tier::Check, "{line}");
    }
    assert_eq!(shell(&rules, "cat $HOME/.ss\"\"h/x"), Tier::Deny, "what it reads as once unquoted is still refused");
    for line in [
        "rg \"foo.*bar\" src",
        "grep 'a b?' notes.md",
        "grep \"end$\" notes.md",
        "cat 'odd name.md'",
        "cat ~/notes.md",
        "git log --oneline -5",
        "git diff HEAD~1",
        "ls -la a_b/c-d.e,f:g=h+i@j%k",
    ] {
        assert_eq!(shell(&rules, line), Tier::Allow, "{line}");
    }
}

#[test]
fn the_starter_refuses_a_secret_folder_named_bare_or_relative() {
    let rules = rules();
    for line in [
        "ls .ssh",
        "ls ~/.ssh",
        "ls .ssh -la",
        "ls .aws",
        "ls .gnupg",
        "ls ~/.config/gcloud",
        "cat credentials/app",
        "head -1 credentials/app",
        "ls ~/.aws/credentials",
        "ls /work/credentials",
        "ls /work/credentials -la",
    ] {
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
