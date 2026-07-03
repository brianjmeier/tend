// tend_name.rs
//
// `tend_session_suggest_name` — a tiny, free, LOCAL session-name generator.
// Given some context (a PR title and/or a branch and/or a prompt), it asks the
// local ollama gemma model for a short, descriptive session name (<= ~4 words,
// kebab-case). This is an OPTIONAL convenience the user triggers from the
// "✨ name" button in the new-session flow — it is NEVER auto-run and MUST NOT
// block session creation. On any failure it returns an error, which dispatch
// maps to `{ ok: false, … }`; the renderer simply leaves the prompt untouched.
//
// The model call is OpenAI-compatible (`POST /v1/chat/completions`) against the
// ollama endpoint the `ollama-provider` pi extension also targets
// (127.0.0.1:11434, model "gemma4:latest"). To keep the crate dependency-free
// (serve mode is likewise hand-rolled `std::net`), the HTTP POST is implemented
// directly on `std::net::TcpStream` with a bounded connect/read timeout and a
// small `max_tokens` cap, so a stalled or down model degrades quickly instead
// of hanging the IPC thread.

use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

use serde_json::{json, Value};

const DEFAULT_OLLAMA_HOST: &str = "127.0.0.1:11434";
const DEFAULT_OLLAMA_MODEL: &str = "gemma4:latest";
/// Keep the call bounded so a slow/absent model never blocks session creation.
const CONNECT_TIMEOUT: Duration = Duration::from_millis(1500);
const IO_TIMEOUT: Duration = Duration::from_secs(8);
/// A session name is a handful of tokens — no need to let the model ramble.
const MAX_TOKENS: u32 = 24;
/// Guard against a runaway response body.
const MAX_RESPONSE_BYTES: usize = 64 * 1024;

const SYSTEM_PROMPT: &str = "You name coding sessions. Return ONLY a short, descriptive session name of at most 4 words in kebab-case (lowercase words joined by hyphens). No quotes, no punctuation, no prose, no explanation.";

#[derive(Debug)]
pub struct NameError {
    pub code: String,
    pub message: String,
}

impl NameError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

/// Entry point wired into `dispatch_tend`. Builds the model request from the
/// supplied context, performs the (local) HTTP call, and returns
/// `{ "name": "<kebab-name>" }`.
pub fn suggest_session_name(request: &Value) -> Result<Value, NameError> {
    let context = name_context(request)?;
    let body = chat_request_body(&context);
    let host = std::env::var("PI_TEND_OLLAMA_HOST")
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| DEFAULT_OLLAMA_HOST.to_string());
    let raw = post_chat_completions(&host, &body)?;
    let name = parse_session_name(&raw)?;
    Ok(json!({ "name": name }))
}

/// The user-visible context. At least one field must be present, otherwise there
/// is nothing to name and we fail fast (rather than asking the model to invent
/// something from nothing).
#[derive(Debug)]
struct NameContext {
    pr_title: Option<String>,
    branch: Option<String>,
    prompt: Option<String>,
}

fn name_context(request: &Value) -> Result<NameContext, NameError> {
    let context = request.get("context").unwrap_or(request);
    let pr_title = trimmed_field(context, "prTitle");
    let branch = trimmed_field(context, "branch");
    let prompt = trimmed_field(context, "prompt");
    if pr_title.is_none() && branch.is_none() && prompt.is_none() {
        return Err(NameError::new(
            "INVALID_REQUEST",
            "context must include at least one of prTitle, branch, or prompt",
        ));
    }
    Ok(NameContext {
        pr_title,
        branch,
        prompt,
    })
}

fn trimmed_field(value: &Value, field: &str) -> Option<String> {
    value
        .get(field)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

/// Build the OpenAI-compatible chat-completions request body. The user message
/// is a compact, labeled description of the work so the model has the same
/// signal regardless of which context fields were supplied.
fn chat_request_body(context: &NameContext) -> Value {
    let mut lines = Vec::new();
    if let Some(title) = &context.pr_title {
        lines.push(format!("PR title: {title}"));
    }
    if let Some(branch) = &context.branch {
        lines.push(format!("Branch: {branch}"));
    }
    if let Some(prompt) = &context.prompt {
        lines.push(format!("Task: {prompt}"));
    }
    let user = lines.join("\n");
    let model = std::env::var("PI_TEND_OLLAMA_MODEL")
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| DEFAULT_OLLAMA_MODEL.to_string());
    json!({
        "model": model,
        "stream": false,
        "max_tokens": MAX_TOKENS,
        "temperature": 0.2,
        "messages": [
            { "role": "system", "content": SYSTEM_PROMPT },
            { "role": "user", "content": user }
        ]
    })
}

