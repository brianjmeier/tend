//! Board templates: which regions a board has, where each sits on a desktop grid, its order when
//! stacked, and whether the template is locked (Home's is). The daemon owns templates (D14).

use serde::{Deserialize, Serialize};

use super::{RegionId, TemplateId};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Template {
    pub id: TemplateId,
    pub locked: bool,
    pub regions: Vec<Region>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Region {
    pub id: RegionId,
    pub source: Source,
    pub area: Area,
    /// The region's place when the board stacks into one column.
    pub stacked: u8,
}

/// Grid lines a region spans on desktop, start inclusive, end exclusive.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Area {
    pub columns: (u8, u8),
    pub rows: (u8, u8),
}

/// What fills a region. `fill` is the one place that knows the read behind each.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Source {
    /// A garden's name, what it is for, when it ends and how its agents stand.
    Goal,
    Standup,
    Gardens,
    CodeTendies,
    Asks(AskScope),
    Chat,
    SettingsBand,
    PlanGrid,
    Roster,
    Notes,
    Header,
    /// The agent fills it by the region's id.
    Drawn,
    Desk,
    State,
    Log,
    Buttons,
    /// A Tendy's scarf: what it may do and the rules it follows.
    Scarf,
    /// Home's health: the daemon's build, its links, its log groups and the work held while automations are off.
    Health,
    Section(SettingsSection),
    /// Each call the safety gate refused, which the person dismisses (D28).
    Refusals,
    /// This machine's log groups (D7).
    Logs,
    /// Every garden's Safety setting, which the person sets (D28).
    Safety,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AskScope {
    /// Every agent's asks (Home).
    Everyone,
    /// The asks of the board's own agent.
    ThisAgent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SettingsSection {
    Agents,
    Models,
    Accounts,
    Secrets,
    Appearance,
    Machines,
    Updates,
    Storage,
    /// Appearance, Updates and Storage, in one region.
    ThisMac,
    HomeScarves,
    BaseScarves,
    Phone,
    Hours,
    /// What a new garden starts from: the person's defaults.
    NewGardens,
}
