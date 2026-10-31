//! Home's health region: the daemon's build, each machine link, and the daemon's log groups (D7),
//! the newest first. This is where `tend diagnose` used to print; there is no command for it.
//! A refusal is told from a fault by its kind, never by its words (KI-10).

use dioxus::prelude::*;
use tend_view::At;
use tend_wire::next::LinkState;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HealthView {
    pub build: String,
    pub links: Vec<LinkRow>,
    pub groups: Vec<GroupRow>,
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
    let HealthView { build, links, mut groups } = h;
    groups.sort_by_key(|group| std::cmp::Reverse(group.last));
    rsx! {
        section { "data-health": "", aria_label: "Health",
            p { "data-build": "", "Build {build}" }
            ul { "data-links": "",
                for LinkRow { machine, state } in links {
                    li { key: "{machine}", "data-link": "{machine}", "{machine}: {link_word(&state)}" }
                }
            }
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
}
