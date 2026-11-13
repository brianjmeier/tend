//! The daemon's shared session types and the ports that cross daemon modules, so no module waits on
//! another to learn them: the sessions module fills the roster, owner state and lookup; the
//! registry fills the scarf book; admission, the gate and the runtime fill `Admit`, `Judge` and
//! `Checker`; the daemon root builds `McpTools`, `Verbs` and `Words`.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tend_wire::next::{
    Answer, Ask, AskId, At, CallKind, CheckId, ComponentId, GardenId, Hand, NewGarden, NoteKind, PageBody, PageId, Refusal, RegionId, RoleName, ScarfId,
    SessionId, Source, TemplateId, ThreadId, View, WorkState,
};
use tend_world::MachineId;
use tokio::sync::watch;

use crate::{BoxFuture, Brief, Caller, MonitorId, MonitorSpec, Scarf, Schema, ToolId, Work};

/// One session as the roster knows it.
#[derive(Debug, Clone, PartialEq)]
pub struct RosterEntry {
    pub id: SessionId,
    pub callsign: String,
    pub scarf: ScarfId,
    pub garden: GardenId,
    pub host: MachineId,
    /// The worktree the session works in on its host, if it holds one: its pushes go from here.
    pub worktree: Option<PathBuf>,
    pub state: WorkState,
    /// The session that started this one, if any; parents make the tree.
    pub parent: Option<SessionId>,
}

/// Every session: what it wears, where it runs, its state, and the tree its parents make.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Roster {
    pub entries: Vec<RosterEntry>,
}

impl Roster {
    /// The session whose id is `id`, never one whose callsign reads like it: how a caller, or any
    /// session handed on as an id, is resolved.
    pub fn get(&self, id: &SessionId) -> Option<&RosterEntry> {
        self.entries.iter().find(|entry| &entry.id == id)
    }

    /// The session `r` names, by id, by callsign or by an id's head (`named`): what a person or an
    /// agent typed. None when it names more than one (`ambiguous`).
    pub fn find(&self, r: &SessionRef) -> Option<&RosterEntry> {
        match self.named(r)[..] {
            [only] => Some(only),
            _ => None,
        }
    }

    /// Why `r` names no one session when it names several here, in words that name them all.
    pub fn ambiguous(&self, r: &SessionRef) -> Option<String> {
        let named = self.named(r);
        (named.len() > 1).then(|| {
            let each: Vec<String> = named.iter().map(|entry| format!("{} ({})", entry.callsign, entry.id)).collect();
            format!("{} names {} sessions: {}. Name one by its full id.", r.as_str(), named.len(), each.join(", "))
        })
    }

    fn named(&self, r: &SessionRef) -> Vec<&RosterEntry> {
        let ids = sessions_named(r, self.entries.iter().map(|entry| (&entry.id, entry.callsign.as_str())));
        ids.into_iter().filter_map(|id| self.get(id)).collect()
    }

    /// The sessions beside `of`, itself left out: those whose work it may read (`reads`), and its
    /// helpers at any depth, which stand in its own garden and those below it.
    pub fn peers(&self, of: &SessionId) -> Vec<&RosterEntry> {
        let Some(own) = self.get(of) else { return Vec::new() };
        let below: BTreeSet<&SessionId> = self.tree(of).into_iter().map(|entry| &entry.id).collect();
        self.entries.iter().filter(|entry| entry.id != *of && (Roster::reads(&own.scarf, &own.garden, &entry.garden) || below.contains(&entry.id))).collect()
    }

    /// Whether a hand wearing `scarf` and standing in `stands` may read the work done in `garden`:
    /// its own garden's, or every garden's for Home's Tendy alone, which oversees them all. Any other
    /// session standing in Home reads only Home's.
    #[must_use]
    pub fn reads(scarf: &ScarfId, stands: &GardenId, garden: &GardenId) -> bool {
        stands == garden || (*stands == crate::wire::HOME && *scarf == crate::wire::HOME_SCARF)
    }

    /// Every session below `root`: its children, theirs, and so on, each once, even where a bad row
    /// makes the parents loop.
    pub fn tree(&self, root: &SessionId) -> Vec<&RosterEntry> {
        let (mut seen, mut below, mut parents) = (BTreeSet::from([root]), Vec::new(), vec![root]);
        while let Some(parent) = parents.pop() {
            for child in self.entries.iter().filter(|entry| entry.parent.as_ref() == Some(parent)) {
                if seen.insert(&child.id) {
                    below.push(child);
                    parents.push(&child.id);
                }
            }
        }
        below
    }
}

