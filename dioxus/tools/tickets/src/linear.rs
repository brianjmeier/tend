//! The Linear client: GraphQL over `World::http`, each ticket decoded on its own.

use std::fmt;

use serde::Deserialize;
use serde_json::{Value, json};
use tend_sdk::Cx;
use tend_sdk::world::{Bytes, HttpFault, HttpRequest, Method};

use crate::{Filed, FilingKind, Project, TicketRow, token_id};

const LINEAR: &str = "https://api.linear.app/graphql";

const ROWS_QUERY: &str = "
query($team: String!, $after: String) {
  issues(filter: { team: { key: { eq: $team } }, state: { type: { nin: [\"completed\", \"canceled\"] } } }, first: 100, after: $after) {
    nodes { identifier title url priority state { name } project { name } assignee { displayName } }
    pageInfo { hasNextPage endCursor }
  }
}";

const LED_QUERY: &str = "
query {
  projects(first: 100, filter: { lead: { isMe: { eq: true } }, state: { nin: [\"completed\", \"canceled\"] } }) { nodes { id name targetDate } }
}";

const CREATE_MUTATION: &str = "
mutation($input: IssueCreateInput!) {
  issueCreate(input: $input) { success issue { identifier } }
}";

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

async fn graphql(cx: &Cx, query: &str, variables: Value) -> Result<Value, Fault> {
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
    let mut answer: Value = serde_json::from_slice(&answer.body).map_err(|error| Fault::Decode(error.to_string()))?;
    if let Some(error) = answer.get("errors").and_then(|errors| errors.get(0)) {
        return Err(Fault::Graphql(error.get("message").and_then(Value::as_str).unwrap_or("an error without a message").to_owned()));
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
    state: Named,
    project: Option<Named>,
    assignee: Option<Person>,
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

/// Sends the stored filing as it is, answering the new ticket's identifier.
pub(crate) async fn create(cx: &Cx, filed: &Filed) -> Result<String, Fault> {
    let label = match filed.kind {
        FilingKind::Flake => "flake",
        FilingKind::FollowUp => "follow-up",
    };
    let input = json!({ "teamId": filed.team, "title": filed.title, "description": format!("{}\n\nFiled by Tend as a {label}.", filed.description) });
    let data = graphql(cx, CREATE_MUTATION, json!({ "input": input })).await?;
    data["issueCreate"]["issue"]["identifier"].as_str().map(str::to_owned).ok_or_else(|| Fault::Decode("Linear made no ticket".to_owned()))
}
