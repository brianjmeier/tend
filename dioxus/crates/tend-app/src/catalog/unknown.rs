use dioxus::prelude::*;
use serde_json::Value;

#[component]
pub fn ShowUnknown(value: Value) -> Element {
    let _unbuilt = value;
    rsx! {
        div { "data-view": "unknown" }
    }
}
