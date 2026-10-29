use dioxus::prelude::*;
use tend_wire::next::Face;

#[component]
pub fn ShowFace(entry: Face) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "face" }
    }
}
