#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{agent, garden, refused};
use futures::executor::block_on;
use serde_json::json;
use tend_sdk::{GardenId, RefusalKind, SettingId};

const HERE: GardenId = GardenId::from_static("garden");
const ELSEWHERE: GardenId = GardenId::from_static("elsewhere");

#[test]
fn a_placement_answers_the_prs_new_to_their_garden_and_placing_them_again_answers_none() {
    let garden = garden();
    let cx = agent(&garden);

    let first = block_on(pr::place(&cx, "o/r", &HERE, &[1, 2], &[]));
    let again = block_on(pr::place(&cx, "o/r", &HERE, &[1, 2, 3], &[]));

    assert_eq!(first, Ok(vec![1, 2]));
    assert_eq!(again, Ok(vec![3]));
    assert_eq!(block_on(pr::placed(&cx, "o/r")), Ok(vec![1, 2, 3]));
}

#[test]
fn a_pr_no_longer_listed_leaves_its_garden_and_one_skipped_this_tick_keeps_its_place_but_is_never_placed_new() {
    let garden = garden();
    let cx = agent(&garden);
    block_on(pr::place(&cx, "o/r", &HERE, &[1, 2], &[])).unwrap();

    let next = block_on(pr::place(&cx, "o/r", &HERE, &[3], &[2, 4]));

    assert_eq!(next, Ok(vec![3]));
    assert_eq!(block_on(pr::placed(&cx, "o/r")), Ok(vec![2, 3]));
}

#[test]
fn a_garden_reads_only_the_prs_placed_in_it() {
    let garden = garden();
    let cx = agent(&garden);
    block_on(pr::place(&cx, "o/r", &ELSEWHERE, &[1], &[])).unwrap();

    assert_eq!(block_on(pr::placed(&cx, "o/r")), Ok(Vec::new()), "the caller's garden is {HERE}; o/r's PRs are placed in {ELSEWHERE}");
}

#[test]
fn moving_a_repository_to_another_garden_places_each_of_its_prs_there_anew() {
    let garden = garden();
    let cx = agent(&garden);
    block_on(pr::place(&cx, "o/r", &ELSEWHERE, &[1, 2], &[])).unwrap();

    assert_eq!(block_on(pr::place(&cx, "o/r", &HERE, &[1, 2], &[])), Ok(vec![1, 2]));
}

#[test]
fn a_helper_reads_the_prs_placed_in_the_garden_above_its_planters_own() {
    let garden = garden();
    block_on(pr::place(&agent(&garden), "o/r", &HERE, &[1], &[])).unwrap();
    let helper = garden.wear_helper(&"builder".parse().unwrap(), &"s-planter".parse().unwrap()).unwrap();

    assert_eq!(block_on(pr::placed(&helper, "o/r")), Ok(vec![1]));
}

// traces: T3 not "KI-5 (UPK-64): a verb that forgot scoping"
#[test]
fn placing_or_reading_the_placements_of_a_repository_tend_does_not_manage_is_denied() {
    let garden = garden();
    let cx = agent(&garden);
    garden.choose(SettingId::parse("github.repositories").unwrap(), json!(["x/y"]));

    let place = refused(block_on(pr::place(&cx, "o/r", &HERE, &[1], &[])).unwrap_err());
    let placed = refused(block_on(pr::placed(&cx, "o/r")).unwrap_err());

    assert_eq!(place.kind, RefusalKind::Denied);
    assert_eq!(placed.kind, RefusalKind::Denied);
}
