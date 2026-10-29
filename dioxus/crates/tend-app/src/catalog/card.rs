use dioxus::prelude::*;
use tend_wire::next::Card;

#[component]
pub fn ShowCard(entry: Card) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "card" }
    }
}
