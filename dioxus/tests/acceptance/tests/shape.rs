#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fs;
use std::path::{Path, PathBuf};

use acceptance::scenarios::ALL;
use acceptance::{ModuleId, waits_on};

fn here(path: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join(path)
}

fn sources() -> Vec<(PathBuf, String)> {
    let files = ["src", "tests"].into_iter().flat_map(|dir| fs::read_dir(here(dir)).unwrap().flatten().map(|entry| entry.path()));
    files.filter(|path| path.extension().is_some_and(|extension| extension == "rs")).map(|path| (path.clone(), fs::read_to_string(path).unwrap())).collect()
}

// traces: C9 not "A scenario ported from the Bun suite"
#[test]
fn every_scenario_names_known_issues_groups_and_takes_no_bun_tests_name() {
    let issues = fs::read_to_string(here("../../../backlog/rust-rewrite/known-issues.md")).unwrap();
    let groups: Vec<&str> = issues.lines().filter_map(|line| line.strip_prefix("### ")?.split_once(". ").map(|(group, _)| group)).collect();
    let bun = fs::read_dir(here("../../../tests/acceptance")).into_iter().flatten().flatten();
    let bun: Vec<String> = bun.filter_map(|entry| entry.file_name().to_str()?.strip_suffix(".test.ts").map(|stem| stem.replace('-', "_"))).collect();

    for scenario in ALL {
        assert!(scenario.groups.iter().all(|group| groups.contains(&group.0)), "{} names a group known-issues lacks", scenario.name);
        assert!(!bun.iter().any(|stem| stem == scenario.name), "{} is a Bun test's name", scenario.name);
    }
}

// traces: C9 not "a scenario #[ignore]d instead of waiting on its module"
#[test]
fn every_scenario_has_a_test_that_waits_on_its_modules_and_none_is_ignored() {
    let ignore = concat!("#[", "ignore");
    let tests = fs::read_to_string(here("tests/scenarios.rs")).unwrap();

    assert!(sources().iter().all(|(_, text)| !text.lines().any(|line| line.trim_start().starts_with(ignore))));
    assert!(ALL.iter().all(|scenario| tests.contains(&format!("fn {}()", scenario.name))));
    assert_eq!(waits_on(&[ModuleId("D5"), ModuleId("D26")], &[ModuleId("D5")]), [ModuleId("D26")]);
    assert_eq!(waits_on(&[ModuleId("D5")], &[ModuleId("D5")]), []);
}

// `tend_line` is the phone's wire, as `tend_client` is the Mac's.
const REACHABLE: [&str; 7] = ["tend_client", "tend_line", "tend_link", "tend_programs", "tend_repo", "tend_wire", "tend_world"];

fn crates_named(text: &str) -> Vec<String> {
    text.split(|c: char| !(c.is_alphanumeric() || c == '_' || c == '-'))
        .filter(|word| word.len() > "tend_".len() && (word.starts_with("tend_") || word.starts_with("tend-")))
        .map(|word| word.replace('-', "_"))
        .collect()
}

// traces: C9 not "a scenario that reaches past the wire into a module"
#[test]
fn scenarios_reach_the_daemon_only_through_the_wire_and_the_fakes() {
    let manifest = fs::read_to_string(here("Cargo.toml")).unwrap();
    // The harness composes R2 with the cancel table's scarves, written on the SDK, and the lane
    // runs R2's binaries as processes.
    let scenarios = sources().into_iter().filter(|(path, _)| !path.ends_with("src/harness.rs") && !path.ends_with("src/lane.rs"));

    let (daemon, sdk) = (concat!("tend", "_daemon"), concat!("tend", "_sdk"));
    let depended: Vec<String> = crates_named(&manifest).into_iter().filter(|name| name != daemon && name != sdk).collect();
    assert!(depended.iter().all(|name| REACHABLE.contains(&name.as_str())), "{depended:?}");
    for (path, text) in scenarios {
        let named = crates_named(&text);
        assert!(named.iter().all(|name| REACHABLE.contains(&name.as_str())), "{}: {named:?}", path.display());
    }
}
