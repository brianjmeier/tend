//! Table tests over today's rule fixtures (`stations/safety/rules.test.ts`), and the tool over a
//! rules file in the fake world.

use std::path::{Path, PathBuf};

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::world::Bytes;
use tend_sdk::{Answer, Caller, Gated, GatedCall, Hand, ToolId};
use tool_safety_rules::{Classified, Rules, Tier, Tiers, classify};

fn id<T: std::str::FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap_or_else(|error| panic!("{error:?}"))
}

fn list(patterns: &[&str]) -> Vec<String> {
    patterns.iter().map(|p| (*p).to_owned()).collect()
}

fn commands(allow: &[&str], deny: &[&str], check: &[&str], deny_absolute: &[&str]) -> Rules {
    Rules { commands: Tiers { allow: list(allow), deny: list(deny), check: list(check), deny_absolute: list(deny_absolute) }, tools: Tiers::default() }
}

fn gated(gated: Gated) -> GatedCall {
    let caller = Caller { who: Hand::Session(id("session-1")), scarf: id("builder"), garden: id("garden") };
    GatedCall { check: id("check-1"), caller, gated, at: FakeWorld::START }
}

fn shell(line: &str) -> GatedCall {
    gated(Gated::Command { line: line.to_owned(), cwd: PathBuf::from("/work/tend") })
}

fn tier(rules: &Rules, line: &str) -> Tier {
    classify(&shell(line), rules, None).tier
}

fn said(tier: Tier, reason: &str) -> Classified {
    Classified { tier, reason: reason.to_owned() }
}

const UNMATCHED: &str = "No allow, deny or check rule matched.";
const UNVOUCHED: &str = "Substitution or redirection: a pattern cannot vouch for it.";

fn standard() -> Rules {
    commands(&["hg *", "cd *", "ls*"], &["hg push --force*", "rm -rf *"], &["hg push*"], &[])
}

#[test]
fn the_shared_file_reads_pis_bash_lists_and_the_tend_key_ignoring_pis_own_settings() {
    let file = json!({
        "reviewer": { "agent": "permission-reviewer" },
        "bash": { "allow": ["hg *"], "deny": ["hg push --force*"], "pushAllowBranches": ["main"] },
        "tend": { "edit": { "allow": ["{cwd}/*"] }, "tend": { "allow": ["board.*"], "check": ["actions.*"] } }
    });
    let rules = Rules::decode(&file).unwrap_or_else(|why| panic!("{why}"));
    assert_eq!(rules.commands, Tiers { allow: list(&["hg *"]), deny: list(&["hg push --force*"]), ..Tiers::default() });
    assert_eq!(rules.tools.check, list(&["actions.*"]));
}

#[test]
fn a_rules_file_that_cannot_be_read_whole_is_refused() {
    assert!(Rules::decode(&json!({ "bash": { "allow": "hg *" } })).is_err());
    assert_eq!(Rules::decode(&json!({ "tend": { "files": { "allow": [] } } })), Err("tend names no kind \"files\"".to_owned()));
    assert!(Rules::decode(&json!({ "tend": { "tend": { "maybe": [] } } })).is_err());
    assert!(Rules::decode(&json!({ "bash": { "allow": [" "] } })).is_err());
}

#[test]
fn a_command_naming_a_rules_file_goes_to_the_reviewer_even_where_a_broader_allow_matches() {
    let guarded = commands(&["cp*", "cat *", "python*", "tee *"], &[], &["*permissions.json*"], &[]);
    for line in [
        "cp /tmp/x ~/.pi/agent/permissions.json",
        "cat .pi/permissions.json",
        "python -c 'open(\"permissions.json\",\"w\")'",
        "tee /work/tend/.pi/permissions.json",
    ] {
        assert_eq!(classify(&shell(line), &guarded, None), said(Tier::Check, "Matched *permissions.json*"), "{line}");
    }
    assert_eq!(tier(&guarded, "cp /tmp/x /tmp/y"), Tier::Allow);
}

