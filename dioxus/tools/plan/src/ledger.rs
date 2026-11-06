//! The plan ledger: per route, who holds which cell and every settle, kept as one store value so a
//! claim, a start's record and a settle's release are each one update.

use std::collections::BTreeMap;

use futures::FutureExt;
use pr::PrRef;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::wire::NoteKind;
use tend_sdk::{
    Answer, At, BoxFuture, Brief, Condition, Cx, Done, GardenId, GardensCall, Hand, Refusal, RefusalKind, ScarfId, Schema, SessionId, Tool, ToolId, Waits,
};

use crate::{CellRef, Column, Held, Settle, columns_id, route_id, steps_id};

/// The scarf whose code Tendy runs the plan's rules, and so may carry a ticket's work.
const PLAN_SCARF: &str = "plan";

/// One route's board: who holds what, and how each cell settled, oldest first.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    pub held: Vec<Holding>,
    pub settled: Vec<Receipt>,
    /// The rows it shows, first seen first.
    #[serde(default)]
    pub rows: Vec<Row>,
    /// Each ticket whose work was carried to another, by the ticket it went into (R-479).
    #[serde(default)]
    pub carried: BTreeMap<String, String>,
}

/// A row of the plan as its rules told it: what it is called, the PR it became, why only the
/// person starts its first step, and the batch a small ticket may join.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Row {
    pub ticket: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pr: Option<PrRef>,
    /// What the ticket is that only the person starts its first step (`a follow-up of a follow-up`,
    /// R-408).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub person_only: Option<String>,
    /// For a small ticket, the batch it may join: its project's name, empty for none (R-453).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batch: Option<String>,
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
    /// Adds `row`, or gives the one it names what it says.
    fn told(&mut self, row: Row) {
        match self.rows.iter_mut().find(|kept| kept.ticket == row.ticket) {
            Some(kept) => {
                kept.title = row.title.or(kept.title.take());
                kept.pr = row.pr.or(kept.pr.take());
                kept.person_only = row.person_only.or(kept.person_only.take());
                kept.batch = row.batch.or(kept.batch.take());
            }
            None => self.rows.push(row),
        }
    }

    /// Every row: those told, then any ticket only its cells name.
    pub(crate) fn every_row(&self) -> Vec<Row> {
        let mut rows = self.rows.clone();
        let cells = self.held.iter().map(|held| &held.ticket).chain(self.settled.iter().map(|receipt| &receipt.ticket));
        for ticket in cells {
            if !rows.iter().any(|row| row.ticket == *ticket) {
                rows.push(Row { ticket: ticket.clone(), ..Row::default() });
            }
        }
        rows
    }

    fn position(&self, ticket: &str, step: &str) -> Option<usize> {
        self.held.iter().position(|held| held.ticket == ticket && held.step == step)
    }

    pub(crate) fn holding(&self, ticket: &str, step: &str) -> Option<&Holding> {
        self.position(ticket, step).map(|found| &self.held[found])
    }

    pub(crate) fn row(&self, ticket: &str) -> Option<&Row> {
        self.rows.iter().find(|row| row.ticket == ticket)
    }

    /// The ticket `ticket`'s work went into, following each carry; itself when none carried it.
    fn carried_to<'a>(&'a self, ticket: &'a str) -> &'a str {
        let mut at = ticket;
        for _ in 0..=self.carried.len() {
            match self.carried.get(at) {
                Some(to) => at = to,
                None => break,
            }
        }
        at
    }

    /// The session holding a batch at `step` that a small ticket of `batch` may join: one holding
    /// fewer than `most` of that batch's tickets there, none of them with a PR yet.
    fn batch_holder(&self, step: &str, batch: &str, most: usize) -> Option<(SessionId, Vec<String>)> {
        let mut holders: Vec<(SessionId, Vec<String>, bool)> = Vec::new();
        let batched = self.held.iter().filter(|held| held.step == step && !held.starting).filter_map(|held| match (&held.holder, self.row(&held.ticket)) {
            (Hand::Session(session), Some(row)) if row.batch.as_deref() == Some(batch) => Some((session, &held.ticket, row.pr.is_some())),
            _ => None,
        });
        for (session, ticket, has_pr) in batched {
            match holders.iter_mut().find(|(each, ..)| each == session) {
                Some((_, tickets, any_pr)) => {
                    tickets.push(ticket.clone());
                    *any_pr |= has_pr;
                }
                None => holders.push((session.clone(), vec![ticket.clone()], has_pr)),
            }
        }
        holders.into_iter().find(|(_, tickets, any_pr)| tickets.len() < most && !any_pr).map(|(session, tickets, _)| (session, tickets))
    }

    /// How many times the cell's holders gave it back; parks never count (KI-15).
    pub fn give_ups(&self, ticket: &str, step: &str) -> usize {
        self.settled.iter().filter(|receipt| receipt.ticket == ticket && receipt.step == step && matches!(receipt.settle, Settle::GaveBack { .. })).count()
    }
}

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

