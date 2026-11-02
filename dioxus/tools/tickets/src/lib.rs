//! A garden's ticket source over Linear: rows for the plan grid, the projects the person leads, and
//! filing flake and follow-up tickets. The Linear client lives here. Filings are stored as the
//! clipped request they are sent as, and read back one by one, so one bad filing never takes the
//! rest down (KI-31).

mod linear;

use std::sync::Arc;

use futures::FutureExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::{
    Answer, At, BoxFuture, Condition, Cx, Done, Refusal, RefusalKind, Schema, SecretDecl, SettingId, TOOL_DEADLINE, Tool, ToolId, Toolset, ToolsetId, Waits,
};

pub use linear::Fault;

/// The longest title a filing keeps; a longer one is clipped before it is stored or sent.
pub const TITLE_AT_MOST: usize = 200;
const FILINGS: &str = "filings";

fn id<T: std::str::FromStr<Err = tend_sdk::wire::IdError>>(text: &str) -> T {
    text.parse().unwrap_or_else(|error| unreachable!("{error}"))
}

pub(crate) fn token_id() -> SettingId {
    id("linear.token")
}

/// Which team's open tickets to read, by its key (`THE`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RowsQuery {
    pub team: String,
}

/// One open ticket as the plan grid shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TicketRow {
    pub identifier: String,
    pub title: String,
    pub url: String,
    pub state: String,
    pub priority: u8,
    pub project: Option<String>,
    pub assignee: Option<String>,
}

/// A project the person leads.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub target_date: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FilingKind {
    Flake,
    FollowUp,
}

/// A ticket to file. `key` names what it is about (`flake:o/r#4097:unit`), so filing it again
/// answers the ticket already filed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Filing {
    pub key: String,
    pub kind: FilingKind,
    /// The Linear team's id.
    pub team: String,
    pub title: String,
    pub description: String,
}

/// A filing as it is stored and sent: its title clipped to `TITLE_AT_MOST`, and the ticket once
/// Linear made one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Filed {
    pub key: String,
    pub kind: FilingKind,
    pub team: String,
    pub title: String,
    pub description: String,
    pub ticket: Option<String>,
    /// When a call began sending it, while that send has not answered. A call never outlasts
    /// `TOOL_DEADLINE`, so a mark older than that is from a call that was dropped.
    #[serde(default)]
    pub sending: Option<At>,
}

/// `title` within `TITLE_AT_MOST` characters, cut at a character boundary.
fn clipped(title: String) -> String {
    match title.chars().count() > TITLE_AT_MOST {
        true => title.chars().take(TITLE_AT_MOST - 1).chain(['…']).collect(),
        false => title,
    }
}

impl Filed {
    /// The only way a filing is built: its title clipped.
    fn of(filing: Filing) -> Filed {
        Filed {
            key: filing.key,
            kind: filing.kind,
            team: filing.team,
            title: clipped(filing.title),
            description: filing.description,
            ticket: None,
            sending: None,
        }
    }
}

pub fn toolset() -> Toolset {
    let token = SecretDecl { id: token_id(), label: "Linear API key".to_owned() };
    let tools: Vec<Arc<dyn Tool>> = vec![Arc::new(Tickets::Rows), Arc::new(Tickets::Led), Arc::new(Tickets::File)];
    Toolset { id: ToolsetId::from_static("linear"), tools, settings: Vec::new(), secrets: vec![token] }
}

pub async fn rows(cx: &Cx, q: RowsQuery) -> Result<Vec<TicketRow>, Answer> {
    decode(cx.call(&id("tickets.rows"), json!(q)).await.into_done()?, "rows")
}

pub async fn led(cx: &Cx) -> Result<Vec<Project>, Answer> {
    decode(cx.call(&id("tickets.led"), json!({})).await.into_done()?, "projects")
}

/// Files `filing`, or answers the ticket already filed for its key. While another call is sending
/// the same key, it answers `Queued` and sends nothing.
pub async fn file(cx: &Cx, filing: Filing) -> Result<String, Answer> {
    decode(cx.call(&id("tickets.file"), json!(filing)).await.into_done()?, "ticket")
}

fn decode<T: serde::de::DeserializeOwned>(done: Done, field: &str) -> Result<T, Answer> {
    serde_json::from_value(done.fields().get(field).cloned().unwrap_or_default())
        .map_err(|error| invalid(format!("the ticket source answered no {field}: {error}")))
}

fn refused(fault: &Fault) -> Answer {
    let kind = match fault {
        Fault::NoToken => RefusalKind::Invalid,
        _ => RefusalKind::Unreachable,
    };
    Answer::Refused(Refusal { kind, why: fault.to_string() })
}

enum Tickets {
    Rows,
    Led,
    File,
}

impl Tool for Tickets {
    fn id(&self) -> ToolId {
        id(match self {
            Tickets::Rows => "tickets.rows",
            Tickets::Led => "tickets.led",
            Tickets::File => "tickets.file",
        })
    }

