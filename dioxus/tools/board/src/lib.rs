//! An agent's own board: `board.page` fills a region of it with a page the agent wrote, which the
//! person comments on by its elements, and `board.reply` and `board.resolve` answer those comments
//! on their threads. Each goes through `Cx` as the calling session, so D21 and D31 decide it.

use std::sync::Arc;

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tend_sdk::{Answer, BoxFuture, Cx, PageBody, PageId, Refusal, RefusalKind, RegionId, Schema, ThreadId, Tool, ToolId, Toolset, ToolsetId};

const PAGE: ToolId = ToolId::from_static("board.page");
const REPLY: ToolId = ToolId::from_static("board.reply");
const RESOLVE: ToolId = ToolId::from_static("board.resolve");

pub fn toolset() -> Toolset {
    Toolset {
        id: ToolsetId::from_static("board"),
        tools: vec![Arc::new(PageTool), Arc::new(ReplyTool), Arc::new(ResolveTool)],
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

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches};

    use super::{PageInput, ReplyInput, ResolveInput, toolset};

    #[test]
    fn every_board_tool_declares_the_input_it_decodes() {
        let inputs = [("board.page", input::<PageInput>()), ("board.reply", input::<ReplyInput>()), ("board.resolve", input::<ResolveInput>())];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }
}
