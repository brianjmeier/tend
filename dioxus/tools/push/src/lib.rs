//! Push and squash from an agent's worktree. The push goes through `Cx::push` to the repository
//! port, the one push path: this tool never runs git to push, and names no worktree: the runtime
//! pushes the one its caller holds, found by the caller's id. Squash goes the same way, through
//! `Cx::squash`.

mod squash;

use std::sync::Arc;

use futures::FutureExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::world::{Branch, CommitId};
use tend_sdk::{Answer, BoxFuture, Cx, Push, Refusal, RefusalKind, Schema, Tool, ToolId, Toolset, ToolsetId};

pub use squash::{SquashHow, squash};

pub(crate) fn id(text: &str) -> ToolId {
    text.parse().unwrap_or_else(|error| unreachable!("{error}"))
}

/// What to push: the caller's worktree head to `branch`, and with `lease`, only while the remote
/// branch still stands at that commit (a force-with-lease); without one, only a fast-forward.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PushHow {
    pub branch: String,
    pub lease: Option<String>,
}

pub fn toolset() -> Toolset {
    Toolset { id: ToolsetId::from_static("push"), tools: vec![Arc::new(PushTool), Arc::new(squash::Squash)], settings: Vec::new(), secrets: Vec::new() }
}

pub async fn push(cx: &Cx, how: PushHow) -> Answer {
    cx.call(&id("push"), json!(how)).await
}

pub(crate) fn invalid(why: String) -> Answer {
    Answer::Refused(Refusal { kind: RefusalKind::Invalid, why })
}

struct PushTool;

impl Tool for PushTool {
    fn id(&self) -> ToolId {
        id("push")
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "description": "Push your worktree's head to a branch. With lease (a commit), the push replaces the branch only while it still stands there; without, it only fast-forwards.",
            "properties": { "branch": { "type": "string" }, "lease": { "type": ["string", "null"] } },
            "required": ["branch"],
            "additionalProperties": false,
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let how: PushHow = match serde_json::from_value(input) {
                Ok(how) => how,
                Err(error) => return invalid(format!("push takes a branch and an optional lease: {error}")),
            };
            let to = match Branch::parse(&how.branch) {
                Ok(branch) => branch.refname(),
                Err(error) => return invalid(error.to_string()),
            };
            let lease = match how.lease.as_deref().map(CommitId::parse).transpose() {
                Ok(lease) => lease,
                Err(error) => return invalid(error.to_string()),
            };
            cx.push(Push { to, lease }).await
        }
        .boxed()
    }
}

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches};

    use super::{PushHow, squash::SquashHow, toolset};

    #[test]
    fn push_and_squash_declare_the_input_they_decode() {
        let inputs = [("push", input::<PushHow>()), ("squash", input::<SquashHow>())];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }
}
