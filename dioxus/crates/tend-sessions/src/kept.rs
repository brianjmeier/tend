//! What the state document keeps of a session: its record while it lives, then a slim row in the
//! live document and the record in its own part; each value as its own type takes it back.

use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tend_programs::{Credential, CredentialName, Effort, ModelId, ProgramName, Route};
use tend_repo::{Branch, Remote};
use tend_state::{Key, KeyError};
use tend_terminal::PaneId;
use tend_wire::next::{GardenId, Hand, RegionId, RoleName, ScarfId, SessionId};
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
    /// A board region the session filled.
    Fill(RegionId),
    /// A file given to the person.
    File(PathBuf),
}

/// Why a session ended.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase", deny_unknown_fields)]
pub enum EndReason {
    /// Its work is done, and this is its report.
    Reported(String),
    /// It ended without a report: its program quit, with its last words when it had any.
    Quit {
        last_words: Option<String>,
    },
    Cancelled {
        by: Hand,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Record {
    pub(crate) id: SessionId,
    pub(crate) callsign: String,
    pub(crate) scarf: ScarfId,
    pub(crate) garden: GardenId,
    pub(crate) parent: Option<SessionId>,
    pub(crate) state: SessionState,
    /// Moves on with every transition, so a stale read is told apart.
    pub(crate) version: u64,
    pub(crate) stalled_for: Option<Duration>,
    pub(crate) handed_to: Option<RoleName>,
    pub(crate) born: At,
    pub(crate) ended: Option<At>,
    pub(crate) home: KeptRoute,
    pub(crate) route: KeptRoute,
    pub(crate) left_from: Option<KeptRoute>,
    pub(crate) holdings: Vec<KeptHolding>,
    pub(crate) ending: Option<EndReason>,
    pub(crate) resume: Option<String>,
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

pub(crate) const LIVE: &str = "sessions/live";
pub(crate) const ENDED: &str = "sessions/ended";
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct KeptRoute {
    program: ProgramName,
    credential: KeptCredential,
    model: Option<ModelId>,
    effort: Option<Effort>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
enum KeptCredential {
    Home(CredentialName),
    Tag(CredentialName),
    Own,
}

impl From<&Route> for KeptRoute {
    fn from(route: &Route) -> KeptRoute {
        let credential = match &route.credential {
            Credential::Home(name) => KeptCredential::Home(name.clone()),
            Credential::Tag(name) => KeptCredential::Tag(name.clone()),
            Credential::Own => KeptCredential::Own,
        };
        KeptRoute { program: route.program.clone(), credential, model: route.model.clone(), effort: route.effort.clone() }
    }
}

impl From<&KeptRoute> for Route {
    fn from(kept: &KeptRoute) -> Route {
        let credential = match &kept.credential {
            KeptCredential::Home(name) => Credential::Home(name.clone()),
            KeptCredential::Tag(name) => Credential::Tag(name.clone()),
            KeptCredential::Own => Credential::Own,
        };
        Route { program: kept.program.clone(), credential, model: kept.model.clone(), effort: kept.effort.clone() }
    }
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
    Fill(RegionId),
    File(PathBuf),
}

impl From<&Holding> for KeptHolding {
    fn from(holding: &Holding) -> KeptHolding {
        match holding {
            Holding::Worktree(wt) => {
                KeptHolding::Worktree { owner: wt.owner.clone(), remote: wt.remote.to_string(), branch: wt.branch.to_string(), path: wt.path.clone() }
            }
            Holding::Group(group) => KeptHolding::Group(group.to_string()),
            Holding::Pane(pane) => KeptHolding::Pane(pane.clone()),
            Holding::Fill(region) => KeptHolding::Fill(region.clone()),
            Holding::File(path) => KeptHolding::File(path.clone()),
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
            KeptHolding::Fill(region) => Holding::Fill(region.clone()),
            KeptHolding::File(path) => Holding::File(path.clone()),
        })
    }
}
