//! GitHub reads and the GitHub client: one query for PR facts per item, the caught-up rule,
//! per-item read failures, the last-read cache, and GitHub's GraphQL rate limit. Budget and cache
//! live in the tool's store, so every scarf that picks `github.pulls` shares one budget.

mod client;
mod facts;

use std::sync::Arc;
use std::time::Duration;

use futures::future::{self, Either};
use futures::{FutureExt, StreamExt, stream};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::world::{Instant, Method};
use tend_sdk::{Answer, At, BoxFuture, Cx, Done, Refusal, RefusalKind, Schema, SecretDecl, Tool, ToolId, Toolset, ToolsetId};

pub use client::{Again, Client, FIRST_PAUSE, Fault, Landed, WRITE_STALL, WRITE_TRIES, client};
pub use facts::{Association, Author, Ci, Comment, Dismissal, Mergeable, PrFacts, Review, ReviewState, Thread};

/// A PR's detail is read again once it is this old, even when its list fields did not change.
pub const DETAIL_MAX_AGE: Duration = Duration::from_secs(10 * 60);
/// Detail reads in flight at once.
pub const DETAIL_READS_AT_ONCE: usize = 4;
/// A detail read that has not answered by now stalls, and its PR keeps its last detail this pass.
pub const DETAIL_STALL: Duration = Duration::from_secs(20);
/// No detail read runs past this long after its pass began, well inside the tool deadline, so a
/// pass of many stalled PRs still answers: a PR not read by then keeps its last detail or fails
/// `Timeout`.
pub const DETAILS_DEADLINE: Duration = Duration::from_secs(45);

pub fn pulls_id() -> ToolId {
    ToolId::parse("github.pulls").unwrap_or_else(|error| unreachable!("{error}"))
}

/// Which repository's open PRs to read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PullsQuery {
    pub owner: String,
    pub repo: String,
}

/// One item of a read: what was read and when, or why this item alone could not be.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "item")]
pub enum Item<T> {
    /// `read_at` is when GitHub last showed these facts: the pass's moment for a fresh read, the
    /// earlier read's for facts kept after this pass's read stalled or failed.
    Read {
        facts: T,
        read_at: At,
    },
    Failed {
        number: u64,
        fault: Fault,
    },
}

impl<T> Item<T> {
    /// The caught-up rule: these facts were read after `acted_at`, the last time Tend acted on the
    /// item, so they show what that act did.
    pub fn caught_up(&self, acted_at: At) -> bool {
        matches!(self, Item::Read { read_at, .. } if *read_at > acted_at)
    }
}

pub fn toolset() -> Toolset {
    let token = SecretDecl { id: client::token_id(), label: "GitHub token".to_owned() };
    Toolset { id: ToolsetId::from_static("github"), tools: vec![Arc::new(Pulls)], settings: Vec::new(), secrets: vec![token] }
}

/// The open PRs of `q`'s repository, each read on its own: one failed item is `Item::Failed`,
/// never a failed pass.
pub async fn pulls(cx: &Cx, q: PullsQuery) -> Result<Vec<Item<PrFacts>>, Answer> {
    let done = cx.call(&pulls_id(), json!(q)).await.into_done()?;
    let items = done.fields().get("items").cloned().unwrap_or_default();
    serde_json::from_value(items).map_err(|error| Answer::Refused(refusal(RefusalKind::Invalid, format!("github.pulls answered no items: {error}"))))
}

/// One PR's facts, read now and charged to `client`'s budget; `Ok(None)` when the repository has no
/// PR by that number. A tool of this toolset reads a PR it is about to write to with it.
pub async fn pull(client: &Client, owner: &str, repo: &str, number: u64) -> Result<Option<PrFacts>, Fault> {
    let vars = json!({ "owner": owner, "name": repo, "number": number });
    let mut data = client.graphql(facts::DETAIL_QUERY, vars.clone()).await?;
    let mut pull = data.pointer_mut("/repository/pullRequest").map(Value::take).unwrap_or_default();
    let tend = data.pointer("/viewer/login").and_then(Value::as_str).map(str::to_owned);
    for (field, older) in facts::PAGED {
        if let Some(list) = pull.get_mut(field) {
            page_back(client, &vars, list, field, older).await?;
        }
    }
    let default = data.pointer("/repository/defaultBranchRef/name").and_then(Value::as_str);
    let base = pull.get("baseRefName").and_then(Value::as_str);
    if let (Some(default), Some(base), Some(head)) = (default, base, pull.get("headRefOid").and_then(Value::as_str))
        && default != base
    {
        let (runs, whole) = check_runs(client, owner, repo, head).await?;
        facts::with_runs(&mut pull, runs, whole);
    }
    facts::facts_of(pull, tend).map_err(|error| Fault::Decode { why: error.to_string() })
}

