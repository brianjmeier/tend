//! An agent's own board: `board.page` fills a region of it with a page the agent wrote, which the
//! person comments on by its elements, and `board.reply` and `board.resolve` answer those comments
//! on their threads. `board.saveTemplate` and `board.saveComponent` save the board, or one region of
//! it, into the person's library with a live source for every region, and `board.library` reads what
//! the library holds. Each goes through `Cx` as the calling session, so D21 and D31 decide it.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tend_sdk::wire::Source;
use tend_sdk::{
    Answer, BoxFuture, ComponentId, Cx, LibraryCall, PageBody, PageId, Refusal, RefusalKind, RegionId, Schema, TemplateId, ThreadId, Tool, ToolId, Toolset,
    ToolsetId,
};

const PAGE: ToolId = ToolId::from_static("board.page");
const REPLY: ToolId = ToolId::from_static("board.reply");
const RESOLVE: ToolId = ToolId::from_static("board.resolve");
const SAVE_TEMPLATE: ToolId = ToolId::from_static("board.saveTemplate");
const SAVE_COMPONENT: ToolId = ToolId::from_static("board.saveComponent");
const LIBRARY: ToolId = ToolId::from_static("board.library");
const PLACE: ToolId = ToolId::from_static("board.place");
const JOIN: ToolId = ToolId::from_static("board.joinTemplate");

pub fn toolset() -> Toolset {
    Toolset {
        id: ToolsetId::from_static("board"),
        tools: vec![
            Arc::new(PageTool),
            Arc::new(ReplyTool),
            Arc::new(ResolveTool),
            Arc::new(SaveTemplateTool),
            Arc::new(SaveComponentTool),
            Arc::new(LibraryTool),
            Arc::new(PlaceTool),
            Arc::new(JoinTool),
        ],
        settings: Vec::new(),
        secrets: Vec::new(),
    }
}

