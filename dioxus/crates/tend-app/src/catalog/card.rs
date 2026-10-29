use dioxus::prelude::*;
use tend_wire::next::Card;

use super::Show;

#[component]
pub fn ShowCard(entry: Card) -> Element {
    rsx! {
        div { "data-view": "card",
            for (n, view) in entry.items.into_iter().enumerate() {
                Show { key: "{n}", view }
            }
        }
    }
}