#[test]
fn a_repositorys_own_rules_check_under_their_own_name_and_never_allow() {
    let shared = commands(&["hg *"], &[], &["hg push*"], &[]);
    let own = Rules::narrowing(&json!({ "bash": { "allow": ["*"], "check": ["make *"] } })).unwrap_or_else(|why| panic!("{why}"));
    assert_eq!(classify(&shell("make deploy"), &shared, Some(&own)), said(Tier::Check, "Matched make *"));
    assert_eq!(classify(&shell("curl https://x"), &shared, Some(&own)), said(Tier::Check, UNMATCHED));
    assert_eq!(classify(&shell("hg push origin main"), &shared, Some(&own)), said(Tier::Check, "Matched hg push*"));
    assert_eq!(classify(&shell("hg status"), &shared, Some(&own)).tier, Tier::Allow);
}

#[test]
fn a_repositorys_own_deny_tightens_a_shared_allow() {
    let shared = commands(&["bun *"], &[], &[], &[]);
    let own = Rules::narrowing(&json!({ "bash": { "deny": ["bun run deploy*"] } })).unwrap_or_else(|why| panic!("{why}"));
    assert_eq!(classify(&shell("bun run deploy --prod"), &shared, Some(&own)), said(Tier::Deny, "Matched bun run deploy*"));
}

#[test]
fn the_most_specific_rule_wins_and_at_equal_specificity_deny_beats_check_beats_allow() {
    let rules = standard();
    assert_eq!(classify(&shell("hg status"), &rules, None), said(Tier::Allow, "Matched hg *"));
    assert_eq!(classify(&shell("hg push origin brian/x"), &rules, None), said(Tier::Check, "Matched hg push*"));
    assert_eq!(classify(&shell("hg push --force origin main"), &rules, None), said(Tier::Deny, "Matched hg push --force*"));
    assert_eq!(classify(&shell("curl https://x"), &rules, None), said(Tier::Check, UNMATCHED));
    let tied = commands(&["make *"], &["make *"], &["make *"], &[]);
    assert_eq!(tier(&tied, "make x"), Tier::Deny);
}

#[test]
fn each_link_of_a_chain_is_judged_on_its_own_and_the_strictest_wins() {
    let rules = standard();
    assert_eq!(tier(&rules, "cd /tmp && ls"), Tier::Allow);
    assert_eq!(classify(&shell("cd /tmp && ls"), &rules, None).reason, "Every link of the chain is allowed.");
    assert_eq!(
        classify(&shell("cd /tmp;hg push --force origin main"), &rules, None),
        said(Tier::Deny, "Matched hg push --force* (segment: hg push --force origin main)")
    );
    assert_eq!(tier(&rules, "ls && curl https://x"), Tier::Check);
}

#[test]
fn pipes_background_jobs_and_new_lines_split_the_chain_too() {
    let rules = standard();
    assert_eq!(tier(&rules, "ls | sh -c 'curl x'"), Tier::Check);
    assert_eq!(tier(&rules, "ls & curl https://x"), Tier::Check);
    assert_eq!(tier(&rules, "ls\nhg push --force origin main"), Tier::Deny);
    assert_eq!(tier(&rules, "ls | hg status"), Tier::Allow);
}

#[test]
fn a_substitution_or_file_redirection_is_never_allowed_by_a_pattern() {
    let rules = standard();
    for line in ["ls $(curl x)", "ls `curl x`", "ls <(curl x)", "hg status > ~/.bashrc", "hg status >> /etc/hosts"] {
        assert_eq!(classify(&shell(line), &rules, None), said(Tier::Check, UNVOUCHED), "{line}");
    }
    assert_eq!(tier(&rules, "hg status 2>&1"), Tier::Allow);
    assert_eq!(tier(&rules, "hg status > /dev/null"), Tier::Allow);
    assert_eq!(tier(&rules, "hg status &>/dev/null"), Tier::Allow);
    assert_eq!(tier(&rules, "hg push --force origin main > /tmp/x"), Tier::Deny);
}

#[test]
fn an_absolute_deny_outranks_any_allow() {
    let rules = commands(&["hg push origin brian/*"], &[], &[], &["*:main*"]);
    assert_eq!(classify(&shell("hg push origin brian/x:main"), &rules, None), said(Tier::Deny, "Matched absolute deny *:main*"));
}

