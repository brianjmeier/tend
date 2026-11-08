//! An ask: who asks and where, each question's options with the agent's lean, whether the agent
//! stops for the answer, how long it has left or that the time has passed, and whether its asker can
//! still hear the answer. A one-question ask answers in one press, on a board as anywhere, never held
//! for a board's Send (277a7f43a); several questions share one Send. Answers go out optimistically and roll back if the daemon refuses them; Undo
//! lasts as long as the daemon says. A read error keeps the last asks seen (KI-26). A new ask is
//! noticed once, by the one notifier, whatever regions show it (KI-20).

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;
use std::time::Duration;

use dioxus::prelude::*;
use jiff::tz::TimeZone;
use tend_view::{Ask, Asker, At, BoardPath, Data, Subject, View};
use tend_wire::next::{AskEntry, AskId, Face, GardenId, HOME, Question, TimeLeft, Wait, sign_in_host};
use tend_world::Clock;

use super::Show;
use super::asks_region::Asks;
use super::conversation::composer::Call;
use super::garden_card::{Glyph, Tile};
use super::time_left::ShowTimeLeft;
use crate::kit::tip::{Shows, Tip};

/// How the person answers an ask: the wire's own, as the ask carries it.
pub use tend_wire::next::AskField as Field;

/// An ask as its card shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AskView {
    pub ask: AskId,
    pub from: Asker,
    /// The asker's callsign or name; its id once it is gone.
    pub who: String,
    /// The name of the scarf an agent asks in.
    pub scarf: Option<String>,
    /// The garden it asks from, with its colour; none at Home, which has no tile.
    pub garden: Option<(String, u16)>,
    /// The asker is gone, so nobody hears an answer.
    pub gone: bool,
    pub context: String,
    pub questions: Vec<Question>,
    pub wait: Wait,
    pub field: Field,
    pub raised_at: At,
    pub answer_by: At,
}

impl AskView {
    /// The view of `ask`, its asker found in `data`.
    pub fn of(ask: &Ask, data: &Data) -> AskView {
        let name = match &ask.from {
            Asker::Session(session) => data.agents.iter().find(|agent| agent.session == *session).map(|agent| agent.callsign.clone()),
            Asker::Tendy(tendy) => data.code_tendies.iter().find(|code| code.id == *tendy).map(|code| code.name.clone()),
        };
        let gone = name.is_none();
        let who = name.unwrap_or_else(|| match &ask.from {
            Asker::Session(session) => session.to_string(),
            Asker::Tendy(tendy) => tendy.to_string(),
        });
        let (scarf, garden): (Option<_>, Option<GardenId>) = match &ask.from {
            Asker::Session(session) => {
                data.agents.iter().find(|agent| agent.session == *session).map_or((None, None), |agent| (Some(agent.scarf.clone()), agent.garden.clone()))
            }
            Asker::Tendy(tendy) => (None, data.code_tendies.iter().find(|code| code.id == *tendy).map(|code| code.garden.clone())),
        };
        let scarf = scarf.map(|scarf| data.scarves.iter().find(|info| info.id == scarf).map_or_else(|| scarf.to_string(), |info| info.name.clone()));
        let garden = garden
            .filter(|garden| *garden != HOME)
            .and_then(|id| data.gardens.iter().find(|garden| garden.id == id))
            .map(|garden| (garden.name.clone(), garden.slot));
        AskView {
            ask: ask.id.clone(),
            from: ask.from.clone(),
            who,
            scarf,
            garden,
            gone,
            context: ask.context.clone(),
            questions: ask.questions.clone(),
            wait: ask.wait.clone(),
            field: ask.field.clone(),
            raised_at: ask.raised_at,
            answer_by: ask.answer_by,
        }
    }
}

/// The person's answer to one ask: one value per question, or the secret typed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Answer {
    pub ask: AskId,
    pub from: Asker,
    pub values: Vec<String>,
    /// The values are a secret: they go to the daemon and no further.
    pub secret: bool,
}

