//! The plan ledger: per route, who holds which cell and every settle, kept as one store value so a
//! claim, a start's record and a settle's release are each one write.

use std::collections::BTreeMap;

use futures::FutureExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::{Answer, At, BoxFuture, Brief, Cx, Done, Hand, Refusal, RefusalKind, ScarfId, Schema, SessionId, Tool, ToolId};

use crate::{CellRef, Column, Held, Settle, columns_id};

/// One route's board: who holds what, and how each cell settled, oldest first.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    pub held: Vec<Holding>,
    pub settled: Vec<Receipt>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Holding {
    pub ticket: String,
    pub step: String,
    pub holder: Hand,
    pub since: At,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Receipt {
    pub ticket: String,
    pub step: String,
    pub settle: Settle,
    pub by: Hand,
    pub at: At,
}

impl Board {
    fn holding(&self, cell: &CellRef) -> Option<&Holding> {
        self.held.iter().find(|held| held.ticket == cell.ticket && held.step == cell.step)
    }

    /// How many times the cell's holders gave it back; parks never count (KI-15).
    pub fn give_ups(&self, ticket: &str, step: &str) -> usize {
        self.settled.iter().filter(|receipt| receipt.ticket == ticket && receipt.step == step && matches!(receipt.settle, Settle::GaveBack { .. })).count()
    }
}

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

fn key(route: &str) -> String {
    format!("route:{route}")
}

fn read(cx: &Cx, route: &str) -> Board {
    cx.store().get(&key(route)).and_then(|kept| serde_json::from_value(kept).ok()).unwrap_or_default()
}

fn write(cx: &Cx, route: &str, board: &Board) -> Result<(), Answer> {
    cx.store().put(&key(route), json!(board)).map_err(|_| refused(RefusalKind::Gone, "the plan call was cancelled".to_owned()))
}

fn name(cell: &CellRef) -> String {
    format!("{} at {}", cell.ticket, cell.step)
}

fn whose(hand: &Hand) -> String {
    match hand {
        Hand::Person => "the person".to_owned(),
        Hand::Session(session) => session.to_string(),
        Hand::Tendy(tendy) => tendy.to_string(),
        Hand::Tend => "Tend".to_owned(),
    }
}

/// A plan tool. The plan's tools are one toolset, so they keep one ledger in its store.
pub(crate) struct Plan(pub(crate) ToolId);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "op", content = "input")]
enum Op {
    Claim { cell: CellRef },
    Settle { cell: CellRef, settle: Settle },
    Start { cell: CellRef, scarf: ScarfId, brief: String },
    Rail { column: String },
    Board { route: String },
}

impl Tool for Plan {
    fn id(&self) -> ToolId {
        self.0.clone()
    }

