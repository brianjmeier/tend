use dioxus::prelude::*;

#[component]
pub fn ShowCodeTendies() -> Element {
    rsx! {
        div { "data-own": "codeTendies" }
    }
}
