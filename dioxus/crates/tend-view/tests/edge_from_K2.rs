//! What the app shell and board (K2: A2 fill, A3 catalog, A4 board, A5 face) need from the view contract (C8).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::{BTreeSet, HashSet};

use tend_view::fixture::templates;
use tend_view::{At, Data, Dot, Filled, Pose, RegionId, Resolved, Shown, Subject, Template, View, WorkState, fill};
use tend_wire::next::Source;

fn props<T: Clone + PartialEq + 'static>() {}

#[test]
fn the_types_a_component_takes_as_props_are_clone_and_partial_eq() {
    props::<Filled>();
    props::<Resolved>();
    props::<View>();
    props::<Subject>();
    props::<Template>();
}

#[test]
fn fill_takes_the_subject_its_template_the_data_and_the_wall_time() {
    let _fill: fn(&Subject, &Template, &Data, At) -> Filled = fill;
}

#[test]
fn a_filled_board_is_its_template_and_a_view_per_region() {
    let template = templates().remove(0);
    let filled = Filled { template: template.clone(), views: Vec::new() };
    let views: Vec<(RegionId, Shown)> = filled.views;
    assert!(views.is_empty());
    assert_eq!(filled.template, template);
}

fn dot_kind(dot: &Dot) -> &'static str {
    match dot {
        Dot::None => "none",
        Dot::You => "you",
        Dot::Stall => "stall",
    }
}

fn pose_kind(pose: &Pose) -> &'static str {
    match pose {
        Pose::Working => "working",
        Pose::Attentive => "attentive",
        Pose::Presenting => "presenting",
        Pose::Quiet => "quiet",
    }
}

#[test]
fn a_resolved_face_is_a_dot_a_pose_and_a_word() {
    let resolved = Resolved { dot: Dot::You, pose: Pose::Attentive, word: "waiting on you".into() };
    assert_eq!(dot_kind(&resolved.dot), "you");
    assert_eq!(pose_kind(&resolved.pose), "attentive");
    assert_eq!(resolved.word, "waiting on you");
}

#[test]
fn five_templates_ship_and_only_one_is_locked() {
    let shipped = templates();
    assert_eq!(shipped.len(), 5);
    let ids: HashSet<_> = shipped.iter().map(|t| t.id.clone()).collect();
    assert_eq!(ids.len(), 5);
    assert_eq!(shipped.iter().filter(|t| t.locked).count(), 1);
}

#[test]
fn each_subject_kind_finds_its_template_by_id() {
    let ids: BTreeSet<String> = templates().iter().map(|t| serde_json::to_value(&t.id).unwrap().as_str().unwrap().to_owned()).collect();
    let expected: BTreeSet<String> = ["home", "garden", "agent", "code-tendy", "settings"].into_iter().map(String::from).collect();
    assert_eq!(ids, expected);
}

#[test]
fn an_agent_cannot_draw_on_the_locked_template() {
    for template in templates().iter().filter(|t| t.locked) {
        assert!(template.regions.iter().all(|r| r.source != Source::Drawn), "{:?} has a drawn region", template.id);
    }
}

fn work_state_kind(state: &WorkState) -> &'static str {
    match state {
        WorkState::Working { .. } => "working",
        WorkState::Stalled { .. } => "stalled",
        WorkState::WaitingOnYou { .. } => "waiting-on-you",
        WorkState::Done { .. } => "done",
        WorkState::Waits { .. } => "waits",
        WorkState::Idle => "idle",
        WorkState::StoppedByDaemon => "stopped-by-daemon",
    }
}

#[test]
fn the_fixture_holds_an_agent_in_every_work_state() {
    let data = Data::fixture();
    let kinds: BTreeSet<&str> = data.agents.iter().map(|a| work_state_kind(&a.state)).collect();
    assert_eq!(kinds.len(), 7, "{kinds:?}");
}

#[test]
fn every_agent_in_the_fixture_is_in_a_garden_it_holds() {
    let data = Data::fixture();
    let gardens: HashSet<_> = data.gardens.iter().map(|g| g.id.clone()).collect();
    for agent in &data.agents {
        if let Some(garden) = &agent.garden {
            assert!(gardens.contains(garden), "{} names a garden the fixture lacks", agent.callsign);
        }
    }
}

#[test]
fn every_draw_in_the_fixture_lands_in_a_drawn_region_of_an_agent_it_holds() {
    let data = Data::fixture();
    let sessions: HashSet<_> = data.agents.iter().map(|a| a.session.clone()).collect();
    let drawn_regions: HashSet<_> =
        templates().into_iter().flat_map(|t| t.regions).filter(|r| matches!(r.source, Source::Drawn | Source::Standup)).map(|r| r.id).collect();
    assert!(!data.drawn.is_empty());
    for drawn in &data.drawn {
        assert!(sessions.contains(&drawn.session));
        assert!(drawn_regions.contains(&drawn.region));
    }
}

#[test]
fn every_callsign_in_the_fixture_is_distinct_and_said() {
    let data = Data::fixture();
    let callsigns: BTreeSet<&str> = data.agents.iter().map(|a| a.callsign.as_str()).collect();
    assert_eq!(callsigns.len(), data.agents.len());
    assert!(callsigns.iter().all(|c| !c.is_empty()));
}

#[test]
fn a_fixture_agents_callsign_is_not_its_session_id() {
    let data = Data::fixture();
    for agent in &data.agents {
        let session = serde_json::to_value(&agent.session).unwrap();
        assert_ne!(session.as_str(), Some(agent.callsign.as_str()), "a board that shows the session id where the callsign belongs passes against this fake");
    }
}

const DRAWN_VIEWS: &str = include_str!("../../tend-wire/fixtures/next/view.json");

fn drawn_of_kind<'a>(value: &'a serde_json::Value, kind: &str, found: &mut Vec<&'a serde_json::Value>) {
    match value {
        serde_json::Value::Array(items) => items.iter().for_each(|item| drawn_of_kind(item, kind, found)),
        serde_json::Value::Object(fields) => {
            if fields.get("kind").and_then(serde_json::Value::as_str) == Some(kind) {
                found.push(value);
            }
            fields.values().for_each(|field| drawn_of_kind(field, kind, found));
        }
        _ => {}
    }
}

#[test]
fn every_face_and_ask_the_drawn_view_fixture_names_is_one_the_data_fixture_holds() {
    let views: serde_json::Value = serde_json::from_str(DRAWN_VIEWS).unwrap();
    let data = Data::fixture();
    let sessions: BTreeSet<&str> = data.agents.iter().map(|agent| agent.session.as_str()).collect();
    let asks: Vec<(serde_json::Value, &str)> = data.asks.iter().map(|ask| (serde_json::to_value(&ask.from).unwrap(), ask.id.as_str())).collect();
    let mut faces = Vec::new();
    drawn_of_kind(&views, "face", &mut faces);
    let mut drawn_asks = Vec::new();
    drawn_of_kind(&views, "ask", &mut drawn_asks);
    assert!(!faces.is_empty() && !drawn_asks.is_empty());

    for face in faces {
        let session = face["session"].as_str().unwrap();
        assert!(
            sessions.contains(session),
            "a face drawn from C2's fixture over Data::fixture() finds no agent {session:?}, so it never shows a callsign, scarf or state"
        );
    }
    for ask in drawn_asks {
        let pair = (ask["from"].clone(), ask["ask"].as_str().unwrap());
        assert!(asks.contains(&pair), "an ask entry drawn from C2's fixture over Data::fixture() finds no ask {pair:?}");
    }
}
