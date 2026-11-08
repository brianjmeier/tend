//! Seams (9i k): the drag handle between two panes of a split and between an agent's drawn board and
//! its chat. A drag or a key moves the share between the two parts, neither goes under its least,
//! a double-click evens them, and the layout keeps every share past a relaunch.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::rc::Rc;

use common::{El, render_in, rule};
use dioxus::prelude::*;
use futures::executor::block_on;
use tend_app::board::{Board, BoardProps};
use tend_app::catalog::conversation::composer::{Call, ComposerPorts, Turns, draft_store};
use tend_app::windows::seam::{Nudge, moved, nudge_of};
use tend_app::windows::{Edge, Layout, Opening, Split, Tab, Window, WindowId, WindowProps, save_layout, saved_layout};
use tend_view::fixture::templates;
use tend_view::{BoardPath, Data, SessionId, Subject, Templates, fill};
use tend_world::{FakeWorld, Install, MemFiles};

const FIRST: WindowId = WindowId(0);

fn near(one: (f32, f32), other: (f32, f32)) -> bool {
    (one.0 - other.0).abs() < 1e-4 && (one.1 - other.1).abs() < 1e-4
}

fn shares(layout: &Layout) -> Vec<f32> {
    match &layout.window(FIRST).unwrap().tabs[0].split {
        Split::Row(parts) | Split::Column(parts) => parts.iter().map(|(_, share)| *share).collect(),
        Split::Pane(_) => Vec::new(),
    }
}

fn three_in_a_row() -> Layout {
    let mut layout = Layout::default();
    let pane = || (Split::Pane(BoardPath::home()), 1.0 / 3.0);
    layout.windows[0].tabs[0] = Tab { split: Split::Row(vec![pane(), pane(), pane()]), focus: vec![0] };
    layout
}

#[test]
fn dragging_a_seam_moves_share_from_one_part_to_the_other() {
    assert!(near(moved((0.5, 0.5), 0.2, 0.1), (0.7, 0.3)));
    assert!(near(moved((0.5, 0.5), -0.2, 0.1), (0.3, 0.7)));
}

#[test]
fn a_drag_leaves_neither_part_under_its_least() {
    assert!(near(moved((0.5, 0.5), 0.6, 0.2), (0.8, 0.2)));
    assert!(near(moved((0.3, 0.2), -0.6, 0.1), (0.1, 0.4)));
    assert!(near(moved((0.2, 0.2), 0.1, 0.5), (0.2, 0.2)), "two parts too narrow for their least share it evenly");
}

#[test]
fn arrows_nudge_a_focused_seam_shift_a_bigger_step_and_home_evens_it() {
    assert_eq!(nudge_of(&Key::ArrowRight, false, true), Some(Nudge::By(0.02)));
    assert_eq!(nudge_of(&Key::ArrowLeft, true, true), Some(Nudge::By(-0.1)));
    assert_eq!(nudge_of(&Key::ArrowDown, false, false), Some(Nudge::By(0.02)));
    assert_eq!(nudge_of(&Key::ArrowUp, false, false), Some(Nudge::By(-0.02)));
    assert_eq!(nudge_of(&Key::ArrowUp, false, true), None, "a seam between panes side by side moves across");
    assert_eq!(nudge_of(&Key::Home, false, true), Some(Nudge::Even));
    assert_eq!(nudge_of(&Key::Enter, false, true), None);
}

#[test]
fn a_seam_moves_only_the_two_parts_beside_it_and_evening_puts_every_part_back() {
    let mut layout = three_in_a_row();
    let before = shares(&layout);
    let pair = layout.seam(FIRST, 0, &[], 1).unwrap();

    layout.set_seam(FIRST, 0, &[], 1, moved(pair, 0.1, 0.05));

    let after = shares(&layout);
    assert!((after[0] - before[0]).abs() < 1e-6, "the part away from the seam keeps its share: {after:?}");
    assert!((after[1] - (before[1] + 0.1)).abs() < 1e-4 && (after[2] - (before[2] - 0.1)).abs() < 1e-4, "{after:?}");

    layout.even(FIRST, 0, &[]);
    assert!(shares(&layout).iter().all(|share| (share - 1.0 / 3.0).abs() < 1e-4), "{:?}", shares(&layout));
}

