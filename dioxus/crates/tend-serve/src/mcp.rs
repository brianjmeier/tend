//! The MCP endpoint the helper bridges an agent's program to. One JSON-RPC message per POST, so
//! nothing lives on a connection and a helper that redials after a restart or a handover picks up
//! where it was. Each session's tool listing carries a version, and its answer is encoded once per
//! version; the changes feed names a session's version when it opens and again only when that
//! session's own listing changes, never because the board or another session moved (R-356).

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper::StatusCode;
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tend_sdk::{McpTools, ToolId, ToolListing};
use tend_wire::next::{Answer, Refusal, RefusalKind, SessionId};
use tokio::sync::watch;

use crate::{BuildId, Reply, Snapshot, json_reply, ndjson, refused, reply, streaming};

/// The listing each session's own program last asked for, with its answer as sent. The daemon's
/// own reads of a listing are peeks and never land here.
#[derive(Clone)]
pub struct Listings {
    tools: Arc<dyn McpTools>,
    last: Arc<Mutex<HashMap<SessionId, Served>>>,
}

struct Served {
    listing: ToolListing,
    answer: Arc<str>,
}

impl Listings {
    /// True when the session's program last listed its tools without one it is served now: its
    /// row says it can't reach its tools. A program that has not listed yet is not judged.
    pub fn cannot_reach(&self, session: &SessionId) -> bool {
        let Some(last) = lock(&self.last).get(session).map(|served| served.listing.clone()) else {
            return false;
        };
        self.tools.list(session).tools.iter().any(|served| !last.tools.iter().any(|listed| listed.id == served.id))
    }
}

pub(crate) struct Endpoint {
    listings: Listings,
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
    pub(crate) fn new(tools: Arc<dyn McpTools>, build: BuildId) -> Endpoint {
        Endpoint { listings: Listings { tools, last: Arc::default() }, build }
    }

    pub(crate) fn listings(&self) -> Listings {
        self.listings.clone()
    }

    /// One message from `caller`'s program; nobody's message is refused unread.
    pub(crate) async fn message(&self, caller: Option<SessionId>, body: &[u8]) -> Reply {
        let Some(session) = caller else {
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
        let result: Result<Arc<str>, (i64, String)> = match message.method.as_str() {
            "initialize" => Ok(self.initialize(&message.params).to_string().into()),
            "ping" => Ok("{}".into()),
            "tools/list" => Ok(self.list(&session)),
            "tools/call" => self.call(&session, message.params).await.map(|called| called.to_string().into()),
            other => Err((NO_METHOD, format!("Tend serves no {other}"))),
        };
        match result {
            Ok(result) => {
                let body = format!(r#"{{"jsonrpc":"2.0","id":{id},"result":{result}}}"#);
                reply(StatusCode::OK, "application/json", Full::new(Bytes::from(body)).boxed())
            }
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

    /// The program's own listing: the one `Listings` answers from. Its answer is encoded once and
    /// sent again as long as the listing stays the same.
    fn list(&self, session: &SessionId) -> Arc<str> {
        let listing = self.listings.tools.list(session);
        let mut last = lock(&self.listings.last);
        if let Some(served) = last.get(session).filter(|served| served.listing == listing) {
            return served.answer.clone();
        }
        let answer: Arc<str> = shown(&listing).to_string().into();
        last.insert(session.clone(), Served { listing, answer: answer.clone() });
        answer
    }

    /// Runs a tool the session's listing holds now; any other name is refused `unknown`, naming
    /// the tools it does hold.
    async fn call(&self, session: &SessionId, params: Value) -> Result<Value, (i64, String)> {
        let params =
            serde_json::from_value::<CallParams>(params).map_err(|error| (INVALID_PARAMS, format!("tools/call takes {{name, arguments}}: {error}")))?;
        let peek = self.listings.tools.list(session);
        let answer = match peek.tools.iter().find(|listed| mcp_name(&listed.id) == params.name) {
            Some(listed) => self.listings.tools.call(session, &listed.id, params.arguments.unwrap_or_else(|| json!({}))).await,
            None => Answer::Refused(Refusal {
                kind: RefusalKind::Unknown { closest: peek.tools.iter().map(|listed| mcp_name(&listed.id)).collect() },
                why: format!("{} is not one of your tools", params.name),
            }),
        };
        let refused = matches!(answer, Answer::Refused(_));
        let value = serde_json::to_value(&answer).map_err(|error| (INVALID_PARAMS, format!("the answer could not be written: {error}")))?;
        Ok(tool_result(&value, refused))
    }

    /// The session's listing version now, then again whenever its listing changes. The board
    /// moving is only the wake to look: peeks, which never count as the program's listing.
    pub(crate) fn changes(&self, caller: Option<SessionId>, board: Option<watch::Receiver<Snapshot>>) -> Reply {
        let Some(session) = caller else {
            return unheld();
        };
        let tools = self.listings.tools.clone();
        let lines = async_stream::stream! {
            let mut board = board;
            if let Some(board) = board.as_mut() {
                board.borrow_and_update();
            }
            let mut told: Option<ToolListing> = None;
            loop {
                let listing = tools.list(&session);
                if told.as_ref() != Some(&listing) {
                    yield ndjson(&json!({ "version": version(&listing) }));
                    told = Some(listing);
                }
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
pub fn mcp_name(tool: &ToolId) -> String {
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

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tend_sdk::testing::FakeMcpTools;
    use tend_sdk::{Listed, Schema, ToolId, ToolListing};

    use super::*;

    // traces: D2 keep "its answer encoded once per version"
    #[test]
    fn a_listing_that_has_not_moved_is_answered_with_the_answer_already_encoded() {
        let echo = Listed { id: ToolId::parse("echo").unwrap(), input: Schema(json!({ "type": "object" })) };
        let endpoint = Endpoint::new(Arc::new(FakeMcpTools::new(ToolListing { tools: vec![echo] })), BuildId::from_static("build-7"));
        let session = SessionId::parse("s-quiet-heron").unwrap();

        let first = endpoint.list(&session);
        let again = endpoint.list(&session);

        assert!(Arc::ptr_eq(&first, &again), "an unchanged listing was encoded again");
    }
}