/// Minimal HTTP/1.1 POST to the local ollama OpenAI-compatible endpoint. Returns
/// the raw response body (JSON text). Bounded by connect/read timeouts so a
/// missing or hung model surfaces an error quickly instead of stalling the IPC
/// thread.
fn post_chat_completions(host: &str, body: &Value) -> Result<String, NameError> {
    let addr = host
        .to_socket_addrs()
        .map_err(|error| {
            NameError::new("NAME_MODEL_UNREACHABLE", format!("invalid ollama host: {error}"))
        })?
        .next()
        .ok_or_else(|| {
            NameError::new("NAME_MODEL_UNREACHABLE", "ollama host did not resolve")
        })?;
    let mut stream = TcpStream::connect_timeout(&addr, CONNECT_TIMEOUT).map_err(|error| {
        NameError::new(
            "NAME_MODEL_UNREACHABLE",
            format!("could not reach local model at {host}: {error}"),
        )
    })?;
    let _ = stream.set_read_timeout(Some(IO_TIMEOUT));
    let _ = stream.set_write_timeout(Some(IO_TIMEOUT));

    let payload = serde_json::to_vec(body)
        .map_err(|error| NameError::new("NAME_REQUEST_INVALID", error.to_string()))?;
    let mut request = Vec::new();
    request.extend_from_slice(b"POST /v1/chat/completions HTTP/1.1\r\n");
    request.extend_from_slice(format!("Host: {host}\r\n").as_bytes());
    request.extend_from_slice(b"Content-Type: application/json\r\n");
    request.extend_from_slice(b"Authorization: Bearer ollama\r\n");
    request.extend_from_slice(b"Accept: application/json\r\n");
    request.extend_from_slice(b"Connection: close\r\n");
    request.extend_from_slice(format!("Content-Length: {}\r\n", payload.len()).as_bytes());
    request.extend_from_slice(b"\r\n");
    request.extend_from_slice(&payload);

    stream.write_all(&request).map_err(|error| {
        NameError::new("NAME_MODEL_UNREACHABLE", format!("write failed: {error}"))
    })?;

    let mut raw = Vec::new();
    let mut buf = [0u8; 8192];
    loop {
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                raw.extend_from_slice(&buf[..n]);
                if raw.len() > MAX_RESPONSE_BYTES {
                    break;
                }
            }
            Err(error) => {
                return Err(NameError::new(
                    "NAME_MODEL_TIMEOUT",
                    format!("read failed: {error}"),
                ));
            }
        }
    }

    let text = String::from_utf8_lossy(&raw);
    let (status, body) = split_http_response(&text)?;
    if !(200..300).contains(&status) {
        return Err(NameError::new(
            "NAME_MODEL_FAILED",
            format!("local model returned HTTP {status}"),
        ));
    }
    Ok(body.to_string())
}

/// Split an HTTP/1.1 response into (status_code, body). Tolerates the body being
/// the remainder after the first blank line.
fn split_http_response(text: &str) -> Result<(u16, &str), NameError> {
    let mut parts = text.splitn(2, "\r\n\r\n");
    let head = parts.next().unwrap_or("");
    let body = parts.next().unwrap_or("");
    let status_line = head.lines().next().unwrap_or("");
    let status = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|code| code.parse::<u16>().ok())
        .ok_or_else(|| {
            NameError::new("NAME_MODEL_FAILED", "could not parse model HTTP status")
        })?;
    Ok((status, body))
}

