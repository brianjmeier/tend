//! A board's asks region: on Home every asker's, a code Tendy's on top, then what waits for you, then
//! what carries on with a guess; one asker's on that asker's board. An answer leaves the region at
//! once and comes back with why if the daemon refuses it; while Undo lasts the region offers it.

use std::rc::Rc;
use std::sync::Arc;

use dioxus::prelude::*;
use tend_view::{Asker, BoardPath, Data, Subject};
use tend_wire::next::{AskId, Wait};
use tend_world::Clock;

use super::ask::{self, Answer, Answers, AskCard, AskView, Asking, Change, CodeAskCard, Shape};
use super::garden_card::Glyph;
use crate::kit::tip::{Shows, Tip};

/// How many asks Home shows on a phone, the first it draws; `phone.css` hides the others.
const PHONE_SHOWS: usize = 2;

/// The open asks `asker` raised, every asker's when none, in the order the data holds them.
pub fn in_scope(asker: Option<&Asker>, asking: &Asking) -> Vec<tend_view::Ask> {
    asking.open().into_iter().filter(|ask| asker.is_none_or(|asker| *asker == ask.from)).cloned().collect()
}

/// What the Undo row says of an answer: what was chosen, or that it was sent for a secret, whose
/// words the region never keeps.
pub fn answered_line(words: &[String]) -> String {
    if words.is_empty() { "Sent".to_owned() } else { format!("You chose {}", words.join(", ")) }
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
    let mut path = use_context::<Signal<BoardPath>>();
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
    let home = asker.is_none() && only.is_none();
    let (code, agents): (Vec<_>, Vec<_>) = shown.into_iter().partition(|ask| home && matches!(ask.from, Asker::Tendy(_)) && ask.questions.len() == 1);
    let (waits, guesses): (Vec<_>, Vec<_>) = agents.into_iter().partition(|ask| !home || ask.wait == Wait::Blocks);
    let shape = |at: usize| match (home, at) {
        (false, _) => Shape::Whole,
        (true, 0) => Shape::Options,
        (true, _) => Shape::Row,
    };
    let view = |ask: &tend_view::Ask| AskView::of(ask, &data.read());
    let rest: Vec<(AskId, String, Subject)> = if home {
        code.iter().chain(&waits).chain(&guesses).skip(PHONE_SHOWS).map(|ask| (ask.id.clone(), view(ask).who, ask::board_of(&ask.from))).collect()
    } else {
        Vec::new()
    };
    let named = rest.len();
    let nothing = code.is_empty() && waits.is_empty() && guesses.is_empty() && undoable.is_empty();
    let chosen: Vec<(AskId, String, String)> = undoable
        .iter()
        .map(|id| {
            let (question, values) = asking.read().chosen.get(id).cloned().unwrap_or_default();
            (id.clone(), question, answered_line(&values))
        })
        .collect();
    rsx! {
        section { "data-asks-region": "", aria_label: "Asks",
            if nothing {
                p { "data-no-asks": "", "Nothing waits for you." }
            }
            for asked in code {
                CodeAskCard { key: "{asked.id}", ask: view(&asked), on_answer: on_answer.clone() }
            }
            if home && !waits.is_empty() {
                h4 { "data-asks-group": "", "Waits for you" }
            }
            for (at, asked) in waits.iter().enumerate() {
                AskCard { key: "{asked.id}", ask: view(asked), shape: shape(at), on_answer: on_answer.clone() }
            }
            if !guesses.is_empty() {
                h4 { "data-asks-group": "", "Carries on with a guess" }
            }
            for (at, asked) in guesses.iter().enumerate() {
                AskCard { key: "{asked.id}", ask: view(asked), shape: shape(at), on_answer: on_answer.clone() }
            }
            if !rest.is_empty() {
                p { "data-asks-more": "",
                    "{named} more: "
                    for (at, (id, who, opens)) in rest.into_iter().enumerate() {
                        Tip { key: "{id}", words: format!("Open {who}"), keys: None, shows: Shows::Always,
                            press: move |tipped: Vec<Attribute>| rsx! {
                                button { r#type: "button", aria_label: "Open {who}", onclick: { let opens = opens.clone(); move |_| path.write().open(opens.clone()) }, ..tipped, "{who}" }
                            },
                        }
                        if at + 1 < named { ", " }
                    }
                }
            }
            for (id, why) in refused {
                p { key: "refused-{id}", role: "alert", "data-refused": "{id}", "{why}" }
            }
            for (id, question, words) in chosen {
                div { key: "undo-{id}", "data-answered": "",
                    div { "data-answered-row": "",
                        b { "{question}" }
                        button {
                            r#type: "button",
                            "data-btn": "ghost",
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
                            Glyph { d: "M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-3" }
                            "Undo"
                        }
                    }
                    span { "data-st": "ok", "{words}" }
                }
            }
        }
    }
}
