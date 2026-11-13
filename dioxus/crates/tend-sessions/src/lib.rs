//! Every session from spawn to gone: its record, callsign, scarf and garden, the machine that hosts
//! it, its state, and what it holds. A session's record owns its worktree, process group, board
//! fills and given files, and `end` frees them in one pass; what cannot be freed yet
//! stays held for `sweep`, the one other pass. An ended session leaves the live document at once:
//! a slim row stays there, its record moves to a part of its own, and `sweep` removes both once
//! its garden's window has passed. States move only through `TABLE`. Turns reach this crate as
//! C6's `TurnEvents`, and routes through D6's `Models`.

mod callsign;
mod handoff;
mod kept;
mod table;

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::StreamExt;
use futures::future::BoxFuture;
use futures::stream::FuturesUnordered;
use tend_models::{Account, Decision, Models, Pinned, Retry, RoutingEvent, Standing, Why};
use tend_programs::{Credential, ModelId, ModelRefusal, ProgramName, ResumeToken, Route, Skill, TurnEvent, TurnEvents};
use tend_repo::{Branch, Remote};
use tend_sdk::{Brief, Held, OwnerState, Roster, RosterEntry, SessionLookup, SessionRef, callsign_key, sessions_named};
use tend_state::{CommitFault, Doc, Key, KeyError, Writer};
use tend_wire::next::{GardenId, Hand, Refusal, RefusalKind, RoleName, ScarfId, SessionId, WorkState, closest};
use tend_worktrees::{CheckoutRefusal, CheckoutSpec, Released, Worktree, Worktrees};
use tend_world::{At, MachineId, World};
use tokio::sync::watch;

pub use kept::{EndReason, GivenFile, Holding};
pub use table::{Event, EventKind, SessionState, TABLE, lifecycle};

use kept::{KeptHolding, Record, Row};

/// What R2 hands the sessions module.
pub struct Parts {
    pub world: World,
    pub writer: Arc<Writer>,
    /// This machine, which hosts every session this module holds.
    pub machine: MachineId,
    pub worktrees: Arc<Worktrees>,
    pub models: Arc<Models>,
    pub turns: Arc<dyn TurnEvents>,
    /// Where each session's launch folder is, one per session by its id.
    pub launches: PathBuf,
    /// The repository each spawn checks out a worktree of.
    pub repositories: Repositories,
    /// The scarves whose resting sessions wait for words however long that takes: the idle sweep
    /// leaves them.
    pub never_idle: BTreeSet<ScarfId>,
}

/// The repository a session of a scarf in a garden works in, as R2 reads it from the scarf's
/// `repository` setting: none while it names none.
pub type Repositories = Arc<dyn Fn(&ScarfId, &GardenId) -> Result<Option<Remote>, Refusal> + Send + Sync>;

/// A session to start: what it wears, where it works, the hand that starts it (a session starts
/// it as its child), what it runs on (as D6's `resolve_spawn` takes it), what it is asked, none
/// when the person starts it, and the skills its every launch carries.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpawnSpec {
    pub scarf: ScarfId,
    pub garden: GardenId,
    pub by: Hand,
    pub program: Option<ProgramName>,
    pub credential: Option<Credential>,
    pub model: Option<ModelId>,
    pub brief: Option<Brief>,
    pub skills: Vec<Skill>,
}

/// What a start under a key did: started this session, or found the one its hand started under the
/// key before, live or ended, and started none.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Spawned {
    Started(SessionId),
    Already(SessionId),
}

impl Spawned {
    pub fn id(&self) -> &SessionId {
        match self {
            Spawned::Started(id) | Spawned::Already(id) => id,
        }
    }
}

/// A session as anyone reads it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionView {
    pub id: SessionId,
    pub callsign: String,
    pub scarf: ScarfId,
    pub garden: GardenId,
    pub host: MachineId,
    pub parent: Option<SessionId>,
    /// The hand that started it.
    pub by: Hand,
    /// The code Tendies that handed it work in their own garden: each may end it while it rests.
    pub handed_by: Vec<Hand>,
    pub state: SessionState,
    /// The state the daemon stopped it from, while it is stopped by the daemon: the one its revive
    /// returns it to.
    pub stopped_from: Option<SessionState>,
    /// What a transition asked of `Sessions::apply` must name, as read here.
    pub version: u64,
    pub stalled_for: Option<Duration>,
    pub handed_to: Option<RoleName>,
    pub born: At,
    pub ended: Option<At>,
    /// The route it was spawned on.
    pub home: Route,
    pub route: Route,
    /// The route it last moved off, while it runs off home.
    pub left_from: Option<Route>,
    pub pinned: Option<Pinned>,
    pub holdings: Vec<Holding>,
    pub ending: Option<EndReason>,
    /// The conversation a later launch continues, as its program last named it.
    pub resume: Option<ResumeToken>,
    /// Its launch folder: whatever its program reads at launch as a file is written there.
    pub launch: PathBuf,
    /// The skills it was spawned with, which every launch of it carries.
    pub skills: Vec<Skill>,
    /// The name the person reads: its callsign until a rename names it.
    pub display_name: String,
    /// What a rename of it names: moves on with every rename that lands.
    pub identity_revision: u64,
}

impl SessionView {
    /// The worktree it holds, if it holds one.
    pub fn worktree(&self) -> Option<&Worktree> {
        self.holdings.iter().find_map(|holding| match holding {
            Holding::Worktree(wt) => Some(wt),
            _ => None,
        })
    }
}

/// A change refused: nothing changed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refused {
    /// The table has no move for this event from this state.
    Illegal {
        from: SessionState,
        event: EventKind,
    },
    /// The session moved since it was read, to where this event would have taken it.
    Superseded,
    /// The session moved since it was read, elsewhere.
    Conflict,
    NoSession(SessionRef),
    /// The session has ended: it holds nothing new.
    Ended(SessionId),
    /// D6 holds the start, in these words.
    Held(Refusal),
    /// The worktree its scarf's repository names could not be checked out, in these words.
    Worktree(Refusal),
    Invalid(String),
    Unwritten(String),
}

