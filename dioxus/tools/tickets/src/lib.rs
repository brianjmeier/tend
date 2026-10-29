//! A garden's ticket source over Linear: rows for the plan grid, the projects the person leads, and
//! filing flake and follow-up tickets. The Linear client lives here. Filings are stored as the
//! clipped request they are sent as, and read back one by one, so one bad filing never takes the
//! rest down (KI-31).

mod linear;

use std::sync::Arc;

use futures::FutureExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::{Answer, BoxFuture, Cx, Done, Refusal, RefusalKind, Schema, SecretDecl, SettingId, Tool, ToolId, Toolset};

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
        Filed { key: filing.key, kind: filing.kind, team: filing.team, title: clipped(filing.title), description: filing.description, ticket: None }
    }
}

pub fn toolset() -> Toolset {
    let token = SecretDecl { id: token_id(), label: "Linear API key".to_owned() };
    let tools: Vec<Arc<dyn Tool>> = vec![Arc::new(Tickets::Rows), Arc::new(Tickets::Led), Arc::new(Tickets::File)];
    Toolset { tools, settings: Vec::new(), secrets: vec![token] }
}

pub async fn rows(cx: &Cx, q: RowsQuery) -> Result<Vec<TicketRow>, Refusal> {
    let done = answered(cx.call(&id("tickets.rows"), json!(q)).await)?;
    decode(done.fields().get("rows"))
}

pub async fn led(cx: &Cx) -> Result<Vec<Project>, Refusal> {
    let done = answered(cx.call(&id("tickets.led"), json!({})).await)?;
    decode(done.fields().get("projects"))
}

/// Files `filing`, or answers the ticket already filed for its key.
pub async fn file(cx: &Cx, filing: Filing) -> Result<String, Refusal> {
    let done = answered(cx.call(&id("tickets.file"), json!(filing)).await)?;
    decode(done.fields().get("ticket"))
}

fn answered(answer: Answer) -> Result<Done, Refusal> {
    match answer {
        Answer::Done(done) => Ok(done),
        Answer::Queued(condition) => Err(Refusal { kind: RefusalKind::Unreachable, why: format!("waits for {}", condition.waits_for) }),
        Answer::Refused(refusal) => Err(refusal),
    }
}

fn decode<T: serde::de::DeserializeOwned>(field: Option<&Value>) -> Result<T, Refusal> {
    serde_json::from_value(field.cloned().unwrap_or_default())
        .map_err(|error| Refusal { kind: RefusalKind::Invalid, why: format!("the ticket source answered no value: {error}") })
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
                "properties": { "key": {}, "kind": { "enum": ["flake", "followUp"] }, "team": {}, "title": {}, "description": {} },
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
                    Ok(filing) => file_now(cx, filing).await.map(|ticket| Done::new("ticket", ticket)),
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

/// The stored filings, read one by one: an over-long title is read clipped, a filing that cannot
/// be read is dropped with one warning naming it, and a healed collection is written back.
fn filings(cx: &Cx) -> Vec<Filed> {
    let Some(Value::Array(kept)) = cx.store().get(FILINGS) else { return Vec::new() };
    let mut healed = false;
    let read: Vec<Filed> = kept
        .into_iter()
        .enumerate()
        .filter_map(|(at, raw)| match serde_json::from_value::<Filed>(raw.clone()) {
            Ok(filed) => {
                let title = clipped(filed.title.clone());
                healed |= title != filed.title;
                Some(Filed { title, ..filed })
            }
            Err(error) => {
                let named = raw.get("key").and_then(Value::as_str).map_or_else(|| format!("filing {}", at + 1), str::to_owned);
                tracing::warn!("a stored filing could not be read and was dropped: {named}: {error}");
                healed = true;
                None
            }
        })
        .collect();
    if healed {
        keep(cx, &read);
    }
    read
}

fn keep(cx: &Cx, filed: &[Filed]) {
    // A store closed by a cancelled call keeps nothing more; the next call files again.
    let _ = cx.store().put(FILINGS, json!(filed));
}

async fn file_now(cx: &Cx, filing: Filing) -> Result<String, Fault> {
    let mut all = filings(cx);
    if let Some(ticket) = all.iter().find(|filed| filed.key == filing.key).and_then(|filed| filed.ticket.clone()) {
        return Ok(ticket);
    }
    let filed = Filed::of(filing);
    all.retain(|other| other.key != filed.key);
    all.push(filed.clone());
    keep(cx, &all);
    let ticket = linear::create(cx, &filed).await?;
    let mut all = filings(cx);
    if let Some(stored) = all.iter_mut().find(|other| other.key == filed.key) {
        stored.ticket = Some(ticket.clone());
    }
    keep(cx, &all);
    Ok(ticket)
}
