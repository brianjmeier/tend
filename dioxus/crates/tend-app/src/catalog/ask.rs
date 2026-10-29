use dioxus::prelude::*;
use tend_wire::next::AskEntry;

#[component]
pub fn ShowAsk(entry: AskEntry) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "ask" }
    }
}