/// The fewest characters after an id's `s-` that may name a session by the id's head alone.
const HEAD_AT_LEAST: usize = 8;

/// A callsign as it is compared: the same name whatever its case, and whether a space or a hyphen
/// joins its words.
pub fn callsign_key(callsign: &str) -> String {
    callsign.to_lowercase().split([' ', '-']).filter(|word| !word.is_empty()).collect::<Vec<_>>().join(" ")
}

/// The ids among `known` (each id with its callsign) that `r` names, each once: the session whose
/// id it is or whose callsign it is however it is written, else, when it is `s-` and eight characters or more, every one whose id
/// starts with it.
pub fn sessions_named<'a>(r: &SessionRef, known: impl IntoIterator<Item = (&'a SessionId, &'a str)>) -> Vec<&'a SessionId> {
    let r = r.as_str();
    let called = callsign_key(r);
    let is_head = r.strip_prefix("s-").is_some_and(|rest| rest.chars().count() >= HEAD_AT_LEAST);
    let (mut exact, mut heads) = (Vec::new(), Vec::new());
    for (id, callsign) in known {
        if id.as_str() == r || callsign_key(callsign) == called {
            exact.push(id);
        } else if is_head && id.as_str().starts_with(r) {
            heads.push(id);
        }
    }
    let mut named = if exact.is_empty() { heads } else { exact };
    named.sort();
    named.dedup();
    named
}

/// A session as someone named it: its id, its callsign, or its id's head.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct SessionRef(String);

impl SessionRef {
    pub fn new(text: impl Into<String>) -> SessionRef {
        SessionRef(text.into())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl From<&SessionId> for SessionRef {
    fn from(id: &SessionId) -> SessionRef {
        SessionRef(id.as_str().to_owned())
    }
}

/// Something an owner holds, which decides what its calls may touch (KI-5).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Held {
    Folder(PathBuf),
    /// A managed repository, by its remote.
    Repository(String),
    /// A thread or a comment (`node`) on an item the owner works on (`item`).
    Thread {
        item: String,
        node: String,
    },
}

/// What each owner holds. The tree is the roster's.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct OwnerState {
    pub held: BTreeMap<SessionId, Vec<Held>>,
}

impl OwnerState {
    pub fn holds(&self, owner: &SessionId, held: &Held) -> bool {
        self.held.get(owner).is_some_and(|all| all.contains(held))
    }
}

pub trait SessionLookup: Send + Sync {
    fn find(&self, r: &SessionRef) -> Option<RosterEntry>;
    fn watch(&self) -> watch::Receiver<Arc<Roster>>;

    /// Whether `r`, an id or a callsign, names a session that has ended, until its archive is
    /// swept. The roster lists no such session, so a reference to it is refused `Gone`, never
    /// `Unknown` (KI-A).
    fn ended(&self, r: &SessionRef) -> bool;

    /// The session whose id is `id`, as the roster has it now (`Roster::get`).
    fn get(&self, id: &SessionId) -> Option<RosterEntry> {
        self.watch().borrow().get(id).cloned()
    }

    /// Why `r` names no one session, when it names several, in words that name them. `find`
    /// answers none for such a name.
    fn ambiguous(&self, r: &SessionRef) -> Option<String> {
        self.watch().borrow().ambiguous(r)
    }
}

/// What a session was told by those it works for: the brief it was started with, none when the
/// person started it, and each line the person typed in it, oldest first.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Told {
    pub brief: Option<Brief>,
    pub said: Vec<Said>,
}

/// One line the person typed, whole, with the agent message it answered when one came between it
/// and the line before. Mail, agent text and a program's task notices are never a line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Said {
    pub line: String,
    pub answered: Option<String>,
    pub at: At,
}

/// What each live session was told.
pub trait Words: Send + Sync {
    /// A session that has ended is refused `Gone`, one the roster never listed `Unknown`, naming
    /// the closest it lists.
    fn told(&self, session: &SessionId) -> BoxFuture<'_, Result<Told, Refusal>>;
}

/// The compiled scarves and tools: each scarf by its id, and the input each tool takes, which
/// `tools/list` shows.
pub trait ScarfBook: Send + Sync {
    fn scarf(&self, s: &ScarfId) -> Option<&Scarf>;
    /// Every scarf the book holds, in id order, so a refusal of one it lacks names the closest.
    fn scarves(&self) -> Vec<&ScarfId>;
    fn input(&self, tool: &ToolId) -> Option<Schema>;
}

