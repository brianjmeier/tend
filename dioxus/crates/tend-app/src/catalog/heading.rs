use dioxus::prelude::*;
use tend_wire::next::Heading;

#[component]
pub fn ShowHeading(entry: Heading) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "heading" }
    }
}
