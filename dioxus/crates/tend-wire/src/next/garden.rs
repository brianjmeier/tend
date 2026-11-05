//! Gardens, the scarves they hold, and code Tendies.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::{AskId, At, GardenId, Hand, RoleName, ScarfId, SettingId, SkillName, TemplateId, TendyId, View};

/// The top garden: it holds every scarf the person may start there, and no other garden shares them.
pub const HOME: GardenId = GardenId::from_static("home");

/// The scarf Home's Tendy wears, which no other garden picks: the one hand that reads every garden.
pub const HOME_SCARF: ScarfId = ScarfId::from_static("home");

/// The standing garden one-off work starts in; it has no end.
pub const ERRANDS: GardenId = GardenId::from_static("errands");

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Garden {
    pub id: GardenId,
    pub name: String,
    /// What it is for, which a template may show; none for a garden made without one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub goal: Option<String>,
    /// When it is done; none for a garden that runs on.
    pub end_condition: Option<String>,
    /// Said to be done and waiting for the person: "Confirm and close" or "Keep it open".
    pub end_met: Option<EndMet>,
    pub scarves: Vec<ScarfId>,
    /// Its colour, taken when it was made and kept: the next free when it was made, so no two live
    /// gardens share one. 1 to 6 are the palette's; past them a tile takes a hue of its own. Home's
    /// is 0, as Home has no tile.
    #[serde(default)]
    pub slot: u16,
    /// The machine it lives on, chosen when it is made and never moved. Not kept in its record: Home
    /// says so when it lists it.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub machine: String,
    /// What was noted on it, oldest first: its board's Notes region.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub notes: Vec<GardenNote>,
    /// What its plan shows, from what is kept of it; none with no plan. Not kept in its record: its
    /// machine says so when it lists it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan: Option<GardenPlan>,
    /// How the Safety checker stands here. Not kept in its record: its machine says so when it lists it.
    #[serde(default, skip_serializing_if = "SafetySetting::is_reviewing")]
    pub safety: SafetySetting,
    /// The template its board opens on; none for the shipped Garden template. Not kept in its record:
    /// its machine says so when it lists it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template: Option<TemplateId>,
    /// The garden it was made inside: Home for the person's own, the suggesting Tendy's garden for
    /// one made from a suggestion; none for Home and the Errands garden. Its Safety setting starts
    /// from there and follows it when that garden's is switched.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub within: Option<GardenId>,
}

/// The template a garden opens on until the person names another.
pub const GARDEN_TEMPLATE: TemplateId = TemplateId::from_static("garden");
/// The setting that holds a garden's [`SafetySetting`].
pub const SAFETY: SettingId = SettingId::from_static("gate.safety");
/// The person's defaults for a new garden, chosen in Home: the scarves it picks, its Safety setting
/// and the template it opens on.
pub const NEW_SCARVES: SettingId = SettingId::from_static("gardens.newScarves");
pub const NEW_SAFETY: SettingId = SettingId::from_static("gardens.newSafety");
pub const NEW_TEMPLATE: SettingId = SettingId::from_static("gardens.newTemplate");

/// How the Safety checker stands in one garden. It always stands: no garden picks it, so only this
/// setting, chosen by the person for that garden alone, turns it to Yolo, where nothing is judged and
/// the rules' deny does not apply.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SafetySetting {
    #[default]
    Reviewing,
    Yolo,
}

impl SafetySetting {
    #[must_use]
    pub fn is_reviewing(&self) -> bool {
        *self == SafetySetting::Reviewing
    }
}

/// A garden's plan as its board and card show it, as its rules say it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GardenPlan {
    /// What heads the rows.
    pub corner: String,
    pub view: View,
    /// Which rows, in its grid's order, reached the end.
    pub finished: Vec<bool>,
}

impl Garden {
    /// The colour a garden made now takes: the lowest no garden of `gardens` holds.
    #[must_use]
    pub fn next_slot(gardens: &[Garden]) -> u16 {
        (1..).find(|slot| !gardens.iter().any(|garden| garden.slot == *slot)).unwrap_or(u16::MAX)
    }

    /// Every one of `gardens` made inside `g`, at any depth, nearest first.
    #[must_use]
    pub fn inside<'a>(gardens: &'a [Garden], g: &GardenId) -> Vec<&'a Garden> {
        let mut found: Vec<&Garden> = Vec::new();
        let mut next = 0;
        let mut parent = Some(g);
        while let Some(at) = parent {
            for garden in gardens.iter().filter(|garden| garden.within.as_ref() == Some(at)) {
                if garden.id != *g && !found.iter().any(|seen| seen.id == garden.id) {
                    found.push(garden);
                }
            }
            parent = found.get(next).map(|garden| &garden.id);
            next += 1;
        }
        found
    }
}

/// Something a Tendy stepped in on, or that its rules refused, kept on the garden it happened in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GardenNote {
    pub kind: NoteKind,
    pub at: At,
    pub text: String,
}

/// What a garden's note says it is, signed in its head.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NoteKind {
    SteppedIn,
    /// What refused it, in the words its rules use for themselves.
    RefusedBy(String),
}

/// That a garden's end condition holds: why, who said so, and when.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EndMet {
    pub why: String,
    pub by: Hand,
    pub at: At,
}

/// A garden a Tendy suggests, waiting for the person's "Create it" or "Not now". `garden` is the id
/// it would take, and what names the suggestion on the wire.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GardenSuggestion {
    pub garden: GardenId,
    pub new: NewGarden,
    /// The template it opens on: every suggestion names its own.
    pub template: TemplateId,
    /// The garden of the Tendy that suggested it, which it is made inside.
    pub within: GardenId,
    pub why: String,
    pub by: Hand,
    pub at: At,
}

/// A garden the person makes on the machine it will live on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewGardenOn {
    pub machine: String,
    pub new: NewGarden,
}

/// The garden a verb or read is about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GardenOf {
    pub garden: GardenId,
}

/// A garden the person makes: what it is called and for, when it is done, the scarves it picks
/// beside Home's, and the scarf each of its roles is held in. Its id comes from its name; a blank
/// goal makes a garden with none.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewGarden {
    pub name: String,
    pub goal: String,
    pub end_condition: Option<String>,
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

/// A scarf as the app shows it: its colour slot, whether it runs with no model, and whether
/// every garden can pick it (base) or only the garden that made it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScarfInfo {
    pub id: ScarfId,
    pub name: String,
    pub slot: u8,
    pub code_only: bool,
    pub base: bool,
    /// Whether New garden lists it: a scarf that does something when a garden picks it.
    pub pickable: bool,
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
    pub garden: GardenId,
    pub state: TendyState,
}

/// What a read of every machine found on one: its code Tendies and log groups, or why it answered
/// nothing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum MachineRead {
    Read { machine: String, tendies: Vec<CodeTendy>, groups: Vec<crate::r#gen::types::LogGroup> },
    Unread { machine: String, why: String },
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