/// Parse the OpenAI-compatible response body and sanitize the model's answer
/// into a single kebab-case session name. Defends against the model adding
/// quotes, prose, or multiple lines.
fn parse_session_name(raw: &str) -> Result<String, NameError> {
    let parsed = serde_json::from_str::<Value>(raw).map_err(|error| {
        NameError::new(
            "NAME_MODEL_INVALID",
            format!("model response was not JSON: {error}"),
        )
    })?;
    let content = parsed
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|choices| choices.first())
        .and_then(|choice| choice.get("message"))
        .and_then(|message| message.get("content"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let name = sanitize_name(content);
    if name.is_empty() {
        return Err(NameError::new(
            "NAME_MODEL_EMPTY",
            "model did not return a usable name",
        ));
    }
    Ok(name)
}

/// Reduce arbitrary model text to a clean kebab-case slug of at most 4 words.
fn sanitize_name(content: &str) -> String {
    // Take the first non-empty line — models sometimes add a trailing
    // explanation on a second line.
    let line = content
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("");
    let mut words: Vec<String> = Vec::new();
    let mut current = String::new();
    for ch in line.chars() {
        if ch.is_ascii_alphanumeric() {
            current.push(ch.to_ascii_lowercase());
        } else if !current.is_empty() {
            words.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        words.push(current);
    }
    words.truncate(4);
    words.join("-")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_at_least_one_context_field() {
        let err = name_context(&json!({ "context": {} })).expect_err("empty context rejected");
        assert_eq!(err.code, "INVALID_REQUEST");
    }

    #[test]
    fn accepts_context_at_request_root_or_nested() {
        let nested = name_context(&json!({ "context": { "branch": "fix/rls" } }))
            .expect("nested context parses");
        assert_eq!(nested.branch.as_deref(), Some("fix/rls"));

        let root = name_context(&json!({ "prompt": "review the auth flow" }))
            .expect("root context parses");
        assert_eq!(root.prompt.as_deref(), Some("review the auth flow"));
    }

    #[test]
    fn ignores_blank_context_fields() {
        let err = name_context(&json!({ "context": { "branch": "   ", "prompt": "" } }))
            .expect_err("blank-only context rejected");
        assert_eq!(err.code, "INVALID_REQUEST");
    }

    #[test]
    fn builds_labeled_user_message_and_bounded_request() {
        let context = name_context(&json!({
            "context": { "prTitle": "Fix RLS bypass", "branch": "fix/rls", "prompt": "review this" }
        }))
        .expect("context parses");
        let body = chat_request_body(&context);

        assert_eq!(body["model"], DEFAULT_OLLAMA_MODEL);
        assert_eq!(body["stream"], false);
        assert_eq!(body["max_tokens"], MAX_TOKENS);

        let messages = body["messages"].as_array().expect("messages array");
        assert_eq!(messages.len(), 2);
        assert_eq!(messages[0]["role"], "system");
        assert_eq!(messages[0]["content"], SYSTEM_PROMPT);
        assert_eq!(messages[1]["role"], "user");
        let user = messages[1]["content"].as_str().expect("user content");
        assert!(user.contains("PR title: Fix RLS bypass"));
        assert!(user.contains("Branch: fix/rls"));
        assert!(user.contains("Task: review this"));
    }

    #[test]
    fn user_message_only_includes_supplied_fields() {
        let context = name_context(&json!({ "context": { "branch": "feat/widget" } }))
            .expect("context parses");
        let body = chat_request_body(&context);
        let user = body["messages"][1]["content"].as_str().expect("user content");
        assert_eq!(user, "Branch: feat/widget");
    }

    #[test]
    fn parses_kebab_name_from_chat_completion() {
        let raw = json!({
            "choices": [
                { "message": { "role": "assistant", "content": "rls-policy-review\n" } }
            ]
        })
        .to_string();
        let name = parse_session_name(&raw).expect("name parses");
        assert_eq!(name, "rls-policy-review");
    }

    #[test]
    fn sanitizes_quotes_prose_and_extra_words() {
        // Model added quotes, capitalization, and a trailing explanation.
        let name = sanitize_name("\"Fix The Auth Bug Now Please\"\nThis names the work.");
        assert_eq!(name, "fix-the-auth-bug");
    }

    #[test]
    fn sanitizes_underscores_and_slashes_into_hyphens() {
        assert_eq!(sanitize_name("feat/new_widget"), "feat-new-widget");
    }

    #[test]
    fn empty_model_content_is_an_error() {
        let raw = json!({ "choices": [ { "message": { "content": "   " } } ] }).to_string();
        let err = parse_session_name(&raw).expect_err("empty content rejected");
        assert_eq!(err.code, "NAME_MODEL_EMPTY");
    }

    #[test]
    fn non_json_model_body_is_an_error() {
        let err = parse_session_name("<html>down</html>").expect_err("non-json rejected");
        assert_eq!(err.code, "NAME_MODEL_INVALID");
    }

    #[test]
    fn splits_http_status_and_body() {
        let (status, body) =
            split_http_response("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{\"ok\":true}")
                .expect("split ok");
        assert_eq!(status, 200);
        assert_eq!(body, "{\"ok\":true}");
    }

    #[test]
    fn flags_non_2xx_http_status() {
        let (status, _) = split_http_response("HTTP/1.1 500 Internal Server Error\r\n\r\noops")
            .expect("split ok");
        assert!(!(200..300).contains(&status));
    }
}
