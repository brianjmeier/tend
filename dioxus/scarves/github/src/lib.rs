//! The GitHub code Tendy in Home. Each tick reads the open PRs of every repository placed in a
//! garden, one item at a time: a PR whose read fails or stalls past T2's 45 s is skipped for that
//! tick with a log line, and the rest go on. Then it places the trusted PRs it read in their repository's
//! garden (T3's `pr.place`), where that garden's Lander takes them up, and notes each PR new there
//! on GitHub.

use std::collections::BTreeMap;
use std::sync::Arc;

use github::{Item, PullsQuery};
use pr::PrRef;
use serde_json::json;
use tend_sdk::wire::{Control, TemplateId};
use tend_sdk::{Answer, BoxFuture, Cx, Event, EventKind, GardenId, Outcome, Rule, RuleId, Scarf, ScarfId, SettingDecl, SettingId, ToolId};

const PLACES: SettingId = SettingId::from_static("github.places");

fn why(answer: &Answer) -> String {
    match answer {
        Answer::Refused(refusal) => refusal.why.clone(),
        Answer::Queued(condition) => format!("it waits for {}", condition.waits_for),
        Answer::Done(_) => "it answered".to_owned(),
    }
}

/// Reads `repo`'s open PRs and places the trusted ones in `garden`. A PR whose read failed keeps
/// its place but is never placed new; one from a fork or by an author GitHub does not name an
/// owner, member or collaborator is left unplaced; a failed note troubles its PR alone.
async fn place(cx: &Cx, repo: &str, garden: &GardenId) {
    let Some((owner, name)) = repo.split_once('/') else {
        tracing::warn!("github: {repo} in {PLACES} is not owner/name; it was not read");
        return;
    };
    let query = PullsQuery { owner: owner.to_owned(), repo: name.to_owned() };
    let items = match cx.step(&format!("read {repo}"), github::pulls(cx, query)).await {
        Ok(items) => items,
        Err(answer) => return tracing::warn!("github: {repo} was not read this tick: {}", why(&answer)),
    };
    let (mut read, mut skipped) = (Vec::new(), Vec::new());
    for item in items {
        match item {
            Item::Read { facts, .. } => read.push(facts),
            Item::Failed { number, fault } => {
                tracing::warn!("github: {repo}#{number} was skipped this tick: {fault}");
                skipped.push(number);
            }
        }
    }
    let numbers: Vec<u64> = read.iter().filter(|pr| pr::trusted(pr)).map(|pr| pr.number).collect();
    let new = match cx.step(&format!("place {repo}"), pr::place(cx, repo, garden, &numbers, &skipped)).await {
        Ok(new) => new,
        Err(answer) => return tracing::warn!("github: {repo} was not placed in {garden}: {}", why(&answer)),
    };
    for pr in read.iter().filter(|pr| new.contains(&pr.number)) {
        let note = pr::progress(cx, &PrRef { repo: repo.to_owned(), number: pr.number }, &format!("Placed in {garden}.")).await;
        if !matches!(note, Answer::Done(_)) {
            tracing::warn!("github: {repo}#{}: the placement note was not written: {}", pr.number, why(&note));
        }
    }
}

struct Tick;

impl Rule for Tick {
    fn id(&self) -> RuleId {
        RuleId::from_static("github.tick")
    }

    fn wakes_on(&self) -> &[EventKind] {
        &[EventKind::Tick]
    }

    fn run<'a>(&'a self, cx: &'a Cx, _event: Event) -> BoxFuture<'a, Outcome> {
        Box::pin(async move {
            let places: BTreeMap<String, GardenId> = match cx.setting(&PLACES) {
                Ok(places) => places,
                Err(refusal) => return Outcome::Failed(refusal),
            };
            for (repo, garden) in &places {
                place(cx, repo, garden).await;
            }
            Outcome::Settled
        })
    }
}

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("github"),
        code_only: true,
        tools: vec![ToolId::from_static("github.pulls"), ToolId::from_static("pr.claim"), ToolId::from_static("pr.progress"), ToolId::from_static("pr.place")],
        rules: vec![Arc::new(Tick)],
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
