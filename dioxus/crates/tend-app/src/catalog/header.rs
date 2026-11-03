//! An agent board's header: its face, callsign and name, state, the presses its life allows (Take
//! over, Rest and Restart now while it runs, Revive once it rests), Rename, Move to another
//! station, End, its pin (Unpin, or Pin listing the hosting machine's ladders) and its downloads.
//! Every press answers in the daemon's words. The face, callsign and state come from the app's
//! data; its life, name, pin and scarf from `sessions.hosting`, read again every [`READ_EVERY`].
//! Take over swaps the board's chat for the session's terminal, through `TakenOver`.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::{Data, ScarfId, SessionId, View, resolve};
use tend_wire::next::{Face, HOME, SessionHosting};

use super::Show;
use super::conversation::READ_EVERY;
use super::conversation::composer::{Call, ComposerPorts};
use super::terminal::TakenOver;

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

/// A station the agent can move to: the scarf it would wear, by its name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Station {
    pub scarf: ScarfId,
    pub name: String,
}

/// Whether the agent's program runs, what it is pinned to on the machine hosting it, the name the
/// person gave it at the identity revision it was read at, and the stations it can move to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hosting {
    pub life: Life,
    pub pin: Pin,
    pub name: String,
    pub revision: u64,
    pub moves: Vec<Station>,
}

impl Hosting {
    /// The header's reading of what the daemon `served` for `session`: it moves to any agent scarf
    /// its garden picks but the one it wears.
    pub fn of(served: SessionHosting, session: &SessionId, data: &Data) -> Hosting {
        let garden = data.agents.iter().find(|agent| agent.session == *session).and_then(|agent| agent.garden.as_ref());
        let moves = data.wearable_in(garden.unwrap_or(&HOME)).filter(|scarf| scarf.id != served.scarf);
        Hosting {
            life: if served.alive { Life::Running } else { Life::Resting },
            pin: served.pinned.map_or(Pin::Unpinned { ladders: served.ladders }, |ladder| Pin::Pinned { ladder }),
            name: served.display_name,
            revision: served.identity_revision,
            moves: moves.map(|scarf| Station { scarf: scarf.id.clone(), name: scarf.name.clone() }).collect(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeaderView {
    pub session: SessionId,
    pub callsign: String,
    pub word: String,
    /// None until the daemon answers `sessions.hosting`.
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
    /// Names the session for the person, from the identity revision the header read.
    Rename {
        name: String,
        revision: u64,
    },
    Move(ScarfId),
    Pin(String),
    Unpin,
    /// Ends the session for good: its program stops and its record is archived.
    End,
}

/// The daemon's session verbs, and what the header reads of a session.
pub trait SessionVerbs {
    fn press<'a>(&'a self, session: &'a SessionId, verb: &'a Verb) -> Call<'a, ()>;
    fn hosting<'a>(&'a self, session: &'a SessionId) -> Call<'a, SessionHosting>;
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
        Verb::Rename { .. } => "Rename".to_owned(),
        Verb::Move(scarf) => format!("Move to {scarf}"),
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
    let taken = try_use_context::<Signal<TakenOver>>();
    let mut refused = use_signal(|| None::<String>);
    let shown_name = h.hosting.as_ref().map_or_else(|| h.callsign.clone(), |hosting| hosting.name.clone());
    let mut name = use_signal(|| shown_name.clone());
    let HeaderView { session, callsign, word, hosting, downloads } = h;
    let revision = hosting.as_ref().map_or(0, |hosting| hosting.revision);
    let off = verbs.is_none();
    let face = View::Face(Face { session: session.clone() });
    let run = use_callback(move |verb: Verb| {
        if let (Verb::TakeOver, Some(mut taken)) = (&verb, taken) {
            taken.write().toggle(&session);
            return;
        }
        if let Some(verbs) = verbs.clone() {
            let session = session.clone();
            spawn(async move { refused.set(press(verbs.as_ref(), &session, &verb).await) });
        }
    });
    rsx! {
        header { "data-agent-header": "",
            Show { view: face }
            h1 { "data-callsign": "", "{callsign}" }
            if shown_name != callsign {
                span { "data-display-name": "", "{shown_name}" }
            }
            span { "data-state-word": "", "{word}" }
            if let Some(Hosting { life, .. }) = &hosting {
                for verb in life_presses(*life) {
                    button { key: "{label(&verb)}", r#type: "button", disabled: off, onclick: move |_| run(verb.clone()), "{label(&verb)}" }
                }
            }
            form { "data-rename": "", onsubmit: move |event| { event.prevent_default(); run(Verb::Rename { name: name.peek().clone(), revision }) },
                input { aria_label: "Name", value: "{name}", oninput: move |event| name.set(event.value()) }
                button { r#type: "submit", disabled: off, "Rename" }
            }
            if let Some(Hosting { moves, .. }) = hosting.as_ref().filter(|hosting| !hosting.moves.is_empty()) {
                details { "data-move": "",
                    summary { "Move" }
                    for Station { scarf, name } in moves.clone() {
                        button { key: "{scarf}", r#type: "button", disabled: off, onclick: move |_| run(Verb::Move(scarf.clone())), "{name}" }
                    }
                }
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

/// An agent board's header region for `session`: the agent from the app's data, and what the
/// daemon's `sessions.hosting` says of it, read again every [`READ_EVERY`] where the root gives
/// the daemon's verbs and a clock.
#[component]
pub fn ShowHeader(session: SessionId) -> Element {
    let data = use_context::<Signal<Data>>();
    let (verbs, ports) = (try_use_context::<Rc<dyn SessionVerbs>>(), try_use_context::<ComposerPorts>());
    let mut served = use_signal(|| None::<SessionHosting>);
    use_future({
        let session = session.clone();
        move || {
            let (verbs, ports, session) = (verbs.clone(), ports.clone(), session.clone());
            async move {
                let (Some(verbs), Some(ports)) = (verbs, ports) else { return };
                loop {
                    let read = verbs.hosting(&session).await.ok();
                    if *served.peek() != read {
                        served.set(read);
                    }
                    ports.timers.sleep_until(ports.clock.now() + READ_EVERY).await;
                }
            }
        }
    });
    let mut h = HeaderView::of(&session, &data.read());
    h.hosting = served.read().clone().map(|served| Hosting::of(served, &session, &data.read()));
    // The rename field starts from the name the daemon read, once it has read one.
    let key = h.hosting.as_ref().map_or_else(String::new, |hosting| format!("{}-{}", hosting.revision, hosting.name));
    rsx! {
        div { "data-own": "header", Header { key: "{key}", h } }
    }
}
