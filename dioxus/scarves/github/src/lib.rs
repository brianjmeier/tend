//! The GitHub code Tendy in Home. Each tick reads the open PRs of every repository placed in a
//! garden, one item at a time: a PR whose read fails or stalls past T2's 45 s is skipped for that
//! tick with a log line, and the rest go on. Each new PR is handed to its garden's Lander, and the
//! session working a stacked PR is told to restack, bottom-up, once per head the PR below moves to.

use std::collections::BTreeMap;
use std::sync::Arc;

use github::{Item, PrFacts, PullsQuery};
use pr::PrRef;
use serde_json::{Value, json};
use tend_sdk::wire::{Control, TemplateId};
use tend_sdk::{
    Answer, BoxFuture, Brief, Cx, Event, EventKind, GardenId, Outcome, Refusal, RefusalKind, RoleName, Rule, RuleId, Scarf, ScarfId, SessionId, SettingDecl,
    SettingId, ToolId, Work,
};

const PLACES: SettingId = SettingId::from_static("github.places");
/// The role a new PR is handed to in its garden.
pub const LANDER: RoleName = RoleName::from_static("lander");

fn read_key(repo: &str) -> String {
    format!("read:{repo}")
}

fn placed_key(repo: &str, number: u64) -> String {
    format!("placed:{repo}#{number}")
}

fn restacked_key(repo: &str, number: u64) -> String {
    format!("restacked:{repo}#{number}")
}

/// Each placed repository (`owner/name`) and the garden its PRs go to.
fn places(cx: &Cx) -> Result<BTreeMap<String, GardenId>, Refusal> {
    cx.setting(&PLACES)
}

/// The PRs of `repo` the last tick read.
fn read(cx: &Cx, repo: &str) -> Vec<PrFacts> {
    cx.store().get(&read_key(repo)).and_then(|kept| serde_json::from_value(kept).ok()).unwrap_or_default()
}

fn why(answer: &Answer) -> String {
    match answer {
        Answer::Refused(refusal) => refusal.why.clone(),
        Answer::Queued(condition) => format!("it waits for {}", condition.waits_for),
        Answer::Done(_) => "it answered".to_owned(),
    }
}

/// Folds each repository's per-PR reads: a PR read is kept, a failed one skipped this tick with a
/// log line. A placement or restack of a PR no longer open is dropped.
async fn tick(cx: &Cx) -> Outcome {
    let places = match places(cx) {
        Ok(places) => places,
        Err(refusal) => return Outcome::Failed(refusal),
    };
    for repo in places.keys() {
        let Some((owner, name)) = repo.split_once('/') else {
            tracing::warn!("github: {repo} in {PLACES} is not owner/name; it was not read");
            continue;
        };
        let items = match github::pulls(cx, PullsQuery { owner: owner.to_owned(), repo: name.to_owned() }).await {
            Ok(items) => items,
            Err(answer) => {
                tracing::warn!("github: {repo} was not read this tick: {}", why(&answer));
                continue;
            }
        };
        let mut open = Vec::new();
        let mut kept = Vec::new();
        for item in items {
            match item {
                Item::Read { facts, .. } => {
                    open.push(facts.number);
                    kept.push(facts);
                }
                Item::Failed { number, fault } => {
                    open.push(number);
                    tracing::warn!("github: {repo}#{number} was skipped this tick: {fault}");
                }
            }
        }
        let _ = cx.store().put(&read_key(repo), json!(kept));
        let closed = |key: &String| {
            let number = key.strip_prefix(&format!("placed:{repo}#")).or_else(|| key.strip_prefix(&format!("restacked:{repo}#")));
            number.and_then(|number| number.parse().ok()).is_some_and(|number: u64| !open.contains(&number))
        };
        for key in cx.store().keys().into_iter().filter(closed) {
            let _ = cx.store().remove(&key);
        }
    }
    Outcome::Settled
}

/// Hands each PR not placed yet to its garden's Lander and notes the placement on the PR. Either
/// failing troubles that PR alone: a hand-off is tried again next tick, a note is not.
async fn place(cx: &Cx) -> Outcome {
    let places = match places(cx) {
        Ok(places) => places,
        Err(refusal) => return Outcome::Failed(refusal),
    };
    for (repo, garden) in &places {
        for pr in read(cx, repo).into_iter().filter(|pr| cx.store().get(&placed_key(repo, pr.number)).is_none()) {
            let work = Work {
                title: format!("{repo}#{}: {}", pr.number, pr.title),
                brief: Brief::new(format!("PR {repo}#{} is open: {}", pr.number, pr.url)),
                report: None,
            };
            let reached = match cx.hand_off(garden.clone(), LANDER, work).await {
                Answer::Done(done) => done.fields().get("reached").cloned().unwrap_or(Value::Null),
                other => {
                    tracing::warn!("github: {repo}#{} was not placed in {garden}: {}", pr.number, why(&other));
                    continue;
                }
            };
            let _ = cx.store().put(&placed_key(repo, pr.number), reached);
            let note = pr::progress(cx, &PrRef { repo: repo.clone(), number: pr.number }, &format!("Placed in {garden}.")).await;
            if !matches!(note, Answer::Done(_)) {
                tracing::warn!("github: {repo}#{}: the placement note was not written: {}", pr.number, why(&note));
            }
        }
    }
    Outcome::Settled
}

