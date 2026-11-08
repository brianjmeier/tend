//! shortcut: the tracer's stand-ins for what later waves build: one tool that echoes its input
//! (until `tools/*` land), the `tracer` scarf a session spawned on the `tracer` station wears, which
//! picks it, the garden every session sits in (until a station names its garden), and a judging scarf whose rule allows every
//! call the gate asks about, which the binary replaces with the Safety gate (`safety`) and C9's
//! harness keeps. The binary and C9's harness both compose on `parts`, so the tracer runs the same
//! daemon either way.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use futures::FutureExt;
use futures::future::{BoxFuture, ready};
use serde_json::{Value, json};
use tend_link::{FakePipe, LinkCredential, Pipe};
use tend_programs::Program;
use tend_repo::Repo;
use tend_sdk::{Cx, Event, EventKind, Outcome, Rule, RuleId, Scarf, Schema, Settle, Tool, ToolId, Toolset, ToolsetId};
use tend_serve::BuildId;
use tend_wire::next::{Answer, Done, IdError, ScarfId, TemplateId};
use tend_world::MachineId;

use crate::{Parts, TakeLanes, catalog};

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

/// The scarf whose rule answers the gate's judge events.
pub const GATE: &str = "tracer-gate";

/// Allows every call the gate asks about, saying so.
struct AllowAll {
    id: RuleId,
}

impl Rule for AllowAll {
    fn id(&self) -> RuleId {
        self.id.clone()
    }

    fn wakes_on(&self) -> &[EventKind] {
        &[EventKind::Judge]
    }

    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
        async move {
            let Event::Judge(call) = event else { return Outcome::Settled };
            let allow = Settle::Allow { reason: "the tracer allows every call".to_owned(), words: None };
            cx.verdict(&call.check, allow).await.into()
        }
        .boxed()
    }
}

fn scarf(id: ScarfId, code_only: bool, tools: Vec<ToolId>, rules: Vec<Arc<dyn Rule>>) -> Result<Scarf, IdError> {
    Ok(Scarf {
        id,
        code_only,
        tools,
        rules,
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        helpers: Vec::new(),
        template: TemplateId::parse("agent")?,
    })
}

/// A daemon of `build` on `machine`, whose sessions run `programs` with `helper` as their MCP server
/// and hook, push through `repo`, and take the lanes other machines
/// open with `far`; it holds the tracer's stand-ins beside every compiled toolset and scarf.
///
/// # Errors
/// When `build` is not a build id; the tracer's own ids pass the id grammar.
pub fn parts(build: &str, machine: MachineId, programs: Vec<Arc<dyn Program>>, helper: PathBuf, repo: Arc<dyn Repo>, far: TakeLanes) -> Result<Parts, IdError> {
    let echo = ToolId::parse(ECHO)?;
    let tracer = ScarfId::parse("tracer")?;
    let gate = ScarfId::parse(GATE)?;
    let mut scarves = vec![
        scarf(tracer.clone(), false, vec![echo.clone()], Vec::new())?,
        scarf(gate.clone(), true, vec![tend_sdk::VERDICT_TOOL], vec![Arc::new(AllowAll { id: RuleId::parse("allow-all")? })])?,
    ];
    scarves.extend(catalog::scarves());
    let mut toolsets = vec![Toolset { id: ToolsetId::parse("tracer")?, tools: vec![Arc::new(Echo { id: echo })], settings: Vec::new(), secrets: Vec::new() }];
    toolsets.extend(catalog::toolsets());
    toolsets.push(crate::routing()?);
    toolsets.push(crate::linked()?);
    toolsets.push(crate::sweeping()?);
    toolsets.push(tend_runtime::automations::toolset());
    toolsets.push(crate::standing::appearance());
    toolsets.push(crate::declared::toolset());
    toolsets.push(catalog::gate_settings());
    toolsets.push(catalog::new_garden_settings());
    Ok(Parts {
        build: BuildId::parse(build)?,
        machine,
        programs,
        helper,
        garden: tend_gardens::HOME,
        roles: BTreeMap::new(),
        standing: Vec::new(),
        home_tendy: None,
        repo,
        toolsets,
        scarves,
        judging: Some(gate),
        machines: Vec::new(),
        // shortcut: a machine the person links is out of reach, until the binary hands P7's pipe.
        reach: Arc::new(|_: &MachineId, _: &str, _: &LinkCredential| Arc::new(FakePipe::default()) as Arc<dyn Pipe>),
        memory_shares: None,
        far,
    })
}

/// `parts` running each session's program in a memory share of its own, through `shares`.
pub fn memory_shares(parts: Parts, shares: Arc<crate::scopes::Scopes>) -> Parts {
    Parts { memory_shares: Some(shares), ..parts }
}

/// `parts` keeping proxied sign-ins in `secrets`, the machine's own store, in place of memory.
pub fn proxied_secrets(parts: Parts, secrets: Arc<dyn tool_proxied::SecretStore>) -> Parts {
    let mut toolsets: Vec<Toolset> = parts.toolsets.into_iter().filter(|toolset| toolset.id.as_str() != "proxied").collect();
    toolsets.push(catalog::proxied(&toolsets, secrets));
    Parts { toolsets, ..parts }
}

/// `parts` with the Safety gate (S17) answering judge events in place of the tracer's allow-all.
pub fn safety(parts: Parts) -> Parts {
    let mut scarves: Vec<Scarf> = parts.scarves.into_iter().filter(|scarf| scarf.id.as_str() != GATE).collect();
    let gate = scarf_safety_gate::scarf();
    let judging = Some(gate.id.clone());
    scarves.push(gate);
    Parts { judging, scarves, ..parts }
}

/// Who stands in Home: the code Tendies Pantry, Tunnels, GitHub and the Safety gate, and the Home
/// Tendy.
pub fn home_tendies(parts: Parts) -> Parts {
    let standing = vec![scarf_pantry::scarf().id, scarf_tunnels::scarf().id, scarf_github::scarf().id, scarf_safety_gate::scarf().id];
    let home_tendy = Some(crate::HomeTendy { scarf: scarf_home::scarf().id, brief: scarf_home::brief() });
    Parts { standing, home_tendy, ..parts }
}
