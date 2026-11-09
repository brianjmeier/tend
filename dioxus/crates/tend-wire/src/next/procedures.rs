//! The procedures the Gardens model adds to the wire, beside today's in `r#gen`: each takes and
//! answers C2's shapes, refuses a field it does not name (KI-28), and shares no name with a
//! generated one, so one daemon serves both. A marker is its name in Pascal case.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::{
    ActionId, Answer, Answered, Answering, Ask, AskId, CheckId, CodeTendy, Done, Garden, GardenEnding, GardenOf, GardenSuggestion, Hand, Landing, Letter,
    LinkState, NewGarden, NewGardenOn, PageBody, PageId, RefusalRecord, RegionId, ScarfId, ScarfInfo, SessionId, Setting, Subject, Template, TendyId, Thread,
    ThreadId, View, WorkState,
};
use crate::Procedure;
use crate::r#gen::types::{NoInput, SavedCode, SessionsSpawnInput, SpawnAnswer};

/// A setting as Home has it, and whether the person chose its value (for a secret, gave it), so a
/// field reads "default" from `chosen`, never by comparing values.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ListedSetting {
    pub setting: Setting,
    pub chosen: bool,
}

/// A machine this daemon links to, by the name C3's `MachineId` spells, its link's state, and when it
/// last answered; none before it ever has.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MachineLink {
    pub machine: String,
    pub link: LinkState,
    pub seen: Option<super::At>,
}

/// What one machine holds for Tend: its sessions live and archived, the worktrees they hold, and
/// what its sessions and clones take of its disk; or why the machine did not answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum StorageLine {
    Read { machine: String, live: u32, archived: u32, worktrees: u32, sizes: StorageSizes },
    Unread { machine: String, why: String },
}

impl StorageLine {
    pub fn machine(&self) -> &str {
        match self {
            StorageLine::Read { machine, .. } | StorageLine::Unread { machine, .. } => machine,
        }
    }
}

/// The reports of a problem with Tend one machine keeps, or why it did not answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum MachineReports {
    Read { machine: String, reports: Vec<KeptReport> },
    Unread { machine: String, why: String },
}

/// One report as D7 keeps it: the build it was first filed on, the failure it folds on, and how
/// many filings joined it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KeptReport {
    pub number: u32,
    pub title: String,
    pub build: String,
    pub fold: Option<String>,
    pub count: u32,
}

/// The bytes a machine's sessions and clones take, beside its disk's size; or why they were not
/// measured.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum StorageSizes {
    #[serde(rename_all = "camelCase")]
    Measured {
        held_bytes: u64,
        disk_bytes: u64,
    },
    Unmeasured {
        why: String,
    },
}

/// A machine's memory floor: the bytes it keeps free before an agent or a database waits to start,
/// or null for a quarter of its memory. `floorBytes` is required, null and all, so a write that
/// names no floor never resets one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MemoryFloor {
    pub machine: String,
    #[serde(deserialize_with = "Option::deserialize")]
    pub floor_bytes: Option<u64>,
}

/// A board's one filter (KI-27): its search words, the values each facet keeps, and each option's
/// choice (the asks list's sort and group). Every field is required, so a save that leaves one out
/// is refused rather than resetting it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Filter {
    pub text: String,
    pub clauses: BTreeMap<String, Vec<String>>,
    pub options: BTreeMap<String, String>,
}

/// A board, by the subject it opens on, and the filter it keeps.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BoardFilter {
    pub board: Subject,
    pub filter: Filter,
}

/// The board whose filter is read, by the subject it opens on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FilterOf {
    pub board: Subject,
}

/// The answered ask whose answer the person takes back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UndoOf {
    pub ask: AskId,
}

/// The session whose holdings are read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HoldingsOf {
    pub session: SessionId,
}

/// What a session's record holds that the person sees: the board regions it fills and the files it
/// gave, each freed when it ends.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Holdings {
    pub fills: u32,
    pub files: u32,
}

