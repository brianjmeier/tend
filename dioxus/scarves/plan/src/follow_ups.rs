//! Follow-ups gather instead of starting on their own (R-488): each unstarted follow-up of a
//! project waits in one queue, which builds as one batch once `START_AT` wait or none was added for
//! `QUIET`, never more than `CAP` at once nor more than its column takes. The batch starts in the first column that takes batches,
//! Auto or not; while automations are off its start is held like any write.

use std::collections::BTreeMap;

use jiff::SignedDuration;
use plan::Column;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tend_sdk::{Answer, At, Brief, Cx, Outcome};
use tickets::TicketRow;

const START_AT: usize = 10;
const QUIET: SignedDuration = SignedDuration::from_hours(24);
const CAP: usize = 30;
const QUEUE: &str = "followUps";

/// A follow-up waiting for its batch, and since when.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Queued {
    ticket: String,
    project: String,
    at: At,
}

fn load(cx: &Cx) -> Vec<Queued> {
    cx.store().get(QUEUE).and_then(|kept| serde_json::from_value(kept).ok()).unwrap_or_default()
}

fn keep(cx: &Cx, queue: &[Queued]) -> Result<(), Outcome> {
    cx.store().put(QUEUE, json!(queue)).map_err(|_| Outcome::from(Answer::Refused(crate::invalid("the follow-up queue could not be kept".to_owned()))))
}

/// The open follow-ups no step started yet join the queue; one started or closed leaves it. Each
/// project whose queue is due starts one batch of at most `CAP`, nor more than its column takes.
pub(crate) async fn gather(cx: &Cx, rows: &[TicketRow], at: At) -> Result<(), Outcome> {
    let route: String = cx.setting(&plan::route_id()).map_err(Outcome::Failed)?;
    let steps: Vec<String> = cx.setting(&plan::steps_id()).map_err(Outcome::Failed)?;
    let columns: BTreeMap<String, Column> = cx.setting(&plan::columns_id()).map_err(Outcome::Failed)?;
    let Some((step, most)) = steps.into_iter().find_map(|step| {
        let column = columns.get(&step).filter(|column| column.batch > 1 && !cx.is_code_only(&column.scarf))?;
        Some((step, column.batch.min(CAP)))
    }) else {
        return Ok(());
    };
    let board = plan::board(cx, &route).await.map_err(Outcome::from)?;
    let started = |ticket: &str| board.held.iter().any(|held| held.ticket == ticket) || board.settled.iter().any(|receipt| receipt.ticket == ticket);
    let waiting: Vec<&TicketRow> = rows.iter().filter(|row| row.generation == 1 && !started(&row.identifier)).collect();
    let mut queue: Vec<Queued> = load(cx).into_iter().filter(|queued| waiting.iter().any(|row| row.identifier == queued.ticket)).collect();
    for row in waiting {
        if !queue.iter().any(|queued| queued.ticket == row.identifier) {
            queue.push(Queued { ticket: row.identifier.clone(), project: row.project.clone().unwrap_or_default(), at });
        }
    }
    keep(cx, &queue)?;
    let mut projects: BTreeMap<String, Vec<Queued>> = BTreeMap::new();
    for queued in &queue {
        projects.entry(queued.project.clone()).or_default().push(queued.clone());
    }
    for (project, waiting) in projects {
        let quiet = waiting.iter().map(|queued| queued.at).max().is_some_and(|last| at.duration_since(last) >= QUIET);
        if waiting.len() < START_AT && !quiet {
            continue;
        }
        let tickets: Vec<String> = waiting.into_iter().take(most).map(|queued| queued.ticket).collect();
        let of = if project.is_empty() { String::new() } else { format!(" of {project}") };
        let brief = Brief::new(format!(
            "Build the follow-ups{of} as one batch: {}. Read each ticket, make one commit per follow-up, and open one PR naming them all.",
            tickets.join(", ")
        ));
        match plan::batch(cx, &route, &step, &tickets, &brief).await {
            Answer::Done(_) => {
                queue.retain(|queued| !tickets.contains(&queued.ticket));
                keep(cx, &queue)?;
            }
            held => return Err(Outcome::from(held)),
        }
    }
    Ok(())
}