/// A refusal in C2's words, the one reading every caller hands on. A refused transition changed
/// nothing, so it reads `Invalid`, naming what was refused.
impl From<Refused> for Refusal {
    fn from(refused: Refused) -> Refusal {
        let (kind, why) = match refused {
            Refused::Held(refusal) | Refused::Worktree(refusal) => return refusal,
            Refused::Invalid(why) => (RefusalKind::Invalid, why),
            Refused::NoSession(r) => (RefusalKind::Unknown { closest: Vec::new() }, format!("no session {} is live", r.as_str())),
            Refused::Ended(id) => (RefusalKind::Gone, format!("{id} has ended")),
            Refused::Unwritten(why) => (RefusalKind::Unreachable, format!("the session was not written: {why}")),
            other @ (Refused::Illegal { .. } | Refused::Superseded | Refused::Conflict) => (RefusalKind::Invalid, format!("{other:?}")),
        };
        Refusal { kind, why }
    }
}

impl From<CommitFault> for Refused {
    fn from(fault: CommitFault) -> Refused {
        Refused::Unwritten(fault.to_string())
    }
}

impl From<KeyError> for Refused {
    fn from(error: KeyError) -> Refused {
        Refused::Unwritten(error.0)
    }
}

impl From<serde_json::Error> for Refused {
    fn from(error: serde_json::Error) -> Refused {
        Refused::Unwritten(error.to_string())
    }
}

/// A holding that stayed held, and why.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Kept {
    pub holding: Holding,
    pub why: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Ended {
    /// Archived; what it still holds waits for the next sweep.
    Archived { kept: Vec<Kept> },
    /// No live session by that id.
    NotLive,
    /// What it held is freed, but its archive was not written: it is still live.
    Unwritten(String),
}

/// How long an ended session's archive is kept, and how long a live session rests untouched before
/// the sweep ends it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Window {
    pub archive: Duration,
    pub idle: Duration,
}

/// The sweep's windows: a session's garden's, else Home's.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArchiveWindows {
    pub home: Window,
    pub gardens: BTreeMap<GardenId, Window>,
}

impl ArchiveWindows {
    fn of(&self, garden: &GardenId) -> Window {
        self.gardens.get(garden).copied().unwrap_or(self.home)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Swept {
    /// Live sessions that rested past the idle window, ended by this sweep.
    pub idled: Vec<SessionId>,
    /// Archives past their window, gone whole.
    pub removed: Vec<SessionId>,
    /// What stayed held, by the session that holds it (an orphan worktree by its path's owner).
    pub kept: Vec<(SessionId, Kept)>,
    /// Why the worktrees under the root could not be read; none was freed as an orphan.
    pub unread: Option<String>,
}

/// What this machine's sessions take up.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StorageLine {
    pub machine: MachineId,
    pub live: usize,
    pub archived: usize,
    pub worktrees: usize,
}

pub struct Sessions {
    w: World,
    writer: Arc<Writer>,
    machine: MachineId,
    worktrees: Arc<Worktrees>,
    models: Arc<Models>,
    turns: Arc<dyn TurnEvents>,
    launches: PathBuf,
    repositories: Repositories,
    never_idle: BTreeSet<ScarfId>,
    roster: watch::Sender<Arc<Roster>>,
    refused_turns: Mutex<BTreeSet<SessionId>>,
}

/// The session `s`'s hand started under the key `once`, when it did; refused `Invalid` when that
/// start wore another scarf or had another brief.
fn started_under(doc: &Doc, s: &SpawnSpec, once: &str) -> Result<Option<SessionId>, Refused> {
    let Some(found) = all::<kept::Once>(doc, kept::ONCE).into_iter().find(|kept| kept.by == s.by && kept.key == once) else { return Ok(None) };
    if found.scarf != s.scarf || found.brief.as_deref() != s.brief.as_ref().map(|brief| brief.text.as_str()) {
        return Err(Refused::Invalid(format!("the key {once} started {} on another scarf or brief", found.session)));
    }
    Ok(Some(found.session.clone()))
}

/// Every value under `folder`, one unreadable record dropped with a warning (KI-31).
fn all<T: serde::de::DeserializeOwned + Send + Sync + 'static>(doc: &Doc, folder: &str) -> Vec<Arc<T>> {
    doc.keys(folder)
        .filter_map(|key| match doc.get::<T>(key) {
            Ok(value) => value,
            Err(error) => {
                tracing::warn!(key = key.as_str(), %error, "an unreadable session record was left out");
                None
            }
        })
        .collect()
}

/// Whether `id` ended and keeps its slim row, until its archive is swept.
fn has_ended(doc: &Doc, id: &SessionId) -> bool {
    matches!(kept::ended(id).map(|key| doc.get::<Row>(&key)), Ok(Ok(Some(_))))
}

/// The `part` of `id` kept at `key`, refused `Unreachable` when it is there but does not read.
fn read<T: serde::de::DeserializeOwned + Send + Sync + 'static>(
    doc: &Doc,
    key: Result<Key, KeyError>,
    id: &SessionId,
    part: &str,
) -> Result<Option<Arc<T>>, Refusal> {
    let unread = |why: String| Refusal { kind: RefusalKind::Unreachable, why: format!("{id}'s {part} does not read: {why}") };
    doc.get::<T>(&key.map_err(|error| unread(error.to_string()))?).map_err(|error| unread(error.to_string()))
}

/// The live record of `id`, if it lives.
fn live(doc: &Doc, id: &SessionId) -> Result<Option<Record>, Refused> {
    Ok(doc.get::<Record>(&kept::live(id)?)?.map(|record| (*record).clone()))
}

fn work_state(record: &Record) -> WorkState {
    match record.state {
        SessionState::Working => WorkState::Working { verb: "working".to_owned() },
        SessionState::Stalled => WorkState::Stalled { silent_for: record.stalled_for.unwrap_or_default() },
        SessionState::HandedOff | SessionState::Archived => WorkState::Done { handed_to: record.handed_to.clone() },
        SessionState::StoppedByDaemon => WorkState::StoppedByDaemon,
        SessionState::Resting => WorkState::Idle,
    }
}

fn holdings(record: &Record) -> impl Iterator<Item = Holding> + '_ {
    record.holdings.iter().filter_map(|kept| Holding::try_from(kept).inspect_err(|why| tracing::warn!(%why, "an unreadable holding was left out")).ok())
}

