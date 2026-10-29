use dioxus::prelude::*;
use tend_view::{Dot, resolve};
use tend_wire::next::Chip;

/// The state's resolved word, coloured by its dot: amber when it waits on the person, red when it
/// stalled.
#[component]
pub fn ShowChip(entry: Chip) -> Element {
    let resolved = resolve(&entry.state);
    rsx! {
        span { "data-view": "chip", "data-dot": dot_name(resolved.dot), "{resolved.word}" }
    }
}

/// A dot as the sheets select it.
pub(crate) fn dot_name(dot: Dot) -> &'static str {
    match dot {
        Dot::None => "none",
        Dot::You => "you",
        Dot::Stall => "stall",
    }
}
