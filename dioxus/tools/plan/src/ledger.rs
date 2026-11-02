//! The plan ledger: per route, who holds which cell and every settle, kept as one store value so a
//! claim, a start's record and a settle's release are each one update.

use std::collections::BTreeMap;

use futures::FutureExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::{Answer, At, BoxFuture, Brief, Condition, Cx, Done, Hand, Refusal, RefusalKind, ScarfId, Schema, SessionId, Tool, ToolId, Waits};

use crate::{CellRef, Column, Held, Settle, columns_id};

/// One route's board: who holds what, and how each cell settled, oldest first.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    pub held: Vec<Holding>,
    pub settled: Vec<Receipt>,
}

/// A cell's holder. `starting` marks a start whose spawn has not answered yet: its starter holds the
/// cell until the started session replaces it, so a second start never spawns beside it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Holding {
    pub ticket: String,
    pub step: String,
    pub holder: Hand,
    pub since: At,
    #[serde(default)]
    pub starting: bool,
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
    fn position(&self, ticket: &str, step: &str) -> Option<usize> {
        self.held.iter().position(|held| held.ticket == ticket && held.step == step)
    }

    pub(crate) fn holding(&self, ticket: &str, step: &str) -> Option<&Holding> {
        self.position(ticket, step).map(|found| &self.held[found])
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

/// Runs `f` on `route`'s board with no other write between its read and its write, keeping the
/// board `f` leaves only when it answers `Ok`.
fn change<T>(cx: &Cx, route: &str, f: impl FnOnce(&mut Board) -> Result<T, Answer>) -> Result<T, Answer> {
    let mut f = Some(f);
    let mut out = None;
    let stored = cx.store().update(&key(route), &mut |slot| {
        let Some(f) = f.take() else { return };
        let mut board: Board = slot.clone().and_then(|kept| serde_json::from_value(kept).ok()).unwrap_or_default();
        let result = f(&mut board);
        if result.is_ok() {
            *slot = Some(json!(board));
        }
        out = Some(result);
    });
    match (stored, out) {
        (Ok(()), Some(result)) => result,
        _ => Err(refused(RefusalKind::Gone, "the plan call was cancelled".to_owned())),
    }
}

fn name(cell: &CellRef) -> String {
    format!("{} at {}", cell.ticket, cell.step)
}

pub(crate) fn whose(hand: &Hand) -> String {
    match hand {
        Hand::Person => "the person".to_owned(),
        Hand::Session(session) => session.to_string(),
        Hand::Tendy(tendy) => tendy.to_string(),
        Hand::Tend => "Tend".to_owned(),
        Hand::Machine(machine) => machine.clone(),
    }
}

/// A plan tool. The plan's tools are one toolset, so they keep one ledger in its store.
pub(crate) struct Plan(pub(crate) ToolId);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "op", content = "input")]
enum Op {
    Claim(ClaimIn),
    Settle(SettleIn),
    Start(StartIn),
    Rail(RailIn),
    Board(BoardIn),
}

#[derive(Deserialize)]
struct ClaimIn {
    cell: CellRef,
}

#[derive(Deserialize)]
struct SettleIn {
    cell: CellRef,
    settle: Settle,
}

#[derive(Deserialize)]
struct StartIn {
    cell: CellRef,
    scarf: ScarfId,
    brief: String,
}

#[derive(Deserialize)]
struct RailIn {
    column: String,
}

#[derive(Deserialize)]
struct BoardIn {
    route: String,
}

fn text() -> Value {
    json!({ "type": "string" })
}

impl Tool for Plan {
    fn id(&self) -> ToolId {
        self.0.clone()
    }

