#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

use futures::executor::block_on;
use plan::{CellRef, Settle, board, claim, grid, rail, settle, start};
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::wire::{Chip, Face};
use tend_sdk::{Answer, Brief, Cx, Hand, RefusalKind, ScarfId, View, WorkState};

const PICKS: [&str; 6] = ["plan.start", "plan.rail", "plan.claim", "plan.settle", "plan.board", "plan.ledger"];

fn scarf(id: &str) -> ScarfId {
    id.parse().unwrap()
}

/// A plan scarf and a lander picking every plan tool, a builder to start, and `build` on Auto.
fn garden() -> Garden {
    let scarves = vec![fixture::scarf("plan", &PICKS, Vec::new()), fixture::scarf("lander", &PICKS, Vec::new()), fixture::scarf("builder", &[], Vec::new())];
    let garden = Garden::new(vec![plan::toolset()], scarves);
    garden.choose(plan::auto_id(), json!(["build"]));
    garden
}

fn wear(garden: &Garden, id: &str) -> Cx {
    garden.wear(&scarf(id)).unwrap()
}

fn cell(ticket: &str, step: &str) -> CellRef {
    CellRef { route: "garden/plan".to_owned(), ticket: ticket.to_owned(), step: step.to_owned() }
}

fn started(answer: &Answer) -> String {
    let Answer::Done(done) = answer else { panic!("{answer:?}") };
    done.fields().values().next().unwrap().as_str().unwrap().to_owned()
}

