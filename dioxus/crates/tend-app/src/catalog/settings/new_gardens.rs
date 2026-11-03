//! Settings › New gardens: the person's defaults, what New garden opens on. The scarves New garden
//! lists, the Safety setting, and a template once there are two to pick from.

use std::rc::Rc;

use dioxus::prelude::*;
use serde_json::{Value, json};
use tend_view::{Data, ScarfId, Templates};
use tend_wire::next::{NEW_SAFETY, NEW_SCARVES, NEW_TEMPLATE, SafetySetting, SettingId, TemplateId};

use crate::catalog::safety::SafetyBar;
use crate::catalog::setting::{Change, SettingView, SettingWrites, write};
use crate::catalog::settings::home::capitalized;

/// What a new garden starts from.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Starts {
    pub scarves: Vec<ScarfId>,
    pub safety: SafetySetting,
    pub template: Option<TemplateId>,
}

impl Starts {
    /// What the person's defaults hold, as `settings.list` reads them. What cannot be read starts
    /// with nothing picked and reviewing.
    pub fn of(settings: &[SettingView]) -> Starts {
        let read = |id: &tend_wire::next::SettingId| settings.iter().find(|s| s.setting.id == *id).map(|s| s.setting.value.clone());
        Starts {
            scarves: read(&NEW_SCARVES).and_then(|value| serde_json::from_value(value).ok()).unwrap_or_default(),
            safety: read(&NEW_SAFETY).and_then(|value| serde_json::from_value(value).ok()).unwrap_or_default(),
            template: read(&NEW_TEMPLATE).and_then(|value| serde_json::from_value(value).ok()),
        }
    }
}

/// The template select, listing only templates that exist, and only once there are two.
#[component]
pub fn TemplateRow(chosen: Option<TemplateId>, off: bool, on_pick: EventHandler<TemplateId>) -> Element {
    let options: Vec<TemplateId> = use_context::<Templates>().for_gardens().cloned().collect();
    if options.len() < 2 {
        return rsx! {};
    }
    let shown = chosen.filter(|chosen| options.contains(chosen)).unwrap_or_else(|| options[0].clone());
    rsx! {
        div { "data-setrow": "",
            span { "data-grow": "", "Template" }
            select { aria_label: "Template", disabled: off,
                onchange: move |event| {
                    if let Ok(template) = event.value().parse() {
                        on_pick.call(template);
                    }
                },
                for option in options {
                    option { key: "{option}", value: "{option}", selected: option == shown, "{title(&option)}" }
                }
            }
        }
    }
}

/// A template's id as words.
fn title(id: &TemplateId) -> String {
    capitalized(&id.as_str().replace('-', " "))
}

/// The scarves New garden lists, each checked when `picks` holds it.
#[component]
pub fn ScarfPicks(picks: Vec<ScarfId>, off: bool, on_change: EventHandler<Vec<ScarfId>>) -> Element {
    let data = use_context::<Signal<Data>>();
    let scarves: Vec<_> = data.read().pickable_scarves().cloned().collect();
    rsx! {
        div { "data-scarf-picks": "",
            for scarf in scarves {
                label { key: "{scarf.id}",
                    input {
                        r#type: "checkbox",
                        disabled: off,
                        checked: picks.contains(&scarf.id),
                        onchange: {
                            let (id, picks) = (scarf.id.clone(), picks.clone());
                            move |_| {
                                let mut now = picks.clone();
                                match now.iter().position(|pick| *pick == id) {
                                    Some(at) => { now.remove(at); }
                                    None => now.push(id.clone()),
                                }
                                on_change.call(now);
                            }
                        },
                    }
                    "{scarf.name}"
                }
            }
        }
    }
}

/// The region, each row writing its own setting through the one settings write.
#[component]
pub fn NewGardens(settings: Vec<SettingView>) -> Element {
    let writes = try_use_context::<Rc<dyn SettingWrites>>();
    let off = writes.is_none();
    let mut shown = use_signal(|| Starts::of(&settings));
    let mut refused = use_signal(|| None::<String>);
    let send = use_callback(move |(id, value): (SettingId, Value)| {
        let (Some(s), Some(writes)) = (settings.iter().find(|s| s.setting.id == id).cloned(), writes.clone()) else { return };
        spawn(async move {
            write(writes.as_ref(), &s.setting, value, &mut |change| {
                if let Change::Refused(why) = change {
                    refused.set(Some(why));
                }
            })
            .await;
        });
    });
    let Starts { scarves, safety, template } = shown.read().clone();
    rsx! {
        div { "data-field": "",
            span { "Scarves" }
            ScarfPicks {
                picks: scarves,
                off,
                on_change: move |picks: Vec<ScarfId>| {
                    send.call((NEW_SCARVES, json!(picks)));
                    shown.write().scarves = picks;
                },
            }
        }
        div { "data-setrow": "",
            span { "data-grow": "", "Safety" }
            SafetyBar {
                chosen: safety,
                off,
                on_pick: move |picked: SafetySetting| {
                    send.call((NEW_SAFETY, json!(picked)));
                    shown.write().safety = picked;
                },
            }
        }
        TemplateRow {
            chosen: template,
            off,
            on_pick: move |picked: TemplateId| {
                send.call((NEW_TEMPLATE, json!(picked)));
                shown.write().template = Some(picked);
            },
        }
        if let Some(why) = refused() {
            p { role: "alert", "data-refused": "", "{why}" }
        }
    }
}
