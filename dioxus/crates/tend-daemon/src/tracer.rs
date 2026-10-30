//! shortcut: the tracer's stand-ins for what wave 1 builds: admission and the gate letting every
//! call through (until D19 and D28), one tool that echoes its input (until `tools/*` land), and the
//! scarf and garden every session wears (until D11 records its own). The binary and C9's harness
//! both compose on `parts`, so the tracer runs the same daemon either way.

use std::path::PathBuf;
use std::sync::Arc;

use futures::FutureExt;
use futures::future::{BoxFuture, ready};
use serde_json::{Value, json};
use tend_programs::Program;
use tend_repo::Repo;
use tend_sdk::testing::{FakeAdmit, FakeJudge};
use tend_sdk::{Cx, Schema, Tool, ToolId, Toolset, Verdict};
use tend_serve::BuildId;
use tend_wire::next::{Answer, Done, GardenId, Hand, IdError, ScarfId};
use tend_world::MachineId;

use crate::Parts;

/// The echo tool's id; its MCP name is `tracer_echo`.
pub const ECHO: &str = "tracer.echo";

struct Echo {
    id: ToolId,
}

impl Tool for Echo {
    fn id(&self) -> ToolId {
        self.id.clone()
    }

    fn input(&self) -> Schema {
        Schema(json!({ "type": "object", "description": "Answers with the input it was given." }))
    }

    fn call<'a>(&'a self, _cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        ready(Answer::Done(Done::new("echo", input))).boxed()
    }
}

/// A daemon of `build` on `machine`, whose sessions run `program` with `helper` as their MCP server
/// and hook, and push through `repo`.
///
/// # Errors
/// When `build` is not a build id; the tracer's own ids pass the id grammar.
pub fn parts(build: &str, machine: MachineId, program: Arc<dyn Program>, helper: PathBuf, repo: Arc<dyn Repo>) -> Result<Parts, IdError> {
    Ok(Parts {
        build: BuildId::parse(build)?,
        machine,
        program,
        helper,
        scarf: ScarfId::parse("tracer")?,
        garden: GardenId::parse("tracer")?,
        admit: Arc::new(FakeAdmit::default()),
        judge: Arc::new(FakeJudge::answering(Verdict::Allow { reason: "the tracer allows every call".to_owned(), by: Hand::Tend })),
        repo,
        toolsets: vec![Toolset { tools: vec![Arc::new(Echo { id: ToolId::parse(ECHO)? })], settings: Vec::new(), secrets: Vec::new() }],
        scarves: Vec::new(),
        judging: None,
    })
}
