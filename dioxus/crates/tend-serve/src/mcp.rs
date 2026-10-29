//! The MCP endpoint the helper bridges an agent's program to. One JSON-RPC message per POST, so
//! nothing lives on a connection and a helper that redials after a restart or a handover picks up
//! where it was. Each session's tool listing carries a version; the changes feed names the
//! version again on every board change, so the helper can tell its program until it lists anew.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use hyper::StatusCode;
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tend_sdk::{McpTools, ToolId, ToolListing};
use tend_wire::next::{Answer, SessionId};
use tokio::sync::watch;

use crate::{BuildId, Reply, Snapshot, json_reply, ndjson, refused, reply, streaming};

/// Who an agent's credential speaks for. The root fills it from the sessions that launched the
/// programs; a credential no session holds speaks for nobody.
pub trait Speakers: Send + Sync {
    fn speaker(&self, credential: &str) -> Option<SessionId>;
}

/// The listing each session's own program last asked for. The daemon's own reads of a listing
/// are peeks and never land here.
#[derive(Clone)]
pub struct Listings {
    tools: Arc<dyn McpTools>,
    last: Arc<Mutex<HashMap<SessionId, ToolListing>>>,
}

impl Listings {
    /// True when the session's program last listed its tools without one it is served now: its
    /// row says it can't reach its tools. A program that has not listed yet is not judged.
    pub fn cannot_reach(&self, session: &SessionId) -> bool {
        let Some(last) = lock(&self.last).get(session).cloned() else {
            return false;
        };
        self.tools.list(session).tools.iter().any(|served| !last.tools.iter().any(|listed| listed.id == served.id))
    }
}

pub(crate) struct Endpoint {
    listings: Listings,
    speakers: Arc<dyn Speakers>,
    build: BuildId,
}

/// A JSON-RPC message from the program, refused whole when it carries a field JSON-RPC does not
/// name.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Message {
    jsonrpc: String,
    #[serde(default)]
    id: Option<Value>,
    method: String,
    #[serde(default)]
    params: Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CallParams {
    name: String,
    #[serde(default)]
    arguments: Option<Value>,
    #[serde(rename = "_meta", default)]
    _meta: Option<Value>,
}

const PARSE_ERROR: i64 = -32700;
const INVALID_REQUEST: i64 = -32600;
const NO_METHOD: i64 = -32601;
const INVALID_PARAMS: i64 = -32602;
const PROTOCOL: &str = "2025-06-18";

impl Endpoint {
    pub(crate) fn new(tools: Arc<dyn McpTools>, speakers: Arc<dyn Speakers>, build: BuildId) -> Endpoint {
        Endpoint { listings: Listings { tools, last: Arc::default() }, speakers, build }
    }

    pub(crate) fn listings(&self) -> Listings {
        self.listings.clone()
    }

    fn speaker(&self, credential: Option<&str>) -> Option<SessionId> {
        credential.and_then(|credential| self.speakers.speaker(credential))
    }

    pub(crate) async fn message(&self, credential: Option<&str>, body: &[u8]) -> Reply {
        let Some(session) = self.speaker(credential) else {
            return unheld();
        };
        let message = match serde_json::from_slice::<Value>(body) {
            Err(error) => return rpc_error(&Value::Null, PARSE_ERROR, &format!("not JSON: {error}")),
            Ok(value) => match serde_json::from_value::<Message>(value) {
                Ok(message) if message.jsonrpc == "2.0" => message,
                Ok(_) => return rpc_error(&Value::Null, INVALID_REQUEST, "jsonrpc must be \"2.0\""),
                Err(error) => return rpc_error(&Value::Null, INVALID_REQUEST, &format!("not a JSON-RPC message: {error}")),
            },
        };
        let Some(id) = message.id else {
            return reply(StatusCode::ACCEPTED, "application/json", http_body_util::BodyExt::boxed(http_body_util::Empty::new()));
        };
        let result = match message.method.as_str() {
            "initialize" => Ok(self.initialize(&message.params)),
            "ping" => Ok(json!({})),
            "tools/list" => Ok(self.list(&session)),
            "tools/call" => self.call(&session, message.params).await,
            other => Err((NO_METHOD, format!("Tend serves no {other}"))),
        };
        match result {
            Ok(result) => json_reply(StatusCode::OK, &json!({ "jsonrpc": "2.0", "id": id, "result": result })),
            Err((code, words)) => rpc_error(&id, code, &words),
        }
    }

