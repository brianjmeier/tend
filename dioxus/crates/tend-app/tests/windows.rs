//! Windows, tabs and splits (A24): open, split, close and move between windows on the layout, every
//! window equal; the layout saved and restored through the app's own files; a window drawn with its
//! tabs and each pane on its own board.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render_in};
use dioxus::prelude::*;
use futures::executor::block_on;
use tend_app::windows::{Edge, Layout, Opening, Piece, Split, Tab, Target, Window, WindowId, WindowLayout, WindowProps, save_layout, saved_layout};
use tend_view::fixture::templates;
use tend_view::{BoardPath, Data, Subject, Templates};
use tend_world::{Files, Install, MemFiles};

const FIRST: WindowId = WindowId(0);

fn garden(id: &str) -> Subject {
    Subject::Garden(id.parse().unwrap())
}

fn agent(id: &str) -> Subject {
    Subject::Agent(id.parse().unwrap())
}

fn on(subject: Subject) -> BoardPath {
    let mut path = BoardPath::home();
    path.open(subject);
    path
}

fn last(path: Option<&BoardPath>) -> Option<Subject> {
    path.and_then(|path| path.subjects().last().cloned())
}

fn tabs(layout: &Layout, id: WindowId) -> usize {
    layout.window(id).unwrap().tabs.len()
}

#[test]
fn a_first_launch_is_one_window_with_one_tab_on_home() {
    let layout = Layout::default();

    assert_eq!(layout.windows.len(), 1);
    assert_eq!(last(layout.focused(FIRST)), Some(Subject::Home));
}

#[test]
fn opening_a_board_here_replaces_what_the_focused_pane_shows() {
    let mut layout = Layout::default();

    layout.open(FIRST, garden("payments"), Opening::Here);

    assert_eq!(last(layout.focused(FIRST)), Some(garden("payments")));
    assert_eq!(layout.focused(FIRST).unwrap().subjects().len(), 2, "it can rise back to Home");
}

#[test]
fn opening_a_board_beside_splits_the_pane_and_focuses_the_new_one() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Here);

    layout.open(FIRST, agent("s-bold-finch"), Opening::Beside(Edge::Right));

    let tab = &layout.window(FIRST).unwrap().tabs[0];
    let Split::Row(parts) = &tab.split else { panic!("a split right is a row: {:?}", tab.split) };
    assert_eq!(parts.len(), 2);
    assert_eq!(last(layout.pane(FIRST, 0, &[0])), Some(garden("payments")));
    assert_eq!(last(layout.focused(FIRST)), Some(agent("s-bold-finch")));
}

#[test]
fn opening_a_board_in_a_tab_or_a_window_adds_one_and_shows_it() {
    let mut layout = Layout::default();

    layout.open(FIRST, garden("payments"), Opening::Tab);
    layout.open(FIRST, garden("onboarding"), Opening::Window);

    assert_eq!(tabs(&layout, FIRST), 2);
    assert_eq!(layout.window(FIRST).unwrap().active, 1);
    let second = layout.windows[1].id;
    assert_ne!(second, FIRST);
    assert_eq!(last(layout.focused(second)), Some(garden("onboarding")));
}

#[test]
fn close_takes_the_pane_then_its_tab_then_its_window() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Beside(Edge::Down));
    layout.open(FIRST, garden("onboarding"), Opening::Window);
    let second = layout.windows[1].id;

    layout.close(FIRST);
    assert!(matches!(layout.window(FIRST).unwrap().tabs[0].split, Split::Pane(_)), "the split closes to the pane left");
    assert_eq!(last(layout.focused(FIRST)), Some(Subject::Home));

    layout.close(second);
    assert!(layout.window(second).is_none(), "a window with no tab left closes");
}

#[test]
fn tabs_step_round_the_end() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Tab);

    layout.step_tab(FIRST, 1);
    assert_eq!(layout.window(FIRST).unwrap().active, 0);
    layout.step_tab(FIRST, -1);
    assert_eq!(layout.window(FIRST).unwrap().active, 1);
}

