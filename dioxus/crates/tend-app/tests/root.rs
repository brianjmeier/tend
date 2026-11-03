#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{render, render_bare};
use dioxus::prelude::*;
use tend_view::{BoardPath, Data};

fn web_root(_: ()) -> Element {
    rsx! {
        tend_app::fixture::App {}
    }
}

#[test]
fn the_web_root_opens_home_filled_from_the_shipped_templates_and_the_fixture_data() {
    let page = render(web_root, (), BoardPath::home());

    let boards: Vec<_> = page.with("data-board").into_iter().filter_map(|el| el.attr("data-board")).collect();
    assert_eq!(boards, ["home"]);
    let crumbs: Vec<_> = page.with("data-crumb").into_iter().map(|el| (el.words(), el.attr("aria-current"))).collect();
    assert_eq!(crumbs, [("Home".to_owned(), Some("page"))]);
    let asks: Vec<_> = page.with("data-count").into_iter().filter(|el| el.attr("data-count") == Some("asks")).map(|el| el.words()).collect();
    assert_eq!(asks, [format!("{} asks", Data::fixture().asks.len())]);
    assert!(!page.with("data-region").is_empty());
}

#[test]
fn the_web_root_draws_home_under_only_the_contexts_it_provides_itself_the_wall_clock_and_the_composers_ports_among_them() {
    let page = render_bare(tend_app::fixture::App);

    let boards: Vec<_> = page.with("data-board").into_iter().filter_map(|el| el.attr("data-board")).collect();
    assert_eq!(boards, ["home"]);
    let views: Vec<_> = page.with("data-view").into_iter().filter_map(|el| el.attr("data-view")).collect();
    assert!(views.contains(&"timeLeft"), "an ask's time-left bar reads the wall clock: {views:?}");
    assert_eq!(page.with("data-composer").len(), 1, "Tendy's composer reads the composer's ports");
}
