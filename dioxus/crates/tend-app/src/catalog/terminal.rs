use dioxus::prelude::*;
use tend_wire::next::Terminal;

#[component]
pub fn ShowTerminal(entry: Terminal) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "terminal" }
    }
}
