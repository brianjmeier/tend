use dioxus::prelude::*;
use tend_wire::next::List;

#[component]
pub fn ShowList(entry: List) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "list" }
    }
}
