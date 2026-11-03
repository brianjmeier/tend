//! Settings' health region: the daemon's build and each machine link; and the daemon's log groups
//! (D7), the newest first, which Upkeep's board shows. These are where `tend diagnose` used to print;
//! there is no command for it.
//! A refusal is told from a fault by its kind, never by its words (KI-10). While Home's
//! automations are off, it lists each thing they hold.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::At;
use tend_wire::next::LinkState;

use super::conversation::composer::Call;

/// The daemon's reads behind the region: `health.view` and `automations.held`.
pub trait HealthReads {
    fn health(&self) -> Call<'_, HealthView>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HealthView {
    pub build: String,
    pub links: Vec<LinkRow>,
    pub groups: Vec<GroupRow>,
    /// Each thing held while Home's automations are off, in words.
    pub held: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkRow {
    pub machine: String,
    pub state: LinkState,
}

/// One log group: one kind, reason and subject, how often and when, and its last words.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GroupRow {
    pub kind: GroupKind,
    pub reason: String,
    pub subject: String,
    pub count: u32,
    pub first: At,
    pub last: At,
    pub words: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GroupKind {
    Fault,
    Refused,
    Stall,
    Busy,
    Warning,
}

impl GroupKind {
    fn word(self) -> &'static str {
        match self {
            GroupKind::Fault => "fault",
            GroupKind::Refused => "refused",
            GroupKind::Stall => "stall",
            GroupKind::Busy => "busy",
            GroupKind::Warning => "warning",
        }
    }
}

fn link_word(state: &LinkState) -> String {
    match state {
        LinkState::Connected => "connected".to_owned(),
        LinkState::Slow => "slow".to_owned(),
        LinkState::DevboxBusy => "devbox busy".to_owned(),
        LinkState::SignedOut => "signed out".to_owned(),
        LinkState::Updating => "updating".to_owned(),
        LinkState::Down { since } => format!("down since {since}"),
    }
}

fn times(count: u32) -> String {
    if count == 1 { "once".to_owned() } else { format!("{count} times") }
}

#[component]
pub fn Health(h: HealthView) -> Element {
    let HealthView { build, links, held, .. } = h;
    rsx! {
        section { "data-health": "", aria_label: "Health",
            p { "data-build": "", "Build {build}" }
            ul { "data-links": "",
                for LinkRow { machine, state } in links {
                    li { key: "{machine}", "data-link": "{machine}", "{machine}: {link_word(&state)}" }
                }
            }
            if !held.is_empty() {
                section { "data-held": "", aria_label: "Held",
                    h3 { "Automations are off" }
                    p { "Turn them on in Settings and these go:" }
                    ul {
                        for what in held {
                            li { "{what}" }
                        }
                    }
                }
            }
        }
    }
}

/// What the daemon logged since it started, the newest first: on Upkeep's board, with its log groups.
#[component]
pub fn HealthLog(mut groups: Vec<GroupRow>) -> Element {
    groups.sort_by_key(|group| std::cmp::Reverse(group.last));
    rsx! {
        if groups.is_empty() {
            p { "data-groups": "", "Nothing logged since the daemon started" }
        } else {
            ul { "data-groups": "",
                for group in groups {
                    li { "data-group": group.kind.word(),
                        span { "{group.kind.word()}: {group.subject}, {group.reason}" }
                        span { " · {times(group.count)}, last " }
                        time { datetime: "{group.last}", "{group.last}" }
                        p { "{group.words}" }
                    }
                }
            }
        }
    }
}

/// `HealthLog` as the daemon serves it, read when the region opens.
#[component]
pub fn ShowHealthLog() -> Element {
    let Some(reads) = try_use_context::<Rc<dyn HealthReads>>() else { return rsx! {} };
    let read = use_resource(move || {
        let reads = reads.clone();
        async move { reads.health().await }
    });
    let groups = read.read().clone().and_then(Result::ok).map_or_else(Vec::new, |h| h.groups);
    rsx! {
        if !groups.is_empty() {
            HealthLog { groups }
        }
    }
}

/// Home's health region as the daemon serves it, read when the region opens.
/// shortcut: read once per opening, until health reaches the app as a stream.
#[component]
pub fn ShowHealth() -> Element {
    let Some(reads) = try_use_context::<Rc<dyn HealthReads>>() else {
        return rsx! { p { "data-own": "health", "Health is not reachable from here" } };
    };
    let read = use_resource(move || {
        let reads = reads.clone();
        async move { reads.health().await }
    });
    let shown = read.read().clone();
    rsx! {
        div { "data-own": "health",
            match shown {
                None => rsx! { p { role: "status", "Reading…" } },
                Some(Err(why)) => rsx! { p { role: "alert", "{why}" } },
                Some(Ok(h)) => rsx! { Health { h } },
            }
        }
    }
}