/// How many PRs `pr` is stacked on, counting down to one on no open PR's branch.
fn depth(pr: &PrFacts, below: &BTreeMap<&str, &PrFacts>) -> usize {
    let mut at = pr;
    let mut depth = 0;
    while let Some(next) = below.get(at.base_ref.as_str()).filter(|_| depth < below.len()) {
        at = next;
        depth += 1;
    }
    depth
}

/// Tells the session working each stacked PR when the PR below it moved, lowest first, once per
/// head. A session that is gone drops the PR's placement; the rest of the pass goes on.
async fn restack(cx: &Cx) -> Outcome {
    let places = match places(cx) {
        Ok(places) => places,
        Err(refusal) => return Outcome::Failed(refusal),
    };
    for repo in places.keys() {
        let prs = read(cx, repo);
        let by_branch: BTreeMap<&str, &PrFacts> = prs.iter().map(|pr| (pr.head_ref.as_str(), pr)).collect();
        let mut stacked: Vec<(&PrFacts, &PrFacts)> = prs.iter().filter_map(|pr| Some((pr, *by_branch.get(pr.base_ref.as_str())?))).collect();
        stacked.sort_by_key(|(upper, _)| depth(upper, &by_branch));
        for (upper, lower) in stacked {
            let told = restacked_key(repo, upper.number);
            let seen = cx.store().get(&told);
            if seen.is_none() || seen == Some(json!(lower.head)) {
                let _ = cx.store().put(&told, json!(lower.head));
                continue;
            }
            let Some(session) = cx.store().get(&placed_key(repo, upper.number)).and_then(|kept| SessionId::parse(kept.as_str()?).ok()) else { continue };
            let body = format!("PR {repo}#{} moved to {}: rebase {repo}#{} onto it.", lower.number, lower.head, upper.number);
            match cx.mail(session.clone(), body).await {
                Answer::Done(_) => {
                    let _ = cx.store().put(&told, json!(lower.head));
                }
                Answer::Refused(Refusal { kind: RefusalKind::Gone | RefusalKind::Unknown { .. }, why }) => {
                    tracing::warn!("github: {repo}#{}: {session} is gone ({why}); its placement is dropped", upper.number);
                    let _ = cx.store().remove(&placed_key(repo, upper.number));
                }
                other => tracing::warn!("github: {repo}#{}: the restack was not told: {}", upper.number, why(&other)),
            }
        }
    }
    Outcome::Settled
}

#[derive(Clone, Copy)]
enum Which {
    Tick,
    Place,
    Restack,
}

struct GithubRule(Which);

impl Rule for GithubRule {
    fn id(&self) -> RuleId {
        RuleId::from_static(match self.0 {
            Which::Tick => "github.tick",
            Which::Place => "github.place-pr",
            Which::Restack => "github.restack",
        })
    }

    fn wakes_on(&self) -> &[EventKind] {
        &[EventKind::Tick]
    }

    fn run<'a>(&'a self, cx: &'a Cx, _event: Event) -> BoxFuture<'a, Outcome> {
        Box::pin(async move {
            match self.0 {
                Which::Tick => tick(cx).await,
                Which::Place => place(cx).await,
                Which::Restack => restack(cx).await,
            }
        })
    }
}

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("github"),
        code_only: true,
        tools: vec![ToolId::from_static("github.pulls"), ToolId::from_static("pr.claim"), ToolId::from_static("pr.progress")],
        rules: vec![Arc::new(GithubRule(Which::Tick)), Arc::new(GithubRule(Which::Place)), Arc::new(GithubRule(Which::Restack))],
        skills: Vec::new(),
        settings: vec![SettingDecl {
            id: PLACES,
            label: "Each repository (owner/name) and the garden its PRs are placed in".to_owned(),
            default: json!({}),
            control: Control::Json,
        }],
        secrets: Vec::new(),
        template: TemplateId::from_static("code-tendy"),
    }
}
