//! Plan board tools: one holder per ticket × step, recorded in the same step as the start that
//! made it and released in the same transition as its settle; the per-column Auto rail; and the
//! grid a board draws. Each route (one plan board) keeps its holders and settles together, so a
//! board read touches only its own route.

mod ledger;

use std::collections::BTreeMap;
use std::sync::Arc;

pub use pr::PrRef;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tend_sdk::wire::{ActionId, Card, Chip, Face, GardenPlan, Grid, GridColumn, GridRow, Heading, Note, Press, PressGlyph, Prose, Setting};
use tend_sdk::{Answer, At, Brief, Control, Cx, Done, Hand, Refusal, RefusalKind, ScarfId, SettingDecl, SettingId, Tool, Toolset, ToolsetId, View, WorkState};
use tickets::TicketRow;

pub use ledger::{Board, Holding, Receipt, Row};

fn id<T: std::str::FromStr<Err = tend_sdk::wire::IdError>>(text: &str) -> T {
    text.parse().unwrap_or_else(|error| unreachable!("{error}"))
}

/// The setting naming, per column, whether it is on Auto, where a Tendy may start holders by
/// itself, and the scarf its work starts in.
pub fn columns_id() -> SettingId {
    id("plan.columns")
}

/// The setting naming the plan's steps, in order.
pub fn steps_id() -> SettingId {
    id("plan.steps")
}

/// The setting naming the board a garden's plan rules work.
pub fn route_id() -> SettingId {
    id("plan.route")
}

/// The steps a new plan runs, and the scarf each starts: every one off Auto until the person turns it on.
const STEPS: [(&str, &str); 6] =
    [("Spec", "spec-writer"), ("Spec review", "reviewer"), ("Build", "builder"), ("Self-review", "reviewer"), ("Review", "reviewer"), ("Land", "lander")];

/// One column as the person set it: its Auto switch and, beside it, the scarf its work starts in,
/// and how many small tickets of one project one holder there takes as a batch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Column {
    pub auto: bool,
    pub scarf: ScarfId,
    /// Up to this many small tickets of one project go to one holder, one commit each and one PR
    /// for them all; 0 or 1 starts a holder per ticket (R-453).
    #[serde(default)]
    pub batch: usize,
}

/// The small tickets one Build holder takes at once in a new plan.
const BATCH: usize = 5;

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
    let default_columns: BTreeMap<&str, Column> =
        STEPS.into_iter().map(|(step, scarf)| (step, Column { auto: false, scarf: id(scarf), batch: if step == "Build" { BATCH } else { 0 } })).collect();
    let settings = vec![
        SettingDecl {
            id: columns_id(),
            label: "Plan columns: Auto and the scarf each starts".to_owned(),
            default: json!(default_columns),
            control: Control::Json,
        },
        SettingDecl { id: steps_id(), label: "The plan's steps, in order".to_owned(), default: json!(STEPS.map(|(step, _)| step)), control: Control::Json },
        SettingDecl { id: route_id(), label: "The plan board this garden's rules work".to_owned(), default: json!("plan"), control: Control::Text },
    ];
    let tools: Vec<Arc<dyn Tool>> =
        ["plan.start", "plan.rail", "plan.claim", "plan.settle", "plan.board", "plan.rows", "plan.draft", "plan.carry", "plan.batch"]
            .into_iter()
            .map(|name| Arc::new(ledger::Plan(id(name))) as Arc<dyn Tool>)
            .collect();
    Toolset { id: ToolsetId::from_static("plan"), tools, settings, secrets: Vec::new() }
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

/// Starts one holder at `step` for every ticket in `tickets`, in the scarf that column names, Auto
/// or not. Only the plan's own rules, the person or Tend start a batch; one naming a ticket already
/// held at `step` starts nothing.
pub async fn batch(cx: &Cx, route: &str, step: &str, tickets: &[String], brief: &Brief) -> Answer {
    cx.call(&id("plan.batch"), json!({ "route": route, "step": step, "tickets": tickets, "brief": brief.text })).await
}

/// Whether `column` is on Auto.
pub async fn rail(cx: &Cx, column: &str) -> Result<bool, Answer> {
    decode(cx.call(&id("plan.rail"), json!({ "column": column })).await.into_done()?, "auto")
}

/// Tells `route`'s board of `rows`: new ones join it, and one it holds takes what is said of it.
pub async fn told(cx: &Cx, route: &str, rows: Vec<Row>) -> Result<(), Answer> {
    cx.call(&id("plan.rows"), json!({ "route": route, "rows": rows })).await.into_done().map(drop)
}

/// What carrying a closed ticket's work moved: the sessions now on the ticket it went into, and those
/// left where they were because that ticket's cell was held already.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Carried {
    pub carried: Vec<Hand>,
    pub kept: Vec<Hand>,
}

/// Carries `from`'s holders on `route` to `to`, the ticket its work went into; a settle naming
/// `from` lands on `to` from then on.
pub async fn carry(cx: &Cx, route: &str, from: &str, to: &str) -> Result<Carried, Answer> {
    let done = cx.call(&id("plan.carry"), json!({ "route": route, "from": from, "to": to })).await.into_done()?;
    serde_json::from_value(json!(done.fields()))
        .map_err(|error| Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: format!("the plan answered no carry: {error}") }))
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

