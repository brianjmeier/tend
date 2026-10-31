//! Home's stand-up: how every agent rolls up, in words, the working count first.

use dioxus::prelude::*;
use tend_view::{Data, roll_up};

use super::garden_card::attention_words;

#[component]
pub fn ShowStandup() -> Element {
    let data = use_context::<Signal<Data>>();
    let states: Vec<_> = data.read().agents.iter().map(|agent| agent.state.clone()).collect();
    let words = attention_words(&roll_up(&states));
    rsx! {
        p { "data-own": "standup", "data-standup": "",
            if words.is_empty() { "Nobody is working" } else { "{words}" }
        }
    }
}
