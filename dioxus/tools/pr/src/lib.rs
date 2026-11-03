//! PR verbs any scarf picks: find, view, diff, logs, edit, reply, review, merge, close, request
//! review, dismiss, attach, claim, the progress comment edited in place and the report of a fix or
//! a review, each scoped to the person's managed repositories and the named PR's own threads,
//! reviews and comments; plus what a PR owes and whether it may land. The toolset is GitHub's (T2)
//! with these verbs added, so every verb's GitHub call is charged to its one budget: a root lists
//! this toolset in place of T2's.

pub mod brief;
mod locks;
mod owed;
mod report;
mod rules;
mod rulings;
mod text;
mod verbs;

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::{Allowed, Answer, Cx, GardenId, Hand, Quoted, Refusal, RefusalKind, Tool, ToolId, Toolset};

pub use owed::{ADR_LABEL, Gate, GateReport, Obligation, Owed, Standing, gates, owes, trusted};
pub use report::{FixOutcome, JudgmentOutcome, ReviewOutcome};
pub use rules::{MERGE_RULES_CHECK, ProofKind};
pub use rulings::Rulings;
pub use text::{BODY_AT_MOST, clip, tail};

/// Every verb this toolset adds to T2's.
pub const VERBS: [&str; 28] = [
    "pr.find",
    "pr.view",
    "pr.diff",
    "pr.logs",
    "pr.edit",
    "pr.reply",
    "pr.review",
    "pr.merge",
    "pr.auto_merge",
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
    "pr.report_judgment",
    "pr.merge_rules",
    "pr.rule_met",
    "pr.keep_rules",
    "pr.place",
    "pr.placed",
    "pr.set_gate",
    "pr.lift_gate",
    "pr.resolve_bot",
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

/// Files the caller's answer to a judgment on the PR.
pub async fn report_judgment(cx: &Cx, pr: &PrRef, outcome: JudgmentOutcome, why: &str) -> Answer {
    call(cx, "pr.report_judgment", json!({ "pr": pr, "outcome": outcome, "why": why })).await
}

/// Sets every rule the PR must meet before it merges (`after: #<pr>`, `preview`, `testRecord`,
/// `approvals: <n>`, `note: <text>`), replacing the ones it has, and keeps them at once.
pub async fn merge_rules(cx: &Cx, pr: &PrRef, rules: &[String]) -> Answer {
    call(cx, "pr.merge_rules", json!({ "pr": pr, "rules": rules })).await
}

/// Records the PR's preview or test-record rule met at its current head, with the comment showing it.
pub async fn rule_met(cx: &Cx, pr: &PrRef, rule: ProofKind, link: &str) -> Answer {
    call(cx, "pr.rule_met", json!({ "pr": pr, "rule": rule, "link": link })).await
}

/// What a keep of a PR's merge rules left: the rules unmet, the writes it could not make, and
/// whether the person's Draft press holds the PR until their own Merge press, and its named gates
/// still open, in words.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Kept {
    pub unmet: Vec<String>,
    #[serde(default)]
    pub troubles: Vec<String>,
    #[serde(default)]
    pub held: bool,
    #[serde(default)]
    pub gated: Vec<String>,
}

/// The person's Auto merge press: GitHub merges the PR once it may, or no longer does.
pub async fn auto_merge(cx: &Cx, pr: &PrRef, on: bool) -> Answer {
    call(cx, "pr.auto_merge", json!({ "pr": pr, "on": on })).await
}

/// Gates the PR by `name` until the check `check` passes at its head: until then it stays a draft
/// with auto-merge off and only the person merges it. A session replaces only a gate it set.
pub async fn set_gate(cx: &Cx, pr: &PrRef, name: &str, check: &str) -> Answer {
    call(cx, "pr.set_gate", json!({ "pr": pr, "name": name, "until": { "check": check } })).await
}

