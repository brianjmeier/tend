//! An agent's board in its four states, as the design's Agent template draws them.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::rc::Rc;

use common::{El, render_in};
use tend_app::board::{Board, BoardProps};
use tend_app::catalog::conversation::composer::{Call, ComposerPorts, Turns, draft_store};
use tend_app::catalog::{Show, ShowProps};
use tend_view::{BoardPath, Data, SessionId, Subject, Templates, View, WorkState, fill};
use tend_wire::next::{Conversation, RegionId};
use tend_world::FakeWorld;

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

fn with_state(state: WorkState) -> Data {
    let mut data = Data::fixture();
    let wren = wren();
    if let Some(agent) = data.agents.iter_mut().find(|agent| agent.session == wren) {
        agent.state = state;
    }
    data
}

fn chat(data: Data) -> El {
    let ports = ports();
    let view = View::Conversation(Conversation { session: wren() });
    render_in(Show, ShowProps { view }, data, BoardPath::home(), |dom| {
        dom.provide_root_context(ports.clone());
    })
}

fn regions_of(data: &Data) -> Vec<String> {
    let templates = Templates::new(tend_view::fixture::templates()).unwrap();
    let subject = Subject::Agent(wren());
    fill(&subject, templates.for_subject(&subject), data).views.into_iter().map(|(id, _): (RegionId, _)| id.to_string()).collect()
}

#[test]
fn an_agent_holding_no_worktree_has_no_desk() {
    let mut data = Data::fixture();
    assert!(regions_of(&data).contains(&"desk".to_owned()));

    let wren = wren();
    if let Some(agent) = data.agents.iter_mut().find(|agent| agent.session == wren) {
        agent.worktree = false;
    }
    assert!(!regions_of(&data).contains(&"desk".to_owned()));
}

#[test]
fn a_working_agents_composer_is_live_with_stop_and_steer() {
    let page = chat(with_state(WorkState::Working { verb: "building".to_owned() }));

    let words: Vec<String> = page.tagged("button").iter().map(|button| button.words()).collect();
    assert_eq!(words, ["Steer now", "Stop", "Send"]);
    assert_eq!(page.with("data-st")[0].words(), "working");
}

#[test]
fn a_stalled_agents_composer_stays_live_and_leaves_its_word_to_state() {
    let page = chat(with_state(WorkState::Stalled { silent_for: std::time::Duration::from_secs(18 * 60) }));

    assert!(page.with("data-st").is_empty(), "the red word stands in State alone");
    let words: Vec<String> = page.tagged("button").iter().map(|button| button.words()).collect();
    assert_eq!(words, ["Steer now", "Stop", "Send"]);
    assert_ne!(page.with("data-send")[0].attr("disabled"), Some("true"));
}

#[test]
fn a_done_agents_chat_is_read_only_and_says_who_it_went_to() {
    let page = chat(with_state(WorkState::Done { handed_to: Some("builder".parse().unwrap()) }));

    assert!(page.with("data-composer").is_empty());
    assert_eq!(page.with("data-ended")[0].words(), "Handed to builder This chat is now read-only.");
}

#[test]
fn a_chat_alone_fills_its_band() {
    let templates = Templates::new(tend_view::fixture::templates()).unwrap();
    let subject = Subject::Agent(wren());
    let mut data = Data::fixture();
    let wren = wren();
    if let Some(agent) = data.agents.iter_mut().find(|agent| agent.session == wren) {
        agent.worktree = false;
    }
    data.asks.clear();
    data.drawn.clear();
    let board = fill(&subject, templates.for_subject(&subject), &data);

    let ports = ports();
    let page = render_in(Board, BoardProps { board }, data, BoardPath::home(), |dom| dom.provide_root_context(ports.clone()));

    let stacks = page.with("data-stack");
    assert_eq!(stacks[1].attr("style").map(|style| style.contains("--columns: 1 / 13")), Some(true), "{:?}", stacks[1].attr("style"));
}

#[test]
fn a_gone_agents_chat_is_read_only() {
    let mut data = Data::fixture();
    let wren = wren();
    data.agents.retain(|agent| agent.session != wren);

    let page = chat(data);

    assert!(page.with("data-composer").is_empty());
    assert_eq!(page.with("data-ended")[0].words(), "Ended This chat is now read-only.");
}

#[test]
fn the_agents_name_scarf_and_state_are_one_header_line_with_no_state_card() {
    let templates = Templates::new(tend_view::fixture::templates()).unwrap();
    let subject = Subject::Agent(wren());
    let data = Data::fixture();
    let board = fill(&subject, templates.for_subject(&subject), &data);

    let ports = ports();
    let page = render_in(Board, BoardProps { board }, data, BoardPath::home(), |dom| dom.provide_root_context(ports.clone()));

    let heads: Vec<String> = page.with("data-region-head").iter().map(|head| head.words()).collect();
    assert!(!heads.iter().any(|head| head.starts_with("State")), "{heads:?}");
    let line = page.with("data-line").into_iter().find(|region| region.attr("data-line") == Some("true")).unwrap();
    let name = line.with("data-agent-name")[0];
    assert_eq!(name.children.iter().map(|el| el.words()).collect::<Vec<_>>()[..3], ["bold-finch", "Builder", "building"]);
    let sheet = include_str!("../src/board/board.css");
    assert!(common::rule("[data-region][data-line=\"true\"]", sheet).contains("border: 0"));
}

#[test]
fn the_chat_is_the_page_running_to_the_panes_foot_with_its_composer_there() {
    let templates = Templates::new(tend_view::fixture::templates()).unwrap();
    let subject = Subject::Agent(wren());
    let data = Data::fixture();
    let board = fill(&subject, templates.for_subject(&subject), &data);

    let ports = ports();
    let page = render_in(Board, BoardProps { board }, data, BoardPath::home(), |dom| dom.provide_root_context(ports.clone()));

    assert_eq!(page.with("data-board")[0].attr("data-fills"), Some("true"));
    let holding: Vec<&El> = page.with("data-holds-chat").into_iter().filter(|stack| stack.attr("data-holds-chat") == Some("true")).collect();
    assert_eq!(holding.len(), 1);
    let chat = holding[0].with("data-chat").into_iter().find(|region| region.attr("data-chat") == Some("true")).unwrap();
    assert_eq!(chat.with("data-composer").len(), 1);
    assert_eq!(holding[0].with("data-board-seam").len(), 0, "the seam needs the window's layout, which this board has none of");
    let sheet = include_str!("../src/board/board.css");
    assert!(common::rule("  [data-chat=\"true\"] [data-chat-scroll]", sheet).contains("flex: 1"));
    assert!(common::rule("  [data-board][data-fills=\"true\"] > [data-grid]", sheet).contains("grid-template-rows: var(--board-rows)"));
    let grid = page.with("data-grid")[0].attr("style").unwrap_or_default().to_owned();
    assert!(grid.contains("--board-rows: auto minmax(0, 1fr)"), "the chat's band takes what the pane has left: {grid}");
    assert_eq!(tend_app::board::fill_rows(1, 3), "minmax(0, 1fr) auto auto");
    let narrow = &sheet[sheet.find("@container pane (width < 640px)").unwrap()..];
    assert!(common::rule("  [data-chat=\"true\"] [data-chat-scroll]", narrow).contains("max-height"), "a narrow pane bounds the chat as before");
}
