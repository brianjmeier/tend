//! The pool's record: every database and lease, kept in one file written whole or not at all, so a
//! crash never leaves half a record. Read and written only while the pool's lock is held, which also
//! holds the CLI work the pool has running: a start, seed or stop outlives the call that began it,
//! and the pass after it reads how it ended.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, PoisonError, Weak};

use futures::lock::{Mutex, OwnedMutexGuard};
use serde::{Deserialize, Serialize};
use tend_sdk::world::{Group, Processes};
use tend_sdk::{At, Cx, Refusal, RefusalKind, SessionId};

/// What a database runs, weakest first: a stronger one serves a weaker ask.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Needs {
    /// Postgres alone.
    Db,
    /// Postgres with kong, gotrue, PostgREST and Mailpit.
    Auth,
    /// `auth` and realtime.
    Full,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "state", deny_unknown_fields)]
pub enum DbState {
    /// Recorded, waiting for its start.
    Queued,
    Running,
    /// Stopped with its data kept.
    Stopped {
        since: At,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Database {
    pub id: String,
    /// The digest of the schema it was made from: config and migrations.
    pub schema: String,
    pub cli: String,
    pub needs: Needs,
    pub shared: bool,
    /// Its port block: 55000 + 100 × slot.
    pub slot: u16,
    pub state: DbState,
    /// The migrations it holds, by file name.
    pub migrations: Vec<String>,
    pub queued_at: At,
    /// Since when no lease names it, while it runs.
    pub idle_since: Option<At>,
    /// Whether the repository's seed has run on it.
    pub seeded: bool,
}

impl Database {
    /// The first port of its block.
    pub fn base(&self) -> u32 {
        55_000 + 100 * u32::from(self.slot)
    }

    pub fn port(&self) -> u32 {
        self.base() + 22
    }

    pub fn url(&self) -> String {
        format!("postgresql://postgres:postgres@127.0.0.1:{}/postgres", self.port())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LeaseState {
    /// Its database is not running yet.
    Waiting,
    /// Its database runs and the repository's seed has not run on it yet.
    Seeding,
    Ready,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Lease {
    pub id: String,
    pub holder: SessionId,
    /// The holder's name for it: `main`, or one it chose.
    pub name: String,
    pub database: String,
    /// The worktree whose `.pantry/<name>.env` holds its connection.
    pub worktree: PathBuf,
    pub state: LeaseState,
    pub granted_at: At,
    /// The holder's lease of the same name this one takes over once it is ready.
    pub replaces: Option<String>,
}

impl Lease {
    pub fn env(&self) -> PathBuf {
        self.worktree.join(".pantry").join(format!("{}.env", self.name))
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Record {
    pub databases: Vec<Database>,
    pub leases: Vec<Lease>,
}

impl Record {
    pub fn database(&self, id: &str) -> Option<&Database> {
        self.databases.iter().find(|db| db.id == id)
    }

    pub fn database_mut(&mut self, id: &str) -> Option<&mut Database> {
        self.databases.iter_mut().find(|db| db.id == id)
    }

    pub fn leased(&self, db: &str) -> bool {
        self.leases.iter().any(|lease| lease.database == db)
    }

    pub fn running(&self) -> usize {
        self.databases.iter().filter(|db| db.state == DbState::Running).count()
    }

    /// The lowest port block no database holds.
    pub fn free_slot(&self) -> u16 {
        (0..).find(|slot| self.databases.iter().all(|db| db.slot != *slot)).unwrap_or(u16::MAX)
    }
}

/// What a job does to its database.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Work {
    Start,
    /// The repository's seed, run for the `tries`th time.
    Seed {
        tries: u8,
    },
    /// Stops it, keeping its data.
    Stop,
    /// Stops it and removes its data and folder.
    PutAway,
}

/// CLI work running on one database until a pass reads how it ended.
pub struct Job {
    pub work: Work,
    pub group: Group,
}

/// The running jobs, by database.
pub type Jobs = BTreeMap<String, Job>;

/// Starts already counted against the running cap: they run, or soon will.
pub fn starting(jobs: &Jobs) -> usize {
    jobs.values().filter(|job| job.work == Work::Start).count()
}

/// The pool's lock and its running jobs, one per process table, since the jobs are that table's
/// groups: two gardens on worlds of their own never wait on each other. This crate's functions take
/// only a `Cx`, so the pool is found from the world it hands them.
fn pool(cx: &Cx) -> Arc<Mutex<Jobs>> {
    type Pools = Vec<(Weak<dyn Processes>, Arc<Mutex<Jobs>>)>;
    static POOLS: std::sync::Mutex<Pools> = std::sync::Mutex::new(Vec::new());
    let mut pools = POOLS.lock().unwrap_or_else(PoisonError::into_inner);
    pools.retain(|(processes, _)| processes.strong_count() > 0);
    let processes = Arc::downgrade(&cx.world().processes);
    if let Some((_, pool)) = pools.iter().find(|(held, _)| held.ptr_eq(&processes)) {
        return pool.clone();
    }
    let pool = Arc::new(Mutex::new(Jobs::new()));
    pools.push((processes, pool.clone()));
    pool
}

/// The record and the running jobs, held for one change.
pub struct Held {
    pub record: Record,
    pub jobs: OwnedMutexGuard<Jobs>,
    path: PathBuf,
}

fn unreachable(why: String) -> Refusal {
    Refusal { kind: RefusalKind::Unreachable, why }
}

impl Held {
    /// Takes the lock and reads the record under `root`; none yet is an empty pool. Nothing slow
    /// runs while it is held: a pass starts its CLI work and reads how it ended, never waits on it.
    ///
    /// # Errors
    ///
    /// `Unreachable` when the record cannot be read, or reads as anything but this pool's record: it is
    /// never guessed at, and nothing is changed.
    pub async fn open(cx: &Cx, root: &Path) -> Result<Held, Refusal> {
        let jobs = pool(cx).lock_owned().await;
        let path = root.join("pool.json");
        let record = match cx.world().files.read(&path).await {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|error| unreachable(format!("Pantry cannot read its record {} ({error}); nothing was changed", path.display())))?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Record::default(),
            Err(error) => return Err(unreachable(format!("Pantry cannot read its record {}: {error}", path.display()))),
        };
        Ok(Held { record, jobs, path })
    }

    /// # Errors
    ///
    /// `Unreachable` when the record cannot be written; the one before it stays whole.
    pub async fn save(&mut self, cx: &Cx) -> Result<(), Refusal> {
        let bytes = serde_json::to_vec_pretty(&self.record).map_err(|error| unreachable(error.to_string()))?;
        cx.world()
            .files
            .write_atomic(&self.path, bytes.into())
            .await
            .map_err(|error| unreachable(format!("Pantry cannot write its record {}: {error}", self.path.display())))
    }
}