    fn input(&self) -> Schema {
        let (description, properties) = match self.0.as_str() {
            "plan.start" => ("Start a holder on a plan cell, or adopt the one it already has.", json!({ "cell": {}, "scarf": {}, "brief": {} })),
            "plan.rail" => ("Whether a plan column is on Auto.", json!({ "column": { "type": "string" } })),
            "plan.claim" => ("Hold a plan cell; one holder per ticket and step.", json!({ "cell": {} })),
            "plan.settle" => ("Settle a plan cell and release its holder.", json!({ "cell": {}, "settle": {} })),
            _ => ("Who holds what on a plan board, and how its cells settled.", json!({ "route": { "type": "string" } })),
        };
        Schema(json!({ "type": "object", "description": description, "properties": properties }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        let op = self.0.as_str().trim_start_matches("plan.").to_owned();
        async move {
            let op = match serde_json::from_value(json!({ "op": op, "input": input })) {
                Ok(op) => op,
                Err(error) => return refused(RefusalKind::Invalid, format!("the plan tools take a cell: {error}")),
            };
            let answer = match op {
                Op::Claim { cell } => claim(cx, &cell),
                Op::Settle { cell, settle: how } => settle(cx, &cell, how),
                Op::Start { cell, scarf, brief } => start(cx, &cell, &scarf, Brief::new(brief)).await,
                Op::Rail { column } => column_of(cx, &column).map(|set| Answer::Done(Done::new("auto", set.is_some_and(|set| set.auto)))),
                Op::Board { route } => Ok(Answer::Done(Done::new("board", json!(read(cx, &route))))),
            };
            answer.unwrap_or_else(|refusal| refusal)
        }
        .boxed()
    }
}

/// The column as the person set it, if they did.
fn column_of(cx: &Cx, column: &str) -> Result<Option<Column>, Answer> {
    let mut columns = cx.setting::<BTreeMap<String, Column>>(&columns_id()).map_err(Answer::Refused)?;
    Ok(columns.remove(column))
}

fn claim(cx: &Cx, cell: &CellRef) -> Result<Answer, Answer> {
    let mut board = read(cx, &cell.route);
    let who = cx.caller().who.clone();
    let held = match board.holding(cell) {
        Some(held) if held.holder == who => Held { holder: who, since: held.since },
        Some(held) => return Err(refused(RefusalKind::Denied, format!("{} is held by {} since {}", name(cell), whose(&held.holder), held.since))),
        None => {
            let since = cx.world().clock.wall();
            board.held.push(Holding { ticket: cell.ticket.clone(), step: cell.step.clone(), holder: who.clone(), since });
            write(cx, &cell.route, &board)?;
            Held { holder: who, since }
        }
    };
    Ok(Answer::Done(Done::new("held", json!(held))))
}

/// Releases the holder and records the settle in one write: a cell cannot settle and stay held.
/// Only the holder, the person or Tend settles it.
fn settle(cx: &Cx, cell: &CellRef, settle: Settle) -> Result<Answer, Answer> {
    let mut board = read(cx, &cell.route);
    let Some(at) = board.held.iter().position(|held| held.ticket == cell.ticket && held.step == cell.step) else {
        return Err(refused(RefusalKind::Invalid, format!("nobody holds {}", name(cell))));
    };
    let who = &cx.caller().who;
    let holder = &board.held[at].holder;
    if !matches!(who, Hand::Person | Hand::Tend) && who != holder {
        return Err(refused(RefusalKind::Denied, format!("{} is held by {}; only its holder, the person or Tend settles it", name(cell), whose(holder))));
    }
    board.held.remove(at);
    let receipt = Receipt { ticket: cell.ticket.clone(), step: cell.step.clone(), settle, by: cx.caller().who.clone(), at: cx.world().clock.wall() };
    board.settled.push(receipt);
    write(cx, &cell.route, &board)?;
    Ok(Answer::Done(Done::new("settled", name(cell))))
}

/// Adopts the cell's recorded holder, or starts one and records it with no await between the
/// spawn's answer and the record, so a pass cancelled after the spawn still leaves it recorded.
async fn start(cx: &Cx, cell: &CellRef, scarf: &ScarfId, brief: Brief) -> Result<Answer, Answer> {
    if let Some(held) = read(cx, &cell.route).holding(cell) {
        return Ok(Answer::Done(Done::new("adopted", whose(&held.holder))));
    }
    if cx.caller().who != Hand::Person {
        match column_of(cx, &cell.step)? {
            Some(set) if set.auto && &set.scarf == scarf => {}
            Some(set) if set.auto => {
                return Err(refused(RefusalKind::Denied, format!("the {} column starts {}; only the person starts another scarf there", cell.step, set.scarf)));
            }
            _ => return Err(refused(RefusalKind::Denied, format!("the {} column is not on Auto; only the person starts work there", cell.step))),
        }
    }
    let answer = cx.start(scarf, brief).await;
    let Answer::Done(done) = &answer else { return Ok(answer) };
    let Some(session) = done.fields().get("started").and_then(Value::as_str).and_then(|text| text.parse::<SessionId>().ok()) else {
        return Err(refused(RefusalKind::Invalid, "the start answered no session".to_owned()));
    };
    let mut board = read(cx, &cell.route);
    board.held.push(Holding { ticket: cell.ticket.clone(), step: cell.step.clone(), holder: Hand::Session(session), since: cx.world().clock.wall() });
    write(cx, &cell.route, &board)?;
    Ok(answer)
}
