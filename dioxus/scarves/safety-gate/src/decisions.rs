//! The Safety gate's Decisions region: what agents proposed, with the person's Save and Discard,
//! and what is in force, with its time left and Revoke. A press acts only when the person made it.

use std::time::Duration;

use serde_json::{Value, json};
use tend_sdk::wire::{ActionId, Heading, Press, PressGlyph, Prose, RegionId, Row, Stack, TimeLeft, View};
use tend_sdk::{Answer, Cx, Hand, Outcome, Refusal, RefusalKind, ToolId};
use tool_verdicts::{Decision, Decisions};

const REGION: RegionId = RegionId::from_static("decisions");
const DECIDE: ToolId = ToolId::from_static("safety.decide");
/// Each press names its act and its decision in its action, as a code Tendy's press carries no
/// input of its own: `save.dec-…`, `discard.dec-…`, `revoke.dec-…`.
const ACTS: [&str; 3] = ["save", "discard", "revoke"];

/// The act and the decision a press of `action` asks for, if it is one of this region's.
pub(crate) fn act_of(action: &ActionId) -> Option<(&'static str, &str)> {
    let (act, decision) = action.as_str().split_once('.')?;
    ACTS.into_iter().find(|known| *known == act).map(|act| (act, decision))
}

/// How long `left` is, in the largest whole unit: days from two days up, then hours, then minutes.
fn words_for(left: Duration) -> String {
    const HOUR: u64 = 3_600;
    let secs = left.as_secs();
    match secs {
        _ if secs >= 48 * HOUR => format!("{} days", secs / (24 * HOUR)),
        _ if secs >= HOUR => format!("{} hours", secs / HOUR),
        _ => format!("{} minutes", secs.div_ceil(60).max(1)),
    }
}

fn press(label: &str, act: &str, decision: &Decision, glyph: PressGlyph) -> Option<View> {
    let action = ActionId::parse(format!("{act}.{}", decision.id)).ok()?;
    Some(View::Press(Press { label: label.to_owned(), action, input: Value::Null, glyph: Some(glyph) }))
}

fn span(from: tend_sdk::At, to: tend_sdk::At) -> Duration {
    Duration::try_from(to.duration_since(from)).unwrap_or_default()
}

/// The region as the person reads it.
pub(crate) fn drawn(cx: &Cx, decisions: &Decisions) -> View {
    let now = cx.world().clock.wall();
    let roster = cx.roster();
    let mut items = vec![View::Heading(Heading { text: "Decisions".to_owned(), level: 3 })];
    for decision in &decisions.proposed {
        let by = roster.get(&decision.proposed_by).map_or_else(|| decision.proposed_by.to_string(), |entry| entry.callsign.clone());
        let head = format!("**{by}** proposes · for {}\n\n{}", words_for(span(decision.proposed_at, decision.until)), decision.text);
        let presses = [press("Save", "save", decision, PressGlyph::On), press("Discard", "discard", decision, PressGlyph::Trash)];
        items.push(View::Row(Row { items: std::iter::once(View::Prose(Prose { markdown: head })).chain(presses.into_iter().flatten()).collect() }));
    }
    for decision in &decisions.in_force {
        let saved = decision.saved_at.unwrap_or(decision.proposed_at);
        let head = format!("**Saved** · {} left\n\n{}", words_for(span(now, decision.until)), decision.text);
        let bar = View::TimeLeft(TimeLeft { started_at: saved, ms: u64::try_from(span(saved, decision.until).as_millis()).unwrap_or(u64::MAX) });
        let told = View::Stack(Stack { items: vec![View::Prose(Prose { markdown: head }), bar] });
        items.push(View::Row(Row { items: std::iter::once(told).chain(press("Revoke", "revoke", decision, PressGlyph::Off)).collect() }));
    }
    if decisions.proposed.is_empty() && decisions.in_force.is_empty() {
        items.push(View::Prose(Prose { markdown: "Nothing proposed or saved.".to_owned() }));
    }
    View::Stack(Stack { items })
}

/// Draws the region from what the decisions tool reads.
pub(crate) async fn draw(cx: &Cx) -> Result<(), Refusal> {
    let decisions = tool_verdicts::decisions(cx).await?;
    match cx.draw(REGION, drawn(cx, &decisions)).await {
        Answer::Refused(refused) => Err(refused),
        Answer::Done(_) | Answer::Queued(_) => Ok(()),
    }
}

/// The person's Save, Discard or Revoke, then the region drawn again.
pub(crate) async fn pressed(cx: &Cx, act: &str, decision: &str, by: &Hand) -> Outcome {
    if *by != Hand::Person {
        return Outcome::Failed(Refusal { kind: RefusalKind::Denied, why: "only the person saves, discards or revokes a decision".to_owned() });
    }
    if let Answer::Refused(refused) = cx.call(&DECIDE, json!({ "decision": decision, "act": act })).await {
        return Outcome::Failed(refused);
    }
    draw(cx).await.map_or_else(Outcome::Failed, |()| Outcome::Settled)
}

/// What the reviewer reads of the decisions in force, each text fenced as the agent proposed it.
pub(crate) fn for_the_reviewer(decisions: &Decisions, fenced: impl Fn(&str) -> String) -> Option<String> {
    if decisions.in_force.is_empty() {
        return None;
    }
    let mut text = "Decisions the person saved, in force now. Each covers exactly what its text says and no more; an allow that rests on one names it in the verdict with \"decision\": its id.".to_owned();
    for decision in &decisions.in_force {
        text.push_str(&format!("\n- {} (until {}):\n{}", decision.id, decision.until, fenced(&decision.text)));
    }
    Some(text)
}
