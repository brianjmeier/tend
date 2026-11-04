//! The Code Tendy template's own regions: its state (face, name, the word it says or its health's,
//! and what it drew of how it stands), its buttons, its log and its scarf. Never a composer.

use std::rc::Rc;
use std::time::Duration;

use dioxus::prelude::*;
use jiff::tz::TimeZone;
use tend_view::{Data, Dot, Pose, Resolved, ScarfId, TendyId, Tone, View, Word};
use tend_wire::next::{ScarfWords, Stack, TendyLogKind, TendyLogLine, TendyState};

use super::Show;
use super::conversation::composer::{Call, ComposerPorts};
use super::garden_card::Glyph;
use crate::face::{Edition, Face};
use crate::palette::TendyStarts;
use crate::windows::GATE;

pub(super) const PAUSE: &str =
    "M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM6 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z";
pub(crate) const RESTART: &str = "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5";
/// How often an open log reads again.
const LOG_EVERY: Duration = Duration::from_secs(5);

/// The daemon's reads and press behind these regions.
pub trait TendyBoard {
    fn log<'a>(&'a self, tendy: &'a TendyId) -> Call<'a, Vec<TendyLogLine>>;
    fn scarf<'a>(&'a self, scarf: &'a ScarfId) -> Call<'a, ScarfWords>;
    fn pause<'a>(&'a self, tendy: &'a TendyId) -> Call<'a, ()>;
}

/// How a code Tendy stands: its health says first, then what it says of itself.
pub fn stands(state: &TendyState, scarf: &str, word: Option<&Word>) -> (Resolved, Tone) {
    let resolved = |dot, pose, word: String| Resolved { dot, pose, word };
    match (state, word) {
        (TendyState::Working { word }, None) => (resolved(Dot::None, Pose::Working, word.clone()), Tone::Calm),
        (TendyState::Working { .. }, Some(said)) => match said.tone {
            Tone::Calm => (resolved(Dot::None, Pose::Working, said.words.clone()), Tone::Calm),
            Tone::Amber => (resolved(Dot::You, Pose::Attentive, said.words.clone()), Tone::Amber),
            Tone::Red => (resolved(Dot::Stall, Pose::Quiet, said.words.clone()), Tone::Red),
        },
        (TendyState::Restarting { .. }, _) => (resolved(Dot::None, Pose::Quiet, "restarting".to_owned()), Tone::Calm),
        (TendyState::Outage { cause, .. }, _) => (resolved(Dot::Stall, Pose::Quiet, cause.clone()), Tone::Red),
        (TendyState::Stopped { .. }, _) if scarf == GATE => (resolved(Dot::None, Pose::Quiet, "stopped · every tool call fails closed".to_owned()), Tone::Red),
        (TendyState::Stopped { .. }, _) => (resolved(Dot::None, Pose::Quiet, "stopped".to_owned()), Tone::Red),
        (TendyState::WaitingOnYou { .. }, _) => (resolved(Dot::You, Pose::Attentive, "waiting on you".to_owned()), Tone::Amber),
    }
}

pub(crate) fn st_name(tone: Tone) -> &'static str {
    match tone {
        Tone::Calm => "work",
        Tone::Amber => "you",
        Tone::Red => "stall",
    }
}

#[component]
pub fn ShowWord(entry: Word) -> Element {
    rsx! { span { "data-view": "word", "data-st": st_name(entry.tone), "{entry.words}" } }
}

/// The State region: what a code Tendy is, how it stands, and below that what it drew.
#[component]
pub fn ShowTendyState(tendy: TendyId) -> Element {
    let data = use_context::<Signal<Data>>();
    let data = data.read();
    let Some(shown) = data.code_tendies.iter().find(|shown| shown.id == tendy) else { return rsx! {} };
    let (resolved, tone) = stands(&shown.state, shown.scarf.as_str(), data.tendy_says(shown).as_ref());
    let word = resolved.word.clone();
    let facts = data.drawn_by_tendy(&tendy, "state").and_then(|view| match view {
        View::Stack(stack) => Some(View::Stack(Stack { items: stack.items.iter().filter(|item| !matches!(item, View::Word(_))).cloned().collect() })),
        View::Word(_) => None,
        drawn => Some(drawn.clone()),
    });
    let stopped = matches!(shown.state, TendyState::Stopped { .. });
    let (name, scarf, garden) = (shown.name.clone(), shown.scarf.clone(), shown.garden.clone());
    let starts = try_use_context::<Rc<dyn TendyStarts>>();
    let mut refused = use_signal(|| None::<String>);
    rsx! {
        div { "data-own": "tendyState",
            div { "data-tendy-head": "",
                Face { callsign: name.clone(), scarf: "code", edition: Edition::Grey, resolved }
                div { "data-tendy-name": "",
                    div { h2 { "{name}" } span { "data-code-chip": "", "code" } }
                    span { "data-st": st_name(tone), "{word}" }
                }
            }
            if let Some(facts) = facts {
                div { "data-tendy-facts": "", Show { view: facts } }
            }
            if stopped {
                button {
                    r#type: "button",
                    "data-btn": "",
                    disabled: starts.is_none(),
                    onclick: move |_| {
                        if let Some(starts) = starts.clone() {
                            let (scarf, garden) = (scarf.clone(), garden.clone());
                            spawn(async move { refused.set(starts.start_tendy(&scarf, &garden).await.err()) });
                        }
                    },
                    Glyph { d: RESTART }
                    "Start it again"
                }
            }
            if let Some(why) = refused() {
                p { role: "alert", "{why}" }
            }
        }
    }
}

