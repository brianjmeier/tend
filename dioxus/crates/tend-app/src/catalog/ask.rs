//! An ask: what it is about, each question's options with their consequences and the agent's lean,
//! whether the agent stops for the answer, how long it has left, and whether its asker can still
//! hear the answer. Answers go out optimistically and roll back if the daemon refuses them; Undo
//! lasts as long as the daemon says. A read error keeps the last asks seen (KI-26). A new ask is
//! noticed once, by the one notifier, whatever regions show it (KI-20).

use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;
use std::time::Duration;

use dioxus::prelude::*;
use tend_view::{Ask, Asker, At, Data};
use tend_wire::next::{AskEntry, AskId, Question, TimeLeft, Wait};

use super::conversation::composer::Call;
use super::time_left::ShowTimeLeft;

/// How the person answers an ask: picking options, typing a secret, or following a sign-in link.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Field {
    Choice,
    Secret,
    SignIn { url: String },
}

/// An ask as its card shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AskView {
    pub ask: AskId,
    pub from: Asker,
    /// The asker's callsign or name; its id once it is gone.
    pub who: String,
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
    /// The view of `ask`, its asker found in `data`. The wire's asks are all choices today.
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
        AskView {
            ask: ask.id.clone(),
            from: ask.from.clone(),
            who,
            gone,
            context: ask.context.clone(),
            questions: ask.questions.clone(),
            wait: ask.wait.clone(),
            field: Field::Choice,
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
    pub refused: BTreeMap<AskId, String>,
}

impl Asking {
    pub fn apply(&mut self, change: Change) {
        match change {
            Change::Read(asks) => {
                self.known = asks;
                self.stale = None;
            }
            Change::ReadFailed(why) => self.stale = Some(why),
            Change::Answering(answer) => {
                self.refused.remove(&answer.ask);
                self.answering.insert(answer.ask);
            }
            Change::Answered { ask, undo_until } => {
                self.answering.remove(&ask);
                self.undo_until.insert(ask, undo_until);
            }
            Change::Refused { ask, why } => {
                self.answering.remove(&ask);
                self.undo_until.remove(&ask);
                self.refused.insert(ask, why);
            }
            Change::Undone(ask) => {
                self.undo_until.remove(&ask);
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

/// Where an answer given on a board goes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Route {
    /// Out now, on its own.
    Now(Answer),
    /// Kept for the board's one Send, with its comments.
    Drafted,
}

/// What one Send from a board carries: the answers drafted there and the board's comments.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Sending {
    pub answers: Vec<Answer>,
    pub comments: Vec<String>,
}

/// Answers drafted on a board, sent with its comments in one Send (D31). A secret or a sign-in is
/// never drafted: it goes out at once.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BoardDraft {
    answers: Vec<Answer>,
}

impl BoardDraft {
    pub fn add(&mut self, field: &Field, answer: Answer) -> Route {
        match field {
            Field::Secret | Field::SignIn { .. } => Route::Now(answer),
            Field::Choice => {
                self.answers.retain(|drafted| drafted.ask != answer.ask);
                self.answers.push(answer);
                Route::Drafted
            }
        }
    }

    /// The board's one Send: every drafted answer with `comments`; the draft is empty after.
    pub fn send(&mut self, comments: Vec<String>) -> Sending {
        Sending { answers: std::mem::take(&mut self.answers), comments }
    }
}

/// The asks to raise a notice for: each new ask once, and none for the asker the person is viewing.
/// The app holds one `noticed` set for every region and window.
pub fn new_notices<'a>(noticed: &mut BTreeSet<AskId>, asks: &'a [Ask], viewing: Option<&Asker>) -> Vec<&'a Ask> {
    asks.iter().filter(|ask| Some(&ask.from) != viewing).filter(|ask| noticed.insert(ask.id.clone())).collect()
}

