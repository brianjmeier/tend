//! The port every agent program fills (Pi, Claude Code, Codex, OpenCode). A program reaches Tend's
//! tools one way only: the helper, named in its launch as a stdio MCP server by absolute path. Its
//! own commands reach the gate through exactly one hook, the same helper: before each command when
//! the program has a blocking hook, or for each ask when it asks before its commands. A program
//! with neither runs ungated and its capabilities say so. A port only translates its program's
//! traffic into semantic events; D5's assembler makes the transcript of them. `TurnEvents` is every
//! conversation's turn events. `contract` is the suite every adapter passes, `record` keeps the
//! scenarios every port records from a run of the real program, and `FakeProgram`,
//! `FakeTurnEvents` are the fakes.

pub mod calls;
pub mod contract;
mod fake;
mod guidance;
pub mod home;
pub mod models;
pub mod record;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::stream::BoxStream;
use serde::{Deserialize, Serialize};
pub use tend_wire::next::{At, Hand, ModelId, ProgramName, Refusal, RefusalKind, SessionId, Skill, SkillName};
pub use tend_world::{BoxFuture, World};

pub use fake::{FakeProgram, FakeTurnEvents, Step};
pub use guidance::{FILES_GIVE, Guidance};

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

tend_wire::ids! {
    /// A credential by the name the person gave it on this machine.
    CredentialName,
    /// How hard the model thinks, by its program's name for the level.
    Effort,
    /// A window a credential's usage is counted over, by its provider's name for it.
    WindowName,
}

pub trait Program: Send + Sync {
    fn name(&self) -> ProgramName;
    /// What the port's own code implements: its answer to the one program interface.
    fn can(&self) -> Capabilities;
    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>>;
    /// What one message of the program's traffic says, as semantic events: the same whatever came
    /// before it and however often it comes, naming items only as the message does.
    fn translate(&self, message: &str) -> Vec<ProgramEvent>;
    /// How one of the program's own calls, as its hook names it, reads for the gate; `None` for a
    /// program whose calls this port does not read, which its hook then cannot ask about.
    fn own_call(&self, _tool: &str, _input: &serde_json::Value) -> Option<calls::OwnCall> {
        None
    }
    /// How the program runs in an account home Tend adds; `None` for one that runs on no home.
    fn home(&self) -> Option<&'static home::HomeKind> {
        None
    }
    /// The models it offers to run on, each as a route names one, as it answers in `cwd` with no
    /// conversation; why not, in words.
    fn models(&self, _cwd: PathBuf) -> BoxFuture<'_, Result<Vec<ModelId>, String>> {
        let why = format!("{} lists no models", self.name());
        Box::pin(async move { Err(why) })
    }
}

/// What a program can do, as spike 7 found it per program. A port sends its program no request
/// these do not advertise.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Capabilities {
    pub steer: bool,
    pub queue: bool,
    pub follow_up: bool,
    /// The program asks its port before some of its own commands, as it decides, and the port answers
    /// each ask from the plan's hook. What it runs without asking reaches no gate.
    pub own_approval_asks: bool,
    /// Its own commands can wait on a hook's answer.
    pub blocking_hook: bool,
    pub tools_list_changed: bool,
    /// It starts a new conversation from another one's history.
    pub fork: bool,
}

impl Capabilities {
    /// It has a way to the gate for its own commands, a blocking hook or its own asks, so its launch
    /// carries the hook. Only a blocking hook takes every command there.
    pub fn gated(self) -> bool {
        self.blocking_hook || self.own_approval_asks
    }
}

