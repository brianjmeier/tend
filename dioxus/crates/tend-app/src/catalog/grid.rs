use dioxus::prelude::*;
use tend_wire::next::Grid;

#[component]
pub fn ShowGrid(entry: Grid) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "grid" }
    }
}
