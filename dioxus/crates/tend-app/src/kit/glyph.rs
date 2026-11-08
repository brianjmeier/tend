//! A press's glyph, from the design's line icons.

use dioxus::prelude::*;

#[component]
pub fn Glyph(d: &'static str) -> Element {
    rsx! {
        svg { "data-glyph": "", "aria-hidden": "true", view_box: "0 0 24 24",
            path { d }
        }
    }
}
