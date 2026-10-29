use dioxus::prelude::*;
use tend_wire::next::Prose;

#[component]
pub fn ShowProse(entry: Prose) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "prose" }
    }
}
