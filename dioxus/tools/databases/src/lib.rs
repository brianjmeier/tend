//! Pantry's database pool and the database tools agents call. An agent's `database` call leases
//! straight from the pool and answers at once: ready, seeding, or its place in line; the slow work
//! (starting a database, the repository's seed, putting databases away) runs in the pool's pass,
//! and its outcome reaches the holder by mail. The Supabase CLI, docker and `df` run through
//! `World::processes`; the pool's record is one file written whole.

mod pass;
mod record;

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tend_sdk::wire::{Condition, Control, Done, IdError};
use tend_sdk::{
    Answer, At, BoxFuture, Cx, Hand, MonitorSpec, Refusal, RefusalKind, RosterEntry, Schema, SessionId, SessionLookup, SessionRef, SettingDecl, SettingId,
    Then, Tool, ToolId, Toolset, When, WorkState,
};

pub use pass::pass;
pub use record::Needs;
use record::{Database, DbState, Held, Lease, LeaseState};

/// A lease from the pool, as its holder names it to give it back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct LeaseId(pub String);

/// One database in the pool.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct StackId(pub String);

/// What an agent asks the `database` tool for.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DbRequest {
    pub needs: Needs,
    /// `main` unless the agent names another; a session holds at most three names.
    #[serde(default = "main")]
    pub name: String,
    /// A clean database of the caller's own, seeded, never the shared one.
    #[serde(default)]
    pub fresh: bool,
}

fn main() -> String {
    "main".to_owned()
}

/// A lease the caller wants: its checkout's schema and what it needs.
#[derive(Debug, Clone, PartialEq)]
pub struct StackSpec {
    pub name: String,
    pub needs: Needs,
    pub fresh: bool,
    /// The caller's worktree; its `supabase` folder is the schema's source.
    pub worktree: PathBuf,
    /// The digest of the schema: its config and migrations.
    pub schema: String,
    /// The migrations the checkout holds, by file name.
    pub migrations: Vec<String>,
}

/// A running database a lease holds, and since when.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Holding {
    pub holder: SessionId,
    pub since: At,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StackState {
    Ready,
    /// Running; the repository's seed has not run on it yet.
    Seeding,
    Starting,
    /// Waiting for another database to stop: its place in line, and every lease holding a running
    /// database.
    InLine {
        place: usize,
        running: Vec<Holding>,
    },
}

/// Where a lease landed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stack {
    pub id: StackId,
    pub lease: LeaseId,
    pub url: String,
    pub address: String,
    pub env: PathBuf,
    pub state: StackState,
    /// Migrations the database holds that the caller's checkout lacks.
    pub extra: Vec<String>,
}

pub(crate) const ROOT: &str = "databases.root";
pub(crate) const CLI: &str = "databases.cli";
pub(crate) const MAX_RUNNING: &str = "databases.maxRunning";
pub(crate) const SEED: &str = "databases.seed";
const MOST_NAMES: usize = 3;

/// An id from a literal this crate spells; its tests parse every one.
pub(crate) fn id<T: std::str::FromStr<Err = IdError>>(text: &str) -> T {
    text.parse().unwrap_or_else(|error| panic!("{error}"))
}

