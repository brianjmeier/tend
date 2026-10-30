//! Plan board tools: one holder per ticket × step, recorded in the same step as the start that
//! made it and released in the same transition as its settle; the per-column Auto rail; and the
//! grid a board draws. Each route (one plan board) keeps its holders and settles together, so a
//! board read touches only its own route.

mod ledger;

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::wire::{Chip, Face, Grid, GridRow};
use tend_sdk::{Answer, At, Brief, Control, Cx, Hand, Refusal, RefusalKind, ScarfId, SettingDecl, SettingId, Tool, Toolset, View, WorkState};

pub use ledger::{Board, Holding, Receipt};

fn id<T: std::str::FromStr<Err = tend_sdk::wire::IdError>>(text: &str) -> T {
    text.parse().unwrap_or_else(|error| unreachable!("{error}"))
}

/// The setting naming, per column, whether it is on Auto, where a Tendy may start holders by
/// itself, and the scarf its work starts in.
pub fn columns_id() -> SettingId {
    id("plan.columns")
}

/// One column as the person set it: its Auto switch and, beside it, the scarf its work starts in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Column {
    pub auto: bool,
    pub scarf: ScarfId,
}

/// One cell of a plan board: a ticket at one step, on the board `route` names.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CellRef {
    pub route: String,
    pub ticket: String,
    pub step: String,
}

/// Who holds a cell and since when.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Held {
    pub holder: Hand,
    pub since: At,
}

/// How a holder's work on a cell ended. A park waits on a condition its holder cannot change and
/// never counts as giving up (KI-15).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "settle")]
pub enum Settle {
    Done,
    GaveBack {
        why: String,
    },
    Parked {
        waits_for: String,
    },
    /// Its holder is gone; the next start finds the cell free.
    Gone,
}

pub fn toolset() -> Toolset {
    let columns =
        SettingDecl { id: columns_id(), label: "Plan columns: Auto and the scarf each starts".to_owned(), default: json!({}), control: Control::Json };
    let tools: Vec<Arc<dyn Tool>> = ["plan.start", "plan.rail", "plan.claim", "plan.settle", "plan.board"]
        .into_iter()
        .map(|name| Arc::new(ledger::Plan(id(name))) as Arc<dyn Tool>)
        .collect();
    Toolset { tools, settings: vec![columns], secrets: Vec::new() }
}

/// Claims `cell` for the caller. Claiming a cell the caller already holds is a no-op answering the
/// first claim; one held by another is refused naming who holds it and since when.
pub async fn claim(cx: &Cx, cell: &CellRef) -> Result<Held, Refusal> {
    let done = answered(cx.call(&id("plan.claim"), json!({ "cell": cell })).await)?;
    decode(done.fields().get("held"))
}

/// Settles `cell` and releases its holder in one transition. Only its holder, the person or Tend
/// settles it; anyone else is refused `Denied` naming the holder.
pub async fn settle(cx: &Cx, cell: &CellRef, s: Settle) -> Answer {
    cx.call(&id("plan.settle"), json!({ "cell": cell, "settle": s })).await
}

/// Starts a holder wearing `scarf` on `cell`, or adopts the one already recorded there. The person
/// starts any scarf anywhere; anyone else only in a column on Auto, and only the scarf it names.
pub async fn start(cx: &Cx, cell: &CellRef, scarf: &ScarfId, brief: &Brief) -> Answer {
    cx.call(&id("plan.start"), json!({ "cell": cell, "scarf": scarf, "brief": brief.text })).await
}

/// Whether `column` is on Auto.
pub async fn rail(cx: &Cx, column: &str) -> Result<bool, Refusal> {
    let done = answered(cx.call(&id("plan.rail"), json!({ "column": column })).await)?;
    decode(done.fields().get("auto"))
}

/// Who holds what on `route`'s board, and how its cells settled.
pub async fn board(cx: &Cx, route: &str) -> Result<Board, Refusal> {
    let done = answered(cx.call(&id("plan.board"), json!({ "route": route })).await)?;
    decode(done.fields().get("board"))
}

/// The board as a grid: a row per ticket, a column per step; a held cell shows its holder's face,
/// a settled one how it settled, an empty one idle.
pub fn grid(board: &Board, tickets: &[String], steps: &[String]) -> Grid {
    let cell = |ticket: &String, step: &String| -> View {
        let held = board.held.iter().find(|held| &held.ticket == ticket && &held.step == step);
        if let Some(Hand::Session(session)) = held.map(|held| &held.holder) {
            return View::Face(Face { session: session.clone() });
        }
        let last = board.settled.iter().rev().find(|receipt| &receipt.ticket == ticket && &receipt.step == step);
        let state = match last.map(|receipt| &receipt.settle) {
            Some(Settle::Done) => WorkState::Done { handed_to: None },
            Some(Settle::Parked { waits_for }) => WorkState::Waits { for_step: waits_for.clone() },
            Some(Settle::GaveBack { .. } | Settle::Gone) | None => WorkState::Idle,
        };
        View::Chip(Chip { state })
    };
    let rows = tickets.iter().map(|ticket| GridRow { header: ticket.clone(), cells: steps.iter().map(|step| cell(ticket, step)).collect() }).collect();
    Grid { columns: steps.to_vec(), rows }
}

fn answered(answer: Answer) -> Result<tend_sdk::Done, Refusal> {
    match answer {
        Answer::Done(done) => Ok(done),
        Answer::Queued(condition) => Err(Refusal { kind: RefusalKind::Unreachable, why: format!("waits for {}", condition.waits_for) }),
        Answer::Refused(refusal) => Err(refusal),
    }
}

fn decode<T: serde::de::DeserializeOwned>(field: Option<&Value>) -> Result<T, Refusal> {
    serde_json::from_value(field.cloned().unwrap_or_default())
        .map_err(|error| Refusal { kind: RefusalKind::Invalid, why: format!("the plan answered no value: {error}") })
}