#[test]
fn a_tab_dragged_to_a_second_window_and_back_comes_home_whole() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Tab);
    layout.open(FIRST, agent("s-bold-finch"), Opening::Beside(Edge::Right));
    layout.open(FIRST, garden("onboarding"), Opening::Window);
    let second = layout.windows[1].id;
    let moved = layout.window(FIRST).unwrap().tabs[1].clone();

    layout.move_to(Piece::Tab { window: FIRST, tab: 1 }, Target::Tab(second));
    assert_eq!(tabs(&layout, FIRST), 1);
    assert_eq!(layout.window(second).unwrap().tabs[1], moved, "its split and focus came along");

    layout.move_to(Piece::Tab { window: second, tab: 1 }, Target::Tab(FIRST));
    assert_eq!(layout.window(FIRST).unwrap().tabs[1], moved);
    assert_eq!(tabs(&layout, second), 1);
}

#[test]
fn a_split_pane_dragged_out_becomes_a_new_window_and_the_split_closes_up() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Beside(Edge::Right));

    layout.move_to(Piece::Split { window: FIRST, tab: 0, at: vec![1] }, Target::NewWindow);

    assert!(matches!(layout.window(FIRST).unwrap().tabs[0].split, Split::Pane(_)));
    let second = layout.windows[1].id;
    assert_eq!(last(layout.focused(second)), Some(garden("payments")));
}

#[test]
fn a_pane_dropped_beside_a_pane_of_another_window_splits_that_one() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Beside(Edge::Right));
    layout.open(FIRST, garden("onboarding"), Opening::Window);
    let second = layout.windows[1].id;

    layout.move_to(Piece::Split { window: FIRST, tab: 0, at: vec![1] }, Target::Beside { window: second, tab: 0, at: Vec::new(), edge: Edge::Down });

    let Split::Column(parts) = &layout.window(second).unwrap().tabs[0].split else { panic!("a drop below is a column") };
    assert_eq!(parts.len(), 2);
    assert_eq!(last(layout.pane(second, 0, &[1])), Some(garden("payments")));
}

#[test]
fn a_piece_dropped_into_itself_stays_where_it_was() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Beside(Edge::Right));
    layout.open(FIRST, garden("onboarding"), Opening::Beside(Edge::Down));
    let before = layout.clone();

    layout.move_to(Piece::Split { window: FIRST, tab: 0, at: vec![1] }, Target::Beside { window: FIRST, tab: 0, at: vec![1, 0], edge: Edge::Right });

    assert_eq!(layout, before);
}

// traces: A24 not "A detached window that can hold only one tab"
#[test]
fn a_window_made_by_dragging_a_tab_out_takes_tabs_and_splits_like_any_other() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Tab);
    layout.open(FIRST, garden("onboarding"), Opening::Tab);
    layout.move_to(Piece::Tab { window: FIRST, tab: 1 }, Target::NewWindow);
    let out = layout.windows[1].id;

    layout.move_to(Piece::Tab { window: FIRST, tab: 1 }, Target::Tab(out));
    layout.open(out, Subject::Settings, Opening::Tab);
    layout.open(out, agent("s-calm-otter"), Opening::Beside(Edge::Right));

    assert_eq!(tabs(&layout, out), 3);
    assert!(matches!(layout.window(out).unwrap().tabs[2].split, Split::Row(_)));
}

#[test]
fn closing_a_window_drops_it_with_its_tabs_and_keeps_the_others() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("onboarding"), Opening::Window);
    let second = layout.windows[1].id;
    layout.open(second, garden("payments"), Opening::Tab);

    layout.close_window(second);

    assert_eq!(layout.windows.len(), 1);
    assert_eq!(last(layout.focused(FIRST)), Some(Subject::Home));
}

fn install() -> Install {
    Install::under(std::path::Path::new("/tend-test"))
}

#[test]
fn two_windows_three_tabs_and_a_split_come_back_where_they_were_after_a_relaunch() {
    let files = MemFiles::default();
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Tab);
    layout.open(FIRST, agent("s-bold-finch"), Opening::Beside(Edge::Right));
    layout.open(FIRST, garden("onboarding"), Opening::Window);
    layout.show_tab(FIRST, 0);

    block_on(save_layout(&install(), &files, &layout)).unwrap();
    let restored = block_on(saved_layout(&install(), &files));

    assert_eq!(restored, layout);
}

#[test]
fn a_layout_file_that_does_not_read_opens_one_window_on_home() {
    let files = MemFiles::default();
    block_on(files.write_atomic(&install().data_dir.join("layout.json"), b"{not a layout".to_vec().into())).unwrap();

    assert_eq!(block_on(saved_layout(&install(), &files)), Layout::default());
}

