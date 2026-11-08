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

pub(super) fn glyph_path(glyph: PressGlyph) -> &'static str {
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

/// Drawn presses on the board open now: whether one can be pressed, and where the last stands.
#[derive(Clone)]
pub struct Presses {
    // shortcut: until C8 names `Rc<dyn Actions>` as a root context, a catalog without one draws its
    // presses disabled.
    actions: Option<Rc<dyn Actions>>,
    path: Option<Signal<BoardPath>>,
    pub pressing: Signal<Pressing>,
}

pub fn use_presses() -> Presses {
    Presses { actions: try_use_context::<Rc<dyn Actions>>(), path: try_use_context::<Signal<BoardPath>>(), pressing: use_signal(Pressing::default) }
}

impl Presses {
    /// Whether no daemon stands behind these presses.
    pub fn unready(&self) -> bool {
        self.actions.is_none()
    }

    /// Whether the last press still waits on the daemon.
    pub fn busy(&self) -> bool {
        *self.pressing.read() == Pressing::Busy
    }

    /// Sends `press` to the daemon for the board open now.
    pub fn press(&self, press: Press) {
        let Some(actions) = self.actions.clone() else { return };
        let board = self.path.map_or(Subject::Home, |path| path.peek().open_board());
        let mut pressing = self.pressing;
        spawn(async move { run(actions.invoke(&board, &press.action, &press.input), &mut |now| pressing.set(now)).await });
    }
}

/// The daemon's refusal of the last press, in its words.
#[component]
pub fn Refusal(pressing: Signal<Pressing>) -> Element {
    match &*pressing.read() {
        Pressing::Refused(why) => rsx! { span { role: "alert", "data-refused": "", "{why}" } },
        Pressing::Ready | Pressing::Busy => rsx! {},
    }
}

#[component]
pub fn ShowPress(entry: Press) -> Element {
    let presses = use_presses();
    let (busy, pressing) = (presses.busy(), presses.pressing);
    let off = presses.unready() || busy;
    let label = entry.label.clone();
    let glyph = entry.glyph.map(glyph_path);
    rsx! {
        span { "data-view": "press",
            Tip { words: label.clone(), keys: None, shows: Shows::WhenCut,
                press: move |tipped: Vec<Attribute>| rsx! {
                    button {
                        r#type: "button",
                        "data-btn": "",
                        disabled: off,
                        aria_busy: busy,
                        onclick: {
                            let (presses, entry) = (presses.clone(), entry.clone());
                            move |_| presses.press(entry.clone())
                        },
                        ..tipped,
                        if let Some(mark) = glyph {
                            Glyph { d: mark }
                        }
                        "{label}"
                    }
                },
            }
            Refusal { pressing }
        }
    }
}
