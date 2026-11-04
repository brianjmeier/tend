//! Settings' regions that show what the app already holds, and the two fields the board draws in
//! their own shape: Home's scarves, base scarves, the phone, your hours and This Mac's appearance.

use std::rc::Rc;

use dioxus::prelude::*;
use serde_json::{Value, json};
use tend_view::{BoardPath, Data, Dot, Pose, Resolved, Subject};
use tend_wire::next::SettingsSection as Section;

use super::Read;
use crate::catalog::code_tendy::stands;
use crate::catalog::garden_card::Glyph;
use crate::catalog::home_foot::FootReads;
use crate::catalog::setting::{SettingView, SettingWrites, Writing, write};
use crate::face::{Edition, Face};
use crate::pairing::{PairDialog, PhoneDoor};

/// Each code Tendy standing in Home: what it is, how it stands, and the way to its board.
#[component]
pub fn HomeScarves() -> Element {
    let data = use_context::<Signal<Data>>();
    let mut path = use_context::<Signal<BoardPath>>();
    let data = data.read();
    let rows: Vec<_> = data
        .home_code_tendies()
        .map(|tendy| {
            let (resolved, tone) = stands(&tendy.state, tendy.scarf.as_str(), data.tendy_word(&tendy.id));
            (tendy.id.clone(), tendy.name.clone(), resolved.word, crate::catalog::code_tendy::st_name(tone))
        })
        .collect();
    rsx! {
        if rows.is_empty() {
            p { "data-none": "", "No code Tendies running." }
        }
        for (id, name, word, st) in rows {
            button { key: "{id}", r#type: "button", "data-setrow": "", onclick: move |_| path.write().open(Subject::CodeTendy(id.clone())),
                b { "data-grow": "", "{name}" }
                span { "data-code-chip": "", "code" }
                span { "data-st": st, "{word}" }
            }
        }
    }
}

/// The scarves every garden can pick, each with its face, and each scarf's own settings folded below.
#[component]
pub fn BaseScarves() -> Element {
    let data = use_context::<Signal<Data>>();
    let cards: Vec<_> = data.read().base_scarves().cloned().collect();
    let quiet = || Resolved { dot: Dot::None, pose: Pose::Quiet, word: String::new() };
    rsx! {
        div { "data-base-scarves": "",
            for scarf in cards {
                div { key: "{scarf.id}", "data-base-scarf": "",
                    Face { callsign: scarf.name.clone(), scarf: scarf.name.clone(), edition: Edition::of(&scarf), resolved: quiet() }
                    b { "{scarf.name}" }
                }
            }
        }
        details { "data-fold": "",
            summary { "Each scarf's own settings" }
            Read { section: Section::Agents }
        }
    }
}

/// Each paired phone, as Home's foot reads them, and the press that pairs another: where the home
/// offers a door, the dialog over it.
#[component]
pub fn Phone() -> Element {
    let reads = try_use_context::<Rc<dyn FootReads>>();
    let door = try_use_context::<Rc<dyn PhoneDoor>>();
    let mut pairing = use_signal(|| false);
    let foot = use_resource(move || {
        let reads = reads.clone();
        // Read again each time the dialog closes, on a phone it may have paired.
        let open = pairing();
        async move {
            match reads.filter(|_| !open) {
                Some(reads) => reads.foot().await.ok(),
                None => None,
            }
        }
    });
    let phones = foot.read().clone().flatten().map_or_else(Vec::new, |foot| foot.phones);
    rsx! {
        if phones.is_empty() {
            p { "data-none": "", "No phone paired." }
        }
        for phone in phones {
            div { key: "{phone.id}", "data-setrow": "",
                Glyph { d: "M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM12 18h.01" }
                b { "data-grow": "", "{phone.name}" }
                span { "data-st": "ok", "paired" }
            }
        }
        if door.is_some() {
            div { "data-setrow-acts": "",
                button { r#type: "button", "data-btn": "quiet", "data-pair-another": "", onclick: move |_| pairing.set(true),
                    Glyph { d: "M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM19 19h2v2h-2zM15 19h1M21 15v1" }
                    "Pair another phone"
                }
            }
            if pairing() {
                PairDialog { on_close: move |()| pairing.set(false) }
            }
        }
    }
}

