//! A locked-in tool as the crate the person owns: a toolset with the one tool, its description and
//! input as proposed, refusing every call until someone writes its body and builds it into Tend.

use tend_sdk::At;

use crate::ToolPlan;

/// The crate's manifest, as a member of Tend's `dioxus` workspace.
pub(crate) fn manifest(name: &str) -> String {
    format!(
        "[package]\nname = \"{name}\"\nversion = \"0.0.0\"\nedition.workspace = true\npublish.workspace = true\n\n[lints]\nworkspace = true\n\n[dependencies]\nserde_json.workspace = true\ntend-sdk.workspace = true\n"
    )
}

fn doc(text: &str) -> String {
    text.lines().map(|line| if line.is_empty() { "//!\n".to_owned() } else { format!("//! {line}\n") }).collect()
}

/// `plan` as the source of its crate's `src/lib.rs`, proposed by `by` and locked in `at`.
#[must_use]
pub fn tool_source(plan: &ToolPlan, by: &str, at: At) -> String {
    let id = plan.name.as_str();
    let toolset = id.split('.').next().unwrap_or(id);
    let properties: String =
        plan.takes.iter().map(|(input, what)| format!("                {input:?}: {{ \"type\": \"string\", \"description\": {what:?} }},\n")).collect();
    let required: Vec<String> = plan.takes.keys().map(|input| format!("{input:?}")).collect();
    let mut source = doc(&format!("{id}: {}", plan.does));
    source.push_str("//!\n");
    source.push_str(&doc(&format!("Proposed by {by} and locked in by you at {at}. Why: {}", plan.why)));
    source.push_str(
        "//!\n//! It is yours to write. It runs once it is built into Tend: put this folder under the checkout's\n//! `dioxus/tools/`, name it in the workspace's dependencies, and list `toolset()` in the daemon's\n//! catalog (`crates/tend-daemon/src/catalog.rs`). Until its body is written, every call is refused.\n\n",
    );
    source.push_str("use std::sync::Arc;\n\nuse tend_sdk::{Answer, BoxFuture, Cx, Refusal, RefusalKind, Schema, Tool, ToolId, Toolset, ToolsetId, Value};\n\n");
    source.push_str(&format!("const ID: ToolId = ToolId::from_static({id:?});\n\n"));
    source.push_str(&format!(
        "pub fn toolset() -> Toolset {{\n    Toolset {{ id: ToolsetId::from_static({toolset:?}), tools: vec![Arc::new(Knitted)], settings: Vec::new(), secrets: Vec::new() }}\n}}\n\n"
    ));
    source.push_str("struct Knitted;\n\nimpl Tool for Knitted {\n    fn id(&self) -> ToolId {\n        ID\n    }\n\n    fn input(&self) -> Schema {\n        Schema(serde_json::json!({\n            \"type\": \"object\",\n");
    source.push_str(&format!("            \"description\": {:?},\n", plan.does));
    source.push_str(&format!("            \"properties\": {{\n{properties}            }},\n"));
    source.push_str(&format!("            \"required\": [{}],\n", required.join(", ")));
    source.push_str("            \"additionalProperties\": false,\n        }))\n    }\n\n");
    source.push_str(&format!(
        "    fn call<'a>(&'a self, _cx: &'a Cx, _input: Value) -> BoxFuture<'a, Answer> {{\n        Box::pin(async {{ Answer::Refused(Refusal {{ kind: RefusalKind::Unreachable, why: {:?}.to_owned() }}) }})\n    }}\n}}\n",
        format!("{id} is not written yet")
    ));
    source
}
