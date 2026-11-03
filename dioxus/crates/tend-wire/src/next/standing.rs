//! What stands now, as Home and Settings read it: the models (D6's ladders and Home's fences, and
//! the models on offer), the daemon's health (its build, its links, D7's log groups), and the work
//! held while Home's automations are off (D3).

use serde::{Deserialize, Serialize};

use super::{At, ListedSetting, MachineLink, ScarfId};
use crate::Procedure;
use crate::r#gen::types::{NoInput, PairedPhoneView};

/// A ladder as Settings › Models shows it: its rungs in words, best first, and the scarves it serves.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LadderView {
    pub name: String,
    pub rungs: Vec<String>,
    pub serves: Vec<ScarfId>,
}

/// A scarf's fence (`fence.<scarf>` in Home's settings) and each ladder crossing it, as D6 words it,
/// remedy and all.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FenceView {
    pub scarf: ScarfId,
    pub fence: ListedSetting,
    pub crossings: Vec<String>,
}

/// Settings › Models: Home's ladders, each scarf's fence, and the models on offer as
/// `program: provider/model`, the catalog as it last read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ModelsView {
    pub ladders: Vec<LadderView>,
    pub fences: Vec<FenceView>,
    pub offered: Vec<String>,
}

/// What a log group is: a fault, a refusal, a late beat, a busy minute, or cut-off work (a warning).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HealthKind {
    Fault,
    Refused,
    Stall,
    Busy,
    Warning,
}

/// One of D7's log groups: one kind, reason and subject, how often and when, and its last words.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HealthGroup {
    pub kind: HealthKind,
    pub reason: String,
    pub subject: String,
    pub count: u32,
    pub first: At,
    pub last: At,
    pub words: String,
}

/// The daemon's health: its build, each machine it links to, and its log groups.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Health {
    pub build: String,
    pub links: Vec<MachineLink>,
    pub groups: Vec<HealthGroup>,
}

/// `models.view`: Settings › Models as it stands (D6).
pub struct ModelsShow;

impl crate::sealed::Sealed for ModelsShow {}
impl Procedure for ModelsShow {
    const NAME: &'static str = "models.view";
    type Input = NoInput;
    type Output = ModelsView;
}

/// How one rung of Home's agents' ladder stands now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "use", rename_all = "camelCase", deny_unknown_fields)]
pub enum RungUse {
    Ready,
    /// Spent or signed out, free again at `until` if that is known.
    Spent {
        until: Option<At>,
    },
}

/// The working day as Home's settings hold it, in whole hours.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WorkingDay {
    pub start: u8,
    pub end: u8,
}

/// Home's foot: the first two rungs of Home's agents' ladder, the machines it links to, its paired
/// phones and the person's hours.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HealthFoot {
    pub main: Option<RungUse>,
    pub fallback: Option<RungUse>,
    pub links: Vec<MachineLink>,
    pub phones: Vec<PairedPhoneView>,
    pub hours: Option<WorkingDay>,
}

/// `health.foot`: the one line along the foot of Home.
pub struct HealthFootShow;

impl crate::sealed::Sealed for HealthFootShow {}
impl Procedure for HealthFootShow {
    const NAME: &'static str = "health.foot";
    type Input = NoInput;
    type Output = HealthFoot;
}

/// `health.view`: the daemon's health region (D7, the links, the build).
pub struct HealthShow;

impl crate::sealed::Sealed for HealthShow {}
impl Procedure for HealthShow {
    const NAME: &'static str = "health.view";
    type Input = NoInput;
    type Output = Health;
}

/// `automations.held`: each thing held while Home's automations are off, in words, in the order
/// it was held (D3).
pub struct AutomationsHeld;

impl crate::sealed::Sealed for AutomationsHeld {}
impl Procedure for AutomationsHeld {
    const NAME: &'static str = "automations.held";
    type Input = NoInput;
    type Output = Vec<String>;
}