    fn initialize(&self, params: &Value) -> Value {
        let protocol = params.get("protocolVersion").and_then(Value::as_str).unwrap_or(PROTOCOL);
        json!({
            "protocolVersion": protocol,
            "capabilities": { "tools": { "listChanged": true } },
            "serverInfo": { "name": "tend", "version": self.build.as_str() },
        })
    }

    /// The program's own listing: the one `Listings` answers from.
    fn list(&self, session: &SessionId) -> Value {
        let listing = self.listings.tools.list(session);
        let shown = shown(&listing);
        lock(&self.listings.last).insert(session.clone(), listing);
        shown
    }

    async fn call(&self, session: &SessionId, params: Value) -> Result<Value, (i64, String)> {
        let params =
            serde_json::from_value::<CallParams>(params).map_err(|error| (INVALID_PARAMS, format!("tools/call takes {{name, arguments}}: {error}")))?;
        let peek = self.listings.tools.list(session);
        let tool = match peek.tools.iter().find(|listed| mcp_name(&listed.id) == params.name) {
            Some(listed) => listed.id.clone(),
            None => match ToolId::parse(params.name.as_str()) {
                Ok(tool) => tool,
                Err(error) => return Ok(tool_result(&json!({ "refused": { "kind": "invalid", "why": error.to_string() } }), true)),
            },
        };
        let answer = self.listings.tools.call(session, &tool, params.arguments.unwrap_or_else(|| json!({}))).await;
        let refused = matches!(answer, Answer::Refused(_));
        let value = serde_json::to_value(&answer).map_err(|error| (INVALID_PARAMS, format!("the answer could not be written: {error}")))?;
        Ok(tool_result(&value, refused))
    }

    /// The session's listing version now, then again on every board change: peeks, which never
    /// count as the program's listing.
    pub(crate) fn changes(&self, credential: Option<&str>, board: Option<watch::Receiver<Snapshot>>) -> Reply {
        let Some(session) = self.speaker(credential) else {
            return unheld();
        };
        let tools = self.listings.tools.clone();
        let lines = async_stream::stream! {
            let mut board = board;
            if let Some(board) = board.as_mut() {
                board.borrow_and_update();
            }
            loop {
                yield ndjson(&json!({ "version": version(&tools.list(&session)) }));
                match board.as_mut() {
                    Some(board) => {
                        if board.changed().await.is_err() {
                            break;
                        }
                    }
                    None => futures::future::pending::<()>().await,
                }
            }
        };
        streaming(lines)
    }
}

/// A tool's MCP name: its id with `.` and `:` as `_`, since programs refuse other names.
fn mcp_name(tool: &ToolId) -> String {
    tool.as_str().replace(['.', ':'], "_")
}

fn shown(listing: &ToolListing) -> Value {
    let tools: Vec<Value> = listing.tools.iter().map(|listed| json!({ "name": mcp_name(&listed.id), "inputSchema": listed.input.0 })).collect();
    json!({ "tools": tools, "_meta": { "tend/version": version(listing) } })
}

/// Names a listing by what it holds, so two daemons serving the same tools agree on it.
fn version(listing: &ToolListing) -> String {
    let mut hash = Sha256::new();
    for listed in &listing.tools {
        hash.update(listed.id.as_str());
        hash.update([0]);
        hash.update(listed.input.0.to_string());
        hash.update([0]);
    }
    hash.finalize().iter().take(8).map(|byte| format!("{byte:02x}")).collect()
}

fn tool_result(answer: &Value, refused: bool) -> Value {
    json!({ "content": [{ "type": "text", "text": answer.to_string() }], "structuredContent": answer, "isError": refused })
}

fn unheld() -> Reply {
    refused(StatusCode::UNAUTHORIZED, "denied", "Tend's MCP endpoint speaks only for a session, by the credential its launch gave it")
}

fn rpc_error(id: &Value, code: i64, words: &str) -> Reply {
    json_reply(StatusCode::OK, &json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": words } }))
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
