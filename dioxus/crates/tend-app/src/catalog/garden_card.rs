//! A garden on Home: its tile and name, which open it, its state word, the faces at work, what it is
//! for, and how it ends; "end met" with its two answers when a garden with an end condition says so.
//! The Garden template's roster rows are here too.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::{Attention, BoardPath, Data, Garden, GardenId, SessionId, Subject, View, roll_up};
use tend_wire::next::Face;

use super::Show;
use super::new_garden::{GardenVerb, GardenVerbs, NewGardenCard};
use super::press::{Pressing, run};

/// What a garden card shows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GardenCardView {
    pub garden: GardenId,
    pub slot: u8,
    pub name: String,
    pub goal: String,
    pub end_condition: Option<String>,
    /// Why its end condition holds. A garden with no end condition never has one.
    pub end_met: Option<String>,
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
            slot: garden.slot(),
            name: garden.name.clone(),
            goal: garden.goal.clone(),
            end_condition: garden.end_condition.clone(),
            end_met: garden.end_condition.as_ref().and(garden.end_met.as_ref()).map(|met| met.why.clone()),
            attention: roll_up(&states),
            roster: agents.into_iter().map(|agent| agent.session.clone()).collect(),
        }
    }

    /// Its state word and how it looks: what most needs the person, once.
    fn word(&self) -> Option<(&'static str, String)> {
        let Attention { working, stalled, waiting, .. } = self.attention;
        if self.end_met.is_some() {
            Some(("done", "end met".to_owned()))
        } else if stalled > 0 {
            Some(("stall", format!("{stalled} stalled")))
        } else if waiting > 0 {
            Some(("you", format!("{waiting} {}", if waiting == 1 { "ask" } else { "asks" })))
        } else if working > 0 {
            Some(("work", format!("{working} working")))
        } else {
            None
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

/// A garden's colour: a square tile beside its name.
#[component]
pub fn Tile(slot: u8, #[props(default)] large: bool) -> Element {
    rsx! {
        i { "data-tile": if large { "large" } else { "" }, "aria-hidden": "true", style: "--gc: var(--color-station-{slot}-mark)" }
    }
}

/// A press's glyph, from the design's line icons.
#[component]
pub fn Glyph(d: &'static str) -> Element {
    rsx! {
        svg { "data-glyph": "", "aria-hidden": "true", view_box: "0 0 24 24",
            path { d }
        }
    }
}

/// A press on a garden's verbs: busy until the daemon answers, its refusal in the daemon's words.
#[component]
pub fn Action(label: &'static str, glyph: &'static str, look: &'static str, verb: GardenVerb) -> Element {
    let verbs = try_use_context::<Rc<dyn GardenVerbs>>();
    let mut pressing = use_signal(Pressing::default);
    let busy = *pressing.read() == Pressing::Busy;
    rsx! {
        button {
            r#type: "button",
            "data-btn": look,
            disabled: verbs.is_none() || busy,
            aria_busy: busy,
            onclick: move |_| {
                if let Some(verbs) = verbs.clone() {
                    let verb = verb.clone();
                    spawn(async move { run(verbs.act(&verb), &mut |now| pressing.set(now)).await });
                }
            },
            Glyph { d: glyph }
            "{label}"
        }
        if let Pressing::Refused(why) = &*pressing.read() {
            span { role: "alert", "data-refused": "", "{why}" }
        }
    }
}

#[component]
pub fn GardenCard(card: GardenCardView) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    let word = card.word();
    let GardenCardView { garden, slot, name, goal, end_condition, end_met, roster, .. } = card;
    let (open, close, keep) = (garden.clone(), garden.clone(), garden.clone());
    rsx! {
        article { "data-garden-card": "{garden}",
            header {
                span { "data-gname": "",
                    Tile { slot }
                    button { r#type: "button", onclick: move |_| path.write().open(Subject::Garden(open.clone())), "{name}" }
                }
                if let Some((look, word)) = word {
                    span { "data-st": look, "{word}" }
                }
            }
            if !roster.is_empty() {
                div { "data-roster": "",
                    for session in roster {
                        Show { key: "{session}", view: View::Face(Face { session }) }
                    }
                }
            }
            if let Some(why) = end_met {
                p { "data-garden-end": "",
                    if let Some(end) = end_condition {
                        "Ends when {end}. "
                    }
                    span { "{why}" }
                }
                div { "data-garden-actions": "",
                    Action { label: "Confirm and close", glyph: "M5 12l5 5 9-10", look: "sm", verb: GardenVerb::Close(close) }
                    Action { label: "Keep it open", glyph: "M4 12a8 8 0 1 0 3-6.2M4 4v5h5", look: "ghost", verb: GardenVerb::KeepOpen(keep) }
                }
            } else {
                p { "data-garden-line": "", "{goal}" }
                p { "data-garden-meta": "",
                    match end_condition {
                        Some(end) => rsx! { "Ends when {end}" },
                        None => rsx! { "ongoing · no end set" },
                    }
                }
            }
        }
    }
}

/// Home's gardens region: a card per garden, Home not among them, then New garden.
#[component]
pub fn ShowGardens() -> Element {
    let data = use_context::<Signal<Data>>();
    let data = data.read();
    let cards: Vec<_> = data.listed_gardens().map(|garden| GardenCardView::of(garden, &data)).collect();
    rsx! {
        div { "data-own": "gardens",
            for card in cards {
                GardenCard { key: "{card.garden}", card }
            }
            NewGardenCard {}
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
