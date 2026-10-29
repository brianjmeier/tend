//! What a tool, press or rule answers, who work is addressed to, and the gate's refusal record.

use serde::de::Error as _;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Value};

use super::{At, CheckId, GardenId, RoleName, ScarfId, SessionId, TendyId};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Answer {
    Done(Done),
    Queued(Condition),
    Refused(Refusal),
}

/// A success, as the named fields that say what happened. There is no unit-like success (KI-3):
/// a `Done` holds at least one field, so one that says nothing can neither be built nor decoded.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Done(Map<String, Value>);

impl Done {
    pub fn new(field: impl Into<String>, value: impl Into<Value>) -> Done {
        Done(Map::from_iter([(field.into(), value.into())]))
    }

    #[must_use]
    pub fn with(mut self, field: impl Into<String>, value: impl Into<Value>) -> Done {
        self.0.insert(field.into(), value.into());
        self
    }

    pub fn fields(&self) -> &Map<String, Value> {
        &self.0
    }
}

impl<'de> Deserialize<'de> for Done {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let fields = Map::deserialize(d)?;
        match fields.is_empty() {
            true => Err(D::Error::custom("a done answer must say what happened (KI-3)")),
            false => Ok(Done(fields)),
        }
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
