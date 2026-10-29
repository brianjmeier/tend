use dioxus::prelude::*;
use tend_wire::next::Page;

#[component]
pub fn ShowPage(entry: Page) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "page" }
    }
}
