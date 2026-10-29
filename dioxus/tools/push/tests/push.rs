#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;

use futures::executor::block_on;
use push::{PushHow, SquashHow, push, squash};
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Branch, CommitId, Exit, Output, Script};
use tend_sdk::{Answer, Cx, Done, Hand, MachineId, Push, Refusal, RefusalKind, RosterEntry, ScarfId, ToolId, WorkState};

fn garden() -> Garden {
    Garden::new(vec![push::toolset()], vec![fixture::scarf("builder", &["push", "squash"], Vec::new())])
}

fn wear(garden: &Garden) -> Cx {
    garden.wear(&"builder".parse::<ScarfId>().unwrap()).unwrap()
}

fn how(branch: &str, lease: Option<&str>) -> PushHow {
    PushHow { branch: branch.to_owned(), lease: lease.map(str::to_owned) }
}

const LEASE: &str = "0123456789abcdef0123456789abcdef01234567";

// traces: T13 not "spawned by the tool"
#[test]
fn a_push_goes_through_the_repository_port_and_spawns_no_git() {
    let garden = garden();
    let cx = wear(&garden);

    block_on(push(&cx, how("brian/feature", Some(LEASE))));

    let pushes: Vec<Push> = garden.record().pushes.into_iter().map(|(_, pushed)| pushed).collect();
    let expected = Push { to: Branch::parse("brian/feature").unwrap().refname(), lease: Some(CommitId::parse(LEASE).unwrap()) };
    assert_eq!(pushes, vec![expected]);
    assert!(garden.world().processes.ran().is_empty());
}

#[test]
fn a_push_without_a_lease_asks_for_a_fast_forward_only() {
    let garden = garden();

    block_on(push(&wear(&garden), how("brian/feature", None)));

    assert_eq!(garden.record().pushes[0].1.lease, None);
}

#[test]
fn the_push_is_made_in_the_callers_hand() {
    let garden = garden();
    let cx = wear(&garden);

    block_on(push(&cx, how("brian/feature", None)));

    assert_eq!(garden.record().pushes[0].0, cx.caller().who.clone());
}

#[test]
fn a_bad_branch_name_is_refused_and_nothing_is_pushed() {
    let garden = garden();

    let answer = block_on(push(&wear(&garden), how("two..dots", None)));

    assert!(matches!(answer, Answer::Refused(ref refusal) if refusal.kind == RefusalKind::Invalid), "{answer:?}");
    assert!(garden.record().pushes.is_empty());
}

#[test]
fn a_bad_lease_is_refused_and_nothing_is_pushed() {
    let garden = garden();

    let answer = block_on(push(&wear(&garden), how("brian/feature", Some("not a commit"))));

    assert!(matches!(answer, Answer::Refused(ref refusal) if refusal.kind == RefusalKind::Invalid), "{answer:?}");
    assert!(garden.record().pushes.is_empty());
}

const WORKTREE: &str = "/work/brian-feature";

/// A builder whose roster entry works in `WORKTREE`, and git scripted to answer `git`.
fn squashing(git: Output) -> (Garden, Cx) {
    let garden = garden();
    let cx = wear(&garden);
    let Hand::Session(me) = cx.caller().who.clone() else { panic!("a worn scarf is a session") };
    garden.roster().put(RosterEntry {
        id: me,
        callsign: "brisk-otter".to_owned(),
        scarf: cx.caller().scarf.clone(),
        garden: cx.caller().garden.clone(),
        host: MachineId::parse("mac").unwrap(),
        worktree: Some(PathBuf::from(WORKTREE)),
        state: WorkState::Idle,
        parent: None,
    });
    garden.world().processes.script("git", Script::Ends(git));
    (garden, cx)
}

fn exited(code: i32, stdout: &str, stderr: &str) -> Output {
    Output { exit: Exit::Code(code), stdout: stdout.as_bytes().to_vec().into(), stderr: stderr.as_bytes().to_vec().into() }
}

fn ran(garden: &Garden) -> Vec<(Vec<String>, PathBuf)> {
    garden.world().processes.ran().into_iter().map(|cmd| (cmd.args, cmd.cwd)).collect()
}

fn one(base: &str) -> SquashHow {
    SquashHow { base: base.to_owned(), message: "One commit".to_owned() }
}

#[test]
fn a_squash_rewrites_the_branch_in_the_callers_own_worktree_onto_its_fork_point() {
    let (garden, cx) = squashing(exited(0, "f0rk\n", ""));

    let answer = block_on(squash(&cx, one("origin/main")));

    assert_eq!(answer, Answer::Done(Done::new("squashed", "f0rk")));
    let args = |line: &[&str]| (line.iter().map(|arg| (*arg).to_owned()).collect::<Vec<_>>(), PathBuf::from(WORKTREE));
    assert_eq!(
        ran(&garden),
        vec![args(&["merge-base", "HEAD", "origin/main"]), args(&["reset", "--soft", "f0rk"]), args(&["commit", "--no-verify", "-m", "One commit"])]
    );
    assert!(garden.record().pushes.is_empty());
}

#[test]
fn a_failed_git_step_refuses_with_gits_words_and_runs_no_further() {
    let (garden, cx) = squashing(exited(128, "", "fatal: Not a valid object name origin/nope\n"));

    let answer = block_on(squash(&cx, one("origin/nope")));

    assert_eq!(
        answer,
        Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: "git merge-base failed: fatal: Not a valid object name origin/nope".to_owned() })
    );
    assert_eq!(ran(&garden).len(), 1);
}

#[test]
fn a_session_with_no_worktree_on_the_roster_cannot_squash_and_runs_nothing() {
    let garden = garden();

    let answer = block_on(squash(&wear(&garden), one("origin/main")));

    assert!(matches!(answer, Answer::Refused(ref refusal) if refusal.kind == RefusalKind::Unreachable), "{answer:?}");
    assert!(garden.world().processes.ran().is_empty());
}

#[test]
fn a_squash_takes_no_worktree_from_the_caller() {
    let (garden, cx) = squashing(exited(0, "f0rk\n", ""));
    let squash: ToolId = "squash".parse().unwrap();

    let answer = block_on(cx.call(&squash, json!({ "base": "origin/main", "message": "One commit", "worktree": "/elsewhere" })));

    assert!(matches!(answer, Answer::Refused(ref refusal) if refusal.kind == RefusalKind::Invalid), "{answer:?}");
    assert!(garden.world().processes.ran().is_empty());
}

#[test]
fn a_bad_base_is_refused_and_runs_nothing() {
    let (garden, cx) = squashing(exited(0, "f0rk\n", ""));

    let answer = block_on(squash(&cx, one("--upload-pack=evil")));

    assert!(matches!(answer, Answer::Refused(ref refusal) if refusal.kind == RefusalKind::Invalid), "{answer:?}");
    assert!(garden.world().processes.ran().is_empty());
}
