//! A garden on Home: its tile and name, which open it, its state word, the faces at work, what it is
//! for, and how it ends; "end met" with its two answers when a garden with an end condition says so.
//! The Garden template's roster rows are here too.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::{Attention, BoardPath, Data, Dot, Garden, GardenId, Pose, Resolved, ScarfId, SessionId, Step, Subject, TendyId, View, roll_up};
use tend_wire::next::{Face, HOME, Hand, WorkState};

use super::Show;
use super::conversation::Transcripts;
use super::conversation::rows::{RowView, rows_of};
use super::goal::plan_count;
use super::new_garden::{GardenVerb, GardenVerbs, NewGardenCard};
use super::press::{Pressing, run};
use crate::face::{Edition, Face as CardFace};
use crate::kit::tip::{Shows, Tip};

/// What a garden card shows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GardenCardView {
    pub garden: GardenId,
    pub slot: u16,
    pub name: String,
    pub goal: Option<String>,
    pub end_condition: Option<String>,
    /// Who says its end condition holds, and why. A garden with no end condition never has one.
    pub end_met: Option<(String, String)>,
    pub attention: Attention,
    /// The garden's agents, grouped by scarf in the order the garden lists its scarves.
    pub roster: Vec<SessionId>,
    /// A step per row of its plan, when it has one with rows.
    pub track: Option<Vec<Step>>,
}

impl GardenCardView {
    pub fn of(garden: &Garden, data: &Data) -> GardenCardView {
        let mut agents: Vec<_> = data.agents_in(&garden.id).collect();
        agents.sort_by_key(|agent| garden.scarves.iter().position(|scarf| *scarf == agent.scarf).unwrap_or(usize::MAX));
        let states: Vec<_> = agents.iter().map(|agent| agent.state.clone()).collect();
        GardenCardView {
            garden: garden.id.clone(),
            slot: garden.slot,
            name: garden.name.clone(),
            goal: garden.goal.clone(),
            end_condition: garden.end_condition.clone(),
            end_met: garden.end_condition.as_ref().and(garden.end_met.as_ref()).map(|met| (who(&met.by, data), met.why.clone())),
            attention: roll_up(&states),
            roster: agents.into_iter().map(|agent| agent.session.clone()).collect(),
            track: data.plan_track(&garden.id),
        }
    }

    /// Its state word and how it looks: what most needs the person, once.
    fn word(&self) -> Option<(&'static str, String)> {
        if self.end_met.is_some() {
            return Some(("done", "end met".to_owned()));
        }
        let quiet = || match self.track {
            Some(_) => Some(("work", "on track".to_owned())),
            None => (self.attention.working > 0).then(|| ("work", format!("{} working", self.attention.working))),
        };
        self.trouble().into_iter().next().or_else(quiet)
    }

    /// What still needs the person, stalled first: an end said to be met doesn't hide it.
    fn trouble(&self) -> Vec<(&'static str, String)> {
        let Attention { stalled, waiting, .. } = self.attention;
        let asks = format!("{waiting} {}", if waiting == 1 { "ask" } else { "asks" });
        [(stalled > 0, "stall", format!("{stalled} stalled")), (waiting > 0, "you", asks)]
            .into_iter()
            .filter(|(some, ..)| *some)
            .map(|(_, look, word)| (look, word))
            .collect()
    }
}

/// Who `hand` is, by the name the person knows it by.
fn who(hand: &Hand, data: &Data) -> String {
    match hand {
        Hand::Session(session) => {
            data.agents.iter().find(|agent| agent.session == *session).map_or_else(|| session.to_string(), |agent| agent.callsign.clone())
        }
        Hand::Tendy(tendy) => data.code_tendies.iter().find(|code| code.id == *tendy).map_or_else(|| tendy.to_string(), |code| code.name.clone()),
        Hand::Person => "You".to_owned(),
        Hand::Tend => "Tend".to_owned(),
        Hand::Machine(machine) => machine.to_string(),
    }
}

/// "2 working · 1 stalled · 1 waiting on you", leaving out what is zero; empty when all are.
pub fn attention_words(attention: &Attention) -> String {
    [(attention.working, "working"), (attention.stalled, "stalled"), (attention.waiting, "waiting on you")]
        .into_iter()
        .filter(|(count, _)| *count > 0)
        .map(|(count, word)| format!("{count} {word}"))
        .collect::<Vec<_>>()
        .join(" · ")
}

/// Home's blue, which no garden's tile comes within `CLEAR_OF_HOME` of.
const HOME_HUE: f64 = 245.0;
const CLEAR_OF_HOME: f64 = 25.0;
/// The palette's own colours; a garden past them takes a hue of its own.
const PALETTE: u16 = 7;