/// The session a read is about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SessionOf {
    pub session: SessionId,
}

/// A session as its header shows it: the name the person reads and the identity revision a
/// `sessions.rename` of it names, whether its program runs, the scarf it wears, the ladder it is
/// pinned to and the ladders its scarf's fence lets a pin name (D11, D6).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionHosting {
    pub display_name: String,
    pub identity_revision: u64,
    pub alive: bool,
    pub scarf: ScarfId,
    pub pinned: Option<String>,
    pub ladders: Vec<String>,
    /// Whether it holds a worktree, so its board has a desk.
    pub worktree: bool,
    /// Whether every command its program runs reaches the gate; if not, its roster row says it runs
    /// ungated.
    pub gated: bool,
}

/// The refused call a dismiss is about, by its check.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CheckOf {
    pub check: CheckId,
}

/// The board a read is about, by the subject it opens on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BoardOf {
    pub board: Subject,
}

/// An ask to capture the board the listening app shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CaptureAsk {
    pub ask: String,
}

/// The app's answer to an ask: its capture, or why it could not take one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Capture {
    pub ask: String,
    pub shot: Shot,
}

/// A capture's PNG bytes in base64, or the app's words for why it took none.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Shot {
    Png(String),
    Refused(String),
}

/// The code Tendy a verb is about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TendyOf {
    pub tendy: TendyId,
}

/// A code Tendy to start: the code-only scarf it wears and the machine it runs on, as C3's
/// `MachineId` spells it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TendyStart {
    pub scarf: ScarfId,
    pub garden: super::GardenId,
    pub machine: String,
}

/// What kind of line a code Tendy's log holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TendyLogKind {
    Did,
    Warning,
    Fault,
}

/// One line of a code Tendy's log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TendyLogLine {
    pub at: super::At,
    pub kind: TendyLogKind,
    pub words: String,
}

/// A scarf, by its id.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ScarfOf {
    pub scarf: ScarfId,
}

/// What a scarf lets its wearer do and the rules it follows, in words.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ScarfWords {
    pub tools: Vec<String>,
    pub rules: Vec<String>,
}

/// The person's press on a linked machine's row: Reconnect dials it now; Restart starts its daemon
/// again once it has stopped; Reload starts it again while it runs, on the build it has staged, and
/// it takes over keeping its sessions; Sync moves it onto the build this daemon runs (TS
/// `connections.rearm`, `host.restart`, `host.reload` and `host.sync`, for a machine).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MachineVerb {
    Reconnect,
    Restart,
    Reload,
    Sync,
}

/// A press on one linked machine, by its name as `machines.links` spells it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MachinePress {
    pub machine: String,
    pub verb: MachineVerb,
}

/// A press on a code Tendy's board: the Tendy, and the action its rules drew with the input drawn
/// for it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TendyPress {
    pub tendy: TendyId,
    pub action: ActionId,
    pub input: serde_json::Value,
}

/// A press the person makes on a garden's board: the tool its action names, with what was drawn
/// for it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GardenPress {
    pub garden: super::GardenId,
    pub action: ActionId,
    pub input: serde_json::Value,
}

/// A file the person writes whole on a session's desk, by its path inside the desk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FileWrite {
    pub session: SessionId,
    pub path: String,
    pub text: String,
}

/// A run the daemon's runtime holds now (D3): a call, a rule run or work R2 handed it, by its id,
/// with what it is and the step it waits on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RunLine {
    pub run: String,
    pub what: String,
}

/// The run a verb is about, by the id `runs.list` names it with.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RunOf {
    pub run: String,
}

/// A workflow script (a pure-literal `const meta = {...}` and a body of `agent()`, `parallel`,
/// `pipeline`, `phase` and `call`) and the arguments it reads as `args` (D33).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WorkflowRun {
    pub source: String,
    pub args: serde_json::Value,
}

