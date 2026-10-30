//! The web build's root: the one route over C8's shipped templates and fixture `Data`, under the
//! two root contexts, so a browser draws the boards a daemon would serve.

use dioxus::prelude::*;
use tend_view::fixture::templates;
use tend_view::{At, BoardPath, Data, Subject, Templates, fill, roll_up};

use crate::board::Route;

/// 2026-01-05T09:00:00Z, twenty minutes into the fixture's tunnels outage, the wall time the
/// fixture's own times are read against.
const NOW: At = At::constant(1_767_603_600, 0);

#[component]
pub fn App() -> Element {
    let data = use_context_provider(|| Signal::new(Data::fixture()));
    let path = use_context_provider(|| Signal::new(BoardPath::home()));
    let shipped = use_hook(|| Templates::new(templates()));
    let shipped = match shipped {
        Ok(shipped) => shipped,
        Err(missing) => return rsx! { p { role: "alert", "The fixture has {missing}" } },
    };
    let data = data.read();
    let path = path.read();
    let subject = path.subjects().last().unwrap_or(&Subject::Home);
    let board = fill(subject, shipped.for_subject(subject), &data, NOW);
    let asks = u32::try_from(data.asks.len()).unwrap_or(u32::MAX);
    let states: Vec<_> = data.agents.iter().map(|agent| agent.state.clone()).collect();
    let working = roll_up(&states).working;
    rsx! {
        Route { board, asks, working }
    }
}
