//! Home's Code Tendies region: one line each, no face. A Tendy's name and state open its board; a
//! garden's own code Tendy goes by the garden it tends, its rules beside it. The line is the word it
//! draws of how it stands, amber when it needs the person, red when it has
//! stopped or lost its machine, with no ask needed. Code Tendies aren't in "N working".

use dioxus::prelude::*;
use tend_view::{BoardPath, CodeTendy, Data, Subject, TendyId, Tone, Word};
use tend_wire::next::{HOME, TendyState};

use super::code_tendy::stands;
use crate::windows::GATE;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TendyRow {
    pub tendy: TendyId,
    pub name: String,
    /// The rules a garden's own code Tendy wears, beside the garden it goes by.
    pub rules: Option<String>,
    pub line: String,
    pub tone: Tone,
}

/// A tone as the sheets select it.
pub(crate) fn tone_name(tone: Tone) -> &'static str {
    match tone {
        Tone::Calm => "none",
        Tone::Amber => "you",
        Tone::Red => "stall",
    }
}

impl TendyRow {
    /// `tendy`'s row, saying `word` while its health lets it.
    pub fn of(tendy: &CodeTendy, word: Option<&Word>) -> TendyRow {
        let (resolved, tone) = stands(&tendy.state, tendy.scarf.as_str(), word);
        let line = match &tendy.state {
            TendyState::Stopped { .. } if tendy.scarf.as_str() == GATE => "stopped, all tools refused".to_owned(),
            _ => resolved.word,
        };
        TendyRow { tendy: tendy.id.clone(), name: tendy.name.clone(), rules: None, line, tone }
    }

    /// `tendy`'s row on Home, as `data` says it: one standing in a garden but Home goes by that
    /// garden, the scarf of its rules beside it.
    pub fn on_home(tendy: &CodeTendy, data: &Data) -> TendyRow {
        let row = TendyRow::of(tendy, data.tendy_says(tendy).as_ref());
        let Some(garden) = data.garden(&tendy.garden).filter(|garden| garden.id != HOME) else { return row };
        let rules = data.scarves.iter().find(|scarf| scarf.id == tendy.scarf).map_or_else(|| tendy.scarf.to_string(), |scarf| scarf.name.clone());
        TendyRow { name: garden.name.clone(), rules: Some(rules), ..row }
    }
}

#[component]
pub fn CodeTendies(rows: Vec<TendyRow>) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    rsx! {
        ul { "data-code-tendies": "",
            for TendyRow { tendy, name, rules, line, tone } in rows {
                li { key: "{tendy}", "data-tendy-row": "{tendy}",
                    button { r#type: "button", onclick: move |_| path.write().open(Subject::CodeTendy(tendy.clone())),
                        b { "{name}" }
                        if let Some(rules) = rules {
                            span { "data-rules": "", " {rules}" }
                        }
                        span { "data-state-line": "", "data-tone": tone_name(tone),
                            span { "data-state-sep": "", " · " }
                            span { "{line}" }
                        }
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
    let data = data.read();
    let mut tendies: Vec<&CodeTendy> = data.code_tendies.iter().collect();
    tendies.sort_by_key(|tendy| tendy.garden != HOME);
    let rows = tendies.into_iter().map(|tendy| TendyRow::on_home(tendy, &data)).collect();
    rsx! {
        div { "data-own": "codeTendies", CodeTendies { rows } }
    }
}
