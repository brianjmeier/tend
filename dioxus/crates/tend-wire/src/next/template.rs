//! Board templates: which regions a board has, where each sits on a desktop grid, its order when
//! stacked, and whether the template is locked (Home's is). The daemon owns templates (D14).

use serde::{Deserialize, Serialize};

use super::{ComponentId, GardenId, RegionId, TemplateId, TendyId};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Template {
    pub id: TemplateId,
    pub locked: bool,
    pub regions: Vec<Region>,
    /// The garden whose Tendy saved it from its own board into the person's library; none for one
    /// Tend ships or the person wrote.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<GardenId>,
}

/// One region a garden's Tendy saved from its own board into the person's library: the live source
/// it shows and how many grid lines it spans.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Component {
    pub id: ComponentId,
    pub source: Source,
    pub columns: u8,
    pub rows: u8,
    pub from: GardenId,
}

/// One region of a code Tendy's own board.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TendyRegion {
    pub tendy: TendyId,
    pub region: RegionId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Region {
    pub id: RegionId,
    pub source: Source,
    pub area: Area,
    /// The region's place when the board stacks into one column.
    pub stacked: u8,
    /// The component in the person's library this region was placed from, which its source is
    /// that component's: how a template lists the components it uses.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub component: Option<ComponentId>,
}

impl Template {
    /// The components this template's regions were placed from, in region order.
    pub fn uses(&self) -> impl Iterator<Item = &ComponentId> {
        self.regions.iter().filter_map(|region| region.component.as_ref())
    }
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
    /// The helpers an agent started, which stand in its own garden.
    Helpers,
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
    /// The reports of a problem with Tend this machine and each it links to keep (D7).
    Reports,
    /// Every garden's Safety setting, which the person sets (D28).
    Safety,
    /// What a code Tendy draws in one region of its own board by its rules: a read of the outside
    /// world or a status, live, with no model in it.
    Tendy(TendyRegion),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AskScope {
    /// Every agent's asks (Home).
    Everyone,
    /// The asks of the board's own agent.
    ThisAgent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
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
    /// The settings `owners` own, on the Settings page called `page`. Which page a tool's settings
    /// sit on is the template's to say, so no part of Tend names a tool.
    Owned {
        page: String,
        owners: Owners,
    },
}

/// Whose settings an `Owned` region shows, by the namespace each setting's id sits in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Owners {
    /// These namespaces.
    Named(Vec<String>),
    /// Every namespace a scarf is called by, a row per scarf.
    Scarves,
    /// Every namespace no other region of the board names and no scarf is called by.
    Rest,
}
