//! A Tendy floats in a pane's corner wherever it isn't already chatting on screen, and its chat opens
//! over the board.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render_in};
use dioxus::prelude::*;
use tend_app::catalog::floating_tendy::FloatingTendy;
use tend_app::windows::{Edge, Layout, Opening, Window, WindowId, WindowProps};
use tend_view::fixture::templates;
use tend_view::{BoardPath, Data, SessionId, Subject, Templates};

fn drawn(layout: Layout) -> El {
    render_in(Window, WindowProps { id: WindowId(0) }, Data::fixture(), BoardPath::home(), move |dom| {
        let layout = dom.in_scope(ScopeId::ROOT, || Signal::new(layout));
        dom.provide_root_context(layout);
        dom.provide_root_context(Templates::new(templates()).unwrap());
        dom.provide_root_context(tend_app::fixture::ports(&tend_world::ManualClock::starting_at("2026-01-05T09:00:00Z".parse().unwrap())));
    })
}

fn opened(subject: Subject) -> Layout {
    let mut layout = Layout::default();
    layout.open(WindowId(0), subject, Opening::Here);
    layout
}

fn split_on(subject: Subject) -> Layout {
    let mut layout = Layout::default();
    layout.open(WindowId(0), subject, Opening::Beside(Edge::Right));
    layout
}

fn garden() -> Subject {
    Subject::Garden(Data::fixture().gardens[0].id.clone())
}

fn faces(page: &El) -> usize {
    page.with("data-float-face").len()
}

#[test]
fn home_has_homes_blue_face_and_no_tendy_region() {
    let page = drawn(Layout::default());

    assert_eq!(faces(&page), 1);
    let face = page.with("data-float-face")[0];
    assert_eq!(face.with("data-face")[0].attr("data-edition"), Some("blue"));
    assert_eq!(face.attr("aria-expanded"), Some("false"));
    assert!(page.with("data-region").iter().all(|region| region.attr("data-region") != Some("chat")));
    assert!(!page.words().contains("Talk to Tendy"));
}

#[test]
fn a_garden_with_no_tendy_of_its_own_and_settings_show_homes() {
    assert_eq!(faces(&drawn(opened(garden()))), 1);
    assert_eq!(faces(&drawn(opened(Subject::Settings))), 1);
}

#[test]
fn an_agents_board_keeps_its_chat_region_and_no_face() {
    let page = drawn(opened(Subject::Agent("s-bold-finch".parse().unwrap())));

    assert_eq!(faces(&page), 0);
    assert_eq!(page.with("data-region").iter().filter(|region| region.attr("data-region") == Some("chat")).count(), 1);
}

#[test]
fn one_tendy_shows_once_in_a_tab_in_its_last_pane() {
    let page = drawn(split_on(garden()));

    assert_eq!(page.with("data-pane").iter().map(|pane| faces(pane)).collect::<Vec<_>>(), [0, 1]);
}

#[test]
fn a_tendy_chatting_on_its_own_board_in_a_pane_floats_in_none() {
    let tendy = Data::fixture().home_tendy.unwrap();

    assert_eq!(faces(&drawn(split_on(Subject::Agent(tendy)))), 0);
}

#[test]
fn the_face_alone_shows_until_it_is_pressed() {
    let session = Data::fixture().home_tendy.unwrap();
    let page = render_in(Float, FloatProps { session }, Data::fixture(), BoardPath::home(), |dom| {
        dom.provide_root_context(tend_app::fixture::ports(&tend_world::ManualClock::starting_at("2026-01-05T09:00:00Z".parse().unwrap())));
    });

    assert!(page.with("data-float-chat").is_empty());
    assert_eq!(page.tagged("button").len(), 1);
    assert_eq!(page.tagged("textarea").len(), 0);
}

#[test]
fn homes_tendy_stands_larger_than_a_gardens() {
    let large = |page: &El| page.with("data-float").first().and_then(|float| float.attr("data-large")).map(str::to_owned);
    let sheet = include_str!("../src/catalog/regions.css");

    assert_eq!(large(&drawn(Layout::default())), Some("true".to_owned()), "Home");
    assert_eq!(large(&drawn(opened(Subject::Garden("payments".parse().unwrap())))), Some("false".to_owned()));
    assert!(common::rule("[data-float][data-large=\"true\"]", sheet).contains("--float-face: 64px"));
}

#[test]
fn the_chat_resizes_from_its_top_left_corner_and_never_below_its_least() {
    use tend_app::catalog::floating_tendy::{LEAST_CHAT, resized};

    assert_eq!(resized((400.0, 520.0), (-80.0, -40.0)), (480.0, 560.0), "left and up grow it");
    assert_eq!(resized((400.0, 520.0), (300.0, 400.0)), LEAST_CHAT);
}

#[component]
fn Float(session: SessionId) -> Element {
    rsx! { FloatingTendy { session, large: false, size: None, on_resize: |_| {} } }
}
