use dioxus::prelude::*;
use tend_view::GardenId;

#[component]
pub fn ShowGardens() -> Element {
    rsx! {
        div { "data-own": "gardens" }
    }
}

#[component]
pub fn ShowRoster(garden: GardenId) -> Element {
    let _unbuilt = garden;
    rsx! {
        div { "data-own": "roster" }
    }
}