#[component]
pub fn AskCard(ask: AskView, on_answer: EventHandler<Answer>) -> Element {
    let mut picked = use_signal(|| vec![None::<String>; ask.questions.len()]);
    let mut secret = use_signal(String::new);
    let ms = u64::try_from(Duration::try_from(ask.answer_by.duration_since(ask.raised_at)).unwrap_or_default().as_millis()).unwrap_or(u64::MAX);
    let (gone, who) = (ask.gone, ask.who.clone());
    let (id, from) = (ask.ask.clone(), ask.from.clone());
    let send = move |values: Vec<String>| on_answer.call(Answer { ask: id.clone(), from: from.clone(), values });
    let ready: Option<Vec<String>> = picked.read().iter().cloned().collect();
    rsx! {
        article { "data-ask": "{ask.ask}", "data-gone": gone,
            header { "data-asker": "", "{who} asks" }
            if gone {
                p { role: "note", "data-asker-gone": "", "{who} is gone, so nobody hears an answer" }
            }
            details { "data-context": "",
                summary { "Read the whole ask" }
                p { "{ask.context}" }
            }
            p { "data-wait": "",
                match &ask.wait {
                    Wait::Blocks => rsx! { "Stopped until you answer" },
                    Wait::Assumption(assumed) => rsx! { "Carries on assuming: {assumed}" },
                }
            }
            ShowTimeLeft { entry: TimeLeft { started_at: ask.raised_at, ms } }
            match &ask.field {
                Field::Choice => rsx! {
                    for (at, question) in ask.questions.iter().enumerate() {
                        fieldset { key: "{at}", "data-question": "",
                            legend { "{question.question}" }
                            for option in question.options.iter() {
                                button {
                                    r#type: "button",
                                    disabled: gone,
                                    aria_pressed: picked.read()[at].as_deref() == Some(option.label.as_str()),
                                    onclick: {
                                        let label = option.label.clone();
                                        move |_| picked.write()[at] = Some(label.clone())
                                    },
                                    "{option.label}"
                                    if option.lean {
                                        span { "data-lean": "", " · Tendy leans this way" }
                                    }
                                }
                                p { "data-consequence": "", "{option.consequence}" }
                            }
                        }
                    }
                    button {
                        r#type: "button",
                        "data-send": "",
                        disabled: gone || ready.is_none(),
                        onclick: {
                            let send = send.clone();
                            move |_| if let Some(values) = ready.clone() { send(values) }
                        },
                        "Answer"
                    }
                },
                Field::Secret => rsx! {
                    input { r#type: "password", aria_label: "Secret", autocomplete: "off", disabled: gone, oninput: move |event| secret.set(event.value()) }
                    button { r#type: "button", "data-send": "", disabled: gone, onclick: move |_| send(vec![secret.peek().clone()]), "Send now" }
                },
                Field::SignIn { url } => rsx! {
                    a { href: "{url}", target: "_blank", rel: "noreferrer", "data-sign-in": "", "Sign in" }
                    p { "If it did not open, press Sign in again." }
                },
            }
        }
    }
}

/// A drawn ask: the live ask from the app's data, read-only until the region that hosts it
/// answers. An ask the data no longer holds says it was answered or withdrawn.
#[component]
pub fn ShowAsk(entry: AskEntry) -> Element {
    let data = use_context::<Signal<Data>>();
    let data = data.read();
    let found = data.asks.iter().find(|ask| ask.id == entry.ask && ask.from == entry.from).map(|ask| AskView::of(ask, &data));
    // shortcut: until C8 names `Rc<dyn Answers>` as a root context, a catalog without one draws the
    // card and its presses send nothing.
    let answers = try_use_context::<Rc<dyn Answers>>();
    rsx! {
        div { "data-view": "ask",
            match found {
                Some(view) => rsx! {
                    AskCard {
                        ask: view,
                        on_answer: move |given: Answer| {
                            if let Some(port) = answers.clone() {
                                spawn(async move { self::answer(port.as_ref(), given, &mut |_| {}).await });
                            }
                        },
                    }
                },
                None => rsx! { p { role: "note", "This ask was answered or withdrawn" } },
            }
        }
    }
}