#[test]
fn a_saved_pane_starts_at_home_and_holds_no_board_twice_whatever_the_file_says() {
    let files = MemFiles::default();
    let raw = r#"{"windows":[{"id":4,"tabs":[{"split":{"Pane":[{"garden":"payments"},{"garden":"payments"}]},"focus":[3]}],"active":9}]}"#;
    block_on(files.write_atomic(&install().data_dir.join("layout.json"), raw.as_bytes().to_vec().into())).unwrap();

    let restored = block_on(saved_layout(&install(), &files));

    let id = WindowId(4);
    assert_eq!(restored.focused(id).unwrap().subjects(), on(garden("payments")).subjects(), "the focus and the active tab are put back on what is there");
}

fn drawn(layout: Layout) -> El {
    render_in(Window, WindowProps { id: FIRST }, Data::fixture(), BoardPath::home(), move |dom| {
        let layout = dom.in_scope(ScopeId::ROOT, || Signal::new(layout));
        dom.provide_root_context(layout);
        dom.provide_root_context(Templates::new(templates()).unwrap());
    })
}

#[test]
fn a_pane_moves_by_its_head_with_no_mark_of_its_own() {
    let mut layout = Layout::default();
    layout.open(FIRST, agent("s-bold-finch"), Opening::Beside(Edge::Right));

    let shown = drawn(layout);

    let handles = shown.with("data-pane-handle");
    assert_eq!(handles.len(), 2, "each pane can be picked up");
    assert!(handles.iter().all(|handle| handle.attr("draggable") == Some("true") && handle.words().is_empty()));
}

#[test]
fn the_bar_holds_the_tabs_and_presses_to_split_and_to_open_a_window() {
    let shown = drawn(Layout::default());

    let bar = shown.with("data-tab-bar");
    assert_eq!(bar.len(), 1);
    let labels: Vec<&str> = bar[0].with("aria-label").iter().map(|press| press.attr("aria-label").unwrap()).collect();
    assert_eq!(labels, ["Tabs", "Close Home", "New tab", "Split", "New window"]);
}

#[test]
fn a_window_draws_its_tabs_with_the_active_one_selected_and_each_pane_on_its_own_board() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Tab);
    layout.open(FIRST, agent("s-bold-finch"), Opening::Beside(Edge::Right));

    let shown = drawn(layout);

    let tabs: Vec<(String, Option<&str>)> =
        shown.with("role").into_iter().filter(|el| el.attr("role") == Some("tab")).map(|tab| (tab.words(), tab.attr("aria-selected"))).collect();
    assert_eq!(tabs, [("Home".to_owned(), Some("false")), ("bold-finch".to_owned(), Some("true"))]);
    let boards: Vec<&str> = shown.with("data-board").iter().map(|board| board.attr("data-board").unwrap()).collect();
    assert_eq!(boards, ["garden", "agent"]);
    let focused: Vec<&str> = shown.with("data-pane").iter().map(|pane| pane.attr("data-focused").unwrap()).collect();
    assert_eq!(focused, ["false", "true"]);
}

#[test]
fn each_pane_breadcrumb_shows_its_own_path() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Here);
    layout.open(FIRST, Subject::Settings, Opening::Beside(Edge::Down));

    let shown = drawn(layout);

    let crumbs: Vec<String> =
        shown.with("data-top-bar").iter().map(|bar| bar.with("data-crumb").iter().map(|crumb| crumb.words()).collect::<Vec<_>>().join(" › ")).collect();
    assert_eq!(crumbs, ["Home › Payments", "Home › Payments › Settings"]);
}

// traces: A24 not "the tab strip snapping back to the active tab while scrolled (report 50)"
#[test]
fn the_tab_strip_never_scrolls_itself_to_the_active_tab() {
    let mut layout = Layout::default();
    for at in ["payments", "onboarding"] {
        layout.open(FIRST, garden(at), Opening::Tab);
    }

    let shown = drawn(layout);

    let strip = shown.with("data-tabs")[0];
    assert!(strip.all().iter().all(|el| el.attr("onmounted").is_none() && el.attr("onscroll").is_none()), "nothing in the strip measures or moves its scroll");
}

#[test]
fn a_window_the_layout_no_longer_holds_draws_nothing() {
    let layout = Layout { windows: vec![WindowLayout { id: WindowId(7), tabs: vec![Tab::of(BoardPath::home())], active: 0 }] };

    assert!(drawn(layout).with("data-window").is_empty());
}
