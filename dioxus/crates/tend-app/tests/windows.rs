//! Windows, tabs and splits (A24): open, split, close and move between windows on the layout, every
//! window equal; the layout saved and restored through the app's own files; a window drawn with its
//! tabs and each pane on its own board.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render_in};
use dioxus::prelude::*;
use futures::executor::block_on;
use tend_app::windows::{
    Edge, Layout, Mark, Opening, Piece, Seen, Split, Tab, Target, Window, WindowId, WindowLayout, WindowProps, facts, mark_of, save_layout, saved_layout,
};
use tend_view::fixture::templates;
use tend_view::{BoardPath, Data, Pose, Subject, Templates, WorkState};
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
    let raw = r#"{"windows":[{"id":4,"tabs":[{"split":{"Pane":{"open":[{"garden":"payments"},{"garden":"payments"}],"behind":[],"ahead":[]}},"focus":[3]}],"active":9}]}"#;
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
    assert_eq!(labels, ["Back", "Forward", "Tabs", "New tab on Home", "Split this pane", "New window on Home", "Jump to a garden, agent or PR"]);
}

#[test]
fn a_window_draws_its_tabs_with_the_active_one_selected_and_each_pane_on_its_own_board() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Tab);
    layout.open(FIRST, agent("s-bold-finch"), Opening::Beside(Edge::Right));

    let shown = drawn(layout);

    let tabs: Vec<(String, Option<&str>)> =
        shown.with("role").into_iter().filter(|el| el.attr("role") == Some("tab")).map(|tab| (tab.words(), tab.attr("aria-selected"))).collect();
    assert_eq!(tabs, [("Home".to_owned(), Some("false")), ("Payments + bold-finch".to_owned(), Some("true"))]);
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
        shown.with("data-pane-head").iter().map(|bar| bar.with("data-crumb").iter().map(|crumb| crumb.words()).collect::<Vec<_>>().join(" › ")).collect();
    assert_eq!(crumbs, ["Home › Payments", "Home › Payments › Settings"]);
}

fn tab_titles(shown: &El) -> Vec<String> {
    shown.with("data-tab").iter().flat_map(|tab| tab.all()).filter(|el| el.attr("role") == Some("tab")).map(|el| el.words()).collect()
}

#[test]
fn a_tab_is_named_for_every_pane_it_holds() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Here);
    layout.open(FIRST, agent("s-bold-finch"), Opening::Beside(Edge::Right));

    assert_eq!(tab_titles(&drawn(layout)), ["Payments + bold-finch"]);
}

#[test]
fn the_first_tab_on_home_has_no_close_and_every_other_tab_does() {
    let mut layout = Layout::default();
    layout.open(FIRST, Subject::Home, Opening::Tab);
    layout.open(FIRST, garden("payments"), Opening::Tab);

    let shown = drawn(layout);

    let closes: Vec<usize> = shown.with("data-tab").iter().map(|tab| tab.tagged("button").len()).collect();
    assert_eq!(closes, [1, 2, 2], "title and close, but only the title on the first Home");
}

#[test]
fn the_window_has_one_bar_with_the_jump_the_counts_and_the_clock_and_a_pane_head_holds_only_its_path() {
    let shown = drawn(Layout::default());

    let bar = shown.with("data-tab-bar")[0];
    assert_eq!(shown.with("data-tab-bar").len(), 1);
    assert_eq!(bar.with("data-jump").len(), 1);
    assert_eq!(bar.with("data-clock").len(), 1);
    assert!(!bar.with("data-count").is_empty());
    let head = shown.with("data-pane-head")[0];
    assert!(head.with("data-count").is_empty() && head.with("data-new-agent").is_empty(), "a pane's head keeps only the path");
}

#[test]
fn the_bars_counts_say_the_asks_and_who_works_in_words() {
    let mut data = Data::fixture();
    data.code_tendies.retain(|tendy| tendy.scarf.as_str() != "safety-gate");
    let counts = |data: Data| {
        render_in(Window, WindowProps { id: FIRST }, data, BoardPath::home(), |dom| {
            let layout = dom.in_scope(ScopeId::ROOT, || Signal::new(Layout::default()));
            dom.provide_root_context(layout);
            dom.provide_root_context(Templates::new(templates()).unwrap());
        })
        .with("data-count")
        .iter()
        .map(|el| (el.tag, el.words()))
        .collect::<Vec<_>>()
    };

    let busy = facts(&data);
    assert_eq!(counts(data.clone()), [("button", format!("{} asks", busy.asks)), ("span", format!("{} working", busy.working))]);
    data.asks.truncate(1);
    assert_eq!(counts(data.clone())[0], ("button", "1 ask".to_owned()));
    data.asks.clear();
    data.agents.clear();
    assert_eq!(counts(data), [("span", "no asks".to_owned()), ("span", "nothing running".to_owned())]);
}

