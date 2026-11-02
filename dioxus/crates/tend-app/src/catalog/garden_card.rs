//! A garden on Home: its name opens it, its goal, how its agents roll up, and its roster; and the
//! Garden template's roster rows. Stations stand in for gardens and draw no colour of their own:
//! only the faces wear scarf colours.

use dioxus::prelude::*;
use tend_view::{Attention, BoardPath, Data, Dot, Garden, GardenId, SessionId, Subject, View, roll_up};
use tend_wire::next::Face;

use super::Show;
use crate::face::dot_name;

/// What a garden card shows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GardenCardView {
    pub garden: GardenId,
    pub name: String,
    pub goal: String,
    pub end_met: bool,
    pub attention: Attention,
    /// The garden's agents, grouped by scarf in the order the garden lists its scarves.
    pub roster: Vec<SessionId>,
}

impl GardenCardView {
    pub fn of(garden: &Garden, data: &Data) -> GardenCardView {
        let mut agents: Vec<_> = data.agents.iter().filter(|agent| agent.garden.as_ref() == Some(&garden.id)).collect();
        agents.sort_by_key(|agent| garden.scarves.iter().position(|scarf| *scarf == agent.scarf).unwrap_or(usize::MAX));
        let states: Vec<_> = agents.iter().map(|agent| agent.state.clone()).collect();
        GardenCardView {
            garden: garden.id.clone(),
            name: garden.name.clone(),
            goal: garden.goal.clone(),
            end_met: garden.end_met.is_some(),
            attention: roll_up(&states),
            roster: agents.into_iter().map(|agent| agent.session.clone()).collect(),
        }
    }
}

/// "2 working · 1 stalled · 1 waiting on you", leaving out what is zero; empty when all are.
pub fn attention_words(attention: &Attention) -> String {
    [(attention.working, "working"), (attention.stalled, "stalled"), (attention.waiting, "waiting on you")]
        .into_iter()
        .filter(|(count, _)| *count > 0)
        .map(|(count, word)| format!("{count} {word}"))
        .collect::<Vec<_>>()
        .join(" · ")
}

#[component]
pub fn GardenCard(card: GardenCardView) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    let GardenCardView { garden, name, goal, end_met, attention, roster } = card;
    let dot = attention.dot();
    let words = attention_words(&attention);
    rsx! {
        article { "data-garden-card": "{garden}",
            header {
                button { r#type: "button", onclick: move |_| path.write().open(Subject::Garden(garden.clone())), "{name}" }
                if dot != Dot::None {
                    span { "data-state-dot": dot_name(dot), aria_hidden: "true" }
                }
                if !words.is_empty() {
                    span { "data-attention": "", "{words}" }
                }
                if end_met {
                    span { "data-end-met": "", "end met" }
                }
            }
            p { "data-goal": "", "{goal}" }
            if !roster.is_empty() {
                div { "data-roster": "",
                    for session in roster {
                        Show { key: "{session}", view: View::Face(Face { session }) }
                    }
                }
            }
        }
    }
}

/// Home's gardens region: a card per garden.
#[component]
pub fn ShowGardens() -> Element {
    let data = use_context::<Signal<Data>>();
    let data = data.read();
    let cards: Vec<_> = data.gardens.iter().map(|garden| GardenCardView::of(garden, &data)).collect();
    rsx! {
        div { "data-own": "gardens",
            for card in cards {
                GardenCard { key: "{card.garden}", card }
            }
        }
    }
}

/// The Garden template's roster region for `garden`: its agents, each saying whether it runs gated.
#[component]
pub fn ShowRoster(garden: GardenId) -> Element {
    let data = use_context::<Signal<Data>>();
    let rows = data
        .read()
        .agents
        .iter()
        .filter(|agent| agent.garden.as_ref() == Some(&garden))
        .map(|agent| RosterRow { session: agent.session.clone(), gated: agent.gated })
        .collect();
    rsx! {
        div { "data-own": "roster", Roster { rows } }
    }
}

/// One agent on a garden's roster, and whether its program's own commands go through the gate.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RosterRow {
    pub session: SessionId,
    /// False when its program has no blocking hook (F8): its own commands run unjudged.
    pub gated: bool,
}

/// The Garden template's roster: a row per agent, its face and, when its program has no blocking
/// hook, "runs ungated".
#[component]
pub fn Roster(rows: Vec<RosterRow>) -> Element {
    rsx! {
        ul { "data-roster-rows": "",
            for RosterRow { session, gated } in rows {
                li { key: "{session}", "data-roster-row": "{session}",
                    Show { view: View::Face(Face { session: session.clone() }) }
                    if !gated {
                        span { "data-ungated": "", "runs ungated" }
                    }
                }
            }
        }
    }
}
