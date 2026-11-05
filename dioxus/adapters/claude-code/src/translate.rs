//! Claude Code's `stream-json` traffic, one line at a time, as semantic events. Each line is read on
//! its own: an item is named by what the line carries (an assistant event's `uuid`, a tool use's
//! `id`), never by what came before.

use serde_json::{Map, Value};
use tend_programs::{At, ItemKind, ItemOutcome, ItemRef, ModelRefusal, ProgramEvent, ResumeToken, WindowName, provider_reason};

/// Tend's MCP server is named `tend_` and a token of this many bytes in hex, drawn per launch, so
/// its tools are `mcp__tend_<token>__<tool>`.
pub(crate) const SERVER_PREFIX: &str = "tend_";
pub(crate) const TOKEN_BYTES: usize = 8;

/// Whether `tool` is one of Tend's: its server's name is `tend_` and a token as a launch draws it.
fn is_tends(tool: &str) -> bool {
    let Some(named) = tool.strip_prefix("mcp__").and_then(|tool| tool.strip_prefix(SERVER_PREFIX)) else { return false };
    let (token, rest) = named.split_at_checked(TOKEN_BYTES * 2).unwrap_or_default();
    rest.starts_with("__") && token.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Claude Code's own tools that run one of its agents.
const AGENT_TOOLS: [&str; 2] = ["Task", "Agent"];
/// The window an account's usage limit counts over when Claude Code names none.
const UNNAMED_WINDOW: &str = "usage";

pub(crate) fn translate(line: &str) -> Vec<ProgramEvent> {
    let Ok(Value::Object(frame)) = serde_json::from_str::<Value>(line) else {
        return Vec::new();
    };
    match text(&frame, "type") {
        Some("system") => system(&frame),
        Some("user") => user(&frame),
        Some("assistant") => assistant(&frame),
        Some("result") => result(&frame),
        Some("rate_limit_event") => rate_limit(&frame).into_iter().collect(),
        _ => Vec::new(),
    }
}

fn text<'a>(frame: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    frame.get(key).and_then(Value::as_str)
}

fn system(frame: &Map<String, Value>) -> Vec<ProgramEvent> {
    match text(frame, "subtype") {
        Some("init") => text(frame, "session_id").map(|id| ProgramEvent::Resumable(ResumeToken(id.to_owned()))).into_iter().collect(),
        Some("status") if text(frame, "status") == Some("compacting") => vec![ProgramEvent::Compacting],
        Some("status") if text(frame, "compact_result") == Some("failed") => vec![ProgramEvent::CompactionFailed],
        Some("compact_boundary") => vec![ProgramEvent::SessionReset],
        Some("task_notification") => reported(frame).into_iter().collect(),
        _ => Vec::new(),
    }
}

/// An agent's report closes its item; a background agent's comes after its turn ends.
fn reported(frame: &Map<String, Value>) -> Option<ProgramEvent> {
    let item = ItemRef(text(frame, "tool_use_id")?.to_owned());
    Some(ProgramEvent::ItemClosed { item, outcome: ItemOutcome::Done })
}

/// The person's words echoed back as the program reads them start its turn; a tool's result closes
/// the item that called it, except an agent's (`agentId`), which its report closes.
fn user(frame: &Map<String, Value>) -> Vec<ProgramEvent> {
    let content = frame.get("message").and_then(|message| message.get("content"));
    let blocks = content.and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    let agent = frame.get("tool_use_result").and_then(|result| result.get("agentId")).is_some();
    let results: Vec<ProgramEvent> = if agent { Vec::new() } else { blocks.iter().filter_map(tool_result).collect() };
    let echoed = frame.get("isReplay").and_then(Value::as_bool) == Some(true);
    if results.is_empty() && echoed { vec![ProgramEvent::TurnStarted] } else { results }
}

fn tool_result(block: &Value) -> Option<ProgramEvent> {
    if block.get("type").and_then(Value::as_str) != Some("tool_result") {
        return None;
    }
    let item = ItemRef(block.get("tool_use_id")?.as_str()?.to_owned());
    let said = words(block.get("content"));
    let errored = block.get("is_error").and_then(Value::as_bool) == Some(true);
    // A hook's refusal reads `PreToolUse:<tool> hook error: <why>` (recorded at 2.1.314).
    let blocked = errored && (said.contains("PreToolUse") || said.contains("onFailure"));
    let outcome = if blocked { ItemOutcome::Blocked { why: said } } else { ItemOutcome::Done };
    Some(ProgramEvent::ItemClosed { item, outcome })
}

