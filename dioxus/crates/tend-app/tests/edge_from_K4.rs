//! K4's edge into A4 `board`: A23 `phone` opens a board path from a deep link and runs at phone
//! width; A22 `pairing` raises its notices under the route. What K4 needs from the board, from its
//! card and K2's ledger alone.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render};
use tend_app::board::{Board, Route, TopBar};
use tend_view::{BoardPath, Filled, Shown, Subject, Template, View};
use tend_wire::next::Heading;

fn subject(text: &str) -> Subject {
    serde_json::from_value(serde_json::json!(text)).unwrap_or_else(|_| panic!("{text} is not a subject"))
}

fn garden(id: &str) -> Subject {
    Subject::Garden(id.parse().unwrap())
}

fn agent(session: &str) -> Subject {
    Subject::Agent(session.parse().unwrap())
}

/// What a deep link to `subjects` leaves on the root path: Home, then each board in turn.
fn deep_link(subjects: &[Subject]) -> BoardPath {
    let mut path = BoardPath::home();
    subjects.iter().cloned().for_each(|s| path.open(s));
    path
}

fn heading(text: &str) -> View {
    View::Heading(Heading { text: text.to_owned(), level: 2 })
}

/// Three regions listed `wide`, `side`, `foot`, which stack `foot`, `wide`, `side`.
fn phone_template() -> Template {
    serde_json::from_value(serde_json::json!({
        "id": "edge-phone",
        "locked": false,
        "regions": [
            { "id": "wide", "source": "drawn", "area": { "columns": [1, 3], "rows": [1, 2] }, "stacked": 2 },
            { "id": "side", "source": "drawn", "area": { "columns": [3, 4], "rows": [1, 2] }, "stacked": 3 },
            { "id": "foot", "source": "drawn", "area": { "columns": [1, 4], "rows": [2, 3] }, "stacked": 1 },
        ]
    }))
    .unwrap()
}

fn filled(template: Template, regions: &[&str]) -> Filled {
    let views = regions.iter().map(|id| (id.parse().unwrap(), Shown::View(heading(id)))).collect();
    Filled { template, views }
}

fn regions(page: &El) -> Vec<String> {
    page.with("data-region").iter().map(|el| el.attr("data-region").unwrap().to_owned()).collect()
}

fn crumbs(page: &El) -> Vec<&El> {
    page.with("data-crumb")
}

#[test]
fn a_deep_link_to_an_agent_shows_home_its_garden_and_the_agent_as_crumbs() {
    let path = deep_link(&[garden("payments"), agent("s-bold-finch")]);
    let page = render(TopBar, tend_app::board::TopBarProps { path: path.clone(), asks: 0, working: 0 }, path);
    let crumbs = crumbs(&page);
    let words: Vec<String> = crumbs.iter().map(|el| el.words()).collect();
    assert_eq!(words, ["Home", "Payments", "bold-finch"]);
    assert_eq!(crumbs[2].attr("aria-current"), Some("page"), "the deep-linked board is the open one");
    assert!(crumbs[..2].iter().all(|el| el.tag == "button"), "each board above the linked one rises when pressed");
}

#[test]
fn a_deep_link_to_a_board_the_data_does_not_hold_still_draws_its_crumb() {
    let path = deep_link(&[agent("s-long-gone")]);
    let page = render(TopBar, tend_app::board::TopBarProps { path: path.clone(), asks: 0, working: 0 }, path);
    let words: Vec<String> = crumbs(&page).iter().map(|el| el.words()).collect();
    assert_eq!(words.len(), 2);
    assert!(words[1].contains("s-long-gone"), "a linked board the phone has no data for is named by its id, got {words:?}");
}

#[test]
fn a_deep_link_to_a_board_already_on_the_path_rises_to_it() {
    let mut path = deep_link(&[garden("payments"), agent("s-bold-finch")]);
    path.open(garden("payments"));
    assert_eq!(path.subjects(), [Subject::Home, garden("payments")]);
    path.open(Subject::Home);
    assert_eq!(path.subjects(), [Subject::Home]);
}

#[test]
fn a_deep_link_to_home_or_settings_is_a_path_like_any_other() {
    let path = deep_link(&[subject("settings")]);
    assert_eq!(path.subjects(), [Subject::Home, Subject::Settings]);
    assert_eq!(deep_link(&[subject("home")]).subjects(), [Subject::Home]);
}

#[test]
fn the_route_shows_the_board_path_a_deep_link_wrote_to_the_root_context() {
    let path = deep_link(&[garden("payments")]);
    let page = render(Route, tend_app::board::RouteProps { board: filled(phone_template(), &["wide"]), asks: 0, working: 0 }, path);
    let open: Vec<&El> = crumbs(&page).into_iter().filter(|el| el.attr("aria-current") == Some("page")).collect();
    assert_eq!(open.len(), 1);
    assert_eq!(open[0].words(), "Payments", "the route's top bar reads the root path, the one place a deep link writes");
}

#[test]
fn the_route_holds_the_toasts_pairing_raises() {
    let page = render(Route, tend_app::board::RouteProps { board: filled(phone_template(), &["wide"]), asks: 0, working: 0 }, BoardPath::home());
    assert!(!page.with("data-toasts").is_empty(), "a notice raised with use_toast() under the route has somewhere to show");
}

#[test]
fn a_phone_reads_the_regions_in_their_stacked_order() {
    let page = render(Board, tend_app::board::BoardProps { board: filled(phone_template(), &["wide", "side", "foot"]) }, BoardPath::home());
    assert_eq!(regions(&page), ["foot", "wide", "side"]);
}

#[test]
fn an_empty_region_takes_no_space_on_a_phone() {
    let page = render(Board, tend_app::board::BoardProps { board: filled(phone_template(), &["side", "nowhere"]) }, BoardPath::home());
    assert_eq!(regions(&page), ["side"], "a region with no view is not drawn and a view for no region is dropped");
}

#[test]
fn the_board_stacks_into_one_column_under_640_px() {
    let page = render(Board, tend_app::board::BoardProps { board: filled(phone_template(), &["wide"]) }, BoardPath::home());
    let sheets: String = page.tagged("style").iter().map(|el| el.text.as_str()).collect();
    assert!(sheets.contains("@container") && sheets.contains("640px"), "the board ships the container query a phone relies on");
}