fn worktree_of(record: &Record) -> Option<Worktree> {
    holdings(record).find_map(|holding| match holding {
        Holding::Worktree(wt) => Some(wt),
        _ => None,
    })
}

impl Sessions {
    /// The sessions the state document holds.
    pub fn new(parts: Parts) -> Sessions {
        let Parts { world, writer, machine, worktrees, models, turns, launches, repositories, never_idle } = parts;
        let roster = watch::Sender::new(Arc::default());
        let sessions =
            Sessions { w: world, writer, machine, worktrees, models, turns, launches, repositories, never_idle, roster, refused_turns: Mutex::default() };
        sessions.publish();
        sessions
    }

    fn doc(&self) -> Arc<Doc> {
        self.writer.watch().borrow().clone()
    }

    fn publish(&self) {
        let doc = self.doc();
        let entries = all::<Record>(&doc, kept::LIVE)
            .iter()
            .map(|record| RosterEntry {
                id: record.id.clone(),
                callsign: record.callsign.clone(),
                scarf: record.scarf.clone(),
                garden: record.garden.clone(),
                host: self.machine.clone(),
                worktree: worktree_of(record).map(|wt| wt.path),
                state: work_state(record),
                parent: record.parent.clone(),
            })
            .collect();
        let roster = Roster { entries };
        self.roster.send_if_modified(|held| {
            let changed = **held != roster;
            if changed {
                *held = Arc::new(roster);
            }
            changed
        });
    }

    /// Runs `change` on the document as one commit, written only when it answers `Ok`.
    async fn write<T>(&self, change: impl FnOnce(&mut Doc) -> Result<T, Refused>) -> Result<T, Refused> {
        let mut answer = None;
        let committed = self
            .writer
            .commit(|doc| {
                let changed = change(doc);
                let write = if changed.is_ok() { tend_state::Change::Write } else { tend_state::Change::Discard };
                answer = Some(changed);
                write
            })
            .await;
        self.publish();
        committed?;
        answer.unwrap_or_else(|| Err(Refused::Unwritten("the commit never ran".to_owned())))
    }

    /// Every callsign a live or ended session holds.
    fn taken(doc: &Doc) -> BTreeSet<String> {
        let live = all::<Record>(doc, kept::LIVE).into_iter().map(|record| record.callsign.clone());
        live.chain(all::<Row>(doc, kept::ENDED).into_iter().map(|row| row.callsign.clone())).collect()
    }

    /// The id `r` names: a session's own id, else the live or ended session it is the callsign of however it is written,
    /// else the one live or ended session whose id starts with it (`sessions_named`).
    fn resolve(doc: &Doc, r: &SessionRef) -> Option<SessionId> {
        let known = |id: &SessionId| matches!(kept::live(id).map(|key| doc.get::<Record>(&key)), Ok(Ok(Some(_)))) || has_ended(doc, id);
        let by_id = SessionId::parse(r.as_str()).ok().filter(known);
        let (live, ended) = (all::<Record>(doc, kept::LIVE), all::<Row>(doc, kept::ENDED));
        let called = callsign_key(r.as_str());
        by_id
            .or_else(|| live.iter().find(|record| callsign_key(&record.callsign) == called).map(|record| record.id.clone()))
            .or_else(|| ended.iter().find(|row| callsign_key(&row.callsign) == called).map(|row| row.id.clone()))
            .or_else(|| {
                let every = live.iter().map(|record| (&record.id, record.callsign.as_str())).chain(ended.iter().map(|row| (&row.id, row.callsign.as_str())));
                match sessions_named(r, every)[..] {
                    [only] => Some(only.clone()),
                    _ => None,
                }
            })
    }

    /// Starts a session on the route D6 resolves for it, in its parent's tree from the moment this
    /// answers, holding a worktree of the repository its scarf names in its garden, on a branch
    /// named for it; a spawn whose worktree cannot be checked out ends.
    pub async fn spawn(&self, s: SpawnSpec) -> Result<SessionId, Refused> {
        self.started(s, None).await.map(|spawned| spawned.id().clone())
    }

    /// `spawn`, under the key `once` of the hand that starts it: made again by that hand under the
    /// key, it answers the session the key started, live or ended until its archive is swept, and
    /// starts none; under another scarf or brief it is refused `Invalid`. A start that spawned
    /// nothing leaves the key free.
    pub async fn spawn_once(&self, s: SpawnSpec, once: &str) -> Result<Spawned, Refused> {
        if let Some(found) = started_under(&self.doc(), &s, once)? {
            return Ok(Spawned::Already(found));
        }
        self.started(s, Some(once)).await
    }

    async fn started(&self, s: SpawnSpec, once: Option<&str>) -> Result<Spawned, Refused> {
        let route = self.models.resolve_spawn(&s.scarf, s.program.clone(), s.credential.clone(), s.model.clone()).map_err(Refused::Held)?;
        let remote = (self.repositories)(&s.scarf, &s.garden).map_err(Refused::Worktree)?;
        let id = match self.record(s, route, once).await? {
            Spawned::Started(id) => id,
            already @ Spawned::Already(_) => return Ok(already),
        };
        let Some(remote) = remote else { return Ok(Spawned::Started(id)) };
        let branch = Branch::parse(id.as_str()).map_err(|error| Refused::Invalid(error.to_string()))?;
        if let Err(refusal) = self.checkout(&id, CheckoutSpec { remote, branch }).await {
            self.end(&id, EndReason::Quit { last_words: Some(refusal.why.clone()) }).await;
            if once.is_some() {
                let freed = self
                    .write(|doc| {
                        doc.remove(&kept::once(&id)?);
                        Ok(())
                    })
                    .await;
                if let Err(refused) = freed {
                    tracing::warn!(session = id.as_str(), ?refused, "a start that spawned nothing still holds its key");
                }
            }
            return Err(Refused::Worktree(refusal));
        }
        Ok(Spawned::Started(id))
    }

