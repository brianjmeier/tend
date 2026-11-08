//! The one tooltip, on the `tooltip` primitive: a press or a mark shows its tip on hover and on
//! focus, under it (over it where there is no room below), never clipped by the strip or pane it
//! sits in, and hides on Esc, a press, the pointer leaving or the focus moving on.

use std::rc::Rc;

use dioxus::prelude::*;
use dioxus_primitives::dioxus_attributes::attributes;
use dioxus_primitives::tooltip::{Tooltip, TooltipContent, TooltipTrigger};

/// When a tip shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shows {
    /// Whenever the pointer or the focus is on it: its words say what it shows only as a mark, or
    /// add to what it says.
    Always,
    /// Only while its words do not fit in it: the tip is its own words in full.
    WhenCut,
}

impl Shows {
    /// As the scope names it, next to the words and keys it shows.
    pub fn name(self) -> &'static str {
        match self {
            Shows::Always => "always",
            Shows::WhenCut => "when-cut",
        }
    }
}

/// What the press keeps of its own when the trigger's attributes are handed to it: a press is
/// focusable as it is, a menu's trigger has its own id, and its own blur closes its menu, so the tip
/// follows the focus through `focusin` and `focusout` instead.
const OWNED_BY_THE_PRESS: [&str; 4] = ["tabindex", "id", "focus", "blur"];

/// `tipped` drawn by `press`, which spreads the attributes it is handed on the one element the tip
/// is for. The tip says `words`, then `keys` when the press has keys. A finger never opens it (a tap
/// is not a hover), and neither does the focus a press takes from a click: only the pointer resting
/// on it, or the keyboard moving onto it.
#[component]
pub fn Tip(words: String, keys: Option<&'static str>, shows: Shows, press: Callback<Vec<Attribute>, Element>) -> Element {
    let mut wanted = use_signal(|| false);
    let mut cut = use_signal(|| false);
    let mut drawn = use_signal(|| None::<Rc<MountedData>>);
    let mut touched = use_signal(|| false);
    let mut pressed = use_signal(|| false);
    let mut opening = move |want: bool| {
        wanted.set(want);
        let Some(drawn) = drawn().filter(|_| want) else { return };
        spawn(async move {
            if let (Ok(scroll), Ok(rect)) = futures::join!(drawn.get_scroll_size(), drawn.get_client_rect()) {
                cut.set(scroll.width > rect.width().ceil());
            }
        });
    };
    let hovering = move |want: bool| {
        if !(want && touched()) {
            opening(want);
        }
    };
    let open = wanted() && (shows == Shows::Always || cut());
    let trigger = use_callback(move |handed: Vec<Attribute>| {
        let mut handed: Vec<Attribute> =
            handed.into_iter().filter(|attribute| !OWNED_BY_THE_PRESS.contains(&attribute.name.trim_start_matches("on"))).collect();
        handed.extend(attributes!(span {
            onpointerenter: move |event: PointerEvent| touched.set(event.pointer_type() == "touch"),
            onpointerdown: move |event: PointerEvent| {
                touched.set(event.pointer_type() == "touch");
                pressed.set(true);
                wanted.set(false);
            },
            onfocusin: move |_| {
                if !pressed() && !touched() {
                    opening(true);
                }
            },
            onfocusout: move |_| {
                pressed.set(false);
                opening(false);
            },
        }));
        if shows == Shows::WhenCut {
            handed.extend(attributes!(span { onmounted: move |event: MountedEvent| drawn.set(Some(event.data())) }));
        }
        press.call(handed)
    });
    rsx! {
        Tooltip { "data-tip-scope": "", "data-tip": "{words}", "data-tip-keys": keys, "data-tip-shows": shows.name(), open: Some(open), on_open_change: hovering,
            TooltipTrigger { r#as: trigger, {} }
            // Drawn only while open: a closed one would still wait on the page for its exit animation.
            if open {
                TooltipContent { "data-tooltip": "",
                    "{words}"
                    if let Some(keys) = keys {
                        kbd { "{keys}" }
                    }
                }
            }
        }
    }
}