/// One launch. `hook` is `Some` exactly when the program is gated. The program's own setup is read,
/// never written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LaunchPlan {
    /// Where the program works: the person's worktree, which a launch writes nothing into.
    pub cwd: PathBuf,
    /// The conversation's own folder, one Tend owns under its data directory (`Install.data_dir`):
    /// whatever its program reads at launch as a file (an add-on, a plugin, a guidance file, the
    /// skills) is written here, and a launch may clear it first. Whoever builds the plan keeps it
    /// apart from `cwd` either way, and no folder from the data directory down to it is a symlink,
    /// so what a launch clears or writes here never lands in the repository. A port, which cannot
    /// see the data directory, checks only what the plan itself shows.
    pub folder: PathBuf,
    pub guidance: Guidance,
    pub skills: Vec<Skill>,
    pub route: Route,
    pub mcp: McpServer,
    pub hook: Option<Hook>,
    pub resume: Option<Resume>,
    /// The MCP servers this machine declares, by name, which the program launches beside Tend's own.
    pub declared: BTreeMap<String, Declared>,
}

/// An MCP server a machine declares (R-471): every program launches with it beside Tend's own and
/// signs in to it itself; Tend holds no token for it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Declared {
    Remote { url: String },
    Stdio { command: String, args: Vec<String> },
}

/// What a conversation runs on: a program, the credential its limits count against, and the model
/// and effort when the route names them, else the program's own. A launch and a switch carry one,
/// and D11 and D6 keep it as it is.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Route {
    pub program: ProgramName,
    pub credential: Credential,
    pub model: Option<ModelId>,
    pub effort: Option<Effort>,
}

/// What a limit counts against, by its name on this machine and never a secret: a home of the
/// program's own, a tag the program resolves here, or the program's own sign-in.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Credential {
    Home(CredentialName),
    Tag(CredentialName),
    Own,
}

/// The helper inside the app bundle, by absolute path: the same for every program and model.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct McpServer {
    pub command: PathBuf,
    pub args: Vec<String>,
    /// What the helper's environment carries, the session's credential among it. It never rides
    /// in `args`: `ps` shows a process's arguments to every user of the machine.
    pub env: BTreeMap<String, String>,
}

/// The same helper's `hook` job, which asks the gate: a blocking hook runs it before each of the
/// program's commands, and a port runs it for each of its program's own asks. No answer means
/// blocked.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Hook {
    pub command: PathBuf,
    pub args: Vec<String>,
    /// As `McpServer::env`: the hook's environment, never its arguments.
    pub env: BTreeMap<String, String>,
}

/// The program's own handle on a conversation it can resume.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResumeToken(pub String);

/// A launch that carries on from an earlier conversation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Resume {
    /// The same conversation, where it left off.
    Continue(ResumeToken),
    /// A new conversation from that one's history; only a program that advertises `fork` is asked.
    Fork(ResumeToken),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LaunchRefusal {
    /// The program is not installed here, or would not start; the words say which.
    Missing(String),
    /// The plan breaks the port's rules, such as a hook for a program without a blocking one.
    Invalid(String),
}

pub trait Running: Send {
    /// Resolves once the program has the words, or has refused them at once; never later, on an
    /// answer the program sends only once its running step is done: D5 awaits a delivery inline and
    /// takes no stop until it resolves.
    fn deliver(&mut self, d: Delivery) -> BoxFuture<'_, Result<(), DeliveryFault>>;
    /// The program's events from where the last call left off; dropping the stream loses none.
    fn events(&mut self) -> BoxStream<'_, ProgramEvent>;
    /// Interrupts the running turn, which then ends with `TurnEnded`; the program lives on and takes
    /// the next prompt. Between turns it does nothing. Answers what the stop did as the program's own
    /// acknowledgement says, never on the write alone, and with no timer of its own (D5 bounds the
    /// wait): Claude Code's `control_response`, Pi's `response` to its `abort`, Codex's answer to
    /// `turn/interrupt`, an ACP program's `session/prompt` answered `cancelled`.
    ///
    /// The interrupt is sent on the future's first poll, before it waits on the program's answer, so
    /// a stop polled once and dropped has still been sent: D5 sends one so when its grace runs out.
    fn stop(&mut self) -> BoxFuture<'_, Interrupt>;
    /// The program's own process id, for reading what it holds resident; none for a program with
    /// no process of its own here.
    fn pid(&self) -> Option<u32> {
        None
    }

    /// It compacts its context when asked between turns, keeping what a note names.
    fn compacts(&self) -> bool {
        false
    }