/// A workflow run as its code and its last pass draw it: the script's phases, a node per
/// `agent()` call in order, and an edge from each step to one that waited on it (D33).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WorkflowShape {
    pub phases: Vec<WorkflowPhase>,
    pub nodes: Vec<WorkflowNode>,
    pub edges: Vec<(u32, u32)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WorkflowPhase {
    pub name: String,
    pub reached: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WorkflowNode {
    pub step: u32,
    pub scarf: ScarfId,
    pub state: WorkflowNodeState,
}

/// Where a step stands: starting its Tendy, started one, answered from the journal with the one
/// it started before, or refused (or parked) with the answer it had.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum WorkflowNodeState {
    Starting,
    Started { session: SessionId },
    Replayed { session: SessionId },
    Refused { answer: Answer },
}

/// A choice of a setting, in `garden` (`home` for Home's), of the whole setting or the place `path`
/// names inside it. Null on the whole setting clears the choice.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SettingChoice {
    pub garden: super::GardenId,
    pub id: super::SettingId,
    pub path: Vec<String>,
    pub value: serde_json::Value,
}

/// `settings.list`: Home's settings, every one declared, secrets and fences among them, a secret's
/// value always null.
pub struct SettingsList;

impl crate::sealed::Sealed for SettingsList {}
impl Procedure for SettingsList {
    const NAME: &'static str = "settings.list";
    type Input = NoInput;
    type Output = Vec<ListedSetting>;
}

/// `machines.links`: each machine this daemon links to.
pub struct MachinesLinks;

impl crate::sealed::Sealed for MachinesLinks {}
impl Procedure for MachinesLinks {
    const NAME: &'static str = "machines.links";
    type Input = NoInput;
    type Output = Vec<MachineLink>;
}

/// `sessions.storage`: the storage line of each machine this daemon reaches, its own among them.
pub struct SessionsStorage;

impl crate::sealed::Sealed for SessionsStorage {}
impl Procedure for SessionsStorage {
    const NAME: &'static str = "sessions.storage";
    type Input = NoInput;
    type Output = Vec<StorageLine>;
}

/// `memory.configure`: sets a machine's memory floor, on the keys the TS daemon's handler of that
/// name takes, answering what it set.
pub struct MemoryConfigure;

impl crate::sealed::Sealed for MemoryConfigure {}
impl Procedure for MemoryConfigure {
    const NAME: &'static str = "memory.configure";
    type Input = MemoryFloor;
    type Output = Done;
}

/// `boards.saveFilter`: keeps a board's one filter, in place of the one it kept before.
pub struct BoardsSaveFilter;

impl crate::sealed::Sealed for BoardsSaveFilter {}
impl Procedure for BoardsSaveFilter {
    const NAME: &'static str = "boards.saveFilter";
    type Input = BoardFilter;
    type Output = Done;
}

/// `boards.filter`: the filter a board keeps, null until one is saved.
pub struct BoardsFilter;

impl crate::sealed::Sealed for BoardsFilter {}
impl Procedure for BoardsFilter {
    const NAME: &'static str = "boards.filter";
    type Input = FilterOf;
    type Output = Option<Filter>;
}

/// `asks.undo`: takes the person's answer back while its Undo lasts, so the ask is open again.
pub struct AsksUndo;

impl crate::sealed::Sealed for AsksUndo {}
impl Procedure for AsksUndo {
    const NAME: &'static str = "asks.undo";
    type Input = UndoOf;
    type Output = Done;
}

/// `sessions.holdings`: what a live or ended session's record still holds of its board fills and
/// given files; a session no record holds is refused.
pub struct SessionsHoldings;

impl crate::sealed::Sealed for SessionsHoldings {}
impl Procedure for SessionsHoldings {
    const NAME: &'static str = "sessions.holdings";
    type Input = HoldingsOf;
    type Output = Holdings;
}

