//! The web build's root: a window of the one route over C8's shipped templates and fixture `Data`, under the
//! root contexts C8 names, so a browser draws the boards a daemon would serve.

use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;

use dioxus::prelude::*;
use jiff::tz::TimeZone;
use tend_view::fixture::templates;
use tend_view::{At, Data, SessionId, Templates};
use tend_world::{Clock, ManualClock, MemFiles, Timers};

use crate::catalog::conversation::composer::{Call, ComposerPorts, Turns, draft_store};
use crate::windows::{Layout, Window, WindowId};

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
    use_context_provider(|| Arc::new(clock.clone()) as Arc<dyn Clock>);
    use_context_provider(|| Arc::new(clock.clone()) as Arc<dyn Timers>);
    use_context_provider(|| TimeZone::UTC);
    use_context_provider(|| ports(&clock));
    use_context_provider(|| Signal::new(Data::fixture()));
    use_context_provider(|| Signal::new(Layout::default()));
    let shipped = use_hook(|| Templates::new(templates()));
    let shipped = match shipped {
        Ok(shipped) => shipped,
        Err(missing) => return rsx! { p { role: "alert", "The fixture has {missing}" } },
    };
    use_context_provider(|| shipped);
    rsx! {
        Sheet {}
        Window { id: WindowId(0) }
    }
}
