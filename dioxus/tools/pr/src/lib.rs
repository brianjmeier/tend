//! PR verbs any scarf picks: find, view, diff, logs, edit, reply, review, merge, close, request
//! review, dismiss, attach, claim, the progress comment edited in place and the report of a fix or
//! a review, each scoped to the person's managed repositories and the named PR's own threads,
//! reviews and comments; plus what a PR owes and whether it may land. The toolset is GitHub's (T2)
//! with these verbs added, so every verb's GitHub call is charged to its one budget: a root lists
//! this toolset in place of T2's.

mod owed;
mod report;
mod rulings;
mod text;
mod verbs;

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::{Allowed, Answer, Cx, Hand, Refusal, RefusalKind, SessionId, Tool, ToolId, Toolset};

pub use owed::{ADR_LABEL, Gate, GateReport, Obligation, Owed, Standing, gates, owes};
pub use report::{FixOutcome, ReviewOutcome};
pub use rulings::Rulings;
pub use text::{BODY_AT_MOST, clip, tail};

/// Every verb this toolset adds to T2's.
pub const VERBS: [&str; 18] = [
    "pr.find",
    "pr.view",
    "pr.diff",
    "pr.logs",
    "pr.edit",
    "pr.reply",
    "pr.review",
    "pr.merge",
    "pr.close",
    "pr.request_review",
    "pr.dismiss",
    "pr.attach",
    "pr.claim",
    "pr.progress",
    "pr.owes",
    "pr.gates",
    "pr.report_fix",
    "pr.report_review",
];

fn id(name: &str) -> ToolId {
    ToolId::parse(name).unwrap_or_else(|error| unreachable!("{error}"))
}

pub fn toolset() -> Toolset {
    let mut set = github::toolset();
    set.tools.extend(VERBS.into_iter().map(|name| Arc::new(verbs::Verb(id(name))) as Arc<dyn Tool>));
    set.settings.extend(rulings::settings());
    set
}

/// A PR by its repository (`owner/name`) and number.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrRef {
    pub repo: String,
    pub number: u64,
}

/// Which PRs `pr.find` lists.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PrState {
    #[default]
    Open,
    Closed,
    Merged,
    All,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FindQuery {
    pub repo: String,
    #[serde(default)]
    pub state: PrState,
    #[serde(default)]
    pub head: Option<String>,
    #[serde(default)]
    pub base: Option<String>,
}

/// A change to a PR: its title, its description, or whether it is a draft (`ready`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Edit {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub ready: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Verdict {
    Approve,
    Comment,
    RequestChanges,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MergeHow {
    Squash,
    Merge,
    Rebase,
}

async fn call(cx: &Cx, verb: &str, input: Value) -> Answer {
    cx.call(&id(verb), input).await
}

pub async fn find(cx: &Cx, q: &FindQuery) -> Answer {
    call(cx, "pr.find", json!(q)).await
}

pub async fn view(cx: &Cx, pr: &PrRef) -> Answer {
    call(cx, "pr.view", json!({ "pr": pr })).await
}

/// One page (from 1) of the PR's changed files with their patches.
pub async fn diff(cx: &Cx, pr: &PrRef, page: u32) -> Answer {
    call(cx, "pr.diff", json!({ "pr": pr, "page": page })).await
}

/// The named check on the PR's head, with the tail of its output.
pub async fn logs(cx: &Cx, pr: &PrRef, check: &str) -> Answer {
    call(cx, "pr.logs", json!({ "pr": pr, "check": check })).await
}

pub async fn edit(cx: &Cx, pr: &PrRef, change: &Edit) -> Answer {
    call(cx, "pr.edit", json!({ "pr": pr, "change": change })).await
}

/// Replies on one of the PR's threads (and resolves it when `resolve`), or on the PR itself.
pub async fn reply(cx: &Cx, pr: &PrRef, thread: Option<&str>, body: &str, resolve: bool) -> Answer {
    call(cx, "pr.reply", json!({ "pr": pr, "thread": thread, "body": body, "resolve": resolve })).await
}

pub async fn review(cx: &Cx, pr: &PrRef, verdict: Verdict, body: &str) -> Answer {
    call(cx, "pr.review", json!({ "pr": pr, "verdict": verdict, "body": body })).await
}

pub async fn merge(cx: &Cx, pr: &PrRef, how: MergeHow) -> Answer {
    call(cx, "pr.merge", json!({ "pr": pr, "how": how })).await
}

pub async fn close(cx: &Cx, pr: &PrRef) -> Answer {
    call(cx, "pr.close", json!({ "pr": pr })).await
}

