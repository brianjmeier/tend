//! A conversation's rows: the person's words, the agent's prose, its thinking and tool calls folded
//! to a line, subagent cards, mail from anyone else with who said it, compaction, restarts, program
//! switches and refusal cards. Markdown goes through the catalog's prose; no row renders HTML.

use dioxus::prelude::*;
use jiff::tz::TimeZone;
use tend_view::{At, Data, SessionId, View};
use tend_wire::r#gen::types::{
    ConversationItemRole, ConversationPart, ConversationPartNoteNote, ConversationPartToolState, ConversationTranscriptRow, Letter, LetterContent,
    LetterSender, MailStamp, Presser,
};
use tend_wire::next::{Prose, UsageLimitNote};

use super::composer::CLIP;
use crate::catalog::Show;
use crate::catalog::garden_card::Glyph;
use crate::kit::tip::{Shows, Tip};

/// Who said something into a conversation other than the agent itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Sender {
    Person,
    Tend,
    /// Another session, by its id; the row shows its callsign from the app's data.
    Session(SessionId),
    Station {
        title: String,
    },
    Press {
        title: String,
        action: String,
        by: Box<Sender>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolState {
    Running,
    Done,
    Failed,
}

/// One row as the chat shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RowView {
    Person {
        words: String,
    },
    /// The files the person's words carried.
    Files {
        names: Vec<String>,
    },
    Agent {
        markdown: String,
        at: Option<At>,
    },
    Thinking {
        text: String,
    },
    Tool {
        name: String,
        state: ToolState,
        output: Option<String>,
    },
    Subagent {
        task: String,
        state: ToolState,
    },
    Mail {
        from: Sender,
        markdown: String,
        stamp: Option<String>,
        at: Option<At>,
    },
    Compaction {
        summary: String,
    },
    Restart,
    Aborted,
    Switch {
        from: String,
        to: String,
        caveats: String,
    },
    Refusal {
        why: String,
        at: Option<At>,
    },
    Note {
        text: String,
    },
    /// A usage limit that stopped a turn, worded on the person's clock as of when it was noted.
    Limit {
        note: UsageLimitNote,
        at: At,
    },
}

/// The rows one transcript row shows, in order: what was said into it (`said`), else its parts.
pub fn rows_of(row: &ConversationTranscriptRow) -> Vec<RowView> {
    let at = row.item.at.as_deref().and_then(|at| at.parse().ok());
    let role = &row.item.role;
    let by_person = *role == ConversationItemRole::User;
    let carried = |part: &&ConversationPart| by_person && file_name(part).is_some();
    let names: Vec<String> = row.item.parts.iter().filter(carried).filter_map(file_name).collect();
    if let Some(limit) = limit_of(row, at) {
        return vec![limit];
    }
    let spoken: Vec<RowView> = match &row.said {
        Some(said) => said.letters.iter().map(|said| letter(said, at)).collect(),
        None => row.item.parts.iter().filter(|part| !carried(part)).filter_map(|part| part_row(role, at, part)).collect(),
    };
    spoken.into_iter().chain((!names.is_empty()).then_some(RowView::Files { names })).collect()
}

/// The usage limit a note row's detail carries, when it carries one and says when it was noted.
fn limit_of(row: &ConversationTranscriptRow, at: Option<At>) -> Option<RowView> {
    let note = row.item.detail.as_ref()?.get(UsageLimitNote::DETAIL)?;
    let note = serde_json::from_value(note.clone()).ok()?;
    Some(RowView::Limit { note, at: at? })
}

/// A file its words carried: D5 keeps each name as a note on the person's row.
fn file_name(part: &ConversationPart) -> Option<String> {
    match part {
        ConversationPart::Note { text, note: None, switched: None } => Some(text.clone()),
        _ => None,
    }
}

fn letter(letter: &Letter, at: Option<At>) -> RowView {
    let from = sender(&letter.from);
    let markdown = match &letter.content {
        LetterContent::Words { body } => body.clone(),
        LetterContent::BoardReply { board, body, .. } => format!("Reply on {}: {body}", board.name.as_deref().unwrap_or(&board.id)),
        LetterContent::BoardComments { board, comments } => {
            let count = comments.len();
            let noun = if count == 1 { "comment" } else { "comments" };
            let bodies: Vec<_> = comments.iter().map(|comment| format!("- {}", comment.body)).collect();
            format!("{count} {noun} on {}\n\n{}", board.name.as_deref().unwrap_or(&board.id), bodies.join("\n"))
        }
    };
    match (&from, &letter.mail, &letter.content) {
        (Sender::Person, None, LetterContent::Words { body }) => RowView::Person { words: body.clone() },
        _ => RowView::Mail { from, markdown, stamp: letter.mail.as_ref().map(stamp), at },
    }
}