    async fn record(&self, s: SpawnSpec, route: Route, once: Option<&str>) -> Result<Spawned, Refused> {
        let id = SessionId::parse(format!("s-{}", self.w.ids.mint())).map_err(|error| Refused::Unwritten(error.to_string()))?;
        let born = self.w.clock.wall();
        let parent = match &s.by {
            Hand::Session(parent) => Some(parent.clone()),
            _ => None,
        };
        self.write(|doc| {
            if let Some(parent) = &parent
                && live(doc, parent)?.is_none()
            {
                return Err(Refused::NoSession(SessionRef::from(parent)));
            }
            if let Some(once) = once {
                if let Some(found) = started_under(doc, &s, once)? {
                    return Ok(Spawned::Already(found));
                }
                let brief = s.brief.as_ref().map(|brief| brief.text.clone());
                doc.put(kept::once(&id)?, kept::Once { by: s.by.clone(), key: once.to_owned(), session: id.clone(), scarf: s.scarf.clone(), brief })?;
            }
            let callsign = callsign::mint(&id, &Self::taken(doc));
            if let Some(brief) = &s.brief {
                doc.put(kept::brief(&id)?, &brief.text)?;
            }
            let record = Record {
                id: id.clone(),
                callsign,
                scarf: s.scarf,
                garden: s.garden,
                parent,
                by: s.by,
                state: SessionState::Resting,
                stopped_from: None,
                version: 0,
                stalled_for: None,
                since: None,
                handed_to: None,
                born,
                ended: None,
                route: route.clone(),
                home: route,
                left_from: None,
                holdings: Vec::new(),
                ending: None,
                resume: None,
                skills: s.skills,
                display_name: None,
                identity_revision: 0,
                handed_by: Vec::new(),
            };
            doc.put(kept::live(&id)?, record)?;
            Ok(Spawned::Started(id.clone()))
        })
        .await
    }

    /// The session `r` names, live or ended; an ended one's record is read from its own part.
    pub fn get(&self, r: &SessionRef) -> Option<SessionView> {
        let doc = self.doc();
        let id = Self::resolve(&doc, r)?;
        let record = [kept::live(&id), kept::archive(&id)].into_iter().find_map(|key| doc.get::<Record>(&key.ok()?).ok().flatten())?;
        Some(SessionView {
            id: record.id.clone(),
            callsign: record.callsign.clone(),
            scarf: record.scarf.clone(),
            garden: record.garden.clone(),
            host: self.machine.clone(),
            parent: record.parent.clone(),
            by: record.by.clone(),
            handed_by: record.handed_by.clone(),
            state: record.state,
            stopped_from: record.stopped_from,
            version: record.version,
            stalled_for: record.stalled_for,
            handed_to: record.handed_to.clone(),
            born: record.born,
            ended: record.ended,
            home: record.home.clone(),
            route: record.route.clone(),
            left_from: record.left_from.clone(),
            pinned: self.models.pinned(&id),
            holdings: holdings(&record).collect(),
            ending: record.ending.clone(),
            resume: record.resume.clone().map(ResumeToken),
            launch: self.launches.join(record.id.as_str()),
            skills: record.skills.clone(),
            display_name: record.display_name.clone().unwrap_or_else(|| record.callsign.clone()),
            identity_revision: record.identity_revision,
        })
    }

    /// The machine that hosts the session `r` names: the one answer a session verb is routed by
    /// (KI-6).
    pub fn host_of(&self, r: &SessionRef) -> Option<MachineId> {
        Self::resolve(&self.doc(), r).map(|_| self.machine.clone())
    }

    /// Renames a live session, never to an id's shape or another session's callsign.
    pub async fn rename(&self, id: &SessionId, to: &str) -> Result<(), Refused> {
        if let Some(why) = callsign::refused(to) {
            return Err(Refused::Invalid(why.to_owned()));
        }
        self.write(|doc| {
            let mut record = live(doc, id)?.ok_or_else(|| Refused::NoSession(SessionRef::from(id)))?;
            if callsign_key(&record.callsign) != callsign_key(to) && callsign::held(&Self::taken(doc), to) {
                return Err(Refused::Invalid(format!("another session is called {to}")));
            }
            record.callsign = to.to_owned();
            doc.put(kept::live(id)?, record)?;
            Ok(())
        })
        .await
    }

    /// Names a live session `display_name` for the person, from the identity revision `expected`
    /// it was read at, and answers the revision it now stands at. When another rename landed first
    /// it is refused, naming the revision and name that stand (TS `IdentityRevisionMoved`).
    pub async fn rename_identity(&self, id: &SessionId, expected: u64, display_name: &str) -> Result<u64, Refused> {
        let display_name = display_name.trim();
        if display_name.is_empty() {
            return Err(Refused::Invalid("a session's name is not empty".to_owned()));
        }
        self.write(|doc| {
            let Some(mut record) = live(doc, id)? else {
                return Err(if has_ended(doc, id) { Refused::Ended(id.clone()) } else { Refused::NoSession(SessionRef::from(id)) });
            };
            if record.identity_revision != expected {
                let (now, name) = (record.identity_revision, record.display_name.as_deref().unwrap_or(&record.callsign));
                return Err(Refused::Invalid(format!(
                    "Someone renamed {id} just now, to {name}: expected identity revision {expected}, current {now}. Read it again and rename from revision {now}."
                )));
            }
            record.display_name = Some(display_name.to_owned());
            record.identity_revision += 1;
            let revision = record.identity_revision;
            doc.put(kept::live(id)?, record)?;
            Ok(revision)
        })
        .await
    }

    /// Names a session `display_name` as it starts, at the revision it stands at: a start's name is
    /// no rename, so it moves no one's read. A blank name leaves it its callsign.
    pub async fn name_at_start(&self, id: &SessionId, display_name: &str) -> Result<(), Refused> {
        let display_name = display_name.trim();
        if display_name.is_empty() {
            return Ok(());
        }
        self.write(|doc| {
            let Some(mut record) = live(doc, id)? else { return Err(Refused::NoSession(SessionRef::from(id))) };
            record.display_name = Some(display_name.to_owned());
            doc.put(kept::live(id)?, record)?;
            Ok(())
        })
        .await
    }

