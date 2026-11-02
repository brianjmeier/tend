//! The settings board's refusals (D28) and logs (D7) regions.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::render;
use dioxus::prelude::*;
use serde_json::json;
use tend_app::catalog::logs::{LogGroups, LogGroupsProps, spread, subjects};
use tend_app::catalog::refusals::RefusalRows;
use tend_view::BoardPath;
use tend_wire::r#gen::types::{LogGroup, LogsGroupsAnswer};
use tend_wire::next::RefusalRecord;

fn refusal(check: &str, session: &str, dismissed: bool) -> RefusalRecord {
    serde_json::from_value(json!({
        "check": check, "session": session, "garden": "payments", "scarf": "builder", "kind": "command",
        "subject": "rm -rf /", "reason": "deletes the machine", "at": "2026-01-05T08:00:00Z", "dismissed": dismissed,
    }))
    .unwrap()
}

#[component]
fn Rows(records: Vec<RefusalRecord>) -> Element {
    rsx! { RefusalRows { records, on_dismiss: move |_| {}, off: false } }
}

// traces: D28 keep "A refused call the person dismisses stays in the journal, marked dismissed"
#[test]
fn each_refused_call_names_its_agent_and_why_and_a_dismissed_one_folds_away() {
    let records = vec![refusal("chk-2", "s-bold-finch", false), refusal("chk-1", "s-nobody", true)];

    let page = render(Rows, RowsProps { records }, BoardPath::home());

    let open = &page.with("data-refusal")[0];
    assert_eq!(open.with("data-refusal-head")[0].words(), "bold-finch · command · 2026-01-05T08:00:00Z");
    assert_eq!(open.tagged("button")[0].words(), "Dismiss");
    let folded = &page.with("data-dismissed")[0];
    assert_eq!(folded.tagged("summary")[0].words(), "1 dismissed");
    assert!(folded.tagged("button").is_empty(), "a dismissed refusal offers Dismiss again");
    assert_eq!(folded.with("data-refusal-head")[0].words(), "s-nobody · command · 2026-01-05T08:00:00Z");
}

fn group(subjects: serde_json::Value, more: u64) -> LogGroup {
    serde_json::from_value(json!({
        "key": "error:mail:unknown", "kind": "error", "message": "mail to an address no session holds", "detail": ["s-gone"], "count": 5,
        "firstAt": "2026-01-05T08:00:00Z", "lastAt": "2026-01-05T09:00:00Z", "subjects": subjects, "moreSubjects": more,
    }))
    .unwrap()
}

#[test]
fn a_log_group_says_how_often_across_which_sessions_since_when_as_upkeeps_brief_says_it() {
    let lone = group(json!([]), 0);
    let spread_out = group(
        json!([
            { "id": "s-bold-finch", "count": 4, "firstAt": "2026-01-05T08:00:00Z", "lastAt": "2026-01-05T09:00:00Z" },
            { "id": "s-calm-otter", "count": 1, "firstAt": "2026-01-05T08:30:00Z", "lastAt": "2026-01-05T08:30:00Z" },
        ]),
        2,
    );

    assert_eq!(spread(&lone), "×5 · first 2026-01-05T08:00:00Z");
    assert_eq!(subjects(&lone), None);
    assert_eq!(spread(&spread_out), "5 times across 4 sessions since 2026-01-05T08:00:00Z");
    assert_eq!(
        subjects(&spread_out).as_deref(),
        Some("s-bold-finch 4 times, last at 2026-01-05T09:00:00Z · s-calm-otter 1 time, last at 2026-01-05T08:30:00Z · +2 more")
    );

    let answer = LogsGroupsAnswer {
        hosts: vec![serde_json::from_value(json!({ "machine": "mac", "local": true, "groups": [lone] })).unwrap()],
        unreachable: Vec::new(),
    };
    let page = render(LogGroups, LogGroupsProps { answer }, BoardPath::home());
    assert_eq!(page.with("data-log-head")[0].words(), "mac · error · ×5 · first 2026-01-05T08:00:00Z · last 2026-01-05T09:00:00Z");
}
