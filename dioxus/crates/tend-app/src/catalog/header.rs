//! An agent board's State region: its face, callsign, scarf, the word it stands at and what it works
//! on, Take over on the row, and every other verb in its menu: its life, Rename, the scarf it wears,
//! its pin and End. Every press answers in the daemon's words. The face, callsign and state come
//! from the app's data; its life, name, pin and scarf from `sessions.hosting`, read again every
//! [`READ_EVERY`]. Take over swaps the board's chat for the session's terminal, through `TakenOver`.

use std::rc::Rc;

use dioxus::prelude::*;
use dioxus_primitives::dropdown_menu::{DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger};
use jiff::tz::TimeZone;
use tend_view::{BoardPath, Data, ScarfId, SessionId, Subject, View, WorkState, resolve};
use tend_wire::next::{Face, HOME, SessionHosting};

use super::Show;
use super::code_tendy::{PAUSE, RESTART};
use super::conversation::READ_EVERY;
use super::conversation::composer::{Call, ComposerPorts};
use super::garden_card::Glyph;
use super::terminal::TakenOver;

/// Whether the agent's program runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Life {
    Running,
    Resting,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Download {
    pub name: String,
    pub href: String,
}

/// A scarf the agent can change to, by its name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wearable {
    pub scarf: ScarfId,
    pub name: String,
}

/// Whether the agent's program runs, the scarf it wears, what it is pinned to on the machine hosting
/// it and what it could be, the name the person gave it at the identity revision it was read at, and
/// the scarves its garden lets it wear.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hosting {
    pub life: Life,
    pub wears: ScarfId,
    pub pinned: Option<String>,
    pub ladders: Vec<String>,
    pub name: String,
    pub revision: u64,
    pub wearable: Vec<Wearable>,
}

