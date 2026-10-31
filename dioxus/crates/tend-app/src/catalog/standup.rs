use dioxus::prelude::*;

#[component]
pub fn ShowStandup() -> Element {
    rsx! {
        div { "data-own": "standup" }
    }
}
