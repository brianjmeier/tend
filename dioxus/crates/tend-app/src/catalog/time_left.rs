use dioxus::prelude::*;
use tend_wire::next::TimeLeft;

#[component]
pub fn ShowTimeLeft(entry: TimeLeft) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "timeLeft" }
    }
}
