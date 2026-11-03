//! Home's Code Tendies region: one line each, no face. A Tendy's name and state open its board; the
//! line is the word it draws of how it stands, amber when it needs the person, red when it has
//! stopped or lost its machine, with no ask needed. Code Tendies aren't in "N working".

use dioxus::prelude::*;
use tend_view::{BoardPath, CodeTendy, Data, Subject, TendyId, Tone, Word};
use tend_wire::next::TendyState;

use super::code_tendy::stands;
use crate::windows::GATE;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TendyRow {
    pub tendy: TendyId,
    pub name: String,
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
        TendyRow { tendy: tendy.id.clone(), name: tendy.name.clone(), line, tone }
    }
}

#[component]
pub fn CodeTendies(rows: Vec<TendyRow>) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    rsx! {
        ul { "data-code-tendies": "",
            for TendyRow { tendy, name, line, tone } in rows {
                li { key: "{tendy}", "data-tendy-row": "{tendy}",
                    button { r#type: "button", onclick: move |_| path.write().open(Subject::CodeTendy(tendy.clone())),
                        b { "{name}" }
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
    let rows = data.code_tendies.iter().map(|tendy| TendyRow::of(tendy, data.tendy_says(tendy).as_ref())).collect();
    rsx! {
        div { "data-own": "codeTendies", CodeTendies { rows } }
    }
}
