//! A note: who stepped in or refused, when, and what they said.

use dioxus::prelude::*;
use tend_wire::next::Note;

#[component]
pub fn ShowNote(entry: Note) -> Element {
    let Note { by, at, text } = entry;
    rsx! {
        p { "data-view": "note",
            span { "data-by": "", "{by}" }
            " "
            time { datetime: "{at}", "{at}" }
            " "
            span { "{text}" }
        }
    }
}
