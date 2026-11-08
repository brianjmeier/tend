//! The Settings board's sections. Each reads what it edits from the daemon through one port and
//! writes through the daemon's own verbs: a setting through the one settings write, a credential's
//! resets through `accounts.schedule`, and This Mac's updates are the app's own updater (A16), not a daemon read. No section draws a press the daemon has no verb for (KI-28).

pub mod accounts;
pub mod agents;
pub mod home;
pub mod install;
pub mod machines;
pub mod models;
pub mod new_gardens;
pub mod storage;
pub mod updates;

use std::rc::Rc;

use dioxus::prelude::*;
use tend_wire::r#gen::types::AccountsListAnswer;
use tend_wire::next::{Owners, SettingsSection as Section};

use super::conversation::composer::Call;
use super::setting::{Setting, SettingView};

/// What a section shows, as the daemon serves it.
#[derive(Debug, Clone, PartialEq)]
pub enum SectionView {
    /// Every owner's settings, drawn under its owner's name.
    Agents(Vec<SettingView>),
    /// The settings the section edits, in the order read: Secrets the secrets.
    Settings(Vec<SettingView>),
    /// The app's appearance, as its one setting.
    Appearance(Vec<SettingView>),
    /// When the person works, as its one setting.
    Hours(Vec<SettingView>),
    /// What a new garden starts from.
    NewGardens(Vec<SettingView>),
    Models(models::ModelsView),
    Accounts(AccountsListAnswer),
    /// Each machine's link, and the machines Home's `machines.linked` names with their hosts.
    Machines(Vec<machines::MachineView>, std::collections::BTreeMap<String, String>),
    Storage(storage::StorageView),
}

/// The daemon's read behind each section.
pub trait SettingsReads {
    fn section(&self, section: Section) -> Call<'_, SectionView>;
}

/// One Settings region. Home's scarves, base scarves and the phone draw what the app already holds;
/// This Mac gathers where this install lives and its storage; the rest is one read.
#[component]
pub fn SettingsSection(section: Section) -> Element {
    rsx! {
        section { "data-own": "section",
            match section {
                Section::HomeScarves => rsx! { home::HomeScarves {} },
                Section::BaseScarves => rsx! { home::BaseScarves {} },
                Section::Phone => rsx! { home::Phone {} },
                Section::Updates => rsx! { updates::Updates {} },
                Section::ThisMac => rsx! {
                    install::ThisInstall {}
                    Read { section: Section::Storage }
                },
                section => rsx! { Read { section } },
            }
        }
    }
}

/// What the daemon serves of one section.
#[component]
pub(crate) fn Read(section: Section) -> Element {
    // shortcut: until C8 names `Rc<dyn SettingsReads>` as a root context (refused until step 3 is on
    // main), a section without one says so.
    let Some(reads) = try_use_context::<Rc<dyn SettingsReads>>() else {
        return rsx! { p { "These settings are not reachable from here" } };
    };
    let asked = section.clone();
    let read = use_resource(move || {
        let (reads, asked) = (reads.clone(), asked.clone());
        async move { reads.section(asked).await }
    });
    let shown = read.read().clone();
    match shown {
        None => rsx! { p { role: "status", "Reading…" } },
        Some(Err(why)) => rsx! { home::Unread { why } },
        Some(Ok(SectionView::Agents(settings))) => match section {
            Section::Owned { owners: Owners::Scarves, .. } => rsx! { agents::ScarfTable { settings } },
            Section::Owned { owners, .. } => rsx! { agents::Owned { settings, owners: Some(owners) } },
            _ => rsx! { agents::Owned { settings, owners: None } },
        },
        Some(Ok(SectionView::Settings(settings))) if settings.is_empty() => rsx! { p { "data-none": "", "Nothing to connect yet." } },
        Some(Ok(SectionView::Settings(settings))) => rsx! {
            for s in settings {
                Setting { key: "{s.setting.id}.{s.setting.path:?}", s }
            }
        },
        Some(Ok(SectionView::Appearance(settings))) => rsx! {
            for s in settings {
                home::Appearance { key: "{s.setting.id}", s }
            }
        },
        Some(Ok(SectionView::Hours(settings))) => rsx! {
            for s in settings {
                home::Hours { key: "{s.setting.id}", s }
            }
        },
        Some(Ok(SectionView::NewGardens(settings))) => rsx! { new_gardens::NewGardens { settings } },
        Some(Ok(SectionView::Models(view))) => rsx! { models::Models { view } },
        Some(Ok(SectionView::Accounts(hosts))) => rsx! { accounts::Accounts { hosts } },
        Some(Ok(SectionView::Machines(m, linked))) => rsx! { machines::Machines { m, linked } },
        Some(Ok(SectionView::Storage(s))) => rsx! { storage::Storage { s } },
    }
}
