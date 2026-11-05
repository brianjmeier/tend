//! The overseer tools the Home Tendy picks, one overseer over every garden (no lead per
//! station): stalls grouped into one ask per reason, presses made for the person that are done
//! only when their answer says so, work handed to a role wherever it is held, the stand-up and
//! "stepped in" notes, an ask past its answer-by time raised once, and a garden suggested or said
//! to have met its end for the person to act on.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{Value, json};
use tend_sdk::wire::{AskId, AskOption, Condition, Done, IdError, NewGarden, Note, Question, TemplateId, Wait};
use tend_sdk::{
    Answer, Ask, Asker, At, BoxFuture, Brief, Cx, GardenId, GardensCall, Hand, Refusal, RefusalKind, RegionId, RoleName, ScarfId, Schema, SessionId, Tool,
    ToolId, Toolset, ToolsetId, View, Work,
};

const ANSWER_WITHIN: Duration = Duration::from_secs(24 * 60 * 60);
const STANDUP: RegionId = RegionId::from_static("standup");
const NOTES: RegionId = RegionId::from_static("notes");

fn refusal(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

fn decode<T: for<'de> Deserialize<'de>>(input: Value) -> Result<T, Refusal> {
    serde_json::from_value(input).map_err(|error| refusal(RefusalKind::Invalid, error.to_string()))
}

fn remember(cx: &Cx, key: &str, value: Value) -> Result<(), Refusal> {
    cx.store().put(key, value).map_err(|fault| refusal(RefusalKind::Unreachable, format!("the overseer could not keep {key}: {fault:?}")))
}

fn who(hand: &Hand) -> String {
    match hand {
        Hand::Person => "you".to_owned(),
        Hand::Session(session) => session.as_str().to_owned(),
        Hand::Tendy(tendy) => tendy.as_str().to_owned(),
        Hand::Tend => "Tend".to_owned(),
        Hand::Machine(machine) => machine.clone(),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Stalled {
    item: String,
    why: String,
    tried: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StallsInput {
    reason: String,
    items: Vec<Stalled>,
    options: Vec<AskOption>,
}

/// One ask per stall reason, listing every item stalled for it, why and what was tried. Items an
/// open ask for the reason already lists are not asked again; new ones get an ask of their own.
async fn stalls(cx: &Cx, input: Value) -> Result<Answer, Refusal> {
    let asked: StallsInput = decode(input)?;
    let Hand::Session(session) = &cx.caller().who else { return Err(refusal(RefusalKind::Denied, "only the overseer's session raises asks")) };
    let reason = asked.reason.trim();
    if reason.is_empty() || asked.items.is_empty() {
        return Err(refusal(RefusalKind::Invalid, "name the reason and every item stalled for it"));
    }
    let key = format!("stall:{reason}");
    let mut on_ask: Vec<String> = cx.store().get(&key).and_then(|known| serde_json::from_value(known).ok()).unwrap_or_default();
    let fresh: Vec<&Stalled> = asked.items.iter().filter(|stalled| !on_ask.contains(&stalled.item)).collect();
    if fresh.is_empty() {
        return Ok(Answer::Done(Done::new("asked", Value::Null).with("why", format!("every item is on the open ask for {reason} already"))));
    }
    let question: Question = decode(json!({ "question": format!("What should happen to the items stalled for {reason}?"), "options": asked.options }))?;
    let lines: Vec<String> = fresh.iter().map(|stalled| format!("- {}: {} (tried: {})", stalled.item, stalled.why, stalled.tried)).collect();
    let now = cx.world().clock.wall();
    let answer_by: At = now.checked_add(ANSWER_WITHIN).map_err(|error| refusal(RefusalKind::Invalid, error.to_string()))?;
    let ask_id: AskId = format!("ask-{}", cx.world().ids.mint()).parse().map_err(|error: IdError| refusal(RefusalKind::Invalid, error.to_string()))?;
    let ask = Ask::choice(
        ask_id.clone(),
        Asker::Session(session.clone()),
        format!("{} stalled: {reason}\n{}", fresh.len(), lines.join("\n")),
        vec![question],
        Wait::Blocks,
        now,
        answer_by,
    );
    if let Answer::Refused(refused) = cx.ask(ask).await {
        return Err(refused);
    }
    let items: Vec<String> = fresh.iter().map(|stalled| stalled.item.clone()).collect();
    on_ask.extend(items.iter().cloned());
    remember(cx, &key, json!(on_ask))?;
    Ok(Answer::Done(Done::new("asked", ask_id.as_str()).with("items", items)))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PressInput {
    tool: String,
    input: Value,
}

/// Presses a tool for the person. What it says comes from the answer alone: queued is not done,
/// and a refusal is passed on with its reason.
async fn press(cx: &Cx, input: Value) -> Result<Answer, Refusal> {
    let pressed: PressInput = decode(input)?;
    let tool: ToolId = pressed.tool.parse().map_err(|error: IdError| refusal(RefusalKind::Invalid, format!("{} is no tool: {error}", pressed.tool)))?;
    Ok(match cx.call(&tool, pressed.input).await {
        Answer::Done(done) => Answer::Done(done.with("said", format!("{tool} is done."))),
        Answer::Queued(waits) => Answer::Queued(Condition { waits_for: format!("{tool} is not done yet: it waits for {}", waits.waits_for), on: waits.on }),
        Answer::Refused(refused) => Answer::Refused(Refusal { why: format!("{tool} was refused: {}", refused.why), kind: refused.kind }),
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CrossInput {
    garden: String,
    role: String,
    title: String,
    brief: String,
}

/// Hands work to a role as the named garden binds it; the garden resolves who, never the overseer.
async fn cross_garden(cx: &Cx, input: Value) -> Result<Answer, Refusal> {
    let work: CrossInput = decode(input)?;
    let garden: GardenId = work.garden.parse().map_err(|error: IdError| refusal(RefusalKind::Invalid, format!("{} is no garden: {error}", work.garden)))?;
    let role: RoleName = work.role.parse().map_err(|error: IdError| refusal(RefusalKind::Invalid, format!("{} is no role: {error}", work.role)))?;
    if work.title.trim().is_empty() || work.brief.trim().is_empty() {
        return Err(refusal(RefusalKind::Invalid, "work handed on has a title and a brief its holder can act on alone"));
    }
    Ok(cx.hand_off(garden, role, Work { title: work.title.trim().to_owned(), brief: Brief::new(work.brief.trim()), report: None }).await)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum NoteKind {
    Standup,
    SteppedIn,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoteInput {
    kind: NoteKind,
    text: String,
    /// The garden a stepped-in note goes on, whose board keeps it; none draws it on the caller's own.
    #[serde(default)]
    garden: Option<GardenId>,
}

async fn draw_note(cx: &Cx, region: RegionId, text: String) -> Answer {
    let note = Note { by: who(&cx.caller().who), at: cx.world().clock.wall(), text };
    cx.draw(region, View::Note(note)).await
}

/// The stand-up, or a "stepped in" note naming what the overseer did in the person's place.
async fn note(cx: &Cx, input: Value) -> Result<Answer, Refusal> {
    let noted: NoteInput = decode(input)?;
    let text = noted.text.trim().to_owned();
    if text.is_empty() {
        return Err(refusal(RefusalKind::Invalid, "a note says something"));
    }
    if let (NoteKind::SteppedIn, Some(garden)) = (&noted.kind, noted.garden) {
        return Ok(cx.gardens(GardensCall::Note { garden, kind: tend_sdk::wire::NoteKind::SteppedIn, text }).await);
    }
    let region = match noted.kind {
        NoteKind::Standup => STANDUP,
        NoteKind::SteppedIn => NOTES,
    };
    Ok(draw_note(cx, region, text).await)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ExpiredInput {
    ask: AskId,
    session: SessionId,
    context: String,
    answer_by: At,
}

/// Raises an ask past its answer-by time, once. The ask itself is left as it is: nothing is
/// answered, withdrawn or asked again.
async fn raise_expired(cx: &Cx, input: Value) -> Result<Answer, Refusal> {
    let expired: ExpiredInput = decode(input)?;
    let now = cx.world().clock.wall();
    if now < expired.answer_by {
        return Ok(Answer::Done(Done::new("raised", false).with("why", format!("{} is not due until {}", expired.ask, expired.answer_by))));
    }
    let key = format!("raised:{}", expired.ask);
    if let Some(at) = cx.store().get(&key) {
        return Ok(Answer::Done(Done::new("raised", false).with("why", format!("{} was raised at {} already", expired.ask, at.as_str().unwrap_or("?")))));
    }
    let text = format!("{}'s ask is past its answer-by time ({}) and still waits for you: {}", expired.session, expired.answer_by, expired.context.trim());
    if let Answer::Refused(refused) = draw_note(cx, NOTES, text).await {
        return Err(refused);
    }
    remember(cx, &key, json!(now.to_string()))?;
    Ok(Answer::Done(Done::new("raised", true)))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct SuggestInput {
    name: String,
    goal: String,
    end_condition: Option<String>,
    scarves: Vec<ScarfId>,
    roles: BTreeMap<RoleName, ScarfId>,
    template: TemplateId,
    why: String,
}

/// Puts a garden in front of the person: "Create it" or "Not now". Only the person makes one.
async fn suggest_garden(cx: &Cx, input: Value) -> Result<Answer, Refusal> {
    let asked: SuggestInput = decode(input)?;
    let why = asked.why.trim().to_owned();
    if why.is_empty() {
        return Err(refusal(RefusalKind::Invalid, "say why the person should create this garden"));
    }
    let new = NewGarden { name: asked.name, goal: asked.goal, end_condition: asked.end_condition, scarves: asked.scarves, roles: asked.roles };
    Ok(cx.gardens(GardensCall::SuggestOn { new, template: asked.template, why }).await)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EndMetInput {
    garden: GardenId,
    why: String,
}

/// Says a garden's end condition holds: "Confirm and close" or "Keep it open". Only the person
/// closes one.
async fn end_met(cx: &Cx, input: Value) -> Result<Answer, Refusal> {
    let said: EndMetInput = decode(input)?;
    let why = said.why.trim().to_owned();
    if why.is_empty() {
        return Err(refusal(RefusalKind::Invalid, "say why the end condition holds"));
    }
    Ok(cx.gardens(GardensCall::EndMet { garden: said.garden, why }).await)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MachinesInput {}

/// Reads every machine's code Tendies and log groups, for whichever scarf picks this.
async fn machines(cx: &Cx, input: Value) -> Result<Answer, Refusal> {
    let MachinesInput {} = decode(input)?;
    Ok(cx.machines().await)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct GardenInput {
    garden: GardenId,
}

/// Reads a garden as its board shows it: what it is for, its plan, its notes and who works in it.
async fn garden(cx: &Cx, input: Value) -> Result<Answer, Refusal> {
    let GardenInput { garden } = decode(input)?;
    Ok(cx.gardens(GardensCall::Read { garden }).await)
}

#[derive(Clone, Copy)]
enum Which {
    Stalls,
    Press,
    CrossGarden,
    Note,
    RaiseExpired,
    SuggestGarden,
    EndMet,
    Machines,
    Garden,
}

struct OverseerTool(Which);

impl Tool for OverseerTool {
    fn only_reads(&self) -> bool {
        matches!(self.0, Which::Machines | Which::Garden)
    }

    fn id(&self) -> ToolId {
        ToolId::from_static(match self.0 {
            Which::Stalls => "overseer.stalls",
            Which::Press => "overseer.press",
            Which::CrossGarden => "overseer.cross_garden",
            Which::Note => "overseer.note",
            Which::RaiseExpired => "overseer.raise_expired",
            Which::SuggestGarden => "overseer.suggest_garden",
            Which::EndMet => "overseer.end_met",
            Which::Machines => "overseer.machines",
            Which::Garden => "overseer.garden",
        })
    }

    fn input(&self) -> Schema {
        let text = json!({ "type": "string" });
        let (description, properties, required) = match self.0 {
            Which::Stalls => (
                "Raises one ask for a stall reason listing every item stalled for it, why and what was tried, with the options for the person. Items already on that reason's ask are not asked again.",
                json!({
                    "reason": text,
                    "items": { "type": "array", "items": { "type": "object", "required": ["item", "why", "tried"], "properties": { "item": text, "why": text, "tried": text } } },
                    "options": { "type": "array", "items": { "type": "object", "required": ["label", "consequence", "lean"], "properties": { "label": text, "consequence": text, "lean": { "type": "boolean" } }, "additionalProperties": false } }
                }),
                json!(["reason", "items", "options"]),
            ),
            Which::Press => (
                "Presses a tool for the person. Done only when the tool's answer says done; a queued or refused press says so.",
                json!({ "tool": text, "input": {} }),
                json!(["tool", "input"]),
            ),
            Which::CrossGarden => (
                "Hands work to a role in the garden you name, with a title and a brief its holder can act on alone.",
                json!({ "garden": text, "role": text, "title": text, "brief": text }),
                json!(["garden", "role", "title", "brief"]),
            ),
            Which::Note => (
                "Draws the stand-up, in markdown, or a note saying where you stepped in for the person. Name a garden to keep a stepped-in note on that garden's board.",
                json!({ "kind": { "enum": ["standup", "steppedIn"] }, "text": text, "garden": text }),
                json!(["kind", "text"]),
            ),
            Which::RaiseExpired => (
                "Raises an ask past its answer-by time to the person, once. The ask stays as it is.",
                json!({ "ask": text, "session": text, "context": text, "answerBy": { "type": "string", "format": "date-time" } }),
                json!(["ask", "session", "context", "answerBy"]),
            ),
            Which::SuggestGarden => (
                "Suggests a garden to the person, who answers Create it or Not now. It makes nothing until they do. Its id comes from its name, and it opens on `template`: `garden`, which ships, or one saved to the person's library.",
                json!({
                    "name": text,
                    "goal": text,
                    "endCondition": text,
                    "scarves": { "type": "array", "items": text },
                    "roles": { "type": "object", "additionalProperties": text },
                    "template": text,
                    "why": text
                }),
                json!(["name", "goal", "scarves", "roles", "template", "why"]),
            ),
            Which::EndMet => (
                "Says a garden's end condition holds, and why. The person answers Confirm and close or Keep it open. Only that garden and Home can say it.",
                json!({ "garden": text, "why": text }),
                json!(["garden", "why"]),
            ),
            Which::Machines => ("Reads every machine's code Tendies and log groups; a machine that does not answer is named with why.", json!({}), json!([])),
            Which::Garden => (
                "Reads a garden as its board shows it: what it is for, when it ends, its plan, its notes and the sessions working in it. Read a session's board and conversation with board.read and peers.transcript.",
                json!({ "garden": text }),
                json!(["garden"]),
            ),
        };
        Schema(json!({ "type": "object", "description": description, "properties": properties, "required": required, "additionalProperties": false }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            let answered = match self.0 {
                Which::Stalls => stalls(cx, input).await,
                Which::Press => press(cx, input).await,
                Which::CrossGarden => cross_garden(cx, input).await,
                Which::Note => note(cx, input).await,
                Which::RaiseExpired => raise_expired(cx, input).await,
                Which::SuggestGarden => suggest_garden(cx, input).await,
                Which::EndMet => end_met(cx, input).await,
                Which::Machines => machines(cx, input).await,
                Which::Garden => garden(cx, input).await,
            };
            answered.unwrap_or_else(Answer::Refused)
        })
    }
}

pub fn toolset() -> Toolset {
    let tools = [
        Which::Stalls,
        Which::Press,
        Which::CrossGarden,
        Which::Note,
        Which::RaiseExpired,
        Which::SuggestGarden,
        Which::EndMet,
        Which::Machines,
        Which::Garden,
    ];
    Toolset {
        id: ToolsetId::from_static("overseer"),
        tools: tools.into_iter().map(|which| Arc::new(OverseerTool(which)) as Arc<dyn Tool>).collect(),
        settings: Vec::new(),
        secrets: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches};

    use super::{CrossInput, EndMetInput, ExpiredInput, GardenInput, MachinesInput, NoteInput, PressInput, StallsInput, SuggestInput, toolset};

    #[test]
    fn every_overseer_tool_declares_the_input_it_decodes() {
        let inputs = [
            ("overseer.stalls", input::<StallsInput>()),
            ("overseer.press", input::<PressInput>()),
            ("overseer.cross_garden", input::<CrossInput>()),
            ("overseer.note", input::<NoteInput>()),
            ("overseer.raise_expired", input::<ExpiredInput>()),
            ("overseer.suggest_garden", input::<SuggestInput>()),
            ("overseer.end_met", input::<EndMetInput>()),
            ("overseer.machines", input::<MachinesInput>()),
            ("overseer.garden", input::<GardenInput>()),
        ];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }
}