pub async fn request_review(cx: &Cx, pr: &PrRef, reviewers: &[String]) -> Answer {
    call(cx, "pr.request_review", json!({ "pr": pr, "reviewers": reviewers })).await
}

/// Dismisses each of the PR's reviews named, answering per review.
pub async fn dismiss(cx: &Cx, pr: &PrRef, reviews: &[String], why: &str) -> Answer {
    call(cx, "pr.dismiss", json!({ "pr": pr, "reviews": reviews, "why": why })).await
}

/// Posts `text` on the PR as a named attachment, its tail when it is long.
pub async fn attach(cx: &Cx, pr: &PrRef, name: &str, text: &str) -> Answer {
    call(cx, "pr.attach", json!({ "pr": pr, "name": name, "text": text })).await
}

/// Claims the PR for the caller's work, or lets go of the claim.
pub async fn claim(cx: &Cx, pr: &PrRef, release: bool) -> Answer {
    call(cx, "pr.claim", json!({ "pr": pr, "release": release })).await
}

/// Adds `line` to the caller's one progress comment on the PR, edited in place.
pub async fn progress(cx: &Cx, pr: &PrRef, line: &str) -> Answer {
    call(cx, "pr.progress", json!({ "pr": pr, "line": line })).await
}

/// What the PR owes now (`owes` over its facts read now).
pub async fn owed(cx: &Cx, pr: &PrRef, standing: &Standing) -> Answer {
    call(cx, "pr.owes", json!({ "pr": pr, "standing": standing })).await
}

/// Files where the caller's fix of the PR stands.
pub async fn report_fix(cx: &Cx, pr: &PrRef, outcome: FixOutcome, why: &str) -> Answer {
    call(cx, "pr.report_fix", json!({ "pr": pr, "outcome": outcome, "why": why })).await
}

/// Files where the caller's review of the PR stands.
pub async fn report_review(cx: &Cx, pr: &PrRef, outcome: ReviewOutcome, why: &str) -> Answer {
    call(cx, "pr.report_review", json!({ "pr": pr, "outcome": outcome, "why": why })).await
}

/// What the PR does not meet yet (`gates` over its facts read now).
pub async fn gated(cx: &Cx, pr: &PrRef) -> Answer {
    call(cx, "pr.gates", json!({ "pr": pr })).await
}

const WORDS: &str = "Brian, in words to ";

/// How the gate's allow cites the person's own typed words in `session`: T12's form for a heard
/// `Said`, written after its reviewer's reason. `reviewer_source` reads it back.
pub fn words_verdict(session: &SessionId, quote: &str) -> String {
    format!("{WORDS}{session}: “{quote}”")
}

/// Whose choice a reviewer request is: the person's own press or allow once (`checked` by the
/// person), their reviewer rule naming every login, or their words in the caller's own session, as
/// the gate's allow cites them in `words_verdict`'s form.
///
/// # Errors
///
/// `Denied` with the ask route when none of these names the reviewers.
pub fn reviewer_source(who: &Hand, checked: Option<&Allowed>, rulings: &Rulings, pr: u64, reviewers: &[String]) -> Result<String, Refusal> {
    if *who == Hand::Person {
        return Ok("the person's own press".to_owned());
    }
    if checked.is_some_and(|allowed| allowed.by == Hand::Person) {
        return Ok("the person's allow".to_owned());
    }
    if !reviewers.is_empty() && reviewers.iter().all(|login| rulings.reviewers.contains(login)) {
        return Ok("the person's reviewer rule".to_owned());
    }
    if let (Hand::Session(me), Some(allowed)) = (who, checked)
        && let Some(words) = words_in(&allowed.reason, me)
    {
        return Ok(words.to_owned());
    }
    let why = format!(
        "the person chooses reviewers. Ask them \"Request review from {} on #{pr}?\" with an ask; their answer, or their own words in your conversation, counts as their choice",
        reviewers.join(", ")
    );
    Err(Refusal { kind: RefusalKind::Denied, why })
}

/// The words verdict that ends `reason`, whole or after a sentence, citing `me`'s session.
fn words_in<'a>(reason: &'a str, me: &SessionId) -> Option<&'a str> {
    let (at, _) = reason.match_indices(WORDS).find(|(at, _)| *at == 0 || reason[..*at].ends_with(". "))?;
    let words = &reason[at..];
    let (session, quote) = words[WORDS.len()..].split_once(": “")?;
    (session == me.as_str() && quote.len() > "”".len() && quote.ends_with('”')).then_some(words)
}