fn decode<T: DeserializeOwned>(input: Value) -> Result<T, Refusal> {
    serde_json::from_value(input).map_err(|error| Refusal { kind: RefusalKind::Invalid, why: error.to_string() })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PageInput {
    region: RegionId,
    page: PageId,
    #[serde(default)]
    html: Option<String>,
    #[serde(default)]
    markdown: Option<String>,
}

/// The page's region, id and body: html or markdown, exactly one.
fn page_of(input: Value) -> Result<(RegionId, PageId, PageBody), Refusal> {
    let PageInput { region, page, html, markdown } = decode(input)?;
    let body = match (html, markdown) {
        (Some(html), None) => PageBody::Html(html),
        (None, Some(markdown)) => PageBody::Markdown(markdown),
        _ => return Err(Refusal { kind: RefusalKind::Invalid, why: "a page is written as html or as markdown, exactly one".to_owned() }),
    };
    Ok((region, page, body))
}

struct PageTool;

impl Tool for PageTool {
    fn id(&self) -> ToolId {
        PAGE
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": {
                "region": { "type": "string", "description": "The region of your board the page fills, one its template leaves to you." },
                "page": { "type": "string", "description": "The page's id; writing it again replaces it." },
                "html": { "type": "string", "description": "A scriptless HTML page. Give elements ids so the person's comments anchor on them." },
                "markdown": { "type": "string" },
            },
            "required": ["region", "page"],
            "additionalProperties": false,
            "description": "Draws a page you wrote on your board, as html or as markdown. The person's comments on its elements reach you as one message naming each thread.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match page_of(input) {
                Ok((region, page, body)) => cx.page(region, page, body).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReplyInput {
    thread: ThreadId,
    body: String,
}

struct ReplyTool;

impl Tool for ReplyTool {
    fn id(&self) -> ToolId {
        REPLY
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": { "thread": { "type": "string" }, "body": { "type": "string" } },
            "required": ["thread", "body"],
            "additionalProperties": false,
            "description": "Replies on a comment thread on one of your pages, by the thread's id the comment's message names.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match decode::<ReplyInput>(input) {
                Ok(ReplyInput { thread, body }) => cx.reply(thread, body).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ResolveInput {
    thread: ThreadId,
}

struct ResolveTool;

impl Tool for ResolveTool {
    fn id(&self) -> ToolId {
        RESOLVE
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": { "thread": { "type": "string" } },
            "required": ["thread"],
            "additionalProperties": false,
            "description": "Resolves a comment thread on one of your pages once you have acted on it; it and its mark no longer show.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match decode::<ResolveInput>(input) {
                Ok(ResolveInput { thread }) => cx.resolve(thread).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

/// A source a saving agent's own garden shows: one of its own reads, what its own board shows (Home's
/// Tendy's is Home's garden), or what a code Tendy standing in the garden draws in a region of its
/// board. What the agent drew is no source.
fn source(description: &str) -> Value {
    json!({
        "oneOf": [
            {
                "enum": ["goal", "planGrid", "roster", "notes", "chat", "header", "desk", "state", "log", "buttons", "scarf", "gardens", "codeTendies"],
                "description": "gardens and codeTendies only from a board that shows them, such as Home's.",
            },
            {
                "type": "object",
                "properties": { "asks": { "type": "string", "enum": ["thisAgent", "everyone"], "description": "everyone only from a board that shows every ask, such as Home's." } },
                "required": ["asks"],
                "additionalProperties": false,
            },
            {
                "type": "object",
                "properties": {
                    "tendy": {
                        "type": "object",
                        "properties": {
                            "tendy": { "type": "string", "description": "The id of a code Tendy standing in your garden, as board.library lists it." },
                            "region": { "type": "string", "description": "One of the regions board.library lists it drawing." },
                        },
                        "required": ["tendy", "region"],
                        "additionalProperties": false,
                    },
                },
                "required": ["tendy"],
                "additionalProperties": false,
            },
        ],
        "description": description,
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SaveTemplateInput {
    name: String,
    #[serde(default)]
    sources: BTreeMap<RegionId, Source>,
}

struct SaveTemplateTool;

impl Tool for SaveTemplateTool {
    fn id(&self) -> ToolId {
        SAVE_TEMPLATE
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": {
                "name": { "type": "string", "description": "What it is called in the person's library; its id comes from it." },
                "sources": {
                    "type": "object",
                    "additionalProperties": source("The live source a region shows."),
                    "description": "For each region you drew on, the live source it shows, by the region's id. A region you drew on with none is refused.",
                },
            },
            "required": ["name"],
            "additionalProperties": false,
            "description": "Saves your whole board into the person's library as a template every garden's picker lists. Each region keeps a live source, never what you drew, so the board stays up to date with no one rewriting it. A region that would show nothing on a garden's board, such as your chat or desk, is left out, and the answer lists it under left.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match decode::<SaveTemplateInput>(input) {
                Ok(SaveTemplateInput { name, sources }) => cx.library(LibraryCall::SaveTemplate { name, sources }).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SaveComponentInput {
    region: RegionId,
    name: String,
    #[serde(default)]
    source: Option<Source>,
}

struct SaveComponentTool;

impl Tool for SaveComponentTool {
    fn id(&self) -> ToolId {
        SAVE_COMPONENT
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": {
                "region": { "type": "string", "description": "The region of your board to save." },
                "name": { "type": "string", "description": "What it is called in the person's library; its id comes from it." },
                "source": source("The live source the region shows. Needed when you drew on the region."),
            },
            "required": ["region", "name"],
            "additionalProperties": false,
            "description": "Saves one region of your board into the person's library as a component, keeping a live source, never what you drew.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match decode::<SaveComponentInput>(input) {
                Ok(SaveComponentInput { region, name, source }) => cx.library(LibraryCall::SaveComponent { region, name, source }).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PlaceInput {
    region: RegionId,
    component: ComponentId,
}

struct PlaceTool;

impl Tool for PlaceTool {
    fn id(&self) -> ToolId {
        PLACE
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": {
                "region": { "type": "string", "description": "The region of your board it fills, one its template leaves to you." },
                "component": { "type": "string", "description": "The component's id, as board.library lists it." },
            },
            "required": ["region", "component"],
            "additionalProperties": false,
            "description": "Places a component from the person's library on a region of your board. The region shows the component's live source, such as what a code Tendy standing in your garden draws, your asks or your helpers, and keeps up by itself: you draw nothing there.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match decode::<PlaceInput>(input) {
                Ok(PlaceInput { region, component }) => cx.library(LibraryCall::Place { region, component }).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct JoinInput {
    component: ComponentId,
    template: TemplateId,
}

struct JoinTool;

impl Tool for JoinTool {
    fn id(&self) -> ToolId {
        JOIN
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": {
                "component": { "type": "string", "description": "The component's id, as board.library lists it." },
                "template": { "type": "string", "description": "A template saved from your garden, as board.library lists it." },
            },
            "required": ["component", "template"],
            "additionalProperties": false,
            "description": "Adds a component from the person's library to a template saved from your garden, as one more region under its last row, as wide as the template, showing the component's live source. Every garden opening on that template shows it. board.library lists each template's components under uses.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match decode::<JoinInput>(input) {
                Ok(JoinInput { component, template }) => cx.library(LibraryCall::Join { component, template }).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LibraryInput {}

struct LibraryTool;

impl Tool for LibraryTool {
    fn id(&self) -> ToolId {
        LIBRARY
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": {},
            "additionalProperties": false,
            "description": "What the person's library holds: the templates and components gardens' Tendies saved, each with the garden it came from. Also the code Tendies standing in your garden (tendies), each with the regions of its own board it draws, which a region you save may show.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match decode::<LibraryInput>(input) {
                Ok(LibraryInput {}) => cx.library(LibraryCall::List).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches};

    use super::{JoinInput, LibraryInput, PageInput, PlaceInput, ReplyInput, ResolveInput, SaveComponentInput, SaveTemplateInput, toolset};

    #[test]
    fn every_board_tool_declares_the_input_it_decodes() {
        let inputs = [
            ("board.page", input::<PageInput>()),
            ("board.reply", input::<ReplyInput>()),
            ("board.resolve", input::<ResolveInput>()),
            ("board.saveTemplate", input::<SaveTemplateInput>()),
            ("board.saveComponent", input::<SaveComponentInput>()),
            ("board.library", input::<LibraryInput>()),
            ("board.place", input::<PlaceInput>()),
            ("board.joinTemplate", input::<JoinInput>()),
        ];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }
}
