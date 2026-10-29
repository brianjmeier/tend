use dioxus::prelude::*;
use tend_wire::next::Board;

#[component]
pub fn ShowBoard(entry: Board) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "board" }
    }
}
