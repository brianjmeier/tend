pub mod composer;
pub mod rows;

use dioxus::prelude::*;
use tend_wire::next::Conversation;

use super::terminal::Terminal;

/// A session's conversation, with the composer that speaks into it, or its terminal while the
/// person has taken it over.
#[component]
pub fn ShowConversation(entry: Conversation) -> Element {
    let mut taken = use_signal(|| false);
    let session = entry.session;
    rsx! {
        div { "data-view": "conversation",
            button { r#type: "button", onclick: move |_| taken.toggle(), if taken() { "Back to chat" } else { "Take over" } }
            if taken() {
                Terminal { key: "{session}", session }
            } else {
                composer::Composer { key: "{session}", session }
            }
        }
    }
}
