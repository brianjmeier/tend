//! Tools and toolsets: what an agent or a rule calls, the shape of its input, and the settings and
//! secrets a toolset declares.

use std::sync::Arc;
use std::time::Duration;

use futures::future::{self, Either};
use serde_json::Value;
use tend_wire::next::{Answer, Control, Refusal, RefusalKind, SettingId};

use crate::{BoxFuture, Cx, ToolId};

/// The JSON Schema of a tool's input, as MCP lists it; its `description` is what agents read.
#[derive(Debug, Clone, PartialEq)]
pub struct Schema(pub Value);

/// A setting a toolset or scarf declares: shown in Home's settings like any other, read with
/// `Cx::setting`.
#[derive(Debug, Clone, PartialEq)]
pub struct SettingDecl {
    pub id: SettingId,
    pub label: String,
    pub default: Value,
    pub control: Control,
}

/// A secret a toolset or scarf declares, asked of the person once. A tool reads it with
/// `Cx::setting::<Option<String>>`, which is `None` until it is given.
#[derive(Debug, Clone, PartialEq)]
pub struct SecretDecl {
    pub id: SettingId,
    pub label: String,
}

pub trait Tool: Send + Sync {
    fn id(&self) -> ToolId;
    fn input(&self) -> Schema;
    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer>;
}

/// What a tool crate offers: every `tools/*` crate exports `pub fn toolset() -> Toolset`.
#[derive(Clone)]
pub struct Toolset {
    pub tools: Vec<Arc<dyn Tool>>,
    pub settings: Vec<SettingDecl>,
    pub secrets: Vec<SecretDecl>,
}

/// How long a call may take to answer, well inside an MCP client's 120 s limit. Slow work runs
/// outside the call and its result arrives by mail (KI-11).
pub const TOOL_DEADLINE: Duration = Duration::from_secs(60);

pub(crate) fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

/// Runs one call the way every caller must: past `TOOL_DEADLINE` the call is dropped and refused
/// (KI-11), and a `Done` that says nothing reaches the caller as a refusal (KI-3). The runtime and
/// `testing::Garden` both call tools through this.
pub async fn run_tool(tool: &dyn Tool, cx: &Cx, input: Value) -> Answer {
    let deadline = cx.world().timers.sleep_until(cx.world().clock.now() + TOOL_DEADLINE);
    match future::select(tool.call(cx, input), deadline).await {
        Either::Left((answer, _)) if answer.says_nothing() => {
            refused(RefusalKind::Invalid, format!("{} answered a success that says nothing; a done answer says what happened", tool.id()))
        }
        Either::Left((answer, _)) => answer,
        Either::Right(((), _)) => refused(RefusalKind::Unreachable, format!("{} did not answer within {} s", tool.id(), TOOL_DEADLINE.as_secs())),
    }
}