/// A call on its way to a tool: admitted, then gated, then run.
#[derive(Debug, Clone, PartialEq)]
pub struct Call {
    pub caller: Caller,
    pub tool: ToolId,
    pub input: Value,
}

/// A call admission let through, on its way to the gate: its caller as owner state has it now,
/// read on this call and never taken from the call's own copy (KI-4). The gated call and the
/// tool's `Cx` are built from it.
#[derive(Debug, Clone, PartialEq)]
pub struct Admitted {
    pub caller: Caller,
}

pub trait Admit: Send + Sync {
    fn admit(&self, call: &Call) -> Result<Admitted, Refusal>;
}

/// A call the gate judges: a program's own command or call of one of its own tools, or a call to
/// one of Tend's tools.
#[derive(Debug, Clone, PartialEq)]
pub struct GatedCall {
    pub check: CheckId,
    pub caller: Caller,
    pub gated: Gated,
    pub at: At,
    /// Who made the call: its caller, or a monitor its caller set, repeating its check. Only the
    /// runtime sets it, never a call's own input.
    pub made_by: MadeBy,
}

/// Who made a gated call. A monitor's exact repeat of a read is code running a check the gate
/// allowed as its caller's when the monitor was added (D23), so the gate decides it in code, the
/// rules' deny standing (Brian, 2026-11-05: "yes to both"); `McpTools::check` says which repeats
/// are.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MadeBy {
    Caller,
    Monitor(MonitorId),
}

impl GatedCall {
    /// A call its caller made, as a tool or a test builds one to classify or judge.
    pub fn by_caller(check: CheckId, caller: Caller, gated: Gated, at: At) -> GatedCall {
        GatedCall { check, caller, gated, at, made_by: MadeBy::Caller }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Gated {
    Command {
        line: String,
        cwd: PathBuf,
    },
    Tool {
        tool: ToolId,
        input: Value,
    },
    /// A call of one of the program's own tools, by the program's name for it, as its port reads it:
    /// the kind of call the rules judge it as and what they match (a path, a URL or the whole
    /// call; `None` when the call names it unreadably, which no rule allows), made in the session's
    /// folder `cwd`.
    Program {
        tool: String,
        input: Value,
        kind: CallKind,
        subject: Option<String>,
        cwd: PathBuf,
    },
}

impl Gated {
    /// The tool called and its input, Tend's or the program's own; `None` for a command.
    pub fn tool(&self) -> Option<(&str, &Value)> {
        match self {
            Gated::Command { .. } => None,
            Gated::Tool { tool, input } => Some((tool.as_str(), input)),
            Gated::Program { tool, input, .. } => Some((tool, input)),
        }
    }
}

/// What a gated call may do, and why, which the gate's journal and the hook's answer carry; an allow
/// also carries the person's own words it rests on, when it rests on any. One that cannot be had is
/// `Unavailable`, and the gate fails closed on it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verdict {
    Allow { reason: String, by: Hand, words: Option<Quoted> },
    Refuse { reason: String, by: Hand },
    Unavailable { why: String },
}

/// The tool that settles a check: only a scarf picking it reaches `Cx::verdict`, from its rules or
/// through the tool itself.
pub const VERDICT_TOOL: ToolId = ToolId::from_static("safety.verdict");

/// What a reviewer settles a check with, through `Cx::verdict`. It names no hand: the host stamps
/// the settling caller's.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Settle {
    Allow { reason: String, words: Option<Quoted> },
    Refuse { reason: String },
}

impl Settle {
    /// The verdict this settles a check with, given by `by`.
    pub fn by(self, by: Hand) -> Verdict {
        match self {
            Settle::Allow { reason, words } => Verdict::Allow { reason, by, words },
            Settle::Refuse { reason } => Verdict::Refuse { reason, by },
        }
    }
}

/// The allow a call the gate judged runs under: why, whose hand gave it (the person's when they
/// let a refused call run once), and the person's own words it rests on, when it rests on any.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Allowed {
    pub reason: String,
    pub by: Hand,
    pub words: Option<Quoted>,
}

/// The person's own typed words, quoted from the session they typed them in, named by its id. An
/// allow carries them here: a tool reads them from this field, never from a reason's text, and
/// checks the session is the one it acts for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Quoted {
    pub session: SessionId,
    pub quote: String,
}

