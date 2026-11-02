//! Settings › Machines: each machine's link in its own word (never one "Reconnecting" for every
//! state) and its memory floor, the person's or a quarter of the machine's memory, which the person
//! sets through `memory.configure`. No press is drawn without a daemon verb behind it (KI-28): a
//! signed-out machine says so and offers no sign-in, which no verb runs yet.

use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use dioxus::prelude::*;
use tend_wire::r#gen::types::{FloorSource, MemoryFacts};
use tend_wire::next::{At, LinkState, MemoryFloor};
use tend_world::Clock;

use crate::catalog::code_tendies::span;
use crate::catalog::conversation::composer::Call;
use crate::catalog::press::{Pressing, run};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MachineView {
    pub name: String,
    pub link: LinkState,
    /// None while the machine cannot be read.
    pub memory: Option<MemoryFacts>,
}

/// The daemon's `memory.configure`.
pub trait MachinePresses {
    fn set_floor<'a>(&'a self, floor: &'a MemoryFloor) -> Call<'a, ()>;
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

/// The starts that wait for memory now, in words; none while none waits.
pub fn waiting_words(memory: &MemoryFacts) -> Option<String> {
    match memory.waiting.as_u64().unwrap_or_default() {
        0 => None,
        1 => Some("1 start waits for memory".to_owned()),
        n => Some(format!("{n} starts wait for memory")),
    }
}

/// The floor the person typed, in GB, as bytes.
pub fn floor_bytes(typed: &str) -> Result<u64, String> {
    let refused = || "Give the floor in GB, like 4".to_owned();
    let (whole, fraction) = typed.trim().split_once('.').unwrap_or((typed.trim(), ""));
    let fraction = format!("{fraction:0<9}");
    match (whole.parse::<u64>(), fraction.len() == 9 && fraction.bytes().all(|b| b.is_ascii_digit())) {
        (Ok(gb), true) => gb.checked_mul(1_000_000_000).and_then(|bytes| bytes.checked_add(fraction.parse().ok()?)).ok_or_else(refused),
        _ => Err(refused()),
    }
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
    // shortcut: until C8 names `Rc<dyn MachinePresses>` as a root context (refused until step 3 is
    // on main), the floor's presses are drawn disabled without one.
    let presses = try_use_context::<Rc<dyn MachinePresses>>();
    let mut pressing = use_signal(Pressing::default);
    let mut typed = use_signal(String::new);
    let busy = *pressing.read() == Pressing::Busy;
    let unbound = presses.is_none();
    let off = unbound || busy;
    let MachineView { name, memory, .. } = machine;
    let send = {
        let name = name.clone();
        move |floor_bytes: Option<u64>| {
            if let Some(presses) = presses.clone() {
                let floor = MemoryFloor { machine: name.clone(), floor_bytes };
                spawn(async move { run(presses.set_floor(&floor), &mut |now| pressing.set(now)).await });
            }
        }
    };
    let keep = send.clone();
    let quarter = send;
    rsx! {
        li { "data-machine": "{name}",
            h3 { "{name}" }
            span { "data-link": "", "{line}" }
            if let Some(memory) = memory {
                p { "data-floor": "", "{floor_words(&memory)}" }
                if let Some(waiting) = waiting_words(&memory) {
                    p { "data-waiting": "", "{waiting}" }
                }
                form {
                    "data-floor-form": "",
                    onsubmit: move |event| {
                        event.prevent_default();
                        match floor_bytes(&typed.read()) {
                            Ok(bytes) => keep(Some(bytes)),
                            Err(why) => pressing.set(Pressing::Refused(why)),
                        }
                    },
                    input {
                        r#type: "number",
                        min: "0",
                        step: "any",
                        disabled: unbound,
                        aria_label: "GB to keep free",
                        value: "{typed}",
                        oninput: move |event| typed.set(event.value()),
                    }
                    button { r#type: "submit", disabled: off, aria_busy: busy, "Keep this free" }
                    if memory.floor == FloorSource::Set {
                        button { r#type: "button", disabled: off, onclick: move |_| quarter(None), "Use a quarter" }
                    }
                }
            }
            if let Pressing::Refused(why) = &*pressing.read() {
                p { role: "alert", "data-refused": "", "{why}" }
            }
        }
    }
}
