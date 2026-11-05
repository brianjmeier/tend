//! Saved Safety decisions (R-460): any agent proposes a dated text, and the person's press on the
//! Safety gate's board saves, discards or revokes it. A saved one is the person's word for what its
//! text says until it ends or is revoked. The decisions are this toolset's store alone, so the
//! gate's tools and the reviewer's read one owner.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::wire::Done;
use tend_sdk::{Answer, At, Cx, Hand, Refusal, RefusalKind, SessionId};

const KEY: &str = "decision:";
/// The longest text a decision holds.
pub const MAX_TEXT: usize = 2_000;

/// One decision as the store keeps it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Decision {
    pub id: String,
    pub text: String,
    pub proposed_at: At,
    pub until: At,
    pub proposed_by: SessionId,
    pub saved_at: Option<At>,
    pub revoked_at: Option<At>,
}

impl Decision {
    /// Saved, not revoked, and not yet ended at `now`.
    #[must_use]
    pub fn in_force(&self, now: At) -> bool {
        self.saved_at.is_some() && self.revoked_at.is_none() && self.until > now
    }
}

/// What waits for the person's press, and what is in force now.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Decisions {
    pub proposed: Vec<Decision>,
    pub in_force: Vec<Decision>,
}

/// What the person's press does to a decision.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Act {
    Save,
    Discard,
    Revoke,
}

fn refusal(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

/// Every decision kept but one whose text is not plain: kept before the check, it is neither drawn
/// for the person nor listed for a reviewer.
fn all(cx: &Cx) -> Vec<Decision> {
    let keys = cx.store().keys().into_iter().filter(|key| key.starts_with(KEY));
    let kept = keys.filter_map(|key| serde_json::from_value::<Decision>(cx.store().get(&key)?).ok());
    kept.filter(|decision| plain(&decision.text)).collect()
}

fn keep(cx: &Cx, decision: &Decision) -> Result<(), Refusal> {
    let value = serde_json::to_value(decision).map_err(|error| refusal(RefusalKind::Invalid, error.to_string()))?;
    cx.store().put(&format!("{KEY}{}", decision.id), value).map_err(|fault| refusal(RefusalKind::Unreachable, format!("the decision was not kept: {fault:?}")))
}

/// What is proposed and what is in force, oldest first.
#[must_use]
pub fn read(cx: &Cx) -> Decisions {
    let now = cx.world().clock.wall();
    let mut kept = all(cx);
    kept.sort_by_key(|decision| decision.proposed_at);
    Decisions {
        proposed: kept.iter().filter(|decision| decision.saved_at.is_none()).cloned().collect(),
        in_force: kept.into_iter().filter(|decision| decision.in_force(now)).collect(),
    }
}

/// The decision `id` while it is in force.
#[must_use]
pub fn in_force(cx: &Cx, id: &str) -> Option<Decision> {
    let now = cx.world().clock.wall();
    all(cx).into_iter().find(|decision| decision.id == id && decision.in_force(now))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ProposeInput {
    text: String,
    until: At,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DecideInput {
    decision: String,
    act: Act,
}

/// Typographic punctuation a decision may hold beside letters, digits, ASCII and spaces.
const PUNCTUATION: &str = "\u{2013}\u{2014}\u{2018}\u{2019}\u{201C}\u{201D}\u{2026}\u{00B7}\u{2022}";

/// The Hangul fillers, which Unicode counts as letters though nothing shows.
const FILLERS: [char; 4] = ['\u{115F}', '\u{1160}', '\u{3164}', '\u{FFA0}'];

/// Whether the person reads every character of `text` as it is: letters and digits of any script
/// but the fillers, ASCII's printable characters, spaces, line breaks and common punctuation,
/// nothing else. So no control, invisible, tag, variation or bidi character hides in a decision.
#[must_use]
pub fn plain(text: &str) -> bool {
    let shown = |c: char| (c.is_alphanumeric() && !FILLERS.contains(&c)) || c.is_ascii_graphic() || c == ' ' || c == '\n' || PUNCTUATION.contains(c);
    text.chars().all(shown)
}

/// An agent's proposal: grants nothing until the person saves it.
pub(crate) fn propose(cx: &Cx, input: Value) -> Result<Answer, Refusal> {
    let Hand::Session(by) = &cx.caller().who else {
        return Err(refusal(RefusalKind::Denied, "an agent proposes a decision; the person saves it on the Safety gate's board"));
    };
    let asked: ProposeInput =
        serde_json::from_value(input).map_err(|error| refusal(RefusalKind::Invalid, format!("{error}: a proposal is {{\"text\", \"until\"}}")))?;
    let text = asked.text.trim().to_owned();
    if text.is_empty() || text.chars().count() > MAX_TEXT {
        return Err(refusal(RefusalKind::Invalid, format!("a decision says what it grants in 1 to {MAX_TEXT} characters")));
    }
    if !plain(&text) {
        return Err(refusal(RefusalKind::Invalid, "a decision is plain text the person reads whole: letters, digits, punctuation, spaces and line breaks"));
    }
    let now = cx.world().clock.wall();
    if asked.until <= now {
        return Err(refusal(RefusalKind::Invalid, format!("a decision ends in the future: {} has passed", asked.until)));
    }
    let decision = Decision {
        id: format!("dec-{}", cx.world().ids.mint()),
        text,
        proposed_at: now,
        until: asked.until,
        proposed_by: by.clone(),
        saved_at: None,
        revoked_at: None,
    };
    keep(cx, &decision)?;
    Ok(Answer::Done(Done::new("decision", decision.id)))
}

/// Saves, discards or revokes a decision: the Safety gate's own press, never an agent's.
pub(crate) fn decide(cx: &Cx, input: Value) -> Result<Answer, Refusal> {
    if !matches!(cx.caller().who, Hand::Tendy(_) | Hand::Tend) {
        return Err(refusal(RefusalKind::Denied, "only the person's press on the Safety gate's board saves, discards or revokes a decision"));
    }
    let asked: DecideInput = serde_json::from_value(input).map_err(|error| refusal(RefusalKind::Invalid, error.to_string()))?;
    let now = cx.world().clock.wall();
    let found = all(cx).into_iter().find(|decision| match asked.act {
        Act::Save | Act::Discard => decision.id == asked.decision && decision.saved_at.is_none(),
        Act::Revoke => decision.id == asked.decision && decision.in_force(now),
    });
    let Some(mut decision) = found else {
        let waits = if asked.act == Act::Revoke { "is in force" } else { "waits" };
        return Err(refusal(RefusalKind::Unknown { closest: Vec::new() }, format!("no decision {} {waits}", asked.decision)));
    };
    match asked.act {
        Act::Save => decision.saved_at = Some(now),
        Act::Revoke => decision.revoked_at = Some(now),
        Act::Discard => {
            cx.store().remove(&format!("{KEY}{}", decision.id)).map_err(|fault| refusal(RefusalKind::Unreachable, format!("{fault:?}")))?;
            return Ok(Answer::Done(Done::new("discarded", decision.id)));
        }
    }
    keep(cx, &decision)?;
    Ok(Answer::Done(Done::new("decided", decision.id)))
}

/// What is proposed and in force, as the tool answers it.
pub(crate) fn listed(cx: &Cx) -> Answer {
    let Decisions { proposed, in_force } = read(cx);
    Answer::Done(Done::new("proposed", json!(proposed)).with("inForce", json!(in_force)))
}
