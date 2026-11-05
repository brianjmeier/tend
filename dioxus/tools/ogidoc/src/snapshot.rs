//! Ogidoc's state as its server answers `/api/state`: the plan's lines, boxes, threads and
//! choices, the last turn, and whose turn it is.

use serde::Deserialize;
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub name: String,
    #[serde(default)]
    pub plan_path: String,
    pub turn: u64,
    pub lines: Vec<Line>,
    #[serde(default)]
    pub boxes: Vec<PlanBox>,
    #[serde(default)]
    pub threads: Vec<Thread>,
    #[serde(default)]
    pub choices: Vec<Choice>,
    #[serde(default)]
    pub last: Option<Last>,
    #[serde(default)]
    pub working: bool,
    #[serde(default)]
    pub activity: Vec<String>,
    #[serde(default)]
    pub can_undo: bool,
    #[serde(default)]
    pub done: bool,
    #[serde(default)]
    pub finished: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Line {
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct PlanBox {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub lines: Vec<Line>,
    #[serde(default)]
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Thread {
    pub id: String,
    #[serde(default)]
    pub line: usize,
    #[serde(default)]
    pub resolved: bool,
    #[serde(default)]
    pub messages: Vec<Message>,
}

/// One message on a thread: `by` is `h` for the person and `a` for the agent.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Message {
    #[serde(default)]
    pub by: String,
    #[serde(default)]
    pub text: String,
}

impl Thread {
    /// What the agent said on it, oldest first.
    pub fn agent_said(&self) -> impl Iterator<Item = &str> {
        self.messages.iter().filter(|message| message.by == "a").map(|message| message.text.as_str())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Choice {
    pub id: String,
    #[serde(default)]
    pub line: usize,
    #[serde(default)]
    pub current: usize,
    #[serde(default)]
    pub options: Vec<Vec<OptionLine>>,
}

/// An option's line, as Ogidoc writes it: its text, or a line with its text.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(untagged)]
pub enum OptionLine {
    Text(String),
    Line { text: String },
}

impl OptionLine {
    pub fn text(&self) -> &str {
        match self {
            OptionLine::Text(text) | OptionLine::Line { text } => text,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Last {
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub commit: Option<String>,
    #[serde(default)]
    pub error: Option<String>,
}

impl Snapshot {
    /// The person's turn: nobody is taking one and the plan is not finished.
    pub fn persons_turn(&self) -> bool {
        !self.working && !self.finished
    }
}

/// Ogidoc's state from what its server answered.
///
/// # Errors
/// When it has no name, turn or plan lines, in words.
pub fn decode(value: Value) -> Result<Snapshot, String> {
    serde_json::from_value(value).map_err(|error| format!("Ogidoc's state is not one this tool reads: {error}"))
}
