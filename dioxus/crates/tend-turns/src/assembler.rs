//! The one assembler: every program's semantic events become transcript rows here. It mints each
//! row's cursor and each tool call's id, opens and closes items, keeps rows in the order their
//! items opened, and drops what a program repeats or names out of turn.

use std::collections::{HashMap, HashSet};

use tend_programs::{At, ItemKind, ItemOutcome, ItemRef, ModelRefusal, ProgramEvent};
use tend_wire::r#gen::types::{ConversationItem, ConversationItemRole, ConversationPart, ConversationPartNoteNote, ConversationPartToolState};

use crate::Row;

#[derive(Default)]
pub(crate) struct Assembler {
    open: HashMap<ItemRef, usize>,
    closed: HashSet<ItemRef>,
}

impl Assembler {
    /// Reads one event into `rows`, answering the rows it finished.
    pub(crate) fn read(&mut self, rows: &mut Vec<Row>, event: &ProgramEvent, at: At) -> Vec<usize> {
        match event {
            ProgramEvent::ItemOpened { item, kind } if !self.open.contains_key(item) && !self.closed.contains(item) => {
                self.open.insert(item.clone(), rows.len());
                let opened = opened(rows.len(), kind);
                rows.push(row(rows.len(), opened, at));
                Vec::new()
            }
            ProgramEvent::TextDelta { item, text } => {
                if let Some(part) = self.open.get(item).and_then(|n| rows[*n].item.parts.first_mut()) {
                    append(part, text);
                }
                Vec::new()
            }
            ProgramEvent::ItemClosed { item, outcome } => self.close(rows, item, outcome).into_iter().collect(),
            ProgramEvent::SessionReset => vec![note(rows, ConversationPartNoteNote::Compaction, "The conversation's context started over.", at)],
            ProgramEvent::ModelRefused(refusal) => vec![note(rows, ConversationPartNoteNote::Error, refused(refusal), at)],
            ProgramEvent::Exited { code } => {
                let words = code.map_or_else(|| "The program ended.".to_owned(), |code| format!("The program ended with code {code}."));
                vec![note(rows, ConversationPartNoteNote::System, &words, at)]
            }
            _ => Vec::new(),
        }
    }

    /// Closes every item its turn left open, as the turn rests: a tool or command still running then did not finish.
    pub(crate) fn rest(&mut self, rows: &mut [Row]) -> Vec<usize> {
        let mut left: Vec<(ItemRef, usize)> = self.open.drain().collect();
        left.sort_by_key(|(_, n)| *n);
        left.into_iter()
            .map(|(item, n)| {
                set_state(&mut rows[n], ConversationPartToolState::Failed, None);
                self.closed.insert(item);
                n
            })
            .collect()
    }

    fn close(&mut self, rows: &mut [Row], item: &ItemRef, outcome: &ItemOutcome) -> Option<usize> {
        let n = self.open.remove(item)?;
        self.closed.insert(item.clone());
        match outcome {
            ItemOutcome::Done => set_state(&mut rows[n], ConversationPartToolState::Done, None),
            ItemOutcome::Blocked { why } => set_state(&mut rows[n], ConversationPartToolState::Failed, Some(why)),
        }
        Some(n)
    }
}

pub(crate) fn row(n: usize, (role, part): (ConversationItemRole, ConversationPart), at: At) -> Row {
    Row {
        item: ConversationItem { role, parts: vec![part], at: Some(at.to_string()), detail: None },
        cursor: Some(n.to_string()),
        preview: None,
        turn: None,
        said: None,
    }
}

/// Adds a note row and answers it, finished.
pub(crate) fn note(rows: &mut Vec<Row>, kind: ConversationPartNoteNote, words: &str, at: At) -> usize {
    let part = ConversationPart::Note { text: words.to_owned(), note: Some(kind), switched: None };
    rows.push(row(rows.len(), (ConversationItemRole::Note, part), at));
    rows.len() - 1
}

fn opened(n: usize, kind: &ItemKind) -> (ConversationItemRole, ConversationPart) {
    let tool = |name: &str, input| ConversationPart::Tool {
        call_id: format!("call-{n}"),
        name: name.to_owned(),
        input,
        input_completeness: None,
        state: ConversationPartToolState::Running,
        output: None,
        detail: None,
    };
    match kind {
        ItemKind::Message => (ConversationItemRole::Agent, ConversationPart::Text { text: String::new() }),
        ItemKind::Tool { tool: name } => (ConversationItemRole::Tool, tool(name, None)),
        ItemKind::Command { line } => (ConversationItemRole::Tool, tool("command", Some(serde_json::json!({ "line": line })))),
    }
}

fn append(part: &mut ConversationPart, more: &str) {
    match part {
        ConversationPart::Text { text } => text.push_str(more),
        ConversationPart::Tool { output, .. } => output.get_or_insert_default().push_str(more),
        _ => {}
    }
}

fn set_state(row: &mut Row, to: ConversationPartToolState, why: Option<&String>) {
    if let Some(ConversationPart::Tool { state, output, .. }) = row.item.parts.first_mut()
        && *state == ConversationPartToolState::Running
    {
        *state = to;
        if let Some(why) = why {
            output.get_or_insert_default().push_str(why);
        }
    }
}

fn refused(refusal: &ModelRefusal) -> &'static str {
    match refusal {
        ModelRefusal::Spent { .. } => "The model's usage on this credential is spent for now.",
        ModelRefusal::SpendLimit => "The credential reached its spend limit.",
        ModelRefusal::RateLimited { .. } => "The model is rate limited for now.",
        ModelRefusal::Overloaded => "The model is overloaded.",
        ModelRefusal::ServerError => "The model's provider failed to answer.",
        ModelRefusal::SignedOut => "The credential is signed out.",
        ModelRefusal::ContentRefused => "The model would not answer what it was sent.",
    }
}
