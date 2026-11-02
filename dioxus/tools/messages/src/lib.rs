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

/// One question of an ask as its schema declares it: at most one option leans.
fn question() -> Value {
    let text = json!({ "type": "string" });
    let option = json!({
        "type": "object",
        "properties": { "label": text, "consequence": text, "lean": { "type": "boolean" } },
        "required": ["label", "consequence", "lean"],
        "additionalProperties": false,
    });
    json!({
        "type": "object",
        "properties": { "question": text, "options": { "type": "array", "items": option } },
        "required": ["question", "options"],
        "additionalProperties": false,
    })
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
                "questions": { "type": "array", "items": question() },
                "wait": {
                    "description": "\"blocks\", or { \"assumption\": what you carry on assuming }",
                    "oneOf": [
                        { "enum": ["blocks"] },
                        { "type": "object", "properties": { "assumption": { "type": "string" } }, "required": ["assumption"], "additionalProperties": false },
                    ],
                },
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
    #[serde(rename = "answeredElsewhere", default)]
    answered_elsewhere: Option<String>,
}

struct WithdrawTool;

impl Tool for WithdrawTool {
    fn id(&self) -> ToolId {
        WITHDRAW
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "properties": { "ask": { "type": "string" }, "why": { "type": "string" }, "answeredElsewhere": { "type": "string" } },
            "required": ["ask", "why"],
            "additionalProperties": false,
            "description": "Close an open question that no longer needs the person, saying why: yours, or another session's that was answered another way or went stale. Its asker hears from you who closed it and why. Pass answeredElsewhere when the person already answered in chat or elsewhere: the asker hears what you say they answered.",
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match decode::<WithdrawInput>(input) {
                Ok(WithdrawInput { ask, why, answered_elsewhere }) => cx.close(&ask, why, answered_elsewhere).await,
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches};

    use super::{AskInput, MailInput, WithdrawInput, toolset};

    #[test]
    fn every_message_tool_declares_the_input_it_decodes() {
        let inputs = [("messages.mail", input::<MailInput>()), ("messages.ask", input::<AskInput>()), ("messages.withdraw", input::<WithdrawInput>())];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }
}
