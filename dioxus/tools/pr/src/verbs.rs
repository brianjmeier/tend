//! Each `pr.*` tool: its input, its scope (a managed repository, the named PR's own threads,
//! reviews and comments) and its GitHub call through T2's client.

use futures::FutureExt;
use github::{Client, Fault, PrFacts};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::world::Method;
use tend_sdk::{Answer, At, BoxFuture, Cx, Done, GardenId, Hand, Refusal, RefusalKind, Report, Schema, TOOL_DEADLINE, Tool, ToolId, Work};

use crate::brief;
use crate::locks;
use crate::report::{Filed, ReportIn, outcomes};
use crate::rules::{self, ProofKind, RULE_KINDS};
use crate::voice;
use crate::{
    BODY_AT_MOST, Edit, FindQuery, FixOutcome, Gate, JudgmentOutcome, MergeHow, PrRef, PrState, ReviewOutcome, Rulings, Standing, Verdict, clip, gates, owes,
    reviewer_source, tail,
};

/// How much of a check's output `pr.logs` and of a text `pr.attach` keeps: its tail.
const LOG_TAIL: usize = 20_000;

pub(crate) struct Verb(pub(crate) ToolId);

pub(crate) fn refused(kind: RefusalKind, why: impl Into<String>) -> Answer {
    Answer::Refused(Refusal { kind, why: why.into() })
}

fn fault(fault: &Fault) -> Answer {
    let kind = match fault {
        Fault::NoToken => RefusalKind::Invalid,
        _ => RefusalKind::Unreachable,
    };
    refused(kind, fault.to_string())
}

fn parse<T: DeserializeOwned>(verb: &str, input: Value) -> Result<T, Answer> {
    serde_json::from_value(input).map_err(|error| refused(RefusalKind::Invalid, format!("{verb} does not take that input: {error}")))
}

/// A PR in a repository the person manages: the only thing a verb acts on.
pub(crate) struct Scoped {
    pub(crate) owner: String,
    pub(crate) name: String,
    pub(crate) number: u64,
}

impl Scoped {
    pub(crate) fn path(&self, rest: &str) -> String {
        format!("/repos/{}/{}{rest}", self.owner, self.name)
    }

    pub(crate) fn pull(&self, rest: &str) -> String {
        self.path(&format!("/pulls/{}{rest}", self.number))
    }

    pub(crate) fn issue(&self, rest: &str) -> String {
        self.path(&format!("/issues/{}{rest}", self.number))
    }

    pub(crate) fn key(&self, kind: &str) -> String {
        format!("{kind}:{}/{}#{}", self.owner, self.name, self.number)
    }
}

fn repository(rulings: &Rulings, repo: &str) -> Result<(String, String), Answer> {
    let managed = rulings.repositories.iter().any(|each| each == repo);
    match (managed, repo.split_once('/')) {
        (true, Some((owner, name))) => Ok((owner.to_owned(), name.to_owned())),
        _ => Err(refused(
            RefusalKind::Denied,
            format!(
                "{repo} is not a repository Tend works on ({}); the person adds one in settings, under github.repositories",
                rulings.repositories.join(", ")
            ),
        )),
    }
}

fn scope(rulings: &Rulings, pr: &PrRef) -> Result<Scoped, Answer> {
    let (owner, name) = repository(rulings, &pr.repo)?;
    Ok(Scoped { owner, name, number: pr.number })
}

pub(crate) async fn facts(client: &Client, pr: &Scoped) -> Result<PrFacts, Answer> {
    match github::pull(client, &pr.owner, &pr.name, pr.number).await {
        Ok(Some(facts)) => Ok(facts),
        Ok(None) => Err(refused(RefusalKind::Unknown { closest: Vec::new() }, format!("{}/{} has no PR #{}", pr.owner, pr.name, pr.number))),
        Err(error) => Err(fault(&error)),
    }
}

pub(crate) async fn rest(client: &Client, method: Method, path: &str, body: Option<Value>) -> Result<Value, Answer> {
    client.rest(method, path, body).await.map_err(|error| fault(&error))
}

pub(crate) async fn graphql(client: &Client, query: &str, variables: Value) -> Result<Value, Answer> {
    client.graphql(query, variables).await.map_err(|error| fault(&error))
}

pub(crate) fn hand_words(hand: &Hand) -> String {
    match hand {
        Hand::Person => "the person".to_owned(),
        Hand::Session(session) => format!("session {session}"),
        Hand::Tendy(tendy) => format!("Tendy {tendy}"),
        Hand::Tend => "Tend".to_owned(),
        Hand::Machine(machine) => format!("machine {machine}"),
    }
}

/// The gates `unmet` leaves for `who`: the person alone passes the ADR gate.
fn blocking(unmet: Vec<Gate>, who: &Hand) -> Vec<Gate> {
    unmet.into_iter().filter(|gate| !(*gate == Gate::Adr && *who == Hand::Person)).collect()
}

