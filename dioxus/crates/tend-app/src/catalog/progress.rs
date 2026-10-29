use dioxus::prelude::*;
use tend_wire::next::Progress;

#[component]
pub fn ShowProgress(entry: Progress) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "progress" }
    }
}
