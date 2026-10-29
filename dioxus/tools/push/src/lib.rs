//! Push and squash from an agent's worktree. The push goes through `Cx::push` to the repository
//! port, the one push path: this tool never runs git to push. Squash rewrites the branch in the
//! caller's own worktree, found on the roster.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::FutureExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::world::{Branch, Command, CommitId};
use tend_sdk::{Answer, BoxFuture, Cx, Done, Hand, Push, Refusal, RefusalKind, Schema, SessionRef, Tool, ToolId, Toolset};

fn id(text: &str) -> ToolId {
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
    Toolset { tools: vec![Arc::new(PushTool), Arc::new(Squash)], settings: Vec::new(), secrets: Vec::new() }
}

pub async fn push(cx: &Cx, how: PushHow) -> Answer {
    cx.call(&id("push"), json!(how)).await
}

fn invalid(why: String) -> Answer {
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

/// What to squash: every commit of the caller's branch since it left `base`, as one commit with
/// `message`. The worktree is the caller's own as the roster has it; no path comes from the caller
/// (KI-5).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SquashHow {
    pub base: String,
    pub message: String,
}

pub async fn squash(cx: &Cx, how: SquashHow) -> Answer {
    cx.call(&id("squash"), json!(how)).await
}

struct Squash;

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
            match worktree(cx) {
                Ok(worktree) => squashed(cx, &worktree, &how).await.unwrap_or_else(|refusal| refusal),
                Err(refusal) => refusal,
            }
        }
        .boxed()
    }
}

/// The caller's worktree, as the roster has it now.
fn worktree(cx: &Cx) -> Result<PathBuf, Answer> {
    let Hand::Session(me) = &cx.caller().who else {
        return Err(Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "only a session squashes, in its own worktree".to_owned() }));
    };
    let why = format!("{me} holds no worktree to squash in");
    cx.roster()
        .find(&SessionRef::new(me.as_str()))
        .and_then(|entry| entry.worktree.clone())
        .ok_or(Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why }))
}

async fn squashed(cx: &Cx, worktree: &Path, how: &SquashHow) -> Result<Answer, Answer> {
    let fork = git(cx, worktree, &["merge-base", "HEAD", &how.base]).await?;
    git(cx, worktree, &["reset", "--soft", &fork]).await?;
    git(cx, worktree, &["commit", "--no-verify", "-m", &how.message]).await?;
    Ok(Answer::Done(Done::new("squashed", fork)))
}

/// Runs git in the worktree and answers its trimmed output; a failed run refuses with git's words.
async fn git(cx: &Cx, worktree: &Path, args: &[&str]) -> Result<String, Answer> {
    let output = cx.world().processes.run(Command::new("git", worktree).args(args.iter().copied())).await;
    if output.succeeded() {
        return Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned());
    }
    let why = format!("git {} failed: {}", args.first().copied().unwrap_or_default(), String::from_utf8_lossy(&output.stderr).trim());
    Err(Answer::Refused(Refusal { kind: RefusalKind::Invalid, why }))
}
