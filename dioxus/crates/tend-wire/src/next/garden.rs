//! Gardens, the scarves they hold, and code Tendies.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::{AskId, At, GardenId, RoleName, ScarfId, SkillName, TendyId};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Garden {
    pub id: GardenId,
    pub name: String,
    pub goal: String,
    pub end_condition: String,
    pub end_met: bool,
    pub scarves: Vec<ScarfId>,
}

/// A garden the person makes: what it is called and for, when it is done, the scarves it picks
/// beside Home's, and the scarf each of its roles is held in. Its id comes from its name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewGarden {
    pub name: String,
    pub goal: String,
    pub end_condition: String,
    pub scarves: Vec<ScarfId>,
    pub roles: BTreeMap<RoleName, ScarfId>,
}

/// A garden the person closes or deletes, and why; every session in it ends for that reason.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GardenEnding {
    pub garden: GardenId,
    pub why: String,
}

/// A scarf as the app shows it: its ring colour slot, whether it runs with no model, and whether
/// every garden can pick it (base) or only the garden that made it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScarfInfo {
    pub id: ScarfId,
    pub name: String,
    pub slot: u8,
    pub code_only: bool,
    pub base: bool,
}

/// A skill a scarf ships (C5's `Scarf.skills`) and a launch carries (C6's `LaunchPlan.skills`): its
/// body, the whole `SKILL.md`, is written into the conversation's own folder under its name, one
/// lowercase path segment, so only inside that folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Skill {
    pub name: SkillName,
    pub body: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CodeTendy {
    pub id: TendyId,
    pub name: String,
    pub scarf: ScarfId,
    pub state: TendyState,
}

/// A code Tendy's health, explicit rather than inferred: after its one restart it is `Stopped`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase", deny_unknown_fields)]
pub enum TendyState {
    Working { word: String },
    Restarting { since: At },
    Outage { cause: String, since: At, failed: u32 },
    Stopped { since: At },
    WaitingOnYou { ask: AskId, since: At },
}
