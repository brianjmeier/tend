//! OpenCode's `acp` traffic (the Agent Client Protocol), one JSON-RPC line at a time, as semantic
//! events. Each line is read on its own: an item is named by what its line carries (a chunk's
//! `messageId`, a tool call's `toolCallId`), never by what came before. ACP says nothing when a turn
//! starts, so the port says it when it sends the prompt (a listed replay difference).

use serde_json::{Map, Value};
use tend_programs::{ItemKind, ItemOutcome, ItemRef, ModelRefusal, ProgramEvent, ResumeToken};

/// Tend's MCP server is named `tend_` and a token of this many bytes in hex, drawn per launch, so
/// its tools are `tend_<token>_<tool>`.
pub(crate) const SERVER_PREFIX: &str = "tend_";
pub(crate) const TOKEN_BYTES: usize = 8;

/// Whether `tool` is one of Tend's: its server's name is `tend_` and a token as a launch draws it.
fn is_tends(tool: &str) -> bool {
    let Some(named) = tool.strip_prefix(SERVER_PREFIX) else { return false };
    let (token, rest) = named.split_at_checked(TOKEN_BYTES * 2).unwrap_or_default();
    rest.starts_with('_') && token.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// How the plugin's refusal starts, so a blocked command reads as blocked.
pub(crate) const GATE_SAYS: &str = "Tend's gate";

pub(crate) fn translate(line: &str) -> Vec<ProgramEvent> {
    let Ok(Value::Object(frame)) = serde_json::from_str::<Value>(line) else {
        return Vec::new();
    };
    if let Some(result) = frame.get("result").and_then(Value::as_object) {
        return answered(result);
    }
    let update = frame.get("params").and_then(|params| params.get("update")).and_then(Value::as_object);
    match (frame.get("method").and_then(Value::as_str), update) {
        (Some("session/update"), Some(update)) => updated(update),
        _ => Vec::new(),
    }
}

fn text<'a>(frame: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    frame.get(key).and_then(Value::as_str)
}

/// A session opened names it; a prompt answered ends its turn, refused when the model would not.
fn answered(result: &Map<String, Value>) -> Vec<ProgramEvent> {
    if let Some(session) = text(result, "sessionId") {
        return vec![ProgramEvent::Resumable(ResumeToken(session.to_owned()))];
    }
    match text(result, "stopReason") {
        Some("refusal") => vec![ProgramEvent::ModelRefused(ModelRefusal::ContentRefused), ProgramEvent::TurnEnded],
        Some(_) => vec![ProgramEvent::TurnEnded],
        None => Vec::new(),
    }
}

fn updated(update: &Map<String, Value>) -> Vec<ProgramEvent> {
    match text(update, "sessionUpdate") {
        Some("agent_message_chunk") => chunk(update),
        Some("tool_call") => opened(update).into_iter().collect(),
        Some("tool_call_update") => closed(update).into_iter().collect(),
        _ => Vec::new(),
    }
}

/// More of a message's words; every chunk names its message, which D5 opens once.
fn chunk(update: &Map<String, Value>) -> Vec<ProgramEvent> {
    // shortcut: a chunk without a `messageId` cannot be named on its own and is dropped, until a recording shows whether OpenCode always sends one.
    let (Some(message), Some(said)) = (text(update, "messageId"), update.get("content").and_then(|content| content.get("text")).and_then(Value::as_str)) else {
        return Vec::new();
    };
    let item = ItemRef(message.to_owned());
    vec![ProgramEvent::ItemOpened { item: item.clone(), kind: ItemKind::Message }, ProgramEvent::TextDelta { item, text: said.to_owned() }]
}

fn opened(update: &Map<String, Value>) -> Option<ProgramEvent> {
    let item = ItemRef(text(update, "toolCallId")?.to_owned());
    let title = text(update, "title").unwrap_or("tool");
    let input = update.get("rawInput").cloned().unwrap_or(Value::Null);
    let kind = if is_tends(title) {
        ItemKind::Tool { tool: title.to_owned() }
    } else {
        let line = input.get("command").and_then(Value::as_str).map_or_else(|| format!("{title} {input}"), str::to_owned);
        ItemKind::Command { line }
    };
    Some(ProgramEvent::ItemOpened { item, kind })
}

/// A tool call that finished or failed; `Blocked` when it failed on the plugin's own words.
fn closed(update: &Map<String, Value>) -> Option<ProgramEvent> {
    let status = text(update, "status")?;
    if status != "completed" && status != "failed" {
        return None;
    }
    let item = ItemRef(text(update, "toolCallId")?.to_owned());
    let said: String = ["content", "rawOutput"].iter().filter_map(|key| update.get(*key)).map(Value::to_string).collect();
    // shortcut: a block is told apart by the plugin's own wording in the failure, until a recorded run shows OpenCode's exact shape.
    let outcome = if status == "failed" && said.contains(GATE_SAYS) { ItemOutcome::Blocked { why: said } } else { ItemOutcome::Done };
    Some(ProgramEvent::ItemClosed { item, outcome })
}
