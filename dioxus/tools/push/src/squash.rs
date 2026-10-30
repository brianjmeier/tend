//! Squash the caller's own worktree through `Cx::squash`, which the runtime sends to the
//! repository port (P6's git runner): this tool never spawns git in the worktree, so a worktree's
//! own config never runs a program as the daemon.

use futures::FutureExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::world::Branch;
use tend_sdk::{Answer, BoxFuture, Cx, Schema, Tool, ToolId};

use crate::{id, invalid};

/// What to squash: every commit of the caller's branch since it left `base`, as one commit with
/// `message`. No path comes from the caller (KI-5): the worktree is the caller's own, found by its id.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SquashHow {
    pub base: String,
    pub message: String,
}

pub async fn squash(cx: &Cx, how: SquashHow) -> Answer {
    cx.call(&id("squash"), json!(how)).await
}

pub(crate) struct Squash;

impl Tool for Squash {
    fn id(&self) -> ToolId {
        id("squash")
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "description": "Squash your branch into one commit on the point where it left base (as last fetched); answers that commit. Push it afterwards with a lease.",
            "properties": { "base": { "type": "string" }, "message": { "type": "string" } },
            "required": ["base", "message"],
            "additionalProperties": false,
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let how: SquashHow = match serde_json::from_value(input) {
                Ok(how) => how,
                Err(error) => return invalid(format!("squash takes a base and a message: {error}")),
            };
            match Branch::parse(&how.base) {
                Ok(base) => cx.squash(base, how.message).await,
                Err(error) => invalid(error.to_string()),
            }
        }
        .boxed()
    }
}