fn stamp(mail: &MailStamp) -> String {
    let via = mail.via.iter().map(|via| format!("via {via}"));
    via.chain(mail.tags.iter().cloned()).chain([format!("message {}", mail.revision)]).collect::<Vec<_>>().join(" · ")
}

fn sender(from: &LetterSender) -> Sender {
    match from {
        LetterSender::User {} => Sender::Person,
        LetterSender::Tend {} => Sender::Tend,
        LetterSender::Session { name } => SessionId::parse(name.clone()).map_or_else(|_| Sender::Station { title: name.clone() }, Sender::Session),
        LetterSender::Station { title, .. } => Sender::Station { title: title.clone() },
        LetterSender::Press { title, action, by, .. } => {
            let by = match by {
                Presser::User {} => Sender::Person,
                Presser::Session { name } => SessionId::parse(name.clone()).map_or_else(|_| Sender::Station { title: name.clone() }, Sender::Session),
            };
            Sender::Press { title: title.clone(), action: action.clone(), by: Box::new(by) }
        }
    }
}

fn part_row(role: &ConversationItemRole, at: Option<At>, part: &ConversationPart) -> Option<RowView> {
    Some(match part {
        ConversationPart::Text { text } if text.trim().is_empty() => return None,
        ConversationPart::Text { text } => match role {
            ConversationItemRole::User => RowView::Person { words: text.clone() },
            ConversationItemRole::Agent | ConversationItemRole::Tool | ConversationItemRole::Note => RowView::Agent { markdown: text.clone(), at },
        },
        ConversationPart::Thinking { text } => RowView::Thinking { text: text.clone() },
        ConversationPart::Tool { name, state, input, output, .. } => {
            let state = match state {
                ConversationPartToolState::Running => ToolState::Running,
                ConversationPartToolState::Done => ToolState::Done,
                ConversationPartToolState::Failed => ToolState::Failed,
            };
            let field = |key: &str| input.as_ref().and_then(|input| input.get(key)).and_then(|value| value.as_str());
            match name.as_str() {
                "agent" => RowView::Subagent { task: field("name").unwrap_or("an agent").to_owned(), state },
                "Task" | "Agent" => RowView::Subagent { task: field("description").unwrap_or("a subagent").to_owned(), state },
                "command" => RowView::Tool { name: field("line").unwrap_or("command").to_owned(), state, output: output.clone() },
                _ => RowView::Tool { name: name.clone(), state, output: output.clone() },
            }
        }
        ConversationPart::Note { switched: Some(switch), .. } => {
            RowView::Switch { from: switch.from.label.clone(), to: switch.to.label.clone(), caveats: switch.caveats.clone() }
        }
        ConversationPart::Note { text, note, .. } => match note {
            Some(ConversationPartNoteNote::Compaction) => RowView::Compaction { summary: text.clone() },
            Some(ConversationPartNoteNote::Restart) => RowView::Restart,
            Some(ConversationPartNoteNote::Aborted) => RowView::Aborted,
            Some(ConversationPartNoteNote::Error) => RowView::Refusal { why: text.clone(), at },
            Some(ConversationPartNoteNote::System) | None => RowView::Note { text: text.clone() },
        },
        ConversationPart::Image { .. } => RowView::Note { text: "an image".to_owned() },
    })
}

const INBOX: &str = "M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z";

fn state_word(state: ToolState) -> &'static str {
    match state {
        ToolState::Running => "running",
        ToolState::Done => "done",
        ToolState::Failed => "failed",
    }
}

/// Who a conversation's agent turns are signed by: Tendy on the Home Tendy's, else its callsign.
pub fn speaker(session: &SessionId, data: &Data) -> String {
    if data.home_tendy.as_ref() == Some(session) {
        return "Tendy".to_owned();
    }
    data.agents.iter().find(|agent| agent.session == *session).map_or_else(|| session.to_string(), |agent| agent.callsign.clone())
}