/// The daemon's ask calls.
pub trait Answers {
    /// Answers the ask; the daemon answers with how long Undo lasts.
    fn answer<'a>(&'a self, answer: &'a Answer) -> Call<'a, At>;
    /// Takes an answer back while Undo lasts.
    fn undo<'a>(&'a self, ask: &'a AskId) -> Call<'a, ()>;
}

/// What happened to the asks, applied by [`Asking::apply`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    Read(Vec<Ask>),
    ReadFailed(String),
    Answering(Answer),
    Answered { ask: AskId, undo_until: At },
    Refused { ask: AskId, why: String },
    Undone(AskId),
}

/// The asks a region shows: the last read, the answers in flight or answered, and why a call failed.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Asking {
    pub known: Vec<Ask>,
    /// The last read failed; `known` is the last one that did not.
    pub stale: Option<String>,
    pub answering: BTreeSet<AskId>,
    pub undo_until: BTreeMap<AskId, At>,
    /// What the person chose, kept for the row that offers Undo: the question and the words, none
    /// for a secret.
    pub chosen: BTreeMap<AskId, (String, Vec<String>)>,
    pub refused: BTreeMap<AskId, String>,
}

impl Asking {
    pub fn apply(&mut self, change: Change) {
        match change {
            Change::Read(asks) => {
                self.refused.retain(|refused, _| asks.iter().any(|ask| ask.id == *refused));
                self.known = asks;
                self.stale = None;
            }
            Change::ReadFailed(why) => self.stale = Some(why),
            Change::Answering(answer) => {
                self.refused.remove(&answer.ask);
                if let Some(asked) = self.known.iter().find(|ask| ask.id == answer.ask) {
                    let question = asked.questions.first().map(|question| question.question.clone()).unwrap_or_default();
                    let words = if answer.secret { Vec::new() } else { answer.values };
                    self.chosen.insert(answer.ask.clone(), (question, words));
                }
                self.answering.insert(answer.ask);
            }
            Change::Answered { ask, undo_until } => {
                self.answering.remove(&ask);
                self.undo_until.insert(ask, undo_until);
            }
            Change::Refused { ask, why } => {
                self.answering.remove(&ask);
                self.chosen.remove(&ask);
                self.refused.insert(ask, why);
            }
            Change::Undone(ask) => {
                self.undo_until.remove(&ask);
                self.chosen.remove(&ask);
            }
        }
    }

    /// The asks still waiting on the person: neither in flight nor answered.
    pub fn open(&self) -> Vec<&Ask> {
        self.known.iter().filter(|ask| !self.answering.contains(&ask.id) && !self.undo_until.contains_key(&ask.id)).collect()
    }

    /// The answers the person can still take back at `now`.
    pub fn undoable(&self, now: At) -> Vec<&AskId> {
        self.undo_until.iter().filter(|(_, until)| now < **until).map(|(ask, _)| ask).collect()
    }
}

/// Applies a change to a region's asks.
pub type Apply<'a> = &'a mut dyn FnMut(Change);

/// Sends `answer`, its ask leaving the region at once; refused, the ask comes back with why.
pub async fn answer(port: &dyn Answers, answer: Answer, apply: Apply<'_>) {
    apply(Change::Answering(answer.clone()));
    match port.answer(&answer).await {
        Ok(undo_until) => apply(Change::Answered { ask: answer.ask, undo_until }),
        Err(why) => apply(Change::Refused { ask: answer.ask, why }),
    }
}

/// Takes an answer back; the ask shows again. Refused, it stays answered and says why.
pub async fn undo(port: &dyn Answers, ask: AskId, apply: Apply<'_>) {
    match port.undo(&ask).await {
        Ok(()) => apply(Change::Undone(ask)),
        Err(why) => apply(Change::Refused { ask, why }),
    }
}

/// The asks to raise a notice for: each new ask once, and none for the asker the person is viewing.
/// The app holds one `noticed` set for every region and window.
pub fn new_notices<'a>(noticed: &mut BTreeSet<AskId>, asks: &'a [Ask], viewing: Option<&Asker>) -> Vec<&'a Ask> {
    asks.iter().filter(|ask| Some(&ask.from) != viewing).filter(|ask| noticed.insert(ask.id.clone())).collect()
}