/// A procedure the Gardens model adds, `NAME` taking `Input` and answering `Output`.
macro_rules! procedure {
    ($(#[$doc:meta])* $marker:ident, $name:literal, $input:ty, $output:ty) => {
        $(#[$doc])*
        pub struct $marker;

        impl crate::sealed::Sealed for $marker {}
        impl Procedure for $marker {
            const NAME: &'static str = $name;
            type Input = $input;
            type Output = $output;
        }
    };
}

procedure!(
    /// `templates.list`: every template a board opens on, the five shipped ones among them (D14).
    TemplatesList, "templates.list", NoInput, Vec<Template>
);
procedure!(
    /// `templates.write`: the person keeps a template of their own; no session or Tendy reaches it (D14).
    TemplatesWrite, "templates.write", TemplateWriting, Done
);
procedure!(
    /// `gardens.start`: the person's New garden as the dialog fills it: a garden, its Safety setting and
    /// the template it opens on. No session or Tendy reaches it, and a template that does not exist makes no garden (D20).
    GardensStart, "gardens.start", GardenStart, Done
);
procedure!(
    /// `gardens.list`: every garden, Home first (D20).
    GardensList, "gardens.list", NoInput, Vec<Garden>
);
procedure!(
    /// `gardens.create`: the person's New garden; no session or Tendy reaches it (D20).
    GardensCreate, "gardens.create", NewGarden, Done
);
procedure!(
    /// `gardens.createOn`: the person's New garden on the machine it will live on: that machine keeps it.
    GardensCreateOn, "gardens.createOn", NewGardenOn, Done
);
procedure!(
    /// `gardens.end`: the person closes or deletes a garden, ending every session in it (D20).
    GardensEnd, "gardens.end", GardenEnding, Done
);
procedure!(
    /// `gardens.settings`: what a garden may choose for itself as it reads there, `chosen` when the
    /// choice is its own (D13).
    GardensSettings, "gardens.settings", GardenOf, Vec<ListedSetting>
);
procedure!(
    /// `settings.write`: the person chooses a setting at Home or for one garden (D13).
    SettingsWrite, "settings.write", SettingChoice, Done
);
procedure!(
    /// `gardens.safety`: the person switches a garden's Safety setting, and every garden made inside
    /// it follows, each named first (D20).
    GardensSafety, "gardens.safety", GardenSafety, Done
);
procedure!(
    /// `gardens.keepOpen`: the person's "Keep it open" on a garden whose end was said to be met (D20).
    GardensKeepOpen, "gardens.keepOpen", GardenOf, Done
);
procedure!(
    /// `gardens.press`: the person presses what its plan drew, as the person, in that garden.
    GardensPress, "gardens.press", GardenPress, Answer
);
procedure!(
    /// `gardens.suggestions`: the gardens Tendies suggest, waiting for the person (D20).
    GardensSuggestions, "gardens.suggestions", NoInput, Vec<GardenSuggestion>
);
procedure!(
    /// `gardens.accept`: the person's "Create it": the suggested garden is made (D20).
    GardensAccept, "gardens.accept", GardenOf, Done
);
procedure!(
    /// `gardens.dismiss`: the person's "Not now": the suggestion goes (D20).
    GardensDismiss, "gardens.dismiss", GardenOf, Done
);
procedure!(
    /// `scarves.list`: every scarf compiled in, agents' and code-only ones alike.
    ScarvesList, "scarves.list", NoInput, Vec<ScarfInfo>
);
procedure!(
    /// `tendies.list`: every code Tendy this daemon started, stopped ones too (D24).
    TendiesList, "tendies.list", NoInput, Vec<CodeTendy>
);
procedure!(
    /// `tendies.start`: starts a code Tendy wearing a code-only scarf on a machine, or answers the
    /// one that already wears it there (D24); the answer is D24's whole.
    TendiesStart, "tendies.start", TendyStart, Answer
);
procedure!(
    /// `tendies.drawn`: what each code Tendy here drew on its own board, by Tendy and region (D21).
    TendiesDrawn, "tendies.drawn", NoInput, std::collections::BTreeMap<super::TendyId, std::collections::BTreeMap<RegionId, View>>
);
procedure!(
    /// `home.tendy`: the session that tends Home, none while no Tendy stands there (R2).
    HomeTendyOf, "home.tendy", NoInput, Option<super::SessionId>
);
procedure!(
    /// `tendies.press`: the person presses an action on a code Tendy's board; the answer says how
    /// its rules ended, a park as queued (D24).
    TendiesPress, "tendies.press", TendyPress, Answer
);
procedure!(
    /// `machines.press`: the person's Reconnect, Restart, Reload or Sync of a linked machine (D16).
    MachinesPress, "machines.press", MachinePress, Answer
);
procedure!(
    /// `tendies.log`: what a code Tendy did, oldest first (D24).
    TendiesLog, "tendies.log", TendyOf, Vec<TendyLogLine>
);
procedure!(
    /// `scarves.words`: a scarf's tools and rules in words.
    ScarvesWords, "scarves.words", ScarfOf, ScarfWords
);
procedure!(
    /// `tendies.stop`: the person stops a code Tendy, which stays stopped across a handover (D24).
    TendiesStop, "tendies.stop", TendyOf, Answer
);
procedure!(
    /// `sessions.state`: what a live session is doing now, as its roster row has it (D11).
    SessionsState, "sessions.state", SessionOf, WorkState
);
procedure!(
    /// `sessions.landed`: a live session's one landing record: on its route as asked, or where it
    /// went, why and until when (D6).
    SessionsLanded, "sessions.landed", SessionOf, Landing
);
procedure!(
    /// `boards.drawn`: what fills each region of a board now, by its region (D21).
    BoardsDrawn, "boards.drawn", BoardOf, BTreeMap<RegionId, View>
);
procedure!(
    /// `boards.presence`: whose hands have a board open, in the order they opened it (D21).
    BoardsPresence, "boards.presence", BoardOf, Vec<Hand>
);
procedure!(
    /// `boards.look`: the person has a board open, renewed while it stays open (D21).
    BoardsLook, "boards.look", BoardOf, Done
);
procedure!(
    /// `boards.captureListen`: the app shows a board and waits for an ask to capture it, answered
    /// with none once the wait is over, when it listens again (D21).
    BoardsCaptureListen, "boards.captureListen", BoardOf, Option<CaptureAsk>
);
procedure!(
    /// `boards.captureAnswer`: the app's capture of the board an ask named, as a PNG, or why it
    /// took none (D21).
    BoardsCaptureAnswer, "boards.captureAnswer", Capture, Done
);
procedure!(
    /// `reports.kept`: the reports of a problem with Tend this machine and each it links to keep (D7).
    ReportsKept, "reports.kept", NoInput, Vec<MachineReports>
);
procedure!(
    /// `asks.list`: the asks open on this machine whose askers are still here (D27).
    AsksList, "asks.list", NoInput, Vec<Ask>
);
procedure!(
    /// `asks.answer`: the person answers one open ask here; it goes to its asker once its Undo
    /// passes, and the answer says until when (D27).
    AsksAnswer, "asks.answer", Answering, Answered
);
procedure!(
    /// `refusals.list`: each command or call the safety gate refused, newest first (D28).
    RefusalsList, "refusals.list", NoInput, Vec<RefusalRecord>
);
procedure!(
    /// `refusals.dismiss`: the person dismisses a refused call; `refusals.list` keeps it, marked
    /// dismissed (D28).
    RefusalsDismiss, "refusals.dismiss", CheckOf, Done
);
procedure!(
    /// `sessions.hosting`: what a session's header shows of it: its name and identity revision,
    /// whether it runs, its scarf, its pin and the ladders it may be pinned to (D11, D6).
    SessionsHosting, "sessions.hosting", SessionOf, SessionHosting
);
procedure!(
    /// `files.write`: the person writes a file whole on a session's desk, making its folders (D29).
    FilesWrite, "files.write", FileWrite, Done
);
procedure!(
    /// `sessions.revealed`: the latest file a session's agent revealed to the person on its desk,
    /// null before its first (D29).
    SessionsRevealed, "sessions.revealed", SessionOf, Option<String>
);
procedure!(
    /// `runs.list`: every run this daemon's runtime holds now, calls, rule runs and workflow passes
    /// alike (D3).
    RunsList, "runs.list", NoInput, Vec<RunLine>
);
procedure!(
    /// `runs.cancel`: the person cancels a run where it waits; it ends `Gone`, with every call it
    /// waits on, and a call forwarded to another machine ends there too (D3, D10).
    RunsCancel, "runs.cancel", RunOf, Done
);
procedure!(
    /// `workflows.run`: the calling session runs a workflow script to its end as its own (D33,
    /// in D30's isolate); the answer is D33's whole, naming the run.
    WorkflowsRun, "workflows.run", WorkflowRun, Answer
);
procedure!(
    /// `workflows.view`: a workflow run as its code and its last pass draw it (D33).
    WorkflowsView, "workflows.view", RunOf, WorkflowShape
);
procedure!(
    /// `code.held`: what a session saved with `code.save`, sources and all, by name: the person's
    /// read, since no session reads another's (D30).
    CodeHeld, "code.held", SessionOf, Vec<SavedCode>
);
procedure!(
    /// `sessions.spawnOn`: the person's spawn on the machine it names, this one or one it links to
    /// (D16), answered as that machine's `sessions.spawn`.
    SessionsSpawnOn, "sessions.spawnOn", SpawnOn, SpawnAnswer
);

procedure!(
    /// `boards.pages`: the body of each page a board's session drew, by its page (D21).
    BoardsPages, "boards.pages", BoardOf, BTreeMap<PageId, PageBody>
);
procedure!(
    /// `comments.send`: the person's Send hands one recipient its letter: every comment on pages
    /// that session drew goes to it as one message, and each becomes a thread (D31).
    CommentsSend, "comments.send", Sending, Done
);
procedure!(
    /// `comments.reply`: the person replies on a thread, and the reply goes to its session (D31).
    CommentsReply, "comments.reply", ReplyOn, Done
);
procedure!(
    /// `comments.resolve`: the person resolves a thread; it and its mark no longer show (D31).
    CommentsResolve, "comments.resolve", ThreadOf, Done
);
procedure!(
    /// `comments.threads`: every thread on the pages of a board, resolved ones among them (D31).
    CommentsThreads, "comments.threads", BoardOf, Vec<Thread>
);

/// The letter the person's Send hands one recipient.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Sending {
    pub letter: Letter,
}

/// A reply on a thread.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReplyOn {
    pub thread: ThreadId,
    pub body: String,
}

/// The thread a verb is about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ThreadOf {
    pub thread: ThreadId,
}

/// A spawn on a machine, by the name C3's `MachineId` spells.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TemplateWriting {
    pub template: super::Template,
}

/// A garden the person starts, with what only they choose: never part of [`super::NewGarden`], which a
/// Tendy's suggestion carries.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GardenStart {
    pub new: super::NewGarden,
    pub safety: super::SafetySetting,
    pub template: super::TemplateId,
}

/// The person's switch of a garden's Safety setting, with the gardens inside it they were shown it
/// carries.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GardenSafety {
    pub garden: super::GardenId,
    pub safety: super::SafetySetting,
    /// Every garden made inside it, at any depth, whose setting the switch changes, as the person was
    /// shown them: a switch naming any other list is refused, so nothing changes that they did not read.
    pub carries: Vec<super::GardenId>,
}

/// The person's spawn in a garden on a machine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SpawnOn {
    pub machine: String,
    pub garden: super::GardenId,
    pub spawn: SessionsSpawnInput,
}
