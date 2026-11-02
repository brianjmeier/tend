//! The web build's root: the one route over C8's shipped templates and fixture `Data`, under the
//! root contexts C8 names, so a browser draws the boards a daemon would serve.

use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;

use dioxus::prelude::*;
use tend_view::fixture::templates;
use tend_view::{At, BoardPath, Data, SessionId, Subject, Templates, fill, roll_up};
use tend_world::{Clock, ManualClock, MemFiles};

use crate::board::Route;
use crate::catalog::conversation::composer::{Call, ComposerPorts, Turns, draft_store};

/// 2026-01-05T09:00:00Z, twenty minutes into the fixture's tunnels outage, the wall time the
/// fixture's own times are read against. The fixture's clock stands still there.
const NOW: At = At::constant(1_767_603_600, 0);

/// The fixture has no daemon, so every turn the composer asks for is refused in words.
struct NoDaemon;

const NO_DAEMON: &str = "This board is the fixture; no daemon runs behind it.";

impl Turns for NoDaemon {
    fn prompt<'a>(&'a self, _session: &'a SessionId, _words: &'a str) -> Call<'a, ()> {
        Box::pin(async { Err(NO_DAEMON.to_owned()) })
    }

    fn steer<'a>(&'a self, _session: &'a SessionId, _words: &'a str) -> Call<'a, ()> {
        Box::pin(async { Err(NO_DAEMON.to_owned()) })
    }

    fn stop<'a>(&'a self, _session: &'a SessionId) -> Call<'a, Vec<String>> {
        Box::pin(async { Err(NO_DAEMON.to_owned()) })
    }
}

/// The composer's ports with no daemon behind them, on `clock`.
pub fn ports(clock: &ManualClock) -> ComposerPorts {
    ComposerPorts {
        turns: Rc::new(NoDaemon),
        drafts: draft_store(Arc::new(MemFiles::default()), PathBuf::from("/drafts")),
        clock: Arc::new(clock.clone()),
        timers: Arc::new(clock.clone()),
    }
}

/// Its own component so the sheet is read once, not on every render of the root.
#[component]
fn Sheet() -> Element {
    rsx! { document::Style { "{crate::sheet::SHEET}" } }
}

#[component]
pub fn App() -> Element {
    let clock = use_hook(|| ManualClock::starting_at(NOW));
    let wall: Arc<dyn Clock> = use_context_provider(|| Arc::new(clock.clone()) as Arc<dyn Clock>);
    use_context_provider(|| ports(&clock));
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
    let board = fill(subject, shipped.for_subject(subject), &data, wall.wall());
    let asks = u32::try_from(data.asks.len()).unwrap_or(u32::MAX);
    let states: Vec<_> = data.agents.iter().map(|agent| agent.state.clone()).collect();
    let working = roll_up(&states).working;
    rsx! {
        Sheet {}
        Route { board, asks, working }
    }
}
