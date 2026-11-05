//! The GitHub code Tendy in Home. Each tick reads the open PRs of every repository placed in a
//! garden, one item at a time: a PR whose read fails or stalls past T2's 45 s is skipped for that
//! tick with a log line, and the rest go on. Then it places the trusted PRs it read in their repository's
//! garden (T3's `pr.place`), where that garden's Lander takes them up, and notes each PR new there
//! on GitHub. A tick that could not read or place a repository at all fails, naming each, so Home
//! shows the outage.

use std::collections::BTreeMap;
use std::sync::Arc;

use github::{Item, PullsQuery};
use pr::PrRef;
use serde_json::json;
use tend_sdk::wire::{Control, RegionId, TemplateId, Tone, View, Word};
use tend_sdk::{
    Answer, BoxFuture, Cx, Event, EventKind, GardenId, Outcome, Refusal, RefusalKind, Rule, RuleId, Scarf, ScarfId, SettingDecl, SettingId, ToolId,
};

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
/// owner, member or collaborator is left unplaced; a failed note troubles its PR alone. A
/// repository that could not be read or placed at all answers why.
async fn place(cx: &Cx, repo: &str, garden: &GardenId) -> Result<(), String> {
    let (owner, name) = repo.split_once('/').ok_or_else(|| format!("{repo} in {PLACES} is not owner/name"))?;
    let query = PullsQuery { owner: owner.to_owned(), repo: name.to_owned() };
    let items = cx.step(&format!("read {repo}"), github::pulls(cx, query)).await.map_err(|answer| format!("{repo} was not read: {}", why(&answer)))?;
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
    let new = cx
        .step(&format!("place {repo}"), pr::place(cx, repo, garden, &numbers, &skipped))
        .await
        .map_err(|answer| format!("{repo} was not placed in {garden}: {}", why(&answer)))?;
    for pr in read.iter().filter(|pr| new.contains(&pr.number)) {
        let note = pr::progress(cx, &PrRef { repo: repo.to_owned(), number: pr.number }, &format!("Placed in {garden}.")).await;
        if !matches!(note, Answer::Done(_)) {
            tracing::warn!("github: {repo}#{}: the placement note was not written: {}", pr.number, why(&note));
        }
    }
    Ok(())
}

struct Tick;

impl Rule for Tick {
    fn id(&self) -> RuleId {
        RuleId::from_static("github.tick")
    }

    fn says(&self) -> String {
        "Each open PR of a repository you placed lands in its garden".to_owned()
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
            let mut unread = Vec::new();
            for (repo, garden) in &places {
                if let Err(why) = place(cx, repo, garden).await {
                    unread.push(why);
                }
            }
            let word = match places.len() {
                1 => "watching 1 repository".to_owned(),
                watching => format!("watching {watching} repositories"),
            };
            if let Answer::Refused(refused) = cx.draw(RegionId::from_static("state"), View::Word(Word { words: word, tone: Tone::Calm })).await {
                tracing::warn!(why = %refused.why, "GitHub's board was not drawn");
            }
            if unread.is_empty() { Outcome::Settled } else { Outcome::Failed(Refusal { kind: RefusalKind::Unreachable, why: unread.join("; ") }) }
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
        helpers: Vec::new(),
    }
}
