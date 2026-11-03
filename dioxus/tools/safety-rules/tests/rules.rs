//! The cases of the TS Safety's `stations/safety/rules.test.ts`, as far as a Rust gated call can
//! carry them (a command, or a call to one of Tend's tools), the two parser fixes, and the tool
//! over a rules file in the fake world. `hg` stands in for the TS cases' version control commands.

use std::path::{Path, PathBuf};

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::world::Bytes;
use tend_sdk::{Answer, CallKind, Caller, Gated, GatedCall, Hand, RefusalKind, ToolId};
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
    Rules { commands: Tiers { allow: list(allow), deny: list(deny), check: list(check), deny_absolute: list(deny_absolute) }, ..Rules::default() }
}

fn tools(allow: &[&str]) -> Rules {
    Rules { tools: Tiers { allow: list(allow), ..Tiers::default() }, ..Rules::default() }
}

fn narrowing(file: &Value) -> Rules {
    Rules::narrowing(file).unwrap_or_else(|| panic!("{file} narrows nothing"))
}

fn gated(gated: Gated) -> GatedCall {
    let caller = Caller { who: Hand::Session(id("session-1")), scarf: id("builder"), garden: id("garden") };
    GatedCall { check: id("check-1"), caller, gated, at: FakeWorld::START }
}

fn shell(line: &str) -> GatedCall {
    gated(Gated::Command { line: line.to_owned(), cwd: PathBuf::from("/work/tend") })
}

fn tool(name: &str, input: Value) -> GatedCall {
    gated(Gated::Tool { tool: id(name), input })
}

fn tier(rules: &Rules, line: &str) -> Tier {
    classify(&shell(line), rules, None, HOME).tier
}

fn said(tier: Tier, reason: &str) -> Classified {
    Classified { tier, reason: reason.to_owned() }
}

const HOME: &str = "/Users/brian";
const UNMATCHED: &str = "No allow, deny or check rule matched.";
const UNVOUCHED: &str = "Substitution, redirection or words only the shell can read: a pattern cannot vouch for it.";

fn standard() -> Rules {
    commands(&["hg *", "cd *", "ls*"], &["hg push --force*", "rm -rf *"], &["hg push*"], &[])
}

