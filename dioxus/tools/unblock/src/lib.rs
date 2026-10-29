//! The unblock ladder for any stuck work item. Each step climbs one rung for the item and the
//! reason it is stuck: a stall is aborted first, then the work is retried three times, then given
//! back, and the last rung asks Home what to do, once. A new head or a new reason starts the climb
//! again. Every item moves or asks, once per reason (KI-17). A quiet holder is settled from what is
//! true now, never from a running→idle edge seen between two reads (KI-30). The ladder withdraws
//! its own ask once the item no longer needs it, saying why (UPK-194).

use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::wire::{Question, Wait};
use tend_sdk::{Answer, Ask, AskId, At, BoxFuture, Cx, Done, Hand, Refusal, RefusalKind, Schema, SessionId, Tool, ToolId, Toolset};

/// A holder idle, unreported and unasked for this long has gone quiet.
pub const QUIET: Duration = Duration::from_secs(10 * 60);
/// Retries before the work is given back.
pub const RETRIES: u8 = 3;
/// When the ladder's ask would like an answer by; it only informs.
pub const ANSWER_WITHIN: Duration = Duration::from_secs(60 * 60);

pub fn step_id() -> ToolId {
    ToolId::parse("unblock.step").unwrap_or_else(|error| unreachable!("{error}"))
}

pub fn clear_id() -> ToolId {
    ToolId::parse("unblock.clear").unwrap_or_else(|error| unreachable!("{error}"))
}

/// A stuck work item as its owner sees it now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkRef {
    /// The item, as its owner names it (`o/r#4101`, a ticket id).
    pub item: String,
    /// What the item stands at now: a commit, a revision.
    pub head: String,
    /// Its holder as the roster shows it now, if one holds it.
    pub holder: Option<Holder>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Holder {
    pub session: SessionId,
    pub running: bool,
    pub reported: bool,
    pub open_ask: bool,
    pub parked: bool,
    /// Since when it has not run.
    pub idle_since: At,
    /// The head its last brief named.
    pub briefed_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "reason")]
pub enum StuckReason {
    /// Its holder makes no progress.
    Stalled,
    /// An attempt failed, for the reason the owner names.
    Failed { why: String },
    /// Its holder went idle without reporting.
    Quiet,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "rung")]
pub enum Rung {
    /// Abort the stalled attempt.
    Abort,
    /// Retry it; the count says which retry this is.
    Retry { attempt: u8 },
    /// Give the work back to its owner.
    GiveBack,
    /// The ladder asked Home what to do; nothing more goes to it until it moves.
    ToHome,
    /// The quiet holder pushed past its brief: settle it as pushed.
    Pushed,
    /// Nothing to do yet: the holder still works, reported, waits on an ask, is parked, or has
    /// not been quiet long enough.
    Wait,
}

/// Why an item stuck for a reason no longer needs the ladder.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Cleared {
    /// It is no longer stuck for that reason.
    Unstuck,
    /// The rule did what the ladder's ask asked.
    Acted,
}

/// The next rung for `item`, stuck for `why`.
pub async fn step(cx: &Cx, item: &WorkRef, why: StuckReason) -> Result<Rung, Refusal> {
    let done = answered(cx.call(&step_id(), json!({ "item": item, "why": why })).await, "unblock.step")?;
    serde_json::from_value(done.fields().get("step").cloned().unwrap_or_default())
        .map_err(|error| Refusal { kind: RefusalKind::Invalid, why: format!("unblock.step answered no rung: {error}") })
}

/// Ends the climb of `item` for `why`, withdrawing the ladder's ask for it, if open, saying why.
pub async fn clear(cx: &Cx, item: &WorkRef, why: StuckReason, cleared: Cleared) -> Result<(), Refusal> {
    answered(cx.call(&clear_id(), json!({ "item": item, "why": why, "cleared": cleared })).await, "unblock.clear").map(drop)
}

fn answered(answer: Answer, tool: &str) -> Result<Done, Refusal> {
    match answer {
        Answer::Done(done) => Ok(done),
        Answer::Queued(condition) => Err(Refusal { kind: RefusalKind::Unreachable, why: format!("{tool} waits for {}", condition.waits_for) }),
        Answer::Refused(refusal) => Err(refusal),
    }
}