/// A section the daemon will not read, in its own words. Updates sit in a row like its neighbours.
#[component]
pub fn Unread(section: Section, why: String) -> Element {
    match section {
        Section::Updates => rsx! {
            div { "data-setrow": "",
                div { "data-grow": "", span { "Updates" } small { "{why}" } }
            }
        },
        _ => rsx! { p { role: "alert", "{why}" } },
    }
}

fn write_it(writes: Option<Rc<dyn SettingWrites>>, mut state: Signal<Writing>, s: &SettingView, value: Value) {
    if let Some(writes) = writes {
        let setting = s.setting.clone();
        spawn(async move { write(writes.as_ref(), &setting, value, &mut |change| state.write().apply(change)).await });
    }
}

/// The app's appearance as the board draws it: one press per mode, the chosen one held down.
#[component]
pub fn Appearance(s: SettingView) -> Element {
    let writes = try_use_context::<Rc<dyn SettingWrites>>();
    let state = use_signal(|| Writing::of(&s));
    let Writing { shown, refused, .. } = state.read().clone();
    let options = match &s.setting.control {
        tend_wire::next::Control::Select { options } => options.clone(),
        _ => Vec::new(),
    };
    rsx! {
        div { "data-setrow": "",
            span { "data-grow": "", "{s.setting.label}" }
            div { "data-statebar": "", role: "group", aria_label: "{s.setting.label}",
                for option in options {
                    {
                        let pressed = shown.as_str() == Some(option.as_str());
                        let (writes, s, value) = (writes.clone(), s.clone(), Value::String(option.clone()));
                        rsx! {
                            button { key: "{option}", r#type: "button", aria_pressed: pressed, disabled: writes.is_none(),
                                onclick: move |_| write_it(writes.clone(), state, &s, value.clone()),
                                "{capitalized(&option)}"
                            }
                        }
                    }
                }
            }
        }
        if let Some(why) = refused {
            p { role: "alert", "data-refused": "", "{why}" }
        }
    }
}

fn capitalized(word: &str) -> String {
    let mut chars = word.chars();
    chars.next().map_or_else(String::new, |first| first.to_uppercase().chain(chars).collect())
}

/// When the person works, in whole hours as `hours.week` holds them: from one hour to another.
#[component]
pub fn Hours(s: SettingView) -> Element {
    let writes = try_use_context::<Rc<dyn SettingWrites>>();
    let state = use_signal(|| Writing::of(&s));
    let Writing { shown, refused, .. } = state.read().clone();
    let hour = |of: &str| shown.get(of).and_then(Value::as_u64).unwrap_or_default();
    let (start, end) = (hour("start"), hour("end"));
    let off = writes.is_none();
    let (writes_end, s_end) = (writes.clone(), s.clone());
    rsx! {
        div { "data-setrow": "",
            span { "data-grow": "", "Every day" }
            select { aria_label: "From", disabled: off,
                onchange: move |event| {
                    if let Ok(from) = event.value().parse::<u64>() {
                        write_it(writes.clone(), state, &s, json!({ "start": from, "end": end }));
                    }
                },
                HourOptions { chosen: start }
            }
            span { "–" }
            select { aria_label: "To", disabled: off,
                onchange: move |event| {
                    if let Ok(to) = event.value().parse::<u64>() {
                        write_it(writes_end.clone(), state, &s_end, json!({ "start": start, "end": to }));
                    }
                },
                HourOptions { chosen: end }
            }
        }
        if let Some(why) = refused {
            p { role: "alert", "data-refused": "", "{why}" }
        }
    }
}

#[component]
fn HourOptions(chosen: u64) -> Element {
    rsx! {
        for hour in 0..=24_u64 {
            option { key: "{hour}", value: "{hour}", selected: hour == chosen, "{hour:02}:00" }
        }
    }
}