pub(crate) fn refusal(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

pub(crate) fn broken(why: impl std::fmt::Display) -> Refusal {
    refusal(RefusalKind::Invalid, format!("Your source is broken: {why}. Fix it; asking again unchanged fails the same way."))
}

pub(crate) fn root(cx: &Cx) -> Result<PathBuf, Refusal> {
    cx.setting::<Option<String>>(&id(ROOT))
        .filter(|root| Path::new(root).is_absolute())
        .map(PathBuf::from)
        .ok_or_else(|| refusal(RefusalKind::Invalid, format!("Pantry has no folder of its own: set {ROOT} in Home's settings to an absolute path")))
}

pub(crate) fn holder_of(cx: &Cx) -> Result<SessionId, Refusal> {
    match &cx.caller().who {
        Hand::Session(session) => Ok(session.clone()),
        other => Err(refusal(RefusalKind::Invalid, format!("only a session holds a database, not {other:?}"))),
    }
}

/// How a holder reads on a refusal or a place in line.
pub(crate) fn named(sessions: &dyn SessionLookup, holder: &SessionId) -> String {
    match sessions.find(&SessionRef::from(holder)) {
        Some(entry) => {
            let state = match entry.state {
                WorkState::Done { .. } | WorkState::Idle => "paused",
                _ => "working",
            };
            format!("{} (session {holder}, {state}", entry.callsign)
        }
        None => format!("off the board · {holder} (gone"),
    }
}

/// Mails `body` to `to` now, waking it if it rests.
pub(crate) async fn tell(cx: &Cx, to: &SessionId, body: String) -> Answer {
    cx.monitor(MonitorSpec { when: When::At(cx.world().clock.wall()), then: Then::Wake { to: to.clone(), body } }).await
}

/// Writes `url` to `env`, in a `.pantry` folder that ignores itself.
pub(crate) async fn write_env(cx: &Cx, env: &Path, url: &str) -> Result<(), Refusal> {
    let files = &cx.world().files;
    let folder = env.parent().unwrap_or(env);
    let failed = |error: std::io::Error| refusal(RefusalKind::Unreachable, format!("Pantry cannot write {}: {error}", folder.display()));
    files.write_atomic(&folder.join(".gitignore"), "*\n".into()).await.map_err(failed)?;
    files.write_atomic(env, format!("DATABASE_URL={url}\n").into()).await.map_err(failed)
}

/// Places the caller's lease named `want.name`: on a shared database of its schema that covers
/// what it needs, or on a new one. A repeat ask answers the lease it already has; a changed ask gets
/// a new lease, and the one it replaces stays as it was until the new one is ready.
///
/// # Errors
///
/// `Invalid` for a caller that is no session, a fourth name, or no pool folder; `Unreachable` when the
/// pool's record cannot be read or written.
pub async fn lease(cx: &Cx, want: StackSpec) -> Result<Stack, Refusal> {
    let holder = holder_of(cx)?;
    let cli: String = cx.setting(&id(CLI));
    let most: usize = cx.setting(&id(MAX_RUNNING));
    let mut held = Held::open(cx, &root(cx)?).await?;
    let now = cx.world().clock.wall();
    let rec = &mut held.record;
    let mine = |lease: &&Lease| lease.holder == holder && lease.name == want.name;
    let ready = rec.leases.iter().find(|lease| mine(lease) && lease.state == LeaseState::Ready).cloned();
    let pending = rec.leases.iter().find(|lease| mine(lease) && lease.state != LeaseState::Ready).cloned();
    let fits = |db: &Database| db.schema == want.schema && db.cli == cli && db.needs >= want.needs && db.shared != want.fresh;
    // A shared database the holder already has keeps serving a checkout it is ahead of, never one ahead of it.
    let serves = |lease: &Lease| {
        rec.database(&lease.database).is_some_and(|db| {
            fits(db) || !want.fresh && db.shared && db.cli == cli && db.needs >= want.needs && want.migrations.iter().all(|m| db.migrations.contains(m))
        })
    };
    let kept = pending.as_ref().filter(|lease| serves(lease)).or(ready.as_ref().filter(|lease| !want.fresh && serves(lease)));
    let lease = match kept {
        Some(lease) => lease.clone(),
        None => {
            let names: BTreeSet<&str> = rec.leases.iter().filter(|l| l.holder == holder && l.name != want.name).map(|l| l.name.as_str()).collect();
            if names.len() >= MOST_NAMES {
                return Err(refusal(RefusalKind::Invalid, format!("a session holds at most {MOST_NAMES} databases; give one of {names:?} back first")));
            }
            if let Some(stale) = pending {
                rec.leases.retain(|lease| lease.id != stale.id);
            }
            let reuse = (!want.fresh)
                .then(|| rec.databases.iter().filter(|db| fits(db)).max_by_key(|db| db.state == DbState::Running).map(|db| db.id.clone()))
                .flatten();
            let database = match reuse {
                Some(found) => found,
                None => {
                    let db = Database {
                        id: format!("db-{}", cx.world().ids.mint()),
                        schema: want.schema.clone(),
                        cli: cli.clone(),
                        needs: want.needs,
                        shared: !want.fresh,
                        slot: rec.free_slot(),
                        state: DbState::Queued,
                        migrations: want.migrations.clone(),
                        source: want.worktree.join("supabase"),
                        queued_at: now,
                        idle_since: None,
                        seeded: false,
                    };
                    let id = db.id.clone();
                    rec.databases.push(db);
                    id
                }
            };
            let running = rec.database(&database).is_some_and(|db| db.state == DbState::Running);
            let lease = Lease {
                id: format!("lease-{}", cx.world().ids.mint()),
                holder: holder.clone(),
                name: want.name.clone(),
                database,
                worktree: want.worktree.clone(),
                state: if running { LeaseState::Ready } else { LeaseState::Waiting },
                granted_at: now,
                replaces: ready.map(|old| old.id),
            };
            if let (LeaseState::Ready, Some(old)) = (lease.state, &lease.replaces) {
                let dropped: Vec<String> = rec.leases.iter().filter(|other| &other.id == old).map(|other| other.database.clone()).collect();
                rec.leases.retain(|other| &other.id != old);
                for db in dropped {
                    let leased = rec.leased(&db);
                    if let Some(db) = rec.database_mut(&db).filter(|_| !leased) {
                        db.idle_since = Some(now);
                    }
                }
            }
            rec.leases.push(lease.clone());
            lease
        }
    };
    let Some(db) = rec.database_mut(&lease.database) else {
        return Err(refusal(RefusalKind::Unreachable, "Pantry lost the database before it was ready"));
    };
    db.idle_since = None;
    if let DbState::Stopped { .. } = db.state {
        db.state = DbState::Queued;
    }
    let db = db.clone();
    let state = match (lease.state, &db.state) {
        (LeaseState::Ready, _) => StackState::Ready,
        (LeaseState::Seeding, _) => StackState::Seeding,
        (LeaseState::Waiting, _) if rec.running() < most => StackState::Starting,
        (LeaseState::Waiting, _) => {
            let mut queued: Vec<&Database> = rec.databases.iter().filter(|other| other.state == DbState::Queued).collect();
            queued.sort_by(|a, b| (a.queued_at, &a.id).cmp(&(b.queued_at, &b.id)));
            let place = queued.iter().position(|other| other.id == db.id).map_or(queued.len(), |at| at + 1);
            let running = rec
                .leases
                .iter()
                .filter(|other| rec.database(&other.database).is_some_and(|db| db.state == DbState::Running))
                .map(|other| Holding { holder: other.holder.clone(), since: other.granted_at })
                .collect();
            StackState::InLine { place, running }
        }
    };
    let extra = db.migrations.iter().filter(|m| !want.migrations.contains(m)).cloned().collect();
    held.save(cx).await?;
    Ok(Stack {
        id: StackId(db.id.clone()),
        lease: LeaseId(lease.id.clone()),
        url: db.url(),
        address: format!("127.0.0.1:{}", db.port()),
        env: lease.env(),
        state,
        extra,
    })
}

/// Puts away a database no lease holds: stopped, its data and folder removed.
pub async fn give_back(cx: &Cx, s: &StackId) -> Answer {
    let root = match root(cx) {
        Ok(root) => root,
        Err(refused) => return Answer::Refused(refused),
    };
    let mut held = match Held::open(cx, &root).await {
        Ok(held) => held,
        Err(refused) => return Answer::Refused(refused),
    };
    let Some(db) = held.record.database(&s.0).cloned() else {
        let closest = held.record.databases.iter().take(3).map(|db| db.id.clone()).collect();
        return Answer::Refused(refusal(RefusalKind::Unknown { closest }, format!("the pool holds no database {}", s.0)));
    };
    if held.record.leased(&db.id) {
        return Answer::Refused(refusal(RefusalKind::Denied, format!("{} is leased; its holder gives the lease back first", db.id)));
    }
    if let Err(why) = pass::put_away(cx, &root, &db).await {
        return Answer::Refused(refusal(RefusalKind::Unreachable, why));
    }
    held.record.databases.retain(|other| other.id != db.id);
    match held.save(cx).await {
        Ok(()) => Answer::Done(Done::new("putAway", db.id)),
        Err(refused) => Answer::Refused(refused),
    }
}

/// The checkout's schema: its config and migrations, with two migrations of one version refused.
async fn checkout(cx: &Cx, worktree: &Path) -> Result<(String, Vec<String>), Refusal> {
    let files = &cx.world().files;
    let source = worktree.join("supabase");
    let config =
        files.read(&source.join("config.toml")).await.map_err(|error| broken(format!("{} has no supabase/config.toml ({error})", worktree.display())))?;
    let folder = source.join("migrations");
    let listed = files.list(&folder).await.unwrap_or_default();
    let mut digest = Sha256::new();
    digest.update(&config);
    let mut migrations = Vec::new();
    for path in listed {
        let Some(name) = path.file_name().map(|n| n.to_string_lossy().into_owned()) else { continue };
        let version = name.split('_').next().unwrap_or_default();
        if let Some(twin) = migrations.iter().find(|other: &&String| other.split('_').next() == Some(version)) {
            return Err(broken(format!("the migrations {twin} and {name} share the version {version}; renumber one")));
        }
        let bytes = files.read(&path).await.map_err(|error| broken(format!("{} cannot be read: {error}", path.display())))?;
        digest.update(name.as_bytes());
        digest.update(&bytes);
        migrations.push(name);
    }
    let schema = digest.finalize().iter().take(8).map(|b| format!("{b:02x}")).collect();
    Ok((schema, migrations))
}

fn ordinal(n: usize) -> String {
    let suffix = match (n % 10, n % 100) {
        (1, 11) | (2, 12) | (3, 13) => "th",
        (1, _) => "st",
        (2, _) => "nd",
        (3, _) => "rd",
        _ => "th",
    };
    format!("{n}{suffix}")
}

/// The `database` tool: a lease from the pool for the caller's checkout, answered at once.
pub async fn database(cx: &Cx, sessions: &dyn SessionLookup, req: DbRequest) -> Answer {
    match database_now(cx, sessions, req).await {
        Ok(answer) => answer,
        Err(refused) => Answer::Refused(refused),
    }
}

async fn database_now(cx: &Cx, sessions: &dyn SessionLookup, req: DbRequest) -> Result<Answer, Refusal> {
    let holder = holder_of(cx)?;
    let entry: RosterEntry =
        sessions.find(&SessionRef::from(&holder)).ok_or_else(|| refusal(RefusalKind::Gone, format!("the roster has no session {holder}")))?;
    let worktree = entry.worktree.ok_or_else(|| refusal(RefusalKind::Invalid, "you hold no worktree, so there is no checkout to give a database to"))?;
    let (schema, migrations) = checkout(cx, &worktree).await?;
    let stack = lease(cx, StackSpec { name: req.name.clone(), needs: req.needs, fresh: req.fresh, worktree, schema, migrations }).await?;
    Ok(match stack.state {
        StackState::Ready => {
            write_env(cx, &stack.env, &stack.url).await?;
            let mut done =
                Done::new("lease", stack.lease.0).with("database", stack.url).with("address", stack.address).with("env", stack.env.display().to_string());
            if !stack.extra.is_empty() {
                done = done.with(
                    "note",
                    format!(
                        "This is the shared database of your schema. It holds migrations your checkout lacks: {}. Ask with fresh: true for a clean database of your own checkout.",
                        stack.extra.join(", ")
                    ),
                );
            }
            Answer::Done(done)
        }
        StackState::Seeding | StackState::Starting => {
            Answer::Queued(Condition { waits_for: format!("seeding {}: Pantry is starting and seeding it; ready arrives by mail", req.name) })
        }
        StackState::InLine { place, running } => {
            let holders: Vec<String> = running.iter().map(|h| format!("{} since {})", named(sessions, &h.holder), h.since)).collect();
            Answer::Queued(Condition { waits_for: format!("another database to stop, {} in line; running for {}", ordinal(place), holders.join(", ")) })
        }
    })
}

/// Who may give back `holder`'s lease: the holder, the session that started it, or the person.
fn may_release(by: &Hand, holder: &SessionId, supervisor: Option<&SessionId>) -> bool {
    match by {
        Hand::Person => true,
        Hand::Session(session) => session == holder || supervisor == Some(session),
        Hand::Tendy(_) | Hand::Tend => false,
    }
}

/// The `releaseDatabase` tool: gives a lease back for its holder, the holder's supervisor or the person.
pub async fn release(cx: &Cx, sessions: &dyn SessionLookup, lease: &LeaseId) -> Answer {
    match release_now(cx, sessions, lease).await {
        Ok(done) => Answer::Done(done),
        Err(refused) => Answer::Refused(refused),
    }
}

async fn release_now(cx: &Cx, sessions: &dyn SessionLookup, lease: &LeaseId) -> Result<Done, Refusal> {
    let mut held = Held::open(cx, &root(cx)?).await?;
    let Some(found) = held.record.leases.iter().find(|l| l.id == lease.0).cloned() else {
        let closest = held.record.leases.iter().filter(|l| l.id.starts_with("lease-")).take(3).map(|l| l.id.clone()).collect();
        return Err(refusal(RefusalKind::Unknown { closest }, format!("the pool holds no lease {}", lease.0)));
    };
    let supervisor = sessions.find(&SessionRef::from(&found.holder)).and_then(|entry| entry.parent);
    if !may_release(&cx.caller().who, &found.holder, supervisor.as_ref()) {
        let by = supervisor.as_ref().map_or_else(|| "its supervisor".to_owned(), |s| format!("its supervisor {}", named(sessions, s) + ")"));
        return Err(refusal(
            RefusalKind::Denied,
            format!("only its holder {}), {by} or the person may give back {}", named(sessions, &found.holder), found.id),
        ));
    }
    pass::drop_lease(cx, &mut held.record, &found).await;
    held.save(cx).await?;
    Ok(Done::new("released", found.id))
}

/// What the pool holds: every database and lease, and the Supabase stacks Pantry did not start.
pub async fn status(cx: &Cx) -> Result<Value, Refusal> {
    let held = Held::open(cx, &root(cx)?).await?;
    let strays = pass::strays(cx).await;
    Ok(json!({ "databases": held.record.databases, "leases": held.record.leases, "strays": strays }))
}

fn decoded<T: for<'de> Deserialize<'de>>(input: Value) -> Result<T, Answer> {
    serde_json::from_value(input).map_err(|error| Answer::Refused(refusal(RefusalKind::Invalid, error.to_string())))
}

enum Which {
    Status,
    Reclaim,
    Database,
    Release,
}

struct PoolTool {
    which: Which,
    sessions: Arc<dyn SessionLookup>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReleaseInput {
    lease: String,
}

impl Tool for PoolTool {
    fn id(&self) -> ToolId {
        id(match self.which {
            Which::Status => "pool.status",
            Which::Reclaim => "pool.reclaim",
            Which::Database => "database",
            Which::Release => "releaseDatabase",
        })
    }

    fn input(&self) -> Schema {
        Schema(match self.which {
            Which::Status => {
                json!({ "type": "object", "additionalProperties": false, "description": "Every database Pantry runs, who leases each, and the Supabase stacks it did not start." })
            }
            Which::Reclaim => {
                json!({ "type": "object", "additionalProperties": false, "description": "Runs Pantry's pass now: starts waiting databases, seeds, and puts away what nobody holds." })
            }
            Which::Database => json!({
                "type": "object",
                "additionalProperties": false,
                "required": ["needs"],
                "description": "A database for your checkout. Answers at once: ready with its address and the .pantry/<name>.env it wrote, or seeding (ready arrives by mail), or its place in line.",
                "properties": {
                    "needs": { "enum": ["db", "auth", "full"], "description": "db: Postgres only. auth: db plus kong, gotrue, PostgREST and Mailpit. full: auth plus realtime." },
                    "name": { "type": "string", "description": "main unless you hold another; at most three." },
                    "fresh": { "type": "boolean", "description": "true starts a clean database of your own, seeded, never the shared one." }
                }
            }),
            Which::Release => json!({
                "type": "object",
                "additionalProperties": false,
                "required": ["lease"],
                "properties": { "lease": { "type": "string" } },
                "description": "Gives a lease back: yours, one a session you started holds, or any for the person."
            }),
        })
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            match self.which {
                Which::Status => match status(cx).await {
                    Ok(pool) => Answer::Done(Done::new("pool", pool)),
                    Err(refused) => Answer::Refused(refused),
                },
                Which::Reclaim => pass(cx, self.sessions.as_ref()).await,
                Which::Database => match decoded::<DbRequest>(input) {
                    Ok(req) => database(cx, self.sessions.as_ref(), req).await,
                    Err(refused) => refused,
                },
                Which::Release => match decoded::<ReleaseInput>(input) {
                    Ok(req) => release(cx, self.sessions.as_ref(), &LeaseId(req.lease)).await,
                    Err(refused) => refused,
                },
            }
        })
    }
}