fn quoting() -> Rules {
    commands(&["grep*", "echo*", "cat*"], &["rm -rf*"], &[], &[])
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn the_shared_file_reads_pis_bash_lists_and_the_tend_key_ignoring_pis_reviewer_settings() {
    let file = json!({
        "reviewer": { "agent": "permission-reviewer", "models": ["x"] },
        "bash": { "allow": ["hg *"], "deny": ["hg push --force*"], "pushAllowBranches": ["main"] },
        "tend": { "edit": { "allow": ["{cwd}/*"], "deny": ["*/.env*"] }, "tend": { "allow": ["board.*"], "check": ["actions.*"] } }
    });
    let rules = Rules::decode(&file).unwrap_or_else(|why| panic!("{why}"));
    assert_eq!(rules.commands, Tiers { allow: list(&["hg *"]), deny: list(&["hg push --force*"]), ..Tiers::default() });
    assert_eq!(rules.tools, Tiers { allow: list(&["board.*"]), check: list(&["actions.*"]), ..Tiers::default() });
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn a_rules_file_that_cannot_be_read_whole_is_refused_naming_where() {
    assert_eq!(Rules::decode(&json!({ "bash": { "allow": "hg *" } })), Err("bash.allow must be a list of patterns".to_owned()));
    assert_eq!(Rules::decode(&json!({ "bash": { "allow": [" "] } })), Err("bash.allow must be a list of patterns".to_owned()));
    assert_eq!(Rules::decode(&json!({ "tend": { "files": { "allow": [] } } })), Err("tend names no kind \"files\"".to_owned()));
    assert_eq!(
        Rules::decode(&json!({ "tend": { "edit": { "maybe": [] } } })),
        Err("tend.edit takes allow, deny, check and denyAbsolute, not \"maybe\"".to_owned())
    );
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn a_command_naming_a_rules_file_goes_to_the_reviewer_even_where_a_broader_allow_matches() {
    let guarded = commands(&["cp*", "cat *", "python*", "tee *"], &[], &["*permissions.json*"], &[]);
    for line in [
        "cp /tmp/x ~/.pi/agent/permissions.json",
        "cat .pi/permissions.json",
        "python -c 'open(\"permissions.json\",\"w\")'",
        "tee /work/tend/.pi/permissions.json",
    ] {
        assert_eq!(classify(&shell(line), &guarded, None, HOME), said(Tier::Check, "Matched *permissions.json*"), "{line}");
    }
    assert_eq!(tier(&guarded, "cp /tmp/x /tmp/y"), Tier::Allow);
}

// traces: T11 keep "project narrowing"
#[test]
fn a_projects_own_rules_send_a_call_to_the_reviewer_under_their_own_name_when_the_shared_file_has_nothing_to_say() {
    let shared = commands(&["hg *"], &[], &[], &[]);
    let own = narrowing(&json!({ "bash": { "check": ["make *"] } }));
    assert_eq!(classify(&shell("make deploy"), &shared, Some(&own), HOME), said(Tier::Check, "Matched make *"));
    assert_eq!(classify(&shell("ls"), &shared, Some(&own), HOME), said(Tier::Check, UNMATCHED));
}

// traces: T11 keep "project narrowing"
#[test]
fn a_projects_own_rules_never_allow_even_when_handed_an_allow_list() {
    let shared = commands(&["hg *"], &[], &["hg push*"], &[]);
    let own = narrowing(&json!({ "bash": { "allow": ["*"] } }));
    assert_eq!(classify(&shell("curl https://x"), &shared, Some(&own), HOME), said(Tier::Check, UNMATCHED));
    assert_eq!(classify(&shell("hg push origin main"), &shared, Some(&own), HOME), said(Tier::Check, "Matched hg push*"));
    assert_eq!(classify(&shell("hg status"), &shared, Some(&own), HOME).tier, Tier::Allow);
}

// traces: T11 keep "project narrowing"
#[test]
fn a_projects_own_deny_tightens_a_shared_allow() {
    let shared = commands(&["bun *"], &[], &[], &[]);
    let own = narrowing(&json!({ "bash": { "deny": ["bun run deploy*"] } }));
    assert_eq!(classify(&shell("bun run deploy --prod"), &shared, Some(&own), HOME), said(Tier::Deny, "Matched bun run deploy*"));
}

// traces: T11 keep "No rule reads past more than it does"
#[test]
fn a_projects_own_rules_narrow_commands_only_never_a_call_to_a_tool() {
    let shared = tools(&["board.*"]);
    let own = narrowing(&json!({ "tend": { "tend": { "deny": ["board.*"] } } }));
    assert_eq!(classify(&tool("board.patch", json!({})), &shared, Some(&own), HOME).tier, Tier::Allow);
}

// traces: T11 keep "project narrowing"
#[test]
fn a_project_file_that_is_not_well_formed_narrows_nothing_and_one_that_is_reads_only_its_bash_lists() {
    for file in [
        json!(["hg *"]),
        json!({ "bash": "everything" }),
        json!({ "bash": { "deny": "make *" } }),
        json!({ "bash": { "check": [""] } }),
        json!({ "bash": { "allow": [1] } }),
        json!({ "bash": { "pushAllowBranches": "main" } }),
    ] {
        assert_eq!(Rules::narrowing(&file), None, "{file}");
    }
    let own = narrowing(&json!({ "reviewer": {}, "tend": "anything", "bash": { "deny": ["make *"], "models": 3 } }));
    assert_eq!(own, Rules { commands: Tiers { deny: list(&["make *"]), ..Tiers::default() }, ..Rules::default() });
}

// traces: T11 keep "A program's own tool call is judged by the list of its kind (tend.edit, tend.read, tend.mcp, tend.web, tend.other), an edit's or a read's path made absolute in the session's folder (~ the person's home) with its .. taken as written, so {cwd} stands for that folder; a call that names its path unreadably, or another account's ~name, is check."
#[test]
fn a_programs_own_call_is_judged_by_the_list_of_its_kind_its_path_landed_in_the_sessions_folder() {
    let rules = Rules::decode(&json!({
        "tend": {
            "edit": { "allow": ["{cwd}/*", "/tmp/*"], "denyAbsolute": ["*/.env", "~/.ssh/*"] },
            "read": { "allow": ["*"] },
            "other": { "allow": ["TodoWrite *"] }
        }
    }))
    .unwrap();
    let call = |kind: CallKind, subject: Option<&str>| {
        let subject = subject.map(str::to_owned);
        let gated = Gated::Program { tool: "Write".to_owned(), input: json!({}), kind, subject, cwd: PathBuf::from("/work/tend") };
        classify(&self::gated(gated), &rules, None, HOME)
    };
    let unread = said(Tier::Check, "The call names what it acts on in a way the rules cannot read.");

    assert_eq!(call(CallKind::Edit, Some("/work/tend/hello.txt")), said(Tier::Allow, "Matched {cwd}/*"));
    assert_eq!(call(CallKind::Edit, Some("notes/a.md")), said(Tier::Allow, "Matched {cwd}/*"));
    assert_eq!(call(CallKind::Edit, Some("/work/tend/../../etc/hosts")), said(Tier::Check, UNMATCHED));
    assert_eq!(call(CallKind::Edit, Some("/work/tend/.env")), said(Tier::Deny, "Matched absolute deny */.env"));
    assert_eq!(call(CallKind::Edit, Some("/Users/brian/.ssh/config")), said(Tier::Deny, "Matched absolute deny ~/.ssh/*"));
    assert_eq!(call(CallKind::Edit, Some("~/.ssh/config")), said(Tier::Deny, "Matched absolute deny ~/.ssh/*"));
    assert_eq!(call(CallKind::Edit, Some("~")), said(Tier::Check, UNMATCHED));
    assert_eq!(call(CallKind::Edit, Some("~root/.profile")), unread);
    assert_eq!(call(CallKind::Edit, None), unread);
    assert_eq!(call(CallKind::Read, Some("/etc/hosts")), said(Tier::Allow, "Matched *"));
    assert_eq!(call(CallKind::Other, Some("TodoWrite {}")), said(Tier::Allow, "Matched TodoWrite *"));
    assert_eq!(call(CallKind::Mcp, Some("mcp__slack__send {}")), said(Tier::Check, UNMATCHED));
}

// traces: T11 keep "specificity and strictness order"
#[test]
fn the_most_specific_rule_wins_and_at_equal_specificity_deny_beats_check_beats_allow() {
    let rules = standard();
    assert_eq!(classify(&shell("hg status"), &rules, None, HOME), said(Tier::Allow, "Matched hg *"));
    assert_eq!(classify(&shell("hg push origin brian/x"), &rules, None, HOME), said(Tier::Check, "Matched hg push*"));
    assert_eq!(classify(&shell("hg push --force origin main"), &rules, None, HOME), said(Tier::Deny, "Matched hg push --force*"));
    assert_eq!(classify(&shell("curl https://x"), &rules, None, HOME), said(Tier::Check, UNMATCHED));
    let tied = commands(&["make *"], &["make *"], &["make *"], &[]);
    assert_eq!(tier(&tied, "make x"), Tier::Deny);
}

// traces: T11 keep "specificity and strictness order"
#[test]
fn at_equal_specificity_and_tier_the_pattern_listed_first_decides() {
    let rules = commands(&["hg s*", "hg *s"], &[], &[], &[]);
    assert_eq!(classify(&shell("hg status"), &rules, None, HOME), said(Tier::Allow, "Matched hg s*"));
}

// traces: T11 keep "the same segments"
#[test]
fn each_link_of_a_chain_is_judged_on_its_own_and_the_strictest_wins() {
    let rules = standard();
    assert_eq!(classify(&shell("cd /tmp && ls"), &rules, None, HOME), said(Tier::Allow, "Every link of the chain is allowed."));
    assert_eq!(
        classify(&shell("cd /tmp;hg push --force origin main"), &rules, None, HOME),
        said(Tier::Deny, "Matched hg push --force* (segment: hg push --force origin main)")
    );
    assert_eq!(tier(&rules, "ls && curl https://x"), Tier::Check);
}

// traces: T11 keep "the same segments"
#[test]
fn pipes_background_jobs_and_new_lines_split_the_chain_too() {
    let rules = standard();
    assert_eq!(tier(&rules, "ls | sh -c 'curl x'"), Tier::Check);
    assert_eq!(tier(&rules, "ls & curl https://x"), Tier::Check);
    assert_eq!(tier(&rules, "ls\nhg push --force origin main"), Tier::Deny);
    assert_eq!(tier(&rules, "ls | hg status"), Tier::Allow);
}

// traces: T11 keep "unsafe-character check"
#[test]
fn a_substitution_or_file_redirection_is_never_allowed_by_a_pattern() {
    let rules = standard();
    for line in ["ls $(curl x)", "ls `curl x`", "ls <(curl x)", "hg status > ~/.bashrc", "hg status >> /etc/hosts"] {
        assert_eq!(classify(&shell(line), &rules, None, HOME), said(Tier::Check, UNVOUCHED), "{line}");
    }
    assert_eq!(tier(&rules, "hg status 2>&1"), Tier::Allow);
    assert_eq!(tier(&rules, "hg status > /dev/null"), Tier::Allow);
    assert_eq!(tier(&rules, "hg status &>/dev/null"), Tier::Allow);
    assert_eq!(tier(&rules, "hg push --force origin main > /tmp/x"), Tier::Deny);
}

// traces: T11 keep "a redirection is harmless only as a whole word"
#[test]
fn a_redirection_is_harmless_only_as_a_whole_word() {
    let rules = standard();
    for line in [
        "hg status 2>&1x",
        "hg status > /dev/nullX",
        "hg status &>/dev/null.log",
        "hg status >/dev/null/x",
        "hg status >&1.out",
        "hg status >&1\u{a0}x",
        "hg status >&1\u{c}x",
        "hg status >/dev/null\r",
    ] {
        assert_eq!(tier(&rules, line), Tier::Check, "{line:?}");
    }
    assert_eq!(tier(&rules, "hg status >/dev/null 2>&1"), Tier::Allow);
    assert_eq!(tier(&rules, "hg status 2>&1; ls >/dev/null"), Tier::Allow);
    assert_eq!(tier(&rules, "hg status 2>&1|ls"), Tier::Allow);
    assert_eq!(tier(&rules, "hg status 2>&1<in"), Tier::Check, "it reads a file no pattern named");
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn an_absolute_deny_outranks_any_allow() {
    let rules = commands(&["hg push origin brian/*"], &[], &[], &["*:main*"]);
    assert_eq!(classify(&shell("hg push origin brian/x:main"), &rules, None, HOME), said(Tier::Deny, "Matched absolute deny *:main*"));
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn a_cwd_rule_matches_the_calls_own_working_directory() {
    let rules = commands(&["cat {cwd}/*"], &[], &[], &[]);
    assert_eq!(tier(&rules, "cat /work/tend/README.md"), Tier::Allow);
    assert_eq!(tier(&rules, "cat /etc/passwd"), Tier::Check);
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn a_cwd_rule_matches_nothing_when_the_call_has_no_working_directory() {
    assert_eq!(classify(&tool("board.patch", json!({})), &tools(&["*{cwd}*"]), None, HOME), said(Tier::Check, UNMATCHED));
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn a_home_rule_matches_under_the_persons_home() {
    let rules = commands(&["*"], &[], &[], &["~/.config/tend/*"]);
    assert_eq!(classify(&shell("/Users/brian/.config/tend/x.sh"), &rules, None, HOME), said(Tier::Deny, "Matched absolute deny ~/.config/tend/*"));
    assert_eq!(tier(&rules, "/etc/hosts"), Tier::Allow);
}

// traces: T11 keep "No rule reads past more than it does"
#[test]
fn a_tilde_anywhere_but_the_start_of_a_pattern_is_a_plain_character() {
    let rules = commands(&["cat ~/*"], &[], &[], &[]);
    assert_eq!(tier(&rules, "cat ~/notes"), Tier::Allow);
    assert_eq!(tier(&rules, "cat /Users/brian/notes"), Tier::Check);
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn a_question_mark_in_a_pattern_is_a_plain_character() {
    let rules = commands(&["curl 'https://example.com/a?b=1'"], &[], &[], &[]);
    assert_eq!(tier(&rules, "curl 'https://example.com/a?b=1'"), Tier::Allow);
    assert_eq!(tier(&rules, "curl 'https://example.com/b=1'"), Tier::Check);
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn a_chain_is_only_a_shell_idea_a_tool_call_matches_whole() {
    assert_eq!(classify(&tool("board.patch", json!({ "text": "a && b" })), &tools(&["board.*"]), None, HOME).tier, Tier::Allow);
}

// traces: T11 keep "the same segments"
#[test]
fn a_separator_inside_quotes_or_after_a_backslash_does_not_split_the_command() {
    let rules = quoting();
    assert_eq!(classify(&shell("grep -n \"a\\|b\" f"), &rules, None, HOME), said(Tier::Allow, "Matched grep*"));
    assert_eq!(classify(&shell("grep -n 'a|b;c&d' f"), &rules, None, HOME), said(Tier::Allow, "Matched grep*"));
    for line in ["echo \"a;b\"", "echo \"say \\\"x; y\\\"\""] {
        assert_eq!(classify(&shell(line), &rules, None, HOME), said(Tier::Allow, "Matched echo*"), "{line}");
    }
    assert_eq!(classify(&shell("echo a\\;b"), &rules, None, HOME), said(Tier::Check, UNVOUCHED), "one link, whose backslash no pattern can read");
}

// traces: T11 keep "the same segments"
#[test]
fn unquoted_separators_still_split_around_quoted_words_too() {
    let rules = quoting();
    assert_eq!(classify(&shell("grep x; rm -rf y"), &rules, None, HOME), said(Tier::Deny, "Matched rm -rf* (segment: rm -rf y)"));
    assert_eq!(tier(&rules, "grep \"a|b\" f && rm -rf y"), Tier::Deny);
    assert_eq!(tier(&rules, "echo 'x'|rm -rf y"), Tier::Deny);
}

// traces: T11 keep "specificity and strictness order"
#[test]
fn specificity_counts_a_pattern_as_the_ts_safety_measures_its_length() {
    let rules = commands(&["*ab*"], &["*😀*"], &[], &[]);
    assert_eq!(classify(&shell("echo 😀ab"), &rules, None, HOME), said(Tier::Deny, "Matched *😀*"));
}

// traces: T11 keep "the same segments"
#[test]
fn a_link_collapses_only_the_spaces_the_shell_splits_on() {
    let rules = standard();
    assert_eq!(tier(&rules, "hg\u{feff}status"), Tier::Check);
    assert_eq!(tier(&rules, "hg\u{85}status"), Tier::Check);
    assert_eq!(tier(&rules, "hg status\u{feff}2>&1"), Tier::Allow, "the harmless redirection takes the space with it");
    assert_eq!(tier(&rules, "hg status >\u{85}/dev/null"), Tier::Check);
}

// traces: T11 keep "No rule reads past more than it does"
#[test]
fn a_star_never_reaches_across_a_line_separator() {
    for text in ["a\u{2028}b", "a\u{2029}b"] {
        assert_eq!(classify(&tool("board.patch", json!({ "text": text })), &tools(&["board.*"]), None, HOME), said(Tier::Check, UNMATCHED), "{text:?}");
    }
    assert_eq!(classify(&tool("board.patch", json!({ "text": "a\nb" })), &tools(&["board.*"]), None, HOME).tier, Tier::Allow);
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn a_quote_that_spans_a_line_or_ansi_c_quoting_splits_as_if_there_were_no_quotes() {
    let rules = quoting();
    for line in ["echo # '\nrm -rf y\n'", "cat <<EOF\n'\nEOF\nrm -rf y\necho '", "echo \"a\\\nb\"; rm -rf y", "echo $'\\'' ; rm -rf y ; echo '"] {
        assert_eq!(tier(&rules, line), Tier::Deny, "{line:?}");
    }
}

// traces: T11 keep "leaves the line unread as"
#[test]
fn locale_quoting_splits_as_if_there_were_no_quotes_as_ansi_c_quoting_does() {
    assert_eq!(tier(&quoting(), "echo $\"a; rm -rf y\""), Tier::Deny);
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn an_unclosed_quote_splits_as_if_there_were_no_quotes() {
    assert_eq!(tier(&quoting(), "echo \"a; rm -rf y"), Tier::Deny);
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn a_substitution_inside_double_quotes_is_still_not_vouched_for() {
    assert_eq!(tier(&quoting(), "echo \"$(rm -rf y; ls)\""), Tier::Check);
}

fn garden() -> Garden {
    let garden = Garden::new(vec![tool_safety_rules::toolset()], vec![fixture::scarf("gate", &["safety.classify"], Vec::new())]);
    garden.world().env.set("HOME", HOME);
    garden.choose(id("safety.rulesFile"), json!("/home/permissions.json"));
    garden
}

fn write(garden: &Garden, path: &str, text: &str) {
    block_on(garden.world().world.files.write_atomic(Path::new(path), Bytes::from(text.to_owned()))).unwrap_or_else(|error| panic!("{error}"));
}

// traces: T11 keep "project narrowing"
#[test]
fn the_tool_reads_the_shared_file_and_the_rules_of_the_repository_the_command_runs_in() {
    let garden = garden();
    write(&garden, "/home/permissions.json", r#"{ "bash": { "allow": ["make *"] } }"#);
    write(&garden, "/repo/.pi/permissions.json", r#"{ "bash": { "deny": ["make deploy*"] } }"#);
    let cx = garden.wear(&id("gate")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let classify = |input: Value| match block_on(cx.call(&id::<ToolId>("safety.classify"), input)) {
        Answer::Done(done) => (done.fields()["tier"].clone(), done.fields()["reason"].clone()),
        other => panic!("{other:?}"),
    };
    assert_eq!(classify(json!({ "command": "make deploy", "cwd": "/repo" })), (json!("deny"), json!("Matched make deploy*")));
    assert_eq!(classify(json!({ "command": "make deploy", "cwd": "/elsewhere" })).0, json!("allow"));
}

// traces: T11 keep "project narrowing"
#[test]
fn a_repository_file_that_is_not_json_or_not_well_formed_leaves_the_shared_rules_to_decide() {
    let garden = garden();
    write(&garden, "/home/permissions.json", r#"{ "bash": { "allow": ["make *"] } }"#);
    write(&garden, "/broken/.pi/permissions.json", r#"{ "bash": "everything" }"#);
    write(&garden, "/garbled/.pi/permissions.json", "{ not json");
    let cx = garden.wear(&id("gate")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    for cwd in ["/broken", "/garbled"] {
        let answer = block_on(cx.call(&id::<ToolId>("safety.classify"), json!({ "command": "make test", "cwd": cwd })));
        let Answer::Done(done) = answer else { panic!("{answer:?}") };
        assert_eq!((&done.fields()["tier"], &done.fields()["reason"]), (&json!("allow"), &json!("Matched make *")), "{cwd}");
    }
}

// traces: T11 keep "every case of its rules.test.ts passes here"
#[test]
fn the_tool_expands_home_from_the_daemons_environment() {
    let garden = garden();
    write(&garden, "/home/permissions.json", r#"{ "bash": { "allow": ["*"], "denyAbsolute": ["~/.config/tend/*"] } }"#);
    let cx = garden.wear(&id("gate")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let answer = block_on(cx.call(&id::<ToolId>("safety.classify"), json!({ "command": "/Users/brian/.config/tend/x.sh", "cwd": "/repo" })));
    let Answer::Done(done) = answer else { panic!("{answer:?}") };
    assert_eq!(done.fields()["tier"], json!("deny"));
}

// traces: T11 keep "ported and not redesigned"
#[test]
fn without_home_the_tool_refuses_rather_than_let_a_home_rule_match_nothing() {
    for home in [None, Some("")] {
        let garden = Garden::new(vec![tool_safety_rules::toolset()], vec![fixture::scarf("gate", &["safety.classify"], Vec::new())]);
        garden.choose(id("safety.rulesFile"), json!("/home/permissions.json"));
        if let Some(home) = home {
            garden.world().env.set("HOME", home);
        }
        write(&garden, "/home/permissions.json", r#"{ "bash": { "allow": ["*"], "denyAbsolute": ["~/.config/tend/*"] } }"#);
        let cx = garden.wear(&id("gate")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
        let answer = block_on(cx.call(&id::<ToolId>("safety.classify"), json!({ "command": "/Users/brian/.config/tend/x.sh", "cwd": "/repo" })));
        let Answer::Refused(refusal) = answer else { panic!("{home:?}: {answer:?}") };
        assert_eq!((refusal.kind, refusal.why.as_str()), (RefusalKind::Invalid, "Safety needs HOME to expand ~/ in its rules."), "{home:?}");
    }
}
