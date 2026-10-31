//! Settings › Agents: each scarf's and each tool's own settings, under its owner's name. A setting's
//! owner is the namespace its id sits in (`builder.…`, `plan.…`), which settings refuse at load
//! otherwise, so no setting names its owner apart from its id.

use dioxus::prelude::*;
use tend_view::Data;

use crate::catalog::setting::{Setting, SettingView};

/// `settings` under their owners, in the order each owner first comes, each owner named as `data`
/// names its scarf, else by its namespace.
pub fn by_owner(settings: Vec<SettingView>, data: &Data) -> Vec<(String, Vec<SettingView>)> {
    let mut owners: Vec<(String, Vec<SettingView>)> = Vec::new();
    for s in settings {
        let space = s.setting.id.as_str().split('.').next().unwrap_or_default().to_owned();
        let name = data.scarves.iter().find(|scarf| scarf.id.as_str() == space).map_or(space, |scarf| scarf.name.clone());
        match owners.iter_mut().find(|(owner, _)| *owner == name) {
            Some((_, kept)) => kept.push(s),
            None => owners.push((name, vec![s])),
        }
    }
    owners
}

#[component]
pub fn Owned(settings: Vec<SettingView>) -> Element {
    let data = use_context::<Signal<Data>>();
    let owners = by_owner(settings, &data.read());
    rsx! {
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
