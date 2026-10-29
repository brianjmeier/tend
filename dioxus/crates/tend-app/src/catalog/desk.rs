use dioxus::prelude::*;
use tend_wire::next::Desk;

#[component]
pub fn ShowDesk(entry: Desk) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "desk" }
    }
}
