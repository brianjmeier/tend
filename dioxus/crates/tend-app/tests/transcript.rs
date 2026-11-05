//! A conversation's rows (A10), from transcript rows on the wire.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render};
use serde_json::{Value, json};
use tend_app::catalog::conversation::rows::{RowView, Rows, RowsProps, Sender, ToolState, rows_of};
use tend_view::BoardPath;
use tend_wire::r#gen::types::ConversationTranscriptRow;

const ANSWER: &str = include_str!("../../tend-wire/fixtures/transcript-answer.json");

fn wire(value: Value) -> ConversationTranscriptRow {
    serde_json::from_value(value).unwrap()
}

fn item(role: &str, parts: Value) -> ConversationTranscriptRow {
    wire(json!({ "item": { "role": role, "parts": parts } }))
}

fn said(letters: Value) -> ConversationTranscriptRow {
    wire(json!({ "item": { "role": "user", "parts": [] }, "said": { "letters": letters } }))
}

fn shown(rows: Vec<RowView>) -> El {
    render(Rows, RowsProps { session: "s-bold-finch".parse().unwrap(), rows }, BoardPath::home())
}

#[test]
fn the_wires_transcript_answer_reads_as_the_persons_words_thinking_prose_a_tool_and_compaction() {
    let answer: Value = serde_json::from_str(ANSWER).unwrap();
    let rows: Vec<ConversationTranscriptRow> = serde_json::from_value(answer["items"].clone()).unwrap();

    let views: Vec<RowView> = rows.iter().flat_map(rows_of).collect();

    assert_eq!(
        views,
        [
            RowView::Person { words: "hello wire".to_owned() },
            RowView::Thinking { text: "hmm".to_owned() },
            RowView::Agent { markdown: "You said: hello wire".to_owned(), at: None },
            RowView::Tool { name: "bash".to_owned(), state: ToolState::Done, output: Some("a\nb".to_owned()) },
            RowView::Compaction { summary: "compacted".to_owned() },
            RowView::Note { text: "an image".to_owned() },
        ]
    );
}

#[test]
fn the_agents_words_render_as_markdown_through_the_catalogs_prose_and_the_persons_as_plain_text() {
    let page = shown(vec![RowView::Person { words: "**not bold**".to_owned() }, RowView::Agent { markdown: "**bold**".to_owned(), at: None }]);

    assert_eq!(page.with("data-turn")[0].words(), "**not bold**");
    assert_eq!(page.with("data-view")[0].attr("data-view"), Some("prose"));
    assert_eq!(page.tagged("strong")[0].words(), "bold");
}

#[test]
fn a_tool_call_folds_to_its_name_and_state_and_stays_open_while_it_runs_or_after_it_fails() {
    let tool = |state| RowView::Tool { name: "bash".to_owned(), state, output: Some("out".to_owned()) };

    let page = shown(vec![tool(ToolState::Running), tool(ToolState::Done), tool(ToolState::Failed)]);

    let tools = page.with("data-tool");
    assert_eq!(tools.iter().map(|el| el.tagged("summary")[0].words()).collect::<Vec<_>>(), ["bash", "bash ✓", "bash ✕"]);
    assert_eq!(tools.iter().map(|el| el.attr("open").unwrap()).collect::<Vec<_>>(), ["true", "false", "true"]);
}

#[test]
fn a_subagent_call_is_a_card_naming_its_task() {
    let row = item("tool", json!([{ "kind": "tool", "callId": "c9", "name": "Task", "state": "running", "input": { "description": "find the flaky test" } }]));

    let views = rows_of(&row);

    assert_eq!(views, [RowView::Subagent { task: "find the flaky test".to_owned(), state: ToolState::Running }]);
    assert_eq!(shown(views).with("data-subagent")[0].words(), "Subagent: find the flaky test · running");
}

#[test]
fn mail_from_another_session_names_its_callsign_from_the_roster_with_its_stamp() {
    let row = said(json!([{
        "from": { "kind": "session", "name": "s-quiet-heron" },
        "mail": { "via": "Workers", "tags": ["notes"], "revision": 4 },
        "content": { "kind": "words", "body": "ready for *a look*" }
    }]));

    let views = rows_of(&row);
    let page = shown(views.clone());

    assert_eq!(
        views,
        [RowView::Mail {
            from: Sender::Session("s-quiet-heron".parse().unwrap()),
            markdown: "ready for *a look*".to_owned(),
            stamp: Some("via Workers · notes · message 4".to_owned()),
            at: None,
        }]
    );
    assert_eq!(page.with("data-said")[0].words(), "quiet-heron");
    assert_eq!(page.tagged("em")[0].words(), "a look");
}