fn who(sender: &Sender, data: &Data) -> String {
    match sender {
        Sender::Person => "you".to_owned(),
        Sender::Tend => "Tend".to_owned(),
        Sender::Session(session) => {
            data.agents.iter().find(|agent| agent.session == *session).map_or_else(|| session.to_string(), |agent| agent.callsign.clone())
        }
        Sender::Station { title } => title.clone(),
        Sender::Press { title, action, by } => format!("{title} · {action} by {}", who(by, data)),
    }
}

fn prose(markdown: &str) -> View {
    View::Prose(Prose { markdown: markdown.to_owned() })
}

/// One session's rows, in order.
#[component]
pub fn Rows(session: SessionId, rows: Vec<RowView>) -> Element {
    let data = use_context::<Signal<Data>>();
    let data = data.read();
    let zone = use_context::<TimeZone>();
    let signed = speaker(&session, &data);
    let clock = {
        let zone = zone.clone();
        move |at: At| at.to_zoned(zone.clone()).strftime("%H:%M").to_string()
    };
    rsx! {
        ol { "data-rows": "{session}",
            for (at, row) in rows.into_iter().enumerate() {
                li { key: "{at}",
                    match row {
                        RowView::Person { words } => rsx! { p { "data-turn": "person", "{words}" } },
                        RowView::Files { names } => rsx! {
                            div { "data-turn-files": "",
                                for name in names {
                                    span { "data-attach": "", Glyph { d: CLIP } "{name}" }
                                }
                            }
                        },
                        RowView::Agent { markdown, at: said } => {
                            let byline = said.map_or_else(|| signed.clone(), |said| format!("{signed} · {}", clock(said)));
                            rsx! {
                                div { "data-turn-row": "",
                                    div { "data-turn": "agent",
                                        small { "{byline}" }
                                        Show { view: prose(&markdown) }
                                    }
                                }
                            }
                        }
                        RowView::Thinking { text } => rsx! {
                            details { "data-thinking": "", summary { "Thinking" } p { "{text}" } }
                        },
                        RowView::Tool { name, state, output } => rsx! {
                            details { "data-tool": state_word(state), open: state != ToolState::Done,
                                summary {
                                    span { "data-tool-mark": "", aria_label: state_word(state),
                                        match state {
                                            ToolState::Running => "",
                                            ToolState::Done => "✓",
                                            ToolState::Failed => "✕",
                                        }
                                    }
                                    "{name}"
                                }
                                if let Some(output) = output { pre { "{output}" } }
                            }
                        },
                        RowView::Subagent { task, state } => rsx! {
                            article { "data-subagent": state_word(state), "Subagent: {task} · {state_word(state)}" }
                        },
                        RowView::Mail { from, markdown, stamp, at: said } => {
                            let letter = rsx! {
                                svg { "data-glyph": "", "aria-hidden": "true", view_box: "0 0 24 24", path { d: INBOX } }
                                div {
                                    b { "data-said": "", "{who(&from, &data)}" }
                                    {said.map(|said| format!(" · {}", clock(said))).unwrap_or_default()}
                                    " · "
                                    Show { view: prose(&markdown) }
                                }
                            };
                            match stamp {
                                Some(stamp) => rsx! {
                                    Tip { words: stamp, keys: None, shows: Shows::Always,
                                        press: move |tipped: Vec<Attribute>| rsx! { div { "data-mail": "", ..tipped, {letter.clone()} } },
                                    }
                                },
                                None => rsx! { div { "data-mail": "", {letter} } },
                            }
                        }
                        RowView::Compaction { summary } => rsx! {
                            details { "data-note": "compaction", summary { "compacted context" } Show { view: prose(&summary) } }
                        },
                        RowView::Restart => rsx! { p { "data-note": "restart", "started over" } },
                        RowView::Aborted => rsx! { p { "data-note": "aborted", "aborted" } },
                        RowView::Switch { from, to, caveats } => rsx! {
                            p { "data-note": "switch", "{from} → {to}" }
                            if !caveats.is_empty() { p { "data-caveats": "", "{caveats}" } }
                        },
                        RowView::Refusal { why, at: said } => rsx! {
                            article { role: "alert", "data-refusal": "",
                                h4 { "Refused" {said.map(|said| format!(" · {}", clock(said))).unwrap_or_default()} }
                                p { "{why}" }
                            }
                        },
                        RowView::Note { text } => rsx! { p { "data-note": "system", "{text}" } },
                        RowView::Limit { note, at: noted } => rsx! { p { "data-note": "limit", "{note.words(noted, &zone)}" } },
                    }
                }
            }
        }
    }
}
