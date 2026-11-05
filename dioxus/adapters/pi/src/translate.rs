//! Pi's `--mode rpc` events, one line at a time, as semantic events. Each line is read on its own:
//! an item is named by what the line carries (an assistant message's `responseId` or `timestamp`, a
//! tool execution's `toolCallId`), never by what came before.

use serde_json::{Map, Value};
use tend_programs::{ItemKind, ItemOutcome, ItemRef, ModelRefusal, ProgramEvent, WindowName, provider_reason};

/// The name Tend's MCP server has in Pi, so its tools are `mcp__tend__<tool>`.
pub(crate) const SERVER: &str = "tend";
pub(crate) const TOOL_PREFIX: &str = "mcp__tend__";

/// How the add-on's refusal starts, so a blocked command reads as blocked.
pub(crate) const GATE_SAYS: &str = "Tend's gate";

/// The window LiteLLM's spent budget is marked on, as today's TS names it.
const BUDGET: &str = "budget";

pub(crate) fn translate(line: &str) -> Vec<ProgramEvent> {
    let Ok(Value::Object(frame)) = serde_json::from_str::<Value>(line) else {
        return Vec::new();
    };
    match text(&frame, "type") {
        Some("agent_start") => vec![ProgramEvent::TurnStarted],
        Some("agent_settled") => vec![ProgramEvent::TurnEnded],
        Some("compaction_start") => vec![ProgramEvent::Compacting],
        Some("compaction_end") if frame.get("result").is_some_and(Value::is_object) => vec![ProgramEvent::SessionReset],
        Some("compaction_end") => vec![ProgramEvent::CompactionFailed],
        Some("message_end") => frame.get("message").and_then(Value::as_object).map(message).unwrap_or_default(),
        Some("tool_execution_start") if !nested(&frame) => opened(&frame).into_iter().collect(),
        Some("tool_execution_end") if !nested(&frame) => closed(&frame).into_iter().collect(),
        _ => Vec::new(),
    }
}

fn text<'a>(frame: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    frame.get(key).and_then(Value::as_str)
}

/// A call another tool made (a codemode script's) reaches only that tool, never the transcript.
fn nested(frame: &Map<String, Value>) -> bool {
    frame.contains_key("parentToolCallId")
}

/// An assistant message, once Pi has it whole: its words, what it used, and why the model would not
/// answer when it stopped on an error.
fn message(message: &Map<String, Value>) -> Vec<ProgramEvent> {
    if text(message, "role") != Some("assistant") {
        return Vec::new();
    }
    let mut events = Vec::new();
    let blocks = message.get("content").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    let said: Vec<&str> =
        blocks.iter().filter(|block| block.get("type").and_then(Value::as_str) == Some("text")).filter_map(|block| block.get("text")?.as_str()).collect();
    let named = text(message, "responseId").map(str::to_owned).or_else(|| message.get("timestamp").and_then(Value::as_u64).map(|at| at.to_string()));
    if let (false, Some(name)) = (said.is_empty(), named) {
        let item = ItemRef(name);
        events.push(ProgramEvent::ItemOpened { item: item.clone(), kind: ItemKind::Message });
        events.push(ProgramEvent::TextDelta { item: item.clone(), text: said.concat() });
        events.push(ProgramEvent::ItemClosed { item, outcome: ItemOutcome::Done });
    }
    let usage = message.get("usage");
    let count = |key: &str| usage.and_then(|usage| usage.get(key)).and_then(Value::as_u64);
    if let (Some(input_tokens), Some(output_tokens)) = (count("input"), count("output")) {
        events.push(ProgramEvent::Usage { input_tokens, output_tokens });
    }
    if text(message, "stopReason") == Some("error") {
        events.extend(refusal_of(text(message, "errorMessage").unwrap_or_default()).map(ProgramEvent::ModelRefused));
    }
    events
}

