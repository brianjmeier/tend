//! The floating Tendy: a pane's Tendy, in its bottom right corner, whose chat opens over the board.
//! Opening starts no turn. Once opened the chat stays mounted, so a dismissed draft stays as typed.
//! The chat's top left corner resizes it; the window keeps the size.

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
use crate::kit::tip::{Shows, Tip};

/// Where this is given, Esc leaves the chat and no longer stops the turn: Stop still does.
#[derive(Clone, Copy)]
pub struct EscDismisses;

/// The smallest a resize leaves the chat, in points.
pub const LEAST_CHAT: (f32, f32) = (300.0, 240.0);

/// How far a key moves the chat's corner, and with Shift.
const NUDGE: (f32, f32) = (16.0, 64.0);

/// The chat's size once its top left corner, standing in the bottom right corner, moves `by`: left
/// and up grow it, and it is never under [`LEAST_CHAT`].
pub fn resized(was: (f32, f32), by: (f32, f32)) -> (f32, f32) {
    ((was.0 - by.0).max(LEAST_CHAT.0), (was.1 - by.1).max(LEAST_CHAT.1))
}

/// A resize under way: where the pointer pressed, the chat's size then, and its size now, which the
/// window keeps once the pointer lets go.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Sizing {
    from: (f32, f32),
    was: (f32, f32),
    now: (f32, f32),
}

#[expect(clippy::cast_possible_truncation, reason = "a pointer's place in a window fits an f32")]
fn point(at: dioxus::html::geometry::ClientPoint) -> (f32, f32) {
    (at.x as f32, at.y as f32)
}

/// The chat's size on the page now; none while it is not drawn.
async fn measured(chat: Option<Rc<MountedData>>) -> Option<(f32, f32)> {
    let rect = chat?.get_client_rect().await.ok()?;
    #[expect(clippy::cast_possible_truncation, reason = "a chat's size fits an f32")]
    let size = (rect.width() as f32, rect.height() as f32);
    Some(size)
}

const FOCUS_COMPOSER: &str = r#"document.querySelector('[data-float-chat][data-open="true"] textarea')?.focus()"#;

/// `large` on Home, which has no Tendy region; `size` is the chat's as the window keeps it, and
/// `on_resize` keeps a new one.
#[component]
pub fn FloatingTendy(session: SessionId, large: bool, size: Option<(f32, f32)>, on_resize: EventHandler<(f32, f32)>) -> Element {
    use_context_provider(|| EscDismisses);
    let data = use_context::<Signal<Data>>();
    let mut open = use_signal(|| false);
    let mut opened = use_signal(|| false);
    let mut read = use_signal(|| None::<usize>);
    let mut face_press = use_signal(|| None::<Rc<MountedData>>);
    let mut chat = use_signal(|| None::<Rc<MountedData>>);
    let mut sizing = use_signal(|| None::<Sizing>);
    let keep = use_callback(move |()| {
        if let Some(held) = sizing.take()
            && held.now != held.was
        {
            on_resize(held.now);
        }
    });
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
    let shown = sizing().map(|held| held.now).or(size);
    let sized = shown.map(|(width, height)| format!("width: min({width}px, calc(100% - 24px)); height: min({height}px, calc(100% - 96px)); max-height: none"));
    rsx! {
        div {
            "data-float": "",
            "data-large": large,
            onkeydown: move |event| {
                if event.key() == Key::Escape && open() {
                    event.stop_propagation();
                    dismiss();
                }
            },
            if opened() {
                div {
                    "data-float-chat": "",
                    "data-open": open(),
                    role: "dialog",
                    aria_label: "{name}",
                    style: sized,
                    onmounted: move |event| chat.set(Some(event.data())),
                    div {
                        role: "separator",
                        "data-chat-grip": "",
                        aria_label: "Resize the chat",
                        tabindex: "0",
                        onpointerdown: move |event| {
                            event.prevent_default();
                            let from = point(event.client_coordinates());
                            spawn(async move {
                                if let Some(was) = measured(chat()).await {
                                    sizing.set(Some(Sizing { from, was, now: was }));
                                }
                            });
                        },
                        onkeydown: move |event| {
                            let step = if event.modifiers().shift() { NUDGE.1 } else { NUDGE.0 };
                            let by = match event.key() {
                                Key::ArrowLeft => (-step, 0.0),
                                Key::ArrowRight => (step, 0.0),
                                Key::ArrowUp => (0.0, -step),
                                Key::ArrowDown => (0.0, step),
                                _ => return,
                            };
                            event.prevent_default();
                            spawn(async move {
                                if let Some(was) = measured(chat()).await.filter(|was| resized(*was, by) != *was) {
                                    on_resize(resized(was, by));
                                }
                            });
                        },
                    }
                    header { "data-region-head": "",
                        h3 { "{name}" }
                        Tip { words: "Close the chat", keys: None, shows: Shows::Always,
                            press: move |tipped: Vec<Attribute>| rsx! {
                                button { r#type: "button", "data-press": "", aria_label: "Close the chat", onclick: move |_| dismiss(), ..tipped, Glyph { d: CROSS } }
                            },
                        }
                    }
                    ShowConversation { entry: Conversation { session: session.clone() } }
                }
            }
            if let Some(held) = sizing() {
                div {
                    "data-seam-drag": "corner",
                    onpointermove: move |event| {
                        if event.held_buttons().is_empty() {
                            keep(());
                            return;
                        }
                        let at = point(event.client_coordinates());
                        sizing.set(Some(Sizing { now: resized(held.was, (at.0 - held.from.0, at.1 - held.from.1)), ..held }));
                    },
                    onpointerup: move |_| keep(()),
                    onpointerleave: move |_| keep(()),
                    onpointercancel: move |_| keep(()),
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
                    Tip { words: "A reply you haven't read", keys: None, shows: Shows::Always,
                        press: move |tipped: Vec<Attribute>| rsx! { span { "data-state-dot": "unread", role: "img", aria_label: "A reply you haven't read", ..tipped } },
                    }
                }
            }
        }
    }
}