/// The garden whose plan the caller works: the one it works in, so a helper standing in its
/// planter's own garden works its planter's garden's plan, and no caller another garden's. Its
/// settings come from the same garden: a session's own garden keeps none, so a helper's reads
/// climb past it to this one first.
fn garden(cx: &Cx) -> GardenId {
    cx.garden_worked()
}

/// A route is its garden's: gardens that leave the route's setting alone keep apart boards.
fn key(cx: &Cx, route: &str) -> String {
    format!("route:{}/{route}", garden(cx))
}

pub(crate) fn read(cx: &Cx, route: &str) -> Board {
    cx.store().get(&key(cx, route)).and_then(|kept| serde_json::from_value(kept).ok()).unwrap_or_default()
}

/// Runs `f` on `route`'s board with no other write between its read and its write, keeping the
/// board `f` leaves only when it answers `Ok`.
fn change<T>(cx: &Cx, route: &str, f: impl FnOnce(&mut Board) -> Result<T, Answer>) -> Result<T, Answer> {
    let mut f = Some(f);
    let mut out = None;
    let stored = cx.store().update(&key(cx, route), &mut |slot| {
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

/// Removes every board of the garden `cx` reads for.
pub(crate) fn forget(cx: &Cx) -> Result<(), Refusal> {
    let mine = format!("route:{}/", cx.caller().garden);
    for key in cx.store().keys().into_iter().filter(|key| key.starts_with(&mine)) {
        cx.store().remove(&key).map_err(|_| Refusal { kind: RefusalKind::Gone, why: "the plan call was cancelled".to_owned() })?;
    }
    Ok(())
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
    Rows(RowsIn),
    Draft(DraftIn),
    Carry(CarryIn),
    Batch(BatchIn),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct BatchIn {
    route: String,
    step: String,
    tickets: Vec<String>,
    brief: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct CarryIn {
    route: String,
    from: String,
    to: String,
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

#[derive(Deserialize)]
struct RowsIn {
    route: String,
    rows: Vec<Row>,
}

#[derive(Deserialize)]
struct DraftIn {}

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
            "plan.rows" => {
                let pr = json!({ "type": "object", "properties": { "repo": text(), "number": { "type": "integer" } }, "required": ["repo", "number"] });
                let row = json!({ "type": "object", "properties": { "ticket": text(), "title": text(), "pr": pr }, "required": ["ticket"] });
                (
                    "Add rows to a plan board, or give one its title or the PR it became; what a row leaves out stays as it was.",
                    json!({ "route": text(), "rows": { "type": "array", "items": row } }),
                )
            }
            "plan.draft" => ("Start the first step's scarf to draft this garden's plan.", json!({})),
            "plan.carry" => (
                "Carry a closed ticket's holders to the ticket it went into; a settle naming either lands there.",
                json!({ "route": text(), "from": text(), "to": text() }),
            ),
            "plan.batch" => (
                "Start one holder for several tickets at a step, in that column's scarf; only the plan's rules, the person or Tend start one.",
                json!({ "route": text(), "step": text(), "tickets": { "type": "array", "items": text() }, "brief": text() }),
            ),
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
                Op::Rows(RowsIn { route, rows }) if rows.iter().any(|row| !fits(row)) => {
                    Err(refused(RefusalKind::Invalid, format!("{route} takes a ticket of letters, digits and -._ and a PR in owner/name form")))
                }
                Op::Rows(RowsIn { route, rows }) => change(cx, &route, |board| {
                    let told = rows.len();
                    rows.into_iter().for_each(|row| board.told(row));
                    Ok(Answer::Done(Done::new("rows", told)))
                }),
                Op::Draft(DraftIn {}) => draft(cx).await,
                Op::Carry(CarryIn { from, to, .. }) if !is_ticket(&from) || !is_ticket(&to) || from == to => {
                    Err(refused(RefusalKind::Invalid, "a carry takes two tickets of letters, digits and -._".to_owned()))
                }
                Op::Carry(CarryIn { route, from, to }) => carry(cx, &route, &from, &to),
                Op::Batch(BatchIn { tickets, .. }) if tickets.is_empty() || !tickets.iter().all(|ticket| is_ticket(ticket)) => {
                    Err(refused(RefusalKind::Invalid, "a batch takes one or more tickets of letters, digits and -._".to_owned()))
                }
                Op::Batch(BatchIn { route, step, tickets, brief }) => batch(cx, &route, &step, &tickets, Brief::new(brief)).await,
            };
            let answer = answer.unwrap_or_else(|refusal| refusal);
            noted(cx, answer).await
        }
        .boxed()
    }
}

/// Whether `ticket` is a plain identifier. A row comes from an agent, and its ticket goes into another
/// agent's brief when the person presses Start.
pub(crate) fn is_ticket(ticket: &str) -> bool {
    !ticket.is_empty() && ticket.len() <= 64 && ticket.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"-._".contains(&byte))
}

/// Whether `repo` is `owner/name`.
fn is_repo(repo: &str) -> bool {
    repo.len() <= 200 && repo.split_once('/').is_some_and(|(owner, name)| [owner, name].iter().all(|part| is_ticket(part)))
}

fn fits(row: &Row) -> bool {
    let short = |text: &Option<String>| text.as_ref().is_none_or(|text| text.chars().count() <= 200);
    is_ticket(&row.ticket) && row.pr.as_ref().is_none_or(|pr| is_repo(&pr.repo)) && short(&row.title) && short(&row.person_only) && short(&row.batch)
}

/// A cell refused to someone goes on the garden's board too, for the person to see.
async fn noted(cx: &Cx, answer: Answer) -> Answer {
    if let Answer::Refused(Refusal { kind: RefusalKind::Denied, why }) = &answer
        && matches!(cx.caller().who, Hand::Session(_) | Hand::Tendy(_))
    {
        let call = GardensCall::Note { garden: garden(cx), kind: NoteKind::RefusedBy("the plan".to_owned()), text: why.clone() };
        let _ = cx.gardens(call).await;
    }
    answer
}

/// The person's press on an empty plan: the scarf the first step names starts on drafting its rows.
async fn draft(cx: &Cx) -> Result<Answer, Answer> {
    if cx.caller().who != Hand::Person {
        return Err(refused(RefusalKind::Denied, "only the person starts a plan's draft".to_owned()));
    }
    let steps: Vec<String> = cx.setting(&steps_id()).map_err(Answer::Refused)?;
    let columns = cx.setting::<BTreeMap<String, Column>>(&columns_id()).map_err(Answer::Refused)?;
    let Some(column) = steps.first().and_then(|step| columns.get(step)) else {
        return Err(refused(RefusalKind::Invalid, "this plan's first step names no scarf to start".to_owned()));
    };
    let route: String = cx.setting(&route_id()).map_err(Answer::Refused)?;
    let brief = Brief::new(format!("Draft the tickets for this garden's plan, then add each with plan.rows on the route {route}."));
    Ok(cx.start_in(garden(cx), &column.scarf, brief).await)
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
    let settled = change(cx, &cell.route, |board| {
        let ticket = match board.position(&cell.ticket, &cell.step) {
            Some(_) => cell.ticket.clone(),
            None => board.carried_to(&cell.ticket).to_owned(),
        };
        let at_cell = CellRef { ticket, ..cell.clone() };
        let Some(found) = board.position(&at_cell.ticket, &at_cell.step) else {
            return Err(refused(RefusalKind::Invalid, format!("nobody holds {}", name(cell))));
        };
        let holder = &board.held[found].holder;
        if !matches!(who, Hand::Person | Hand::Tend) && &who != holder {
            return Err(refused(
                RefusalKind::Denied,
                format!("{} is held by {}; only its holder, the person or Tend settles it", name(&at_cell), whose(holder)),
            ));
        }
        board.held.remove(found);
        board.settled.push(Receipt { ticket: at_cell.ticket.clone(), step: at_cell.step.clone(), settle, by: who.clone(), at });
        Ok(at_cell)
    })?;
    Ok(Answer::Done(Done::new("settled", name(&settled))))
}

/// Whether the caller is the plan's own rules, the person or Tend.
fn plans_rules_or_above(cx: &Cx) -> bool {
    let plans_own = matches!(cx.caller().who, Hand::Tendy(_)) && cx.caller().scarf.as_str() == PLAN_SCARF;
    matches!(cx.caller().who, Hand::Person | Hand::Tend) || plans_own
}

/// Carries every holder of `from` to `to`, where `to`'s cell at that step is free, and records the
/// carry so a settle naming `from` lands on `to`. Only code, the person or Tend carries; answers the
/// sessions carried and those whose cell on `to` was held already.
fn carry(cx: &Cx, route: &str, from: &str, to: &str) -> Result<Answer, Answer> {
    if !plans_rules_or_above(cx) {
        return Err(refused(RefusalKind::Denied, "only the plan's rules, the person or Tend carry a ticket's work".to_owned()));
    }
    let (carried, kept) = change(cx, route, |board| {
        let (mut carried, mut kept) = (Vec::new(), Vec::new());
        let from_cells: Vec<usize> = (0..board.held.len()).filter(|&at| board.held[at].ticket == from).collect();
        for at in from_cells {
            let free = board.holding(to, &board.held[at].step).is_none();
            let holder = board.held[at].holder.clone();
            match free {
                true => {
                    board.held[at].ticket = to.to_owned();
                    carried.push(holder);
                }
                false => kept.push(holder),
            }
        }
        board.carried.insert(from.to_owned(), to.to_owned());
        board.told(Row { ticket: to.to_owned(), ..Row::default() });
        Ok((carried, kept))
    })?;
    Ok(Answer::Done(Done::new("carried", json!(carried)).with("kept", json!(kept))))
}

/// Refuses `ticket` at the plan's first step when it is not on the plan, or is one only the person
/// starts there.
fn first_step(cx: &Cx, ticket: &str, step: &str) -> Result<(), Answer> {
    let first: Option<String> = cx.setting::<Vec<String>>(&steps_id()).map_err(Answer::Refused)?.into_iter().next();
    if first.as_deref() != Some(step) {
        return Ok(());
    }
    let plans: String = cx.setting(&route_id()).map_err(Answer::Refused)?;
    let board = read(cx, &plans);
    let what = match board.row(ticket) {
        None => Some("not on the plan"),
        Some(row) => row.person_only.as_deref(),
    };
    match what {
        Some(what) => Err(refused(RefusalKind::Denied, format!("{ticket} is {what}: only the person starts its {step}"))),
        None => Ok(()),
    }
}

/// Whether the caller may start `scarf` in `cell`'s column: the person any scarf anywhere, anyone
/// else only the scarf an Auto column names, and never the first step of a row only the person
/// starts.
fn may_start(cx: &Cx, cell: &CellRef, scarf: &ScarfId) -> Result<(), Answer> {
    if cx.caller().who == Hand::Person {
        return Ok(());
    }
    first_step(cx, &cell.ticket, &cell.step)?;
    match column_of(cx, &cell.step)? {
        Some(set) if set.auto && &set.scarf == scarf => Ok(()),
        Some(set) if set.auto => {
            Err(refused(RefusalKind::Denied, format!("the {} column starts {}; only the person starts another scarf there", cell.step, set.scarf)))
        }
        _ => Err(refused(RefusalKind::Denied, format!("the {} column is not on Auto; only the person starts work there", cell.step))),
    }
}

/// What a start found on its cell.
enum Found {
    Held(Holding),
    /// The small ticket joined the batch `SessionId` holds, now these tickets.
    Joined(SessionId, Vec<String>),
    /// The cell was free and is held as starting; `batched` when its holder starts a batch.
    Free {
        batched: bool,
    },
}

/// Adopts the cell's recorded holder, or holds the cell as starting in the same update that found it
/// free, so a second start side by side finds it held and never spawns. The started session replaces
/// the starting holder with no await between the spawn's answer and the record, so a pass cancelled
/// after the spawn still leaves it recorded; a start that did not spawn frees the cell again.
async fn start(cx: &Cx, cell: &CellRef, scarf: &ScarfId, brief: Brief) -> Result<Answer, Answer> {
    let who = cx.caller().who.clone();
    let now = cx.world().clock.wall();
    let allowed = may_start(cx, cell, scarf);
    let most = column_of(cx, &cell.step)?.map_or(0, |column| column.batch);
    let found = change(cx, &cell.route, |board| match board.holding(&cell.ticket, &cell.step) {
        Some(held) => Ok(Found::Held(held.clone())),
        None => allowed.map(|()| {
            let batch = board.row(&cell.ticket).and_then(|row| row.batch.clone()).filter(|_| most > 1);
            let joined = batch.as_ref().and_then(|batch| board.batch_holder(&cell.step, batch, most));
            let holder = joined.as_ref().map_or_else(|| who.clone(), |(session, _)| Hand::Session(session.clone()));
            board.held.push(Holding { ticket: cell.ticket.clone(), step: cell.step.clone(), holder, since: now, starting: joined.is_none() });
            match joined {
                Some((session, mut tickets)) => {
                    tickets.push(cell.ticket.clone());
                    Found::Joined(session, tickets)
                }
                None => Found::Free { batched: batch.is_some() },
            }
        }),
    })?;
    let batched = match found {
        Found::Held(held) if held.starting => {
            return Ok(Answer::Queued(Condition { waits_for: format!("the start already under way on {}", name(cell)), on: Waits::Authored }));
        }
        Found::Held(held) => return Ok(Answer::Done(Done::new("adopted", whose(&held.holder)))),
        Found::Joined(session, tickets) => {
            let body = format!(
                "{} joins your batch at {}: take it after the work in hand, with one commit for it, and name every ticket of the batch in its one PR: {}.\n\n{}",
                cell.ticket,
                cell.step,
                tickets.join(", "),
                brief.text
            );
            if let refusal @ (Answer::Refused(_) | Answer::Queued(_)) = cx.mail(session.clone(), body).await {
                let mine = Hand::Session(session);
                change(cx, &cell.route, |board| {
                    board.held.retain(|held| !(held.ticket == cell.ticket && held.step == cell.step && held.holder == mine));
                    Ok(())
                })?;
                return Ok(refusal);
            }
            return Ok(Answer::Done(Done::new("joined", session.as_str())));
        }
        Found::Free { batched } => batched,
    };
    let brief = match batched {
        true => Brief::new(format!(
            "{}\n\nOther small tickets of this project may join you as a batch: take each in turn, one commit per ticket, and open one PR naming them all.",
            brief.text
        )),
        false => brief,
    };
    let answer = cx.start_in(garden(cx), scarf, brief).await;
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

/// Holds every ticket's cell at `step` as starting in the update that found them all free, starts
/// one holder in the column's scarf, and puts that session on each, as `start` does for one; a
/// start that did not spawn frees them again.
async fn batch(cx: &Cx, route: &str, step: &str, tickets: &[String], brief: Brief) -> Result<Answer, Answer> {
    if !plans_rules_or_above(cx) {
        return Err(refused(RefusalKind::Denied, "only the plan's rules, the person or Tend start a batch".to_owned()));
    }
    let steps: Vec<String> = cx.setting(&steps_id()).map_err(Answer::Refused)?;
    if !steps.iter().any(|each| each == step) {
        return Err(refused(RefusalKind::Invalid, format!("the plan has no {step} step: it runs {}", steps.join(", "))));
    }
    let Some(column) = column_of(cx, step)? else {
        return Err(refused(RefusalKind::Invalid, format!("the {step} column names no scarf to start")));
    };
    let most = column.batch.max(1);
    if tickets.len() > most {
        return Err(refused(
            RefusalKind::Invalid,
            format!("the {step} column takes at most {most} tickets to one holder, and the batch names {}", tickets.len()),
        ));
    }
    if cx.caller().who != Hand::Person {
        for ticket in tickets {
            first_step(cx, ticket, step)?;
        }
    }
    let who = cx.caller().who.clone();
    let now = cx.world().clock.wall();
    let ours = |held: &Holding| held.step == step && held.starting && held.holder == who && tickets.contains(&held.ticket);
    change(cx, route, |board| {
        let taken: Vec<&str> = tickets.iter().filter(|ticket| board.holding(ticket, step).is_some()).map(String::as_str).collect();
        if !taken.is_empty() {
            return Err(refused(RefusalKind::Invalid, format!("{} held at {step} already, so the batch starts nothing", taken.join(", "))));
        }
        for ticket in tickets {
            board.held.push(Holding { ticket: ticket.clone(), step: step.to_owned(), holder: who.clone(), since: now, starting: true });
        }
        Ok(())
    })?;
    let answer = cx.start_in(garden(cx), &column.scarf, brief).await;
    let session = answer.clone().into_done().ok().and_then(|done| done.fields().get("started")?.as_str()?.parse::<SessionId>().ok());
    change(cx, route, |board| {
        match &session {
            Some(session) => {
                let since = cx.world().clock.wall();
                for held in board.held.iter_mut().filter(|held| ours(held)) {
                    *held = Holding { holder: Hand::Session(session.clone()), since, starting: false, ..held.clone() };
                }
            }
            None => board.held.retain(|held| !ours(held)),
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

    use super::{BatchIn, BoardIn, CarryIn, ClaimIn, DraftIn, RailIn, RowsIn, SettleIn, StartIn};
    use crate::toolset;

    #[test]
    fn every_plan_tool_declares_the_input_it_decodes() {
        let inputs = [
            ("plan.start", input::<StartIn>()),
            ("plan.rail", input::<RailIn>()),
            ("plan.claim", input::<ClaimIn>()),
            ("plan.settle", input::<SettleIn>()),
            ("plan.board", input::<BoardIn>()),
            ("plan.rows", input::<RowsIn>()),
            ("plan.draft", input::<DraftIn>()),
            ("plan.carry", input::<CarryIn>()),
            ("plan.batch", input::<BatchIn>()),
        ];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }
}
