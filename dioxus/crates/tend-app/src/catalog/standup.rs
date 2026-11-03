//! Home's stand-up: what the Home Tendy drew this morning under its byline, and until then that it
//! will.

use dioxus::prelude::*;
use jiff::tz::TimeZone;
use tend_view::{Data, Dot, Pose, Resolved, View};
use tend_wire::next::{Note, Prose};

use super::Show;
use super::prose::ShowProse;
use crate::face::{Edition, Face};

/// A Tendy's leaf, the design's loader.
pub(super) const LEAF: &str = "M12 22c-.5-3 .1-5.4 1.4-7.4C8 15.4 3.6 12.8 3 6c6.800-.6 10.200 2.200 11.200 7.200C15.300 11 17.300 9.500 21 9c-.3 5.700-3.200 8.100-6.500 8.200-.8 1.300-1.200 2.900-1 4.800z";

#[component]
pub fn ShowStandup() -> Element {
    let data = use_context::<Signal<Data>>();
    let drawn = data.read().standup().cloned();
    rsx! {
        div { "data-own": "standup", "data-standup": "",
            match drawn {
                Some(View::Note(note)) => rsx! { Signed { note } },
                Some(view) => rsx! { Show { view } },
                None => rsx! {
                    div { "data-standup-wait": "",
                        svg { view_box: "0 0 24 24", "aria-hidden": "true", path { d: LEAF } }
                        "Tendy draws this at 09:00."
                    }
                },
            }
        }
    }
}

/// The note as the design signs it: Tendy's smallest face, when it drew this, then its words.
#[component]
fn Signed(note: Note) -> Element {
    let zone = use_context::<TimeZone>();
    let time = note.at.to_zoned(zone).strftime("%H:%M").to_string();
    rsx! {
        TendyByline { words: "Drawn by Tendy at {time}" }
        ShowProse { entry: Prose { markdown: note.text } }
    }
}

/// Tendy's signature: its smallest face and what it says of what it did.
#[component]
pub(super) fn TendyByline(words: String) -> Element {
    let quiet = Resolved { dot: Dot::None, pose: Pose::Quiet, word: String::new() };
    rsx! {
        div { "data-standup-by": "",
            Face { callsign: "Tendy", scarf: "", edition: Edition::Blue, resolved: quiet }
            "{words}"
        }
    }
}