/// The check runs at `head`, page by page, up to `MOST_PAGES` pages, and whether they reached the
/// count GitHub gave.
async fn check_runs(client: &Client, owner: &str, repo: &str, head: &str) -> Result<(Vec<Value>, bool), Fault> {
    let mut runs = Vec::new();
    for page in 1..=facts::MOST_PAGES {
        let read = client.rest(Method::Get, &format!("/repos/{owner}/{repo}/commits/{head}/check-runs?per_page=100&page={page}"), None).await?;
        let listed = facts::rest_runs(&read);
        let total = read.get("total_count").and_then(Value::as_u64);
        let stopped = listed.is_empty();
        runs.extend(listed);
        let read_all = total.is_some_and(|total| u64::try_from(runs.len()).unwrap_or(u64::MAX) >= total);
        if read_all || stopped {
            return Ok((runs, read_all));
        }
    }
    Ok((runs, false))
}

/// Reads `list` (the PR's `field`) back to its start, page by page, oldest nodes first. A list that
/// stops paging before its start keeps saying it has more, so it is not read whole.
async fn page_back(client: &Client, vars: &Value, list: &mut Value, field: &str, older: &str) -> Result<(), Fault> {
    for _ in 0..facts::MOST_PAGES {
        let before = match (list.pointer("/pageInfo/hasPreviousPage"), list.pointer("/pageInfo/startCursor").and_then(Value::as_str)) {
            (Some(Value::Bool(true)), Some(before)) => before.to_owned(),
            _ => return Ok(()),
        };
        let mut vars = vars.clone();
        vars["before"] = json!(before);
        let mut data = client.graphql(older, vars).await?;
        let Some(mut page) = data.pointer_mut(&format!("/repository/pullRequest/{field}")).map(Value::take) else { return Ok(()) };
        if page.pointer("/pageInfo/startCursor").and_then(Value::as_str) == Some(before.as_str()) {
            return Ok(());
        }
        let mut nodes = page.get_mut("nodes").and_then(Value::as_array_mut).map(std::mem::take).unwrap_or_default();
        nodes.extend(list.get_mut("nodes").and_then(Value::as_array_mut).map(std::mem::take).unwrap_or_default());
        *list = json!({ "pageInfo": page.get_mut("pageInfo").map(Value::take), "nodes": nodes });
    }
    Ok(())
}

fn refusal(kind: RefusalKind, why: String) -> Refusal {
    Refusal { kind, why }
}

fn refused_for(fault: &Fault) -> Refusal {
    let kind = match fault {
        Fault::NoToken => RefusalKind::Invalid,
        _ => RefusalKind::Unreachable,
    };
    refusal(kind, fault.to_string())
}

struct Pulls;

impl Tool for Pulls {
    fn id(&self) -> ToolId {
        pulls_id()
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "description": "Every open PR of a GitHub repository with its facts; a PR that could not be read comes back as a failed item.",
            "properties": { "owner": { "type": "string" }, "repo": { "type": "string" } },
            "required": ["owner", "repo"],
            "additionalProperties": false,
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let q: PullsQuery = match serde_json::from_value(input) {
                Ok(q) => q,
                Err(error) => return Answer::Refused(refusal(RefusalKind::Invalid, format!("github.pulls takes owner and repo: {error}"))),
            };
            match read(cx, &q).await {
                Ok(items) => Answer::Done(Done::new("items", json!(items))),
                Err(fault) => Answer::Refused(refused_for(&fault)),
            }
        }
        .boxed()
    }
}

/// The last detail read of one PR, and the list fields it was read under.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Detail {
    listed: Value,
    at: At,
    facts: PrFacts,
}

fn details_of(q: &PullsQuery) -> String {
    format!("detail:{}/{}#", q.owner, q.repo)
}

