//! Knitting, a code Tendy in Home: it puts each scarf or tool an agent proposed (`knit.propose`) to
//! the person as an ask, and on the person's own answer locks it in or discards it with
//! `knit.settle`, then tells the proposer which, once. An answer a Tendy gave for the person settles
//! nothing: the proposal is asked again. Its state says how many wait.

use std::sync::Arc;

use serde_json::{Value, json};
use tend_sdk::wire::{AnsweredBy, AskOption, Question, RegionId, TemplateId, Tone, View, Wait, Word};
use tend_sdk::{
    Answer, Answered, Ask, AskId, Asker, BoxFuture, Condition, Cx, Event, EventKind, Outcome, Refusal, RefusalKind, Rule, RuleId, Scarf, ScarfId, ToolId, Waits,
};
use tool_knit::{Knit, Proposal};

const PROPOSALS: ToolId = ToolId::from_static("knit.proposals");
const SETTLE: ToolId = ToolId::from_static("knit.settle");
/// What the person presses to lock a proposal in; anything else discards it.
pub const LOCK: &str = "Lock it in";
pub const DISCARD: &str = "Discard";
/// Where its store keeps which ask stands for which proposal.
const ASKED: &str = "asked:";
/// How long the person has to answer; past it nothing is decided.
const DAY: std::time::Duration = std::time::Duration::from_secs(24 * 3600);

fn refused(why: String) -> Refusal {
    Refusal { kind: RefusalKind::Unreachable, why }
}

async fn waiting(cx: &Cx) -> Result<Vec<Proposal>, Refusal> {
    match cx.call(&PROPOSALS, json!({})).await {
        Answer::Done(done) => {
            serde_json::from_value(done.fields().get("proposals").cloned().unwrap_or(Value::Null)).map_err(|error| refused(error.to_string()))
        }
        Answer::Queued(waits) => Err(refused(format!("the proposals could not be listed: {}", waits.waits_for))),
        Answer::Refused(refusal) => Err(refusal),
    }
}

fn asked_key(ask: &AskId) -> String {
    format!("{ASKED}{ask}")
}

/// The proposal `ask` stands for, while it stands.
fn proposal_of(cx: &Cx, ask: &AskId) -> Option<String> {
    cx.store().get(&asked_key(ask)).and_then(|kept| kept.as_str().map(str::to_owned))
}

fn asked(cx: &Cx) -> Vec<String> {
    let keys = cx.store().keys().into_iter().filter(|key| key.starts_with(ASKED));
    keys.filter_map(|key| cx.store().get(&key)?.as_str().map(str::to_owned)).collect()
}

/// `proposal` as the person reads it, before their press covers it: who proposes what for where,
/// then everything a lock-in writes, the lists first and each skill whole, and the agent's one-line
/// why last, so it cannot hide or imitate them.
fn ask_of(proposal: &Proposal, callsign: &str, from: Asker, id: AskId, cx: &Cx) -> Ask {
    let option = |label: &str, consequence: String| AskOption { label: label.to_owned(), consequence, lean: false, whole: None };
    let (question, context, locked) = match &proposal.knit {
        Knit::Scarf(plan) => {
            let tools: Vec<&str> = plan.tools.iter().map(ToolId::as_str).collect();
            let skills: String = plan.skills.iter().map(|skill| format!("Skill {}:\n{}\n", skill.name, skill.text)).collect();
            (
                format!("{callsign} proposes a scarf for {}: {}. Lock it in?", proposal.garden, plan.name),
                format!("Tools: {}.\n{skills}Why: {}", tools.join(", "), plan.why),
                format!("{} picks {} from Tend's next start; its source is yours, in your library.", proposal.garden, plan.name),
            )
        }
        Knit::Tool(plan) => {
            let takes: Vec<String> = plan.takes.iter().map(|(input, what)| format!("{input} ({what})")).collect();
            let takes = if takes.is_empty() { "nothing".to_owned() } else { takes.join(", ") };
            (
                format!("{callsign} proposes a tool: {}. Lock it in?", plan.name),
                format!("Takes: {takes}.\nDoes: {}\nWhy: {}", plan.does, plan.why),
                "Its source is yours, in your library; it is code, so it runs once it is built into Tend.".to_owned(),
            )
        }
    };
    let at = cx.world().clock.wall();
    Ask::choice(
        id,
        from,
        context,
        vec![Question { question, options: vec![option(LOCK, locked), option(DISCARD, format!("Nothing is kept, and {callsign} hears it was discarded."))] }],
        Wait::Assumption("Nothing runs it until you lock it in.".to_owned()),
        at,
        at.checked_add(DAY).unwrap_or(at),
    )
}

fn callsign(cx: &Cx, proposal: &Proposal) -> String {
    cx.roster().get(&proposal.by).map_or_else(|| proposal.by.to_string(), |entry| entry.callsign.clone())
}

