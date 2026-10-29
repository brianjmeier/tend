use dioxus::prelude::*;
use tend_wire::next::Progress;

/// A bar, and how far in words; the words are what a screen reader reads.
#[component]
pub fn ShowProgress(entry: Progress) -> Element {
    let Progress { value, max } = entry;
    rsx! {
        div { "data-view": "progress",
            progress { value: "{value}", max: "{max}", aria_hidden: "true" }
            span { "{value} of {max}" }
        }
    }
}