/// Where the walk of hues past the palette starts: magenta, the widest gap the first six left, where
/// the palette's seventh, berry, now stands. The walk's first step is the eighth garden's.
const FIRST_HUE: f64 = 325.0;

/// The hue of a garden's tile past the palette: each a golden-angle turn on from the one before, so
/// no two are the same and each lands far from the last few, never near Home's blue.
fn hue(slot: u16) -> f64 {
    let span = 360.0 - 2.0 * CLEAR_OF_HOME;
    let clear = HOME_HUE + CLEAR_OF_HOME;
    let start = (FIRST_HUE - clear).rem_euclid(360.0) / span;
    let turn = (f64::from(slot.saturating_sub(PALETTE)) * 0.618_033_988_749_895 + start).fract();
    (clear + turn * span) % 360.0
}

/// What a garden's tile is painted with: a palette mark, or past the palette a hue of its own at the
/// palette's lightness.
pub(crate) fn tile_colour(slot: u16) -> String {
    match slot {
        1..=PALETTE => format!("var(--color-station-{slot}-mark)"),
        _ => format!("oklch(var(--color-garden-tile) {:.2}deg)", hue(slot)),
    }
}

/// A garden's colour: a square tile beside its name.
#[component]
pub fn Tile(slot: u16, #[props(default)] large: bool) -> Element {
    let colour = tile_colour(slot);
    rsx! {
        i { "data-tile": if large { "large" } else { "" }, "aria-hidden": "true", style: "--gc: {colour}" }
    }
}

/// The design's QR and close icons, as a press draws them.
pub const QR: &str = "M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM19 19h2v2h-2zM15 19h1M21 15v1";
pub const CROSS: &str = "M6 6l12 12M18 6L6 18";

/// A press's glyph, from the design's line icons.
#[component]
pub fn Glyph(d: &'static str) -> Element {
    rsx! {
        svg { "data-glyph": "", "aria-hidden": "true", view_box: "0 0 24 24",
            path { d }
        }
    }
}

/// A press on a garden's verbs: busy until the daemon answers, its refusal in the daemon's words.
#[component]
pub fn Action(label: &'static str, glyph: &'static str, look: &'static str, verb: GardenVerb) -> Element {
    let verbs = try_use_context::<Rc<dyn GardenVerbs>>();
    let mut pressing = use_signal(Pressing::default);
    let busy = *pressing.read() == Pressing::Busy;
    rsx! {
        button {
            r#type: "button",
            "data-btn": look,
            disabled: verbs.is_none() || busy,
            aria_busy: busy,
            onclick: move |_| {
                if let Some(verbs) = verbs.clone() {
                    let verb = verb.clone();
                    spawn(async move { run(verbs.act(&verb), &mut |now| pressing.set(now)).await });
                }
            },
            Glyph { d: glyph }
            "{label}"
        }
        if let Pressing::Refused(why) = &*pressing.read() {
            span { role: "alert", "data-refused": "", "{why}" }
        }
    }
}

#[component]
pub fn GardenCard(card: GardenCardView) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    let word = card.word();
    let trouble = if card.end_met.is_some() { card.trouble() } else { Vec::new() };
    let GardenCardView { garden, slot, name, goal, end_condition, end_met, roster, track, .. } = card;
    let (open, close, keep) = (garden.clone(), garden.clone(), garden.clone());
    rsx! {
        article { "data-garden-card": "{garden}",
            header {
                span { "data-gname": "",
                    Tile { slot }
                    button { r#type: "button", onclick: move |_| path.write().open(Subject::Garden(open.clone())), "{name}" }
                }
                if let Some((look, word)) = word {
                    span { "data-st": look, "{word}" }
                }
            }
            if !roster.is_empty() {
                div { "data-roster": "",
                    for session in roster {
                        Show { key: "{session}", view: View::Face(Face { session }) }
                    }
                }
            }
            if let Some((who, why)) = end_met {
                if !trouble.is_empty() {
                    div { "data-garden-actions": "",
                        for (look, word) in trouble {
                            span { key: "{look}", "data-st": look, "{word}" }
                        }
                    }
                }
                p { "data-garden-end": "",
                    if let Some(end) = end_condition {
                        "Ends when {end}. "
                    }
                    span { "{who} says: {why}" }
                }
                div { "data-garden-actions": "",
                    Action { label: "Confirm and close", glyph: "M5 12l5 5 9-10", look: "sm", verb: GardenVerb::Close(close) }
                    Action { label: "Keep it open", glyph: "M4 12a8 8 0 1 0 3-6.2M4 4v5h5", look: "ghost", verb: GardenVerb::KeepOpen(keep) }
                }
            } else if let Some(track) = track {
                p { "data-garden-meta": "", {plan_count(&track, end_condition.is_some())} }
                Track { steps: track }
            } else {
                if let Some(goal) = goal {
                    p { "data-garden-line": "", "{goal}" }
                }
                p { "data-garden-meta": "",
                    match end_condition {
                        Some(end) => rsx! { "Ends when {end}" },
                        None => rsx! { "ongoing · no end set" },
                    }
                }
            }
        }
    }
}

