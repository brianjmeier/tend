//! The Lander, the code Tendy that wears a garden's PR rules. Each tick it reads every managed
//! repository's open PRs one item at a time and, for each: lands one that meets every gate, in the
//! person's working hours; asks the Reviewer for its self-review once, as it opens; and hands what
//! it owes to the Builder, once per set of obligations. A Builder that stalls on a fix climbs the
//! unblock ladder: a retry hands the fix again, a give-back lets the next tick hand it afresh.

use std::sync::Arc;

use github::{Item, PrFacts, PullsQuery};
use pr::brief::{self, BUILDER, REVIEWER, Round};
use pr::{MergeHow, PrRef, Rulings, Standing};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tend_sdk::wire::{TemplateId, WorkState};
use tend_sdk::world::CommitId;
use tend_sdk::{Answer, BoxFuture, Brief, Cx, Event, EventKind, Outcome, RoleName, Rule, RuleId, Scarf, ScarfId, SessionId, ToolId, Work};
use unblock::{Holder, ItemId, Rung, StuckReason, WorkRef};

const REVIEWED: &str = "reviewed:";
const FIXING: &str = "fixing:";

/// The fix handed to a Builder: what it owed, who it reached, at which head, with which brief.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Fixing {
    at: PrRef,
    owes: Vec<String>,
    session: Option<SessionId>,
    head: String,
    brief: String,
}

fn key(kind: &str, at: &PrRef) -> String {
    format!("{kind}{}#{}", at.repo, at.number)
}

fn why(answer: &Answer) -> String {
    match answer {
        Answer::Refused(refusal) => refusal.why.clone(),
        Answer::Queued(condition) => format!("it waits for {}", condition.waits_for),
        Answer::Done(_) => "it answered".to_owned(),
    }
}

/// Hands work on `at` to `role` in the Lander's own garden, answering the session it reached.
async fn hand(cx: &Cx, role: RoleName, at: &PrRef, brief: Brief) -> Result<Option<SessionId>, String> {
    let work = Work { title: format!("{}#{}", at.repo, at.number), brief, report: None };
    match cx.hand_off(cx.caller().garden.clone(), role.clone(), work).await {
        Answer::Done(done) => Ok(done.fields().get("reached").and_then(|reached| SessionId::parse(reached.as_str()?).ok())),
        other => Err(format!("{role} was not handed it: {}", why(&other))),
    }
}

/// What one PR's tick does; an error troubles this PR alone.
async fn tend_one(cx: &Cx, rulings: &Rulings, working: bool, at: PrRef, pr: PrFacts) -> Result<(), String> {
    if pr::gates(&pr, rulings).land.is_empty() {
        return match working {
            true => pr::merge(cx, &at, MergeHow::Squash).await.into_done().map(drop).map_err(|answer| format!("it did not land: {}", why(&answer))),
            false => Ok(()),
        };
    }
    if cx.store().get(&key(REVIEWED, &at)).is_none() {
        hand(cx, REVIEWER, &at, brief::review(&at, &pr, &Round::Open)).await?;
        let _ = cx.store().put(&key(REVIEWED, &at), json!(pr.head));
    }
    let owed = pr::owes(&pr, &Standing::default(), rulings);
    let owes: Vec<String> = owed.fix.iter().map(|owes| owes.id.clone()).collect();
    let handed: Option<Fixing> = cx.store().get(&key(FIXING, &at)).and_then(|kept| serde_json::from_value(kept).ok());
    if owes.is_empty() || handed.is_some_and(|handed| handed.owes == owes) {
        return Ok(());
    }
    let fix = brief::fix(&at, &pr, &owed);
    let session = hand(cx, BUILDER, &at, fix.clone()).await?;
    let _ = cx.store().put(&key(FIXING, &at), json!(Fixing { at: at.clone(), owes, session, head: pr.head, brief: fix.text }));
    Ok(())
}

