//! The floating Tendy: a pane's Tendy, in its bottom right corner, whose chat opens over the board.
//! Opening starts no turn. Once opened the chat stays mounted, so a dismissed draft stays as typed.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::{Data, Dot, SessionId, resolve};
use tend_wire::next::Conversation;

use super::conversation::ShowConversation;
use super::conversation::composer::CROSS;
use super::conversation::rows::{RowView, speaker};
use super::conversation::use_rows;
use super::garden_card::Glyph;
use crate::face::{Edition, Face};

/// Where this is given, Esc leaves the chat and no longer stops the turn: Stop still does.
#[derive(Clone, Copy)]
pub struct EscDismisses;

const FOCUS_COMPOSER: &str = r#"document.querySelector('[data-float-chat][data-open="true"] textarea')?.focus()"#;

#[component]
pub fn FloatingTendy(session: SessionId) -> Element {
    use_context_provider(|| EscDismisses);
    let data = use_context::<Signal<Data>>();
    let mut open = use_signal(|| false);
    let mut opened = use_signal(|| false);
    let mut read = use_signal(|| None::<usize>);
    let mut face_press = use_signal(|| None::<Rc<MountedData>>);
    let (rows, _) = use_rows(&session);
    let replies = rows.read().iter().filter(|row| matches!(row, RowView::Agent { .. })).count();
    use_effect(use_reactive!(|replies| {
        let first_read = read.peek().is_none() && replies > 0;
        if (open() || first_read) && *read.peek() != Some(replies) {
            read.set(Some(replies));
        }
    }));
    use_effect(move || {
        if open() {
            // A window with no webview has no composer to focus; nothing is lost.
            let _ = document::eval(FOCUS_COMPOSER);
        }
    });
    let mut dismiss = move || {
        open.set(false);
        if let Some(press) = face_press.peek().clone() {
            spawn(async move {
                // A press gone since has no focus to take; nothing is lost.
                let _ = press.set_focus(true).await;
            });
        }
    };
    let data = data.read();
    let Some(agent) = data.agents.iter().find(|agent| agent.session == session) else { return rsx! {} };
    let resolved = resolve(&agent.state);
    let name = speaker(&session, &data);
    let edition = data.scarves.iter().find(|scarf| scarf.id == agent.scarf).map_or(Edition::Grey, Edition::of);
    // shortcut: unread counts replies since this face first read them, none kept across a launch; until the daemon keeps what was read.
    let unread = !open() && resolved.dot == Dot::None && read().is_some_and(|read| replies > read);
    let label = format!("{name}, {}", resolved.word);
    rsx! {
        div {
            "data-float": "",
            onkeydown: move |event| {
                if event.key() == Key::Escape && open() {
                    event.stop_propagation();
                    dismiss();
                }
            },
            if opened() {
                div { "data-float-chat": "", "data-open": open(), role: "dialog", aria_label: "{name}",
                    header { "data-region-head": "",
                        h3 { "{name}" }
                        button { r#type: "button", "data-press": "", aria_label: "Close the chat", onclick: move |_| dismiss(), Glyph { d: CROSS } }
                    }
                    ShowConversation { entry: Conversation { session: session.clone() } }
                }
            }
            button {
                r#type: "button",
                "data-float-face": "",
                aria_label: "{label}",
                aria_haspopup: "dialog",
                aria_expanded: open(),
                onmounted: move |event| face_press.set(Some(event.data())),
                onclick: move |_| {
                    opened.set(true);
                    open.toggle();
                },
                Face { callsign: name.clone(), scarf: String::new(), edition, resolved }
                if unread {
                    span { "data-state-dot": "unread", role: "img", aria_label: "A reply you haven't read" }
                }
            }
        }
    }
}
