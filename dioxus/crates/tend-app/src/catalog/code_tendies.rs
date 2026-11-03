//! Home's Code Tendies region: one line each, no face. A Tendy's name and state open its board; the
//! state turns amber when it needs the person, red when it has stopped or lost its machine. Code
//! Tendies aren't in "N working".

use dioxus::prelude::*;
use tend_view::{BoardPath, CodeTendy, Data, Dot, Subject, TendyId};
use tend_wire::next::TendyState;

use crate::face::dot_name;
use crate::windows::GATE;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TendyRow {
    pub tendy: TendyId,
    pub name: String,
    pub line: String,
    pub dot: Dot,
}

impl TendyRow {
    pub fn of(tendy: &CodeTendy) -> TendyRow {
        let (line, dot) = match &tendy.state {
            TendyState::Working { word } => (word.clone(), Dot::None),
            TendyState::Restarting { .. } => ("restarting".to_owned(), Dot::None),
            TendyState::Outage { cause, .. } => (cause.clone(), Dot::Stall),
            TendyState::Stopped { .. } if tendy.scarf.as_str() == GATE => ("stopped, all tools refused".to_owned(), Dot::Stall),
            TendyState::Stopped { .. } => ("stopped".to_owned(), Dot::Stall),
            TendyState::WaitingOnYou { .. } => ("waiting on you".to_owned(), Dot::You),
        };
        TendyRow { tendy: tendy.id.clone(), name: tendy.name.clone(), line, dot }
    }
}

#[component]
pub fn CodeTendies(rows: Vec<TendyRow>) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    rsx! {
        ul { "data-code-tendies": "",
            for TendyRow { tendy, name, line, dot } in rows {
                li { key: "{tendy}", "data-tendy-row": "{tendy}",
                    button { r#type: "button", onclick: move |_| path.write().open(Subject::CodeTendy(tendy.clone())),
                        b { "{name}" }
                        span { "data-state-line": "", "data-tone": dot_name(dot), " · {line}" }
                    }
                }
            }
        }
    }
}

/// Home's Code Tendies region: a row per code Tendy.
#[component]
pub fn ShowCodeTendies() -> Element {
    let data = use_context::<Signal<Data>>();
    let rows = data.read().code_tendies.iter().map(TendyRow::of).collect();
    rsx! {
        div { "data-own": "codeTendies", CodeTendies { rows } }
    }
}