/// Forgets what is kept of the garden `cx` reads for: its plan goes with it.
pub fn forget(cx: &Cx) -> Result<(), Refusal> {
    ledger::forget(cx)
}

/// What the garden `cx` reads for shows of its plan, from what is kept of it alone: its grid, or with
/// no rows yet, the way to draft them.
pub fn view(cx: &Cx) -> Result<GardenPlan, Refusal> {
    let route: String = cx.setting(&route_id())?;
    let steps: Vec<String> = cx.setting(&steps_id())?;
    Ok(drawn(cx, &ledger::read(cx, &route), &route, &steps, &cx.setting(&columns_id())?))
}

/// `board` as a garden shows it.
///
/// A step whose scarf only code wears, as Land's Lander, is one its code Tendy claims, so it draws no
/// Start to press.
pub fn drawn(cx: &Cx, board: &Board, route: &str, steps: &[String], columns: &BTreeMap<String, Column>) -> GardenPlan {
    let rows = board.every_row();
    let corner = "Ticket".to_owned();
    if rows.is_empty() {
        return GardenPlan { corner, view: empty(steps, columns), finished: Vec::new() };
    }
    let titled: Vec<TicketRow> = rows
        .iter()
        .map(|row| TicketRow { identifier: row.ticket.clone(), title: row.title.clone().unwrap_or_else(|| row.ticket.clone()), ..TicketRow::default() })
        .collect();
    let mut drawn = grid(board, columns, &titled, steps);
    for column in &mut drawn.columns {
        column.beside.retain(|view| matches!(view, View::Setting(_)));
    }
    for (row, kept) in drawn.rows.iter_mut().zip(&rows) {
        row.beside = vec![prose(&match &kept.pr {
            Some(pr) => format!("{} · PR #{}", kept.ticket, pr.number),
            None => kept.ticket.clone(),
        })];
        if let (Some(what), Some(first)) = (&kept.person_only, steps.first()) {
            row.beside.push(prose(&format!("{}: waits for your {first}", sentence(what))));
        }
        row.menu = kept.pr.iter().flat_map(auto_merge).collect();
        if let Some(at) = next_free(&row.cells)
            && let Some(step) = steps.get(at)
            && let Some(column) = columns.get(step).filter(|column| !column.auto && !cx.is_code_only(&column.scarf))
            && ledger::is_ticket(&kept.ticket)
        {
            row.cells[at] = start_press(route, &kept.ticket, step, &column.scarf);
        }
    }
    let finished = drawn.rows.iter().map(|row| matches!(row.cells.last(), Some(View::Chip(Chip { state: WorkState::Done { .. } })))).collect();
    GardenPlan { corner, view: View::Grid(drawn), finished }
}

fn press(label: &str, action: &str, input: serde_json::Value, glyph: PressGlyph) -> Press {
    Press { label: label.to_owned(), action: id::<ActionId>(action), input, glyph: Some(glyph) }
}

fn auto_merge(pr: &PrRef) -> [Press; 2] {
    let of = |on| json!({ "pr": { "repo": pr.repo, "number": pr.number }, "on": on });
    let label = |word| format!("Auto merge {word} {}#{}", pr.repo, pr.number);
    [press(&label("on"), "pr.auto_merge", of(true), PressGlyph::On), press(&label("off"), "pr.auto_merge", of(false), PressGlyph::Off)]
}

fn start_press(route: &str, ticket: &str, step: &str, scarf: &ScarfId) -> View {
    let cell = CellRef { route: route.to_owned(), ticket: ticket.to_owned(), step: step.to_owned() };
    let brief = format!("Ticket {ticket} is at {step}. Take it through {step}.");
    View::Press(press("Start", "plan.start", json!({ "cell": cell, "scarf": scarf, "brief": brief }), PressGlyph::Play))
}

/// Where a row is ready for its next step: the first cell not done, when nothing is on it yet.
fn next_free(cells: &[View]) -> Option<usize> {
    let at = cells.iter().position(|cell| !matches!(cell, View::Chip(Chip { state: WorkState::Done { .. } })))?;
    matches!(cells.get(at)?, View::Chip(Chip { state: WorkState::Idle })).then_some(at)
}

/// `words` opening a sentence.
fn sentence(words: &str) -> String {
    let mut letters = words.chars();
    letters.next().map_or_else(String::new, |first| first.to_uppercase().chain(letters).collect())
}

/// A scarf's id as words: `spec-writer` is a Spec writer.
fn named(scarf: &ScarfId) -> String {
    sentence(&scarf.as_str().replace('-', " "))
}

fn empty(steps: &[String], columns: &BTreeMap<String, Column>) -> View {
    let first = steps.first().and_then(|step| columns.get(step)).map(|column| column.scarf.clone());
    let mut items = vec![View::Heading(Heading { text: "No tickets in this plan".to_owned(), level: 4 })];
    if let Some(scarf) = first {
        let name = named(&scarf);
        items.push(prose(&format!("Ask a {name} to draft them.")));
        items.push(View::Press(press(&format!("Start a {name}"), "plan.draft", json!({}), PressGlyph::Play)));
    }
    View::Card(Card { items })
}

fn decode<T: serde::de::DeserializeOwned>(done: Done, field: &str) -> Result<T, Answer> {
    serde_json::from_value(done.fields().get(field).cloned().unwrap_or_default())
        .map_err(|error| Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: format!("the plan answered no {field}: {error}") }))
}