fn detail_key(q: &PullsQuery, number: u64) -> String {
    format!("{}{number}", details_of(q))
}

async fn read(cx: &Cx, q: &PullsQuery) -> Result<Vec<Item<PrFacts>>, Fault> {
    let client = client(cx);
    let by = cx.world().clock.now() + DETAILS_DEADLINE;
    let listed = list(&client, q).await?;
    let now = cx.world().clock.wall();
    let open: Vec<String> = listed.iter().filter_map(|node| node.get("number")?.as_u64()).map(|number| detail_key(q, number)).collect();
    let items: Vec<Option<Item<PrFacts>>> =
        stream::iter(listed).map(|node| item_of(cx, &client, q, node, now, by)).buffered(DETAIL_READS_AT_ONCE).collect().await;
    let prefix = details_of(q);
    for gone in cx.store().keys().into_iter().filter(|key| key.starts_with(&prefix) && !open.contains(key)) {
        let _ = cx.store().remove(&gone);
    }
    Ok(items.into_iter().flatten().collect())
}

/// Every open PR's list fields, page by page.
async fn list(client: &Client, q: &PullsQuery) -> Result<Vec<Value>, Fault> {
    let mut listed = Vec::new();
    let mut after = Value::Null;
    loop {
        let data = client.graphql(facts::LIST_QUERY, json!({ "owner": q.owner, "name": q.repo, "after": after })).await?;
        let page = &data["repository"]["pullRequests"];
        let Some(nodes) = page["nodes"].as_array() else { return Err(Fault::Decode { why: format!("no open PRs listed for {}/{}", q.owner, q.repo) }) };
        listed.extend(nodes.iter().cloned());
        let next = &page["pageInfo"]["endCursor"];
        if page["pageInfo"]["hasNextPage"] != Value::Bool(true) || next.is_null() || *next == after {
            return Ok(listed);
        }
        after = next.clone();
    }
}

async fn item_of(cx: &Cx, client: &Client, q: &PullsQuery, listed: Value, now: At, by: Instant) -> Option<Item<PrFacts>> {
    let Some(number) = listed.get("number").and_then(Value::as_u64) else {
        return Some(Item::Failed { number: 0, fault: Fault::Decode { why: "a listed PR has no number".to_owned() } });
    };
    let key = detail_key(q, number);
    let cached: Option<Detail> = cx.store().get(&key).and_then(|kept| serde_json::from_value(kept).ok());
    let fresh = |detail: &Detail| detail.listed == listed && now.duration_since(detail.at).unsigned_abs() < DETAIL_MAX_AGE;
    if let Some(detail) = cached.as_ref().filter(|detail| fresh(detail)) {
        return Some(Item::Read { facts: detail.facts.clone(), read_at: now });
    }
    match detail(cx, client, q, number, by).await {
        Ok(Some(facts)) => {
            let _ = cx.store().put(&key, json!(Detail { listed, at: now, facts: facts.clone() }));
            Some(Item::Read { facts, read_at: now })
        }
        Ok(None) => None,
        Err(fault) => Some(match cached {
            Some(kept) => Item::Read { facts: kept.facts, read_at: kept.at },
            None => Item::Failed { number, fault },
        }),
    }
}

/// One PR's detail, or `Timeout` once it has stalled for `DETAIL_STALL` or the pass reaches `by`.
async fn detail(cx: &Cx, client: &Client, q: &PullsQuery, number: u64, by: Instant) -> Result<Option<PrFacts>, Fault> {
    let world = cx.world();
    let until = by.min(world.clock.now() + DETAIL_STALL);
    if world.clock.now() >= until {
        return Err(Fault::Timeout);
    }
    let stall = world.timers.sleep_until(until);
    match future::select(pull(client, &q.owner, &q.repo, number).boxed(), stall).await {
        Either::Left((answer, _)) => answer,
        Either::Right(((), _)) => Err(Fault::Timeout),
    }
}

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches};

    use super::{PullsQuery, toolset};

    #[test]
    fn github_pulls_declares_the_input_it_decodes() {
        assert_eq!(input_mismatches(&toolset(), &[("github.pulls", input::<PullsQuery>())]), Vec::<String>::new());
    }
}
