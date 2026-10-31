//! The plan rules a garden picks. When a cell's holder is done, its cell settles and the ticket's
//! next step starts, but only when that step's column is on Auto; otherwise the next step waits for
//! the person. On each tick, a project the person leads whose open tickets will not fit before its
//! due date gets one ask, withdrawn once it fits again; no other project is asked about (KI-18).

use std::collections::BTreeMap;
use std::sync::Arc;

use jiff::civil::Date;
use plan::{CellRef, Column, Settle};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::wire::{AskOption, Control, Question, TemplateId, Wait};
use tend_sdk::{
    Answer, Ask, AskId, Asker, At, BoxFuture, Brief, Cx, Event, EventKind, Hand, Outcome, Refusal, RefusalKind, Rule, RuleId, Scarf, ScarfId, SettingDecl,
    SettingId, ToolId, WorkState,
};
use tickets::{Project, RowsQuery, TicketRow};

const ROUTE: SettingId = SettingId::from_static("plan.route");
const STEPS: SettingId = SettingId::from_static("plan.steps");
const TEAM: SettingId = SettingId::from_static("plan.team");

// shortcut: a flat pace, not the person's working hours (T1, which this scarf does not pick); pick hours.now when the pace needs the calendar.
const HOURS_PER_TICKET: i64 = 4;
const HOURS_PER_DAY: i64 = 8;

fn invalid(why: String) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why }
}

/// The cell `session` holds on the board, if any.
fn held_by(board: &plan::Board, session: &Hand) -> Option<(String, String)> {
    board.held.iter().find(|held| held.holder == *session && !held.starting).map(|held| (held.ticket.clone(), held.step.clone()))
}

/// The holder of a cell is done: its cell settles, and the ticket's next step starts when its
/// column is on Auto, in the scarf that column names.
async fn advance(cx: &Cx, session: Hand) -> Outcome {
    let route: String = match cx.setting(&ROUTE) {
        Ok(route) => route,
        Err(refusal) => return Outcome::Failed(refusal),
    };
    let board = match plan::board(cx, &route).await {
        Ok(board) => board,
        Err(answer) => return Outcome::from(answer),
    };
    let Some((ticket, step)) = held_by(&board, &session) else { return Outcome::Settled };
    let cell = CellRef { route: route.clone(), ticket: ticket.clone(), step: step.clone() };
    if let answer @ (Answer::Refused(_) | Answer::Queued(_)) = plan::settle(cx, &cell, Settle::Done).await {
        return Outcome::from(answer);
    }
    let (steps, columns): (Vec<String>, BTreeMap<String, Column>) = match (cx.setting(&STEPS), cx.setting(&plan::columns_id())) {
        (Ok(steps), Ok(columns)) => (steps, columns),
        (Err(refusal), _) | (_, Err(refusal)) => return Outcome::Failed(refusal),
    };
    let Some(next) = steps.iter().skip_while(|each| **each != step).nth(1) else { return Outcome::Settled };
    let Some(column) = columns.get(next).filter(|column| column.auto) else { return Outcome::Settled };
    let brief = Brief::new(format!("Ticket {ticket} is through {step}. Take it through {next}."));
    Outcome::from(plan::start(cx, &CellRef { route, ticket, step: next.clone() }, &column.scarf, &brief).await)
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
    Ask {
        id,
        from,
        context: format!("{name} is due {} with {} open tickets. Open: {}.", risk.due, risk.open.len(), listed.join("; ")),
        questions: vec![Question {
            question: format!("{name} will not make {} at this pace. How should it be reprioritized or simplified?", risk.due),
            options: vec![
                option("Cut scope", format!("Keep only the tickets that fit before {} and move the rest out of {name}.", risk.due)),
                option("Move the date", format!("Move {} later.", risk.due)),
                option("Prioritize it", format!("Put {name}'s open tickets ahead of other work until {}.", risk.due)),
            ],
        }],
        wait: Wait::Assumption(format!("Work on {name} goes on as planned until you answer.")),
        raised_at: at,
        answer_by: at.checked_add(jiff::SignedDuration::from_hours(24)).unwrap_or(at),
    }
}

/// One ask per led project and due date at risk; an ask whose project fits again, or that the
/// person no longer leads, is withdrawn.
async fn due_dates(cx: &Cx, at: At) -> Result<(), Refusal> {
    let Some(from) = Asker::of(&cx.caller().who) else {
        return Err(Refusal { kind: RefusalKind::Denied, why: "only a session or a code Tendy raises the due-date asks".to_owned() });
    };
    let team: String = cx.setting(&TEAM)?;
    let projects = tickets::led(cx).await.map_err(refused)?;
    let rows = tickets::rows(cx, RowsQuery { team }).await.map_err(refused)?;
    let today = at.to_zoned(jiff::tz::TimeZone::UTC).date();
    let risks = at_risk(projects, &rows, today)?;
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
        let id = AskId::parse(format!("ask:{}", cx.world().ids.mint())).map_err(|error| invalid(error.to_string()))?;
        if let Answer::Refused(refusal) = cx.ask(due_ask(risk, from.clone(), id.clone(), at)).await {
            return Err(refusal);
        }
        let _ = cx.store().put(&key, json!(Asked { ask: id }));
    }
    Ok(())
}

fn refused(answer: Answer) -> Refusal {
    match answer {
        Answer::Refused(refusal) => refusal,
        other => Refusal { kind: RefusalKind::Unreachable, why: format!("the ticket source did not answer yet: {other:?}") },
    }
}

#[derive(Clone, Copy)]
enum Which {
    Advance,
    DueDates,
}

struct PlanRule(Which);

impl Rule for PlanRule {
    fn id(&self) -> RuleId {
        RuleId::from_static(match self.0 {
            Which::Advance => "plan.advance-on-hand-off",
            Which::DueDates => "plan.due-date-ask",
        })
    }

    fn wakes_on(&self) -> &[EventKind] {
        match self.0 {
            Which::Advance => &[EventKind::SessionChanged],
            Which::DueDates => &[EventKind::Tick],
        }
    }

    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
        Box::pin(async move {
            match (self.0, event) {
                (Which::Advance, Event::SessionChanged { session, state: WorkState::Done { .. } }) => advance(cx, Hand::Session(session)).await,
                (Which::DueDates, Event::Tick { at }) => due_dates(cx, at).await.map_or_else(Outcome::Failed, |()| Outcome::Settled),
                _ => Outcome::Settled,
            }
        })
    }
}

fn setting(id: SettingId, label: &str, default: Value, control: Control) -> SettingDecl {
    SettingDecl { id, label: label.to_owned(), default, control }
}

pub fn scarf() -> Scarf {
    let tools = ["plan.start", "plan.rail", "plan.claim", "plan.settle", "plan.board", "tickets.rows", "tickets.led"];
    Scarf {
        id: ScarfId::from_static("plan"),
        code_only: true,
        tools: tools.into_iter().map(|tool| ToolId::parse(tool).unwrap_or_else(|error| unreachable!("{error}"))).collect(),
        rules: vec![Arc::new(PlanRule(Which::Advance)), Arc::new(PlanRule(Which::DueDates))],
        skills: Vec::new(),
        settings: vec![
            setting(ROUTE, "The plan board this garden's rules work", json!("plan"), Control::Text),
            setting(STEPS, "The plan's steps, in order", json!([]), Control::Json),
            setting(TEAM, "The ticket team whose open tickets count toward due dates", json!(""), Control::Text),
        ],
        secrets: Vec::new(),
        template: TemplateId::from_static("code-tendy"),
    }
}
