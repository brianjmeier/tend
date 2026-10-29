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
fn traceability_names_every_unbuilt_d1_bullet_as_an_orphan() {
    let out = xtask(&["traceability", "D1"]);

    assert_eq!(out.status.code(), Some(1), "{}", said(&out));
    let said = said(&out);
    assert!(said.contains("content key"), "the Must keep on the run journal is an orphan: {said}");
    assert!(said.contains("re-serializes only what changed"), "the commit-size Test is an orphan: {said}");
    assert!(said.contains("Lock contract"), "the lock Test is an orphan: {said}");
}

#[test]
fn traceability_does_not_ask_a_test_for_a_must_not_migrate_bullet() {
    let out = xtask(&["traceability", "D34"]);

    assert_eq!(out.status.code(), Some(1), "{}", said(&out));
    let findings = String::from_utf8_lossy(&out.stderr);
    assert!(findings.contains("newcomer that fails health"), "D34's Test is an orphan: {findings}");
    assert!(!findings.contains("A handover from the TS daemon"), "a Must not migrate bullet is no orphan: {findings}");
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
