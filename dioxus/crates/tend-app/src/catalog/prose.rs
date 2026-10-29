use dioxus::prelude::*;
use tend_wire::next::Prose;

/// The HTML the daemon rendered from markdown. The daemon is the boundary that keeps a draw's own
/// markup out of it.
#[component]
pub fn ShowProse(entry: Prose) -> Element {
    rsx! {
        div { "data-view": "prose", dangerous_inner_html: entry.html }
    }
}
