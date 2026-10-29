//! What a tool, press or rule answers, who work is addressed to, and the gate's refusal record.

use serde::de::Error as _;
use serde::ser::Error as _;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;

use super::{At, CheckId, GardenId, RoleName, ScarfId, SessionId, TendyId};

/// What happened. There is no unit-like success (KI-3): a `Done` that carries nothing (null, a
/// boolean, or an empty object, list or string) neither encodes nor decodes.
#[derive(Debug, Clone, PartialEq)]
pub enum Answer {
    Done(Value),
    Queued(Condition),
    Refused(Refusal),
}

impl Answer {
    /// A `Done` that carries nothing, which no caller may be handed as a success (KI-3).
    pub fn says_nothing(&self) -> bool {
        matches!(self, Answer::Done(value) if says_nothing(value))
    }
}

/// Whose hand did something: the person, an agent's session, a code Tendy, or Tend itself.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Hand {
    Person,
    Session(SessionId),
    Tendy(TendyId),
    Tend,
}

/// What queued work waits for, in plain words.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Condition {
    pub waits_for: String,
}

/// Why something cannot run, typed, with the plain words the person reads.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Refusal {
    pub kind: RefusalKind,
    pub why: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum RefusalKind {
    /// Nothing answers to that name; `closest` lists the live names nearest to it.
    Unknown {
        closest: Vec<String>,
    },
    Unreachable,
    Gone,
    Denied,
    Invalid,
}

/// Who work or mail goes to, parsed at the edge (KI-A): a role or the person is never looked up
/// as a session, and a bare string is not an address.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Address {
    Session(SessionId),
    Role(RoleName),
    Person,
}

/// One command or call the safety gate refused, as the app renders it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RefusalRecord {
    pub check: CheckId,
    pub session: SessionId,
    pub garden: GardenId,
    pub scarf: ScarfId,
    pub kind: RefusedKind,
    pub subject: String,
    pub reason: String,
    pub at: At,
    pub dismissed: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RefusedKind {
    /// A program's own command, judged through its hook.
    Command,
    /// A call to one of Tend's tools.
    Tool,
}

const EMPTY_DONE: &str = "a done answer must say what happened (KI-3)";

fn says_nothing(value: &Value) -> bool {
    match value {
        Value::Null | Value::Bool(_) => true,
        Value::String(text) => text.is_empty(),
        Value::Array(items) => items.is_empty(),
        Value::Object(fields) => fields.is_empty(),
        Value::Number(_) => false,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum Borrowed<'a> {
    Done(&'a Value),
    Queued(&'a Condition),
    Refused(&'a Refusal),
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
enum Owned {
    Done(Value),
    Queued(Condition),
    Refused(Refusal),
}

impl Serialize for Answer {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        match self {
            Answer::Done(value) if says_nothing(value) => Err(S::Error::custom(EMPTY_DONE)),
            Answer::Done(value) => Borrowed::Done(value).serialize(s),
            Answer::Queued(condition) => Borrowed::Queued(condition).serialize(s),
            Answer::Refused(refusal) => Borrowed::Refused(refusal).serialize(s),
        }
    }
}

impl<'de> Deserialize<'de> for Answer {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        match Owned::deserialize(d)? {
            Owned::Done(value) if says_nothing(&value) => Err(D::Error::custom(EMPTY_DONE)),
            Owned::Done(value) => Ok(Answer::Done(value)),
            Owned::Queued(condition) => Ok(Answer::Queued(condition)),
            Owned::Refused(refusal) => Ok(Answer::Refused(refusal)),
        }
    }
}