    fn input(&self) -> Schema {
        Schema(match self {
            Tickets::Rows => {
                json!({ "type": "object", "description": "A Linear team's open tickets, as rows.", "properties": { "team": { "type": "string" } }, "required": ["team"] })
            }
            Tickets::Led => json!({ "type": "object", "description": "The open projects the person leads." }),
            Tickets::File => json!({
                "type": "object",
                "description": "File a flake or follow-up ticket; filing the same key again answers the ticket already filed.",
                "properties": {
                    "key": { "type": "string" },
                    "kind": { "enum": ["flake", "followUp"] },
                    "team": { "type": "string" },
                    "title": { "type": "string" },
                    "description": { "type": "string" },
                },
                "required": ["key", "kind", "team", "title", "description"],
            }),
        })
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let answer = match self {
                Tickets::Rows => match serde_json::from_value::<RowsQuery>(input) {
                    Ok(q) => linear::rows(cx, &q.team).await.map(|rows| Done::new("rows", json!(rows))),
                    Err(error) => return invalid(format!("tickets.rows takes a team: {error}")),
                },
                Tickets::Led => linear::led(cx).await.map(|projects| Done::new("projects", json!(projects))),
                Tickets::File => match serde_json::from_value::<Filing>(input) {
                    Ok(filing) => return file_now(cx, filing).await,
                    Err(error) => return invalid(format!("tickets.file takes a key, kind, team, title and description: {error}")),
                },
            };
            answer.map_or_else(|fault| refused(&fault), Answer::Done)
        }
        .boxed()
    }
}

fn invalid(why: String) -> Answer {
    Answer::Refused(Refusal { kind: RefusalKind::Invalid, why })
}

/// The stored filings, read one by one: an over-long title is read clipped, and a filing that
/// cannot be read is dropped with one warning naming it.
fn healed(kept: Option<Value>) -> Vec<Filed> {
    let Some(Value::Array(kept)) = kept else { return Vec::new() };
    kept.into_iter()
        .enumerate()
        .filter_map(|(at, raw)| match serde_json::from_value::<Filed>(raw.clone()) {
            Ok(filed) => Some(Filed { title: clipped(filed.title.clone()), ..filed }),
            Err(error) => {
                let named = raw.get("key").and_then(Value::as_str).map_or_else(|| format!("filing {}", at + 1), str::to_owned);
                tracing::warn!("a stored filing could not be read and was dropped: {named}: {error}");
                None
            }
        })
        .collect()
}

/// Changes the stored filings with no other write between their read and their write, keeping
/// them healed so a warning is never repeated. `None` once the call's store is closed.
fn change<T>(cx: &Cx, f: impl FnOnce(&mut Vec<Filed>) -> T) -> Option<T> {
    let mut f = Some(f);
    let mut out = None;
    let _ = cx.store().update(FILINGS, &mut |slot| {
        let Some(f) = f.take() else { return };
        let mut all = healed(slot.take());
        out = Some(f(&mut all));
        *slot = Some(json!(all));
    });
    out
}

/// Marks the filing as sending in the same update that found it unfiled, so a second filing of
/// its key beside this one waits instead of reaching Linear; the send's answer clears the mark.
async fn file_now(cx: &Cx, filing: Filing) -> Answer {
    let filed = Filed::of(filing);
    let now = cx.world().clock.wall();
    let found = change(cx, |all| match all.iter().find(|other| other.key == filed.key) {
        Some(Filed { ticket: Some(ticket), .. }) => Some(Answer::Done(Done::new("ticket", ticket.clone()))),
        Some(Filed { sending: Some(since), .. }) if now.duration_since(*since).unsigned_abs() < TOOL_DEADLINE => {
            Some(Answer::Queued(Condition { waits_for: format!("the filing of {} already under way", filed.key), on: Waits::Authored }))
        }
        _ => {
            all.retain(|other| other.key != filed.key);
            all.push(Filed { sending: Some(now), ..filed.clone() });
            None
        }
    });
    let cancelled = || Some(Answer::Refused(Refusal { kind: RefusalKind::Gone, why: "the filing call was cancelled".to_owned() }));
    if let Some(answer) = found.unwrap_or_else(cancelled) {
        return answer;
    }
    let sent = linear::create(cx, &filed).await;
    change(cx, |all| {
        if let Some(stored) = all.iter_mut().find(|other| other.key == filed.key) {
            *stored = Filed { ticket: sent.as_ref().ok().cloned(), sending: None, ..stored.clone() };
        }
    });
    sent.map_or_else(|fault| refused(&fault), |ticket| Answer::Done(Done::new("ticket", ticket)))
}

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches, no_input};

    use super::{Filing, RowsQuery, toolset};

    #[test]
    fn every_ticket_tool_declares_the_input_it_decodes() {
        let inputs = [("tickets.rows", input::<RowsQuery>()), ("tickets.led", no_input()), ("tickets.file", input::<Filing>())];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }
}
