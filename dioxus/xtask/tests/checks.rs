#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fs;

use tempfile::TempDir;
use xtask::leaks::{self, Kept};
use xtask::traceability::{self, Kind};
use xtask::{boundaries, history, workspace};

const ROOT: &str = r#"
[workspace]
members = ["crates/*", "adapters/*", "tools/*", "scarves/*"]

[workspace.dependencies]
serde = "1"
tend-sdk = { path = "crates/tend-sdk" }
"#;

fn package(name: &str, deps: &str) -> String {
    format!("[package]\nname = \"{name}\"\nversion = \"0.0.0\"\n\n[dependencies]\n{deps}\n")
}

/// A fixture workspace: the root manifest, tend-sdk, and the given files.
fn fixture(files: &[(&str, String)]) -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    let mut all = vec![("Cargo.toml", ROOT.to_owned()), ("crates/tend-sdk/Cargo.toml", package("tend-sdk", ""))];
    all.extend(files.iter().cloned());
    for (path, text) in all {
        let path = dir.path().join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }
    dir
}

fn boundaries_of(files: &[(&str, String)]) -> Vec<String> {
    let dir = fixture(files);
    boundaries::check(&workspace::load(dir.path()).unwrap())
}

fn leaks_of(files: &[(&str, String)], kept: &str) -> Vec<String> {
    let dir = fixture(files);
    leaks::check(&workspace::load(dir.path()).unwrap(), &Kept::parse(kept).unwrap())
}

#[test]
fn a_scarf_on_tend_sdk_and_a_tool_passes_boundaries() {
    let found = boundaries_of(&[
        ("tools/hours/Cargo.toml", package("hours", "tend-sdk.workspace = true\nserde.workspace = true")),
        ("scarves/builder/Cargo.toml", package("builder", "tend-sdk.workspace = true\nhours = { path = \"../../tools/hours\" }")),
    ]);
    assert_eq!(found, Vec::<String>::new());
}

// traces: C4 not "KI-B"
#[test]
fn a_scarf_that_depends_on_another_scarf_fails_boundaries() {
    let found = boundaries_of(&[
        ("scarves/builder/Cargo.toml", package("builder", "tend-sdk.workspace = true")),
        ("scarves/reviewer/Cargo.toml", package("reviewer", "builder = { path = \"../builder\" }")),
    ]);
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].starts_with("scarves/reviewer depends on scarves/builder"), "{found:?}");
}

#[test]
fn a_tool_that_depends_on_a_scarf_fails_boundaries() {
    let found = boundaries_of(&[
        ("scarves/builder/Cargo.toml", package("builder", "tend-sdk.workspace = true")),
        ("tools/github/Cargo.toml", package("github", "builder = { path = \"../../scarves/builder\" }")),
    ]);
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].contains("a tool never depends on a scarf"));
}

#[test]
fn a_tool_depends_only_on_tend_sdk_and_other_tools() {
    let found = boundaries_of(&[
        ("crates/tend-wire/Cargo.toml", package("tend-wire", "")),
        ("tools/github/Cargo.toml", package("github", "tend-sdk.workspace = true\ntend-wire = { path = \"../../crates/tend-wire\" }")),
        ("tools/pr/Cargo.toml", package("pr", "tend-sdk.workspace = true\ngithub = { path = \"../github\" }")),
    ]);
    assert_eq!(found, vec!["tools/github depends on crates/tend-wire: a tool depends only on tend-sdk and other tools".to_owned()]);
}

#[test]
fn tend_sdk_depends_only_on_tend_wire_and_tend_world() {
    let sdk = "tend-wire = { path = \"../tend-wire\" }\ntend-world = { path = \"../tend-world\" }\ntend-client = { path = \"../tend-client\" }";
    let found = boundaries_of(&[
        ("crates/tend-sdk/Cargo.toml", package("tend-sdk", sdk)),
        ("crates/tend-wire/Cargo.toml", package("tend-wire", "")),
        ("crates/tend-world/Cargo.toml", package("tend-world", "")),
        ("crates/tend-client/Cargo.toml", package("tend-client", "")),
    ]);
    assert_eq!(found, vec!["crates/tend-sdk depends on crates/tend-client: tend-sdk depends only on tend-wire and tend-world".to_owned()]);
}

