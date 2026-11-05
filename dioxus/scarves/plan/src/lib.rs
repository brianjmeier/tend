//! The plan rules a garden picks. When a cell's holder is done, its cell settles and the ticket's
//! next step starts, but only when that step's column is on Auto; otherwise the next step waits for
//! the person. On each tick, a project the person leads whose open tickets will not fit before its
//! due date gets one ask, withdrawn once it fits again; no other project is asked about (KI-18).
//! The rows it tells the plan mark a follow-up of a follow-up as one only the person starts
//! (R-408), and a small ticket with the batch it may join (R-453). A held ticket that closes is
//! carried to the ticket it was squashed into, its holder mailed once; one closed some other way
//! tells its holder once to stop (R-479). A holder resting with work outside a PR is woken once,
//! then the person is asked (R-450, `rested`). Follow-ups no longer start one by one: they gather
//! per project and build as one batch (R-488, `follow_ups`).
//!
//! It is the garden's one code scarf of rules, so it also lands the garden's PRs (`lander`); a
//! garden that picks no rules runs `no_rules`, the empty one (Brian, 2026-11-05: "1a").

mod follow_ups;
mod lander;
mod rested;

use std::collections::BTreeMap;
use std::sync::Arc;

use jiff::civil::Date;
use plan::{CellRef, Column, Settle};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::wire::{AskOption, Control, Question, TemplateId, Wait};
use tend_sdk::{
    Answer, Ask, AskId, Asker, At, BoxFuture, Brief, Cx, Event, EventKind, Hand, Outcome, Refusal, RefusalKind, Rule, RuleId, Scarf, ScarfId, SessionId,
    SettingDecl, SettingId, ToolId, WorkState,
};
use tickets::{Closing, Project, RowsQuery, TicketRow};

const TEAM: SettingId = SettingId::from_static("plan.team");

// shortcut: a flat pace, not the person's working hours (T1, which this scarf does not pick); pick hours.now when the pace needs the calendar.
const HOURS_PER_TICKET: i64 = 4;
const HOURS_PER_DAY: i64 = 8;

fn invalid(why: String) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why }
}

/// The cells `session` holds on the board: one, or a batch's.
fn held_by(board: &plan::Board, session: &Hand) -> Vec<(String, String)> {
    board.held.iter().filter(|held| held.holder == *session && !held.starting).map(|held| (held.ticket.clone(), held.step.clone())).collect()
}

/// The holder of cells is done: each settles, and each ticket's next step starts when its column
/// is on Auto, in the scarf that column names.
async fn advance(cx: &Cx, session: Hand) -> Outcome {
    let route: String = match cx.setting(&plan::route_id()) {
        Ok(route) => route,
        Err(refusal) => return Outcome::Failed(refusal),
    };
    let board = match plan::board(cx, &route).await {
        Ok(board) => board,
        Err(answer) => return Outcome::from(answer),
    };
    let (steps, columns): (Vec<String>, BTreeMap<String, Column>) = match (cx.setting(&plan::steps_id()), cx.setting(&plan::columns_id())) {
        (Ok(steps), Ok(columns)) => (steps, columns),
        (Err(refusal), _) | (_, Err(refusal)) => return Outcome::Failed(refusal),
    };
    for (ticket, step) in held_by(&board, &session) {
        let cell = CellRef { route: route.clone(), ticket: ticket.clone(), step: step.clone() };
        if let answer @ (Answer::Refused(_) | Answer::Queued(_)) = plan::settle(cx, &cell, Settle::Done).await {
            return Outcome::from(answer);
        }
        let Some(next) = steps.iter().skip_while(|each| **each != step).nth(1) else { continue };
        let Some(column) = columns.get(next).filter(|column| column.auto && !cx.is_code_only(&column.scarf)) else { continue };
        let brief = Brief::new(format!("Ticket {ticket} is through {step}. Take it through {next}."));
        if let answer @ (Answer::Refused(_) | Answer::Queued(_)) =
            plan::start(cx, &CellRef { route: route.clone(), ticket, step: next.clone() }, &column.scarf, &brief).await
        {
            return Outcome::from(answer);
        }
    }
    Outcome::Settled
}

