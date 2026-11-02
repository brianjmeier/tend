//! The procedures the Gardens model adds to the wire, beside today's in `r#gen`: each takes and
//! answers C2's shapes, refuses a field it does not name (KI-28), and shares no name with a
//! generated one, so one daemon serves both. A marker is its name in Pascal case.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::{AskId, Done, LinkState, SessionId, Setting, Subject};
use crate::Procedure;
use crate::r#gen::types::NoInput;

/// A setting as Home has it, and whether the person chose its value (for a secret, gave it), so a
/// field reads "default" from `chosen`, never by comparing values.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ListedSetting {
    pub setting: Setting,
    pub chosen: bool,
}

/// A machine this daemon links to, by the name C3's `MachineId` spells, and its link's state.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MachineLink {
    pub machine: String,
    pub link: LinkState,
}

/// What one machine's sessions take up: those live, those archived, and the worktrees they hold.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StorageLine {
    pub machine: String,
    pub live: u32,
    pub archived: u32,
    pub worktrees: u32,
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
