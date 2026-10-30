//! Squash in the caller's own worktree. It commits only through the git adapter's runner (P6),
//! never by spawning git in the worktree, so a worktree's own config never runs a program as the
//! daemon. No SDK verb reaches that runner yet, so a squash is refused, naming what it waits for.

use futures::FutureExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::world::Branch;
use tend_sdk::{Answer, BoxFuture, Cx, Hand, Refusal, RefusalKind, Schema, Tool, ToolId};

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
            "description": "Squash your branch into one commit on the point where it left base, in your worktree. Push it afterwards with a lease.",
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
            if let Err(error) = Branch::parse(&how.base) {
                return invalid(error.to_string());
            }
            let Hand::Session(me) = &cx.caller().who else {
                return Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "only a session squashes, in its own worktree".to_owned() });
            };
            // shortcut: refused until C5 and C7 carry a squash to P6's runner (K12's contract request); then this calls it.
            let why = format!("squash for {me} waits for the repository port to squash through its git runner; nothing was run");
            Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why })
        }
        .boxed()
    }
}
