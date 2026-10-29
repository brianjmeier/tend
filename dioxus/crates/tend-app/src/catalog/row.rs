use dioxus::prelude::*;
use tend_wire::next::Row;

#[component]
pub fn ShowRow(entry: Row) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "row" }
    }
}