/// Gates the PR by `name` until a file `pattern` names is filed on the calling session's desk.
pub async fn set_file_gate(cx: &Cx, pr: &PrRef, name: &str, pattern: &str) -> Answer {
    call(cx, "pr.set_gate", json!({ "pr": pr, "name": name, "until": { "file": pattern } })).await
}

/// Asks the review bot to resolve its threads on the PR, once per head.
pub async fn resolve_bot(cx: &Cx, pr: &PrRef) -> Answer {
    call(cx, "pr.resolve_bot", json!({ "pr": pr })).await
}

/// Lifts the PR's gate `name`: the person's alone.
pub async fn lift_gate(cx: &Cx, pr: &PrRef, name: &str) -> Answer {
    call(cx, "pr.lift_gate", json!({ "pr": pr, "name": name })).await
}

/// Judges the PR's merge rules at its head now and writes what they ask. `seen` is what the caller
/// read this tick: the PR's facts and the numbers of its repository's open PRs, so neither is read
/// again.
pub async fn keep_rules(cx: &Cx, pr: &PrRef, seen: Option<(&github::PrFacts, &[u64])>) -> Result<Kept, Answer> {
    let input = match seen {
        Some((facts, open)) => json!({ "pr": pr, "facts": facts, "open": open }),
        None => json!({ "pr": pr }),
    };
    let done = call(cx, "pr.keep_rules", input).await.into_done()?;
    serde_json::from_value(Value::Object(done.fields().clone()))
        .map_err(|error| Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: format!("the kept merge rules did not read: {error}") }))
}

fn numbers(answer: Answer) -> Result<Vec<u64>, Answer> {
    let done = answer.into_done()?;
    serde_json::from_value(done.fields().get("placed").cloned().unwrap_or_default())
        .map_err(|error| Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: format!("the placements did not read: {error}") }))
}

/// Places the open PRs of `repo` in `garden`: those `read` this tick, and those `skipped` this
/// tick only where they were placed before; every other PR leaves it. Answers the PRs new to it.
pub async fn place(cx: &Cx, repo: &str, garden: &GardenId, read: &[u64], skipped: &[u64]) -> Result<Vec<u64>, Answer> {
    numbers(call(cx, "pr.place", json!({ "repo": repo, "garden": garden, "read": read, "skipped": skipped })).await)
}

/// The PRs of `repo` placed in the caller's garden.
pub async fn placed(cx: &Cx, repo: &str) -> Result<Vec<u64>, Answer> {
    numbers(call(cx, "pr.placed", json!({ "repo": repo })).await)
}

/// What the PR does not meet yet (`gates` over its facts read now).
pub async fn gated(cx: &Cx, pr: &PrRef) -> Answer {
    call(cx, "pr.gates", json!({ "pr": pr })).await
}

/// Whose choice a reviewer request is: the person's own press or allow once (`checked` by the
/// person), their reviewer rule naming every login, or their words in the caller's own session, as
/// the gate's allow carries them typed; a reason's text never counts.
fn reviewer_source(who: &Hand, checked: Option<&Allowed>, rulings: &Rulings, pr: u64, reviewers: &[String]) -> Result<String, Refusal> {
    if *who == Hand::Person {
        return Ok("the person's own press".to_owned());
    }
    if checked.is_some_and(|allowed| allowed.by == Hand::Person) {
        return Ok("the person's allow".to_owned());
    }
    if !reviewers.is_empty() && reviewers.iter().all(|login| rulings.reviewers.contains(login)) {
        return Ok("the person's reviewer rule".to_owned());
    }
    if let (Hand::Session(me), Some(Quoted { session, quote })) = (who, checked.and_then(|allowed| allowed.words.as_ref()))
        && session == me
        && !quote.is_empty()
    {
        return Ok(format!("Brian, in words to {session}: “{quote}”"));
    }
    let why = format!(
        "the person chooses reviewers. Ask them \"Request review from {} on #{pr}?\" with an ask; their answer, or their own words in your conversation, counts as their choice",
        reviewers.join(", ")
    );
    Err(Refusal { kind: RefusalKind::Denied, why })
}
