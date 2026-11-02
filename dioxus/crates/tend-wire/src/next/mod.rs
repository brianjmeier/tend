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
pub mod state;
pub mod template;
pub mod view;

pub use answer::{Answer, Condition, Done, Hand, MachineFault, MachineReason, Refusal, RefusalKind, RefusalRecord, RefusedKind, Waits, closest};
pub use ask::{Answered, AnsweredBy, Ask, AskOption, Asker, Question, Wait, Whole};
pub use comment::{Answering, Letter, Mark, NewComment, Point, Rect, Reply, Thread};
pub use garden::{CodeTendy, Garden, ScarfInfo, Skill, TendyState};
pub use ids::{
    ActionId, AskId, BoardId, CheckId, GardenId, IdError, ModelId, PageId, ProgramName, RegionId, RoleName, ScarfId, SessionId, SettingId, SkillName,
    TemplateId, TendyId, ThreadId,
};
pub use jiff::tz::TimeZone;
pub use landing::{Landing, LandingReason, ModelChoice, Until};
pub use procedures::{
    AsksAnswer, AsksList, AsksUndo, BoardFilter, BoardOf, BoardsDrawn, BoardsFilter, BoardsPresence, BoardsSaveFilter, FileWrite, FilesWrite, Filter, FilterOf,
    GardensList, Holdings, HoldingsOf, ListedSetting, MachineLink, MachinesLinks, MemoryConfigure, MemoryFloor, RefusalsList, RunLine, RunOf, RunsCancel,
    RunsList, ScarvesList, SessionOf, SessionsHoldings, SessionsLanded, SessionsRevealed, SessionsSpawnOn, SessionsState, SessionsStorage, SettingsList,
    SpawnOn, StorageLine, TemplatesList, TendiesList, TendiesPress, TendiesStart, TendiesStop, TendyOf, TendyPress, TendyStart, UndoOf, WorkflowNode,
    WorkflowNodeState, WorkflowPhase, WorkflowRun, WorkflowShape, WorkflowsRun, WorkflowsView,
};
pub use state::{HoldLine, LinkState, WorkState};
pub use template::{Area, AskScope, Region, SettingsSection, Source, Template};
pub use view::{
    AskEntry, Board, Card, Chip, Control, Conversation, Desk, Face, Fill, Grid, GridColumn, GridRow, Heading, List, Note, Opens, Page, PageBody, Press,
    Progress, Prose, Row, Setting, Stack, Subject, Terminal, TimeLeft, View,
};

/// A wall-clock moment on the wire: RFC 3339 in UTC.
pub type At = jiff::Timestamp;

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
