use dioxus::prelude::*;
use tend_view::SessionId;

#[component]
pub fn ShowHeader(session: SessionId) -> Element {
    let _unbuilt = session;
    rsx! {
        div { "data-own": "header" }
    }
}
