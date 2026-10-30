#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use push::{SquashHow, squash};
use serde_json::json;
use tend_sdk::testing::{Garden, Squashed, fixture};
use tend_sdk::world::Branch;
use tend_sdk::{Answer, Cx, RefusalKind, ScarfId, ToolId};

fn garden() -> Garden {
    Garden::new(vec![push::toolset()], vec![fixture::scarf("builder", &["squash"], Vec::new())])
}

fn wear(garden: &Garden) -> Cx {
    garden.wear(&"builder".parse::<ScarfId>().unwrap()).unwrap()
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
fn a_squash_goes_through_the_repository_port_and_never_spawns_git_in_the_worktree() {
    let garden = garden();
    let cx = wear(&garden);

    let answer = block_on(squash(&cx, one("main")));

    let Answer::Done(done) = &answer else { panic!("{answer:?}") };
    assert!(done.fields().contains_key("squashed"));
    assert!(garden.world().processes.ran().is_empty());
    assert_eq!(
        garden.record().squashes,
        vec![Squashed { by: cx.caller().who.clone(), base: Branch::parse("main").unwrap(), message: "One commit".to_owned() }]
    );
    assert!(garden.record().pushes.is_empty());
}

#[test]
fn a_squash_takes_no_worktree_from_the_caller() {
    let garden = garden();
    let cx = wear(&garden);
    let squash: ToolId = "squash".parse().unwrap();

    let answer = block_on(cx.call(&squash, json!({ "base": "main", "message": "One commit", "worktree": "/elsewhere" })));

    assert_eq!(refused(&answer), RefusalKind::Invalid);
    assert!(garden.record().squashes.is_empty());
}

#[test]
fn a_bad_base_is_refused_and_nothing_is_squashed() {
    let garden = garden();
    let cx = wear(&garden);

    let answer = block_on(squash(&cx, one("--upload-pack=evil")));

    assert_eq!(refused(&answer), RefusalKind::Invalid);
    assert!(garden.record().squashes.is_empty());
}
