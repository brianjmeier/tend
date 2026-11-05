//! Scarves: a pick of tools plus rules; what a rule wakes on and how its run ends; and what a
//! Tendy hands on (briefs, work, monitors).

use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tend_wire::next::{ActionId, Answer, Answered, At, Condition, Hand, Refusal, ScarfId, SessionId, TemplateId, WorkState};

use crate::{BoxFuture, Cx, GatedCall, MonitorId, RuleId, SecretDecl, SettingDecl, Skill, ToolId};

/// Every `scarves/*` crate exports `pub fn scarf() -> Scarf`. A scarf names no model ladder:
/// Home's ladders name the scarves they serve. Nor does it write the briefs its wearer receives:
/// what its wearer needs for any work, whoever sends it, is in its `skills`, each with its body,
/// which every launch, a revive's among them, writes into the conversation's own folder; a brief
/// is a first prompt, which compaction may summarise.
#[derive(Clone)]
pub struct Scarf {
    pub id: ScarfId,
    pub code_only: bool,
    pub tools: Vec<ToolId>,
    pub rules: Vec<Arc<dyn Rule>>,
    pub skills: Vec<Skill>,
    pub settings: Vec<SettingDecl>,
    pub secrets: Vec<SecretDecl>,
    pub template: TemplateId,
    /// The scarves the helpers its wearer starts may wear, often just itself: what the wearer's own
    /// garden picks, where its helpers stand. Empty when its wearer starts none.
    pub helpers: Vec<ScarfId>,
}

pub trait Rule: Send + Sync {
    fn id(&self) -> RuleId;
    /// What this rule does, as a Tendy's board lists it.
    fn says(&self) -> String {
        self.id().to_string()
    }
    fn wakes_on(&self) -> &[EventKind];
    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome>;
}

/// How a rule run ended. A park waits on a condition its wearer cannot change, and is never the
/// work's failure (KI-15); a crash is the run's own code panicking, never a refusal it hands on,
/// so a Tendy's one restart counts crashes alone.
#[derive(Debug, Clone, PartialEq)]
pub enum Outcome {
    Settled,
    Parked(Condition),
    Failed(Refusal),
    /// The words its host logged once for the panic: which run, and the panic's message.
    Crashed(String),
}

/// How a run that ends on an answer ends: done settles it, queued parks it on the same condition,
/// refused fails it.
impl From<Answer> for Outcome {
    fn from(answer: Answer) -> Outcome {
        match answer {
            Answer::Done(_) => Outcome::Settled,
            Answer::Queued(condition) => Outcome::Parked(condition),
            Answer::Refused(refusal) => Outcome::Failed(refusal),
        }
    }
}

/// What wakes a rule.
#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    /// The wearer started, or started again after a restart.
    Started,
    /// A moment a schedule asked for arrived.
    Tick { at: At },
    /// Mail reached the wearer.
    Mail { from: Hand, body: String },
    /// One of the wearer's buttons was pressed.
    Pressed { action: ActionId, input: Value, by: Hand },
    /// An ask the wearer raised was answered.
    Answered(Answered),
    /// A session's state changed.
    SessionChanged { session: SessionId, state: WorkState },
    /// The gate asks the wearer to judge a call.
    Judge(GatedCall),
    /// One of the wearer's monitors fired.
    Monitor { monitor: MonitorId, value: Value },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum EventKind {
    Started,
    Tick,
    Mail,
    Pressed,
    Answered,
    SessionChanged,
    Judge,
    Monitor,
}

impl Event {
    pub fn kind(&self) -> EventKind {
        match self {
            Event::Started => EventKind::Started,
            Event::Tick { .. } => EventKind::Tick,
            Event::Mail { .. } => EventKind::Mail,
            Event::Pressed { .. } => EventKind::Pressed,
            Event::Answered(_) => EventKind::Answered,
            Event::SessionChanged { .. } => EventKind::SessionChanged,
            Event::Judge(_) => EventKind::Judge,
            Event::Monitor { .. } => EventKind::Monitor,
        }
    }
}

/// What a start or a hand-off tells the receiving Tendy: the work, as its sender writes it; the
/// receiving scarf writes none. A brief names only tools the receiving scarf picks: a start or
/// hand-off whose brief `names` another is refused.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Brief {
    pub text: String,
}

impl Brief {
    pub fn new(text: impl Into<String>) -> Brief {
        Brief { text: text.into() }
    }

    /// Whether the brief names `tool`: in code style (`` `push` ``) or, for an id that is more than
    /// one plain lowercase word (`hours.now`, `closeTunnel`), as any whole word.
    pub fn names(&self, tool: &ToolId) -> bool {
        let id = tool.as_str();
        let is_plain_word = id.bytes().all(|b| b.is_ascii_lowercase());
        let mut words = self.text.split(|c: char| !(c.is_ascii_alphanumeric() || ".:_-".contains(c))).map(|word| word.trim_end_matches(['.', ':', '_', '-']));
        self.text.contains(&format!("`{id}`")) || (!is_plain_word && words.any(|word| word == id))
    }
}

/// Work handed to a role: its title, as boards show it, the brief its holder reads, and the report
/// of the agent it is about, when one comes with it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Work {
    pub title: String,
    pub brief: Brief,
    pub report: Option<Report>,
}

/// An agent's own words about the work (why it is stuck, say), handed on as data beside the brief:
/// never part of the brief or checked as one, and shown as that agent's words.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Report(String);

impl Report {
    /// The most characters a report keeps; the rest is cut when it is built.
    pub const MAX_CHARS: usize = 2000;

    pub fn new(words: impl Into<String>) -> Report {
        Report(words.into().chars().take(Report::MAX_CHARS).collect())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// A monitor any Tendy may add: when it fires, and what it does then.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MonitorSpec {
    pub when: When,
    pub then: Then,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum When {
    /// Once, at a moment.
    At(At),
    /// On a schedule.
    Every(#[serde(with = "tend_wire::next::ms")] Duration),
    /// Every `every`, call `tool` with `input`, and fire when its answer differs from the one
    /// before. The first check runs when the monitor is added, with no answer before it (KI-E).
    Check {
        #[serde(with = "tend_wire::next::ms")]
        every: Duration,
        tool: ToolId,
        input: Value,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Then {
    /// Mail `body` to the session `to`, waking it if it rests.
    Wake { to: SessionId, body: String },
}
