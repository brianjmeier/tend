//! The Gardens region's dashed card: New garden and its dialog, and each garden Tendy suggests,
//! waiting for "Create it" or "Not now". Only the person starts a garden.

use std::collections::BTreeMap;
use std::rc::Rc;

use dioxus::prelude::*;
use serde_json::Value;
use tend_view::{Data, ScarfId};
use tend_wire::next::{
    GARDEN_TEMPLATE, Garden, GardenId, GardenSafety, GardenStart, GardenSuggestion, HOME, NewGarden, SafetySetting, SettingId, SettingsSection,
};

use super::conversation::composer::Call;
use super::garden_card::{Action, Glyph, Tile};
use super::press::{Pressing, run};
use super::safety::SafetyBar;
use super::settings::new_gardens::{ScarfPicks, Starts, TemplateRow};
use super::settings::{SectionView, SettingsReads};
use crate::kit::modal::{Closes, Modal, use_opener};

/// What the person can say about a garden that is there or suggested.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GardenVerb {
    Close(GardenId),
    Delete(GardenId),
    KeepOpen(GardenId),
    Accept(GardenId),
    Dismiss(GardenId),
}

/// The daemon's verbs on a garden, each on the person's credential.
pub trait GardenVerbs {
    fn create<'a>(&'a self, start: &'a GardenStart) -> Call<'a, ()>;
    fn act<'a>(&'a self, verb: &'a GardenVerb) -> Call<'a, ()>;
    /// Chooses `value` at `path` inside setting `id`, for `garden` alone.
    fn set<'a>(&'a self, garden: &'a GardenId, id: &'a SettingId, path: &'a [String], value: &'a Value) -> Call<'a, ()>;
    /// Switches a garden's Safety setting, carrying the gardens inside it the person was shown.
    fn switch_safety<'a>(&'a self, switch: &'a GardenSafety) -> Call<'a, ()>;
}

#[component]
pub fn NewGardenCard() -> Element {
    let data = use_context::<Signal<Data>>();
    let reads = try_use_context::<Rc<dyn SettingsReads>>();
    let mut opened = use_signal(|| None::<Starts>);
    let opener = use_opener();
    let suggestions = data.read().suggestions.clone();
    let open = move |_| {
        let reads = reads.clone();
        spawn(async move {
            opener.focus().await;
            opened.set(Some(starts(reads, &data).await));
        });
    };
    rsx! {
        div { "data-garden-new": "",
            div { "data-garden-actions": "",
                button { r#type: "button", "data-btn": "quiet", onmounted: opener.mounted(), onclick: open,
                    Glyph { d: "M5 12h14M12 5v14" }
                    "New garden"
                }
            }
            for suggestion in suggestions {
                Suggested { key: "{suggestion.garden}", suggestion }
            }
            Modal {
                open: opened.read().is_some(),
                title: "New garden",
                says: None,
                look: "dialog",
                closes: Closes::Anywhere,
                on_close: move |()| opened.set(None),
                if let Some(starts) = opened() {
                    NewGardenDialog { starts, on_close: move |()| opened.set(None) }
                }
            }
        }
    }
}

/// What "Create it" would make beyond its goal: the scarves it picks and who holds its roles, by name.
fn picks_words(new: &NewGarden, data: &Data) -> String {
    let named = |id: &ScarfId| data.scarves.iter().find(|scarf| scarf.id == *id).map_or_else(|| id.to_string(), |scarf| scarf.name.clone());
    let scarves = new.scarves.iter().map(named).collect::<Vec<_>>().join(", ");
    let scarves = if scarves.is_empty() { "No scarves".to_owned() } else { format!("Scarves {scarves}") };
    std::iter::once(scarves).chain(new.roles.iter().map(|(role, scarf)| format!("{role} wears {}", named(scarf)))).collect::<Vec<_>>().join(" · ")
}

/// A garden Tendy suggests: the whole of what "Create it" would make, and why, with the two answers
/// only the person can give.
#[component]
fn Suggested(suggestion: GardenSuggestion) -> Element {
    let data = use_context::<Signal<Data>>();
    let new = &suggestion.new;
    let goal = new.goal.trim_end_matches('.');
    let ends = new.end_condition.as_ref().map_or_else(|| "Ongoing, no end set.".to_owned(), |end| format!("Ends when {end}."));
    let picks = picks_words(new, &data.read());
    rsx! {
        p { "data-garden-line": "", "Tendy suggests \"{new.name}\": {suggestion.why}" }
        p { "data-garden-end": "", "{goal}. {ends}" }
        p { "data-garden-meta": "", "{picks}" }
        div { "data-garden-actions": "",
            Action { label: "Create it", glyph: "M5 12l5 5 9-10", look: "sm", verb: GardenVerb::Accept(suggestion.garden.clone()) }
            Action { label: "Not now", glyph: "M6 6l12 12M18 6L6 18", look: "ghost", verb: GardenVerb::Dismiss(suggestion.garden.clone()) }
        }
    }
}