#[test]
fn a_stopped_safety_gate_takes_the_working_counts_place() {
    let page = drawn(Layout::default());

    let counts: Vec<String> = page.with("data-count").iter().map(|el| el.attr("data-count").unwrap().to_owned()).collect();
    assert_eq!(counts, ["outage", "asks"]);
    assert_eq!(page.with("data-count")[0].words(), "Safety gate stopped · all tools refused");
}

#[test]
fn a_tab_is_marked_when_an_agent_in_it_waits_or_has_moved_on_since_it_was_seen() {
    let data = Data::fixture();
    let of = |state: &str| data.agents.iter().find(|agent| agent.callsign == state).unwrap();
    let waiting = data.agents.iter().find(|agent| matches!(agent.state, WorkState::WaitingOnYou { .. })).unwrap();
    let working = of("bold-finch");
    let mut idle = working.clone();
    idle.state = WorkState::Idle;

    let seen_working: Seen = [(working.session.clone(), Pose::Working)].into();

    assert_eq!(mark_of(&[waiting], &Seen::new()), Mark::Waiting);
    assert_eq!(mark_of(&[working], &seen_working), Mark::Quiet, "still at it is nothing new");
    assert_eq!(mark_of(&[&idle], &seen_working), Mark::Unread, "it finished while the tab was away");
    assert_eq!(mark_of(&[&idle], &Seen::new()), Mark::Quiet, "an agent never seen has not moved on");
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
    let tipped = |el: &El| strip.tip_of(el).is_some();
    assert!(
        strip.all().iter().all(|el| (el.attr("onmounted").is_none() || tipped(el)) && el.attr("onscroll").is_none()),
        "nothing in the strip but a tab's tip measures, and nothing moves its scroll"
    );
}

#[test]
fn a_window_the_layout_no_longer_holds_draws_nothing() {
    let layout = Layout { windows: vec![WindowLayout { id: WindowId(7), tabs: vec![Tab::of(BoardPath::home())], active: 0 }], ..Layout::default() };

    assert!(drawn(layout).with("data-window").is_empty());
}

#[test]
fn back_and_forward_walk_the_focused_panes_own_boards() {
    let stands = |_: &Subject| true;
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Here);
    layout.open(FIRST, agent("s-bold-finch"), Opening::Beside(Edge::Right));
    layout.open(FIRST, garden("onboarding"), Opening::Here);

    layout.focused_mut(FIRST).unwrap().go_back(stands);

    assert_eq!(last(layout.focused(FIRST)), Some(agent("s-bold-finch")));
    assert_eq!(last(layout.pane(FIRST, 0, &[0])), Some(garden("payments")), "the other pane stays");
}

#[test]
fn a_new_pane_tab_or_window_has_no_way_back_of_its_own_yet() {
    let stands = |_: &Subject| true;
    for how in [Opening::Beside(Edge::Right), Opening::Tab, Opening::Window] {
        let mut layout = Layout::default();
        layout.open(FIRST, garden("payments"), Opening::Here);

        layout.open(FIRST, agent("s-bold-finch"), how);

        let shown = if how == Opening::Window { layout.focused(WindowId(1)) } else { layout.focused(FIRST) };
        assert_eq!(shown.unwrap().back_to(stands), None, "{how:?}");
        assert_eq!(shown.unwrap().subjects().len(), 3, "it can still rise: {how:?}");
    }
}

#[test]
fn a_pane_carries_its_history_when_it_moves() {
    let stands = |_: &Subject| true;
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Here);
    layout.open(FIRST, agent("s-bold-finch"), Opening::Beside(Edge::Right));
    layout.open(FIRST, garden("onboarding"), Opening::Here);

    layout.move_to(Piece::Split { window: FIRST, tab: 0, at: vec![1] }, Target::NewWindow);

    assert_eq!(layout.focused(WindowId(1)).unwrap().back_to(stands), Some(&agent("s-bold-finch")));
}

#[test]
fn a_panes_history_comes_back_with_the_layout() {
    let files = MemFiles::default();
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Here);
    layout.open(FIRST, agent("s-bold-finch"), Opening::Here);
    layout.focused_mut(FIRST).unwrap().go_back(|_| true);

    block_on(save_layout(&install(), &files, &layout)).unwrap();

    assert_eq!(block_on(saved_layout(&install(), &files)), layout);
}

fn arrows(drawn: &El) -> (&El, &El) {
    let press = |word: &str| {
        *drawn
            .tagged("button")
            .iter()
            .find(|press| press.attr("aria-label").is_some_and(|name| name.starts_with(word)))
            .unwrap_or_else(|| panic!("no {word} press"))
    };
    (press("Back"), press("Forward"))
}

#[test]
fn the_arrows_are_dim_with_nowhere_to_go() {
    let drawn = drawn(Layout::default());

    let (back, forward) = arrows(&drawn);

    assert_eq!(back.attr("aria-disabled"), Some("true"));
    assert_eq!(forward.attr("aria-disabled"), Some("true"));
    assert_eq!(back.attr("aria-label"), Some("Back"));
    let keys = |press| drawn.tip_of(press).and_then(|tip| tip.attr("data-tip-keys"));
    assert_eq!((keys(back), keys(forward)), (Some("⌘["), Some("⌘]")));
}

