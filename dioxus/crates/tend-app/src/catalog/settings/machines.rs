//! Settings › Machines: each machine's link in its own word (never one "Reconnecting" for every
//! state), "Sign in again" when it is signed out, and its memory floor: the person's, or a quarter
//! of the machine's memory.

use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use dioxus::prelude::*;
use tend_wire::r#gen::types::{FloorSource, MemoryFacts};
use tend_wire::next::{At, LinkState};
use tend_world::Clock;

use crate::catalog::code_tendies::span;
use crate::catalog::conversation::composer::Call;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MachineView {
    pub name: String,
    pub link: LinkState,
    /// None while the machine cannot be read.
    pub memory: Option<MemoryFacts>,
}

/// The daemon's sign-in for a machine whose link is signed out.
pub trait MachinePresses {
    fn sign_in<'a>(&'a self, machine: &'a str) -> Call<'a, ()>;
}

/// The link's state in words, its outage read against `now`.
pub fn link_words(link: &LinkState, now: At) -> String {
    match link {
        LinkState::Connected => "connected".to_owned(),
        LinkState::Slow => "slow to answer".to_owned(),
        LinkState::DevboxBusy => "busy".to_owned(),
        LinkState::SignedOut => "signed out".to_owned(),
        LinkState::Updating => "updating".to_owned(),
        LinkState::Down { since } => format!("down for {}", span(Duration::try_from(now.duration_since(*since)).unwrap_or_default())),
    }
}

fn gigabytes(bytes: &serde_json::Number) -> String {
    format!("{:.1} GB", bytes.as_f64().unwrap_or_default() / 1e9)
}

/// The memory floor in words: how much stays free before an agent or a database waits to start.
pub fn floor_words(memory: &MemoryFacts) -> String {
    let whose = match memory.floor {
        FloorSource::Set => "yours".to_owned(),
        FloorSource::Derived => format!("a quarter of {}", gigabytes(&memory.total_bytes)),
    };
    format!("Keeps {} free ({whose}); {} free now", gigabytes(&memory.floor_bytes), gigabytes(&memory.available_bytes))
}

#[component]
pub fn Machines(m: Vec<MachineView>) -> Element {
    let now = use_context::<Arc<dyn Clock>>().wall();
    rsx! {
        ul { "data-machines": "",
            for machine in m {
                Machine { key: "{machine.name}", line: link_words(&machine.link, now), machine }
            }
        }
    }
}

#[component]
fn Machine(machine: MachineView, line: String) -> Element {
    // shortcut: until C8 names `Rc<dyn MachinePresses>` as a root context, Sign in again is drawn
    // disabled without one.
    let presses = try_use_context::<Rc<dyn MachinePresses>>();
    let mut refused = use_signal(|| None::<String>);
    let off = presses.is_none();
    let MachineView { name, link, memory } = machine;
    let sign_in = {
        let name = name.clone();
        move |_| {
            if let Some(presses) = presses.clone() {
                let name = name.clone();
                spawn(async move { refused.set(presses.sign_in(&name).await.err()) });
            }
        }
    };
    rsx! {
        li { "data-machine": "{name}",
            h3 { "{name}" }
            span { "data-link": "", "{line}" }
            if link == LinkState::SignedOut {
                button { r#type: "button", disabled: off, onclick: sign_in, "Sign in again" }
            }
            if let Some(memory) = memory {
                p { "data-floor": "", "{floor_words(&memory)}" }
            }
            if let Some(why) = refused.read().clone() {
                p { role: "alert", "data-refused": "", "{why}" }
            }
        }
    }
}