impl Hosting {
    /// The State region's reading of what the daemon `served` for `session`.
    pub fn of(served: SessionHosting, session: &SessionId, data: &Data) -> Hosting {
        let garden = data.agents.iter().find(|agent| agent.session == *session).and_then(|agent| agent.garden.as_ref());
        let wearable = data.wearable_in(garden.unwrap_or(&HOME));
        Hosting {
            life: if served.alive { Life::Running } else { Life::Resting },
            pinned: served.pinned,
            ladders: served.ladders,
            name: served.display_name,
            revision: served.identity_revision,
            wearable: wearable.map(|scarf| Wearable { scarf: scarf.id.clone(), name: scarf.name.clone() }).collect(),
            wears: served.scarf,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeaderView {
    pub session: SessionId,
    pub callsign: String,
    /// The name of the scarf it wears.
    pub scarf: String,
    /// The board its garden is, which End rises to.
    pub garden: Subject,
    pub state: WorkState,
    /// How it stands, in words: its state's word and, while it waits, since when.
    pub word: String,
    pub facts: Vec<String>,
    /// None until the daemon answers `sessions.hosting`.
    pub hosting: Option<Hosting>,
    pub downloads: Vec<Download>,
}

impl HeaderView {
    /// `session`'s State from `data`, its times in `zone`: its callsign and word, or its id and "gone"
    /// once the data no longer holds it.
    pub fn of(session: &SessionId, data: &Data, zone: &TimeZone) -> HeaderView {
        let agent = data.agents.iter().find(|agent| agent.session == *session);
        let state = agent.map_or(WorkState::Idle, |agent| agent.state.clone());
        let word = match (agent, &state) {
            (None, _) => "gone".to_owned(),
            (Some(_), WorkState::WaitingOnYou { since, .. }) => format!("{} since {}", resolve(&state).word, since.to_zoned(zone.clone()).strftime("%H:%M")),
            (Some(_), _) => resolve(&state).word,
        };
        let scarf = agent.map_or_else(String::new, |agent| {
            data.scarves.iter().find(|scarf| scarf.id == agent.scarf).map_or_else(|| agent.scarf.to_string(), |scarf| scarf.name.clone())
        });
        HeaderView {
            session: session.clone(),
            callsign: agent.map_or_else(|| session.to_string(), |agent| agent.callsign.clone()),
            scarf,
            garden: agent.and_then(|agent| agent.garden.clone()).filter(|garden| *garden != HOME).map_or(Subject::Home, Subject::Garden),
            state,
            word,
            facts: agent.map_or_else(Vec::new, |agent| agent.facts.clone()),
            hosting: None,
            downloads: Vec::new(),
        }
    }
}

/// What a press asks of the daemon.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verb {
    TakeOver,
    Rest,
    Restart,
    /// Its program starts again on its conversation, told nothing.
    Reload,
    Revive,
    /// Names the session for the person, from the identity revision the header read.
    Rename {
        name: String,
        revision: u64,
    },
    ChangeScarf(ScarfId),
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

/// What stands on the State row, in order: Take over while it runs and is not done, Restart now
/// beside it once it has stalled, Revive once it rests. The rest of its life is in its menu.
pub fn row_presses(life: Life, state: &WorkState) -> Vec<Verb> {
    match (life, state) {
        (_, WorkState::Done { .. }) => Vec::new(),
        (Life::Resting, _) => vec![Verb::Revive],
        (Life::Running, WorkState::Stalled { .. }) => vec![Verb::TakeOver, Verb::Restart],
        (Life::Running, _) => vec![Verb::TakeOver],
    }
}

/// What a menu row does.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Does {
    Press(Verb),
    /// Opens the field that names the agent.
    Rename,
}

/// The group a menu row sits in; a rule and, for a one-choice group, its name stand between groups.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Group {
    Verbs,
    Scarf,
    Pin,
    End,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MenuRow {
    pub group: Group,
    pub words: String,
    pub glyph: Option<&'static str>,
    pub chosen: bool,
    pub does: Does,
}

/// `hosting`'s menu: what of its life is not on the row, Rename, the scarves it can choose between,
/// its pin where it has ladders, and End.
pub fn menu_rows(hosting: &Hosting, state: &WorkState) -> Vec<MenuRow> {
    let row = |group, words: &str, glyph, chosen, does| MenuRow { group, words: words.to_owned(), glyph, chosen, does };
    let on_row = row_presses(hosting.life, state);
    let life: &[(Verb, &str, &str)] = match hosting.life {
        Life::Running => &[(Verb::Rest, "Rest", PAUSE), (Verb::Restart, "Restart now", RESTART)],
        Life::Resting => &[(Verb::Revive, "Revive", RESTART)],
    };
    let mut rows: Vec<MenuRow> = life
        .iter()
        .filter(|(verb, ..)| !on_row.contains(verb))
        .map(|(verb, words, glyph)| row(Group::Verbs, words, Some(*glyph), false, Does::Press(verb.clone())))
        .collect();
    rows.push(row(Group::Verbs, "Rename", Some(PEN), false, Does::Rename));
    if hosting.wearable.len() > 1 {
        rows.extend(hosting.wearable.iter().map(|wearable| {
            let chosen = wearable.scarf == hosting.wears;
            row(Group::Scarf, &wearable.name, None, chosen, Does::Press(Verb::ChangeScarf(wearable.scarf.clone())))
        }));
    }
    if !hosting.ladders.is_empty() || hosting.pinned.is_some() {
        rows.push(row(Group::Pin, "Not pinned", None, hosting.pinned.is_none(), Does::Press(Verb::Unpin)));
        rows.extend(hosting.ladders.iter().map(|ladder| {
            let chosen = hosting.pinned.as_ref() == Some(ladder);
            row(Group::Pin, ladder, None, chosen, Does::Press(Verb::Pin(ladder.clone())))
        }));
    }
    rows.push(row(Group::End, "End", Some(TRASH), false, Does::Press(Verb::End)));
    rows
}

/// Runs `verb`; answers the daemon's refusal, if any.
pub async fn press(verbs: &dyn SessionVerbs, session: &SessionId, verb: &Verb) -> Option<String> {
    verbs.press(session, verb).await.err()
}

pub(super) const HAND: &str = "M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15";
const PEN: &str = "M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z";
const TRASH: &str = "M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2";
const CHECK: &str = "M20 6 9 17l-5-5";
const MORE: &str = "M5 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM19 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z";

fn st_name(state: &WorkState) -> &'static str {
    match state {
        WorkState::Working { .. } => "work",
        WorkState::Stalled { .. } => "stall",
        WorkState::WaitingOnYou { .. } => "you",
        WorkState::Done { .. } | WorkState::Waits { .. } | WorkState::Idle | WorkState::StoppedByDaemon => "done",
    }
}

/// The State region.
#[component]
pub fn Header(h: HeaderView) -> Element {
    // shortcut: until C8 names `Rc<dyn SessionVerbs>` as a root context, a header without one draws
    // its presses disabled.
    let verbs = try_use_context::<Rc<dyn SessionVerbs>>();
    let taken = try_use_context::<Signal<TakenOver>>();
    let open = try_use_context::<Signal<BoardPath>>();
    let mut refused = use_signal(|| None::<String>);
    let mut renaming = use_signal(|| false);
    let shown_name = h.hosting.as_ref().map_or_else(|| h.callsign.clone(), |hosting| hosting.name.clone());
    let mut name = use_signal(|| shown_name.clone());
    let HeaderView { session, callsign, scarf, garden, state, word, facts, hosting, downloads } = h;
    let revision = hosting.as_ref().map_or(0, |hosting| hosting.revision);
    let off = verbs.is_none();
    let face = View::Face(Face { session: session.clone() });
    let is_taken = taken.is_some_and(|taken| taken.read().holds(&session));
    let run = use_callback(move |verb: Verb| {
        if let (Verb::TakeOver, Some(mut taken)) = (&verb, taken) {
            taken.write().toggle(&session);
            return;
        }
        if let Some(verbs) = verbs.clone() {
            let (session, garden) = (session.clone(), garden.clone());
            spawn(async move {
                let refusal = press(verbs.as_ref(), &session, &verb).await;
                let ended = verb == Verb::End && refusal.is_none();
                refused.set(refusal);
                if ended && let Some(mut open) = open {
                    open.write().leave_for(garden);
                }
            });
        }
    });
    let stalled = matches!(state, WorkState::Stalled { .. });
    let row = hosting.as_ref().map_or_else(Vec::new, |hosting| row_presses(hosting.life, &state));
    let menu = hosting.as_ref().map_or_else(Vec::new, |hosting| menu_rows(hosting, &state));
    let about = facts.join(" · ");
    rsx! {
        header { "data-agent-header": "",
            Show { view: face }
            div { "data-agent-name": "",
                div {
                    h2 { "data-callsign": "", "{callsign}" }
                    if !scarf.is_empty() {
                        span { "data-chip": "", "{scarf}" }
                    }
                    if shown_name != callsign {
                        span { "data-display-name": "", "{shown_name}" }
                    }
                }
                div {
                    span { "data-state-word": "", "data-st": st_name(&state), "{word}" }
                    if !about.is_empty() {
                        span { "data-facts": "", "{about}" }
                    }
                }
            }
            div { "data-agent-presses": "",
                for verb in row {
                    {
                        let (words, glyph) = match &verb {
                            Verb::TakeOver if is_taken => ("Back to chat", HAND),
                            Verb::TakeOver => ("Take over", HAND),
                            Verb::Restart => ("Restart now", RESTART),
                            _ => ("Revive", RESTART),
                        };
                        let filled = stalled && verb == Verb::TakeOver;
                        rsx! {
                            button { key: "{words}", r#type: "button", "data-btn": if filled { "" } else { "quiet" }, disabled: off, onclick: move |_| run(verb.clone()),
                                Glyph { d: glyph }
                                "{words}"
                            }
                        }
                    }
                }
                if !menu.is_empty() {
                    AgentMenu { callsign: callsign.clone(), rows: menu, off, on_press: run, on_rename: move |()| renaming.set(true) }
                }
            }
            if renaming() {
                form {
                    "data-rename": "",
                    onsubmit: move |event| {
                        event.prevent_default();
                        renaming.set(false);
                        run(Verb::Rename { name: name.peek().clone(), revision });
                    },
                    input { aria_label: "Name", value: "{name}", oninput: move |event| name.set(event.value()) }
                    button { r#type: "submit", "data-btn": "sm", disabled: off, "Save" }
                    button { r#type: "button", "data-btn": "ghost", onclick: move |_| renaming.set(false), "Cancel" }
                }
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

/// The three dots and the rows behind them, in one menu, a rule between its groups.
#[component]
fn AgentMenu(callsign: String, rows: Vec<MenuRow>, off: bool, on_press: Callback<Verb>, on_rename: Callback<()>) -> Element {
    let groups: Vec<Group> = rows.iter().map(|row| row.group).collect();
    let name_of = |group: Group| match group {
        Group::Scarf => Some("Scarf"),
        Group::Pin => Some("Pin"),
        Group::Verbs | Group::End => None,
    };
    let acts = rows.clone();
    rsx! {
        DropdownMenu { disabled: off, "data-menu": "",
            DropdownMenuTrigger { "data-more": "", aria_label: "More for {callsign}", Glyph { d: MORE } }
            DropdownMenuContent { "data-menu-rows": "",
                for (at, row) in rows.into_iter().enumerate() {
                    if at > 0 && groups[at - 1] != row.group {
                        hr { key: "rule-{at}" }
                    }
                    if let Some(name) = name_of(row.group).filter(|_| at == 0 || groups[at - 1] != row.group) {
                        span { key: "name-{at}", "data-menu-group": "", "{name}" }
                    }
                    DropdownMenuItem::<usize> {
                        index: at,
                        value: at,
                        "data-menu-row": if row.group == Group::End { "bad" } else { "" },
                        "aria-checked": row.chosen,
                        on_select: {
                            let acts = acts.clone();
                            move |at: usize| match acts.get(at).map(|row| row.does.clone()) {
                                Some(Does::Press(verb)) => on_press(verb),
                                Some(Does::Rename) => on_rename(()),
                                None => {}
                            }
                        },
                        if let Some(glyph) = row.glyph {
                            Glyph { d: glyph }
                        }
                        "{row.words}"
                        if row.chosen {
                            span { "data-tick": "", Glyph { d: CHECK } }
                        }
                    }
                }
            }
        }
    }
}

/// What `session` drew into a region of its board, signed.
#[component]
pub fn ShowDrawn(session: SessionId, view: View) -> Element {
    let data = use_context::<Signal<Data>>();
    let callsign = data.read().agents.iter().find(|agent| agent.session == session).map_or_else(|| session.to_string(), |agent| agent.callsign.clone());
    rsx! {
        div { "data-own": "drawn",
            small { "data-by-drawn": "", "added by {callsign}" }
            Show { view }
        }
    }
}

/// An agent board's State region for `session`: the agent from the app's data, and what the daemon's
/// `sessions.hosting` says of it, read again every [`READ_EVERY`] where the root gives the daemon's
/// verbs and a clock.
#[component]
pub fn ShowHeader(session: SessionId) -> Element {
    let data = use_context::<Signal<Data>>();
    let zone = use_context::<TimeZone>();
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
    let mut h = HeaderView::of(&session, &data.read(), &zone);
    let here = data.read().agents.iter().any(|agent| agent.session == session);
    h.hosting = served.read().clone().filter(|_| here).map(|served| Hosting::of(served, &session, &data.read()));
    // The rename field starts from the name the daemon read, once it has read one.
    let key = h.hosting.as_ref().map_or_else(String::new, |hosting| format!("{}-{}", hosting.revision, hosting.name));
    rsx! {
        div { "data-own": "header", Header { key: "{key}", h } }
    }
}
