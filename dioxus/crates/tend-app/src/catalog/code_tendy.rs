use dioxus::prelude::*;
use tend_view::TendyId;

#[component]
pub fn ShowLog(tendy: TendyId) -> Element {
    let _unbuilt = tendy;
    rsx! {
        div { "data-own": "log" }
    }
}
