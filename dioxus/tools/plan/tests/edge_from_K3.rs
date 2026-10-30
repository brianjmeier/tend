//! K3's edge tests on T6 -> A15: what the plan grid region (A15) needs from the grid T6 draws.
//! A15 renders a `role=grid` with a sticky first column and roving focus, so the grid must be
//! rectangular and in the order the board names; it draws faces live from the app's data, so a
//! held cell names only its holder's session; and it shows how a cell settled, so a settled cell
//! carries that in entries the catalog knows.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use plan::{CellRef, Settle, board, claim, grid, settle, start};
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::wire::{Face, Grid};
use tend_sdk::{Answer, Brief, Cx, Hand, ScarfId, View};
use tickets::TicketRow;

const PICKS: [&str; 5] = ["plan.start", "plan.rail", "plan.claim", "plan.settle", "plan.board"];
const ROUTE: &str = "garden/plan";

fn scarf(id: &str) -> ScarfId {
    id.parse().unwrap()
}

fn garden() -> Garden {
    let scarves = vec![fixture::scarf("plan", &PICKS, Vec::new()), fixture::scarf("builder", &[], Vec::new())];
    let garden = Garden::new(vec![plan::toolset()], scarves);
    garden.choose(plan::columns_id(), json!({ "build": { "auto": true, "scarf": "builder" } }));
    garden
}

fn session(garden: &Garden) -> Cx {
    garden.wear(&scarf("plan")).unwrap()
}

fn cell(ticket: &str, step: &str) -> CellRef {
    CellRef { route: ROUTE.to_owned(), ticket: ticket.to_owned(), step: step.to_owned() }
}

fn names(items: &[&str]) -> Vec<String> {
    items.iter().map(|item| (*item).to_owned()).collect()
}

fn drawn(cx: &Cx, route: &str) -> Grid {
    let board = block_on(board(cx, route)).unwrap();
    let columns = cx.setting(&plan::columns_id()).unwrap();
    let rows: Vec<TicketRow> = names(&["THE-1", "THE-2"])
        .into_iter()
        .map(|id| TicketRow { identifier: id.clone(), title: id, url: String::new(), state: "Todo".to_owned(), priority: 0, project: None, assignee: None })
        .collect();
    grid(&board, &columns, &rows, &names(&["spec", "build", "review"]))
}

fn at<'a>(grid: &'a Grid, ticket: &str, step: &str) -> &'a View {
    let row = grid.rows.iter().find(|row| row.header == ticket).unwrap();
    let column = grid.columns.iter().position(|column| column.label == step).unwrap();
    &row.cells[column]
}

fn face_of(cx: &Cx) -> View {
    let Hand::Session(session) = cx.caller().who.clone() else { panic!("not a session") };
    View::Face(Face { session })
}

fn any(view: &View, found: &dyn Fn(&View) -> bool) -> bool {
    found(view)
        || match view {
            View::Stack(v) => v.items.iter().any(|item| any(item, found)),
            View::Row(v) => v.items.iter().any(|item| any(item, found)),
            View::Card(v) => v.items.iter().any(|item| any(item, found)),
            View::List(v) => v.items.iter().any(|item| any(item, found)),
            View::Grid(v) => v.rows.iter().flat_map(|row| &row.cells).any(|item| any(item, found)),
            _ => false,
        }
}

fn has_face(view: &View) -> bool {
    any(view, &|view| matches!(view, View::Face(_)))
}

fn has_unknown(view: &View) -> bool {
    any(view, &|view| matches!(view, View::Unknown(_)))
}

fn says(view: &View, words: &str) -> bool {
    serde_json::to_string(view).unwrap().contains(words)
}

#[test]
fn the_grid_has_one_column_per_step_and_one_full_row_per_ticket_in_order() {
    let garden = garden();
    let cx = session(&garden);

    let grid = drawn(&cx, ROUTE);

    assert_eq!(grid.columns.iter().map(|column| column.label.clone()).collect::<Vec<_>>(), names(&["spec", "build", "review"]));
    assert_eq!(grid.rows.iter().map(|row| row.header.clone()).collect::<Vec<_>>(), names(&["THE-1", "THE-2"]));
    assert!(grid.rows.iter().all(|row| row.cells.len() == grid.columns.len()));
}

#[test]
fn a_free_cell_is_an_entry_the_catalog_knows() {
    let garden = garden();
    let cx = session(&garden);

    let grid = drawn(&cx, ROUTE);

    assert!(grid.rows.iter().flat_map(|row| &row.cells).all(|cell| !has_unknown(cell) && !has_face(cell)));
}

// traces: C2 keep "A drawn face names only its session"
#[test]
fn a_held_cell_draws_only_its_holders_face() {
    let garden = garden();
    let cx = session(&garden);
    block_on(claim(&cx, &cell("THE-1", "build"))).unwrap();

    let grid = drawn(&cx, ROUTE);

    assert_eq!(at(&grid, "THE-1", "build"), &face_of(&cx));
    assert!(!has_face(at(&grid, "THE-1", "spec")));
    assert!(!has_face(at(&grid, "THE-2", "build")));
}

