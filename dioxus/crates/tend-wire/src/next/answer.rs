//! What a tool, press or rule answers, whose hand did something, and the gate's refusal record.

use std::fmt;
use std::time::Duration;

use serde::de::Error as _;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Value};

use super::{AskId, At, CheckId, GardenId, ScarfId, SessionId, TendyId};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Answer {
    Done(Done),
    Queued(Condition),
    Refused(Refusal),
}

impl Answer {
    /// What a done answer says, else the answer whole: a typed wrapper hands a queued or refused call
    /// back as it came, so its rule ends parked on a queued one, never failed (KI-15).
    pub fn into_done(self) -> Result<Done, Answer> {
        match self {
            Answer::Done(done) => Ok(done),
            answer => Err(answer),
        }
    }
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

/// Whose hand did something: the person, an agent's session, a code Tendy, Tend itself, or another
/// machine.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Hand {
    Person,
    Session(SessionId),
    Tendy(TendyId),
    Tend,
    /// A call forwarded over another machine's authenticated link acts as that machine, named as
    /// `tend_world::MachineId` spells it (as `MachineFault::id` is).
    Machine(String),
}

/// What queued work waits for, in plain words, and on what, typed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Condition {
    pub waits_for: String,
    pub on: Waits,
}

/// What a queued answer waits on: the person's answer to the ask the daemon minted (its id is how
/// the asker withdraws it), someone to hold a role, a session to be ready for mail, the same mail
/// already being delivered, the gate's verdict, the person turning automations on (work Tend would
/// do on its own, held while they are off), or whatever an authored tool or rule names.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Waits {
    Ask(AskId),
    Role,
    Session,
    Delivery,
    Gate,
    Automations,
    Authored,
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
    /// A call forwarded to another machine got no answer from it.
    Machine(MachineFault),
}

/// The names an `Unknown` refusal offers as `closest`: up to three of `live`, those sharing the
/// longest start with `name` first, ties in the order given.
pub fn closest<'a>(name: &str, live: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    let shared = |other: &str| name.chars().zip(other.chars()).take_while(|(a, b)| a == b).count();
    let mut ranked: Vec<&str> = live.into_iter().collect();
    ranked.sort_by_key(|other| std::cmp::Reverse(shared(other)));
    ranked.into_iter().take(3).map(str::to_owned).collect()
}

/// A forwarded call's failure as it crosses the wire: the machine, the procedure, why, and how long
/// the call waited. `id` is the machine's name as `tend_world::MachineId` spells it; this crate
/// depends on nothing, so it carries the text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MachineFault {
    pub id: String,
    pub procedure: String,
    pub reason: MachineReason,
    #[serde(with = "super::ms")]
    pub waited: Duration,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "reason", rename_all = "camelCase", deny_unknown_fields)]
pub enum MachineReason {
    SignedOut,
    Unreachable,
    Refused {
        why: String,
    },
    /// Sent, unanswered within the deadline; it may have run.
    Deadline,
}

/// The one wording: it names that machine and the procedure, never the caller's own daemon.
impl fmt::Display for MachineFault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let MachineFault { id, procedure, reason, waited } = self;
        match reason {
            MachineReason::SignedOut => write!(f, "{id} is signed out, so {procedure} did not reach it; sign in to {id} again"),
            MachineReason::Unreachable => write!(f, "the link to {id} is down, so {procedure} got no answer"),
            MachineReason::Refused { why } => write!(f, "{id} refused {procedure}: {why}"),
            MachineReason::Deadline => write!(f, "{id} did not answer {procedure} within {} s; it may have run", waited.as_secs()),
        }
    }
}

impl std::error::Error for MachineFault {}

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
