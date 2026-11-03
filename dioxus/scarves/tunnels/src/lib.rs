//! The Tunnels code Tendy on the Mac: a tunnel an agent opened closes when that agent ends. Who
//! opened each tunnel is what `tunnels.list` answers (`by`); an agent has ended when the roster no
//! longer holds it. A tunnel the person opened belongs to nobody and stays.

use std::sync::Arc;

use serde_json::{Value, json};
use tend_sdk::wire::TemplateId;
use tend_sdk::{Answer, BoxFuture, Cx, Event, EventKind, Outcome, Refusal, RefusalKind, Rule, RuleId, Scarf, ScarfId, SessionId, ToolId};

const OPEN: ToolId = ToolId::from_static("tunnel");
const CLOSE: ToolId = ToolId::from_static("closeTunnel");
const LIST: ToolId = ToolId::from_static("tunnels.list");

/// Closes every tunnel whose opener the roster no longer holds; the ports it could not close, why.
/// With no remote host set no agent can have opened one, so there is nothing to close.
async fn close_ended(cx: &Cx) -> Result<(), Refusal> {
    let up = match cx.call(&LIST, json!({})).await {
        Answer::Done(done) => done.fields().get("tunnels").and_then(Value::as_array).cloned().unwrap_or_default(),
        Answer::Queued(waits) => return Err(Refusal { kind: RefusalKind::Unreachable, why: format!("the tunnels could not be listed: {}", waits.waits_for) }),
        Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. }) => return Ok(()),
        Answer::Refused(refused) => return Err(refused),
    };
    let roster = cx.roster();
    let ended = up.iter().filter(|tunnel| {
        let by = tunnel["by"].as_str().and_then(|by| by.parse::<SessionId>().ok());
        by.is_some_and(|by| roster.get(&by).is_none())
    });
    let mut unclosed = Vec::new();
    for tunnel in ended {
        if let Answer::Refused(refused) = cx.call(&CLOSE, json!({ "port": tunnel["port"] })).await {
            unclosed.push(refused.why);
        }
    }
    match unclosed.is_empty() {
        true => Ok(()),
        false => Err(Refusal { kind: RefusalKind::Unreachable, why: unclosed.join("; ") }),
    }
}

struct CloseOnEnd;

impl Rule for CloseOnEnd {
    fn id(&self) -> RuleId {
        RuleId::from_static("tunnels.close-on-end")
    }

    /// A session that ends may leave the roster without a word, so every tick looks too.
    fn wakes_on(&self) -> &[EventKind] {
        &[EventKind::SessionChanged, EventKind::Tick]
    }

    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
        Box::pin(async move {
            if let Event::SessionChanged { session, .. } = &event
                && cx.roster().get(session).is_some()
            {
                return Outcome::Settled;
            }
            close_ended(cx).await.map_or_else(Outcome::Failed, |()| Outcome::Settled)
        })
    }
}

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("tunnels"),
        code_only: true,
        tools: vec![OPEN, CLOSE, LIST],
        rules: vec![Arc::new(CloseOnEnd)],
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("code-tendy"),
    }
}
