#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;

use futures::executor::block_on;
use push::{SquashHow, squash};
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Cx, Hand, MachineId, RefusalKind, RosterEntry, ScarfId, ToolId, WorkState};

fn garden() -> Garden {
    Garden::new(vec![push::toolset()], vec![fixture::scarf("builder", &["squash"], Vec::new())])
}

fn builder() -> ScarfId {
    "builder".parse().unwrap()
}

/// A builder whose roster entry works in a worktree on this machine.
fn squashing() -> (Garden, Cx) {
    let garden = garden();
    let cx = garden.wear(&builder()).unwrap();
    let Hand::Session(me) = cx.caller().who.clone() else { panic!("a worn scarf is a session") };
    garden.roster().put(RosterEntry {
        id: me,
        callsign: "brisk-otter".to_owned(),
        scarf: cx.caller().scarf.clone(),
        garden: cx.caller().garden.clone(),
        host: MachineId::parse("mac").unwrap(),
        worktree: Some(PathBuf::from("/work/brian-feature")),
        state: WorkState::Idle,
        parent: None,
    });
    (garden, cx)
}

fn one(base: &str) -> SquashHow {
    SquashHow { base: base.to_owned(), message: "One commit".to_owned() }
}

fn refused(answer: &Answer) -> RefusalKind {
    let Answer::Refused(refusal) = answer else { panic!("{answer:?}") };
    refusal.kind.clone()
}

// traces: T13 keep "Squash commits through the git adapter's runner (P6), never by spawning git in the worktree"
#[test]
fn a_squash_never_spawns_git_in_the_worktree() {
    let (garden, cx) = squashing();

    let answer = block_on(squash(&cx, one("main")));

    assert_eq!(refused(&answer), RefusalKind::Unreachable);
    assert!(garden.world().processes.ran().is_empty());
    assert!(garden.record().pushes.is_empty());
}

#[test]
fn a_squash_takes_no_worktree_from_the_caller() {
    let (garden, cx) = squashing();
    let squash: ToolId = "squash".parse().unwrap();

    let answer = block_on(cx.call(&squash, json!({ "base": "main", "message": "One commit", "worktree": "/elsewhere" })));

    assert_eq!(refused(&answer), RefusalKind::Invalid);
    assert!(garden.world().processes.ran().is_empty());
}

#[test]
fn a_bad_base_is_refused() {
    let (_, cx) = squashing();

    let answer = block_on(squash(&cx, one("--upload-pack=evil")));

    assert_eq!(refused(&answer), RefusalKind::Invalid);
}

#[test]
fn only_a_session_squashes() {
    let garden = garden();
    let person = garden.wear_as(&builder(), Hand::Person).unwrap();

    let answer = block_on(squash(&person, one("main")));

    assert_eq!(refused(&answer), RefusalKind::Denied);
}