    fn input(&self) -> Schema {
        let cell = json!({ "type": "object", "properties": { "route": text(), "ticket": text(), "step": text() }, "required": ["route", "ticket", "step"] });
        let settle = json!({
            "type": "object",
            "properties": { "settle": { "enum": ["done", "gaveBack", "parked", "gone"] }, "why": text(), "waits_for": text() },
            "required": ["settle"],
        });
        let (description, properties) = match self.0.as_str() {
            "plan.start" => ("Start a holder on a plan cell, or adopt the one it already has.", json!({ "cell": cell, "scarf": text(), "brief": text() })),
            "plan.rail" => ("Whether a plan column is on Auto.", json!({ "column": text() })),
            "plan.claim" => ("Hold a plan cell; one holder per ticket and step.", json!({ "cell": cell })),
            "plan.settle" => ("Settle a plan cell and release its holder.", json!({ "cell": cell, "settle": settle })),
            _ => ("Who holds what on a plan board, and how its cells settled.", json!({ "route": text() })),
        };
        let required: Vec<&String> = properties.as_object().map(|each| each.keys().collect()).unwrap_or_default();
        Schema(json!({ "type": "object", "description": description, "properties": properties, "required": required }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        let op = self.0.as_str().trim_start_matches("plan.").to_owned();
        async move {
            let op = match serde_json::from_value(json!({ "op": op, "input": input })) {
                Ok(op) => op,
                Err(error) => return refused(RefusalKind::Invalid, format!("the plan tools take a cell: {error}")),
            };
            let answer = match op {
                Op::Claim(ClaimIn { cell }) => claim(cx, &cell),
                Op::Settle(SettleIn { cell, settle: how }) => settle(cx, &cell, how),
                Op::Start(StartIn { cell, scarf, brief }) => start(cx, &cell, &scarf, Brief::new(brief)).await,
                Op::Rail(RailIn { column }) => column_of(cx, &column).map(|set| Answer::Done(Done::new("auto", set.is_some_and(|set| set.auto)))),
                Op::Board(BoardIn { route }) => Ok(Answer::Done(Done::new("board", json!(read(cx, &route))))),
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
    let who = cx.caller().who.clone();
    let now = cx.world().clock.wall();
    let held = change(cx, &cell.route, |board| match board.holding(&cell.ticket, &cell.step) {
        Some(held) if held.holder == who => Ok(Held { holder: who.clone(), since: held.since }),
        Some(held) => Err(refused(RefusalKind::Denied, format!("{} is held by {} since {}", name(cell), whose(&held.holder), held.since))),
        None => {
            board.held.push(Holding { ticket: cell.ticket.clone(), step: cell.step.clone(), holder: who.clone(), since: now, starting: false });
            Ok(Held { holder: who.clone(), since: now })
        }
    })?;
    Ok(Answer::Done(Done::new("held", json!(held))))
}

/// Releases the holder and records the settle in one update: a cell cannot settle and stay held.
/// Only the holder, the person or Tend settles it.
fn settle(cx: &Cx, cell: &CellRef, settle: Settle) -> Result<Answer, Answer> {
    let who = cx.caller().who.clone();
    let at = cx.world().clock.wall();
    change(cx, &cell.route, |board| {
        let Some(found) = board.position(&cell.ticket, &cell.step) else {
            return Err(refused(RefusalKind::Invalid, format!("nobody holds {}", name(cell))));
        };
        let holder = &board.held[found].holder;
        if !matches!(who, Hand::Person | Hand::Tend) && &who != holder {
            return Err(refused(RefusalKind::Denied, format!("{} is held by {}; only its holder, the person or Tend settles it", name(cell), whose(holder))));
        }
        board.held.remove(found);
        board.settled.push(Receipt { ticket: cell.ticket.clone(), step: cell.step.clone(), settle, by: who.clone(), at });
        Ok(())
    })?;
    Ok(Answer::Done(Done::new("settled", name(cell))))
}

/// Whether the caller may start `scarf` in `cell`'s column: the person any scarf anywhere, anyone
/// else only the scarf an Auto column names.
fn may_start(cx: &Cx, cell: &CellRef, scarf: &ScarfId) -> Result<(), Answer> {
    if cx.caller().who == Hand::Person {
        return Ok(());
    }
    match column_of(cx, &cell.step)? {
        Some(set) if set.auto && &set.scarf == scarf => Ok(()),
        Some(set) if set.auto => {
            Err(refused(RefusalKind::Denied, format!("the {} column starts {}; only the person starts another scarf there", cell.step, set.scarf)))
        }
        _ => Err(refused(RefusalKind::Denied, format!("the {} column is not on Auto; only the person starts work there", cell.step))),
    }
}

/// Adopts the cell's recorded holder, or holds the cell as starting in the same update that found it
/// free, so a second start side by side finds it held and never spawns. The started session replaces
/// the starting holder with no await between the spawn's answer and the record, so a pass cancelled
/// after the spawn still leaves it recorded; a start that did not spawn frees the cell again.
async fn start(cx: &Cx, cell: &CellRef, scarf: &ScarfId, brief: Brief) -> Result<Answer, Answer> {
    let who = cx.caller().who.clone();
    let now = cx.world().clock.wall();
    let allowed = may_start(cx, cell, scarf);
    let found = change(cx, &cell.route, |board| match board.holding(&cell.ticket, &cell.step) {
        Some(held) => Ok(Some(held.clone())),
        None => allowed.map(|()| {
            board.held.push(Holding { ticket: cell.ticket.clone(), step: cell.step.clone(), holder: who.clone(), since: now, starting: true });
            None
        }),
    })?;
    match found {
        Some(held) if held.starting => {
            return Ok(Answer::Queued(Condition { waits_for: format!("the start already under way on {}", name(cell)), on: Waits::Authored }));
        }
        Some(held) => return Ok(Answer::Done(Done::new("adopted", whose(&held.holder)))),
        None => {}
    }
    let answer = cx.start(scarf, brief).await;
    let session = answer.clone().into_done().ok().and_then(|done| done.fields().get("started")?.as_str()?.parse::<SessionId>().ok());
    change(cx, &cell.route, |board| {
        if let Some(found) = board.position(&cell.ticket, &cell.step).filter(|&found| board.held[found].starting) {
            match &session {
                Some(session) => {
                    board.held[found] =
                        Holding { holder: Hand::Session(session.clone()), since: cx.world().clock.wall(), starting: false, ..board.held[found].clone() }
                }
                None => drop(board.held.remove(found)),
            }
        }
        Ok(())
    })?;
    match (&answer, session) {
        (Answer::Done(_), None) => Err(refused(RefusalKind::Invalid, "the start answered no session".to_owned())),
        _ => Ok(answer),
    }
}

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches};

    use super::{BoardIn, ClaimIn, RailIn, SettleIn, StartIn};
    use crate::toolset;

    #[test]
    fn every_plan_tool_declares_the_input_it_decodes() {
        let inputs = [
            ("plan.start", input::<StartIn>()),
            ("plan.rail", input::<RailIn>()),
            ("plan.claim", input::<ClaimIn>()),
            ("plan.settle", input::<SettleIn>()),
            ("plan.board", input::<BoardIn>()),
        ];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }
}
