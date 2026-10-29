use dioxus::prelude::*;
use tend_wire::next::Press;

#[component]
pub fn ShowPress(entry: Press) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "press" }
    }
}
