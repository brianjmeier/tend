//! The shapes the Gardens model adds to the wire, ahead of any daemon serving them. Every shape
//! refuses a field it does not name, and every id passes one grammar (KI-2). Hand-written fixtures
//! for each shape live in `fixtures/next/`.

pub mod answer;
pub mod ask;
pub mod comment;
pub mod garden;
pub mod ids;
pub mod landing;
pub mod procedures;
pub mod standing;
pub mod state;
pub mod template;
pub mod view;

pub use answer::{Answer, Condition, Done, Hand, MachineFault, MachineReason, Refusal, RefusalKind, RefusalRecord, RefusedKind, Waits, closest};
pub use ask::{Answered, AnsweredBy, Ask, AskField, AskOption, Asker, Question, Wait, Whole, sign_in_host};
pub use comment::{Answering, Letter, Mark, NewComment, Point, Rect, Reply, Thread};
pub use garden::{
    CodeTendy, ERRANDS, EndMet, GARDEN_TEMPLATE, Garden, GardenEnding, GardenNote, GardenOf, GardenPlan, GardenSuggestion, HOME, HOME_SCARF, MachineRead,
    NEW_SAFETY, NEW_SCARVES, NEW_TEMPLATE, NewGarden, NewGardenOn, NoteKind, SAFETY, SafetySetting, ScarfInfo, Skill, TendyState,
};
pub use ids::{
    ActionId, AskId, BoardId, CheckId, ComponentId, GardenId, IdError, ModelId, PageId, ProgramName, RegionId, RoleName, ScarfId, SessionId, SettingId,
    SkillName, TemplateId, TendyId, ThreadId,
};
pub use jiff::tz::TimeZone;
pub use landing::{Landing, LandingReason, LimitThen, ModelChoice, Until, UsageLimitNote};
pub use procedures::{
    AsksAnswer, AsksList, AsksUndo, BoardFilter, BoardOf, BoardsCaptureAnswer, BoardsCaptureListen, BoardsDrawn, BoardsFilter, BoardsLook, BoardsPages,
    BoardsPresence, BoardsSaveFilter, Capture, CaptureAsk, CheckOf, CodeHeld, CommentsReply, CommentsResolve, CommentsSend, CommentsThreads, FileWrite,
    FilesWrite, Filter, FilterOf, GardenPress, GardenSafety, GardenStart, GardensAccept, GardensCreate, GardensCreateOn, GardensDismiss, GardensEnd,
    GardensKeepOpen, GardensList, GardensPress, GardensSafety, GardensSettings, GardensStart, GardensSuggestions, Holdings, HoldingsOf, HomeTendyOf,
    KeptReport, ListedSetting, MachineLink, MachinePress, MachineReports, MachineVerb, MachinesLinks, MachinesPress, MemoryConfigure, MemoryFloor,
    RefusalsDismiss, RefusalsList, ReplyOn, ReportsKept, RunLine, RunOf, RunsCancel, RunsList, ScarfOf, ScarfWords, ScarvesList, ScarvesWords, Sending,
    SessionHosting, SessionOf, SessionsHoldings, SessionsHosting, SessionsLanded, SessionsRevealed, SessionsSpawnOn, SessionsState, SessionsStorage,
    SettingChoice, SettingsList, SettingsWrite, Shot, SpawnOn, StorageLine, StorageSizes, TemplateWriting, TemplatesList, TemplatesWrite, TendiesDrawn,
    TendiesList, TendiesLog, TendiesPress, TendiesStart, TendiesStop, TendyLogKind, TendyLogLine, TendyOf, TendyPress, TendyStart, ThreadOf, UndoOf,
    WorkflowNode, WorkflowNodeState, WorkflowPhase, WorkflowRun, WorkflowShape, WorkflowsRun, WorkflowsView,
};
pub use standing::{
    AutomationsHeld, FenceView, Health, HealthFoot, HealthFootShow, HealthGroup, HealthKind, HealthShow, LadderView, ModelsShow, ModelsView, RungUse,
    WorkingDay,
};
pub use state::{HoldLine, LinkState, WorkState};
pub use template::{Area, AskScope, Component, Owners, Region, SettingsSection, Source, Template, TendyRegion};
pub use view::{
    AskEntry, Board, Card, Chip, Control, Conversation, Desk, Face, Fill, Grid, GridColumn, GridRow, Heading, List, Note, Opens, Page, PageBody, Placed, Press,
    PressGlyph, Progress, Prose, Row, Setting, Stack, Subject, TimeLeft, Tone, View, Word,
};

/// A wall-clock moment on the wire: RFC 3339 in UTC.
pub type At = jiff::Timestamp;

/// What kind of call a program's own tool call is, as the Safety rules file names its lists
/// (`tend.edit`, `tend.read`, ...): a program's port reads each call of its tools as one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum CallKind {
    /// Writes the file its subject names.
    Edit,
    /// Reads the file or folder its subject names.
    Read,
    /// A call to a tool of one of the program's MCP servers.
    Mcp,
    /// Fetches or searches the web.
    Web,
    Other,
}

impl CallKind {
    /// The list the rules file keeps for this kind, under `tend`.
    pub fn key(self) -> &'static str {
        match self {
            CallKind::Edit => "edit",
            CallKind::Read => "read",
            CallKind::Mcp => "mcp",
            CallKind::Web => "web",
            CallKind::Other => "other",
        }
    }
}

/// A `Duration` on the wire: whole milliseconds (`#[serde(with = "tend_wire::next::ms")]`).
pub mod ms {
    use std::time::Duration;

    use serde::{Deserialize, Deserializer, Serializer};

    pub fn serialize<S: Serializer>(duration: &Duration, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_u64(u64::try_from(duration.as_millis()).unwrap_or(u64::MAX))
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Duration, D::Error> {
        u64::deserialize(d).map(Duration::from_millis)
    }
}

/// A file's name as a path or a line of a prompt may hold it: no control or format characters, quotes
/// or brackets, which could forge text there.
pub fn plain_file_name(name: &str) -> String {
    let format_char = |c: char| matches!(c, '\u{AD}' | '\u{61C}' | '\u{200B}'..='\u{200F}' | '\u{2028}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{FEFF}');
    name.chars().filter(|c| !c.is_control() && !format_char(*c) && !matches!(c, '"' | '[' | ']')).collect()
}
