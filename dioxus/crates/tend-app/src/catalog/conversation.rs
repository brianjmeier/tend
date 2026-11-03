pub mod attaching;
pub mod composer;
pub mod drafting;
pub mod rows;

use std::rc::Rc;
use std::time::Duration;

use dioxus::prelude::*;
use tend_view::{Data, SessionId, WorkState};
use tend_wire::r#gen::types::ConversationTranscriptRow;
use tend_wire::next::Conversation;

use self::composer::{Call, ComposerPorts};
use self::rows::{RowView, Rows, rows_of, speaker};
use super::terminal::{TakenOver, Terminal};

/// How often the app reads the daemon again: an open conversation's rows and the boards' data.
/// shortcut: read on a timer and on no event, until the daemon streams what changed.
pub const READ_EVERY: Duration = Duration::from_secs(1);

/// The daemon's read of a session's conversation (`sessions.transcript`).
pub trait Transcripts {
    /// The session's most recent rows, oldest first.
    fn recent<'a>(&'a self, session: &'a SessionId) -> Call<'a, Vec<ConversationTranscriptRow>>;
}

/// `session`'s rows, read every [`READ_EVERY`] where the root gives `Rc<dyn Transcripts>`, and why
/// the last read failed.
pub fn use_rows(session: &SessionId) -> (Signal<Vec<RowView>>, Signal<Option<String>>) {
    let transcripts = try_use_context::<Rc<dyn Transcripts>>();
    let ports = try_use_context::<ComposerPorts>();
    let mut rows = use_signal(Vec::<RowView>::new);
    let mut unread = use_signal(|| None::<String>);
    use_future({
        let session = session.clone();
        move || {
            let (transcripts, ports, session) = (transcripts.clone(), ports.clone(), session.clone());
            async move {
                let (Some(transcripts), Some(ports)) = (transcripts, ports) else { return };
                loop {
                    match transcripts.recent(&session).await {
                        Ok(read) => {
                            let read: Vec<RowView> = read.iter().flat_map(rows_of).collect();
                            if *rows.peek() != read {
                                rows.set(read);
                            }
                            if unread.peek().is_some() {
                                unread.set(None);
                            }
                        }
                        Err(why) => unread.set(Some(why)),
                    }
                    ports.timers.sleep_until(ports.clock.now() + READ_EVERY).await;
                }
            }
        }
    });
    (rows, unread)
}

/// What the person said into a conversation, oldest first.
pub fn said_in(rows: &[RowView]) -> Vec<String> {
    let person = |row: &RowView| match row {
        RowView::Person { words } => Some(words.clone()),
        _ => None,
    };
    rows.iter().filter_map(person).collect()
}

/// A session's conversation with the composer that speaks into it, or its terminal while the person
/// has taken it over. Once the agent is done or gone its chat is read-only, and says who it went to.
#[component]
pub fn ShowConversation(entry: Conversation) -> Element {
    let alone = use_signal(TakenOver::default);
    let taken_over = try_use_context::<Signal<TakenOver>>().unwrap_or(alone);
    let session = entry.session;
    let taken = taken_over.read().holds(&session);
    let (rows, unread) = use_rows(&session);
    let data = use_context::<Signal<Data>>();
    let to = format!("Message {}", speaker(&session, &data.read()));
    let ended = match data.read().agents.iter().find(|agent| agent.session == session).map(|agent| &agent.state) {
        Some(WorkState::Done { handed_to: Some(role) }) => Some(format!("Handed to {role}")),
        Some(WorkState::Done { handed_to: None }) | None => Some("Ended".to_owned()),
        Some(_) => None,
    };
    let unread = unread().filter(|_| ended.is_none());
    rsx! {
        div { "data-view": "conversation",
            if taken {
                Terminal { key: "{session}", session }
            } else {
                div { "data-chat-scroll": "", Rows { session: session.clone(), rows: rows(), face: None } }
                if let Some(why) = unread {
                    p { role: "alert", "data-unread": "", "{why}" }
                }
                match ended {
                    Some(ended) => rsx! {
                        div { "data-ended": "",
                            span { "data-st": "done", "{ended}" }
                            p { "This chat is now read-only." }
                        }
                    },
                    None => rsx! { composer::Composer { session, to, said: said_in(&rows()) } },
                }
            }
        }
    }
}