#[test]
fn nothing_depends_on_tend_app_or_on_the_acceptance_crate() {
    let root = ROOT.replace("\"scarves/*\"]", "\"scarves/*\", \"tests/acceptance\"]");
    let found = boundaries_of(&[
        ("Cargo.toml", root),
        ("crates/tend-app/Cargo.toml", package("tend-app", "")),
        ("crates/tend-helper/Cargo.toml", package("tend-helper", "tend-app = { path = \"../tend-app\" }")),
        ("crates/tend-daemon/Cargo.toml", package("tend-daemon", "acceptance = { path = \"../../tests/acceptance\" }")),
        ("tests/acceptance/Cargo.toml", package("acceptance", "tend-daemon = { path = \"../../crates/tend-daemon\" }")),
    ]);
    assert_eq!(
        found,
        vec![
            "crates/tend-daemon depends on tests/acceptance: nothing depends on tests/acceptance".to_owned(),
            "crates/tend-helper depends on crates/tend-app: nothing depends on tend-app, the app's root".to_owned(),
        ]
    );
}

#[test]
fn a_third_party_crate_outside_the_workspace_dependencies_fails_boundaries() {
    let found =
        boundaries_of(&[("crates/tend-x/Cargo.toml", package("tend-x", "serde.workspace = true\nregex = \"1\"\nown = { git = \"https://example.com/own\" }"))]);
    assert_eq!(found.len(), 2, "{found:?}");
    assert!(found.iter().all(|f| f.contains("is not in [workspace.dependencies]")));
}

const ONLY_THE_DAEMON_ON_AN_ADAPTER: &str =
    "only tend-daemon (R2) depends on an adapter; a core crate's [dev-dependencies] may name the adapter of a port it uses";

#[test]
fn an_adapter_is_reached_only_from_the_daemon_root_and_depends_only_on_port_crates_and_tend_world() {
    let to_git = "git = { path = \"../../adapters/git\" }";
    let found = boundaries_of(&[
        ("crates/tend-repo/Cargo.toml", package("tend-repo", "")),
        ("crates/tend-world/Cargo.toml", package("tend-world", "")),
        ("crates/tend-wire/Cargo.toml", package("tend-wire", "")),
        ("adapters/git/Cargo.toml", package("git", "tend-repo = { path = \"../../crates/tend-repo\" }\ntend-world = { path = \"../../crates/tend-world\" }")),
        ("adapters/zellij/Cargo.toml", package("zellij", "tend-wire = { path = \"../../crates/tend-wire\" }")),
        ("crates/tend-daemon/Cargo.toml", package("tend-daemon", to_git)),
        ("crates/tend-app/Cargo.toml", package("tend-app", to_git)),
        ("crates/tend-sessions/Cargo.toml", package("tend-sessions", to_git)),
    ]);
    assert_eq!(
        found,
        vec![
            format!("crates/tend-app depends on adapters/git: {ONLY_THE_DAEMON_ON_AN_ADAPTER}"),
            format!("crates/tend-sessions depends on adapters/git: {ONLY_THE_DAEMON_ON_AN_ADAPTER}"),
            "adapters/zellij depends on crates/tend-wire: an adapter depends only on its port crate and tend-world".to_owned(),
        ]
    );
}