#[test]
fn the_persons_own_words_said_into_a_session_are_their_turn_and_tends_say_tend() {
    let row = said(json!([
        { "from": { "kind": "user" }, "mail": null, "content": { "kind": "words", "body": "go on" } },
        { "from": { "kind": "tend" }, "mail": null, "content": { "kind": "words", "body": "restarted" } },
    ]));

    let views = rows_of(&row);

    assert_eq!(views[0], RowView::Person { words: "go on".to_owned() });
    assert_eq!(shown(views).with("data-said")[0].words(), "Tend");
}

#[test]
fn a_press_says_whose_press_it_was_and_a_session_the_roster_lacks_shows_its_id() {
    let row = said(json!([
        { "from": { "kind": "press", "stationId": "plan", "title": "Plan", "action": "Start", "by": { "kind": "user" } }, "mail": null, "content": { "kind": "words", "body": "start it" } },
        { "from": { "kind": "session", "name": "s-gone-lark" }, "mail": null, "content": { "kind": "words", "body": "bye" } },
    ]));

    let page = shown(rows_of(&row));

    assert_eq!(page.with("data-said").iter().map(|el| el.words()).collect::<Vec<_>>(), ["Plan · Start by you", "s-gone-lark"]);
}

#[test]
fn board_comments_fold_to_the_board_and_how_many() {
    let row = said(json!([{
        "from": { "kind": "user" },
        "mail": null,
        "content": { "kind": "board-comments", "board": { "id": "plan", "name": "Plan", "holder": { "kind": "session", "id": "s-bold-finch" }, "revision": 2 },
            "comments": [{ "id": "c1", "shape": "a", "element": null, "body": "too wide" }] }
    }]));

    let RowView::Mail { markdown, .. } = &rows_of(&row)[0] else { panic!("a mail row") };
    assert_eq!(markdown, "1 comment on Plan\n\n- too wide");
}

#[test]
fn restarts_stops_switches_and_refusals_each_read_as_their_own_row() {
    let row = item(
        "note",
        json!([
            { "kind": "note", "text": "", "note": "restart" },
            { "kind": "note", "text": "", "note": "aborted" },
            { "kind": "note", "text": "switched", "switched": { "from": { "program": "pi", "label": "Pi" }, "to": { "program": "claude", "label": "Claude Code" }, "caveats": "tools reload" } },
            { "kind": "note", "text": "refused: curl to the bank", "note": "error" },
        ]),
    );

    let page = shown(rows_of(&row));

    let notes: Vec<_> = page.with("data-note").iter().map(|el| el.words()).collect();
    assert_eq!(notes, ["started over", "aborted", "Pi → Claude Code"]);
    assert_eq!(page.with("data-caveats")[0].words(), "tools reload");
    let refusal = &page.with("data-refusal")[0];
    assert_eq!(refusal.attr("role"), Some("alert"));
    assert_eq!(refusal.tagged("p")[0].words(), "refused: curl to the bank");
    assert!(refusal.tagged("h4")[0].words().starts_with("Refused"));
}

// traces: A10 keep "A usage limit's note names the account, the provider's reason and what Tend did, its time on the person's clock (eebe895740)"
#[test]
fn a_usage_limit_note_names_the_account_the_reason_and_what_tend_did_its_time_on_the_persons_clock() {
    let limit = |then: Value, reason: Option<&str>| {
        let mut note = json!({ "account": "work", "limit": "five-hour usage limit", "then": then });
        if let Some(reason) = reason {
            note["reason"] = json!(reason);
        }
        let part = json!({ "kind": "note", "text": "in UTC, for surfaces that cannot read the note", "note": "system" });
        wire(json!({ "item": { "role": "note", "at": "2026-01-05T10:41:00Z", "parts": [part], "detail": { "usageLimit": note } } }))
    };
    let held = limit(json!({ "held": { "until": { "at": "2026-01-05T14:10:00Z" } } }), Some("You've hit your limit"));
    let moved = limit(json!({ "moved": { "to": "pi · deepseek/flash on second" } }), None);

    let page = shown([rows_of(&held), rows_of(&moved)].concat());

    let limits: Vec<_> = page.with("data-note").iter().map(|el| el.words()).collect();
    assert_eq!(
        limits,
        [
            "work hit its five-hour usage limit (You've hit your limit); held, free again at 14:10.",
            "work hit its five-hour usage limit; moved to pi · deepseek/flash on second."
        ]
    );
}

#[test]
fn empty_text_parts_draw_no_row() {
    assert!(rows_of(&item("agent", json!([{ "kind": "text", "text": "  " }]))).is_empty());
}

#[test]
fn an_agents_turn_is_signed_with_its_callsign_and_time_and_the_persons_has_no_byline() {
    let row = wire(json!({ "item": { "role": "agent", "at": "2026-01-05T10:41:00Z", "parts": [{ "kind": "text", "text": "Done." }] } }));

    let page = shown([rows_of(&row), vec![RowView::Person { words: "Thanks".to_owned() }]].concat());

    assert_eq!(page.tagged("small")[0].words(), "bold-finch · 10:41");
    assert_eq!(page.tagged("small").len(), 1);
}
