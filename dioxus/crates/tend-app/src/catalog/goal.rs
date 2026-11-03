//! A garden's Goal region: its name, what it is for, when it ends, and how its agents stand. Errands
//! is where a new agent starts, so its Goal holds New agent.

use dioxus::prelude::*;
use tend_view::{Data, Garden, GardenId, roll_up};
use tend_wire::next::ERRANDS;

use super::conversation::composer::NewAgent;
use super::garden_card::{Tile, attention_words};

/// What the garden is for and when it ends, as one line.
pub fn purpose(garden: &Garden) -> String {
    let goal = garden.goal.trim_end_matches('.');
    match &garden.end_condition {
        Some(end) => format!("{goal}. Ends when {end}."),
        None => format!("{goal}. Ongoing, no end set."),
    }
}

#[component]
pub fn ShowGoal(garden: GardenId) -> Element {
    let data = use_context::<Signal<Data>>();
    let data = data.read();
    let Some(shown) = data.gardens.iter().find(|shown| shown.id == garden) else { return rsx! {} };
    let states: Vec<_> = data.agents.iter().filter(|agent| agent.garden.as_ref() == Some(&garden)).map(|agent| agent.state.clone()).collect();
    let attention = roll_up(&states);
    let words = attention_words(&attention);
    let look = if attention.stalled > 0 {
        "stall"
    } else if attention.waiting > 0 {
        "you"
    } else {
        "work"
    };
    rsx! {
        div { "data-own": "goal",
            div {
                h2 {
                    Tile { slot: shown.slot(), large: true }
                    "{shown.name}"
                }
                p { {purpose(shown)} }
            }
            if !words.is_empty() {
                span { "data-st": look, "{words}" }
            }
            if garden == ERRANDS {
                NewAgent { garden: garden.clone() }
            }
        }
    }
}