pub fn toolset() -> Toolset {
    Toolset { tools: vec![Arc::new(Step), Arc::new(Clear)], settings: Vec::new(), secrets: Vec::new() }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    item: WorkRef,
    why: StuckReason,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ClearInput {
    item: WorkRef,
    why: StuckReason,
    cleared: Cleared,
}

/// How far one item has climbed for one reason at one head, and the ask it raised, if any.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Climb {
    head: String,
    why: StuckReason,
    rungs: u8,
    asked: Option<AskId>,
}

struct Step;

impl Tool for Step {
    fn id(&self) -> ToolId {
        step_id()
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "description": "The next rung of the unblock ladder for a stuck work item: abort a stall, retry three times, give it back, then ask Home once.",
            "properties": { "item": { "type": "object" }, "why": { "type": "object" } },
            "required": ["item", "why"],
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let Input { item, why } = match serde_json::from_value(input) {
                Ok(input) => input,
                Err(error) => return Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: format!("unblock.step takes an item and why: {error}") }),
            };
            match climb(cx, &item, why).await {
                Ok(rung) => Answer::Done(Done::new("step", json!(rung))),
                Err(refusal) => Answer::Refused(refusal),
            }
        }
        .boxed()
    }
}

struct Clear;

impl Tool for Clear {
    fn id(&self) -> ToolId {
        clear_id()
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "type": "object",
            "description": "Ends the unblock climb of a work item no longer stuck for a reason, or whose rule did what the ladder asked, withdrawing the ladder's ask for it.",
            "properties": { "item": { "type": "object" }, "why": { "type": "object" }, "cleared": { "enum": ["unstuck", "acted"] } },
            "required": ["item", "why", "cleared"],
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let ClearInput { item, why, cleared } = match serde_json::from_value(input) {
                Ok(input) => input,
                Err(error) => {
                    return Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: format!("unblock.clear takes an item, why and cleared: {error}") });
                }
            };
            match end(cx, &item, &why, cleared).await {
                Ok(()) => Answer::Done(Done::new("cleared", item.item)),
                Err(refusal) => Answer::Refused(refusal),
            }
        }
        .boxed()
    }
}

/// One climb per item and reason, so a reason that comes back finds its own climb.
// shortcut: a climb no one clears is never pruned; prune an item's climbs when its owner settles it.
fn key(item: &WorkRef, why: &StuckReason) -> String {
    format!("climb:{}:{}", item.item, words(why))
}

fn kept(cx: &Cx, key: &str) -> Option<Climb> {
    cx.store().get(key).and_then(|kept| serde_json::from_value(kept).ok())
}

fn cancelled<T>(_: T) -> Refusal {
    Refusal { kind: RefusalKind::Gone, why: "the step was cancelled".to_owned() }
}

async fn climb(cx: &Cx, item: &WorkRef, why: StuckReason) -> Result<Rung, Refusal> {
    let now = cx.world().clock.wall();
    let key = key(item, &why);
    let mut climb = match kept(cx, &key) {
        Some(kept) if kept.head == item.head => kept,
        kept => {
            if let Some(Climb { head, asked: Some(ask), .. }) = kept {
                withdraw(cx, &ask, format!("no longer needed: {} moved from {head} to {}", item.item, item.head)).await?;
            }
            Climb { head: item.head.clone(), why, rungs: 0, asked: None }
        }
    };
    let rung = match &climb.why {
        StuckReason::Quiet => quiet(item, now)?,
        StuckReason::Stalled => ladder(climb.rungs, true),
        StuckReason::Failed { .. } => ladder(climb.rungs, false),
    };
    if rung == Rung::ToHome && climb.asked.is_none() {
        climb.asked = Some(ask(cx, item, &climb.why, now).await?);
    }
    if matches!(rung, Rung::Abort | Rung::Retry { .. } | Rung::GiveBack) {
        climb.rungs = climb.rungs.saturating_add(1);
    }
    cx.store().put(&key, json!(climb)).map_err(cancelled)?;
    Ok(rung)
}

