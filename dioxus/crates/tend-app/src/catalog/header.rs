//! An agent board's header: its face, callsign and state, the presses its life allows (Take over,
//! Rest and Restart now while it runs, Revive once it rests), Rename, End, its pin (Unpin, or Pin listing
//! the hosting machine's ladders) and its downloads. Every press answers in the daemon's words.
//! The face, callsign, state and Rename come from the app's data; nothing serves the app an agent's
//! life, pin or downloads yet, so the board's header region draws none of them.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::{Data, SessionId, View, resolve};
use tend_wire::next::Face;

use super::Show;
use super::conversation::composer::Call;

/// Whether the agent's program runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Life {
    Running,
    Resting,
}

/// The agent's pin: the ladder it is pinned to, or the hosting machine's ladders it could be.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Pin {
    Pinned { ladder: String },
    Unpinned { ladders: Vec<String> },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Download {
    pub name: String,
    pub href: String,
}

/// Whether the agent's program runs and what it is pinned to, on the machine hosting it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hosting {
    pub life: Life,
    pub pin: Pin,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeaderView {
    pub session: SessionId,
    pub callsign: String,
    pub word: String,
    /// None until the daemon serves the app an agent's life and pin (D11, D6).
    pub hosting: Option<Hosting>,
    pub downloads: Vec<Download>,
}

impl HeaderView {
    /// `session`'s header from `data`: its callsign and state word, or its id and "gone" once the
    /// data no longer holds it.
    pub fn of(session: &SessionId, data: &Data) -> HeaderView {
        let agent = data.agents.iter().find(|agent| agent.session == *session);
        HeaderView {
            session: session.clone(),
            callsign: agent.map_or_else(|| session.to_string(), |agent| agent.callsign.clone()),
            word: agent.map_or_else(|| "gone".to_owned(), |agent| resolve(&agent.state).word),
            hosting: None,
            downloads: Vec::new(),
        }
    }
}

/// What a header press asks of the daemon.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verb {
    TakeOver,
    Rest,
    Restart,
    Revive,
    Rename(String),
    Pin(String),
    Unpin,
    /// Ends the session for good: its program stops and its record is archived.
    End,
}

/// The daemon's session verbs.
pub trait SessionVerbs {
    fn press<'a>(&'a self, session: &'a SessionId, verb: &'a Verb) -> Call<'a, ()>;
}

/// The life presses `life` offers, in the header's order.
pub fn life_presses(life: Life) -> Vec<Verb> {
    match life {
        Life::Running => vec![Verb::TakeOver, Verb::Rest, Verb::Restart],
        Life::Resting => vec![Verb::Revive],
    }
}

fn label(verb: &Verb) -> String {
    match verb {
        Verb::TakeOver => "Take over".to_owned(),
        Verb::Rest => "Rest".to_owned(),
        Verb::Restart => "Restart now".to_owned(),
        Verb::Revive => "Revive".to_owned(),
        Verb::Rename(_) => "Rename".to_owned(),
        Verb::Pin(ladder) => format!("Pin to {ladder}"),
        Verb::Unpin => "Unpin".to_owned(),
        Verb::End => "End".to_owned(),
    }
}

/// Runs `verb`; answers the daemon's refusal, if any.
pub async fn press(verbs: &dyn SessionVerbs, session: &SessionId, verb: &Verb) -> Option<String> {
    verbs.press(session, verb).await.err()
}

#[component]
pub fn Header(h: HeaderView) -> Element {
    // shortcut: until C8 names `Rc<dyn SessionVerbs>` as a root context, a header without one draws
    // its presses disabled.
    let verbs = try_use_context::<Rc<dyn SessionVerbs>>();
    let mut refused = use_signal(|| None::<String>);
    let mut name = use_signal(|| h.callsign.clone());
    let HeaderView { session, callsign, word, hosting, downloads } = h;
    let off = verbs.is_none();
    let face = View::Face(Face { session: session.clone() });
    let run = use_callback(move |verb: Verb| {
        if let Some(verbs) = verbs.clone() {
            let session = session.clone();
            spawn(async move { refused.set(press(verbs.as_ref(), &session, &verb).await) });
        }
    });
    rsx! {
        header { "data-agent-header": "",
            Show { view: face }
            h1 { "data-callsign": "", "{callsign}" }
            span { "data-state-word": "", "{word}" }
            if let Some(Hosting { life, .. }) = &hosting {
                for verb in life_presses(*life) {
                    button { key: "{label(&verb)}", r#type: "button", disabled: off, onclick: move |_| run(verb.clone()), "{label(&verb)}" }
                }
            }
            form { "data-rename": "", onsubmit: move |event| { event.prevent_default(); run(Verb::Rename(name.peek().clone())) },
                input { aria_label: "Name", value: "{name}", oninput: move |event| name.set(event.value()) }
                button { r#type: "submit", disabled: off, "Rename" }
            }
            button { r#type: "button", "data-end": "", disabled: off, onclick: move |_| run(Verb::End), "End" }
            match hosting.map(|hosting| hosting.pin) {
                None => rsx! {},
                Some(Pin::Pinned { ladder }) => rsx! {
                    span { "data-pin": "pinned", "Pinned to {ladder}" }
                    button { r#type: "button", disabled: off, onclick: move |_| run(Verb::Unpin), "Unpin" }
                },
                Some(Pin::Unpinned { ladders }) => rsx! {
                    details { "data-pin": "unpinned",
                        summary { "Pin" }
                        for ladder in ladders {
                            button { key: "{ladder}", r#type: "button", disabled: off, onclick: move |_| run(Verb::Pin(ladder.clone())), "{ladder}" }
                        }
                    }
                },
            }
            if !downloads.is_empty() {
                ul { "data-downloads": "",
                    for Download { name, href } in downloads {
                        li { key: "{href}", a { href: "{href}", download: "{name}", "{name}" } }
                    }
                }
            }
            if let Some(why) = refused.read().clone() {
                p { role: "alert", "data-refused": "", "{why}" }
            }
        }
    }
}

/// An agent board's header region for `session`, from the app's data.
#[component]
pub fn ShowHeader(session: SessionId) -> Element {
    let data = use_context::<Signal<Data>>();
    let h = HeaderView::of(&session, &data.read());
    rsx! {
        div { "data-own": "header", Header { h } }
    }
}
