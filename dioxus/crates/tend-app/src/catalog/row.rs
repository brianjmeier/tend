use dioxus::prelude::*;
use tend_wire::next::Row;

use super::Show;

#[component]
pub fn ShowRow(entry: Row) -> Element {
    rsx! {
        div { "data-view": "row",
            for (n, view) in entry.items.into_iter().enumerate() {
                Show { key: "{n}", view }
            }
        }
    }
}
