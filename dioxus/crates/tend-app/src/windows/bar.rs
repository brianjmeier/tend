//! The window's own facts in its bar: the asks count, how many agents work, a Tend-wide outage in
//! their place, and the time. The same everywhere.

use std::sync::Arc;
use std::time::Duration;

use dioxus::prelude::*;
use jiff::tz::TimeZone;
use tend_view::{At, Data, Subject, TendyId, roll_up};
use tend_wire::next::TendyState;
use tend_world::{Clock, Timers};

use super::{Layout, Opening, WindowId};
use crate::kit::tip::{Shows, Tip};

/// The Safety gate's scarf: while the Tendy wearing it is stopped, every tool is refused.
pub use tend_view::GATE;

/// What the bar says of the whole of Tend.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Facts {
    pub asks: u32,
    pub working: u32,
    /// The stopped Safety gate, which takes the working count's place.
    pub outage: Option<TendyId>,
}

pub fn facts(data: &Data) -> Facts {
    let states: Vec<_> = data.agents.iter().map(|agent| agent.state.clone()).collect();
    let outage = data.code_tendies.iter().find(|tendy| tendy.scarf.as_str() == GATE && matches!(tendy.state, TendyState::Stopped { .. }));
    Facts { asks: u32::try_from(data.asks.len()).unwrap_or(u32::MAX), working: roll_up(&states).working, outage: outage.map(|tendy| tendy.id.clone()) }
}

fn time_words(at: At, zone: &TimeZone) -> String {
    at.to_zoned(zone.clone()).strftime("%a %H:%M").to_string()
}

/// The time, redrawn as each minute turns.
#[component]
fn Now() -> Element {
    let clock = use_context::<Arc<dyn Clock>>();
    let timers = use_context::<Arc<dyn Timers>>();
    let zone = use_context::<TimeZone>();
    let mut shown = {
        let (clock, zone) = (clock.clone(), zone.clone());
        use_signal(move || time_words(clock.wall(), &zone))
    };
    use_future(move || {
        let (clock, timers, zone) = (clock.clone(), timers.clone(), zone.clone());
        async move {
            loop {
                let into_minute = clock.wall().as_second().rem_euclid(60).unsigned_abs();
                timers.sleep_until(clock.now() + Duration::from_secs(60 - into_minute)).await;
                shown.set(time_words(clock.wall(), &zone));
            }
        }
    });
    rsx! { span { "data-clock": "", "{shown}" } }
}

/// Once Home has drawn, brings its Asks region into view.
const SCROLL_TO_ASKS: &str = "setTimeout(() => document.querySelector('[data-region=\"asks\"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 80);";

/// The bar's right end. The asks count opens Home in the focused pane and scrolls to its Asks.
#[component]
pub fn BarFacts(id: WindowId) -> Element {
    let mut layout = use_context::<Signal<Layout>>();
    let data = use_context::<Signal<Data>>();
    let Facts { asks, working, outage } = facts(&data.read());
    let asks_word = if asks == 1 { "ask" } else { "asks" };
    let running = outage.is_none();
    rsx! {
        div { "data-facts": "",
            if let Some(gate) = outage {
                Tip { words: "Open the Safety gate", keys: None, shows: Shows::Always,
                    press: move |tipped: Vec<Attribute>| rsx! {
                        button {
                            r#type: "button",
                            "data-st": "stall",
                            "data-count": "outage",
                            onclick: {
                                let gate = gate.clone();
                                move |_| layout.write().open(id, Subject::CodeTendy(gate.clone()), Opening::Here)
                            },
                            ..tipped,
                            "Safety gate stopped · all tools refused"
                        }
                    },
                }
            }
            if asks > 0 {
                Tip { words: "See your asks on Home", keys: None, shows: Shows::Always,
                    press: move |tipped: Vec<Attribute>| rsx! {
                        button {
                            r#type: "button",
                            "data-st": "you",
                            "data-count": "asks",
                            onclick: move |_| {
                                layout.write().open(id, Subject::Home, Opening::Here);
                                document::eval(SCROLL_TO_ASKS);
                            },
                            ..tipped,
                            "{asks} {asks_word}"
                        }
                    },
                }
            } else {
                span { "data-st": "done", "data-count": "asks", "no asks" }
            }
            if running {
                if working > 0 {
                    span { "data-st": "work", "data-count": "working", "{working} working" }
                } else {
                    span { "data-st": "done", "data-count": "working", "nothing running" }
                }
            }
            Now {}
        }
    }
}
