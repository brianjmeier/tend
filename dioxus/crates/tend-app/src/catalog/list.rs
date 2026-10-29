use dioxus::prelude::*;
use tend_wire::next::List;

use super::Show;

#[component]
pub fn ShowList(entry: List) -> Element {
    rsx! {
        ul { "data-view": "list",
            for (n, view) in entry.items.into_iter().enumerate() {
                li { key: "{n}", Show { view } }
            }
        }
    }
}