/// A due date's open tickets need more hours than are left before it.
#[derive(Debug)]
struct AtRisk {
    project: Project,
    due: Date,
    open: Vec<TicketRow>,
}

fn at_risk(projects: Vec<Project>, rows: &[TicketRow], today: Date) -> Result<Vec<AtRisk>, Refusal> {
    let mut risks = Vec::new();
    for project in projects {
        let Some(due) = project.target_date.as_deref() else { continue };
        let due: Date = due.parse().map_err(|error| invalid(format!("{} is due {due}, which is not a date: {error}", project.name)))?;
        let open: Vec<TicketRow> = rows.iter().filter(|row| row.project.as_deref() == Some(project.name.as_str())).cloned().collect();
        let days_left = i64::from((due - today).get_days()) + 1;
        let needed = i64::try_from(open.len()).unwrap_or(i64::MAX).saturating_mul(HOURS_PER_TICKET);
        if days_left > 0 && needed > days_left.saturating_mul(HOURS_PER_DAY) {
            risks.push(AtRisk { project, due, open });
        }
    }
    Ok(risks)
}

/// The ask standing for a project's due date.
#[derive(Serialize, Deserialize)]
struct Asked {
    ask: AskId,
}

const ASKED: &str = "due:";

fn asked_key(project: &str, due: Date) -> String {
    format!("{ASKED}{project}:{due}")
}

fn due_ask(risk: &AtRisk, from: Asker, id: AskId, at: At) -> Ask {
    let name = &risk.project.name;
    let listed: Vec<String> = risk.open.iter().take(10).map(|row| format!("{} {}", row.identifier, row.title)).collect();
    let option = |label: &str, consequence: String| AskOption { label: label.to_owned(), consequence, lean: false, whole: None };
    Ask::choice(
        id,
        from,
        format!("{name} is due {} with {} open tickets. Open: {}.", risk.due, risk.open.len(), listed.join("; ")),
        vec![Question {
            question: format!("{name} will not make {} at this pace. How should it be reprioritized or simplified?", risk.due),
            options: vec![
                option("Cut scope", format!("Keep only the tickets that fit before {} and move the rest out of {name}.", risk.due)),
                option("Move the date", format!("Move {} later.", risk.due)),
                option("Prioritize it", format!("Put {name}'s open tickets ahead of other work until {}.", risk.due)),
            ],
        }],
        Wait::Assumption(format!("Work on {name} goes on as planned until you answer.")),
        at,
        at.checked_add(jiff::SignedDuration::from_hours(24)).unwrap_or(at),
    )
}

/// One ask per led project and due date at risk; an ask whose project fits again, or that the
/// person no longer leads, is withdrawn. The same read of the open tickets gathers follow-ups.
async fn due_dates(cx: &Cx, at: At) -> Result<(), Outcome> {
    let Some(from) = Asker::of(&cx.caller().who) else {
        return Err(Outcome::Failed(Refusal { kind: RefusalKind::Denied, why: "only a session or a code Tendy raises the due-date asks".to_owned() }));
    };
    let team: String = cx.setting(&TEAM).map_err(Outcome::Failed)?;
    let projects = tickets::led(cx).await.map_err(Outcome::from)?;
    let rows = tickets::rows(cx, RowsQuery { team }).await.map_err(Outcome::from)?;
    let route: String = cx.setting(&plan::route_id()).map_err(Outcome::Failed)?;
    plan::told(cx, &route, rows.iter().map(row_of).collect()).await.map_err(Outcome::from)?;
    let today = at.to_zoned(jiff::tz::TimeZone::UTC).date();
    let risks = at_risk(projects, &rows, today).map_err(Outcome::Failed)?;
    let wanted: Vec<String> = risks.iter().map(|risk| asked_key(&risk.project.id, risk.due)).collect();
    for key in cx.store().keys().into_iter().filter(|key| key.starts_with(ASKED) && !wanted.contains(key)) {
        if let Some(asked) = cx.store().get(&key).and_then(|kept| serde_json::from_value::<Asked>(kept).ok()) {
            let _ = cx.withdraw(&asked.ask, "the project's open work fits before its date now, or it is not one you lead".to_owned()).await;
        }
        let _ = cx.store().remove(&key);
    }
    for (risk, key) in risks.iter().zip(wanted) {
        if cx.store().get(&key).is_some() {
            continue;
        }
        let id = AskId::parse(format!("ask:{}", cx.world().ids.mint())).map_err(|error| Outcome::Failed(invalid(error.to_string())))?;
        if let Answer::Refused(refusal) = cx.ask(due_ask(risk, from.clone(), id.clone(), at)).await {
            return Err(Outcome::Failed(refusal));
        }
        let _ = cx.store().put(&key, json!(Asked { ask: id }));
    }
    follow_ups::gather(cx, &rows, at).await
}