/// A garden's Gardens region: a card per garden made just inside it, then, on Home alone, where
/// the person makes one, New garden.
#[component]
pub fn ShowGardens(garden: GardenId) -> Element {
    let data = use_context::<Signal<Data>>();
    let data = data.read();
    let cards: Vec<_> = data.gardens_in(&garden).map(|inside| GardenCardView::of(inside, &data)).collect();
    rsx! {
        div { "data-own": "gardens",
            for card in cards {
                GardenCard { key: "{card.garden}", card }
            }
            if garden == HOME {
                NewGardenCard {}
            }
        }
    }
}

/// A plan as segments, as `07-layout-time` draws it.
#[component]
pub fn Track(steps: Vec<Step>) -> Element {
    rsx! {
        div { "data-track": "",
            for (at, step) in steps.into_iter().enumerate() {
                i {
                    key: "{at}",
                    "data-step": match step {
                        Step::Shipped => "shipped",
                        Step::Working => "working",
                        Step::Asked => "asked",
                        Step::Stalled => "stalled",
                        Step::NotYet => "",
                    },
                }
            }
        }
    }
}

/// The Garden template's Scarves region: a row per scarf, its face, its name and the count at work,
/// and under it a row per agent wearing it, which opens that agent; a code Tendy's row wears the
/// code chip and opens its board.
#[component]
pub fn ShowRoster(garden: GardenId) -> Element {
    let data = use_context::<Signal<Data>>();
    let data = data.read();
    let Some(shown) = data.garden(&garden) else { return rsx! {} };
    let scarves = data.roster_of(shown);
    let rows: Vec<_> = scarves
        .iter()
        .map(|scarf| {
            let wearers: Vec<_> = data.agents.iter().filter(|agent| agent.garden.as_ref() == Some(&garden) && agent.scarf == *scarf).collect();
            let tendy = data.code_tendies.iter().find(|tendy| tendy.garden == garden && tendy.scarf == *scarf).map(|tendy| tendy.id.clone());
            let info = data.scarves.iter().find(|info| info.id == *scarf);
            ScarfRow {
                scarf: scarf.clone(),
                name: info.map_or_else(|| scarf.to_string(), |info| info.name.clone()),
                edition: info.map_or(Edition::Grey, Edition::of),
                code: info.is_some_and(|info| info.code_only) || tendy.is_some(),
                garden_only: info.is_some_and(|info| !info.base),
                wearers: wearers
                    .iter()
                    .map(|agent| Wearer { session: agent.session.clone(), callsign: agent.callsign.clone(), state: agent.state.clone() })
                    .collect(),
                at_work: wearers.iter().filter(|agent| matches!(agent.state, WorkState::Working { .. })).count(),
                ungated: wearers.iter().any(|agent| !agent.gated),
                tendy,
            }
        })
        .collect();
    rsx! {
        div { "data-own": "roster",
            if rows.is_empty() {
                p { "data-roster-none": "", "This garden picks no scarves yet." }
            }
            for row in rows {
                ScarfRowView { key: "{row.scarf}", row }
            }
        }
    }
}

/// The helpers an agent started, which stand in its own garden: each a row of its face, callsign
/// and word, opening its board one step down the path.
#[component]
pub fn ShowHelpers(session: SessionId) -> Element {
    let data = use_context::<Signal<Data>>();
    let mut path = use_context::<Signal<BoardPath>>();
    let rows: Vec<(SessionId, String, String)> =
        data.read().helpers_of(&session).map(|agent| (agent.session.clone(), agent.callsign.clone(), tend_view::resolve(&agent.state).word)).collect();
    rsx! {
        div { "data-own": "helpers",
            for (helper, callsign, word) in rows {
                button {
                    key: "{helper}",
                    r#type: "button",
                    "data-helper": "{helper}",
                    onclick: {
                        let helper = helper.clone();
                        move |_| path.write().open(Subject::Agent(helper.clone()))
                    },
                    Show { view: View::Face(Face { session: helper.clone() }) }
                    span { "data-helper-name": "", "{callsign}" }
                    span { "data-helper-word": "", "{word}" }
                }
            }
        }
    }
}

/// One scarf on a garden's Scarves region.
#[derive(Debug, Clone, PartialEq, Eq)]
struct ScarfRow {
    scarf: ScarfId,
    name: String,
    edition: Edition,
    code: bool,
    garden_only: bool,
    wearers: Vec<Wearer>,
    at_work: usize,
    /// False unless a wearer's program has no blocking hook (F8): its own commands run unjudged.
    ungated: bool,
    /// The code Tendy wearing it here.
    tendy: Option<TendyId>,
}

