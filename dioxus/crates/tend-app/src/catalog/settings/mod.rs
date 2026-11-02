//! The Settings board's sections. Each reads what it edits from the daemon through one port and
//! writes through the daemon's own verbs: a setting through the one settings write, a credential's
//! resets through `accounts.schedule`, an update through `updates.install` or `updates.switch`. No section draws a press the daemon has no verb for (KI-28).

pub mod accounts;
pub mod agents;
pub mod machines;
pub mod models;
pub mod storage;
pub mod updates;

use std::rc::Rc;

use dioxus::prelude::*;
use tend_wire::r#gen::types::AccountsListAnswer;
use tend_wire::next::SettingsSection as Section;

use super::conversation::composer::Call;
use super::setting::{Setting, SettingView};

/// What a section shows, as the daemon serves it.
#[derive(Debug, Clone, PartialEq)]
pub enum SectionView {
    /// Every owner's settings, drawn under its owner's name.
    Agents(Vec<SettingView>),
    /// The settings the section edits, in the order read: Secrets the secrets, Appearance the app's.
    Settings(Vec<SettingView>),
    Models(models::ModelsView),
    Accounts(AccountsListAnswer),
    /// Each machine's link, and the machines Home's `machines.linked` names with their hosts.
    Machines(Vec<machines::MachineView>, std::collections::BTreeMap<String, String>),
    Updates(updates::UpdatesView),
    Storage(storage::StorageView),
}

/// The daemon's read behind each section.
pub trait SettingsReads {
    fn section(&self, section: Section) -> Call<'_, SectionView>;
}

#[component]
pub fn SettingsSection(section: Section) -> Element {
    // shortcut: until C8 names `Rc<dyn SettingsReads>` as a root context (refused until step 3 is on
    // main), a section without one says so.
    let Some(reads) = try_use_context::<Rc<dyn SettingsReads>>() else {
        return rsx! { p { "data-own": "section", "These settings are not reachable from here" } };
    };
    let read = use_resource(move || {
        let reads = reads.clone();
        async move { reads.section(section).await }
    });
    let shown = read.read().clone();
    rsx! {
        section { "data-own": "section",
            match shown {
                None => rsx! { p { role: "status", "Reading…" } },
                Some(Err(why)) => rsx! { p { role: "alert", "{why}" } },
                Some(Ok(SectionView::Agents(settings))) => rsx! { agents::Owned { settings } },
                Some(Ok(SectionView::Settings(settings))) => rsx! {
                    for s in settings {
                        Setting { key: "{s.setting.id}.{s.setting.path:?}", s }
                    }
                },
                Some(Ok(SectionView::Models(view))) => rsx! { models::Models { view } },
                Some(Ok(SectionView::Accounts(hosts))) => rsx! { accounts::Accounts { hosts } },
                Some(Ok(SectionView::Machines(m, linked))) => rsx! { machines::Machines { m, linked } },
                Some(Ok(SectionView::Updates(u))) => rsx! { updates::Updates { u } },
                Some(Ok(SectionView::Storage(s))) => rsx! { storage::Storage { s } },
            }
        }
    }
}