fn gate_refusal(number: u64, what: &str, unmet: &[Gate]) -> Answer {
    let words: Vec<&str> = unmet.iter().map(|gate| gate.words()).collect();
    refused(RefusalKind::Denied, format!("#{number} does not {what}: {}", words.join("; ")))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct On {
    pr: PrRef,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SetGateIn {
    pr: PrRef,
    name: String,
    until: locks::Until,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LiftGateIn {
    pr: PrRef,
    name: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct KeepIn {
    pr: PrRef,
    /// `PrFacts` as `github.pulls` answered them; decoded where it is used.
    #[serde(default)]
    facts: Option<Value>,
    #[serde(default)]
    open: Vec<u64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DiffIn {
    pr: PrRef,
    page: u32,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LogsIn {
    pr: PrRef,
    check: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EditIn {
    pr: PrRef,
    change: Edit,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReplyIn {
    pr: PrRef,
    thread: Option<String>,
    body: String,
    resolve: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReviewIn {
    pr: PrRef,
    verdict: Verdict,
    body: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AutoMergeIn {
    pr: PrRef,
    on: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MergeIn {
    pr: PrRef,
    how: MergeHow,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReviewersIn {
    pr: PrRef,
    reviewers: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DismissIn {
    pr: PrRef,
    reviews: Vec<String>,
    why: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AttachIn {
    pr: PrRef,
    name: String,
    text: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ClaimIn {
    pr: PrRef,
    release: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProgressIn {
    pr: PrRef,
    line: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct OwesIn {
    pr: PrRef,
    #[serde(default)]
    standing: Standing,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MergeRulesIn {
    pr: PrRef,
    rules: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RuleMetIn {
    pr: PrRef,
    rule: ProofKind,
    link: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PlaceIn {
    repo: String,
    garden: GardenId,
    read: Vec<u64>,
    skipped: Vec<u64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PlacedIn {
    repo: String,
}

/// The garden a repository's open PRs are placed in, and which of them are.
#[derive(Serialize, Deserialize)]
struct Placement {
    garden: GardenId,
    prs: Vec<u64>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Claimed {
    by: Hand,
    since: At,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    comment: Option<u64>,
    lines: Vec<String>,
    /// How many of `lines` the comment shows.
    shown: usize,
    /// Since when a call writes the comment; it writes every line added meanwhile.
    writing: Option<At>,
    /// How many times the comment was written, so its running phrase moves on with each edit.
    #[serde(default)]
    edits: usize,
}

impl Progress {
    /// The comment and lines to write when the call may write them: none while another call writes
    /// (until its call's deadline has passed) or once the comment shows every line.
    fn take_write(&mut self, now: At) -> Option<(Option<u64>, Vec<String>, usize)> {
        let held = self.writing.is_some_and(|since| now.duration_since(since).unsigned_abs() < TOOL_DEADLINE);
        if held || self.shown == self.lines.len() {
            return None;
        }
        self.writing = Some(now);
        Some((self.comment, self.lines.clone(), self.edits))
    }
}

const FIND: &str = "query($owner: String!, $name: String!, $states: [PullRequestState!], $head: String, $base: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: 30, states: $states, headRefName: $head, baseRefName: $base, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes { number title url state isDraft headRefName baseRefName headRefOid }
    }
  }
}";
pub(crate) const READY: &str = "mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { clientMutationId } }";
pub(crate) const DRAFT: &str = "mutation($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { clientMutationId } }";
const THREAD_REPLY: &str = "mutation($thread: ID!, $body: String!) { addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $thread, body: $body }) { clientMutationId } }";
const RESOLVE: &str = "mutation($thread: ID!) { resolveReviewThread(input: { threadId: $thread }) { clientMutationId } }";
const DISMISS: &str =
    "mutation($review: ID!, $why: String!) { dismissPullRequestReview(input: { pullRequestReviewId: $review, message: $why }) { clientMutationId } }";

async fn find(rulings: &Rulings, client: &Client, input: Value) -> Result<Done, Answer> {
    let q: FindQuery = parse("pr.find", input)?;
    let (owner, name) = repository(rulings, &q.repo)?;
    let states = match q.state {
        PrState::Open => json!(["OPEN"]),
        PrState::Closed => json!(["CLOSED"]),
        PrState::Merged => json!(["MERGED"]),
        PrState::All => Value::Null,
    };
    let data = graphql(client, FIND, json!({ "owner": owner, "name": name, "states": states, "head": q.head, "base": q.base })).await?;
    Ok(Done::new("prs", data["repository"]["pullRequests"]["nodes"].clone()))
}

async fn edit(cx: &Cx, rulings: &Rulings, client: &Client, input: Value) -> Result<Done, Answer> {
    let EditIn { pr, change } = parse("pr.edit", input)?;
    let pr = scope(rulings, &pr)?;
    if change.title.is_some() || change.body.is_some() {
        let mut fields = serde_json::Map::new();
        fields.extend(change.title.map(|title| ("title".to_owned(), json!(clip(&title, 256)))));
        fields.extend(change.body.map(|body| ("body".to_owned(), json!(clip(&body, BODY_AT_MOST)))));
        rest(client, Method::Patch, &pr.pull(""), Some(Value::Object(fields))).await?;
    }
    if let Some(ready) = change.ready {
        let facts = facts(client, &pr).await?;
        let unmet = blocking(gates(&facts, rulings).ready, &cx.caller().who);
        if ready && !unmet.is_empty() {
            return Err(gate_refusal(pr.number, "leave draft, so it stays one", &unmet));
        }
        let who = &cx.caller().who;
        let refusal = || locks::refusal(cx, &pr, false).or_else(|| rules::hold_refusal(cx, &pr, who)).or_else(|| rules::ready_refusal(cx, &pr, &facts.head));
        if let Some(why) = ready.then(refusal).flatten() {
            return Err(refused(RefusalKind::Denied, why));
        }
        graphql(client, if ready { READY } else { DRAFT }, json!({ "id": facts.id })).await?;
        if !ready && *who == Hand::Person {
            rules::hold(cx, &pr, true)?;
        }
    }
    Ok(Done::new("edited", pr.number))
}

async fn reply(rulings: &Rulings, client: &Client, input: Value) -> Result<Done, Answer> {
    let ReplyIn { pr, thread, body, resolve } = parse("pr.reply", input)?;
    let pr = scope(rulings, &pr)?;
    let body = clip(&body, BODY_AT_MOST);
    let Some(thread) = thread else {
        if resolve {
            return Err(refused(RefusalKind::Invalid, "resolve names a thread; a reply on the PR itself resolves nothing"));
        }
        rest(client, Method::Post, &pr.issue("/comments"), Some(json!({ "body": body }))).await?;
        return Ok(Done::new("replied", pr.number));
    };
    let facts = facts(client, &pr).await?;
    if !facts.threads.iter().any(|own| own.id == thread) {
        return Err(refused(RefusalKind::Denied, format!("{thread} is not one of #{}'s threads; nothing was sent", pr.number)));
    }
    graphql(client, THREAD_REPLY, json!({ "thread": thread, "body": body })).await?;
    if resolve {
        graphql(client, RESOLVE, json!({ "thread": thread })).await?;
    }
    Ok(Done::new("replied", thread).with("resolved", resolve))
}

async fn merge(cx: &Cx, rulings: &Rulings, client: &Client, input: Value) -> Result<Done, Answer> {
    let MergeIn { pr, how } = parse("pr.merge", input)?;
    let pr = scope(rulings, &pr)?;
    let facts = facts(client, &pr).await?;
    let unmet = blocking(gates(&facts, rulings).land, &cx.caller().who);
    if !unmet.is_empty() {
        return Err(gate_refusal(pr.number, "land yet", &unmet));
    }
    let who = &cx.caller().who;
    let refusal = locks::refusal(cx, &pr, true).or_else(|| rules::hold_refusal(cx, &pr, who)).or_else(|| rules::merge_refusal(cx, &pr, &facts.head));
    if let Some(why) = refusal {
        return Err(refused(RefusalKind::Denied, why));
    }
    let body = json!({ "merge_method": how, "sha": facts.head });
    rest(client, Method::Put, &pr.pull("/merge"), Some(body)).await?;
    if *who == Hand::Person {
        rules::hold(cx, &pr, false)?;
    }
    Ok(Done::new("merged", pr.number).with("head", facts.head))
}

/// The person's Auto merge press. Tend itself only restores what it turned off (`rules::keep`).
async fn auto_merge(cx: &Cx, rulings: &Rulings, client: &Client, input: Value) -> Result<Done, Answer> {
    let AutoMergeIn { pr, on } = parse("pr.auto_merge", input)?;
    let pr = scope(rulings, &pr)?;
    if !locks::persons(&cx.caller().who, cx.checked()) {
        return Err(refused(RefusalKind::Denied, format!("only the person turns #{}'s auto merge on or off", pr.number)));
    }
    if let Some(why) = locks::refusal(cx, &pr, false).filter(|_| on) {
        return Err(refused(RefusalKind::Denied, why));
    }
    let facts = facts(client, &pr).await?;
    let blocked = || rules::merge_refusal(cx, &pr, &facts.head).or_else(|| facts.draft.then(|| format!("#{} is a draft: mark it ready first", pr.number)));
    if let Some(why) = on.then(blocked).flatten() {
        return Err(refused(RefusalKind::Denied, why));
    }
    rules::press_auto_merge(cx, client, &pr, &facts, on).await?;
    Ok(Done::new("autoMerge", on).with("pr", pr.number))
}

async fn request_review(cx: &Cx, rulings: &Rulings, client: &Client, input: Value) -> Result<Done, Answer> {
    let ReviewersIn { pr, reviewers } = parse("pr.request_review", input)?;
    let pr = scope(rulings, &pr)?;
    let source = reviewer_source(&cx.caller().who, cx.checked(), rulings, pr.number, &reviewers).map_err(Answer::Refused)?;
    rest(client, Method::Post, &pr.pull("/requested_reviewers"), Some(json!({ "reviewers": reviewers }))).await?;
    Ok(Done::new("requested", reviewers).with("source", source))
}

async fn dismiss(rulings: &Rulings, client: &Client, input: Value) -> Result<Done, Answer> {
    let DismissIn { pr, reviews, why } = parse("pr.dismiss", input)?;
    let pr = scope(rulings, &pr)?;
    let facts = facts(client, &pr).await?;
    let mut items = Vec::new();
    for review in reviews {
        let item = match facts.reviews.iter().any(|own| own.id == review) {
            false => json!({ "review": review, "refused": format!("not one of #{}'s reviews; nothing was sent", pr.number) }),
            true => match graphql(client, DISMISS, json!({ "review": review, "why": clip(&why, BODY_AT_MOST) })).await {
                Ok(_) => json!({ "review": review, "dismissed": true }),
                Err(Answer::Refused(refusal)) => json!({ "review": review, "refused": refusal.why }),
                Err(answer) => return Err(answer),
            },
        };
        items.push(item);
    }
    Ok(Done::new("items", items))
}

/// A fence one backtick longer than any run of backticks in `text`.
fn fence(text: &str) -> String {
    let longest = text.split(|c| c != '`').map(str::len).max().unwrap_or(0);
    "`".repeat(longest.max(2) + 1)
}

async fn attach(rulings: &Rulings, client: &Client, input: Value) -> Result<Done, Answer> {
    let AttachIn { pr, name, text } = parse("pr.attach", input)?;
    let pr = scope(rulings, &pr)?;
    let text = tail(&text, LOG_TAIL);
    let fence = fence(&text);
    let name = clip(&name, 200);
    let body = format!("<details><summary>{name}</summary>\n\n{fence}text\n{text}\n{fence}\n</details>");
    let posted = rest(client, Method::Post, &pr.issue("/comments"), Some(json!({ "body": body }))).await?;
    Ok(Done::new("attached", name).with("url", posted["html_url"].clone()))
}

/// `pr.resolve_bot` (bf0247ffd): posts exactly the person's `github.bot_nudge` on the PR, once per head. A post
/// GitHub did not answer that landed anyway (one more of Tend's own such comments on a read after
/// it) counts as posted, so it is never repeated.
async fn resolve_bot(cx: &Cx, rulings: &Rulings, client: &Client, pr: &Scoped) -> Result<Done, Answer> {
    let nudge = rulings.bot_nudge.trim();
    if nudge.is_empty() {
        return Err(refused(RefusalKind::Invalid, "github.bot_nudge is empty: no comment asks the review bot to resolve its threads"));
    }
    let before = facts(client, pr).await?;
    let asked = pr.key(&format!("resolve:{}", before.head));
    let at = before.head.get(..7).unwrap_or(&before.head).to_owned();
    if cx.store().get(&asked).is_some() {
        return Ok(Done::new("posted", Value::Null).with("done", format!("#{}: the review bot was already asked at {at}; nothing was posted", pr.number)));
    }
    let mine = |f: &PrFacts| f.comments.iter().filter(|comment| f.tends(&comment.by) && comment.body.trim() == nudge).count();
    let url = match rest(client, Method::Post, &pr.issue("/comments"), Some(json!({ "body": nudge }))).await {
        Ok(posted) => posted["html_url"].clone(),
        Err(answer) => match facts(client, pr).await {
            Ok(after) if mine(&after) > mine(&before) => Value::Null,
            _ => return Err(answer),
        },
    };
    let _ = cx.store().put(&asked, json!(true));
    Ok(Done::new("posted", url).with("done", format!("Asked the review bot to resolve its threads on #{} at {at}", pr.number)))
}

fn claim(cx: &Cx, rulings: &Rulings, input: Value) -> Result<Done, Answer> {
    let ClaimIn { pr, release } = parse("pr.claim", input)?;
    let pr = scope(rulings, &pr)?;
    let who = cx.caller().who.clone();
    let now = cx.world().clock.wall();
    let mut answer = Err(refused(RefusalKind::Gone, "the claim could not be kept: the call ended"));
    let _ = cx.store().update(&pr.key("claim"), &mut |slot| {
        let held: Option<Claimed> = slot.clone().and_then(|kept| serde_json::from_value(kept).ok());
        answer = match (held, release) {
            (Some(held), _) if held.by != who && !(release && who == Hand::Person) => Err(refused(
                RefusalKind::Denied,
                format!("#{} is claimed by {} since {}; only they or the person let go of it", pr.number, hand_words(&held.by), held.since),
            )),
            (_, true) => {
                *slot = None;
                Ok(Done::new("released", pr.number))
            }
            (Some(held), false) => Ok(Done::new("claimed", pr.number).with("since", held.since.to_string())),
            (None, false) => {
                *slot = Some(json!(Claimed { by: who.clone(), since: now }));
                Ok(Done::new("claimed", pr.number).with("since", now.to_string()))
            }
        };
    });
    answer
}

async fn progress(cx: &Cx, rulings: &Rulings, client: &Client, input: Value) -> Result<Done, Answer> {
    let ProgressIn { pr, line } = parse("pr.progress", input)?;
    let pr = scope(rulings, &pr)?;
    let key = progress_key(cx, &pr);
    let now = || cx.world().clock.wall();
    let mut write = progress_update(cx, &key, |kept| {
        kept.lines.push(voice::shown(&line));
        kept.take_write(now())
    })?;
    let mut comment = None;
    while let Some((kept, lines, edit)) = write {
        let body = format!("{}\n\n{}", voice::running(&key, edit), lines.join("\n"));
        let written = write_progress(client, &pr, kept, &body).await;
        write = progress_update(cx, &key, |kept| {
            kept.writing = None;
            let id = written.as_ref().ok()?;
            kept.comment = Some(*id);
            kept.shown = lines.len();
            kept.edits += 1;
            kept.take_write(now())
        })?;
        comment = Some(written?);
    }
    Ok(comment.map_or_else(|| Done::new("comment", "the line joins the comment another call is writing"), |id| Done::new("comment", id)))
}

/// The store key of the caller's progress on `pr`, which also picks its comment's words.
fn progress_key(cx: &Cx, pr: &Scoped) -> String {
    format!("{}:{}", pr.key("progress"), hand_words(&cx.caller().who))
}

/// Forgets the caller's kept progress on `pr`, answering what it kept.
fn forget_progress(cx: &Cx, key: &str) -> Result<Progress, String> {
    let kept = cx.store().get(key).and_then(|kept| serde_json::from_value::<Progress>(kept).ok()).unwrap_or_default();
    cx.store().remove(key).map_err(|fault| format!("the progress could not be forgotten: {fault:?}"))?;
    Ok(kept)
}

/// Forgets the caller's kept progress on `pr` and deletes its comment, which the posted review
/// replaces; why the comment stayed when GitHub refused the delete.
async fn drop_progress(cx: &Cx, client: &Client, pr: &Scoped) -> Result<(), String> {
    let Some(comment) = forget_progress(cx, &progress_key(cx, pr))?.comment else { return Ok(()) };
    match rest(client, Method::Delete, &pr.path(&format!("/issues/comments/{comment}")), None).await {
        Ok(_) => Ok(()),
        Err(_) => Err(format!("the progress comment {comment} could not be deleted")),
    }
}

/// The caller's report ends its work on `pr`: its progress comment says how it ended and closes
/// with Tend's goodbye, and is forgotten, so the next line opens a new one; why the comment stayed
/// as it was when GitHub refused the edit.
async fn finish_progress(cx: &Cx, client: &Client, pr: &Scoped, ending: voice::Ending) -> Result<(), String> {
    let key = progress_key(cx, pr);
    let kept = forget_progress(cx, &key)?;
    let Some(comment) = kept.comment else { return Ok(()) };
    let body = format!("{}\n\n{}\n\n{}", voice::finished(ending), kept.lines.join("\n"), voice::closing(&format!("{key}#{comment}")));
    write_progress(client, pr, Some(comment), &body).await.map(drop).map_err(|_| format!("the progress comment {comment} was not closed"))
}

/// Changes the caller's kept progress in one store update, answering what `f` answers.
fn progress_update<T>(cx: &Cx, key: &str, f: impl FnOnce(&mut Progress) -> Option<T>) -> Result<Option<T>, Answer> {
    let mut f = Some(f);
    let mut answer = None;
    cx.store()
        .update(key, &mut |slot| {
            let mut kept: Progress = slot.clone().and_then(|kept| serde_json::from_value(kept).ok()).unwrap_or_default();
            answer = f.take().and_then(|f| f(&mut kept));
            *slot = Some(json!(kept));
        })
        .map_err(|_| refused(RefusalKind::Gone, "the progress could not be kept: the call ended"))?;
    Ok(answer)
}

/// Posts the progress comment, or edits the one posted before, to show `body`.
async fn write_progress(client: &Client, pr: &Scoped, comment: Option<u64>, body: &str) -> Result<u64, Answer> {
    let body = json!({ "body": clip(body, BODY_AT_MOST) });
    if let Some(comment) = comment {
        rest(client, Method::Patch, &pr.path(&format!("/issues/comments/{comment}")), Some(body)).await?;
        return Ok(comment);
    }
    let posted = rest(client, Method::Post, &pr.issue("/comments"), Some(body)).await?;
    posted["id"].as_u64().ok_or_else(|| refused(RefusalKind::Unreachable, "GitHub posted the progress comment without an id"))
}

fn placement(cx: &Cx, repo: &str) -> Option<Placement> {
    cx.store().get(&format!("place:{repo}")).and_then(|kept| serde_json::from_value(kept).ok())
}

/// Places `repo`'s open PRs in a garden, answering those new to it.
fn place(cx: &Cx, rulings: &Rulings, input: Value) -> Result<Done, Answer> {
    let PlaceIn { repo, garden, read, skipped } = parse("pr.place", input)?;
    repository(rulings, &repo)?;
    let before = placement(cx, &repo).filter(|kept| kept.garden == garden).map(|kept| kept.prs).unwrap_or_default();
    let new: Vec<u64> = read.iter().copied().filter(|number| !before.contains(number)).collect();
    let mut prs: Vec<u64> = read.into_iter().chain(skipped.into_iter().filter(|number| before.contains(number))).collect();
    prs.sort_unstable();
    prs.dedup();
    cx.store()
        .put(&format!("place:{repo}"), json!(Placement { garden, prs }))
        .map_err(|_| refused(RefusalKind::Gone, "the placement could not be kept: the call ended"))?;
    Ok(Done::new("placed", json!(new)))
}

/// The PRs of a repository placed in the garden the caller works in, so a helper reads its
/// planter's garden's.
fn placed(cx: &Cx, rulings: &Rulings, input: Value) -> Result<Done, Answer> {
    let PlacedIn { repo } = parse("pr.placed", input)?;
    repository(rulings, &repo)?;
    let worked = cx.garden_worked();
    let prs = placement(cx, &repo).filter(|kept| kept.garden == worked).map(|kept| kept.prs).unwrap_or_default();
    Ok(Done::new("placed", json!(prs)))
}

/// Keeps `input` as the caller's report on its PR, replacing the one it filed before.
fn report<O: DeserializeOwned + Serialize>(cx: &Cx, rulings: &Rulings, verb: &str, input: Value) -> Result<Done, Answer> {
    let ReportIn::<O> { pr, outcome, why } = parse(verb, input)?;
    let pr = scope(rulings, &pr)?;
    let by = cx.caller().who.clone();
    if !matches!(by, Hand::Session(_)) {
        return Err(refused(RefusalKind::Denied, format!("only the session doing the work files its report; {} is not one", hand_words(&by))));
    }
    let outcome = json!(outcome);
    let filed = Filed { by, outcome: outcome.clone(), why, at: cx.world().clock.wall() };
    let key = format!("{}:{}", pr.key("report"), hand_words(&filed.by));
    let mut replaces = None;
    cx.store()
        .update(&key, &mut |slot| {
            replaces = slot.as_ref().map(|kept| kept["outcome"].clone());
            *slot = Some(json!(filed));
        })
        .map_err(|_| refused(RefusalKind::Gone, "the report could not be kept: the call ended"))?;
    let done = Done::new("filed", outcome).with("pr", pr.number);
    Ok(match replaces {
        Some(was) => done.with("replaces", was),
        None => done,
    })
}

/// A review that holds hands its findings to the Builder on the PR's row, by role: the Reviewer
/// never picks the session.
async fn held(cx: &Cx, input: Value, done: Done) -> Result<Done, Answer> {
    let Ok(ReportIn { pr, outcome: ReviewOutcome::Holds, why }) = serde_json::from_value::<ReportIn<ReviewOutcome>>(input) else { return Ok(done) };
    let work = Work { title: format!("Findings on {}#{}", pr.repo, pr.number), brief: brief::findings(&pr), report: Some(Report::new(why)) };
    cx.hand_off(cx.caller().garden.clone(), brief::BUILDER, work).await.into_done()?;
    Ok(done.with("findingsTo", brief::BUILDER.as_str()))
}

/// A filed report ends the caller's work on its PR, so its progress comment closes.
async fn finished(cx: &Cx, rulings: &Rulings, client: &Client, input: Value, done: Done) -> Result<Done, Answer> {
    let ReportIn::<Value> { pr, outcome, .. } = parse("a report", input)?;
    let ending = voice::Ending::of(outcome.as_str().unwrap_or_default());
    Ok(match finish_progress(cx, client, &scope(rulings, &pr)?, ending).await {
        Ok(()) => done,
        Err(why) => done.with("progressLeft", why),
    })
}

async fn run(cx: &Cx, verb: &str, input: Value) -> Result<Done, Answer> {
    let rulings = Rulings::read(cx)?;
    let client = github::client(cx);
    let on = |input: Value| parse::<On>(verb, input).and_then(|on| scope(&rulings, &on.pr));
    match verb {
        "pr.find" => find(&rulings, &client, input).await,
        "pr.view" => {
            let pr = on(input)?;
            Ok(Done::new("pr", json!(facts(&client, &pr).await?)))
        }
        "pr.diff" => {
            let DiffIn { pr, page } = parse(verb, input)?;
            let pr = scope(&rulings, &pr)?;
            let files = rest(&client, Method::Get, &pr.pull(&format!("/files?per_page=100&page={page}")), None).await?;
            Ok(Done::new("files", files).with("page", page))
        }
        "pr.logs" => {
            let LogsIn { pr, check } = parse(verb, input)?;
            let pr = scope(&rulings, &pr)?;
            let head = facts(&client, &pr).await?.head;
            let runs = rest(&client, Method::Get, &pr.path(&format!("/commits/{head}/check-runs?per_page=100")), None).await?;
            let started = |run: &&Value| (run["status"] != "completed", run["started_at"].as_str().unwrap_or_default().to_owned());
            let found = runs["check_runs"].as_array().and_then(|runs| runs.iter().filter(|run| run["name"] == check.as_str()).max_by_key(started));
            let Some(found) = found else {
                return Err(refused(RefusalKind::Unknown { closest: Vec::new() }, format!("no check {check} ran on #{}'s head", pr.number)));
            };
            let output = format!("{}\n{}", found["output"]["summary"].as_str().unwrap_or(""), found["output"]["text"].as_str().unwrap_or(""));
            Ok(Done::new("check", check)
                .with("status", found["status"].clone())
                .with("conclusion", found["conclusion"].clone())
                .with("url", found["html_url"].clone())
                .with("log", tail(output.trim(), LOG_TAIL)))
        }
        "pr.edit" => edit(cx, &rulings, &client, input).await,
        "pr.reply" => reply(&rulings, &client, input).await,
        "pr.review" => {
            let ReviewIn { pr, verdict, body } = parse(verb, input)?;
            let pr = scope(&rulings, &pr)?;
            let event = match verdict {
                Verdict::Approve => "APPROVE",
                Verdict::Comment => "COMMENT",
                Verdict::RequestChanges => "REQUEST_CHANGES",
            };
            let closing = voice::closing(&format!("{}:{}", pr.key("review"), hand_words(&cx.caller().who)));
            let body = json!({ "event": event, "body": format!("{}\n\n{closing}", clip(&body, BODY_AT_MOST)) });
            rest(&client, Method::Post, &pr.pull("/reviews"), Some(body)).await?;
            let reviewed = Done::new("reviewed", pr.number);
            Ok(match drop_progress(cx, &client, &pr).await {
                Ok(()) => reviewed,
                Err(why) => reviewed.with("progressLeft", why),
            })
        }
        "pr.merge" => merge(cx, &rulings, &client, input).await,
        "pr.auto_merge" => auto_merge(cx, &rulings, &client, input).await,
        "pr.close" => {
            let pr = on(input)?;
            rest(&client, Method::Patch, &pr.pull(""), Some(json!({ "state": "closed" }))).await?;
            Ok(Done::new("closed", pr.number))
        }
        "pr.request_review" => request_review(cx, &rulings, &client, input).await,
        "pr.dismiss" => dismiss(&rulings, &client, input).await,
        "pr.attach" => attach(&rulings, &client, input).await,
        "pr.resolve_bot" => resolve_bot(cx, &rulings, &client, &on(input)?).await,
        "pr.claim" => claim(cx, &rulings, input),
        "pr.progress" => progress(cx, &rulings, &client, input).await,
        "pr.report_fix" => finished(cx, &rulings, &client, input.clone(), report::<FixOutcome>(cx, &rulings, verb, input)?).await,
        "pr.report_review" => {
            let reported = held(cx, input.clone(), report::<ReviewOutcome>(cx, &rulings, verb, input.clone())?).await?;
            finished(cx, &rulings, &client, input, reported).await
        }
        "pr.report_judgment" => finished(cx, &rulings, &client, input.clone(), report::<JudgmentOutcome>(cx, &rulings, verb, input)?).await,
        "pr.merge_rules" => {
            let MergeRulesIn { pr, rules } = parse(verb, input)?;
            rules::set(cx, &rulings, &client, &scope(&rulings, &pr)?, &rules).await
        }
        "pr.rule_met" => {
            let RuleMetIn { pr, rule, link } = parse(verb, input)?;
            rules::met(cx, &rulings, &client, &scope(&rulings, &pr)?, rule, &link).await
        }
        "pr.keep_rules" => {
            let KeepIn { pr, facts, open } = parse(verb, input)?;
            let facts = facts.map(serde_json::from_value::<PrFacts>).transpose();
            let facts = facts.map_err(|error| refused(RefusalKind::Invalid, format!("facts are not a PR's facts as github.pulls reads them: {error}")))?;
            let seen = facts.map(|facts| rules::Seen { facts, open });
            rules::keep(cx, &rulings, &client, &scope(&rulings, &pr)?, seen).await
        }
        "pr.set_gate" => {
            let SetGateIn { pr, name, until } = parse(verb, input)?;
            locks::set(cx, &scope(&rulings, &pr)?, &name, until)
        }
        "pr.lift_gate" => {
            let LiftGateIn { pr, name } = parse(verb, input)?;
            locks::lift(cx, &scope(&rulings, &pr)?, &name)
        }
        "pr.place" => place(cx, &rulings, input),
        "pr.placed" => placed(cx, &rulings, input),
        "pr.owes" => {
            let OwesIn { pr, standing } = parse(verb, input)?;
            let pr = scope(&rulings, &pr)?;
            Ok(Done::new("owed", json!(owes(&facts(&client, &pr).await?, &standing, &rulings))))
        }
        "pr.gates" => {
            let pr = on(input)?;
            Ok(Done::new("gates", json!(gates(&facts(&client, &pr).await?, &rulings))))
        }
        _ => Err(refused(RefusalKind::Unknown { closest: Vec::new() }, format!("no PR verb is called {verb}"))),
    }
}

fn pr_property() -> Value {
    json!({
        "type": "object",
        "description": "The PR: its repository as owner/name, one the person manages, and its number.",
        "properties": { "repo": { "type": "string" }, "number": { "type": "integer" } },
        "required": ["repo", "number"],
        "additionalProperties": false,
    })
}

fn schema(description: &str, properties: Value, required: &[&str]) -> Schema {
    let mut properties = properties;
    if let Some(each) = properties.as_object_mut() {
        each.insert("pr".to_owned(), pr_property());
    }
    let required: Vec<&str> = std::iter::once("pr").chain(required.iter().copied()).collect();
    Schema(json!({ "type": "object", "description": description, "properties": properties, "required": required, "additionalProperties": false }))
}

fn input_of(verb: &str) -> Schema {
    let text = json!({ "type": "string" });
    match verb {
        "pr.find" => Schema(json!({
            "type": "object",
            "description": "List PRs of a managed repository (owner/name), newest first: open by default, or closed, merged or all; head and base narrow it to those branches.",
            "properties": { "repo": text, "state": { "enum": ["open", "closed", "merged", "all"] }, "head": text, "base": text },
            "required": ["repo"],
            "additionalProperties": false,
        })),
        "pr.view" => schema("Read one PR's facts from GitHub: head, base, draft, mergeable, CI, reviews, comments and threads with their ids.", json!({}), &[]),
        "pr.diff" => {
            schema("Read one page (from 1) of a PR's changed files, each with its patch.", json!({ "page": { "type": "integer", "minimum": 1 } }), &["page"])
        }
        "pr.logs" => {
            schema("Read the named check on a PR's head: its state, conclusion, link and the tail of its output.", json!({ "check": text }), &["check"])
        }
        "pr.edit" => schema(
            "Change a PR's title or description, or mark it ready (ready: true) or a draft (ready: false). A stacked PR stays a draft until the PR below it lands, a PR leaves draft only with green CI, and only the person readies an ADR.",
            json!({ "change": { "type": "object", "properties": { "title": text, "body": text, "ready": { "type": "boolean" } }, "additionalProperties": false } }),
            &["change"],
        ),
        "pr.reply" => schema(
            "Reply on one of the PR's threads by its id from pr.view (resolve: true also resolves it), or with no thread on the PR itself.",
            json!({ "thread": { "type": ["string", "null"] }, "body": text, "resolve": { "type": "boolean" } }),
            &["body", "resolve"],
        ),
        "pr.review" => schema(
            "Post a review on a PR: approve, comment or requestChanges, with its body.",
            json!({ "verdict": { "enum": ["approve", "comment", "requestChanges"] }, "body": text }),
            &["verdict", "body"],
        ),
        "pr.merge" => schema(
            "Merge a PR at the head Tend read: refused, naming what is unmet, until it may land (pr.gates).",
            json!({ "how": { "enum": ["squash", "merge", "rebase"] } }),
            &["how"],
        ),
        "pr.auto_merge" => schema(
            "The person's Auto merge press: GitHub merges the PR once its checks and reviews allow it, or no longer does. Refused to a draft, a gated PR or one with unmet merge rules, and to anyone but the person.",
            json!({ "on": { "type": "boolean" } }),
            &["on"],
        ),
        "pr.close" => schema("Close a PR without merging it; its branch stays.", json!({}), &[]),
        "pr.request_review" => schema(
            "Request reviewers on a PR. The person chooses reviewers: an agent's request goes through for the logins their reviewer rule names, or their own words in your conversation; else it is refused with the question to ask them.",
            json!({ "reviewers": { "type": "array", "items": text } }),
            &["reviewers"],
        ),
        "pr.dismiss" => schema(
            "Dismiss reviews of the PR by their ids from pr.view, saying why; each id answers on its own, and an id not on this PR is refused.",
            json!({ "reviews": { "type": "array", "items": text }, "why": text }),
            &["reviews", "why"],
        ),
        "pr.attach" => schema("Post a named text on the PR, folded; a long one keeps its end.", json!({ "name": text, "text": text }), &["name", "text"]),
        "pr.claim" => schema(
            "Claim a PR for your work (release: false), or let go of your claim (release: true). A PR another holds is refused naming them.",
            json!({ "release": { "type": "boolean" } }),
            &["release"],
        ),
        "pr.progress" => schema("Add a line to your one progress comment on the PR, which is edited in place.", json!({ "line": text }), &["line"]),
        "pr.owes" => schema(
            "What the PR owes a fixer, and the feedback an outside approval sends to follow-ups. standing says what the lane knows: a promotion it waits on, a refused rebase, an asked fix.",
            json!({ "standing": { "type": "object", "properties": { "promotion": { "type": ["string", "null"] }, "rebaseRefused": { "type": "boolean" }, "fixAsked": { "type": "boolean" } }, "additionalProperties": false } }),
            &[],
        ),
        "pr.gates" => schema("What the PR does not meet yet to land, and to leave draft.", json!({}), &[]),
        "pr.merge_rules" => schema(
            &format!(
                "Set every rule the PR must meet before it merges, beyond approvals and checks, replacing the ones it has: any of {RULE_KINDS}. preview, testRecord and approvals count only at the current head, so a new head unmeets them. An empty list clears them. The rules stay inside Tend: while one is unmet Tend refuses to merge the PR or mark it ready, turns auto-merge off and keeps it a draft, approved or not, and once every rule holds it marks it ready and turns auto-merge on again. Only the person or whoever set a rule removes it; only the person clears a note."
            ),
            json!({ "rules": { "type": "array", "items": text } }),
            &["rules"],
        ),
        "pr.rule_met" => schema(
            "Record that the PR's preview or testRecord merge rule is met at its current head, with the PR comment that shows it, like https://github.com/owner/repo/pull/7#issuecomment-123. A new head unmeets it again.",
            json!({ "rule": { "enum": ["preview", "testRecord"] }, "link": text }),
            &["rule", "link"],
        ),
        "pr.keep_rules" => schema(
            "Judge the PR's merge rules at its head now and write what they ask: the banner, the status, auto-merge and draft. Answers what is unmet and whether the person's Draft press holds it. facts and open, when Tend's own Lander gives them, are what it read this tick of the PR and of its repository's open PRs, so neither is read again; from any other caller they are ignored and GitHub is read.",
            json!({ "facts": { "type": "object" }, "open": { "type": "array", "items": { "type": "integer" } } }),
            &[],
        ),
        "pr.set_gate" => schema(
            "Gate the PR by name until a check you name passes at its head or a file you name is filed on your desk: until then Tend keeps it a draft with auto-merge off, no one marks it ready, and only the person merges it. Tend tells you when it lifts. You replace only a gate you set.",
            json!({
                "name": text,
                "until": { "oneOf": [
                    { "type": "object", "properties": { "check": text }, "required": ["check"], "additionalProperties": false, "description": "The check that must pass at its head." },
                    { "type": "object", "properties": { "file": text }, "required": ["file"], "additionalProperties": false, "description": "A file on your desk, relative to your working folder, such as reports/*.md. Only the file name may hold one *." },
                ] },
            }),
            &["name", "until"],
        ),
        "pr.resolve_bot" => schema(
            "Ask the review bot to resolve its review threads: posts exactly the comment the person's github.bot_nudge setting names on the PR and nothing else, once per head; asked again at the same head, it posts nothing and says so.",
            json!({}),
            &[],
        ),
        "pr.lift_gate" => schema("Lift the PR's gate by its name. Only the person lifts a gate.", json!({ "name": text }), &["name"]),
        "pr.place" => Schema(json!({
            "type": "object",
            "description": "Place a managed repository's open PRs in a garden: those read this tick, and those skipped this tick where they were placed before; every other PR leaves it. Answers the PRs new to it.",
            "properties": { "repo": text, "garden": text, "read": { "type": "array", "items": { "type": "integer" } }, "skipped": { "type": "array", "items": { "type": "integer" } } },
            "required": ["repo", "garden", "read", "skipped"],
            "additionalProperties": false,
        })),
        "pr.placed" => Schema(json!({
            "type": "object",
            "description": "The PRs of a managed repository placed in your garden.",
            "properties": { "repo": text },
            "required": ["repo"],
            "additionalProperties": false,
        })),
        "pr.report_fix" | "pr.report_review" | "pr.report_judgment" => schema(
            "File where your work on the PR stands: one of the outcomes your work files, and why. A later report replaces your earlier one.",
            json!({ "outcome": { "enum": outcomes(verb) }, "why": text }),
            &["outcome", "why"],
        ),
        _ => Schema(json!({ "type": "object" })),
    }
}

impl Tool for Verb {
    fn id(&self) -> ToolId {
        self.0.clone()
    }

    fn input(&self) -> Schema {
        input_of(self.0.as_str())
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        async move { run(cx, self.0.as_str(), input).await.map_or_else(|answer| answer, Answer::Done) }.boxed()
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use github::PullsQuery;
    use tend_sdk::testing::{input, input_mismatches};

    use super::{
        At, AttachIn, AutoMergeIn, ClaimIn, DiffIn, DismissIn, EditIn, KeepIn, LiftGateIn, LogsIn, MergeIn, MergeRulesIn, On, OwesIn, PlaceIn, PlacedIn,
        Progress, ProgressIn, ReplyIn, ReviewIn, ReviewersIn, RuleMetIn, SetGateIn, TOOL_DEADLINE,
    };
    use crate::report::ReportIn;
    use crate::{FindQuery, FixOutcome, JudgmentOutcome, ReviewOutcome, toolset};

    #[test]
    fn every_pr_tool_declares_the_input_it_decodes() {
        let inputs = [
            ("github.pulls", input::<PullsQuery>()),
            ("pr.find", input::<FindQuery>()),
            ("pr.view", input::<On>()),
            ("pr.diff", input::<DiffIn>()),
            ("pr.logs", input::<LogsIn>()),
            ("pr.edit", input::<EditIn>()),
            ("pr.reply", input::<ReplyIn>()),
            ("pr.review", input::<ReviewIn>()),
            ("pr.merge", input::<MergeIn>()),
            ("pr.auto_merge", input::<AutoMergeIn>()),
            ("pr.close", input::<On>()),
            ("pr.request_review", input::<ReviewersIn>()),
            ("pr.dismiss", input::<DismissIn>()),
            ("pr.attach", input::<AttachIn>()),
            ("pr.claim", input::<ClaimIn>()),
            ("pr.progress", input::<ProgressIn>()),
            ("pr.owes", input::<OwesIn>()),
            ("pr.gates", input::<On>()),
            ("pr.report_fix", input::<ReportIn<FixOutcome>>()),
            ("pr.report_review", input::<ReportIn<ReviewOutcome>>()),
            ("pr.report_judgment", input::<ReportIn<JudgmentOutcome>>()),
            ("pr.merge_rules", input::<MergeRulesIn>()),
            ("pr.rule_met", input::<RuleMetIn>()),
            ("pr.keep_rules", input::<KeepIn>()),
            ("pr.set_gate", input::<SetGateIn>()),
            ("pr.lift_gate", input::<LiftGateIn>()),
            ("pr.resolve_bot", input::<On>()),
            ("pr.place", input::<PlaceIn>()),
            ("pr.placed", input::<PlacedIn>()),
        ];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }

    #[test]
    fn a_progress_mark_holds_until_its_writers_deadline_and_is_free_from_then_on() {
        let marked = At::UNIX_EPOCH;
        let mut kept = Progress { comment: Some(9), lines: vec!["rebased".to_owned()], shown: 0, writing: Some(marked), edits: 2 };
        let before = marked.checked_add(TOOL_DEADLINE.saturating_sub(Duration::from_secs(1))).unwrap();
        let deadline = marked.checked_add(TOOL_DEADLINE).unwrap();

        assert_eq!(kept.take_write(before), None);
        assert_eq!(kept.take_write(deadline), Some((Some(9), vec!["rebased".to_owned()], 2)));
        assert_eq!(kept.writing, Some(deadline));
    }
}