    /// Moves a live session to `scarf` in its garden: what it wears from the next read of the
    /// roster, so its tool list and every call it makes after are that scarf's.
    pub async fn wear(&self, id: &SessionId, scarf: ScarfId) -> Result<(), Refused> {
        self.write(|doc| {
            let Some(mut record) = live(doc, id)? else {
                return Err(if has_ended(doc, id) { Refused::Ended(id.clone()) } else { Refused::NoSession(SessionRef::from(id)) });
            };
            record.scarf = scarf;
            doc.put(kept::live(id)?, record)?;
            Ok(())
        })
        .await
    }

    /// Moves the session by `event` from the state it was in at `read` (its `version`), through
    /// `TABLE`, in one compare-and-swap; a refusal changes nothing.
    pub async fn apply(&self, id: &SessionId, read: u64, event: Event) -> Result<SessionState, Refused> {
        let kind = event.kind();
        let now = self.w.clock.wall();
        self.write(|doc| {
            let Some(mut record) = live(doc, id)? else {
                return match doc.get::<Row>(&kept::ended(id)?)? {
                    Some(_) => Err(Refused::Illegal { from: SessionState::Archived, event: kind }),
                    None => Err(Refused::NoSession(SessionRef::from(id))),
                };
            };
            if record.version != read {
                return Err(if table::lands(kind, record.state) { Refused::Superseded } else { Refused::Conflict });
            }
            let to = table::next(record.state, kind, record.stopped_from).ok_or(Refused::Illegal { from: record.state, event: kind })?;
            record.stopped_from = (to == SessionState::StoppedByDaemon).then_some(record.state);
            record.state = to;
            record.version += 1;
            record.since = Some(now);
            record.stalled_for = match &event {
                Event::Stalled { silent_for } => Some(*silent_for),
                _ => None,
            };
            if let Event::HandedOff { to } = &event {
                record.handed_to = Some(to.clone());
            }
            doc.put(kept::live(id)?, record)?;
            Ok(to)
        })
        .await
    }

    /// What each live session holds, which decides what its calls may touch.
    pub fn owner_state(&self) -> OwnerState {
        let doc = self.doc();
        let held = all::<Record>(&doc, kept::LIVE).into_iter().map(|record| {
            let held = worktree_of(&record).into_iter().flat_map(|wt| [Held::Folder(wt.path), Held::Repository(wt.remote.to_string())]);
            (record.id.clone(), held.collect())
        });
        OwnerState { held: held.collect() }
    }

    /// Gives a live session `h` to own until it ends; a fill replaces the fill of its region.
    pub async fn hold(&self, id: &SessionId, h: Holding) -> Result<(), Refused> {
        self.write(|doc| {
            let Some(mut record) = live(doc, id)? else {
                return Err(if doc.get::<Row>(&kept::ended(id)?)?.is_some() { Refused::Ended(id.clone()) } else { Refused::NoSession(SessionRef::from(id)) });
            };
            if let Holding::Fill(region, _) = &h {
                record.holdings.retain(|held| !matches!(held, KeptHolding::Fill(filled, _) if filled == region));
            }
            record.holdings.push(KeptHolding::from(&h));
            doc.put(kept::live(id)?, record)?;
            Ok(())
        })
        .await
    }

    /// Checks `spec` out as the live session `id`'s worktree, held in its record so `end` frees it;
    /// a session that is not live checks out none.
    pub async fn checkout(&self, id: &SessionId, spec: CheckoutSpec) -> Result<Worktree, Refusal> {
        let doc = self.doc();
        if read::<Record>(&doc, kept::live(id), id, "record")?.is_none() {
            return Err(Self::not_live(&doc, id));
        }
        let wt = self.worktrees.checkout(id, spec).await.map_err(|refused| match refused {
            CheckoutRefusal::BranchHeld { by } => Refusal { kind: RefusalKind::Invalid, why: format!("its branch is checked out for {by}") },
            CheckoutRefusal::Repo(fault) => Refusal { kind: RefusalKind::Unreachable, why: format!("its worktree could not be checked out: {fault:?}") },
        })?;
        if let Err(refused) = self.hold(id, Holding::Worktree(wt.clone())).await {
            // Fresh, it holds nothing unpushed; one left behind is the sweep's orphan.
            if let Err(why) = self.free_worktree(&wt).await {
                tracing::warn!(session = id.as_str(), why, "a worktree no record holds stays until the sweep");
            }
            return Err(refused.into());
        }
        Ok(wt)
    }

    /// Frees one holding, or answers why it stays held: a worktree's unpushed commits go to its
    /// archive ref before it is removed.
    async fn free(&self, holding: &Holding) -> Result<(), String> {
        match holding {
            Holding::Worktree(wt) => self.free_worktree(wt).await,
            Holding::Group(group) => {
                self.w.processes.kill(group);
                Ok(())
            }
            Holding::Fill(..) => Ok(()),
            Holding::File(given) => self.w.files.remove(&given.path).await.map_err(|error| error.to_string()),
        }
    }

    async fn free_worktree(&self, wt: &Worktree) -> Result<(), String> {
        let released = match self.worktrees.release(wt).await {
            Released::HasUnpushed(_) => {
                self.worktrees.archive(wt).await.map_err(|fault| format!("its unpushed commits could not be archived: {fault:?}"))?;
                self.worktrees.release(wt).await
            }
            released => released,
        };
        match released {
            Released::Removed => Ok(()),
            Released::HasUnpushed(commits) => Err(format!("{} commits are still unpushed", commits.len())),
            Released::Kept(fault) => Err(format!("the repository kept it: {fault:?}")),
        }
    }

    /// Frees each of `held`, answering those that stay held.
    async fn free_all(&self, held: &[KeptHolding]) -> Vec<(KeptHolding, String)> {
        let mut kept = Vec::new();
        for each in held {
            let freed = match Holding::try_from(each) {
                Ok(holding) => self.free(&holding).await,
                Err(why) => Err(why),
            };
            if let Err(why) = freed {
                kept.push((each.clone(), why));
            }
        }
        kept
    }

    /// Why `id` is not live: it has ended, else no session has that id (naming the closest live).
    fn not_live(doc: &Doc, id: &SessionId) -> Refusal {
        if has_ended(doc, id) {
            return Refusal { kind: RefusalKind::Gone, why: format!("{id} has ended") };
        }
        let live = all::<Record>(doc, kept::LIVE);
        let closest = closest(id.as_str(), live.iter().map(|record| record.id.as_str()));
        Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no session {id} is live") }
    }