#[test]
fn a_core_crates_tests_may_run_on_the_adapter_of_a_port_it_uses_and_nothing_else_reaches_an_adapter() {
    let root = ROOT.replace("\"scarves/*\"]", "\"scarves/*\", \"tests/acceptance\"]");
    let tests_on = |deps: &str, dev_deps: &str| format!("{deps}\n\n[dev-dependencies]\n{dev_deps}");
    let (repo, git) = ("tend-repo = { path = \"../tend-repo\" }", "git = { path = \"../../adapters/git\" }");
    let found = boundaries_of(&[
        ("Cargo.toml", root),
        ("crates/tend-repo/Cargo.toml", package("tend-repo", "")),
        ("crates/tend-terminal/Cargo.toml", package("tend-terminal", "")),
        ("adapters/git/Cargo.toml", package("git", "tend-repo = { path = \"../../crates/tend-repo\" }")),
        ("adapters/zellij/Cargo.toml", package("zellij", "tend-terminal = { path = \"../../crates/tend-terminal\" }")),
        ("crates/tend-worktrees/Cargo.toml", package("tend-worktrees", &tests_on(repo, git))),
        ("crates/tend-sessions/Cargo.toml", package("tend-sessions", &format!("{repo}\n{git}"))),
        ("crates/tend-mail/Cargo.toml", package("tend-mail", &tests_on(repo, "zellij = { path = \"../../adapters/zellij\" }"))),
        ("crates/tend-files/Cargo.toml", package("tend-files", &tests_on("", &format!("{repo}\n{git}")))),
        ("tests/acceptance/Cargo.toml", package("acceptance", &tests_on("tend-repo = { path = \"../../crates/tend-repo\" }", git))),
    ]);
    assert_eq!(
        found,
        [
            format!("crates/tend-files depends on adapters/git: {ONLY_THE_DAEMON_ON_AN_ADAPTER}"),
            format!("crates/tend-mail depends on adapters/zellij: {ONLY_THE_DAEMON_ON_AN_ADAPTER}"),
            format!("crates/tend-sessions depends on adapters/git: {ONLY_THE_DAEMON_ON_AN_ADAPTER}"),
            format!("tests/acceptance depends on adapters/git: {ONLY_THE_DAEMON_ON_AN_ADAPTER}"),
        ]
    );
}

#[test]
fn a_tool_that_runs_git_push_fails_leaks_and_the_git_adapter_may() {
    let push = "pub fn go() { let _ = std::process::Command::new(\"git\").args([\"push\", \"origin\"]); }".to_owned();
    let found = leaks_of(
        &[
            ("tools/push/Cargo.toml", package("push", "")),
            ("tools/push/src/lib.rs", push.clone()),
            ("adapters/git/Cargo.toml", package("git", "")),
            ("adapters/git/src/lib.rs", push),
        ],
        "",
    );
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].starts_with("tools/push/src/lib.rs: runs `git push`"));
}

#[test]
fn prefix_and_fixture_pass_leaks_while_a_bare_fix_fails() {
    assert!(leaks::words_in("let prefix = fixture(); // a fixed prefix").is_empty());
    assert_eq!(leaks::words_in("fn fix() {}"), vec![(1, "fix")]);
    assert_eq!(leaks::words_in("struct TicketId;\nlet open_prs = 2;\n// see GitHub"), vec![(1, "ticket"), (2, "pr"), (3, "github")]);
    assert!(leaks::words_in("linear-gradient, a reviewer, the leader").is_empty());

    let core = |text: &str| vec![("crates/tend-x/Cargo.toml", package("tend-x", "")), ("crates/tend-x/src/lib.rs", text.to_owned())];
    assert!(leaks_of(&core("pub fn prefix_fixture() {}"), "").is_empty());
    let found = leaks_of(&core("pub fn fix() {}"), "");
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].starts_with("crates/tend-x/src/lib.rs:1: `fix` in a core crate"));
}