/// What the dialog opens on: the person's defaults, read before it opens, so its form is there for
/// the focus. Read or not, it opens, and what was not read starts with nothing picked and reviewing.
/// Inside Home on Yolo it starts on Yolo, as a garden made inside a Yolo garden does; the person may
/// still pick Reviewing.
async fn starts(reads: Option<Rc<dyn SettingsReads>>, data: &Signal<Data>) -> Starts {
    let read = match reads {
        Some(reads) => reads.section(SettingsSection::NewGardens).await,
        None => Err("no daemon".to_owned()),
    };
    let mut starts = match read {
        Ok(SectionView::NewGardens(settings)) => Starts::of(&settings),
        _ => Starts::default(),
    };
    if data.peek().garden(&HOME).is_some_and(|home| home.safety == SafetySetting::Yolo) {
        starts.safety = SafetySetting::Yolo;
    }
    starts
}

/// Its form: a name, what it is for, when it ends, and what the person's defaults start it from:
/// the scarves it picks, Safety, and a template once there are two. A refusal keeps what was typed.
#[component]
fn NewGardenDialog(starts: Starts, on_close: EventHandler<()>) -> Element {
    let verbs = try_use_context::<Rc<dyn GardenVerbs>>();
    let mut name = use_signal(String::new);
    let mut goal = use_signal(String::new);
    let mut ends = use_signal(String::new);
    let mut picks = use_signal(|| starts.scarves.clone());
    let mut safety = use_signal(|| starts.safety);
    let mut template = use_signal(|| starts.template.clone());
    let mut pressing = use_signal(Pressing::default);
    let next = Garden::next_slot(&use_context::<Signal<Data>>().read().gardens);
    let slot = name.read().trim().parse::<GardenId>().ok().map(|_| next);
    let busy = *pressing.read() == Pressing::Busy;
    let empty = name.read().trim().is_empty();
    let can_create = verbs.is_some();
    let on_create = move |event: FormEvent| {
        event.prevent_default();
        let Some(verbs) = verbs.clone() else { return };
        let end = ends.read().trim().to_owned();
        let new = NewGarden {
            name: name.read().trim().to_owned(),
            goal: goal.read().trim().to_owned(),
            end_condition: (!end.is_empty()).then_some(end),
            scarves: picks.read().clone(),
            roles: BTreeMap::new(),
        };
        spawn(async move {
            let start = GardenStart { new, safety: *safety.peek(), template: template.peek().clone().unwrap_or(GARDEN_TEMPLATE) };
            run(verbs.create(&start), &mut |now| pressing.set(now)).await;
            if *pressing.peek() == Pressing::Ready {
                on_close.call(());
            }
        });
    };
    rsx! {
        form { onsubmit: on_create,
                label { "data-field": "",
                    "Name"
                    input { "data-input": "", value: "{name}", oninput: move |event| name.set(event.value()) }
                }
                label { "data-field": "",
                    "Goal"
                    input { "data-input": "", placeholder: "Leave empty if it needs none", value: "{goal}", oninput: move |event| goal.set(event.value()) }
                }
                label { "data-field": "",
                    "Ends when"
                    input { "data-input": "", placeholder: "Leave empty for an ongoing garden", value: "{ends}", oninput: move |event| ends.set(event.value()) }
                }
                fieldset { "data-field": "",
                    legend { "Scarves" }
                    ScarfPicks { picks: picks.read().clone(), off: false, on_change: move |now| picks.set(now) }
                }
                div { "data-setrow": "",
                    span { "data-grow": "", "Safety" }
                    SafetyBar { chosen: safety(), off: false, on_pick: move |picked| safety.set(picked) }
                }
                TemplateRow { chosen: template.read().clone(), off: false, on_pick: move |picked| template.set(Some(picked)) }
                if let Some(slot) = slot {
                    div { "data-garden-colour": "",
                        "Colour"
                        Tile { slot, large: true }
                    }
                }
                if let Pressing::Refused(why) = &*pressing.read() {
                    p { role: "alert", "data-refused": "", "{why}" }
                }
                div { "data-dialog-acts": "",
                    button { r#type: "button", "data-btn": "quiet", onclick: move |_| on_close.call(()),
                        Glyph { d: "M6 6l12 12M18 6L6 18" }
                        "Cancel"
                    }
                    button { r#type: "submit", "data-btn": "", disabled: empty || busy || !can_create, aria_busy: busy,
                        Glyph { d: "M5 12h14M12 5v14" }
                        "Create garden"
                    }
                }
            }
    }
}