/// The gate's answer: a verdict, or, once its wait is over with none, that it is still deciding. A
/// pending call did not run and is not refused; its verdict comes later. Only the gate answers
/// pending: a checker answers, and a reviewer settles, a verdict.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Judgment {
    Verdict(Verdict),
    Pending { why: String },
}

impl From<Verdict> for Judgment {
    fn from(verdict: Verdict) -> Judgment {
        Judgment::Verdict(verdict)
    }
}

pub trait Judge: Send + Sync {
    fn judge(&self, call: GatedCall) -> BoxFuture<'_, Judgment>;

    /// The verdict on `check`, a call that stopped waiting while it was still being decided, once
    /// the checker gives it, for a caller that runs the call itself then: it leaves no pass behind.
    /// `None` when nothing still decides that check.
    fn late<'a>(&'a self, check: &'a CheckId) -> BoxFuture<'a, Option<Verdict>> {
        let _ = check;
        Box::pin(async { None })
    }
}

/// Asks the scarf whose rule answers the judge event.
pub trait Checker: Send + Sync {
    fn check(&self, call: GatedCall) -> BoxFuture<'_, Verdict>;
}

/// One tool as MCP's `tools/list` shows it.
#[derive(Debug, Clone, PartialEq)]
pub struct Listed {
    pub id: ToolId,
    pub input: Schema,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct ToolListing {
    pub tools: Vec<Listed>,
}

pub trait McpTools: Send + Sync {
    fn list(&self, caller: &SessionId) -> ToolListing;
    fn call(&self, caller: &SessionId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer>;
    /// `call`, made by a monitor repeating the check its caller set (D23). The gated call is the
    /// monitor's only when it is the call the first check passed and its tool only reads; any
    /// other is the caller's, judged as every call is.
    fn check(&self, caller: &SessionId, repeat: &Repeat, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer>;
}

/// A monitor's repeat of its check, with the call its first check passed through the gate.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Repeat {
    pub monitor: MonitorId,
    pub allowed: CallHash,
}

/// A tool call as the gate saw it, its tool and its input, whatever order the input's fields came in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CallHash(String);

impl CallHash {
    pub fn of(tool: &ToolId, input: &Value) -> CallHash {
        let mut hash = Sha256::new();
        hash.update(tool.as_str().as_bytes());
        hash.update([0]);
        hash.update(canonical(input).to_string().as_bytes());
        CallHash(hash.finalize().iter().map(|byte| format!("{byte:02x}")).collect())
    }
}

fn canonical(value: &Value) -> Value {
    match value {
        Value::Object(fields) => {
            let sorted: BTreeMap<&String, Value> = fields.iter().map(|(name, field)| (name, canonical(field))).collect();
            Value::Object(sorted.into_iter().map(|(name, field)| (name.clone(), field)).collect())
        }
        Value::Array(items) => Value::Array(items.iter().map(canonical).collect()),
        other => other.clone(),
    }
}

/// A verb the runtime hands on to the module that owns it. A start's `garden` is where it stands:
/// the caller's own for what a session starts (`Caller::starts_in`), or one at or above the
/// caller's for a garden's own work (`Cx::start_in`); its `once` is the caller's key for it
/// (`Cx::start_once`), which the spawn's commit keeps with the session.
#[derive(Debug, Clone, PartialEq)]
pub enum Verb {
    HandOff {
        garden: GardenId,
        to: RoleName,
        work: Work,
    },
    Start {
        garden: GardenId,
        scarf: ScarfId,
        brief: Brief,
        once: Option<String>,
    },
    End {
        session: SessionId,
        why: String,
    },
    Ask(Ask),
    Withdraw {
        ask: AskId,
        why: String,
    },
    Close {
        ask: AskId,
        why: String,
        answered_elsewhere: Option<String>,
    },
    Mail {
        to: SessionId,
        body: String,
    },
    Draw {
        region: RegionId,
        view: View,
    },
    /// Fills a region of the caller's own board with a page it wrote, by its id with its body.
    Page {
        region: RegionId,
        page: PageId,
        body: PageBody,
    },
    /// Replies on a comment thread on the caller's own page (D31).
    Reply {
        thread: ThreadId,
        body: String,
    },
    /// Resolves a comment thread on the caller's own page (D31).
    Resolve {
        thread: ThreadId,
    },
    /// What a Tendy says of gardens, for the person to act on (D20).
    Gardens(GardensCall),
    /// Saves to or reads the person's library (D14).
    Library(LibraryCall),
    /// A read of every machine's code Tendies and log groups.
    Machines,
    Monitor(MonitorSpec),
    Unmonitor {
        monitor: MonitorId,
    },
    /// A start's ask of the machine's memory floor (D16), under the caller's own key.
    Memory(MemoryCall),
    /// What a session asks for itself: its desk, its workflows, what those beside it did.
    Session(SessionCall),
}

/// What only a session asks, as itself. A read of another session reaches only one in its own
/// garden (`Roster::peers`).
#[derive(Debug, Clone, PartialEq)]
pub enum SessionCall {
    /// The person gets a copy of the file at this absolute path (D29).
    Give { path: PathBuf },
    /// Shows the person this file of its own desk (D29).
    Reveal { file: String },
    /// Starts a workflow script (D33): answers its run at once, and its end arrives by mail.
    RunWorkflow { source: String, args: Value },
    /// One bounded page of a session's conversation (D5).
    Transcript { session: SessionRef, page: TranscriptPage },
    /// A session's board in words (D21).
    Board { session: SessionRef },
    /// A session's board as the app showing it draws it, kept as a PNG file the answer names (D21).
    BoardImage { session: SessionRef },
    /// Files a report of a problem with Tend itself, which D7 folds into one naming the same failure.
    Report { title: String, tried: String, happened: String, expected: String, evidence: Vec<String> },
    /// Compacts its own conversation once its running turn rests, keeping `keep`, then carries on
    /// from that note (D5).
    Compact { keep: String },
}

/// Which page of a conversation: the newest, or the one on either side of a page's cursor.
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TranscriptPage {
    Recent,
    Older(String),
    Newer(String),
}

/// What a Tendy may say of gardens. Neither makes nor closes one: only the person does.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GardensCall {
    /// Suggests a garden that opens on `template`: "Create it" or "Not now".
    SuggestOn { new: NewGarden, template: TemplateId, why: String },
    /// Says a garden's end condition holds: "Confirm and close" or "Keep it open".
    EndMet { garden: GardenId, why: String },
    /// Keeps a note on a garden's board.
    Note { garden: GardenId, kind: NoteKind, text: String },
    /// Reads a garden as its board shows it: what it is for, its plan, its notes and who works in it.
    Read { garden: GardenId },
}

/// What a garden's Tendy saves from its own board into the person's library, or reads of it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LibraryCall {
    /// The whole board as a template called `name`: each region keeps its live source, and
    /// `sources` names the one each region the caller drew on shows.
    SaveTemplate { name: String, sources: BTreeMap<RegionId, Source> },
    /// One region as a component called `name`; `source` names what it shows when the caller drew on it.
    SaveComponent { region: RegionId, name: String, source: Option<Source> },
    /// Places the component `component` on `region` of the caller's own board, showing its live source.
    Place { region: RegionId, component: ComponentId },
    /// Adds the component `component` to `template`, one saved from the caller's garden.
    Join { component: ComponentId, template: TemplateId },
    /// What the library holds.
    List,
}

/// What a scarf asks of the machine's memory floor (D16) for one start it keys: TS's
/// `tend.memory.ask`, `settle`, `withdraw` and `ahead` (`packages/tend/src/catalogue.ts:34-37`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MemoryCall {
    /// May the start go ahead now? Asked again while it waits in the line; answers `admitted` and,
    /// while it waits, `ahead`, how many starts go before it.
    Ask { key: String, bytes: u64 },
    /// The admitted start's work runs: the machine counts what it holds from now on.
    Settle { key: String },
    /// The start no longer wants to run: it leaves the line.
    Withdraw { key: String },
    /// Something waits on the agent start `key`: it goes before every other.
    Ahead { key: String },
}

/// The verbs other modules own: hand-offs, starts, ends, asks, withdrawals, mail, draws, and
/// monitors added and removed. The runtime hands each on with its caller as owner state has it
/// (KI-4).
pub trait Verbs: Send + Sync {
    fn act<'a>(&'a self, caller: &'a Caller, verb: Verb) -> BoxFuture<'a, Answer>;

    /// The monitors `caller` added that still run, as the module that runs them has them now.
    fn monitors(&self, caller: &Caller) -> Vec<(MonitorId, MonitorSpec)>;
}
