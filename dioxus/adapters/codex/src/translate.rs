//! Codex's `app-server` traffic, one JSON-RPC line at a time, as semantic events. Each line is read
//! on its own: an item is named by the `id` its line carries, never by what came before.

use serde_json::{Map, Value};
use tend_programs::{At, ItemKind, ItemOutcome, ItemRef, ModelRefusal, ProgramEvent, ResumeToken, WindowName, provider_reason};

/// The name Tend's MCP server has in Codex's config.
pub(crate) const SERVER: &str = "tend";

/// The window a usage limit Codex names no window for is marked on, as today's TS names it.
const UNNAMED: &str = "usage";

pub(crate) fn translate(line: &str) -> Vec<ProgramEvent> {
    let Ok(Value::Object(frame)) = serde_json::from_str::<Value>(line) else {
        return Vec::new();
    };
    if let Some(thread) = frame.get("result").and_then(|result| result.get("thread")) {
        return resumable(thread).into_iter().collect();
    }
    if frame.contains_key("id") {
        return Vec::new();
    }
    let params = frame.get("params").and_then(Value::as_object).cloned().unwrap_or_default();
    match frame.get("method").and_then(Value::as_str) {
        Some("thread/started") => params.get("thread").and_then(resumable).into_iter().collect(),
        Some("turn/started") => vec![ProgramEvent::TurnStarted],
        Some("turn/completed") => turn_completed(&params),
        Some("item/started") if params.get("item").and_then(|item| item.get("type")).and_then(Value::as_str) == Some("contextCompaction") => {
            vec![ProgramEvent::Compacting]
        }
        Some("item/started") => params.get("item").and_then(Value::as_object).and_then(opened).into_iter().collect(),
        Some("item/agentMessage/delta") => delta(&params).into_iter().collect(),
        Some("item/completed") => params.get("item").and_then(Value::as_object).and_then(closed).into_iter().collect(),
        Some("thread/tokenUsage/updated") => usage(&params).into_iter().collect(),
        Some("account/rateLimits/updated") => spent(&params),
        Some("thread/compacted") => vec![ProgramEvent::SessionReset],
        _ => Vec::new(),
    }
}

fn text<'a>(frame: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    frame.get(key).and_then(Value::as_str)
}

fn resumable(thread: &Value) -> Option<ProgramEvent> {
    Some(ProgramEvent::Resumable(ResumeToken(thread.get("id")?.as_str()?.to_owned())))
}

/// A turn that ended on Codex's usage limit spends it; every turn ends.
fn turn_completed(params: &Map<String, Value>) -> Vec<ProgramEvent> {
    let error = params.get("turn").and_then(|turn| turn.get("error"));
    let limited = error.and_then(|error| error.get("codexErrorInfo")).and_then(Value::as_str) == Some("usageLimitExceeded");
    let reason = error.and_then(|error| error.get("message")).and_then(Value::as_str).and_then(provider_reason);
    let window = WindowName::parse(UNNAMED).unwrap_or_else(|_| unreachable!("a literal that passes the id grammar"));
    let refused = limited.then_some(ProgramEvent::ModelRefused(ModelRefusal::Spent { window, resets: None, reason }));
    refused.into_iter().chain([ProgramEvent::TurnEnded]).collect()
}

/// What kind of item Codex opened, or nothing for an item Tend does not follow (its reasoning, its
/// plan, the person's own words).
fn kind_of(item: &Map<String, Value>) -> Option<ItemKind> {
    let kind = match text(item, "type")? {
        "agentMessage" => ItemKind::Message,
        "commandExecution" => ItemKind::Command { line: text(item, "command")?.to_owned() },
        "mcpToolCall" if text(item, "server") == Some(SERVER) => ItemKind::Tool { tool: format!("mcp__{SERVER}__{}", text(item, "tool")?) },
        "mcpToolCall" => {
            ItemKind::Command { line: format!("{}/{} {}", text(item, "server")?, text(item, "tool")?, item.get("arguments").unwrap_or(&Value::Null)) }
        }
        "fileChange" => {
            let changes = item.get("changes").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
            let paths: Vec<&str> = changes.iter().filter_map(|change| change.get("path")?.as_str()).collect();
            ItemKind::Command { line: format!("apply_patch {}", paths.join(" ")) }
        }
        "webSearch" => ItemKind::Command { line: format!("web_search {}", text(item, "query").unwrap_or_default()) },
        _ => return None,
    };
    Some(kind)
}

fn opened(item: &Map<String, Value>) -> Option<ProgramEvent> {
    let kind = kind_of(item)?;
    Some(ProgramEvent::ItemOpened { item: ItemRef(text(item, "id")?.to_owned()), kind })
}

fn delta(params: &Map<String, Value>) -> Option<ProgramEvent> {
    let said = text(params, "delta").filter(|said| !said.is_empty())?;
    Some(ProgramEvent::TextDelta { item: ItemRef(text(params, "itemId")?.to_owned()), text: said.to_owned() })
}

/// An item Codex finished, `Blocked` when its own ask about it was declined.
fn closed(item: &Map<String, Value>) -> Option<ProgramEvent> {
    kind_of(item)?;
    let outcome = match text(item, "status") {
        Some("declined") => ItemOutcome::Blocked { why: "Codex's own ask about it was declined".to_owned() },
        _ => ItemOutcome::Done,
    };
    Some(ProgramEvent::ItemClosed { item: ItemRef(text(item, "id")?.to_owned()), outcome })
}

fn usage(params: &Map<String, Value>) -> Option<ProgramEvent> {
    let last = params.get("tokenUsage")?.get("last")?;
    let count = |key: &str| last.get(key).and_then(Value::as_u64);
    Some(ProgramEvent::Usage { input_tokens: count("inputTokens")?, output_tokens: count("outputTokens")? })
}

/// A window's name by its length, as today's TS names it (`5_hour`, `7_day`), else its slot.
fn window_name(minutes: Option<u64>, slot: &str) -> String {
    match minutes {
        Some(minutes) if minutes > 0 && minutes % 1440 == 0 => format!("{}_day", minutes / 1440),
        Some(minutes) if minutes > 0 && minutes % 60 == 0 => format!("{}_hour", minutes / 60),
        Some(minutes) if minutes > 0 => format!("{minutes}_minute"),
        _ => slot.to_owned(),
    }
}

/// Each of the account's windows Codex reports fully used is spent until the reset it names.
fn spent(params: &Map<String, Value>) -> Vec<ProgramEvent> {
    let limits = params.get("rateLimits");
    ["primary", "secondary"]
        .iter()
        .filter_map(|slot| {
            let window = limits?.get(*slot)?;
            (window.get("usedPercent")?.as_f64()? >= 100.0).then_some(())?;
            let name = WindowName::parse(window_name(window.get("windowDurationMins").and_then(Value::as_u64), slot)).ok()?;
            let resets = window.get("resetsAt").and_then(Value::as_i64).and_then(|seconds| At::from_second(seconds).ok());
            Some(ProgramEvent::ModelRefused(ModelRefusal::Spent { window: name, resets, reason: None }))
        })
        .collect()
}