/// Says how many proposals wait. A board that cannot be drawn is only that.
async fn draw(cx: &Cx, waiting: usize) {
    let word = match waiting {
        0 => Word { words: "nothing proposed".to_owned(), tone: Tone::Calm },
        1 => Word { words: "1 proposal waits for you".to_owned(), tone: Tone::Amber },
        n => Word { words: format!("{n} proposals wait for you"), tone: Tone::Amber },
    };
    if let Answer::Refused(refused) = cx.draw(RegionId::from_static("state"), View::Word(word)).await {
        tracing::warn!(why = %refused.why, "Knitting's board was not drawn");
    }
}

/// One ask per proposal that waits and has none.
async fn ask_each(cx: &Cx) -> Result<usize, Refusal> {
    let waiting = waiting(cx).await?;
    let Some(from) = Asker::of(&cx.caller().who) else {
        return Err(Refusal { kind: RefusalKind::Denied, why: "only a code Tendy raises Knitting's asks".to_owned() });
    };
    let asked = asked(cx);
    for proposal in waiting.iter().filter(|proposal| !asked.contains(&proposal.id)) {
        let id = AskId::parse(format!("ask:{}", cx.world().ids.mint())).map_err(|error| refused(error.to_string()))?;
        let ask = ask_of(proposal, &callsign(cx, proposal), from.clone(), id, cx);
        let raised = match cx.ask(ask).await {
            Answer::Queued(Condition { on: Waits::Ask(raised), .. }) => raised,
            Answer::Refused(refusal) => return Err(refusal),
            other => return Err(refused(format!("the ask was raised under no id: {other:?}"))),
        };
        cx.store().put(&asked_key(&raised), json!(proposal.id)).map_err(|fault| refused(format!("{fault:?}")))?;
    }
    Ok(waiting.len())
}

/// The person's answer settles its proposal and tells the proposer; a Tendy's answer for them lets
/// the proposal be asked again.
async fn settle(cx: &Cx, answered: &Answered) -> Result<(), Refusal> {
    let Some(proposal) = proposal_of(cx, &answered.ask) else { return Ok(()) };
    cx.store().remove(&asked_key(&answered.ask)).map_err(|fault| refused(format!("{fault:?}")))?;
    if answered.by != AnsweredBy::Person {
        return Ok(());
    }
    let act = if answered.values.first().map(String::as_str) == Some(LOCK) { "lock" } else { "discard" };
    let settled = match cx.call(&SETTLE, json!({ "proposal": proposal, "act": act })).await {
        Answer::Done(done) => done,
        Answer::Queued(waits) => return Err(refused(format!("the proposal was not settled: {}", waits.waits_for))),
        Answer::Refused(refusal) => return Err(refusal),
    };
    let Ok(proposal) = serde_json::from_value::<Proposal>(settled.fields().get("proposal").cloned().unwrap_or(Value::Null)) else { return Ok(()) };
    let what = match &proposal.knit {
        Knit::Scarf(plan) => format!("the scarf {} for {}", plan.name, proposal.garden),
        Knit::Tool(plan) => format!("the tool {}", plan.name),
    };
    let body = match settled.fields().get("locked").and_then(Value::as_str) {
        Some(folder) => match proposal.knit {
            Knit::Scarf(_) => format!("The person locked in {what}. Its source is in their library at {folder}; the garden picks it from Tend's next start."),
            Knit::Tool(_) => format!("The person locked in {what}. Its source is in their library at {folder}; it runs once it is built into Tend."),
        },
        None => format!("The person discarded {what}."),
    };
    match cx.mail(proposal.by, body).await {
        Answer::Refused(refusal) => Err(refusal),
        _ => Ok(()),
    }
}

struct Asks;

impl Rule for Asks {
    fn id(&self) -> RuleId {
        RuleId::from_static("knitting.ask")
    }

    fn says(&self) -> String {
        "Each scarf or tool an agent proposes is put to you once".to_owned()
    }

    fn wakes_on(&self) -> &[EventKind] {
        &[EventKind::Started, EventKind::Tick]
    }

    fn run<'a>(&'a self, cx: &'a Cx, _event: Event) -> BoxFuture<'a, Outcome> {
        Box::pin(async move {
            match ask_each(cx).await {
                Ok(waiting) => {
                    draw(cx, waiting).await;
                    Outcome::Settled
                }
                Err(refusal) => Outcome::Failed(refusal),
            }
        })
    }
}

struct Settle;

impl Rule for Settle {
    fn id(&self) -> RuleId {
        RuleId::from_static("knitting.settle")
    }

    fn says(&self) -> String {
        "Only your answer locks a proposal in, writing it into your library".to_owned()
    }

    fn wakes_on(&self) -> &[EventKind] {
        &[EventKind::Answered]
    }

    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
        Box::pin(async move {
            let Event::Answered(answered) = &event else { return Outcome::Settled };
            if let Err(refusal) = settle(cx, answered).await {
                return Outcome::Failed(refusal);
            }
            match waiting(cx).await {
                Ok(waiting) => {
                    draw(cx, waiting.len()).await;
                    Outcome::Settled
                }
                Err(refusal) => Outcome::Failed(refusal),
            }
        })
    }
}

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("knitting"),
        code_only: true,
        tools: vec![PROPOSALS, SETTLE],
        rules: vec![Arc::new(Asks), Arc::new(Settle)],
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("code-tendy"),
        helpers: Vec::new(),
    }
}