    /// Records that code Tendy `by` handed the live session `id` work in the garden they both stand
    /// in, so `by` may end it while it rests; a hand already kept is kept once.
    pub async fn handed(&self, id: &SessionId, by: &Hand) -> Result<(), Refused> {
        self.write(|doc| {
            let Some(mut record) = live(doc, id)? else {
                return Err(if has_ended(doc, id) { Refused::Ended(id.clone()) } else { Refused::NoSession(SessionRef::from(id)) });
            };
            if !record.handed_by.contains(by) {
                record.handed_by.push(by.clone());
                doc.put(kept::live(id)?, record)?;
            }
            Ok(())
        })
        .await
    }

    /// Ends the live session `id` for the hand that started it, or for a code Tendy that handed it
    /// work while it rests (C5's `Verb::End`); any other hand is refused `Denied`. Its ending keeps
    /// the hand that ended it beside the one that started it.
    pub async fn cancel(&self, by: &Hand, id: &SessionId, why: String) -> Result<Ended, Refusal> {
        let doc = self.doc();
        let record = read::<Record>(&doc, kept::live(id), id, "record")?.ok_or_else(|| Self::not_live(&doc, id))?;
        let handed = matches!(by, Hand::Tendy(_)) && record.handed_by.contains(by) && record.state == SessionState::Resting;
        if record.by != *by && !handed {
            return Err(Refusal {
                kind: RefusalKind::Denied,
                why: format!("only the hand that started {id}, or a code Tendy that handed it work while it rests, may end it"),
            });
        }
        match self.end(id, EndReason::Cancelled { by: by.clone(), why }).await {
            Ended::NotLive => Err(Self::not_live(&self.doc(), id)),
            ended => Ok(ended),
        }
    }

    /// The brief the live session `id` was started with, none when the person started it; for
    /// C5's `Words`, refused as `Cx::told` is.
    pub fn brief(&self, id: &SessionId) -> Result<Option<Brief>, Refusal> {
        let doc = self.doc();
        if read::<Record>(&doc, kept::live(id), id, "record")?.is_none() {
            return Err(Self::not_live(&doc, id));
        }
        let text = read::<String>(&doc, kept::brief(id), id, "brief")?;
        Ok(text.map(|text| Brief::new((*text).clone())))
    }

    /// Ends every session standing in `planter`'s own garden, which ends with it, and so theirs.
    async fn end_its_garden(&self, planter: &SessionId) {
        let own = GardenId::of_session(planter);
        let helpers: Vec<SessionId> = self.watch().borrow().entries.iter().filter(|entry| entry.garden == own).map(|entry| entry.id.clone()).collect();
        for helper in helpers {
            let why = EndReason::Cancelled { by: Hand::Tend, why: format!("{planter} ended, and its garden with it") };
            if let Ended::Unwritten(why) = Box::pin(self.end(&helper, why)).await {
                tracing::warn!(session = helper.as_str(), why, "a helper stayed live after its planter ended");
            }
        }
    }

    /// Ends a live session in one pass: frees all it holds, has D6 forget it, and archives it at
    /// once, writing only its own parts. What could not be freed stays held for the next sweep.
    pub async fn end(&self, id: &SessionId, why: EndReason) -> Ended {
        let Ok(Some(before)) = live(&self.doc(), id) else { return Ended::NotLive };
        let stayed = self.free_all(&before.holdings).await;
        if let Err(error) = self.models.forget(id).await {
            tracing::warn!(session = id.as_str(), %error, "the models kept what they hold for an ended session");
        }
        // Held before this pass and freed in it; anything held meanwhile stays held.
        let freed: Vec<&KeptHolding> = before.holdings.iter().filter(|held| !stayed.iter().any(|(kept, _)| kept == *held)).collect();
        let now = self.w.clock.wall();
        let archived = self
            .write(|doc| {
                let mut record = live(doc, id)?.ok_or_else(|| Refused::NoSession(SessionRef::from(id)))?;
                let to = table::next(record.state, EventKind::Ended, None).ok_or(Refused::Illegal { from: record.state, event: EventKind::Ended })?;
                record.holdings.retain(|held| !freed.contains(&held));
                record.state = to;
                record.stopped_from = None;
                record.ended = Some(now);
                record.ending = Some(why);
                let row = Row {
                    id: id.clone(),
                    callsign: record.callsign.clone(),
                    scarf: record.scarf.clone(),
                    garden: record.garden.clone(),
                    born: record.born,
                    ended: now,
                };
                doc.remove(&kept::live(id)?);
                doc.put(kept::ended(id)?, row)?;
                doc.put(kept::archive(id)?, record)?;
                Ok(())
            })
            .await;
        match archived {
            Ok(()) => {
                self.end_its_garden(id).await;
                Ended::Archived { kept: stayed.into_iter().filter_map(|(held, why)| Some(Kept { holding: Holding::try_from(&held).ok()?, why })).collect() }
            }
            Err(Refused::Unwritten(why)) => Ended::Unwritten(why),
            Err(_) => Ended::NotLive,
        }
    }

