//! A garden's plan and notes on its board. The plan is whatever its rules draw; its settings write to
//! this garden, and its presses run in it.

use std::rc::Rc;

use dioxus::prelude::*;
use jiff::tz::TimeZone;
use serde_json::Value;
use tend_view::{Data, GardenId};
use tend_wire::next::{GardenNote, NoteKind, SettingId, View};

use super::Show;
use super::conversation::composer::Call;
use super::grid::Grid;
use super::new_garden::GardenVerbs;
use super::setting::SettingWrites;
use super::standup::TendyByline;

/// The one settings write, aimed at a garden.
struct InGarden {
    garden: GardenId,
    verbs: Option<Rc<dyn GardenVerbs>>,
}

impl SettingWrites for InGarden {
    fn write<'a>(&'a self, id: &'a SettingId, path: &'a [String], value: &'a Value) -> Call<'a, ()> {
        match &self.verbs {
            Some(verbs) => verbs.set(&self.garden, id, path, value),
            None => Box::pin(async { Err("The daemon is not connected.".to_owned()) }),
        }
    }
}

#[component]
pub fn ShowPlan(garden: GardenId) -> Element {
    let data = use_context::<Signal<Data>>();
    let verbs = try_use_context::<Rc<dyn GardenVerbs>>();
    let at = garden.clone();
    use_context_provider(move || Rc::new(InGarden { garden: at, verbs }) as Rc<dyn SettingWrites>);
    let Some(plan) = data.read().garden(&garden).and_then(|shown| shown.plan.clone()) else { return rsx! {} };
    rsx! {
        div { "data-own": "plan",
            match plan.view {
                View::Grid(grid) => rsx! { div { "data-view": "grid", Grid { grid, corner: plan.corner } } },
                view => rsx! { Show { view } },
            }
        }
    }
}

#[component]
pub fn ShowNotes(garden: GardenId) -> Element {
    let data = use_context::<Signal<Data>>();
    let notes = data.read().garden(&garden).map_or_else(Vec::new, |shown| shown.notes.clone());
    rsx! {
        div { "data-own": "notes",
            for (at, note) in notes.into_iter().rev().enumerate() {
                NoteCard { key: "{at}", note }
            }
        }
    }
}

#[component]
fn NoteCard(note: GardenNote) -> Element {
    let zone = use_context::<TimeZone>();
    let time = note.at.to_zoned(zone).strftime("%H:%M").to_string();
    match note.kind {
        NoteKind::SteppedIn => rsx! {
            article { "data-garden-note": "tendy",
                TendyByline { words: "Tendy stepped in · {time}" }
                p { "{note.text}" }
            }
        },
        NoteKind::RefusedBy(by) => rsx! {
            article { "data-garden-note": "refused",
                div { "data-note-head": "", "Refused by {by} · {time}" }
                p { "{note.text}" }
            }
        },
    }
}
