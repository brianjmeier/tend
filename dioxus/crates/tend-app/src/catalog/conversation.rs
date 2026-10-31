pub mod composer;
pub mod rows;

use dioxus::prelude::*;
use tend_wire::next::Conversation;

#[component]
pub fn ShowConversation(entry: Conversation) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "conversation" }
    }
}