/// Ends the climb, withdrawing its ask if one is open.
async fn end(cx: &Cx, item: &WorkRef, why: &StuckReason, cleared: Cleared) -> Result<(), Refusal> {
    let key = key(item, why);
    let Some(climb) = kept(cx, &key) else { return Ok(()) };
    if let Some(ask) = &climb.asked {
        let because = match cleared {
            _ if climb.head != item.head => format!("{} moved from {} to {}", item.item, climb.head, item.head),
            Cleared::Unstuck => format!("{} is no longer stuck on {}", item.item, words(why)),
            Cleared::Acted => format!("the rule did what {}'s ask asked", item.item),
        };
        withdraw(cx, ask, format!("no longer needed: {because}")).await?;
    }
    cx.store().remove(&key).map_err(cancelled)
}

/// The ladder's one ask for an item stuck for a reason: what nothing on the ladder moved.
async fn ask(cx: &Cx, item: &WorkRef, why: &StuckReason, now: At) -> Result<AskId, Refusal> {
    let Hand::Session(session) = &cx.caller().who else {
        return Err(Refusal { kind: RefusalKind::Denied, why: "only a session climbs the ladder to an ask".to_owned() });
    };
    let id = AskId::parse(format!("ask:{}", cx.world().ids.mint())).map_err(|error| Refusal { kind: RefusalKind::Invalid, why: error.to_string() })?;
    let ask = Ask {
        id: id.clone(),
        session: session.clone(),
        context: context(item, why),
        questions: vec![Question { question: format!("What should happen to {}?", item.item), options: Vec::new() }],
        wait: Wait::Blocks,
        raised_at: now,
        answer_by: now.checked_add(ANSWER_WITHIN).unwrap_or(now),
    };
    match cx.ask(ask).await {
        Answer::Refused(refusal) => Err(refusal),
        Answer::Done(_) | Answer::Queued(_) => Ok(id),
    }
}

/// Withdraws the ladder's ask; one already answered stays answered.
async fn withdraw(cx: &Cx, ask: &AskId, why: String) -> Result<(), Refusal> {
    match cx.withdraw(ask, why).await {
        Answer::Refused(refusal) if refusal.kind != RefusalKind::Gone => Err(refusal),
        _ => Ok(()),
    }
}

/// The rung after `climbed` rungs: abort first for a stall, then three retries, give back, home.
fn ladder(climbed: u8, stalled: bool) -> Rung {
    let retries = climbed.saturating_sub(u8::from(stalled));
    match (stalled && climbed == 0, retries) {
        (true, _) => Rung::Abort,
        (false, done) if done < RETRIES => Rung::Retry { attempt: done + 1 },
        (false, done) if done == RETRIES => Rung::GiveBack,
        _ => Rung::ToHome,
    }
}

/// A quiet holder, read from what is true now: one still running, reported, asked, parked or
/// quiet for less than `QUIET` waits; one whose head moved past its brief pushed; else ask once.
fn quiet(item: &WorkRef, now: At) -> Result<Rung, Refusal> {
    let Some(holder) = &item.holder else {
        return Err(Refusal { kind: RefusalKind::Invalid, why: format!("{} has no holder to be quiet", item.item) });
    };
    let lately = holder.idle_since.checked_add(QUIET).is_ok_and(|due| now < due);
    let waits = holder.running || holder.reported || holder.parked || holder.open_ask || lately;
    Ok(match (waits, holder.briefed_at != item.head) {
        (true, _) => Rung::Wait,
        (false, true) => Rung::Pushed,
        (false, false) => Rung::ToHome,
    })
}

fn words(why: &StuckReason) -> String {
    match why {
        StuckReason::Stalled => "it stalled".to_owned(),
        StuckReason::Failed { why } => why.clone(),
        StuckReason::Quiet => "its worker went quiet without reporting".to_owned(),
    }
}

fn context(item: &WorkRef, why: &StuckReason) -> String {
    let holder = item.holder.as_ref().map(|holder| format!(" Its holder is {}.", holder.session)).unwrap_or_default();
    format!("{} at {} is stuck: {}. Nothing on the ladder moved it.{holder}", item.item, item.head, words(why))
}
