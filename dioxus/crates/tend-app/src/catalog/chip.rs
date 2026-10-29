use dioxus::prelude::*;
use tend_wire::next::Chip;

#[component]
pub fn ShowChip(entry: Chip) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "chip" }
    }
}
