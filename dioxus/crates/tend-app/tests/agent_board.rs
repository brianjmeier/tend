//! An agent's board in its four states, as the design's Agent template draws them.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::rc::Rc;

use common::{El, render_in};
use tend_app::board::{Board, BoardProps};
use tend_app::catalog::conversation::composer::{Call, ComposerPorts, Turns, draft_store};
use tend_app::catalog::terminal::TakenOver;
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
        let taken = dom.in_scope(dioxus::prelude::ScopeId::ROOT, || dioxus::prelude::Signal::new(TakenOver::default()));
        dom.provide_root_context(taken);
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
fn a_stalled_agents_composer_says_the_word_offers_take_over_and_turns_send_off() {
    let page = chat(with_state(WorkState::Stalled { silent_for: std::time::Duration::from_secs(18 * 60) }));

    assert_eq!(page.with("data-st")[0].words(), "silent 18 min");
    assert_eq!(page.with("data-composer")[0].attr("data-stalled"), Some("true"));
    let words: Vec<String> = page.tagged("button").iter().map(|button| button.words()).collect();
    assert_eq!(words, ["Take over", "Send"]);
    assert_eq!(page.with("data-send")[0].attr("disabled"), Some("true"));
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