#[test]
fn a_kept_word_needs_the_reason_it_is_kept() {
    assert!(Kept::parse("[tend-x]\nfix = \"\"").is_err());
    let files = vec![("crates/tend-x/Cargo.toml", package("tend-x", "")), ("crates/tend-x/src/lib.rs", "pub fn fix() {}".to_owned())];
    assert!(leaks_of(&files, "[tend-x]\nfix = \"the wire names this verb\"").is_empty());
    assert_eq!(leaks_of(&files, "[tend-y]\nfix = \"another crate's reason\"").len(), 1);
}

#[test]
fn reading_the_real_clock_or_sleeping_outside_the_worlds_real_adapter_fails_leaks() {
    let clock = "pub fn late() -> bool { std::time::Instant::now().elapsed().as_secs() > 1 }".to_owned();
    let found = leaks_of(
        &[
            ("crates/tend-x/Cargo.toml", package("tend-x", "")),
            ("crates/tend-x/src/lib.rs", clock.clone()),
            ("crates/tend-x/tests/slow.rs", "async fn t() { tokio::time::sleep(d).await }".to_owned()),
            ("crates/tend-world/Cargo.toml", package("tend-world", "")),
            ("crates/tend-world/src/real.rs", clock),
        ],
        "",
    );
    assert_eq!(found.len(), 2, "{found:?}");
    assert!(found.iter().all(|f| f.starts_with("crates/tend-x/") && f.contains("reads the real clock")));
}

#[test]
fn drawing_from_the_systems_random_source_outside_the_worlds_real_adapter_fails_leaks() {
    for line in ["let key = EphemeralSecret::random(&mut OsRng);", "getrandom::fill(&mut nonce)?;"] {
        assert_eq!(leaks::ambient_in(line), vec![1], "random bytes outside the world's Random: {line}");
    }
}

#[test]
fn an_ignored_test_outside_a_manual_lane_fails_leaks_and_the_manual_lane_marker_is_no_leaked_word() {
    let tests = "#[test]\n#[ignore = \"manual lane: runs a real daemon\"]\nfn a() {}\n#[test]\n#[ignore]\nfn b() {}\n";
    let found = leaks_of(&[("crates/tend-x/Cargo.toml", package("tend-x", "")), ("crates/tend-x/tests/t.rs", tests.to_owned())], "");
    assert_eq!(found, vec!["crates/tend-x/tests/t.rs:5: an ignored test outside a manual lane (`#[ignore = \"manual lane: ...\"]`)".to_owned()]);
}

#[test]
fn a_scarf_change_that_touches_a_core_crate_fails_scarf_diff_unless_it_only_lists_the_scarf_in_the_daemon_root() {
    let paths = |ps: &[&str]| ps.iter().map(|p| (*p).to_owned()).collect::<Vec<_>>();
    assert_eq!(history::scarf_diff(&paths(&["scarves/builder/src/lib.rs", "crates/tend-daemon/src/main.rs", "Cargo.lock"])), Vec::<String>::new());
    let found = history::scarf_diff(&paths(&["tools/github/src/lib.rs", "crates/tend-sdk/src/lib.rs"]));
    assert_eq!(found.len(), 1);
    assert!(found[0].starts_with("crates/tend-sdk/src/lib.rs"));
    assert!(history::scarf_diff(&paths(&["crates/tend-sdk/src/lib.rs"])).is_empty(), "a core-only change is not a scarf change");
}

const MARK: &str = "// traces: ";

const CARDS: &str = "### Contracts\n\n#### Z1 `zed` · core · S · wave 0a\n\n- Must keep: The `zed` answer is one shape.\n- Test: a zed survives a restart.\n- Must not migrate: KI-99: zeds that drop input\n\n#### Z2 `other` · core · S\n\n- Must keep: something else that says \"until you sign in\"\n";

