use dioxus::prelude::*;
use tend_wire::next::Stack;

#[component]
pub fn ShowStack(entry: Stack) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "stack" }
    }
}