    /// Compacts the context between turns, with `keep` as what the summary must hold. It runs as a
    /// turn that ends with `TurnEnded`, reporting `Compacting` and then `SessionReset`, or
    /// `CompactionFailed`. Resolves as `deliver` does; only asked of a program that `compacts`.
    fn compact(&mut self, _keep: String) -> BoxFuture<'_, Result<(), DeliveryFault>> {
        Box::pin(std::future::ready(Err(DeliveryFault::Refused("this program does not compact its context".to_owned()))))
    }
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Delivery {
    pub text: String,
    pub mode: Mode,
    /// Images the person attached, for a program that takes them with its words; a program that
    /// takes none speaks [`Delivery::with_image_paths`] instead of `text`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub images: Vec<InlineImage>,
}

/// An image carried with words.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InlineImage {
    pub mime_type: String,
    pub base64: String,
    /// The line naming where it is saved.
    pub path_line: String,
}

impl Delivery {
    /// The words with a line naming each image's path, for a program that takes no images.
    pub fn with_image_paths(&self) -> String {
        let lines: Vec<&str> = self.images.iter().map(|image| image.path_line.as_str()).collect();
        match lines.is_empty() {
            true => self.text.clone(),
            false => format!("{}\n{}", self.text, lines.join("\n")),
        }
    }

    /// Words that start a turn.
    pub fn prompt(text: impl Into<String>) -> Delivery {
        Delivery { text: text.into(), mode: Mode::Prompt, images: Vec::new() }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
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
    /// The program refused the words at once for a reason of its own, not a running turn (no
    /// model, a request it cannot read), so no turn follows; its own words say why.
    Refused(String),
    /// The program has ended.
    Gone,
}

/// What a running program reports, in order: its traffic as semantic events, nothing more. A port
/// names an item only as its program's traffic does and keeps no account of turns or items; D5's
/// assembler mints ids, orders, dedupes and follows every turn and item. The first event of every
/// launch is `Launched`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum ProgramEvent {
    Launched(Launched),
    /// The conversation a later launch resumes, once the program names it; it may name it again.
    Resumable(ResumeToken),
    TurnStarted,
    ItemOpened {
        item: ItemRef,
        kind: ItemKind,
    },
    /// More of an item's text.
    TextDelta {
        item: ItemRef,
        text: String,
    },
    ItemClosed {
        item: ItemRef,
        outcome: ItemOutcome,
    },
    /// What the program says it used, as it counts it.
    #[serde(rename_all = "camelCase")]
    Usage {
        input_tokens: u64,
        output_tokens: u64,
    },
    /// The program began compacting its context; a `SessionReset` follows once it is done, or a
    /// `CompactionFailed`.
    Compacting,
    /// The program's compaction ended without starting its context over: it failed or was stopped.
    CompactionFailed,
    /// The program's context starts over, as after a compaction or a clear.
    SessionReset,
    /// The model would not answer, for the reason its provider gave.
    ModelRefused(ModelRefusal),
    TurnEnded,
    /// The program ended; `code` is its exit code when it had one.
    Exited {
        code: Option<i32>,
    },
}

/// Why the model would not answer, as its provider reported it: what D6 marks, retries and lands
/// from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum ModelRefusal {
    /// The credential's usage in `window` is spent, until `resets` when the provider said.
    Spent {
        window: WindowName,
        resets: Option<At>,
        /// The provider's own first clause, when it said one (`provider_reason`).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        reason: Option<String>,
    },
    /// A credit or spend limit, which no reset frees.
    SpendLimit,
    /// Too many requests for now, until `resets` when the provider said.
    RateLimited {
        resets: Option<At>,
    },
    Overloaded,
    ServerError,
    /// The credential is signed out, or its key has expired.
    SignedOut,
    /// The model would not answer what it was sent.
    ContentRefused,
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

impl ProgramEvent {
    /// The item this event is about, if it is about one.
    pub fn item(&self) -> Option<&ItemRef> {
        match self {
            ProgramEvent::ItemOpened { item, .. } | ProgramEvent::TextDelta { item, .. } | ProgramEvent::ItemClosed { item, .. } => Some(item),
            _ => None,
        }
    }
}

