use dioxus::prelude::*;
use tend_wire::next::Opens;

#[component]
pub fn ShowOpens(entry: Opens) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "opens" }
    }
}