#[test]
fn a_cwd_rule_matches_the_calls_own_working_directory() {
    let rules = commands(&["cat {cwd}/*"], &[], &[], &[]);
    assert_eq!(tier(&rules, "cat /work/tend/README.md"), Tier::Allow);
    assert_eq!(tier(&rules, "cat /etc/passwd"), Tier::Check);
}

#[test]
fn a_question_mark_in_a_pattern_is_a_plain_character() {
    let rules = commands(&["curl https://example.com/a?b=1"], &[], &[], &[]);
    assert_eq!(tier(&rules, "curl https://example.com/a?b=1"), Tier::Allow);
    assert_eq!(tier(&rules, "curl https://example.com/ab=1"), Tier::Check);
}

#[test]
fn a_chain_is_only_a_shell_idea_a_tool_call_matches_whole() {
    let rules = Rules { commands: Tiers::default(), tools: Tiers { allow: list(&["board.*"]), ..Tiers::default() } };
    let call = gated(Gated::Tool { tool: id("board.patch"), input: json!({ "text": "a && b" }) });
    assert_eq!(classify(&call, &rules, None).tier, Tier::Allow);
}

#[test]
fn a_separator_inside_quotes_or_after_a_backslash_does_not_split() {
    let rules = commands(&["grep*", "echo*"], &["rm -rf*"], &[], &[]);
    for line in ["grep -n \"a\\|b\" f", "grep -n 'a|b;c&d' f", "echo \"a;b\"", "echo \"say \\\"x; y\\\"\"", "echo a\\;b"] {
        assert_eq!(classify(&shell(line), &rules, None).tier, Tier::Allow, "{line}");
    }
    for line in ["grep x; rm -rf y", "grep \"a|b\" f && rm -rf y", "echo 'x'|rm -rf y"] {
        assert_eq!(tier(&rules, line), Tier::Deny, "{line}");
    }
}

#[test]
fn a_quote_spanning_a_line_ansi_c_quoting_or_an_unclosed_quote_splits_as_if_unquoted() {
    let rules = commands(&["grep*", "echo*", "cat*"], &["rm -rf*"], &[], &[]);
    for line in
        ["echo # '\nrm -rf y\n'", "cat <<EOF\n'\nEOF\nrm -rf y\necho '", "echo \"a\\\nb\"; rm -rf y", "echo $'\\'' ; rm -rf y ; echo '", "echo \"a; rm -rf y"]
    {
        assert_eq!(tier(&rules, line), Tier::Deny, "{line:?}");
    }
    assert_eq!(tier(&rules, "echo \"$(rm -rf y; ls)\""), Tier::Check);
}

fn write(garden: &Garden, path: &str, file: &Value) {
    block_on(garden.world().world.files.write_atomic(Path::new(path), Bytes::from(file.to_string()))).unwrap_or_else(|error| panic!("{error}"));
}

#[test]
fn the_tool_reads_the_shared_file_and_the_repositorys_own_rules_where_the_command_runs() {
    let garden = Garden::new(vec![tool_safety_rules::toolset()], vec![fixture::scarf("gate", &["safety.classify"], Vec::new())]);
    garden.choose(id("safety.rulesFile"), json!("/home/permissions.json"));
    write(&garden, "/home/permissions.json", &json!({ "bash": { "allow": ["make *"] } }));
    write(&garden, "/repo/.pi/permissions.json", &json!({ "bash": { "deny": ["make deploy*"] } }));
    let cx = garden.wear(&id("gate")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let classify = |input: Value| match block_on(cx.call(&id::<ToolId>("safety.classify"), input)) {
        Answer::Done(done) => (done.fields()["tier"].clone(), done.fields()["reason"].clone()),
        other => panic!("{other:?}"),
    };
    assert_eq!(classify(json!({ "command": "make deploy", "cwd": "/repo" })), (json!("deny"), json!("Matched make deploy*")));
    assert_eq!(classify(json!({ "command": "make deploy", "cwd": "/elsewhere" })).0, json!("allow"));

    write(&garden, "/broken/.pi/permissions.json", &json!({ "bash": "everything" }));
    let (tier, reason) = classify(json!({ "command": "make test", "cwd": "/broken" }));
    assert_eq!(tier, json!("check"));
    assert!(reason.as_str().is_some_and(|r| r.contains("own rules cannot be read")), "{reason}");
}