/// What the plan is told of an open ticket.
fn row_of(row: &TicketRow) -> plan::Row {
    plan::Row {
        ticket: row.identifier.clone(),
        title: Some(row.title.clone()),
        pr: None,
        person_only: (row.generation >= 2).then(|| "a follow-up of a follow-up".to_owned()),
        batch: row.project.clone().filter(|_| row.is_small()),
    }
}

const TOLD: &str = "closed:";

fn session_of(hand: &Hand) -> Option<SessionId> {
    match hand {
        Hand::Session(session) => Some(session.clone()),
        _ => None,
    }
}

/// What `ticket`'s untold holders are mailed when it closed `how`, some other way than as a
/// duplicate, and who they are.
fn stopped(ticket: &str, how: &str, untold: &mut BTreeMap<String, Vec<SessionId>>) -> (String, Vec<SessionId>) {
    let body = format!("{ticket} was {how} while you held it, so your work on it has nowhere to land: stop, and say what you built.");
    (body, untold.remove(ticket).unwrap_or_default())
}

/// Where the store marks that `session` was told `ticket` closed.
fn told(ticket: &str, session: &SessionId) -> String {
    format!("{TOLD}{ticket}:{session}")
}

/// Each held ticket that closed: a duplicate's holders are carried to the ticket it went into, any
/// other's are told to stop, and each session hears of a ticket once, in words naming tickets
/// alone, never what a comment said. A ticket whose every holder was told is not read again.
async fn carry_closed(cx: &Cx) -> Result<(), Outcome> {
    let route: String = cx.setting(&plan::route_id()).map_err(Outcome::Failed)?;
    let board = plan::board(cx, &route).await.map_err(Outcome::from)?;
    let untold_by = |session: &SessionId, ticket: &str| cx.store().get(&told(ticket, session)).is_none();
    let mut untold: BTreeMap<String, Vec<SessionId>> = BTreeMap::new();
    for held in board.held.iter().filter(|held| !held.starting) {
        if let Some(session) = session_of(&held.holder).filter(|session| untold_by(session, &held.ticket)) {
            untold.entry(held.ticket.clone()).or_default().push(session);
        }
    }
    if untold.is_empty() {
        return Ok(());
    }
    for closed in tickets::closed(cx, untold.keys().cloned().collect()).await.map_err(Outcome::from)? {
        let ticket = &closed.ticket;
        let (body, sessions) = match &closed.closing {
            Closing::Duplicate { of } => {
                let moved = plan::carry(cx, &route, ticket, of).await.map_err(Outcome::from)?;
                let body = format!(
                    "{ticket} was squashed into {of}. Keep your branch and PR and carry on there: your work on {ticket} now counts on {of}, and a settle naming either lands on {of}."
                );
                (body, moved.carried.iter().chain(&moved.kept).filter_map(session_of).filter(|session| untold_by(session, ticket)).collect())
            }
            Closing::Done => stopped(ticket, "marked done", &mut untold),
            Closing::Canceled => stopped(ticket, "canceled", &mut untold),
            Closing::Gone => stopped(ticket, "deleted", &mut untold),
        };
        for session in sessions {
            let key = told(ticket, &session);
            if let Answer::Done(_) = cx.mail(session, body.clone()).await {
                let _ = cx.store().put(&key, json!(true));
            }
        }
    }
    Ok(())
}