/// How much of an ask a card shows: `Whole` on its asker's board; on Home the top ask's `Options`,
/// and the rest as a `Row` that opens the asker's board.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shape {
    Whole,
    Options,
    Row,
}

/// The board that answers for `from`.
pub(super) fn board_of(from: &Asker) -> Subject {
    match from {
        Asker::Session(session) => Subject::Agent(session.clone()),
        Asker::Tendy(tendy) => Subject::CodeTendy(tendy.clone()),
    }
}

/// The ask's top line: its face, who asks, what it wears and where, and when it asked.
#[component]
fn AskerLine(ask: AskView) -> Element {
    let zone = use_context::<TimeZone>();
    let raised = ask.raised_at.to_zoned(zone).strftime("%H:%M").to_string();
    let scarf = ask.scarf.as_ref().map(|scarf| format!(" · {scarf}"));
    rsx! {
        div { "data-asker": "",
            if let Asker::Session(session) = &ask.from {
                Show { view: View::Face(Face { session: session.clone() }) }
            }
            span { "data-asker-who": "",
                b { "{ask.who}" }
                if let Some(scarf) = scarf {
                    span { "data-asker-scarf": "", "{scarf}" }
                }
                if let Some((name, slot)) = &ask.garden {
                    span { " · " }
                    Tile { slot: *slot }
                    span { " {name}" }
                }
            }
            time { "{raised}" }
        }
    }
}

/// When the answer is due, or that the time has passed.
#[component]
fn DueLine(ask: AskView) -> Element {
    let clock = use_context::<Arc<dyn Clock>>();
    let zone = use_context::<TimeZone>();
    let by = ask.answer_by.to_zoned(zone).strftime("%H:%M").to_string();
    rsx! {
        match (&ask.wait, clock.wall() < ask.answer_by) {
            (_, false) => rsx! { span { "data-due": "passed", "Answer by {by} passed · still waits" } },
            (Wait::Blocks, true) => rsx! { span { "data-due": "", "Answer by {by}" } },
            (Wait::Assumption(assumed), true) => rsx! { span { "data-due": "", "Assumes \"{assumed}\" until you answer" } },
        }
    }
}

/// The thin bar at a card's foot, running to the answer-by time; empty once it has passed.
#[component]
fn DueBar(ask: AskView) -> Element {
    let clock = use_context::<Arc<dyn Clock>>();
    let ms = u64::try_from(Duration::try_from(ask.answer_by.duration_since(ask.raised_at)).unwrap_or_default().as_millis()).unwrap_or(u64::MAX);
    rsx! {
        div { "data-due-bar": if clock.wall() < ask.answer_by { "" } else { "gone" },
            ShowTimeLeft { entry: TimeLeft { started_at: ask.raised_at, ms } }
        }
    }
}

/// A question's options: on a one-question ask a press answers at once; with several, each group
/// holds its pick until the card's one Send.
#[component]
fn Options(
    question: Question,
    at: usize,
    gone: bool,
    consequences: bool,
    one_press: bool,
    mut picked: Signal<Vec<Option<String>>>,
    send: EventHandler<Vec<String>>,
) -> Element {
    let chosen = picked.read().get(at).cloned().flatten();
    rsx! {
        div { role: "radiogroup", aria_label: "{question.question}", "data-options": "",
            for (index, option) in question.options.iter().enumerate() {
                button {
                    key: "{option.label}",
                    r#type: "button",
                    role: "radio",
                    "data-opt": if chosen.as_deref() == Some(option.label.as_str()) { "chosen" } else { "" },
                    aria_checked: chosen.as_deref() == Some(option.label.as_str()),
                    disabled: gone,
                    onclick: {
                        let label = option.label.clone();
                        move |_| {
                            if one_press {
                                send.call(vec![label.clone()]);
                            } else if let Some(slot) = picked.write().get_mut(at) {
                                *slot = Some(label.clone());
                            }
                        }
                    },
                    span { "data-radio": "" }
                    span {
                        span { "data-opt-title": "",
                            span { "data-opt-letter": "", {letter(index)} }
                            "{option.label}"
                            if option.lean {
                                span { "data-lean": "", "lean" }
                            }
                        }
                        if consequences {
                            span { "data-consequence": "", "{option.consequence}" }
                        }
                    }
                }
            }
        }
    }
}