#[test]
fn the_arrows_name_the_board_they_land_on() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Here);
    layout.open(FIRST, Subject::Settings, Opening::Here);
    layout.focused_mut(FIRST).unwrap().go_back(|_| true);
    layout.focused_mut(FIRST).unwrap().go_back(|_| true);
    layout.focused_mut(FIRST).unwrap().go_forward(|_| true);
    let drawn = drawn(layout);

    let (back, forward) = arrows(&drawn);

    assert_eq!(back.attr("aria-disabled"), Some("false"));
    assert_eq!(back.attr("aria-label"), Some("Back to Home"));
    assert_eq!(forward.attr("aria-label"), Some("Forward to Settings"));
}

#[test]
fn the_arrows_pass_over_an_agent_the_data_no_longer_holds() {
    let mut layout = Layout::default();
    layout.open(FIRST, agent("s-gone-for-good"), Opening::Here);
    layout.open(FIRST, Subject::Settings, Opening::Here);
    let drawn = drawn(layout);

    let (back, _) = arrows(&drawn);

    assert_eq!(back.attr("aria-label"), Some("Back to Home"));
}

fn three_panes() -> Layout {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Beside(Edge::Right));
    layout.focus(FIRST, vec![1]);
    let tab = &mut layout.windows[0].tabs[0];
    let Split::Row(parts) = &mut tab.split else { panic!("a row") };
    parts.push((Split::Pane(on(garden("onboarding"))), 0.5));
    layout
}

#[test]
fn closing_a_focused_pane_hands_the_focus_to_the_one_that_takes_its_place() {
    let mut layout = three_panes();

    layout.close_pane(FIRST, 0, &[1]);

    assert_eq!(last(layout.focused(FIRST)), Some(garden("onboarding")));
}

#[test]
fn closing_the_last_pane_of_a_row_focuses_the_one_before_it_not_the_first() {
    let mut layout = three_panes();
    layout.focus(FIRST, vec![2]);

    layout.close_pane(FIRST, 0, &[2]);

    assert_eq!(last(layout.focused(FIRST)), Some(garden("payments")));
}

#[test]
fn closing_a_pane_that_is_not_focused_leaves_the_focus_where_it_was() {
    let mut layout = three_panes();
    layout.focus(FIRST, vec![2]);

    layout.close_pane(FIRST, 0, &[0]);

    assert_eq!(last(layout.focused(FIRST)), Some(garden("onboarding")));
}

#[test]
fn closing_a_pane_nested_in_a_split_focuses_its_neighbour() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Beside(Edge::Right));
    layout.open(FIRST, garden("onboarding"), Opening::Beside(Edge::Down));

    layout.close(FIRST);

    assert_eq!(last(layout.focused(FIRST)), Some(garden("payments")));
}

#[test]
fn moving_a_pane_out_leaves_the_focus_on_the_pane_that_held_it() {
    let mut layout = three_panes();

    layout.move_to(Piece::Split { window: FIRST, tab: 0, at: vec![0] }, Target::NewWindow);

    assert_eq!(last(layout.focused(FIRST)), Some(garden("payments")));
}

#[test]
fn closing_a_tabs_only_pane_closes_the_tab() {
    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Tab);

    layout.close_pane(FIRST, 1, &[]);

    assert_eq!(tabs(&layout, FIRST), 1);
}

#[test]
fn only_a_pane_with_a_neighbour_offers_its_close() {
    let alone = drawn(Layout::default());
    assert!(alone.with("data-pane-close").is_empty(), "a tab's only pane closes with the tab");

    let mut layout = Layout::default();
    layout.open(FIRST, garden("payments"), Opening::Beside(Edge::Right));
    let shown = drawn(layout);

    let closes = shown.with("data-pane-close");
    assert_eq!(closes.len(), 2);
    assert!(closes.iter().all(|close| close.attr("aria-label") == Some("Close this pane")));
    assert_eq!(shown.tip_of(closes[0]).and_then(|tip| tip.attr("data-tip-keys")), Some("⌘W"));
}

#[test]
fn the_systems_back_rises_the_focused_path_to_the_depth_it_reached() {
    let id = WindowId(0);
    let garden: tend_view::GardenId = "payments".parse().unwrap();
    let agent: tend_view::SessionId = "s-bold-finch".parse().unwrap();
    let mut layout = Layout::default();
    let mut walked = BoardPath::home();
    walked.open(Subject::Garden(garden.clone()));
    walked.open(Subject::Agent(agent));
    *layout.focused_mut(id).unwrap() = walked;

    layout.rise_to(id, 1);
    assert_eq!(layout.focused(id).unwrap().subjects(), [Subject::Home, Subject::Garden(garden)]);

    layout.rise_to(id, 0);
    assert_eq!(layout.focused(id).unwrap().subjects(), [Subject::Home]);

    layout.rise_to(id, 0);
    assert_eq!(layout.focused(id).unwrap().subjects(), [Subject::Home], "Home stays");
}