#[component]
fn ScarfRowView(row: ScarfRow) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    let quiet = Resolved { dot: Dot::None, pose: Pose::Quiet, word: String::new() };
    rsx! {
        div { "data-scarf-row": "{row.scarf}",
            if !row.code {
                CardFace { callsign: "", scarf: row.name.clone(), edition: row.edition, resolved: quiet }
            }
            match row.tendy {
                Some(tendy) => rsx! {
                    button { r#type: "button", "data-scarf-name": "", onclick: move |_| path.write().open(Subject::CodeTendy(tendy.clone())), "{row.name}" }
                },
                None => rsx! { span { "data-scarf-name": "", "{row.name}" } },
            }
            if row.ungated {
                span { "data-ungated": "", "runs ungated" }
            }
            if row.code {
                span { "data-code-chip": "", "code" }
            } else if row.garden_only {
                span { "data-chip": "", "garden-only" }
            } else if row.at_work > 0 {
                span { "data-scarf-count": "", "{row.at_work} working" }
            }
            if !row.wearers.is_empty() {
                div { "data-scarf-wearers": "",
                    for wearer in row.wearers {
                        WearerRow { key: "{wearer.session}", wearer }
                    }
                }
            }
        }
    }
}

/// An agent wearing a scarf in this garden.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wearer {
    pub session: SessionId,
    pub callsign: String,
    pub state: WorkState,
}

/// The look a state's word takes: working, waiting on the person, stalled, or plain.
fn look(state: &WorkState) -> &'static str {
    match state {
        WorkState::Working { .. } => "work",
        WorkState::WaitingOnYou { .. } => "you",
        WorkState::Stalled { .. } => "stall",
        _ => "",
    }
}

/// What a conversation said last, as one line: its agent's last words, else the person's.
pub fn last_line(rows: &[RowView]) -> Option<String> {
    let agent = rows.iter().rev().find_map(|row| match row {
        RowView::Agent { markdown, .. } => Some(markdown),
        _ => None,
    });
    let person = || {
        rows.iter().rev().find_map(|row| match row {
            RowView::Person { words } => Some(words),
            _ => None,
        })
    };
    let words = agent.or_else(person)?;
    let line = words.lines().map(|line| line.trim().trim_start_matches(['#', '-', '*', '>', ' '])).rfind(|line| !line.is_empty())?;
    Some(line.replace(['*', '`'], ""))
}

/// One agent under its scarf: its face, name and state, and the last line its conversation says,
/// read again whenever its state changes. The row opens the agent.
#[component]
fn WearerRow(wearer: Wearer) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    let transcripts = try_use_context::<Rc<dyn Transcripts>>();
    let Wearer { session, callsign, state } = wearer;
    let reading = session.clone();
    // The state is read only to read the line again whenever it changes.
    let line = use_resource(use_reactive!(|state| {
        let (transcripts, session, _) = (transcripts.clone(), reading.clone(), state);
        async move {
            let rows = transcripts?.recent(&session).await.ok()?;
            last_line(&rows.iter().flat_map(rows_of).collect::<Vec<_>>())
        }
    }));
    let line = line.read().clone().flatten();
    let word = tend_view::resolve(&state).word;
    rsx! {
        button { r#type: "button", "data-wearer": "{session}",
            onclick: {
                let session = session.clone();
                move |_| path.write().open(Subject::Agent(session.clone()))
            },
            Show { view: View::Face(Face { session: session.clone() }) }
            span { "data-wearer-body": "",
                span { "data-wearer-head": "",
                    b { "{callsign}" }
                    span { "data-st": look(&state), "{word}" }
                }
                if let Some(line) = line {
                    Tip { words: line.clone(), keys: None, shows: Shows::WhenCut,
                        press: move |tipped: Vec<Attribute>| rsx! { small { "data-wearer-line": "", ..tipped, "{line}" } },
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_seven_gardens_wear_the_palette_and_every_later_one_a_hue_of_its_own_clear_of_homes_blue() {
        assert_eq!(tile_colour(3), "var(--color-station-3-mark)");
        assert_eq!(tile_colour(7), "var(--color-station-7-mark)");
        let tiles: Vec<String> = (1..=200).map(tile_colour).collect();
        let mut distinct = tiles.clone();
        distinct.sort();
        distinct.dedup();
        assert_eq!(distinct.len(), tiles.len(), "two live gardens shared a colour");
        for slot in 8..=200 {
            let off_home = (hue(slot) - HOME_HUE).abs();
            assert!(off_home.min(360.0 - off_home) >= CLEAR_OF_HOME, "slot {slot} lands on Home's blue at {}", hue(slot));
        }
    }
}