/// A holder of cells that rested is read for work outside a PR; one done lets go of what was kept.
async fn rested_work(cx: &Cx, session: &SessionId, state: &WorkState) -> Outcome {
    let ran = match state {
        WorkState::Idle => {
            let route: String = match cx.setting(&plan::route_id()) {
                Ok(route) => route,
                Err(refusal) => return Outcome::Failed(refusal),
            };
            let board = match plan::board(cx, &route).await {
                Ok(board) => board,
                Err(answer) => return Outcome::from(answer),
            };
            match held_by(&board, &Hand::Session(session.clone())).is_empty() {
                true => Ok(()),
                false => rested::changed(cx, session, state).await,
            }
        }
        WorkState::Done { .. } => rested::changed(cx, session, state).await,
        _ => Ok(()),
    };
    ran.map_or_else(Outcome::Failed, |()| Outcome::Settled)
}

/// How a rule that ran to its end or stopped at `ran` settles: a call that waits (a write held while
/// automations are off) parks it, one refused fails it.
fn settled(ran: Result<(), Outcome>) -> Outcome {
    ran.err().unwrap_or(Outcome::Settled)
}

#[derive(Clone, Copy)]
enum Which {
    Advance,
    DueDates,
    CarryClosed,
    Rested,
}

struct PlanRule(Which);

impl Rule for PlanRule {
    fn id(&self) -> RuleId {
        RuleId::from_static(match self.0 {
            Which::Advance => "plan.advance-on-hand-off",
            Which::DueDates => "plan.due-date-ask",
            Which::CarryClosed => "plan.carry-closed",
            Which::Rested => "plan.rested-work",
        })
    }

    fn wakes_on(&self) -> &[EventKind] {
        match self.0 {
            Which::Advance => &[EventKind::SessionChanged],
            Which::DueDates | Which::CarryClosed => &[EventKind::Tick],
            Which::Rested => &[EventKind::SessionChanged, EventKind::Tick],
        }
    }

    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
        Box::pin(async move {
            match (self.0, event) {
                (Which::Advance, Event::SessionChanged { session, state: WorkState::Done { .. } }) => advance(cx, Hand::Session(session)).await,
                (Which::DueDates, Event::Tick { at }) => settled(due_dates(cx, at).await),
                (Which::CarryClosed, Event::Tick { .. }) => settled(carry_closed(cx).await),
                (Which::Rested, Event::SessionChanged { session, state }) => rested_work(cx, &session, &state).await,
                (Which::Rested, Event::Tick { .. }) => rested::reread(cx).await.map_or_else(Outcome::Failed, |()| Outcome::Settled),
                _ => Outcome::Settled,
            }
        })
    }
}

pub(crate) fn setting(id: SettingId, label: &str, default: Value, control: Control) -> SettingDecl {
    SettingDecl { id, label: label.to_owned(), default, control }
}

/// The scarf of a garden that picks no rules: a code Tendy that keeps the garden's board and does
/// nothing on its own.
pub fn no_rules() -> Scarf {
    Scarf {
        id: ScarfId::from_static("no-rules"),
        code_only: true,
        tools: Vec::new(),
        rules: Vec::new(),
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("code-tendy"),
        helpers: Vec::new(),
    }
}

/// The garden's rules: its plan, and landing its PRs.
pub fn scarf() -> Scarf {
    let (landing, landing_rules, bot_rounds) = lander::parts();
    let tools = [
        "plan.start",
        "plan.rail",
        "plan.claim",
        "plan.settle",
        "plan.board",
        "plan.rows",
        "plan.carry",
        "plan.batch",
        "tickets.rows",
        "tickets.led",
        "tickets.closed",
        "pr.find",
    ];
    Scarf {
        id: ScarfId::from_static("plan"),
        code_only: true,
        tools: tools.into_iter().map(|tool| ToolId::parse(tool).unwrap_or_else(|error| unreachable!("{error}"))).chain(landing).collect(),
        rules: [
            Arc::new(PlanRule(Which::Advance)) as Arc<dyn Rule>,
            Arc::new(PlanRule(Which::DueDates)),
            Arc::new(PlanRule(Which::CarryClosed)),
            Arc::new(PlanRule(Which::Rested)),
        ]
        .into_iter()
        .chain(landing_rules)
        .collect(),
        skills: Vec::new(),
        settings: vec![setting(TEAM, "The ticket team whose open tickets count toward due dates", json!(""), Control::Text), bot_rounds],
        secrets: Vec::new(),
        template: TemplateId::from_static("code-tendy"),
        helpers: Vec::new(),
    }
}