#[test]
fn a_resized_split_comes_back_after_a_relaunch() {
    let files = MemFiles::default();
    let install = Install::under(std::path::Path::new("/tend-test"));
    let mut layout = Layout::default();
    layout.open(FIRST, Subject::Settings, Opening::Beside(Edge::Right));
    layout.set_seam(FIRST, 0, &[], 0, (0.7, 0.3));
    layout.set_board_share(Subject::Agent(wren()), 0.75);

    block_on(save_layout(&install, &files, &layout)).unwrap();
    let restored = block_on(saved_layout(&install, &files));

    assert!(near(restored.seam(FIRST, 0, &[], 0).unwrap(), (0.7, 0.3)));
    assert_eq!(restored.board_share(&Subject::Agent(wren())), Some(0.75));
}

// 9l (Brian, 2026-11-05): every agent board shares one board/chat split ("share one").
#[test]
fn every_agent_board_shares_one_split_other_boards_keep_their_own_and_evening_forgets_it() {
    let mut layout = Layout::default();
    let other: SessionId = "s-quiet-heron".parse().unwrap();

    layout.set_board_share(Subject::Agent(wren()), 0.75);
    layout.set_board_share(Subject::Home, 0.4);
    layout.set_board_share(Subject::Agent(other.clone()), 0.3);

    assert_eq!(layout.board_share(&Subject::Agent(wren())), Some(0.3), "one agent's split is every agent's");
    assert_eq!(layout.board_share(&Subject::Agent(other.clone())), Some(0.3));
    assert_eq!(layout.board_share(&Subject::Home), Some(0.4));
    layout.even_board(&Subject::Agent(wren()));
    assert_eq!(layout.board_share(&Subject::Agent(other)), None, "every agent board on the template's own split again");
    assert_eq!(layout.board_share(&Subject::Home), Some(0.4));
}

fn drawn(layout: Layout) -> El {
    render_in(Window, WindowProps { id: FIRST }, Data::fixture(), BoardPath::home(), move |dom| {
        let layout = dom.in_scope(ScopeId::ROOT, || Signal::new(layout));
        dom.provide_root_context(layout);
        dom.provide_root_context(Templates::new(templates()).unwrap());
    })
}

fn separators(page: &El) -> Vec<&El> {
    page.with("data-seam")
}

#[test]
fn a_split_draws_a_focusable_seam_between_each_two_parts_saying_where_it_stands() {
    let shown = drawn(three_in_a_row());

    let seams = separators(&shown);
    assert_eq!(seams.len(), 2);
    for seam in &seams {
        assert_eq!(seam.attr("role"), Some("separator"));
        assert_eq!(seam.attr("aria-orientation"), Some("vertical"));
        assert_eq!(seam.attr("aria-label"), Some("Resize panes"));
        assert_eq!(seam.attr("tabindex"), Some("0"));
    }
    let stands: Vec<&str> = seams.iter().map(|seam| seam.attr("aria-valuenow").unwrap()).collect();
    assert_eq!(stands, ["33", "67"], "a seam stands after the shares before it");
}

#[test]
fn panes_one_over_another_have_a_seam_across() {
    let mut layout = Layout::default();
    layout.open(FIRST, Subject::Settings, Opening::Beside(Edge::Down));

    let shown = drawn(layout);

    let seams = separators(&shown);
    assert_eq!(seams.len(), 1);
    assert_eq!(seams[0].attr("aria-orientation"), Some("horizontal"));
}

#[test]
fn a_kept_share_sizes_its_parts() {
    let mut layout = Layout::default();
    layout.open(FIRST, Subject::Settings, Opening::Beside(Edge::Right));
    layout.set_seam(FIRST, 0, &[], 0, (0.7, 0.3));

    let shown = drawn(layout);

    let parts: Vec<&str> = shown.with("data-part").iter().map(|part| part.attr("style").unwrap()).collect();
    assert_eq!(parts, ["flex: 0.7 1 0", "flex: 0.3 1 0"]);
    assert_eq!(separators(&shown)[0].attr("aria-valuenow"), Some("70"));
}

