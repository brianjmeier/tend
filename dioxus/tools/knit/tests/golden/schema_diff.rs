//! schema.diff: Says which tables and columns a branch's migrations change against main.
//!
//! Proposed by tidal-wren and locked in by you at 2026-01-05T09:00:00Z. Why: Reviewers ask which tables a branch changes.
//!
//! It is yours to write. It runs once it is built into Tend: put this folder under the checkout's
//! `dioxus/tools/`, name it in the workspace's dependencies, and list `toolset()` in the daemon's
//! catalog (`crates/tend-daemon/src/catalog.rs`). Until its body is written, every call is refused.

use std::sync::Arc;

use tend_sdk::{Answer, BoxFuture, Cx, Refusal, RefusalKind, Schema, Tool, ToolId, Toolset, ToolsetId, Value};

const ID: ToolId = ToolId::from_static("schema.diff");

pub fn toolset() -> Toolset {
    Toolset { id: ToolsetId::from_static("schema"), tools: vec![Arc::new(Knitted)], settings: Vec::new(), secrets: Vec::new() }
}

struct Knitted;

impl Tool for Knitted {
    fn id(&self) -> ToolId {
        ID
    }

    fn input(&self) -> Schema {
        Schema(serde_json::json!({
            "type": "object",
            "description": "Says which tables and columns a branch's migrations change against main.",
            "properties": {
                "branch": { "type": "string", "description": "The branch whose migrations are read" },
            },
            "required": ["branch"],
            "additionalProperties": false,
        }))
    }

    fn call<'a>(&'a self, _cx: &'a Cx, _input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async { Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "schema.diff is not written yet".to_owned() }) })
    }
}