    /// The one pass after `end`: frees what ended sessions still hold, frees every worktree under
    /// the root whose owner holds it in no record (KI-24), and removes whole each archive past its
    /// garden's window that holds nothing.
    pub async fn sweep(&self, now: At, windows: &ArchiveWindows) -> Swept {
        let mut swept = Swept::default();
        let rested = |record: &Record| {
            record.state == SessionState::Resting
                && !self.never_idle.contains(&record.scarf)
                && record.since.unwrap_or(record.born).checked_add(windows.of(&record.garden).idle).is_ok_and(|until| until <= now)
        };
        for record in all::<Record>(&self.doc(), kept::LIVE).iter().filter(|record| rested(record)) {
            let why = format!("it rested past the {}-hour idle window", windows.of(&record.garden).idle.as_secs() / 3600);
            if let Ended::Archived { .. } = self.end(&record.id, EndReason::Cancelled { by: Hand::Tend, why }).await {
                swept.idled.push(record.id.clone());
            }
        }
        let doc = self.doc();
        let mut recorded = BTreeSet::new();
        for row in all::<Row>(&doc, kept::ENDED) {
            let Some(record) = kept::archive(&row.id).ok().and_then(|key| doc.get::<Record>(&key).ok().flatten()) else { continue };
            let stayed = self.free_all(&record.holdings).await;
            recorded.extend(stayed.iter().filter_map(|(held, _)| match held {
                KeptHolding::Worktree { path, .. } => Some(path.clone()),
                _ => None,
            }));
            let past = row.ended.checked_add(windows.of(&row.garden).archive).is_ok_and(|until| until <= now);
            let id = row.id.clone();
            let written = self
                .write(|doc| {
                    if past && stayed.is_empty() {
                        for key in [kept::ended(&id)?, kept::archive(&id)?, kept::brief(&id)?, kept::once(&id)?] {
                            doc.remove(&key);
                        }
                    } else {
                        // Unchanged, the part is not written again.
                        let mut kept = (*record).clone();
                        kept.holdings.retain(|held| stayed.iter().any(|(stays, _)| stays == held));
                        doc.put(kept::archive(&id)?, kept)?;
                    }
                    Ok(())
                })
                .await;
            match written {
                Ok(()) if past && stayed.is_empty() => swept.removed.push(id.clone()),
                Ok(()) => {}
                Err(refused) => tracing::warn!(session = id.as_str(), ?refused, "a swept archive was not written"),
            }
            swept.kept.extend(stayed.into_iter().filter_map(|(held, why)| Some((id.clone(), Kept { holding: Holding::try_from(&held).ok()?, why }))));
        }
        recorded.extend(all::<Record>(&doc, kept::LIVE).iter().filter_map(|record| worktree_of(record).map(|wt| wt.path)));
        match self.worktrees.held().await {
            Err(fault) => swept.unread = Some(format!("{fault:?}")),
            Ok(held) => {
                for orphan in held.into_iter().filter(|wt| !recorded.contains(&wt.path)) {
                    if let Err(why) = self.free_worktree(&orphan).await {
                        swept.kept.push((orphan.owner.clone(), Kept { holding: Holding::Worktree(orphan), why }));
                    }
                }
            }
        }
        swept
    }

    /// How many sessions this machine holds live and archived, and the worktrees they hold.
    pub fn storage(&self) -> StorageLine {
        let doc = self.doc();
        let live = all::<Record>(&doc, kept::LIVE);
        StorageLine {
            machine: self.machine.clone(),
            live: live.len(),
            archived: doc.keys(kept::ENDED).count(),
            worktrees: live.iter().filter(|record| worktree_of(record).is_some()).count(),
        }
    }

    /// Follows every conversation's turns for as long as they are told: its state moves with them,
    /// D6 is asked where it runs next at each turn's end and each refusal, a move is handed back
    /// through `TurnEvents::switch`, and the route and conversation it lands on are recorded. A
    /// switch answers only once it lands, after the turn it was asked in, so its answer is awaited
    /// beside the events, never before the next one.
    pub async fn follow(&self) {
        let mut events = self.turns.subscribe();
        let mut switches = FuturesUnordered::new();
        loop {
            tokio::select! {
                biased;
                Some(()) = switches.next() => {}
                heard = events.next() => match heard {
                    Some((id, event)) => switches.extend(self.heard(&id, event).await),
                    None => return,
                },
                () = self.next_wake() => switches.extend(self.woken().await),
            }
        }
    }

    /// Resolves at D6's one timer: the next moment a mark ends, a retry is due or a spent account
    /// is tried; never while none is ahead.
    async fn next_wake(&self) {
        let Some(at) = self.models.next_wake() else { return futures::future::pending().await };
        let wait = Duration::try_from(at.duration_since(self.w.clock.wall())).unwrap_or(Duration::ZERO);
        self.w.timers.sleep_until(self.w.clock.now() + wait).await;
    }

    /// The sessions whose running turn a model refused.
    fn refused_turns(&self) -> MutexGuard<'_, BTreeSet<SessionId>> {
        self.refused_turns.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// A helper's refused turn Tend will not ask again wakes its planter, each such turn once: a
    /// resting planter starts a turn on it, and no later failure replaces one it has not read.
    async fn tell_planter(&self, helper: &Record, refusal: &ModelRefusal, why: &str) {
        let Some(planter) = &helper.parent else { return };
        if let Err(refusal) = self.turns.wake(planter, handoff::helper_failed(&helper.callsign, &helper.id, refusal, why)).await {
            tracing::warn!(session = planter.as_str(), why = refusal.why, "a planter was not told its helper failed");
        }
    }

    async fn retry_over(&self, id: &SessionId) {
        if let Err(error) = self.models.retry_over(id).await {
            tracing::warn!(session = id.as_str(), %error, "a retry's end was not kept");
        }
    }