#[test]
fn a_drag_covers_the_window_and_no_rule_for_a_splits_parts_takes_that_from_it() {
    let sheet = include_str!("../src/windows/windows.css");
    assert!(rule("[data-seam-drag]", sheet).contains("position: fixed"));
    assert!(!sheet.contains("[data-split] > div"), "a part is named as one, so the drag's cover stays over the window");
}

#[test]
fn a_narrow_pane_shows_no_seam() {
    let sheet = include_str!("../src/windows/windows.css");
    let narrow = &sheet[sheet.find("@container pane (width < 640px)").unwrap()..];
    assert!(rule("[data-seam]", narrow).contains("display: none"));
    let board = include_str!("../src/board/board.css");
    let narrow = &board[board.find("@container pane (width < 640px)").unwrap()..];
    assert!(rule("[data-board-seam]", narrow).contains("display: none"), "the chat stacks under the drawn board on a phone");
}

struct Silent;

impl Turns for Silent {
    fn prompt<'a>(&'a self, _: &'a SessionId, _: &'a str) -> Call<'a, ()> {
        Box::pin(async { Err("not in this test".to_owned()) })
    }
    fn steer<'a>(&'a self, _: &'a SessionId, _: &'a str) -> Call<'a, ()> {
        Box::pin(async { Err("not in this test".to_owned()) })
    }
    fn stop<'a>(&'a self, _: &'a SessionId) -> Call<'a, Vec<String>> {
        Box::pin(async { Err("not in this test".to_owned()) })
    }
}

fn ports() -> ComposerPorts {
    let world = FakeWorld::new().world;
    ComposerPorts {
        turns: Rc::new(Silent),
        drafts: draft_store(world.files.clone(), "/app/drafts".into()),
        clock: world.clock.clone(),
        timers: world.timers.clone(),
    }
}

fn wren() -> SessionId {
    "s-bold-finch".parse().unwrap()
}

fn agent_board(data: Data, layout: Layout) -> El {
    let templates = Templates::new(templates()).unwrap();
    let subject = Subject::Agent(wren());
    let board = fill(&subject, templates.for_subject(&subject), &data);
    let mut path = BoardPath::home();
    path.open(subject);
    let ports = ports();
    render_in(Board, BoardProps { board }, data, path, move |dom| {
        let layout = dom.in_scope(ScopeId::ROOT, || Signal::new(layout));
        dom.provide_root_context(layout);
        dom.provide_root_context(ports.clone());
    })
}

#[test]
fn an_agents_chat_stands_beside_its_drawn_board_across_a_seam() {
    let page = agent_board(Data::fixture(), Layout::default());

    let seams = page.with("data-board-seam");
    assert_eq!(seams.len(), 1);
    let seam = seams[0];
    assert_eq!(seam.attr("role"), Some("separator"));
    assert_eq!(seam.attr("aria-orientation"), Some("vertical"));
    assert_eq!(seam.attr("aria-label"), Some("Resize the chat"));
    assert_eq!(seam.attr("aria-valuenow"), Some("50"), "the template's own split, half and half");
    assert_eq!(seam.attr("tabindex"), Some("0"));
    let chat_stack = page.with("data-stack").into_iter().find(|stack| !stack.with("data-board-seam").is_empty()).unwrap();
    assert!(!chat_stack.with("data-composer").is_empty(), "the seam sits on the chat's edge, composer and all");
}

#[test]
fn a_kept_board_share_widens_the_drawn_part() {
    let mut layout = Layout::default();
    layout.set_board_share(Subject::Agent(wren()), 0.75);

    let page = agent_board(Data::fixture(), layout);

    let grid = page.with("data-grid")[0];
    let style = grid.attr("style").unwrap_or_default();
    assert!(style.contains("--board-track: repeat(6, minmax(0, 0.125fr)) repeat(6, minmax(0, 0.041"), "{style}");
    assert_eq!(page.with("data-board-seam")[0].attr("aria-valuenow"), Some("75"));
}

#[test]
fn a_chat_alone_in_its_band_has_no_seam() {
    let mut data = Data::fixture();
    let wren = wren();
    if let Some(agent) = data.agents.iter_mut().find(|agent| agent.session == wren) {
        agent.worktree = false;
    }
    data.asks.clear();
    data.drawn.clear();

    let page = agent_board(data, Layout::default());

    assert!(page.with("data-board-seam").is_empty());
}
