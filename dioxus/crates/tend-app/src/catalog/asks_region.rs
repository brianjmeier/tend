//! A board's asks region: every asker's asks on Home, one asker's on that asker's board.
//! An answer leaves the region at once and comes back with why if the daemon refuses it; while
//! Undo lasts the region offers it.

use std::rc::Rc;
use std::sync::Arc;

use dioxus::prelude::*;
use tend_view::{Asker, Data};
use tend_wire::next::AskId;
use tend_world::Clock;

use super::ask::{self, Answer, Answers, AskCard, AskView, Asking, Change};

/// The open asks `asker` raised, every asker's when none, in the order the data holds them.
pub fn in_scope(asker: Option<&Asker>, asking: &Asking) -> Vec<tend_view::Ask> {
    asking.open().into_iter().filter(|ask| asker.is_none_or(|asker| *asker == ask.from)).cloned().collect()
}

/// The asks region `fill` resolved to `asker`, every asker's when none.
#[component]
pub fn ShowAsks(#[props(!optional)] asker: Option<Asker>) -> Element {
    rsx! {
        div { "data-own": "asks", AsksRegion { asker } }
    }
}

#[component]
pub fn AsksRegion(#[props(!optional)] asker: Option<Asker>) -> Element {
    rsx! { Asks { asker, only: None } }
}

/// The open asks `asker` raised, or only the ask `only` names, answered with Undo while it lasts.
#[component]
pub(super) fn Asks(#[props(!optional)] asker: Option<Asker>, #[props(!optional)] only: Option<AskId>) -> Element {
    let data = use_context::<Signal<Data>>();
    let clock = use_context::<Arc<dyn Clock>>();
    // shortcut: until C8 names `Rc<dyn Answers>` as a root context, a region without it shows its
    // asks and offers no answer or Undo.
    let answers = try_use_context::<Rc<dyn Answers>>();
    let mut asking = use_signal(|| Asking { known: data.peek().asks.clone(), ..Asking::default() });
    use_effect(move || {
        let asks = data.read().asks.clone();
        asking.write().apply(Change::Read(asks));
    });

    let mut shown = in_scope(asker.as_ref(), &asking.read());
    shown.retain(|ask| only.as_ref().is_none_or(|only| *only == ask.id));
    let undoable: Vec<AskId> = if answers.is_some() { asking.read().undoable(clock.wall()).into_iter().cloned().collect() } else { Vec::new() };
    let refused: Vec<(AskId, String)> = asking.read().refused.iter().map(|(ask, why)| (ask.clone(), why.clone())).collect();
    let on_answer = {
        let answers = answers.clone();
        move |given: Answer| {
            if let Some(port) = answers.clone() {
                spawn(async move { ask::answer(port.as_ref(), given, &mut |change| asking.write().apply(change)).await });
            }
        }
    };
    rsx! {
        section { "data-asks-region": "", aria_label: "Asks",
            if shown.is_empty() {
                p { "data-no-asks": "", "Nothing waits on you" }
            }
            for asked in shown {
                AskCard { key: "{asked.id}", ask: AskView::of(&asked, &data.read()), on_answer: on_answer.clone() }
            }
            for (id, why) in refused {
                p { key: "refused-{id}", role: "alert", "data-refused": "{id}", "{why}" }
            }
            for id in undoable {
                button {
                    key: "undo-{id}",
                    r#type: "button",
                    "data-undo": "{id}",
                    onclick: {
                        let (answers, id) = (answers.clone(), id.clone());
                        move |_| {
                            if let Some(port) = answers.clone() {
                                let id = id.clone();
                                spawn(async move { ask::undo(port.as_ref(), id, &mut |change| asking.write().apply(change)).await });
                            }
                        }
                    },
                    "Undo"
                }
            }
        }
    }
}