    /// D6's timer fired: a refused turn whose retry is due is asked again, every spent account due a
    /// try is tried, and every live session is woken, so one off its best rung moves back up as that
    /// rung frees.
    async fn woken(&self) -> Vec<BoxFuture<'_, ()>> {
        match self.models.due_retries().await {
            Ok(due) => {
                for id in due {
                    if let Err(refusal) = self.turns.ask_again(&id).await {
                        tracing::warn!(session = id.as_str(), why = refusal.why, "a refused turn was not asked again");
                    }
                }
            }
            Err(error) => tracing::warn!(%error, "a due retry was not kept"),
        }
        if let Err(error) = self.models.try_spent().await {
            tracing::warn!(%error, "a spent account's try was not kept");
        }
        let mut moves = Vec::new();
        for record in all::<Record>(&self.doc(), kept::LIVE) {
            moves.extend(self.route(&record, record.route.clone(), RoutingEvent::Wake).await);
        }
        moves
    }

    /// Takes one event in; a switch it asks for comes back for `follow` to await.
    async fn heard(&self, id: &SessionId, event: TurnEvent) -> Option<BoxFuture<'_, ()>> {
        let moved = match &event {
            TurnEvent::Started => Some(Event::TurnStarted),
            TurnEvent::Ended => Some(Event::TurnEnded),
            TurnEvent::Stalled { silent_for } => Some(Event::Stalled { silent_for: *silent_for }),
            TurnEvent::Working => Some(Event::Spoke),
            _ => None,
        };
        let Ok(Some(record)) = live(&self.doc(), id) else { return None };
        if let Some(moved) = moved
            && let Err(Refused::Unwritten(why)) = self.apply(id, record.version, moved).await
        {
            tracing::warn!(session = id.as_str(), %why, "a session's state was not written");
        }
        let route = record.route.clone();
        match event {
            TurnEvent::Started => {
                // A retry already asked starts this turn itself, and its count goes on.
                self.refused_turns().remove(id);
                if self.models.retry_pending(id) {
                    self.retry_over(id).await;
                }
            }
            TurnEvent::Ended => {
                if !self.refused_turns().remove(id) {
                    self.retry_over(id).await;
                }
                return self.route(&record, route, RoutingEvent::Idle).await;
            }
            TurnEvent::ModelRefused(refusal) => {
                let first = self.refused_turns().insert(id.clone());
                if let Err(error) = self.models.mark(&Account::of(&route), &refusal, self.w.clock.wall()).await {
                    tracing::warn!(session = id.as_str(), %error, "a refusal was not marked");
                }
                let decision = self.models.decide(
                    &record.id,
                    &record.scarf,
                    &Standing { route: route.clone(), started_here: route == record.home },
                    &RoutingEvent::Refused(refusal.clone()),
                );
                if let Some((text, detail)) = handoff::limit_note(&route, &refusal, &decision, self.w.clock.wall()).filter(|_| first)
                    && let Err(why) = self.turns.note(id, text, detail).await
                {
                    tracing::warn!(session = id.as_str(), why = why.why, "a usage limit's note was not written");
                }
                let moved = self.act(&record, route, decision).await;
                if moved.is_none() {
                    let retried = self.models.last_retry(id).map_or(0, |last| last.retried + 1);
                    match self.models.retry(id, &refusal, retried).await {
                        Ok(Retry::Never(why)) => self.tell_planter(&record, &refusal, &why).await,
                        Ok(Retry::At(_)) => {}
                        Err(error) => tracing::warn!(session = id.as_str(), %error, "a retry was not kept"),
                    }
                }
                return moved;
            }
            TurnEvent::Switched(to) => {
                self.landed(id, |record| {
                    if record.route != to {
                        record.left_from = (to != record.home).then(|| record.route.clone());
                        record.route = to;
                    }
                })
                .await;
            }
            TurnEvent::Resumable(token) => self.landed(id, |record| record.resume = Some(token.0)).await,
            TurnEvent::Stopped(_) | TurnEvent::PersonSaid => self.retry_over(id).await,
            _ => {}
        }
        None
    }

    /// Puts session `id`, when it has not spoken yet, on the route its scarf resolves to now, so what
    /// the person chose since it was recorded holds for its first words.
    ///
    /// # Errors
    /// `Held` when D6 has no route for its scarf.
    pub async fn route_anew(&self, id: &SessionId) -> Result<(), Refused> {
        let Some(view) = self.get(&SessionRef::from(id)).filter(|view| view.resume.is_none()) else { return Ok(()) };
        let route = self.models.resolve_spawn(&view.scarf, None, None, None).map_err(Refused::Held)?;
        self.landed(id, |record| {
            record.left_from = None;
            record.route = route.clone();
            record.home = route;
        })
        .await;
        Ok(())
    }

    /// Asks D6 where the session runs next, and hands a move back to its conversation: the switch
    /// is asked now and answers once it lands. Once it lands the program there is told why it holds
    /// the conversation, and one a refusal moved it to carries the cut-off turn on at once.
    async fn route(&self, record: &Record, route: Route, event: RoutingEvent) -> Option<BoxFuture<'_, ()>> {
        let decision = self.models.decide(&record.id, &record.scarf, &Standing { route: route.clone(), started_here: route == record.home }, &event);
        self.act(record, route, decision).await
    }

    /// Hands a move D6 decided back to its conversation, as `route` does.
    async fn act(&self, record: &Record, route: Route, decision: Decision) -> Option<BoxFuture<'_, ()>> {
        let Decision::Move { to, why } = decision else { return None };
        if let Err(error) = self.models.moved(&record.id, &route, &to, &why).await {
            tracing::warn!(session = record.id.as_str(), %error, "a move was not kept");
        }
        let told = handoff::told(&route, &to, &why);
        let (id, switch) = (record.id.clone(), self.turns.switch(&record.id, to));
        Some(Box::pin(async move {
            if let Err(refusal) = switch.await {
                tracing::warn!(session = id.as_str(), why = refusal.why, "a move was refused");
                return;
            }
            if let Err(refusal) = self.turns.notify(&id, told).await {
                tracing::warn!(session = id.as_str(), why = refusal.why, "the program a move landed on was not told why");
            }
            if let Why::Left(_) = why
                && let Err(refusal) = self.turns.ask_again(&id).await
            {
                tracing::warn!(session = id.as_str(), why = refusal.why, "the program a refusal moved to was not asked to carry on");
            }
        }))
    }

    /// Writes what the conversation reported into the session's record.
    async fn landed(&self, id: &SessionId, change: impl FnOnce(&mut Record)) {
        let written = self
            .write(|doc| {
                let mut record = live(doc, id)?.ok_or_else(|| Refused::NoSession(SessionRef::from(id)))?;
                change(&mut record);
                doc.put(kept::live(id)?, record)?;
                Ok(())
            })
            .await;
        if let Err(refused) = written {
            tracing::warn!(session = id.as_str(), ?refused, "what a conversation reported was not recorded");
        }
    }
}

impl SessionLookup for Sessions {
    fn find(&self, r: &SessionRef) -> Option<RosterEntry> {
        self.roster.borrow().find(r).cloned()
    }

    fn watch(&self) -> watch::Receiver<Arc<Roster>> {
        self.roster.subscribe()
    }

    fn ended(&self, r: &SessionRef) -> bool {
        let doc = self.doc();
        Self::resolve(&doc, r).is_some_and(|id| has_ended(&doc, &id))
    }
}
