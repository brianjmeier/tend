//! The window's frame as Brian first tried it (`12-first-try-feedback.md`, A): the strip gives back
//! the traffic lights' room in full screen, the bar between its presses moves the window, a tab
//! dragged out of its window opens in one of its own, a window's only tab stays put, and the floating
//! Tendy's chat keeps its size per window.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render_in, rule};
use dioxus::prelude::*;
use tend_app::windows::{FramedWindow, FramedWindowProps, Layout, Opening, Window, WindowId, WindowProps, torn_off};
use tend_view::fixture::templates;
use tend_view::{BoardPath, Data, Subject, Templates};

const FIRST: WindowId = WindowId(0);
const SHEET: &str = include_str!("../src/windows/windows.css");

fn drawn_framed(layout: Layout, props: FramedWindowProps) -> El {
    render_in(FramedWindow, props, Data::fixture(), BoardPath::home(), move |dom| {
        let layout = dom.in_scope(ScopeId::ROOT, || Signal::new(layout));
        dom.provide_root_context(layout);
        dom.provide_root_context(Templates::new(templates()).unwrap());
    })
}

fn drawn(layout: Layout) -> El {
    render_in(Window, WindowProps { id: FIRST }, Data::fixture(), BoardPath::home(), move |dom| {
        let layout = dom.in_scope(ScopeId::ROOT, || Signal::new(layout));
        dom.provide_root_context(layout);
        dom.provide_root_context(Templates::new(templates()).unwrap());
    })
}

fn two_tabs() -> Layout {
    let mut layout = Layout::default();
    layout.open(FIRST, Subject::Garden("payments".parse().unwrap()), Opening::Tab);
    layout
}

fn draggable(shown: &El) -> Vec<Option<String>> {
    shown.with("role").into_iter().filter(|el| el.attr("role") == Some("tab")).map(|el| el.attr("draggable").map(str::to_owned)).collect()
}

#[test]
fn a_windows_only_tab_cannot_be_dragged_and_either_of_two_can() {
    assert_eq!(draggable(&drawn(Layout::default())), vec![Some("false".to_owned())]);
    assert_eq!(draggable(&drawn(two_tabs())), vec![Some("true".to_owned()); 2]);
}

#[test]
fn a_tab_let_go_outside_its_window_opens_in_its_own_and_no_strip_waits_for_it() {
    let size = (1280.0, 820.0);

    assert!(torn_off((-4.0, 300.0), size), "left of the window");
    assert!(torn_off((600.0, 830.0), size), "below it");
    assert!(!torn_off((600.0, 300.0), size), "let go inside it, on nothing that takes it");
    let two = drawn(two_tabs());
    assert!(two.with("data-new-window").is_empty());
    let handle = two.with("data-pane-handle")[0];
    assert!(handle.attr("ondragend").is_some(), "a pane dragged out goes the same way");
    assert!(!SHEET.contains("data-new-window"));
}

#[test]
fn in_full_screen_the_tab_strip_gives_back_the_traffic_lights_room() {
    let full = drawn_framed(Layout::default(), FramedWindowProps { id: FIRST, full_screen: true, on_title_press: None });

    assert_eq!(full.with("data-window")[0].attr("data-full-screen"), Some("true"));
    assert_eq!(drawn(Layout::default()).with("data-window")[0].attr("data-full-screen"), Some("false"));
    assert!(rule("[data-window][data-full-screen=\"true\"]", SHEET).contains("--lights-clear: 14px"));
}

#[test]
fn a_press_on_the_bar_between_its_presses_is_the_title_bars() {
    let shown = drawn(Layout::default());

    let bar = shown.with("data-tab-bar")[0];
    assert!(bar.attr("onmousedown").is_some());
    let presses = bar.with("data-bar-presses");
    assert_eq!(presses.len(), 2, "the presses either side of the bar's empty middle");
    assert!(presses.iter().all(|group| group.attr("onmousedown").is_some()), "a press never moves the window");
    assert!(presses[0].with("role").iter().any(|el| el.attr("role") == Some("tablist")));
    assert_eq!(presses[1].with("data-jump").len(), 1);
    assert!(rule("[data-bar-presses]", SHEET).contains("display: contents"), "the groups leave the bar's layout as it was");
}

#[test]
fn the_floating_tendys_chat_size_is_kept_per_window_and_leaves_with_it() {
    let mut layout = Layout::default();
    layout.open(FIRST, Subject::Home, Opening::Window);

    layout.set_tendy_chat(WindowId(1), (520.0, 600.0));

    assert_eq!(layout.tendy_chat(WindowId(1)), Some((520.0, 600.0)));
    assert_eq!(layout.tendy_chat(FIRST), None, "each window keeps its own");
    layout.close_window(WindowId(1));
    assert_eq!(layout.tendy_chat(WindowId(1)), None);
}
