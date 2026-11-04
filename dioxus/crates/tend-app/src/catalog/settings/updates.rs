//! Settings › Updates: the app's own updater (A16) in the row `05-forms-settings` draws under This
//! Mac: its line, Install and restart once a build is staged, the running version once nothing is
//! newer. A build with no update channel says so and offers nothing.

use std::rc::Rc;

use dioxus::prelude::*;

use crate::catalog::garden_card::Glyph;

pub(crate) const DOWNLOAD: &str = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3";
pub const NO_CHANNEL: &str = "This build has no update channel.";

/// What the updater says, as its row shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdatesView {
    pub line: String,
    /// A build is staged: Install and restart is offered.
    pub ready: bool,
    /// Nothing is newer: the version this app runs.
    pub current: Option<String>,
}

/// The person's Install and restart, which the updater waits for.
pub trait UpdatePresses {
    fn install(&self);
}

/// The row, from the updater's `Signal<UpdatesView>` and its presses; without them, no channel.
#[component]
pub fn Updates() -> Element {
    let shown = try_use_context::<Signal<UpdatesView>>();
    let u = shown.map_or_else(|| UpdatesView { line: NO_CHANNEL.to_owned(), ready: false, current: None }, |shown| shown.read().clone());
    rsx! { UpdatesRow { u } }
}

/// One updater line as its row: Install and restart through the root's `UpdatePresses`.
#[component]
pub fn UpdatesRow(u: UpdatesView) -> Element {
    let presses = try_use_context::<Rc<dyn UpdatePresses>>();
    let UpdatesView { line, ready, current } = u;
    rsx! {
        div { "data-setrow": "", "data-updates": "",
            div { "data-grow": "",
                span { "Updates" }
                small { "data-update-line": "", "{line}" }
            }
            if ready {
                button {
                    r#type: "button",
                    "data-btn": "sm",
                    disabled: presses.is_none(),
                    onclick: move |_| {
                        if let Some(presses) = &presses {
                            presses.install();
                        }
                    },
                    Glyph { d: DOWNLOAD }
                    "Install and restart"
                }
            }
            if let Some(current) = current {
                span { "data-st": "ok", "{current}" }
            }
        }
    }
}
