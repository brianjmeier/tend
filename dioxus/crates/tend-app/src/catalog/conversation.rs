pub mod composer;
pub mod rows;

use dioxus::prelude::*;
use tend_wire::next::Conversation;

/// A session's conversation, with the composer that speaks into it.
#[component]
pub fn ShowConversation(entry: Conversation) -> Element {
    rsx! {
        div { "data-view": "conversation",
            composer::Composer { key: "{entry.session}", session: entry.session }
        }
    }
}
