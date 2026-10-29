//! The port every agent program fills (Pi, Claude Code, Codex, OpenCode). A program reaches Tend's
//! tools one way only: the helper, named in its launch as a stdio MCP server by absolute path. Its
//! own commands wait on exactly one hook, the same helper, when the program has a blocking hook;
//! without one it runs ungated and its capabilities say so. `TurnEvents` is every conversation's
//! turn events. `contract` is the suite every adapter passes, `record` writes event fixtures from a
//! run of the real program, and `FakeProgram`, `FakeTurnEvents` are the fakes.

pub mod contract;
mod fake;
mod guidance;
pub mod record;

use std::path::PathBuf;
use std::time::Duration;

use futures::stream::BoxStream;
use serde::{Deserialize, Serialize};
pub use tend_wire::next::{At, Hand, LandingReason, ModelChoice, ModelId, ProgramName, Refusal, RefusalKind, SessionId, Until};
pub use tend_world::{BoxFuture, World};

pub use fake::{FakeProgram, FakeTurnEvents, Step};
pub use guidance::{FILES_GIVE, Guidance, GuidanceItem};

pub trait Program: Send + Sync {
    fn name(&self) -> ProgramName;
    fn can(&self) -> Capabilities;
    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>>;
}

/// What a program can do, as spike 7 found it per program.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Capabilities {
    pub steer: bool,
    pub queue: bool,
    pub follow_up: bool,
    pub own_approval_asks: bool,
    /// Its own commands can wait on a hook's answer. Without one the program runs ungated.
    pub blocking_hook: bool,
    pub tools_list_changed: bool,
}

/// One launch. `hook` is `Some` exactly when the program has a blocking hook. The program's own
/// setup is read, never written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LaunchPlan {
    pub cwd: PathBuf,
    pub guidance: Guidance,
    pub skills: Vec<Skill>,
    pub model: ModelChoice,
    pub mcp: McpServer,
    pub hook: Option<Hook>,
    pub resume: Option<ResumeToken>,
}

/// The helper inside the app bundle, by absolute path: the same for every program and model.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct McpServer {
    pub command: PathBuf,
    pub args: Vec<String>,
}

/// The same helper's `hook` job. Every command of the program waits on it; no answer means blocked.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Hook {
    pub command: PathBuf,
    pub args: Vec<String>,
}

/// A skill written into the conversation's own folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Skill {
    pub name: String,
    pub body: String,
}

/// The program's own handle on a conversation it can resume.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResumeToken(pub String);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LaunchRefusal {
    /// The program is not installed here, or would not start; the words say which.
    Missing(String),
    /// The plan breaks the port's rules, such as a hook for a program without a blocking one.
    Invalid(String),
}

pub trait Running: Send {
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>>;
    /// The program's events from where the last call left off; dropping the stream loses none.
    fn events(&mut self) -> BoxStream<'_, ProgramEvent>;
    /// Interrupts the running turn, which then ends with `TurnEnded`; the program lives on and takes
    /// the next prompt. Between turns it does nothing. Answers what the stop did.
    fn stop(&mut self) -> BoxFuture<'_, Interrupt>;
}

/// What a stop did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Interrupt {
    /// The running turn is interrupted and ends with `TurnEnded`.
    Accepted,
    /// No turn was running, so nothing changed.
    NothingRunning,
    /// The program would not interrupt its turn, which runs on; the words say why.
    Refused(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Delivery {
    pub text: String,
    pub mode: Mode,
}

impl Delivery {
    /// Words that start a turn.
    pub fn prompt(text: impl Into<String>) -> Delivery {
        Delivery { text: text.into(), mode: Mode::Prompt }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// Starts a turn; the program must be between turns.
    Prompt,
    /// Into the running turn.
    Steer,
    /// After the running turn.
    Queue,
    FollowUp,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeliveryFault {
    /// Mid-turn, the program takes no prompt; send it again once the turn ends.
    Busy,
    /// The program cannot take this mode.
    Unsupported(Mode),
    /// The program has ended.
    Gone,
}

/// What a running program reports, in order. The first event of every launch is `Launched`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum ProgramEvent {
    Launched(Launched),
    TurnStarted,
    Said {
        text: String,
    },
    /// A call to one of Tend's tools, and the MCP server it went through.
    ToolCalled {
        through: McpServer,
        tool: String,
    },
    /// One of the program's own commands, and what became of it.
    Command {
        line: String,
        outcome: CommandOutcome,
    },
    /// The model would not answer: its budget is spent, it is rate limited, or signed out.
    ModelRefused {
        reason: LandingReason,
        until: Until,
    },
    TurnEnded,
    /// The program ended; `code` is its exit code when it had one.
    Exited {
        code: Option<i32>,
    },
}

/// The launch as the program received it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Launched {
    /// Tend's guidance where the model reads it, as rendered by `Guidance::render`.
    pub guidance: String,
    /// Where the program's MCP client puts Tend's tools, as its own setup reports it.
    pub tools_at: String,
    pub mcp: McpServer,
    pub hook: Option<Hook>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum CommandOutcome {
    Ran,
    Blocked { why: String },
}

/// The turn events of every conversation. D5 fills it; a switch lands between turns.
pub trait TurnEvents: Send + Sync {
    fn subscribe(&self) -> BoxStream<'static, (SessionId, TurnEvent)>;
    fn switch(&self, s: &SessionId, to: ModelChoice) -> BoxFuture<'_, Result<(), Refusal>>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TurnEvent {
    Started,
    Ended,
    PersonSaid,
    Stalled { silent_for: Duration },
    Compacting,
    Switched(ModelChoice),
    Stopped(Hand),
}
