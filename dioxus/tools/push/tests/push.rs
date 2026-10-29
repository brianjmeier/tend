#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use push::{PushHow, push};
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Branch, CommitId};
use tend_sdk::{Answer, Cx, Push, RefusalKind, ScarfId, ToolId};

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

#[test]
fn squash_refuses_until_it_can_reach_the_callers_worktree_and_runs_nothing() {
    let garden = garden();
    let squash: ToolId = "squash".parse().unwrap();

    let answer = block_on(wear(&garden).call(&squash, json!({ "base": "main", "message": "One commit" })));

    assert!(matches!(answer, Answer::Refused(ref refusal) if refusal.kind == RefusalKind::Unreachable), "{answer:?}");
    assert!(garden.world().processes.ran().is_empty());
}