/// The Buttons region: the presses its rules drew, and pausing it. A stopped Tendy and the Safety
/// gate, whose stop refuses every tool call, offer no pause.
#[component]
pub fn ShowButtons(tendy: TendyId) -> Element {
    let data = use_context::<Signal<Data>>();
    let board = try_use_context::<Rc<dyn TendyBoard>>();
    let mut refused = use_signal(|| None::<String>);
    let data = data.read();
    let Some(shown) = data.code_tendies.iter().find(|shown| shown.id == tendy) else { return rsx! {} };
    let drawn = data.drawn_by_tendy(&tendy, "buttons").cloned();
    let can_pause = shown.scarf.as_str() != GATE && !matches!(shown.state, TendyState::Stopped { .. });
    let name = shown.name.clone();
    rsx! {
        div { "data-own": "tendyButtons",
            if let Some(view) = drawn {
                Show { view }
            }
            if can_pause {
                button {
                    r#type: "button",
                    "data-btn": "quiet",
                    disabled: board.is_none(),
                    onclick: move |_| {
                        if let Some(board) = board.clone() {
                            let tendy = tendy.clone();
                            spawn(async move { refused.set(board.pause(&tendy).await.err()) });
                        }
                    },
                    Glyph { d: PAUSE }
                    "Pause {name}"
                }
            }
            if let Some(why) = refused() {
                p { role: "alert", "{why}" }
            }
        }
    }
}

fn kind_word(kind: TendyLogKind) -> &'static str {
    match kind {
        TendyLogKind::Did => "did",
        TendyLogKind::Warning => "warning",
        TendyLogKind::Fault => "fault",
    }
}

/// The log: one event a line, newest first, a warning amber and a fault red.
#[component]
pub fn TendyLog(rows: Vec<TendyLogLine>) -> Element {
    let zone = use_context::<TimeZone>();
    let mut rows = rows;
    rows.reverse();
    rsx! {
        div { "data-tendy-log": "",
            if rows.is_empty() {
                p { "Nothing yet today." }
            }
            for (at, time, kind, words) in rows.into_iter().map(|TendyLogLine { at, kind, words }| (at, at.to_zoned(zone.clone()).strftime("%H:%M").to_string(), kind, words)) {
                div { "data-log": kind_word(kind),
                    time { datetime: "{at}", "{time}" }
                    span { "{words}" }
                }
            }
        }
    }
}

/// A Code Tendy board's log region for `tendy`, read every [`LOG_EVERY`].
#[component]
pub fn ShowLog(tendy: TendyId) -> Element {
    let (board, ports) = (try_use_context::<Rc<dyn TendyBoard>>(), try_use_context::<ComposerPorts>());
    let mut rows = use_signal(Vec::<TendyLogLine>::new);
    let mut unread = use_signal(|| None::<String>);
    use_future({
        let tendy = tendy.clone();
        move || {
            let (board, ports, tendy) = (board.clone(), ports.clone(), tendy.clone());
            async move {
                let (Some(board), Some(ports)) = (board, ports) else { return };
                loop {
                    match board.log(&tendy).await {
                        Ok(read) => {
                            if *rows.peek() != read {
                                rows.set(read);
                            }
                            unread.set(None);
                        }
                        Err(why) => unread.set(Some(why)),
                    }
                    ports.timers.sleep_until(ports.clock.now() + LOG_EVERY).await;
                }
            }
        }
    });
    rsx! {
        div { "data-own": "log", "data-tendy": "{tendy}",
            TendyLog { rows: rows() }
            if let Some(why) = unread() {
                p { role: "alert", "{why}" }
            }
        }
    }
}

/// What a scarf lets its wearer do, under where it is worn.
#[component]
pub fn ScarfRegion(garden: String, words: ScarfWords) -> Element {
    let ScarfWords { tools, rules } = words;
    rsx! {
        p { "data-scarf-where": "", "{garden}" }
        if !tools.is_empty() {
            h4 { "Tools" }
            ul { "data-scarf-list": "", for tool in tools { li { "{tool}" } } }
        }
        if !rules.is_empty() {
            h4 { "Rules" }
            ul { "data-scarf-list": "", for rule in rules { li { "{rule}" } } }
        }
    }
}

/// The Scarf region of `tendy`, read when the board opens.
#[component]
pub fn ShowScarf(tendy: TendyId) -> Element {
    let data = use_context::<Signal<Data>>();
    let board = try_use_context::<Rc<dyn TendyBoard>>();
    let worn = data.read().code_tendies.iter().find(|shown| shown.id == tendy).map(|shown| (shown.scarf.clone(), shown.garden.clone()));
    let Some((scarf, garden)) = worn else { return rsx! {} };
    let name = data.read().scarves.iter().find(|info| info.id == scarf).map_or_else(|| scarf.to_string(), |info| info.name.clone());
    let garden = data.read().gardens.iter().find(|shown| shown.id == garden).map_or_else(|| garden.to_string(), |shown| shown.name.clone());
    let read = use_resource(move || {
        let (board, scarf) = (board.clone(), scarf.clone());
        async move {
            match board {
                Some(board) => board.scarf(&scarf).await,
                None => Ok(ScarfWords { tools: Vec::new(), rules: Vec::new() }),
            }
        }
    });
    let shown = read.read().clone();
    rsx! {
        div { "data-own": "scarf",
            header { "data-region-head": "", h3 { "{name} scarf" } }
            match shown {
                None => rsx! {},
                Some(Err(why)) => rsx! { p { role: "alert", "{why}" } },
                Some(Ok(words)) => rsx! { ScarfRegion { garden, words } },
            }
        }
    }
}
