//! The plan grid's entries (A15): `Grid`, `Note` and `Press`, drawn from the view fixture's grid.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render, rule};
use tend_app::catalog::grid::{Grid, GridProps, GridView, Move, moved};
use tend_app::catalog::{Show, ShowProps};
use tend_view::{BoardPath, View};
use tend_wire::next::Note;

const VIEWS: &str = include_str!("../../tend-wire/fixtures/next/view.json");
const SHEET: &str = include_str!("../src/catalog/regions.css");

fn fixture_grid() -> GridView {
    let views: Vec<View> = serde_json::from_str(VIEWS).unwrap();
    views.into_iter().find_map(|view| if let View::Grid(grid) = view { Some(grid) } else { None }).unwrap()
}

fn shown(grid: GridView) -> El {
    render(Grid, GridProps { grid, corner: String::new() }, BoardPath::home())
}

fn by_role<'a>(page: &'a El, role: &str) -> Vec<&'a El> {
    page.all().into_iter().filter(|el| el.attr("role") == Some(role)).collect()
}

#[test]
fn the_grid_is_a_role_grid_with_a_header_row_and_a_row_per_drawn_row() {
    let page = shown(fixture_grid());

    assert_eq!(by_role(&page, "grid").len(), 1);
    assert_eq!(by_role(&page, "row").len(), 3);
    let labels: Vec<_> = page.with("data-label").iter().map(|el| el.words()).collect();
    assert_eq!((labels.len(), &labels[..2]), (3, &["Spec".to_owned(), "Build".to_owned()][..]));
}

#[test]
fn what_is_drawn_beside_a_column_label_shows_beside_it_and_nothing_beside_one_without() {
    let page = shown(fixture_grid());

    let columns = page.with("data-column");
    let beside = |column: &El| column.with("data-view").iter().map(|el| el.attr("data-view").unwrap().to_owned()).collect::<Vec<_>>();
    assert!(beside(columns[0]).is_empty());
    assert_eq!(beside(columns[1]), ["setting", "prose"]);
}

#[test]
fn a_rows_header_holds_its_title_then_what_is_drawn_beside_it_each_droppable_whole_then_its_press_and_menu() {
    let page = shown(fixture_grid());

    let head = by_role(&page, "rowheader")[0];
    let order: Vec<_> = head
        .children
        .iter()
        .map(|child| if child.attr("data-tip-scope").is_some() { &child.children[0] } else { child })
        .map(|child| child.attrs.iter().find(|(name, _)| name.starts_with("data-")).map(|(name, _)| name.as_str()).unwrap())
        .collect();
    assert_eq!(order, ["data-title", "data-beside", "data-row-press", "data-row-menu"]);
    let title = head.with("data-title")[0];
    assert_eq!(head.tip_of(title).map(|tip| (tip.attr("data-tip"), tip.attr("data-tip-shows"))), Some((Some("Refund webhook"), Some("when-cut"))));
    assert_eq!(head.with("data-beside-mark").iter().map(|el| el.words()).collect::<Vec<_>>(), ["In Progress", "payments", "Ana"]);
    assert_eq!(head.with("data-row-press")[0].words(), "Open");
    let menu = &head.with("data-row-menu")[0];
    let more = menu.tagged("button")[0];
    assert_eq!((more.attr("aria-label"), more.attr("aria-haspopup")), (Some("More for Refund webhook"), Some("menu")));
}

#[test]
fn a_row_with_no_press_and_an_empty_menu_draws_neither() {
    let page = shown(fixture_grid());

    let head = by_role(&page, "rowheader")[1];
    assert_eq!(head.words(), "Card retries");
    assert!(head.with("data-row-press").is_empty() && head.with("data-row-menu").is_empty());
}

#[test]
fn every_cell_draws_through_the_catalog_and_only_the_first_is_a_tab_stop() {
    let page = shown(fixture_grid());

    let cells = by_role(&page, "gridcell");
    assert_eq!(cells.len(), 4);
    assert_eq!(cells.iter().map(|cell| cell.attr("tabindex").unwrap()).collect::<Vec<_>>(), ["0", "-1", "-1", "-1"]);
    assert_eq!(cells[1].with("data-view")[0].attr("data-view"), Some("face"));
}

#[test]
fn arrows_move_the_tab_stop_a_cell_at_a_time_and_stop_at_the_edges() {
    assert_eq!(moved((0, 0), Move::Right, 2, 3), (0, 1));
    assert_eq!(moved((0, 2), Move::Right, 2, 3), (0, 2));
    assert_eq!(moved((0, 1), Move::Down, 2, 3), (1, 1));
    assert_eq!(moved((1, 1), Move::Down, 2, 3), (1, 1));
    assert_eq!(moved((1, 1), Move::Up, 2, 3), (0, 1));
    assert_eq!(moved((0, 0), Move::Up, 2, 3), (0, 0));
    assert_eq!(moved((0, 0), Move::Left, 2, 3), (0, 0));
    assert_eq!(moved((1, 1), Move::RowEnd, 2, 3), (1, 2));
    assert_eq!(moved((1, 2), Move::RowStart, 2, 3), (1, 0));
}

// traces: A15 keep "At about 740 px the first column keeps at least 12ch and its title truncates with an ellipsis; chips, tags and author shrink and drop whole before the title; column labels never wrap; the row press and ⋯ never run off the right edge; under 640 px the row stacks with an icon-only press and ⋯"
#[test]
fn the_title_keeps_12ch_and_truncates_last_beside_marks_drop_whole_first_labels_never_wrap_and_rows_stack_under_640px() {
    // A contract pin on the sheet: layout at 740 and 390 px is the WebKit run's, which no
    // `cargo test` can run; these rules are what that run would measure.
    assert!(rule("[role=\"rowheader\"]", SHEET).contains("min-width: 12ch"));
    let title = rule("[data-title]", SHEET);
    assert!(title.contains("min-width: 12ch") && title.contains("text-overflow: ellipsis") && title.contains("white-space: nowrap"));
    let beside = rule("[data-beside]", SHEET);
    assert!(beside.contains("flex: 0 1000 auto") && beside.contains("flex-wrap: wrap") && beside.contains("overflow: hidden"));
    assert!(rule("[data-beside-mark]", SHEET).contains("flex: none"));
    assert!(rule("[data-row-menu]", SHEET).contains("flex: none"));
    assert!(rule("[role=\"columnheader\"]", SHEET).contains("white-space: nowrap"));
    let phone = include_str!("../src/board/phone.css");
    let narrow = &phone[phone.find("@container grid (width < 640px)").unwrap()..];
    assert!(narrow.contains("[role=\"grid\"] {\n    display: flex;\n    flex-direction: column;"));
    assert!(narrow.contains("grid-template-columns: repeat(var(--grid-columns), minmax(0, 1fr));"), "a row's cells are its track's segments");
}

#[test]
fn a_note_says_who_when_and_what() {
    let note = Note { by: "Tendy".to_owned(), at: "2026-10-28T10:40:00Z".parse().unwrap(), text: "stepped in: restarted quiet-heron".to_owned() };

    let page = render(Show, ShowProps { view: View::Note(note) }, BoardPath::home());

    assert_eq!(page.with("data-by")[0].words(), "Tendy");
    assert_eq!(page.tagged("time")[0].attr("datetime"), Some("2026-10-28T10:40:00Z"));
    assert_eq!(page.words(), "Tendy 2026-10-28T10:40:00Z stepped in: restarted quiet-heron");
}
