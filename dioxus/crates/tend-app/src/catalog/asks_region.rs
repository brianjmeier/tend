use dioxus::prelude::*;
use tend_view::Asker;

#[component]
pub fn ShowAsks(#[props(!optional)] asker: Option<Asker>) -> Element {
    let _unbuilt = asker;
    rsx! {
        div { "data-own": "asks" }
    }
}
