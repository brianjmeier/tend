//! Home's code Tendies card: each Tendy's name opens its board, its state in one line, and a dot
//! when it needs the person (amber) or has stopped or lost its machine (red).

use std::sync::Arc;
use std::time::Duration;

use dioxus::prelude::*;
use tend_view::{At, BoardPath, CodeTendy, Data, Dot, Subject, TendyId};
use tend_wire::next::TendyState;
use tend_world::Clock;

use crate::face::dot_name;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TendyRow {
    pub tendy: TendyId,
    pub name: String,
    pub line: String,
    pub dot: Dot,
}

impl TendyRow {
    /// The row for `tendy`, its times read against `now`.
    pub fn of(tendy: &CodeTendy, now: At) -> TendyRow {
        let since = |at: At| span(Duration::try_from(now.duration_since(at)).unwrap_or_default());
        // shortcut: these words copy tend-view's private `fill::state`, until A2 exports them.
        let (line, dot) = match &tendy.state {
            TendyState::Working { word } => (word.clone(), Dot::None),
            TendyState::Restarting { since: at } => (format!("restarting for {}", since(*at)), Dot::None),
            TendyState::Outage { cause, since: at, .. } => (format!("{cause} for {}", since(*at)), Dot::Stall),
            TendyState::Stopped { since: at } => (format!("stopped for {}", since(*at)), Dot::Stall),
            TendyState::WaitingOnYou { .. } => ("waiting on you".to_owned(), Dot::You),
        };
        TendyRow { tendy: tendy.id.clone(), name: tendy.name.clone(), line, dot }
    }
}

pub(crate) fn span(time: Duration) -> String {
    let minutes = time.as_secs() / 60;
    if minutes < 60 { format!("{minutes} min") } else { format!("{} h", minutes / 60) }
}

#[component]
pub fn CodeTendies(rows: Vec<TendyRow>) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    rsx! {
        ul { "data-code-tendies": "",
            for TendyRow { tendy, name, line, dot } in rows {
                li { key: "{tendy}", "data-tendy-row": "{tendy}",
                    button { r#type: "button", onclick: move |_| path.write().open(Subject::CodeTendy(tendy.clone())), "{name}" }
                    if dot != Dot::None {
                        span { "data-state-dot": dot_name(dot), aria_hidden: "true" }
                    }
                    span { "data-state-line": "", "{line}" }
                }
            }
        }
    }
}

/// Home's code Tendies region: a row per code Tendy, its times read against the wall clock.
#[component]
pub fn ShowCodeTendies() -> Element {
    let data = use_context::<Signal<Data>>();
    let now = use_context::<Arc<dyn Clock>>().wall();
    let rows = data.read().code_tendies.iter().map(|tendy| TendyRow::of(tendy, now)).collect();
    rsx! {
        div { "data-own": "codeTendies", CodeTendies { rows } }
    }
}