/// Whether `error` starts with the status `code` as a word of its own.
fn starts_with_status(error: &str, code: &str) -> bool {
    error.strip_prefix(code).is_some_and(|rest| !rest.starts_with(|c: char| c.is_alphanumeric() || c == '_'))
}

/// The status the error starts with, as a word of its own.
fn status_of(error: &str) -> Option<u16> {
    let digits = error.get(..3).filter(|digits| digits.bytes().all(|b| b.is_ascii_digit()))?;
    starts_with_status(error, digits).then(|| digits.parse().ok()).flatten()
}

/// What a dropped connection reads as in Pi's error, from Node's fetch.
const DROPPED: [&str; 4] = ["econnreset", "etimedout", "fetch failed", "socket hang up"];

/// Why the model would not answer, by the error Pi's provider gave (d711ea5a8, UPK-202): a 401 or
/// an expired key is a sign-out; LiteLLM's budget 429 spends the budget window and any other 429 is
/// a rate limit; a 5xx, a dropped connection and a gateway's missing model-group 404 are server
/// errors, asked again (R-481); a content filter refuses the request. Anything else is no refusal
/// Tend acts on.
pub(crate) fn refusal_of(error: &str) -> Option<ModelRefusal> {
    if starts_with_status(error, "401") || error.to_lowercase().starts_with("your authentication token has expired") {
        return Some(ModelRefusal::SignedOut);
    }
    if starts_with_status(error, "429") {
        let spent = error.contains("ExceededBudget") || error.contains("Budget has been exceeded");
        let window = WindowName::parse(BUDGET).unwrap_or_else(|_| unreachable!("a literal that passes the id grammar"));
        let said = error.trim_start_matches("429").trim_start();
        let message = serde_json::from_str::<Value>(said).ok().and_then(|body| body.pointer("/error/message").and_then(Value::as_str).map(str::to_owned));
        let reason = provider_reason(message.as_deref().unwrap_or(said));
        return Some(if spent { ModelRefusal::Spent { window, resets: None, reason } } else { ModelRefusal::RateLimited { resets: None } });
    }
    let status = status_of(error);
    let lower = error.to_lowercase();
    let model_group = lower.contains("no fallback model group") || (status == Some(404) && lower.contains("model group"));
    let dropped = status.is_none() && DROPPED.iter().any(|said| lower.contains(said));
    if status.is_some_and(|status| (500..600).contains(&status)) || model_group || dropped {
        return Some(ModelRefusal::ServerError);
    }
    error.ends_with("finish_reason: content_filter").then_some(ModelRefusal::ContentRefused)
}

fn opened(frame: &Map<String, Value>) -> Option<ProgramEvent> {
    let item = ItemRef(text(frame, "toolCallId")?.to_owned());
    let name = text(frame, "toolName")?;
    let args = frame.get("args").cloned().unwrap_or(Value::Null);
    let kind = if name.starts_with(TOOL_PREFIX) {
        ItemKind::Tool { tool: name.to_owned() }
    } else {
        let line = args.get("command").and_then(Value::as_str).map_or_else(|| format!("{name} {args}"), str::to_owned);
        ItemKind::Command { line }
    };
    Some(ProgramEvent::ItemOpened { item, kind })
}

fn closed(frame: &Map<String, Value>) -> Option<ProgramEvent> {
    let item = ItemRef(text(frame, "toolCallId")?.to_owned());
    let content = frame.get("result").and_then(|result| result.get("content")).and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    let said = content.iter().filter_map(|block| block.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n");
    let errored = frame.get("isError").and_then(Value::as_bool) == Some(true);
    // shortcut: a block is told apart by the add-on's own wording in the result, until a recorded run shows Pi's exact shape.
    let outcome = if errored && said.contains(GATE_SAYS) { ItemOutcome::Blocked { why: said } } else { ItemOutcome::Done };
    Some(ProgramEvent::ItemClosed { item, outcome })
}