/// The pool's tools over the roster that names each holder, its worktree and its supervisor.
pub fn toolset(sessions: Arc<dyn SessionLookup>) -> Toolset {
    let tool = |which| Arc::new(PoolTool { which, sessions: sessions.clone() }) as Arc<dyn Tool>;
    let setting = |key: &str, label: &str, default: Value| SettingDecl { id: id::<SettingId>(key), label: label.to_owned(), default, control: Control::Text };
    Toolset {
        tools: vec![tool(Which::Status), tool(Which::Reclaim), tool(Which::Database), tool(Which::Release)],
        settings: vec![
            setting(ROOT, "The folder Pantry keeps its databases and record in (absolute)", Value::Null),
            setting(CLI, "The Supabase CLI Pantry runs", json!("supabase")),
            setting(MAX_RUNNING, "The most databases Pantry runs at once", json!(8)),
            setting(SEED, "The repository's seed, run in the holder's checkout on each new database (empty: none)", json!([])),
        ],
        secrets: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // traces: T8 keep "or the person; anyone else is refused, naming who may"
    #[test]
    fn the_person_may_give_back_any_lease_and_a_code_tendy_may_not() {
        let (holder, other): (SessionId, SessionId) = (id("holder"), id("other"));
        assert!(may_release(&Hand::Person, &holder, None));
        assert!(may_release(&Hand::Session(holder.clone()), &holder, None));
        assert!(may_release(&Hand::Session(other.clone()), &holder, Some(&other)));
        assert!(!may_release(&Hand::Session(other), &holder, None));
        assert!(!may_release(&Hand::Tend, &holder, None));
    }
}
