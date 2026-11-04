//! The Linear client: GraphQL over `World::http`, each ticket decoded on its own.

use std::fmt;

use serde::Deserialize;
use serde_json::{Map, Value, json};
use tend_sdk::Cx;
use tend_sdk::world::{Bytes, HttpFault, HttpRequest, Method};

use crate::{Closed, Closing, Filed, FilingKind, Project, TicketRow, token_id};

const LINEAR: &str = "https://api.linear.app/graphql";

const ROWS_QUERY: &str = "
query($team: String!, $after: String) {
  issues(filter: { team: { key: { eq: $team } }, state: { type: { nin: [\"completed\", \"canceled\"] } } }, first: 100, after: $after) {
    nodes { identifier title url priority estimate state { name } project { name } assignee { displayName } }
    pageInfo { hasNextPage endCursor }
  }
}";

const LED_QUERY: &str = "
query {
  projects(first: 100, filter: { lead: { isMe: { eq: true } }, state: { nin: [\"completed\", \"canceled\"] } }) { nodes { id name targetDate } }
}";

const CREATE_MUTATION: &str = "
mutation($input: IssueCreateInput!) {
  issueCreate(input: $input) { success issue { id identifier } }
}";

const ISSUE_ID_QUERY: &str = "
query($id: String!) {
  issue(id: $id) { id }
}";

const RELATE_MUTATION: &str = "
mutation($input: IssueRelationCreateInput!) {
  issueRelationCreate(input: $input) { success }
}";

/// What one ticket's closing is read from: its state's type, its relations and its latest comments.
const CLOSING_FIELDS: &str =
    "identifier state { type } relations(first: 20) { nodes { type relatedIssue { identifier } } } comments(last: 20) { nodes { body } }";

/// Why Linear answered nothing usable, typed from what it sent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Fault {
    NoToken,
    Unreachable(String),
    Status(u16),
    Decode(String),
    Graphql(String),
}

impl fmt::Display for Fault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Fault::NoToken => f.write_str("linear.token is not given yet"),
            Fault::Unreachable(why) => write!(f, "Linear could not be reached: {why}"),
            Fault::Status(status) => write!(f, "Linear answered HTTP {status}"),
            Fault::Decode(why) => write!(f, "Linear's answer could not be read: {why}"),
            Fault::Graphql(why) => write!(f, "Linear refused the query: {why}"),
        }
    }
}

/// Linear's whole answer to `query`, its `data` and its `errors` as it sent them.
async fn answered(cx: &Cx, query: &str, variables: Value) -> Result<Value, Fault> {
    let token = cx.setting::<Option<String>>(&token_id()).ok().flatten();
    let token = token.ok_or(Fault::NoToken)?;
    let headers = vec![("authorization".to_owned(), token), ("content-type".to_owned(), "application/json".to_owned())];
    let body = Bytes::from(json!({ "query": query, "variables": variables }).to_string());
    let answer = cx.world().http.send(HttpRequest { method: Method::Post, url: LINEAR.to_owned(), headers, body }).await;
    let answer = answer.map_err(|fault| match fault {
        HttpFault::Unreachable(why) | HttpFault::Broken(why) => Fault::Unreachable(why),
    })?;
    if !(200..300).contains(&answer.status) {
        return Err(Fault::Status(answer.status));
    }
    serde_json::from_slice(&answer.body).map_err(|error| Fault::Decode(error.to_string()))
}

fn message(error: &Value) -> String {
    error.get("message").and_then(Value::as_str).unwrap_or("an error without a message").to_owned()
}

async fn graphql(cx: &Cx, query: &str, variables: Value) -> Result<Value, Fault> {
    let mut answer = answered(cx, query, variables).await?;
    if let Some(error) = answer.get("errors").and_then(|errors| errors.get(0)) {
        return Err(Fault::Graphql(message(error)));
    }
    match answer.get_mut("data").map(Value::take) {
        Some(data) if !data.is_null() => Ok(data),
        _ => Err(Fault::Decode("no data".to_owned())),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Named {
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Person {
    display_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Node {
    identifier: String,
    title: String,
    url: String,
    priority: u8,
    #[serde(default)]
    estimate: Option<f64>,
    state: Named,
    project: Option<Named>,
    assignee: Option<Person>,
}

/// An estimate in whole points, rounded up; none for one that is not a count of points.
fn points(estimate: f64) -> Option<u32> {
    (estimate.is_finite() && (0.0..=f64::from(u32::MAX)).contains(&estimate)).then(|| estimate.ceil() as u32)
}

/// Every open ticket of `team`, page by page. A ticket that cannot be read is left out with a
/// warning naming it; the rest are read (KI-B).
pub(crate) async fn rows(cx: &Cx, team: &str) -> Result<Vec<TicketRow>, Fault> {
    let mut rows = Vec::new();
    let mut after = Value::Null;
    loop {
        let data = graphql(cx, ROWS_QUERY, json!({ "team": team, "after": after })).await?;
        let page = &data["issues"];
        let Some(nodes) = page["nodes"].as_array() else { return Err(Fault::Decode(format!("no tickets listed for {team}"))) };
        for node in nodes {
            match serde_json::from_value::<Node>(node.clone()) {
                Ok(node) => rows.push(TicketRow {
                    identifier: node.identifier,
                    title: node.title,
                    url: node.url,
                    state: node.state.name,
                    priority: node.priority,
                    project: node.project.map(|project| project.name),
                    assignee: node.assignee.map(|person| person.display_name),
                    estimate: node.estimate.and_then(points),
                    generation: 0,
                }),
                Err(error) => {
                    let named = node.get("identifier").and_then(Value::as_str).unwrap_or("a ticket without an identifier");
                    tracing::warn!("a Linear ticket could not be read and was left out: {named}: {error}");
                }
            }
        }
        let next = &page["pageInfo"]["endCursor"];
        if page["pageInfo"]["hasNextPage"] != Value::Bool(true) || next.is_null() || *next == after {
            return Ok(rows);
        }
        after = next.clone();
    }
}

pub(crate) async fn led(cx: &Cx) -> Result<Vec<Project>, Fault> {
    let data = graphql(cx, LED_QUERY, json!({})).await?;
    serde_json::from_value(data["projects"]["nodes"].clone()).map_err(|error| Fault::Decode(error.to_string()))
}

/// A ticket Linear made: the id a relation names, and its identifier.
#[derive(Deserialize)]
pub(crate) struct Made {
    pub(crate) id: String,
    pub(crate) identifier: String,
}

/// Sends the stored filing as it is, answering the new ticket.
pub(crate) async fn create(cx: &Cx, filed: &Filed) -> Result<Made, Fault> {
    let label = match filed.kind {
        FilingKind::Flake => "flake",
        FilingKind::FollowUp => "follow-up",
    };
    let input = json!({ "teamId": filed.team, "title": filed.title, "description": format!("{}\n\nFiled by Tend as a {label}.", filed.description) });
    let data = graphql(cx, CREATE_MUTATION, json!({ "input": input })).await?;
    serde_json::from_value(data["issueCreate"]["issue"].clone()).map_err(|_| Fault::Decode("Linear made no ticket".to_owned()))
}

/// Relates the ticket whose id is `id` to the ticket `to` names (`THE-7`).
pub(crate) async fn relate(cx: &Cx, id: &str, to: &str) -> Result<(), Fault> {
    let found = graphql(cx, ISSUE_ID_QUERY, json!({ "id": to })).await?;
    let Some(related) = found["issue"]["id"].as_str() else { return Err(Fault::Decode(format!("Linear has no ticket {to}"))) };
    let input = json!({ "issueId": id, "relatedIssueId": related, "type": "related" });
    let data = graphql(cx, RELATE_MUTATION, json!({ "input": input })).await?;
    match data["issueRelationCreate"]["success"] {
        Value::Bool(true) => Ok(()),
        _ => Err(Fault::Decode("Linear made no relation".to_owned())),
    }
}

/// The ticket a squash comment names, `Squashed into THE-9` or `Duplicate of THE-9` in any case.
fn squashed_into(body: &str) -> Option<String> {
    let lower = body.to_lowercase();
    ["squashed into ", "duplicate of "].iter().find_map(|lead| {
        let at = lower.find(lead)? + lead.len();
        let word: String = lower[at..].chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
        let (team, number) = word.split_once('-')?;
        let named = team.chars().next().is_some_and(|c| c.is_ascii_alphabetic()) && !number.is_empty() && number.chars().all(|c| c.is_ascii_digit());
        named.then(|| word.to_uppercase())
    })
}

/// How the ticket `node` shows closed, or `None` while it is open. A duplicate's target is
/// Linear's duplicate relation, else the latest comment that names one; a duplicate of nothing
/// named reads canceled.
fn closing_of(node: &Value) -> Option<Closing> {
    match node.pointer("/state/type").and_then(Value::as_str)? {
        "completed" => Some(Closing::Done),
        "canceled" => Some(Closing::Canceled),
        "duplicate" => {
            let relations = node.pointer("/relations/nodes").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
            let related =
                relations.iter().find(|relation| relation["type"] == "duplicate").and_then(|relation| relation["relatedIssue"]["identifier"].as_str());
            let comments = node.pointer("/comments/nodes").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
            let named = || comments.iter().rev().filter_map(|comment| comment["body"].as_str()).find_map(squashed_into);
            Some(related.map(str::to_owned).or_else(named).map_or(Closing::Canceled, |of| Closing::Duplicate { of }))
        }
        _ => None,
    }
}

/// Of `tickets`, those no longer open, read in one request with an alias each. One Linear does not
/// find is `Gone`; one it did not answer for is left out with a warning.
pub(crate) async fn closed(cx: &Cx, tickets: &[String]) -> Result<Vec<Closed>, Fault> {
    if tickets.is_empty() {
        return Ok(Vec::new());
    }
    let alias = |at: usize| format!("t{at}");
    let declared: Vec<String> = (0..tickets.len()).map(|at| format!("${}: String!", alias(at))).collect();
    let fields: Vec<String> = (0..tickets.len()).map(|at| format!("{0}: issue(id: ${0}) {{ {CLOSING_FIELDS} }}", alias(at))).collect();
    let query = format!("query({}) {{ {} }}", declared.join(", "), fields.join(" "));
    let variables: Map<String, Value> = tickets.iter().enumerate().map(|(at, ticket)| (alias(at), json!(ticket))).collect();
    let answer = answered(cx, &query, Value::Object(variables)).await?;
    let errors = answer.get("errors").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    if let Some(error) = errors.iter().find(|error| error.pointer("/path/0").is_none()) {
        return Err(Fault::Graphql(message(error)));
    }
    let missing = |name: &str| errors.iter().any(|error| error.pointer("/path/0").and_then(Value::as_str) == Some(name));
    let data = answer.get("data").cloned().unwrap_or_default();
    Ok(tickets
        .iter()
        .enumerate()
        .filter_map(|(at, ticket)| {
            let name = alias(at);
            let closing = match data.get(&name) {
                Some(Value::Null) => Some(Closing::Gone),
                Some(node) => closing_of(node),
                None if missing(&name) => Some(Closing::Gone),
                None => {
                    tracing::warn!("Linear did not answer for {ticket}, so how it closed was not read");
                    None
                }
            };
            closing.map(|closing| Closed { ticket: ticket.clone(), closing })
        })
        .collect())
}
