#![allow(clippy::expect_used)]

//! K8 (state, boot and handover) across C4's edge: the checks K8's crates and
//! cards are held to, run as `cargo xtask` runs them, on this workspace.

use std::path::Path;
use std::process::{Command, Output};

fn xtask(args: &[&str]) -> Output {
    let dioxus = Path::new(env!("CARGO_MANIFEST_DIR")).parent().expect("xtask sits in the workspace");
    Command::new(env!("CARGO_BIN_EXE_xtask")).args(args).current_dir(dioxus).output().expect("xtask runs")
}

fn said(out: &Output) -> String {
    format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr))
}

#[test]
fn traceability_passes_d1_with_every_bullet_mapped_to_its_test() {
    let out = xtask(&["traceability", "D1"]);

    assert_eq!(out.status.code(), Some(0), "{}", said(&out));
    let said = said(&out);
    assert!(said.contains("content key"), "the Must keep on the run journal is named with its test: {said}");
    assert!(said.contains("re-serializes only what changed"), "the commit-size Test is named with its tests: {said}");
    assert!(said.contains("Lock contract"), "the lock Test is named with its tests: {said}");
}

#[test]
fn traceability_does_not_ask_a_test_for_a_must_not_migrate_bullet() {
    let card =
        "#### D99 `boot` · core · M · wave 4\n\n- Test: every session returns to its prior state.\n- Must not migrate: KI-8: boot order from module init\n";

    let report = xtask::traceability::check(&xtask::traceability::bullets(card), &[], &["D99".to_owned()]);

    let orphans: Vec<&str> = report.orphans.iter().map(|b| b.text.as_str()).collect();
    assert_eq!(orphans, ["every session returns to its prior state."], "only the Test is an orphan, never the Must not migrate line");
}

#[test]
fn traceability_keeps_one_modules_orphans_out_of_anothers() {
    let out = xtask(&["traceability", "D7"]);

    let said = said(&out);
    assert!(said.contains("executor-stall watch"), "D7's Must keep is an orphan: {said}");
    assert!(!said.contains("Lock contract"), "D1's bullets are not D7's: {said}");
}

#[test]
fn traceability_of_a_module_no_card_names_does_not_pass() {
    let out = xtask(&["traceability", "D99"]);

    assert_ne!(out.status.code(), Some(0), "a mistyped module must not read as fully traced: {}", said(&out));
}

#[test]
fn traceability_of_the_checks_and_the_acceptance_crate_passes() {
    let out = xtask(&["traceability", "C4", "C9"]);

    assert_eq!(out.status.code(), Some(0), "{}", said(&out));
}

#[test]
fn boundaries_passes_on_this_workspace() {
    let out = xtask(&["boundaries"]);

    assert_eq!(out.status.code(), Some(0), "{}", said(&out));
}

#[test]
fn leaks_passes_on_this_workspace() {
    let out = xtask(&["leaks"]);

    assert_eq!(out.status.code(), Some(0), "{}", said(&out));
}

#[test]
fn leaks_finds_a_real_timeout_or_interval_a_handover_or_a_window_could_wait_on() {
    for line in ["let health = tokio::time::timeout(deadline, parts.health()).await;", "let mut window = tokio::time::interval(SIXTY_SECONDS);"] {
        assert!(!xtask::leaks::ambient_in(line).is_empty(), "a real timer outside the world's Timers: {line}");
    }
}

#[test]
fn leaks_finds_ids_minted_outside_the_worlds_id_source() {
    assert!(!xtask::leaks::ambient_in("let run = uuid::Uuid::new_v4();").is_empty(), "uuid v4 is a workspace dependency and bypasses World::ids");
}

#[test]
fn the_workspace_declares_the_bench_crate_d1s_wall_time_lane_runs_on() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().expect("xtask sits in the workspace");
    let manifest: toml::Table = std::fs::read_to_string(root.join("Cargo.toml")).expect("the root manifest").parse().expect("toml");
    let declared = manifest["workspace"]["dependencies"].as_table().expect("[workspace.dependencies]");

    assert!(declared.contains_key("criterion"), "D1's card puts wall time in a criterion bench, and no builder adds a crate");
}