// traces: T6 keep "A start records its holder in the same step as the spawn"
// traces: T6 not "a spawn whose holder record a cancelled pass never wrote (UPK-179)"
#[test]
fn a_start_records_its_holder_with_the_spawn() {
    let garden = garden();
    let cx = wear(&garden, "plan");

    let answer = block_on(start(&cx, &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1.")));

    let session = started(&answer);
    let held = block_on(board(&cx, "garden/plan")).unwrap().held;
    assert_eq!(held.len(), 1);
    assert_eq!(held[0].holder, Hand::Session(session.parse().unwrap()));
    assert_eq!(garden.record().starts.len(), 1);
}

// traces: T6 keep "a live session already named for the cell is adopted, never a second one started"
#[test]
fn a_second_start_on_a_held_cell_adopts_its_holder() {
    let garden = garden();
    let first = block_on(start(&wear(&garden, "plan"), &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1.")));

    let second = block_on(start(&wear(&garden, "lander"), &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1.")));

    assert_eq!(second, Answer::Done(tend_sdk::Done::new("adopted", started(&first))));
    assert_eq!(garden.record().starts.len(), 1);
}

// traces: T6 keep "recording the same holder twice is a no-op"
#[test]
fn claiming_a_cell_twice_is_a_no_op() {
    let garden = garden();
    let cx = wear(&garden, "plan");
    let first = block_on(claim(&cx, &cell("THE-1", "spec"))).unwrap();
    garden.world().clock.advance(Duration::from_secs(60));

    let again = block_on(claim(&cx, &cell("THE-1", "spec"))).unwrap();

    assert_eq!(again, first);
    assert_eq!(block_on(board(&cx, "garden/plan")).unwrap().held.len(), 1);
}

// traces: T6 not "`isBusy`/`isNotClaimedByAnother` for our own agents"
#[test]
fn a_cell_held_by_another_is_refused_naming_who_and_since() {
    let garden = garden();
    let holder = wear(&garden, "plan");
    block_on(claim(&holder, &cell("THE-1", "spec"))).unwrap();

    let refusal = block_on(claim(&wear(&garden, "lander"), &cell("THE-1", "spec"))).unwrap_err();

    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert_eq!(refusal.why, "THE-1 at spec is held by session-1 since 2026-01-05T09:00:00Z");
}

#[test]
fn one_holder_per_ticket_and_step_so_another_step_is_free() {
    let garden = garden();
    block_on(claim(&wear(&garden, "plan"), &cell("THE-1", "spec"))).unwrap();

    let other_step = block_on(claim(&wear(&garden, "lander"), &cell("THE-1", "build")));

    assert!(other_step.is_ok());
}

#[test]
fn a_settle_releases_its_holder_in_the_same_transition() {
    let garden = garden();
    let cx = wear(&garden, "plan");
    block_on(claim(&cx, &cell("THE-1", "spec"))).unwrap();

    block_on(settle(&cx, &cell("THE-1", "spec"), Settle::Done));

    let after = block_on(board(&cx, "garden/plan")).unwrap();
    assert!(after.held.is_empty());
    assert_eq!(after.settled.len(), 1);
    assert!(block_on(claim(&wear(&garden, "lander"), &cell("THE-1", "spec"))).is_ok());
}

#[test]
fn settling_a_cell_nobody_holds_is_refused() {
    let garden = garden();

    let answer = block_on(settle(&wear(&garden, "plan"), &cell("THE-1", "spec"), Settle::Done));

    assert!(matches!(answer, Answer::Refused(refusal) if refusal.why == "nobody holds THE-1 at spec"));
}

// traces: T6 test "A hand-off whose holder is gone starts a new holder or revives an archived one, never a standing refusal"
#[test]
fn a_cell_whose_holder_is_gone_starts_a_new_holder() {
    let garden = garden();
    let cx = wear(&garden, "plan");
    let first = started(&block_on(start(&cx, &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1."))));
    block_on(settle(&cx, &cell("THE-1", "build"), Settle::Gone));

    let second = block_on(start(&cx, &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1.")));

    assert_ne!(started(&second), first);
    assert_eq!(garden.record().starts.len(), 2);
}

// traces: T6 not "KI-15: parks counted as give-ups"
#[test]
fn a_park_never_counts_as_giving_up() {
    let garden = garden();
    let cx = wear(&garden, "plan");
    let here = cell("THE-1", "build");
    for settled in [
        Settle::Parked { waits_for: "the checker".to_owned() },
        Settle::Parked { waits_for: "a usage limit".to_owned() },
        Settle::GaveBack { why: "tests red".to_owned() },
    ] {
        block_on(claim(&cx, &here)).unwrap();
        block_on(settle(&cx, &here, settled));
    }

    let after = block_on(board(&cx, "garden/plan")).unwrap();

    assert_eq!(after.give_ups("THE-1", "build"), 1);
}

#[test]
fn a_tendy_starts_work_only_in_a_column_on_auto() {
    let garden = garden();
    let cx = wear(&garden, "plan");

    let refused = block_on(start(&cx, &cell("THE-1", "review"), &scarf("builder"), &Brief::new("Review THE-1.")));

    assert!(matches!(refused, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied));
    assert_eq!((block_on(rail(&cx, "build")), block_on(rail(&cx, "review"))), (Ok(true), Ok(false)));
    assert!(garden.record().starts.is_empty());
}

#[test]
fn the_grid_shows_each_holder_and_how_each_cell_settled() {
    let garden = garden();
    let cx = wear(&garden, "plan");
    let builder = started(&block_on(start(&cx, &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1."))));
    block_on(claim(&cx, &cell("THE-2", "spec"))).unwrap();
    block_on(settle(&cx, &cell("THE-2", "spec"), Settle::Parked { waits_for: "the person".to_owned() }));

    let drawn = grid(&block_on(board(&cx, "garden/plan")).unwrap(), &["THE-1".to_owned(), "THE-2".to_owned()], &["spec".to_owned(), "build".to_owned()]);

    assert_eq!(drawn.columns, vec!["spec", "build"]);
    assert_eq!(drawn.rows[0].cells, vec![View::Chip(Chip { state: WorkState::Idle }), View::Face(Face { session: builder.parse().unwrap() })]);
    assert_eq!(drawn.rows[1].cells[0], View::Chip(Chip { state: WorkState::Waits { for_step: "the person".to_owned() } }));
}