/// A block's text: a string, or the text of each text block in a list.
fn words(content: Option<&Value>) -> String {
    match content {
        Some(Value::String(said)) => said.clone(),
        Some(Value::Array(blocks)) => blocks.iter().filter_map(|block| block.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

fn assistant(frame: &Map<String, Value>) -> Vec<ProgramEvent> {
    if let Some(error) = text(frame, "error") {
        let said = words(frame.get("message").and_then(|message| message.get("content")));
        return refusal_of_error(error, &said).map(ProgramEvent::ModelRefused).into_iter().collect();
    }
    let blocks = frame.get("message").and_then(|message| message.get("content")).and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    let said: Vec<&str> =
        blocks.iter().filter(|block| block.get("type").and_then(Value::as_str) == Some("text")).filter_map(|block| block.get("text")?.as_str()).collect();
    let mut events = Vec::new();
    if let (false, Some(uuid)) = (said.is_empty(), text(frame, "uuid")) {
        let item = ItemRef(uuid.to_owned());
        events.push(ProgramEvent::ItemOpened { item: item.clone(), kind: ItemKind::Message });
        events.push(ProgramEvent::TextDelta { item: item.clone(), text: said.concat() });
        events.push(ProgramEvent::ItemClosed { item, outcome: ItemOutcome::Done });
    }
    events.extend(blocks.iter().filter_map(tool_use));
    events
}

fn tool_use(block: &Value) -> Option<ProgramEvent> {
    if block.get("type").and_then(Value::as_str) != Some("tool_use") {
        return None;
    }
    let item = ItemRef(block.get("id")?.as_str()?.to_owned());
    let name = block.get("name")?.as_str()?;
    let input = block.get("input").cloned().unwrap_or(Value::Null);
    let kind = if is_tends(name) {
        ItemKind::Tool { tool: name.to_owned() }
    } else if AGENT_TOOLS.contains(&name) {
        let named = ["description", "subagent_type"].iter().find_map(|key| input.get(key).and_then(Value::as_str));
        ItemKind::Agent { name: named.unwrap_or(name).to_owned() }
    } else {
        let line = input.get("command").and_then(Value::as_str).map_or_else(|| format!("{name} {input}"), str::to_owned);
        ItemKind::Command { line }
    };
    Some(ProgramEvent::ItemOpened { item, kind })
}

/// The error an assistant event names when the model did not answer, with what it `said`: a
/// `rate_limit` is the account's usage spent, its first clause the provider's reason.
fn refusal_of_error(error: &str, said: &str) -> Option<ModelRefusal> {
    match error {
        "authentication_failed" => Some(ModelRefusal::SignedOut),
        "billing_error" => Some(ModelRefusal::SpendLimit),
        "rate_limit" => {
            let window = WindowName::parse(UNNAMED_WINDOW).unwrap_or_else(|_| unreachable!("a literal that passes the id grammar"));
            Some(ModelRefusal::Spent { window, resets: None, reason: provider_reason(said) })
        }
        "server_error" => Some(ModelRefusal::ServerError),
        "overloaded" => Some(ModelRefusal::Overloaded),
        _ => None,
    }
}

fn result(frame: &Map<String, Value>) -> Vec<ProgramEvent> {
    let mut events = Vec::new();
    if text(frame, "stop_reason") == Some("refusal") {
        events.push(ProgramEvent::ModelRefused(ModelRefusal::ContentRefused));
    }
    let usage = frame.get("usage");
    let count = |key: &str| usage.and_then(|usage| usage.get(key)).and_then(Value::as_u64);
    if let (Some(input_tokens), Some(output_tokens)) = (count("input_tokens"), count("output_tokens")) {
        events.push(ProgramEvent::Usage { input_tokens, output_tokens });
    }
    events.push(ProgramEvent::TurnEnded);
    events
}

/// A limit Claude Code reports as `rejected` spends its window until the reset it names; a warning
/// is not a refusal.
fn rate_limit(frame: &Map<String, Value>) -> Option<ProgramEvent> {
    let info = frame.get("rate_limit_info")?;
    if info.get("status").and_then(Value::as_str) != Some("rejected") {
        return None;
    }
    let window = WindowName::parse(info.get("rateLimitType").and_then(Value::as_str).unwrap_or("unnamed")).ok()?;
    let resets = info.get("resetsAt").and_then(Value::as_i64).and_then(|seconds| At::from_second(seconds).ok());
    Some(ProgramEvent::ModelRefused(ModelRefusal::Spent { window, resets, reason: None }))
}
