//! An agent's own messages: `messages.mail` mails another session and `messages.ask` asks the
//! person, each through `Cx` as the calling session, so the daemon's mail (D26) and asks (D27)
//! decide them as they decide any tool's or rule's.

use std::sync::Arc;
use std::time::Duration;

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tend_sdk::wire::{Question, Wait};
use tend_sdk::{Answer, Ask, AskId, Asker, BoxFuture, Cx, Refusal, RefusalKind, Schema, SessionId, Tool, ToolId, Toolset, ToolsetId};

const MAIL: ToolId = ToolId::from_static("messages.mail");
const ASK: ToolId = ToolId::from_static("messages.ask");
const WITHDRAW: ToolId = ToolId::from_static("messages.withdraw");
/// How long an agent's ask stays due before Home shows it as late.
const ANSWER_WITHIN: Duration = Duration::from_secs(24 * 60 * 60);

pub fn toolset() -> Toolset {
    Toolset {
        id: ToolsetId::from_static("messages"),
        tools: vec![Arc::new(MailTool), Arc::new(AskTool), Arc::new(WithdrawTool)],
        settings: Vec::new(),
        secrets: Vec::new(),
    }
}

fn invalid(why: impl Into<String>) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why: why.into() }
}

fn decode<T: DeserializeOwned>(input: Value) -> Result<T, Refusal> {
    serde_json::from_value(input).map_err(|error| invalid(error.to_string()))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MailInput {
    to: SessionId,
    body: String,
}

struct MailTool;

impl Tool for MailTool {
    fn id(&self) -> ToolId {
        MAIL
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": { "to": { "type": "string", "description": "The session's id or callsign." }, "body": { "type": "string" } },
            "required": ["to", "body"],
            "additionalProperties": false,
            "description": "Mails another session, waking it if it rests. A role is reached by handing work off, the person by an ask.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match decode::<MailInput>(input) {
                Ok(MailInput { to, body }) => cx.mail(to, body).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AskInput {
    context: String,
    questions: Vec<Question>,
    wait: Wait,
}

/// The caller's own ask, raised now; the daemon mints the id it is kept under.
fn ask_of(cx: &Cx, input: Value) -> Result<Ask, Refusal> {
    let AskInput { context, questions, wait } = decode(input)?;
    let from = Asker::of(&cx.caller().who).ok_or_else(|| Refusal { kind: RefusalKind::Denied, why: "only a session or a code Tendy asks".to_owned() })?;
    let id: AskId = format!("ask-{}", cx.world().ids.mint()).parse().map_err(|error| invalid(format!("{error:?}")))?;
    let now = cx.world().clock.wall();
    let answer_by = now.checked_add(ANSWER_WITHIN).map_err(|error| invalid(error.to_string()))?;
    Ok(Ask { id, from, context, questions, wait, raised_at: now, answer_by })
}

struct AskTool;

impl Tool for AskTool {
    fn id(&self) -> ToolId {
        ASK
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": {
                "context": { "type": "string" },
                "questions": { "type": "array", "items": { "type": "object" } },
                "wait": { "description": "\"blocks\", or { \"assumption\": what you carry on assuming }" },
            },
            "required": ["context", "questions", "wait"],
            "additionalProperties": false,
            "description": "Asks the person, as you. The answer comes back to this session.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match ask_of(cx, input) {
                Ok(ask) => cx.ask(ask).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WithdrawInput {
    ask: AskId,
    why: String,
}

struct WithdrawTool;

impl Tool for WithdrawTool {
    fn id(&self) -> ToolId {
        WITHDRAW
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": { "ask": { "type": "string" }, "why": { "type": "string" } },
            "required": ["ask", "why"],
            "additionalProperties": false,
            "description": "Closes an ask of yours that no longer needs the person, such as one they answered in chat, saying why.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match decode::<WithdrawInput>(input) {
                Ok(WithdrawInput { ask, why }) => cx.withdraw(&ask, why).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}
