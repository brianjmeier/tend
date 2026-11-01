//! The procedures the Gardens model adds to the wire, beside today's in `r#gen`: each takes and
//! answers C2's shapes, refuses a field it does not name (KI-28), and shares no name with a
//! generated one, so one daemon serves both. A marker is its name in Pascal case.

use serde::{Deserialize, Serialize};

use super::{LinkState, Setting};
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