// traces: C4 keep "cargo xtask traceability maps every Must keep and Test bullet"
#[test]
fn traceability_maps_each_bullet_to_its_tests_and_fails_on_orphans_and_stray_traces() {
    let bullets = traceability::bullets(CARDS);
    assert_eq!(bullets.len(), 4);
    assert_eq!((bullets[0].module.as_str(), bullets[0].kind, bullets[0].text.as_str()), ("Z1", Kind::Keep, "The zed answer is one shape."));

    let source = format!(
        "{MARK}Z1 keep \"zed answer is one shape\"\n{MARK}Z1 not \"KI-99\"\n#[test]\nfn one_shape() {{}}\n\n{MARK}Z1 test \"survives a restart\"\n#[tokio::test(flavor = \"multi_thread\")]\nasync fn survives() {{}}\n"
    );
    let (traces, errors) = traceability::traces("z.rs", &source);
    assert!(errors.is_empty(), "{errors:?}");
    let report = traceability::check(&bullets, &traces, &["Z1".to_owned()]);
    assert!(report.orphans.is_empty() && report.errors.is_empty(), "{report:?}");
    assert_eq!(report.map.iter().map(|(_, tests)| tests.join(",")).collect::<Vec<_>>(), ["one_shape", "survives", "one_shape"]);

    let report = traceability::check(&bullets, &traces[..1], &["Z1".to_owned(), "Z2".to_owned()]);
    let orphans: Vec<_> = report.orphans.iter().map(|b| (b.module.as_str(), b.kind)).collect();
    assert_eq!(orphans, [("Z1", Kind::Test), ("Z2", Kind::Keep)]);

    let stray = format!("{MARK}Z1 keep \"no such words\"\n#[test]\nfn stray() {{}}\n{MARK}Z1 keep \"one shape\"\nfn not_a_test() {{}}\n");
    let (traces, errors) = traceability::traces("z.rs", &stray);
    assert_eq!(errors.len(), 1, "a trace above a non-test was accepted");
    assert_eq!(traceability::check(&bullets, &traces, &[]).errors.len(), 1, "a trace matching no bullet was accepted");
    assert!(traceability::check(&bullets, &traces, &["Z2".to_owned()]).errors.is_empty(), "Z1's stray trace failed Z2's check");

    let quoting = format!("{MARK}Z2 keep \"says \\\"until you sign in\\\"\"\n#[test]\nfn quoting() {{}}\n");
    let (traces, errors) = traceability::traces("z.rs", &quoting);
    assert!(errors.is_empty(), "{errors:?}");
    let report = traceability::check(&bullets, &traces, &["Z2".to_owned()]);
    assert!(report.errors.is_empty() && report.orphans.is_empty(), "a trace quoting the bullet's own quotes was refused: {report:?}");
}

// traces: C4 keep "cargo xtask edge-tests fails when a commit whose subject starts"
#[test]
fn edge_tests_fail_an_edge_commit_that_touches_more_than_edge_tests_and_any_ignored_edge_test() {
    let touched = |ps: &[&str]| ps.iter().map(|p| (*p).to_owned()).collect::<Vec<_>>();
    assert!(history::edge_commit("a1", "test(edge): K1 edges from K2", &touched(&["crates/tend-wire/tests/edge_from_K2.rs"])).is_empty());
    let found =
        history::edge_commit("b2", "test(edge): K1 edges from K2", &touched(&["crates/tend-wire/tests/edge_from_K2.rs", "crates/tend-wire/src/lib.rs"]));
    assert_eq!(found, vec!["b2 \"test(edge): K1 edges from K2\" touches crates/tend-wire/src/lib.rs, which is not an edge test".to_owned()]);
    assert!(history::edge_commit("c3", "feat(rust): anything", &touched(&["crates/tend-wire/src/lib.rs"])).is_empty());
    assert!(!history::is_edge_test("crates/tend-wire/src/edge_from_K2.rs") && !history::is_edge_test("edge_from_K2.rs"));

    assert_eq!(history::ignored_edge_tests("e.rs", "#[test]\n#[ignore = \"manual lane: x\"]\nfn a() {}"), vec!["e.rs:2: an edge test is ignored".to_owned()]);
}
