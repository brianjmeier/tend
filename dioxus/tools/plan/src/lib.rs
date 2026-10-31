//! Plan board tools: one holder per ticket × step, recorded in the same step as the start that
//! made it and released in the same transition as its settle; the per-column Auto rail; and the
//! grid a board draws. Each route (one plan board) keeps its holders and settles together, so a
//! board read touches only its own route.

mod ledger;

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::json;
use tend_sdk::wire::{Chip, Face, Grid, GridColumn, GridRow, Note, Prose, Setting};
use tend_sdk::{Answer, At, Brief, Control, Cx, Done, Hand, Refusal, RefusalKind, ScarfId, SettingDecl, SettingId, Tool, Toolset, ToolsetId, View, WorkState};
use tickets::TicketRow;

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
    Toolset { id: ToolsetId::from_static("plan"), tools, settings: vec![columns], secrets: Vec::new() }
}

/// Claims `cell` for the caller. Claiming a cell the caller already holds is a no-op answering the
/// first claim; one held by another is refused naming who holds it and since when.
pub async fn claim(cx: &Cx, cell: &CellRef) -> Result<Held, Answer> {
    decode(cx.call(&id("plan.claim"), json!({ "cell": cell })).await.into_done()?, "held")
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
pub async fn rail(cx: &Cx, column: &str) -> Result<bool, Answer> {
    decode(cx.call(&id("plan.rail"), json!({ "column": column })).await.into_done()?, "auto")
}

/// Who holds what on `route`'s board, and how its cells settled.
pub async fn board(cx: &Cx, route: &str) -> Result<Board, Answer> {
    decode(cx.call(&id("plan.board"), json!({ "route": route })).await.into_done()?, "board")
}

fn prose(text: &str) -> View {
    View::Prose(Prose { markdown: text.to_owned() })
}

/// The board as a grid: a column per step, its Auto switch (a toggle on that column's place in
/// `plan.columns`) and scarf beside its label; a row per
/// ticket, its title the header and its state, project and assignee beside it. A cell a session
/// holds shows its face; one anyone else holds, or one given back, a note saying who and why; a
/// done or parked cell its chip; a free one idle.
pub fn grid(board: &Board, columns: &BTreeMap<String, Column>, tickets: &[TicketRow], steps: &[String]) -> Grid {
    let cell = |ticket: &str, step: &str| -> View {
        if let Some(held) = board.holding(ticket, step) {
            return match &held.holder {
                Hand::Session(session) if !held.starting => View::Face(Face { session: session.clone() }),
                holder => {
                    View::Note(Note { by: ledger::whose(holder), at: held.since, text: if held.starting { "starting" } else { "holds this" }.to_owned() })
                }
            };
        }
        let last = board.settled.iter().rev().find(|receipt| receipt.ticket == ticket && receipt.step == step);
        let state = match last {
            Some(Receipt { settle: Settle::GaveBack { why }, by, at, .. }) => return View::Note(Note { by: ledger::whose(by), at: *at, text: why.clone() }),
            Some(Receipt { settle: Settle::Done, .. }) => WorkState::Done { handed_to: None },
            Some(Receipt { settle: Settle::Parked { waits_for }, .. }) => WorkState::Waits { for_step: waits_for.clone() },
            Some(Receipt { settle: Settle::Gone, .. }) | None => WorkState::Idle,
        };
        View::Chip(Chip { state })
    };
    let columns = steps
        .iter()
        .map(|step| {
            let beside = columns.get(step).map(|set| {
                let auto = Setting {
                    id: columns_id(),
                    path: vec![step.clone(), "auto".to_owned()],
                    label: "Auto".to_owned(),
                    value: json!(set.auto),
                    control: Control::Toggle,
                };
                vec![View::Setting(auto), prose(set.scarf.as_str())]
            });
            GridColumn { label: step.clone(), beside: beside.unwrap_or_default() }
        })
        .collect();
    let rows = tickets
        .iter()
        .map(|ticket| GridRow {
            header: ticket.title.clone(),
            beside: [Some(&ticket.state), ticket.project.as_ref(), ticket.assignee.as_ref()].into_iter().flatten().map(|mark| prose(mark)).collect(),
            cells: steps.iter().map(|step| cell(&ticket.identifier, step)).collect(),
            press: None,
            menu: Vec::new(),
        })
        .collect();
    Grid { columns, rows }
}

fn decode<T: serde::de::DeserializeOwned>(done: Done, field: &str) -> Result<T, Answer> {
    serde_json::from_value(done.fields().get(field).cloned().unwrap_or_default())
        .map_err(|error| Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: format!("the plan answered no {field}: {error}") }))
}