/// The letter an option goes by: A, B, C.
fn letter(index: usize) -> String {
    char::from_u32(u32::try_from(index).unwrap_or(0) + 65).unwrap_or('?').to_string()
}

/// An ask's card, in the one shape `shape` trims.
#[component]
pub fn AskCard(ask: AskView, shape: Shape, on_answer: EventHandler<Answer>) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    let picked = use_signal(|| vec![None::<String>; ask.questions.len()]);
    let mut secret = use_signal(String::new);
    let gone = ask.gone;
    let (id, from) = (ask.ask.clone(), ask.from.clone());
    let is_secret = matches!(ask.field, Field::Secret { .. });
    let send = move |values: Vec<String>| on_answer.call(Answer { ask: id.clone(), from: from.clone(), values, secret: is_secret });
    let ready: Option<Vec<String>> = picked.read().iter().cloned().collect();
    let one_press = ask.questions.len() == 1;
    let opens = board_of(&ask.from);
    if shape == Shape::Row {
        return rsx! {
            article { "data-ask": "{ask.ask}", "data-gone": gone, "data-ask-shape": "row",
                Tip { words: format!("Open {}", ask.who), keys: None, shows: Shows::Always,
                    press: {
                        let who = ask.who.clone();
                        move |tipped: Vec<Attribute>| rsx! {
                            button { r#type: "button", "data-ask-opens": "", aria_label: "Open {who}", onclick: { let opens = opens.clone(); move |_| path.write().open(opens.clone()) }, ..tipped }
                        }
                    },
                }
                AskerLine { ask: ask.clone() }
                for question in ask.questions.iter() {
                    p { "data-question-title": "", "{question.question}" }
                }
                DueLine { ask: ask.clone() }
                DueBar { ask: ask.clone() }
            }
        };
    }
    let whole = shape == Shape::Whole;
    let clipped: Vec<_> = ask.questions.iter().flat_map(|question| &question.options).filter_map(|option| option.whole.clone()).collect();
    rsx! {
        article { "data-ask": "{ask.ask}", "data-gone": gone, "data-ask-shape": if whole { "whole" } else { "options" },
            if whole {
                p { "data-wait": "",
                    match &ask.wait {
                        Wait::Blocks => rsx! { "It waits for your answer." },
                        Wait::Assumption(assumed) => rsx! { "It keeps going, assuming \"{assumed}\"." },
                    }
                }
                p { "data-context": "", "{ask.context}" }
            } else {
                AskerLine { ask: ask.clone() }
            }
            if gone {
                p { role: "note", "data-asker-gone": "", "{ask.who} is gone, so nobody hears an answer" }
            }
            match &ask.field {
                Field::Choice => rsx! {
                    for (at, question) in ask.questions.iter().enumerate() {
                        div { key: "{at}", "data-question": "",
                            p { "data-question-title": "", "{question.question}" }
                            Options {
                                question: question.clone(),
                                at,
                                gone,
                                consequences: whole,
                                one_press,
                                picked,
                                send: send.clone(),
                            }
                        }
                    }
                    if !one_press {
                        button {
                            r#type: "button",
                            "data-send": "",
                            "data-btn": "",
                            disabled: gone || ready.is_none(),
                            onclick: {
                                let send = send.clone();
                                move |_| if let Some(values) = ready.clone() { send(values) }
                            },
                            Glyph { d: "M4 12l16-8-6 16-2-7z" }
                            "Send answers"
                        }
                    }
                },
                Field::Secret { sign_in } => rsx! {
                    input { "data-input": "", r#type: "password", aria_label: "Secret", autocomplete: "off", disabled: gone, oninput: move |event| secret.set(event.value()) }
                    button { r#type: "button", "data-send": "", "data-btn": "", disabled: gone, onclick: move |_| send(vec![secret.peek().clone()]), "Send now" }
                    if let Some((url, host)) = sign_in.as_ref().and_then(|url| Some((url.clone(), sign_in_host(url)?))) {
                        div { "data-secret-page": "",
                            a { href: "{url}", target: "_blank", rel: "noreferrer", "data-sign-in": "",
                                Glyph { d: super::ask_notices::OPEN }
                                "Open sign-in page"
                            }
                            small { "{host} · press it again if it did not open" }
                        }
                    }
                },
                Field::SignIn { url } => rsx! {
                    if sign_in_host(url).is_some() {
                        a { href: "{url}", target: "_blank", rel: "noreferrer", "data-sign-in": "", "Sign in" }
                        p { "If it did not open, press Sign in again." }
                    } else {
                        p { "This sign-in page is not an https address, so it does not open from here." }
                    }
                },
            }
            if !clipped.is_empty() {
                details { "data-whole": "",
                    summary { "Read the whole ask" }
                    for option in clipped {
                        p { "{option.label}: {option.consequence}" }
                    }
                }
            }
            div { "data-ask-foot": "",
                DueLine { ask: ask.clone() }
                if !whole {
                    button {
                        r#type: "button",
                        "data-btn": "ghost",
                        onclick: move |_| path.write().open(opens.clone()),
                        Glyph { d: "M14 5h5v5M19 5l-8 8M10 5H5v14h14v-5" }
                        "Open {ask.who}"
                    }
                }
            }
            DueBar { ask: ask.clone() }
        }
    }
}

/// A code Tendy's ask, on top in a wash: no face, the chip that says it runs with no model, its
/// context whole under its question, line breaks kept, so a press covers everything it was shown,
/// and its options as presses that answer at once.
#[component]
pub fn CodeAskCard(ask: AskView, on_answer: EventHandler<Answer>) -> Element {
    let (id, from) = (ask.ask.clone(), ask.from.clone());
    let send = move |label: String| on_answer.call(Answer { ask: id.clone(), from: from.clone(), values: vec![label], secret: false });
    rsx! {
        article { "data-ask": "{ask.ask}", "data-gone": ask.gone, "data-ask-shape": "code",
            div { "data-asker": "",
                span { "data-asker-who": "",
                    b { "{ask.who}" }
                    if let Some((name, slot)) = &ask.garden {
                        span { " · " }
                        Tile { slot: *slot }
                        span { " {name}" }
                    }
                }
                span { "data-code-chip": "", "code" }
            }
            for (at, question) in ask.questions.iter().enumerate() {
                div { key: "{at}", "data-question": "",
                    p { "data-question-title": "", "{question.question}" }
                    if at == 0 && !ask.context.is_empty() {
                        p { "data-context": "", "{ask.context}" }
                    }
                    div { "data-garden-actions": "",
                        for (index, option) in question.options.iter().enumerate() {
                            button {
                                key: "{option.label}",
                                r#type: "button",
                                "data-btn": if index == 0 { "sm" } else { "sm-quiet" },
                                disabled: ask.gone,
                                onclick: {
                                    let (send, label) = (send.clone(), option.label.clone());
                                    move |_| send(label.clone())
                                },
                                Glyph { d: "M5 12l5 5 9-10" }
                                "{option.label}"
                            }
                        }
                    }
                }
            }
        }
    }
}

/// A drawn ask: the live ask from the app's data, answered as the asks region answers it. An ask
/// the data no longer holds says it was answered or withdrawn.
#[component]
pub fn ShowAsk(entry: AskEntry) -> Element {
    let data = use_context::<Signal<Data>>();
    let held = data.read().asks.iter().any(|ask| ask.id == entry.ask && ask.from == entry.from);
    rsx! {
        div { "data-view": "ask",
            if held {
                Asks { asker: Some(entry.from), only: Some(entry.ask) }
            } else {
                p { role: "note", "This ask was answered or withdrawn" }
            }
        }
    }
}