/// An item of a turn by its program's own name for it, as its traffic carries it.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct ItemRef(pub String);

impl ItemRef {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum ItemKind {
    /// Words the model writes.
    Message,
    /// A call to one of Tend's tools, by the name the program's message gives it.
    Tool { tool: String },
    /// One of the program's own commands.
    Command { line: String },
    /// One of the program's own agents, by the name the program's message gives it, from the start
    /// of its work to its report; a background agent reports after the turn that started it ends.
    Agent { name: String },
}

/// What became of an item.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum ItemOutcome {
    Done,
    /// It never ran: the hook did not let a command run, or could not be asked.
    Blocked {
        why: String,
    },
}

/// The turn events of every conversation. D5 fills it; a switch lands between turns.
pub trait TurnEvents: Send + Sync {
    fn subscribe(&self) -> BoxStream<'static, (SessionId, TurnEvent)>;
    /// Answers once the switch has landed, after `Switched`, or was refused, so one asked mid-turn
    /// answers only after that turn ends: whoever reads these events awaits it apart from them.
    fn switch(&self, s: &SessionId, to: Route) -> BoxFuture<'_, Result<(), Refusal>>;
    /// Interrupts the running turn, and answers once the stop is sent, never waiting for the turn to
    /// end: the gate stops a turn from inside one of its calls.
    fn stop(&self, s: &SessionId, by: Hand) -> BoxFuture<'_, Result<(), Refusal>>;
    /// Tells the session to carry on with a turn its model refused, once it rests.
    fn ask_again(&self, s: &SessionId) -> BoxFuture<'_, Result<(), Refusal>>;
    /// Tells the session's program what changed about it: no turn starts and nothing steers it; the
    /// words go first in the next turn something else starts, and a later notice replaces them.
    fn notify(&self, s: &SessionId, words: String) -> BoxFuture<'_, Result<(), Refusal>>;
    /// Wakes the session with Tend's `words`: a resting one starts a turn on them, a running one takes
    /// them as a turn of their own once it rests, and each wake is its own, so a later one never
    /// replaces one not yet read. With no conversation here they wait in its folder for the next.
    fn wake(&self, s: &SessionId, words: String) -> BoxFuture<'_, Result<(), Refusal>>;
    /// Puts a note in the session's conversation for the person, with `detail` for the app to read.
    fn note(&self, s: &SessionId, text: String, detail: serde_json::Value) -> BoxFuture<'_, Result<(), Refusal>>;
}

/// The most characters of a provider's reason a refusal keeps.
const REASON_AT_MOST: usize = 120;

/// A provider's own first clause of `text`, bounded: what it says a limit is. `None` when the text
/// does not open with words.
pub fn provider_reason(text: &str) -> Option<String> {
    let trimmed = text.trim();
    let cut = [" · ", ". ", "! ", "? ", "\n", "; "].iter().filter_map(|stop| trimmed.find(stop)).min().unwrap_or(trimmed.len());
    let clause = trimmed[..cut].trim_end_matches(['.', '!', '?', ':', ',']).trim();
    if !clause.chars().next().is_some_and(char::is_alphabetic) {
        return None;
    }
    match clause.char_indices().nth(REASON_AT_MOST) {
        None => Some(clause.to_owned()),
        Some((at, _)) => Some(format!("{}…", clause[..at].rsplit_once(' ').map_or(&clause[..at], |(kept, _)| kept))),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TurnEvent {
    Started,
    Ended,
    PersonSaid,
    /// The running turn's program has said nothing for `silent_for`; the stall lasts until `Working`
    /// or `Ended`.
    Stalled {
        silent_for: Duration,
    },
    /// A stalled turn's program spoke again, and the turn runs on.
    Working,
    Compacting,
    Switched(Route),
    Stopped(Hand),
    /// The conversation a later launch continues, each time the program names it; the latest counts.
    Resumable(ResumeToken),
    /// The model would not answer, each time the program reports it: what D6 marks and retries from.
    ModelRefused(ModelRefusal),
}
