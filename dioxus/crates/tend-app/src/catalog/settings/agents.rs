//! The settings scarves and tools own, under their owner's name. A setting's owner is the namespace
//! its id sits in (`builder.…`, `plan.…`), which settings refuse at load otherwise, so no setting
//! names its owner apart from its id. A region shows the owners its template names: some by name,
//! each scarf as a table row, or the rest.

use dioxus::prelude::*;
use tend_view::{Data, Dot, Pose, Resolved, Subject};
use tend_wire::next::{NEW_SAFETY, NEW_SCARVES, NEW_TEMPLATE, Owners, SettingsSection, Source};

use crate::catalog::setting::{Setting, SettingView};
use crate::face::{Edition, Face};

/// The namespace `s`'s id sits in.
pub fn namespace(s: &SettingView) -> &str {
    s.setting.id.as_str().split('.').next().unwrap_or_default()
}

/// The namespaces the regions of a board name by name, which no `Rest` region shows again.
pub fn named_on(template: &tend_wire::next::Template) -> Vec<String> {
    template
        .regions
        .iter()
        .filter_map(|region| match &region.source {
            Source::Section(SettingsSection::Owned { owners: Owners::Named(names), .. }) => Some(names.clone()),
            _ => None,
        })
        .flatten()
        .collect()
}

/// Which of `settings` a region of `owners` shows, `named` being the namespaces other regions name.
/// A scarf's fence is the Models table's and a new garden's defaults are New gardens', so neither
/// shows here.
pub fn owned_by(settings: Vec<SettingView>, owners: &Owners, named: &[String], data: &Data) -> Vec<SettingView> {
    let new_garden = [NEW_SCARVES, NEW_SAFETY, NEW_TEMPLATE];
    let scarf = |space: &str| data.scarves.iter().any(|info| info.id.as_str() == space);
    settings
        .into_iter()
        .filter(|s| namespace(s) != "fence" && !new_garden.contains(&s.setting.id))
        .filter(|s| match owners {
            Owners::Named(names) => names.iter().any(|name| name == namespace(s)),
            Owners::Scarves => scarf(namespace(s)),
            Owners::Rest => !scarf(namespace(s)) && !named.iter().any(|name| name == namespace(s)),
        })
        .collect()
}

/// `settings` under their owners, in the order each owner first comes, each owner named as `data`
/// names its scarf, else by its namespace.
pub fn by_owner(settings: Vec<SettingView>, data: &Data) -> Vec<(String, Vec<SettingView>)> {
    let mut owners: Vec<(String, Vec<SettingView>)> = Vec::new();
    for s in settings {
        let space = namespace(&s).to_owned();
        let name = data.scarves.iter().find(|scarf| scarf.id.as_str() == space).map_or(space, |scarf| scarf.name.clone());
        match owners.iter_mut().find(|(owner, _)| *owner == name) {
            Some((_, kept)) => kept.push(s),
            None => owners.push((name, vec![s])),
        }
    }
    owners
}

/// The settings `owners` own, or with none named every owner's, each owner's under its name.
#[component]
pub fn Owned(settings: Vec<SettingView>, owners: Option<Owners>) -> Element {
    let data = use_context::<Signal<Data>>();
    let named = match owners {
        Some(Owners::Rest) => named_on(crate::board::use_templates().for_subject(&Subject::Settings)),
        _ => Vec::new(),
    };
    let shown = match &owners {
        Some(owners) => owned_by(settings, owners, &named, &data.read()),
        None => settings,
    };
    let owners = by_owner(shown, &data.read());
    rsx! {
        if owners.is_empty() {
            p { "data-none": "", "Nothing to set here yet." }
        }
        for (owner, settings) in owners {
            div { key: "{owner}", "data-owner": "{owner}",
                h3 { "{owner}" }
                for s in settings {
                    Setting { key: "{s.setting.id}.{s.setting.path:?}", s }
                }
            }
        }
    }
}

/// Each scarf's own settings: a row per scarf with settings, its face and name, then its fields.
#[component]
pub fn ScarfTable(settings: Vec<SettingView>) -> Element {
    let data = use_context::<Signal<Data>>();
    let data = data.read();
    let quiet = || Resolved { dot: Dot::None, pose: Pose::Quiet, word: String::new() };
    let rows: Vec<_> = data
        .scarves
        .iter()
        .map(|info| (info.clone(), settings.iter().filter(|s| namespace(s) == info.id.as_str()).cloned().collect::<Vec<_>>()))
        .filter(|(_, settings)| !settings.is_empty())
        .collect();
    rsx! {
        if rows.is_empty() {
            p { "data-none": "", "No scarf has settings of its own." }
        } else {
            table { "data-settings-table": "scarves",
                thead {
                    tr {
                        th { "Scarf" }
                        th { "Its settings" }
                    }
                }
                tbody {
                    for (info, settings) in rows {
                        tr { key: "{info.id}", "data-scarf-settings": "{info.id}",
                            td { "data-cell-name": "",
                                Face { callsign: info.name.clone(), scarf: info.name.clone(), edition: Edition::of(&info), resolved: quiet() }
                                b { "{info.name}" }
                            }
                            td { "data-cell-fields": "",
                                for s in settings {
                                    Setting { key: "{s.setting.id}.{s.setting.path:?}", s }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