// traces: T6 keep "A start records its holder in the same step as the spawn"
#[test]
fn a_start_on_an_auto_column_shows_the_started_session_on_the_next_read() {
    let garden = garden();
    let cx = session(&garden);

    let answer = block_on(start(&cx, &cell("THE-2", "build"), &scarf("builder"), &Brief::new("Build THE-2.")));

    let Answer::Done(done) = answer else { panic!("{answer:?}") };
    let started = done.fields().values().next().unwrap().as_str().unwrap().to_owned();
    let View::Face(face) = at(&drawn(&cx, ROUTE), "THE-2", "build").clone() else { panic!("no face") };
    assert_eq!(face.session.to_string(), started);
}

#[test]
fn a_settle_takes_the_holder_off_the_cell_on_the_next_read() {
    let garden = garden();
    let cx = session(&garden);
    block_on(claim(&cx, &cell("THE-1", "build"))).unwrap();

    let answer = block_on(settle(&cx, &cell("THE-1", "build"), Settle::Done));

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    let shown = at(&drawn(&cx, ROUTE), "THE-1", "build").clone();
    assert!(!has_face(&shown), "{shown:?}");
    assert!(!has_unknown(&shown), "{shown:?}");
}

#[test]
fn a_given_back_cell_says_why() {
    let garden = garden();
    let cx = session(&garden);
    block_on(claim(&cx, &cell("THE-1", "review"))).unwrap();

    block_on(settle(&cx, &cell("THE-1", "review"), Settle::GaveBack { why: "the spec contradicts the ticket".to_owned() }));

    let shown = at(&drawn(&cx, ROUTE), "THE-1", "review").clone();
    assert!(says(&shown, "the spec contradicts the ticket"), "{shown:?}");
    assert!(!has_unknown(&shown), "{shown:?}");
}

#[test]
fn a_parked_cell_says_what_it_waits_for() {
    let garden = garden();
    let cx = session(&garden);
    block_on(claim(&cx, &cell("THE-2", "spec"))).unwrap();

    block_on(settle(&cx, &cell("THE-2", "spec"), Settle::Parked { waits_for: "the design review on Friday".to_owned() }));

    let shown = at(&drawn(&cx, ROUTE), "THE-2", "spec").clone();
    assert!(says(&shown, "the design review on Friday"), "{shown:?}");
    assert!(!has_unknown(&shown), "{shown:?}");
}

#[test]
fn a_new_holder_shows_over_the_cells_last_settle() {
    let garden = garden();
    let first = session(&garden);
    let second = session(&garden);
    block_on(claim(&first, &cell("THE-1", "build"))).unwrap();
    block_on(settle(&first, &cell("THE-1", "build"), Settle::GaveBack { why: "out of my depth".to_owned() }));

    block_on(claim(&second, &cell("THE-1", "build"))).unwrap();

    let shown = at(&drawn(&second, ROUTE), "THE-1", "build").clone();
    assert!(any(&shown, &|view| view == &face_of(&second)), "{shown:?}");
    assert!(!any(&shown, &|view| view == &face_of(&first)), "{shown:?}");
}

#[test]
fn a_cell_the_person_holds_is_shown_without_a_session_face() {
    let garden = garden();
    let person = garden.wear_as(&scarf("plan"), Hand::Person).unwrap();
    block_on(claim(&person, &cell("THE-2", "review"))).unwrap();

    let grid = drawn(&person, ROUTE);
    let shown = at(&grid, "THE-2", "review");

    assert!(!has_face(shown), "{shown:?}");
    assert!(!has_unknown(shown), "{shown:?}");
    assert_ne!(shown, at(&grid, "THE-1", "review"), "a held cell reads as a free one");
}

#[test]
fn holdings_outside_the_named_tickets_and_steps_add_no_cells() {
    let garden = garden();
    let cx = session(&garden);
    block_on(claim(&cx, &cell("THE-9", "build"))).unwrap();
    block_on(claim(&cx, &cell("THE-1", "deploy"))).unwrap();

    let grid = drawn(&cx, ROUTE);

    assert_eq!(grid.rows.len(), 2);
    assert!(grid.rows.iter().all(|row| row.cells.len() == 3));
    assert!(grid.rows.iter().flat_map(|row| &row.cells).all(|cell| !has_face(cell)));
}

// traces: T6 keep "a board read touches only its own route"
#[test]
fn a_grid_shows_only_its_own_routes_holders() {
    let garden = garden();
    let cx = session(&garden);
    block_on(claim(&cx, &CellRef { route: "garden/other".to_owned(), ticket: "THE-1".to_owned(), step: "build".to_owned() })).unwrap();

    let grid = drawn(&cx, ROUTE);

    assert!(grid.rows.iter().flat_map(|row| &row.cells).all(|cell| !has_face(cell)));
}

#[test]
fn the_drawn_grid_crosses_the_wire_as_the_same_grid() {
    let garden = garden();
    let cx = session(&garden);
    block_on(claim(&cx, &cell("THE-1", "build"))).unwrap();
    block_on(claim(&cx, &cell("THE-2", "spec"))).unwrap();
    block_on(settle(&cx, &cell("THE-2", "spec"), Settle::GaveBack { why: "blocked".to_owned() }));
    let sent = View::Grid(drawn(&cx, ROUTE));

    let received: View = serde_json::from_value(serde_json::to_value(&sent).unwrap()).unwrap();

    assert_eq!(received, sent);
    assert!(!has_unknown(&received));
}
