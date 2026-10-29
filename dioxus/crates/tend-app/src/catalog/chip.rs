use dioxus::prelude::*;
use tend_view::resolve;
use tend_wire::next::Chip;

use crate::face::dot_name;

/// The state's resolved word, coloured by its dot: amber when it waits on the person, red when it
/// stalled.
#[component]
pub fn ShowChip(entry: Chip) -> Element {
    let resolved = resolve(&entry.state);
    rsx! {
        span { "data-view": "chip", "data-dot": dot_name(resolved.dot), "{resolved.word}" }
    }
}