async fn land(cx: &Cx) -> Outcome {
    let rulings = match Rulings::read(cx) {
        Ok(rulings) => rulings,
        Err(answer) => return answer.into(),
    };
    let working = match tool_hours::now(cx).await {
        Ok(hours) => hours.working,
        Err(refusal) => return Outcome::Failed(refusal),
    };
    for repo in &rulings.repositories {
        let Some((owner, name)) = repo.split_once('/') else { continue };
        let items = match github::pulls(cx, PullsQuery { owner: owner.to_owned(), repo: name.to_owned() }).await {
            Ok(items) => items,
            Err(answer) => {
                tracing::warn!("lander: {repo} was not read this tick: {}", why(&answer));
                continue;
            }
        };
        for item in items {
            let (at, pr) = match item {
                Item::Read { facts, .. } => (PrRef { repo: repo.clone(), number: facts.number }, facts),
                Item::Failed { number, fault } => {
                    tracing::warn!("lander: {repo}#{number} was skipped this tick: {fault}");
                    continue;
                }
            };
            let number = at.number;
            if let Err(trouble) = tend_one(cx, &rulings, working, at, pr).await {
                tracing::warn!("lander: {repo}#{number}: {trouble}");
            }
        }
    }
    Outcome::Settled
}

/// A Builder working a fix stalled: one rung of the unblock ladder. A Builder the daemon stopped
/// waits for its revive and climbs nothing (KI-8).
async fn progress(cx: &Cx, session: SessionId, state: WorkState) -> Outcome {
    let WorkState::Stalled { silent_for } = state else { return Outcome::Settled };
    let held = cx.store().keys().into_iter().filter(|key| key.starts_with(FIXING)).find_map(|key| {
        let fixing: Fixing = serde_json::from_value(cx.store().get(&key)?).ok()?;
        (fixing.session.as_ref() == Some(&session)).then_some((key, fixing))
    });
    let Some((kept, fixing)) = held else { return Outcome::Settled };
    let (Ok(item), Ok(head)) = (ItemId::parse(kept.trim_start_matches(FIXING)), CommitId::parse(&fixing.head)) else { return Outcome::Settled };
    let now = cx.world().clock.wall();
    let idle_since = now.checked_sub(silent_for).unwrap_or(now);
    let holder = Holder { session, running: false, reported: false, open_ask: false, parked: false, idle_since, briefed_at: head.clone() };
    let rung = match unblock::step(cx, &WorkRef { item: item.clone(), head, holder: Some(holder) }, StuckReason::Stalled).await {
        Ok(rung) => rung,
        Err(answer) => return answer.into(),
    };
    match rung {
        Rung::Retry { .. } => match hand(cx, BUILDER, &fixing.at, Brief::new(fixing.brief.clone())).await {
            Ok(session) => {
                let _ = cx.store().put(&kept, json!(Fixing { session, ..fixing }));
            }
            Err(trouble) => tracing::warn!("lander: {item}: the retry was not handed on: {trouble}"),
        },
        Rung::GiveBack => {
            let _ = cx.store().remove(&kept);
        }
        _ => {}
    }
    Outcome::Settled
}

#[derive(Clone, Copy)]
enum Which {
    Land,
    Progress,
}

struct LanderRule(Which);

impl Rule for LanderRule {
    fn id(&self) -> RuleId {
        RuleId::from_static(match self.0 {
            Which::Land => "lander.land",
            Which::Progress => "lander.progress",
        })
    }

    fn wakes_on(&self) -> &[EventKind] {
        match self.0 {
            Which::Land => &[EventKind::Tick],
            Which::Progress => &[EventKind::SessionChanged],
        }
    }

    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
        Box::pin(async move {
            match (self.0, event) {
                (Which::Land, Event::Tick { .. }) => land(cx).await,
                (Which::Progress, Event::SessionChanged { session, state }) => progress(cx, session, state).await,
                _ => Outcome::Settled,
            }
        })
    }
}

const TOOLS: [ToolId; 6] = [
    ToolId::from_static("hours.now"),
    ToolId::from_static("github.pulls"),
    ToolId::from_static("pr.merge"),
    ToolId::from_static("pr.gates"),
    ToolId::from_static("pr.owes"),
    ToolId::from_static("unblock.step"),
];

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("lander"),
        code_only: true,
        tools: TOOLS.to_vec(),
        rules: vec![Arc::new(LanderRule(Which::Land)), Arc::new(LanderRule(Which::Progress))],
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("code-tendy"),
    }
}
