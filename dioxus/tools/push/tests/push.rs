#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use push::{PushHow, push};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Branch, CommitId};
use tend_sdk::{Answer, Cx, Push, RefusalKind, ScarfId};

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

// traces: T13 keep "Push finds its caller's worktree by the caller's id"
#[test]
fn the_push_is_made_in_the_callers_hand_and_names_no_worktree_or_callsign() {
    let garden = garden();
    let cx = wear(&garden);
    let squatter = serde_json::json!({ "branch": "brian/feature", "lease": null, "session": "brisk-otter" });

    block_on(push(&cx, how("brian/feature", None)));
    let named = block_on(cx.call(&"push".parse().unwrap(), squatter));

    assert_eq!(garden.record().pushes[0].0, cx.caller().who.clone());
    assert!(matches!(named, Answer::Refused(ref refusal) if refusal.kind == RefusalKind::Invalid), "{named:?}");
    assert_eq!(garden.record().pushes.len(), 1);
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
