use dioxus::prelude::*;
use tend_wire::next::Stack;

use super::Show;

#[component]
pub fn ShowStack(entry: Stack) -> Element {
    rsx! {
        div { "data-view": "stack",
            for (n, view) in entry.items.into_iter().enumerate() {
                Show { key: "{n}", view }
            }
        }
    }
}
