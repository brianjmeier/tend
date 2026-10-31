//! The Code Tendy template's log region: what the Tendy did, newest first, a fault told from a
//! note by its kind. Its state region is `fill`'s state line; its buttons are drawn `Press` entries.

use dioxus::prelude::*;
use tend_view::{At, TendyId};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LogKind {
    Did,
    Warning,
    Fault,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LogRow {
    pub at: At,
    pub kind: LogKind,
    pub words: String,
}

fn kind_word(kind: LogKind) -> &'static str {
    match kind {
        LogKind::Did => "did",
        LogKind::Warning => "warning",
        LogKind::Fault => "fault",
    }
}

#[component]
pub fn TendyLog(rows: Vec<LogRow>) -> Element {
    let mut rows = rows;
    rows.sort_by_key(|row| std::cmp::Reverse(row.at));
    rsx! {
        ol { "data-tendy-log": "",
            if rows.is_empty() {
                li { "Nothing yet" }
            }
            for LogRow { at, kind, words } in rows {
                li { "data-log": kind_word(kind),
                    time { datetime: "{at}", "{at}" }
                    span { " {words}" }
                }
            }
        }
    }
}

/// A Code Tendy board's log region for `tendy`.
#[component]
pub fn ShowLog(tendy: TendyId) -> Element {
    // shortcut: nothing serves the app a code Tendy's log yet, so the region shows an empty one;
    // it reads the Tendy's rows once the daemon's read for them is on `Data`.
    rsx! {
        div { "data-own": "log", "data-tendy": "{tendy}", TendyLog { rows: Vec::new() } }
    }
}
