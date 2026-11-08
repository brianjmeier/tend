//! A press a code Tendy or agent drew: it goes to the daemon for the board it sits on, with its
//! action and input, is busy until the daemon answers, and shows the refusal in the daemon's words
//! (KI-3).

use std::rc::Rc;

use dioxus::prelude::*;
use serde_json::Value;
use tend_view::BoardPath;
use tend_wire::next::{ActionId, Press, PressGlyph, Subject};

use super::conversation::composer::Call;
use super::garden_card::Glyph;
use crate::kit::tip::{Shows, Tip};

pub(super) const TRASH: &str = "M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2";

fn glyph_path(glyph: PressGlyph) -> &'static str {
    match glyph {
        PressGlyph::Trash => TRASH,
        PressGlyph::Play => "M6 4l14 8-14 8z",
        PressGlyph::On => "M5 12l5 5 9-10",
        PressGlyph::Off => "M6 6l12 12M18 6L6 18",
    }
}

/// What a press drawn on `board` does at the daemon.
pub trait Actions {
    fn invoke<'a>(&'a self, board: &'a Subject, action: &'a ActionId, input: &'a Value) -> Call<'a, ()>;
}

/// Where a press stands.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub enum Pressing {
    #[default]
    Ready,
    Busy,
    Refused(String),
}

/// Runs a daemon `call`: busy until the daemon answers, then ready again or refused with why.
pub async fn run(call: Call<'_, ()>, set: &mut dyn FnMut(Pressing)) {
    set(Pressing::Busy);
    match call.await {
        Ok(()) => set(Pressing::Ready),
        Err(why) => set(Pressing::Refused(why)),
    }
}

#[component]
pub fn ShowPress(entry: Press) -> Element {
    // shortcut: until C8 names `Rc<dyn Actions>` as a root context, a catalog without one draws the
    // press disabled.
    let actions = try_use_context::<Rc<dyn Actions>>();
    let path = try_use_context::<Signal<BoardPath>>();
    let mut pressing = use_signal(Pressing::default);
    let busy = *pressing.read() == Pressing::Busy;
    let label = entry.label.clone();
    let glyph = entry.glyph.map(glyph_path);
    rsx! {
        span { "data-view": "press",
            Tip { words: label.clone(), keys: None, shows: Shows::WhenCut,
                press: move |tipped: Vec<Attribute>| rsx! {
                    button {
                        r#type: "button",
                        "data-btn": "",
                        disabled: actions.is_none() || busy,
                        aria_busy: busy,
                        onclick: {
                            let (actions, entry) = (actions.clone(), entry.clone());
                            move |_| {
                                if let Some(actions) = actions.clone() {
                                    let press = entry.clone();
                                    let board = path.map_or(Subject::Home, |path| path.peek().open_board());
                                    spawn(async move { run(actions.invoke(&board, &press.action, &press.input), &mut |now| pressing.set(now)).await });
                                }
                            }
                        },
                        ..tipped,
                        if let Some(mark) = glyph {
                            Glyph { d: mark }
                        }
                        "{label}"
                    }
                },
            }
            if let Pressing::Refused(why) = &*pressing.read() {
                span { role: "alert", "data-refused": "", "{why}" }
            }
        }
    }
}
