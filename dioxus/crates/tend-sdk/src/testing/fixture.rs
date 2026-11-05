//! Tools, rules and scarves made on the spot from a closure, for a test that needs one.
//!
//! # Panics
//!
//! Each function panics when an id it is given does not pass the id grammar: a test's literal is
//! wrong.

use std::sync::Arc;

use serde_json::{Value, json};
use tend_wire::next::Answer;

use super::id;
use crate::{BoxFuture, Cx, Event, EventKind, Outcome, Rule, RuleId, Scarf, Schema, Tool, ToolId, Toolset};

type Call = dyn for<'a> Fn(&'a Cx, Value) -> BoxFuture<'a, Answer> + Send + Sync;
type Run = dyn for<'a> Fn(&'a Cx, Event) -> BoxFuture<'a, Outcome> + Send + Sync;

struct ClosureTool {
    id: ToolId,
    call: Box<Call>,
}

impl Tool for ClosureTool {
    fn id(&self) -> ToolId {
        self.id.clone()
    }

    fn input(&self) -> Schema {
        Schema(json!({ "type": "object", "description": format!("the fixture tool {}", self.id) }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        (self.call)(cx, input)
    }
}

/// A tool that answers each call with `call`.
pub fn tool<F>(name: &str, call: F) -> Arc<dyn Tool>
where
    F: for<'a> Fn(&'a Cx, Value) -> BoxFuture<'a, Answer> + Send + Sync + 'static,
{
    Arc::new(ClosureTool { id: id(name), call: Box::new(call) })
}

/// A toolset of `tools`, with no settings or secrets, named as its first tool's id begins (`hours`
/// for `hours.now`), or `fixture` when it has none.
pub fn toolset(tools: Vec<Arc<dyn Tool>>) -> Toolset {
    let first = tools.first().map_or_else(|| "fixture".to_owned(), |tool| tool.id().to_string());
    let name = first.split_once('.').map_or(first.as_str(), |(name, _)| name);
    Toolset { id: id(name), tools, settings: Vec::new(), secrets: Vec::new() }
}

struct ClosureRule {
    id: RuleId,
    wakes_on: Vec<EventKind>,
    run: Box<Run>,
}

impl Rule for ClosureRule {
    fn id(&self) -> RuleId {
        self.id.clone()
    }

    fn wakes_on(&self) -> &[EventKind] {
        &self.wakes_on
    }

    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
        (self.run)(cx, event)
    }
}

/// A rule that wakes on `wakes_on` and runs `run`.
pub fn rule<F>(name: &str, wakes_on: &[EventKind], run: F) -> Arc<dyn Rule>
where
    F: for<'a> Fn(&'a Cx, Event) -> BoxFuture<'a, Outcome> + Send + Sync + 'static,
{
    Arc::new(ClosureRule { id: id(name), wakes_on: wakes_on.to_vec(), run: Box::new(run) })
}

/// A scarf that picks `tools` and runs `rules`, on the agent template, with no skills, settings or
/// secrets.
pub fn scarf(scarf: &str, tools: &[&str], rules: Vec<Arc<dyn Rule>>) -> Scarf {
    Scarf {
        id: id(scarf),
        code_only: false,
        tools: tools.iter().map(|tool| id(tool)).collect(),
        rules,
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: id("agent"),
        helpers: Vec::new(),
    }
}
