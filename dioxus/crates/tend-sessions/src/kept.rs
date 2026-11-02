//! What the state document keeps of a session: its record while it lives, then a slim row in the
//! live document and the record in its own part; each value as its own type takes it back.

use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tend_programs::Route;
use tend_repo::{Branch, Remote};
use tend_state::{Key, KeyError};
use tend_terminal::PaneId;
use tend_wire::next::{Fill, GardenId, Hand, RegionId, RoleName, ScarfId, SessionId, Skill};
use tend_worktrees::Worktree;
use tend_world::{At, GroupId};

use crate::SessionState;

/// Something a session's record owns, which `end` frees.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Holding {
    Worktree(Worktree),
    Group(GroupId),
    /// The terminal pane the session's program runs in, under the host's server and outside any
    /// group it holds; kept while the host cannot be reached (CS-08).
    Pane(PaneId),
    /// A board region the session filled, and what with; one per region.
    Fill(RegionId, Fill),
    /// A file given to the person.
    File(GivenFile),
}

/// A file a session gave the person: Tend's own copy at `path`, which `end` removes, under the
/// name it was given by and its size.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GivenFile {
    pub path: PathBuf,
    pub name: String,
    pub bytes: u64,
}

/// Why a session ended.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase", deny_unknown_fields)]
pub enum EndReason {
    /// Its work is done, and this is its report.
    Reported(String),
    /// It ended without a report: its program quit, with its last words when it had any.
    Quit { last_words: Option<String> },
    /// The hand that started it ended it, saying why.
    Cancelled { by: Hand, why: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Record {
    pub(crate) id: SessionId,
    pub(crate) callsign: String,
    pub(crate) scarf: ScarfId,
    pub(crate) garden: GardenId,
    pub(crate) parent: Option<SessionId>,
    /// The hand that started it, the one hand that may cancel it.
    pub(crate) by: Hand,
    pub(crate) state: SessionState,
    /// The state the daemon stopped it from, while it is stopped by the daemon.
    pub(crate) stopped_from: Option<SessionState>,
    /// Moves on with every transition, so a stale read is told apart.
    pub(crate) version: u64,
    pub(crate) stalled_for: Option<Duration>,
    /// When its state last moved; none until its first move, so its birth stands in.
    #[serde(default)]
    pub(crate) since: Option<At>,
    pub(crate) handed_to: Option<RoleName>,
    pub(crate) born: At,
    pub(crate) ended: Option<At>,
    pub(crate) home: Route,
    pub(crate) route: Route,
    pub(crate) left_from: Option<Route>,
    pub(crate) holdings: Vec<KeptHolding>,
    pub(crate) ending: Option<EndReason>,
    pub(crate) resume: Option<String>,
    pub(crate) skills: Vec<Skill>,
    /// The name the person reads, once a rename gave it one; its callsign until then.
    #[serde(default)]
    pub(crate) display_name: Option<String>,
    /// Moves on with every rename that lands, so a rename from a stale read is refused.
    #[serde(default)]
    pub(crate) identity_revision: u64,
}

/// An ended session as the live document keeps it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Row {
    pub(crate) id: SessionId,
    pub(crate) callsign: String,
    pub(crate) scarf: ScarfId,
    pub(crate) garden: GardenId,
    pub(crate) born: At,
    pub(crate) ended: At,
}

/// The key a hand started a session under, kept with what it started, until the session is swept.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Once {
    pub(crate) by: Hand,
    pub(crate) key: String,
    pub(crate) session: SessionId,
    pub(crate) scarf: ScarfId,
    pub(crate) brief: Option<String>,
}

pub(crate) const LIVE: &str = "sessions/live";
pub(crate) const ENDED: &str = "sessions/ended";
pub(crate) const ONCE: &str = "sessions/once";
const ARCHIVE: &str = "sessions/archive";
const BRIEF: &str = "sessions/brief";

fn key(folder: &str, id: &SessionId) -> Result<Key, KeyError> {
    Key::parse(&format!("{folder}/{id}"))
}

pub(crate) fn live(id: &SessionId) -> Result<Key, KeyError> {
    key(LIVE, id)
}

pub(crate) fn ended(id: &SessionId) -> Result<Key, KeyError> {
    key(ENDED, id)
}

/// An ended session's record, read only when someone opens it.
pub(crate) fn archive(id: &SessionId) -> Result<Key, KeyError> {
    key(ARCHIVE, id)
}

/// What the session was asked at spawn, written once in a part of its own.
pub(crate) fn brief(id: &SessionId) -> Result<Key, KeyError> {
    key(BRIEF, id)
}

/// The key the session was started under, when it was.
pub(crate) fn once(id: &SessionId) -> Result<Key, KeyError> {
    key(ONCE, id)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase", deny_unknown_fields)]
pub(crate) enum KeptHolding {
    Worktree {
        owner: SessionId,
        remote: String,
        branch: String,
        path: PathBuf,
    },
    /// A process group by the text it is stored as (`4242@1793044763`).
    Group(String),
    Pane(PaneId),
    Fill(RegionId, Fill),
    File(GivenFile),
}

impl From<&Holding> for KeptHolding {
    fn from(holding: &Holding) -> KeptHolding {
        match holding {
            Holding::Worktree(wt) => {
                KeptHolding::Worktree { owner: wt.owner.clone(), remote: wt.remote.to_string(), branch: wt.branch.to_string(), path: wt.path.clone() }
            }
            Holding::Group(group) => KeptHolding::Group(group.to_string()),
            Holding::Pane(pane) => KeptHolding::Pane(pane.clone()),
            Holding::Fill(region, fill) => KeptHolding::Fill(region.clone(), fill.clone()),
            Holding::File(given) => KeptHolding::File(given.clone()),
        }
    }
}

impl TryFrom<&KeptHolding> for Holding {
    type Error = String;
    fn try_from(kept: &KeptHolding) -> Result<Holding, String> {
        Ok(match kept {
            KeptHolding::Worktree { owner, remote, branch, path } => Holding::Worktree(Worktree {
                owner: owner.clone(),
                remote: Remote::parse(remote).map_err(|error| error.to_string())?,
                branch: Branch::parse(branch).map_err(|error| error.to_string())?,
                path: path.clone(),
            }),
            KeptHolding::Group(text) => Holding::Group(GroupId::parse(text).map_err(|error| error.to_string())?),
            KeptHolding::Pane(pane) => Holding::Pane(pane.clone()),
            KeptHolding::Fill(region, fill) => Holding::Fill(region.clone(), fill.clone()),
            KeptHolding::File(given) => Holding::File(given.clone()),
        })
    }
}
