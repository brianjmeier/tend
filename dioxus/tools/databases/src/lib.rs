//! Pantry's database pool and the database tools agents call. An agent's `database` call leases
//! straight from the pool and answers at once: ready, seeding, or its place in line; the slow work
//! (starting a database, the repository's seed, putting databases away) runs in the pool's pass,
//! and its outcome reaches the holder by mail. The Supabase CLI, docker and `df` run through
//! `World::processes`; the pool's record is one file written whole.

mod pass;
mod record;
mod schema;

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::wire::{Condition, Control, Done, Waits};
use tend_sdk::{
    Answer, At, BoxFuture, Cx, Hand, Refusal, RefusalKind, Roster, Schema, SessionId, SettingDecl, SettingId, Tool, ToolId, Toolset, ToolsetId, WorkState,
};

pub use pass::pass;
pub use record::Needs;
use record::{Database, DbState, Held, Lease, LeaseState, Work, starting};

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
    /// The caller's worktree, where its `.pantry/<name>.env` is written.
    pub worktree: PathBuf,
    /// The digest of the schema, whose snapshot the pool keeps from the caller's checkout.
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

/// Where a fresh install keeps Pantry's folder, under its data folder.
pub const ROOT_AT: &str = "databases";
pub const ROOT: SettingId = SettingId::from_static("databases.root");
pub(crate) const CLI: SettingId = SettingId::from_static("databases.cli");
pub(crate) const MAX_RUNNING: SettingId = SettingId::from_static("databases.maxRunning");
pub(crate) const SEED: SettingId = SettingId::from_static("databases.seed");
const MOST_NAMES: usize = 3;

pub(crate) fn refusal(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

pub(crate) fn broken(why: impl std::fmt::Display) -> Refusal {
    refusal(RefusalKind::Invalid, format!("Your source is broken: {why}. Fix it; asking again unchanged fails the same way."))
}

pub(crate) fn root(cx: &Cx) -> Result<PathBuf, Refusal> {
    cx.setting::<Option<String>>(&ROOT)?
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
pub(crate) fn named(roster: &Roster, holder: &SessionId) -> String {
    match roster.get(holder) {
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

/// Refuses a `.pantry` folder that is a symlink, or one that cannot be told from one, so nothing is
/// written or removed through it.
pub(crate) async fn real_folder(cx: &Cx, folder: &Path) -> Result<(), Refusal> {
    match cx.world().files.is_symlink(folder).await {
        Ok(false) => Ok(()),
        Ok(true) => Err(refusal(RefusalKind::Invalid, format!("{} is a symlink; Pantry writes only into a real folder: remove the link", folder.display()))),
        Err(error) => Err(refusal(RefusalKind::Invalid, format!("Pantry cannot tell whether {} is a symlink: {error}", folder.display()))),
    }
}

/// Writes `url` to `env`, in a `.pantry` folder that ignores itself.
pub(crate) async fn write_env(cx: &Cx, env: &Path, url: &str) -> Result<(), Refusal> {
    let files = &cx.world().files;
    let folder = env.parent().unwrap_or(env);
    real_folder(cx, folder).await?;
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
    let short = (1..=32).contains(&want.name.len()) && want.name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if !short {
        return Err(refusal(RefusalKind::Invalid, format!("a database's name is letters, digits, - and _, at most 32 of them; {:?} is not", want.name)));
    }
    let holder = holder_of(cx)?;
    let cli: String = cx.setting(&CLI)?;
    let most: usize = cx.setting(&MAX_RUNNING)?;
    let mut held = Held::open(cx, &root(cx)?).await?;
    let now = cx.world().clock.wall();
    let busy = starting(&held.jobs);
    let works: BTreeMap<String, Work> = held.jobs.iter().map(|(db, job)| (db.clone(), job.work)).collect();
    let work_on = |db: &str| works.get(db).copied();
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
                .then(|| {
                    rec.databases
                        .iter()
                        .filter(|db| fits(db) && !matches!(work_on(&db.id), Some(Work::Stop | Work::PutAway)))
                        .max_by_key(|db| db.state == DbState::Running)
                        .map(|db| db.id.clone())
                })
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
        (LeaseState::Waiting, _) if work_on(&db.id) == Some(Work::Start) || rec.running() + busy < most => StackState::Starting,
        (LeaseState::Waiting, _) => {
            let mut queued: Vec<&Database> = rec.databases.iter().filter(|other| other.state == DbState::Queued && work_on(&other.id).is_none()).collect();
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

/// Puts away a database no lease holds: stopped, its data and folder removed. It leaves the record
/// before the CLI stops it, so nothing leases it meanwhile.
pub async fn give_back(cx: &Cx, s: &StackId) -> Answer {
    match give_back_now(cx, s).await {
        Ok(done) => Answer::Done(done),
        Err(refused) => Answer::Refused(refused),
    }
}

async fn give_back_now(cx: &Cx, s: &StackId) -> Result<Done, Refusal> {
    let root = root(cx)?;
    let mut held = Held::open(cx, &root).await?;
    let Some(db) = held.record.database(&s.0).map(|db| db.id.clone()) else {
        let closest = held.record.databases.iter().take(3).map(|db| db.id.clone()).collect();
        return Err(refusal(RefusalKind::Unknown { closest }, format!("the pool holds no database {}", s.0)));
    };
    if held.record.leased(&db) || held.jobs.contains_key(&db) {
        return Err(refusal(RefusalKind::Denied, format!("{db} is leased or busy; its holder gives the lease back first, and a pass ends its work")));
    }
    held.record.databases.retain(|other| other.id != db);
    held.save(cx).await?;
    drop(held);
    pass::put_away(cx, &root, &db).await.map_err(|why| refusal(RefusalKind::Unreachable, format!("{db} left the pool, but {why}")))?;
    Ok(Done::new("putAway", db))
}

/// A waiting note names this many running holders, then counts the rest.
const HOLDERS_NAMED: usize = 3;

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
pub async fn database(cx: &Cx, req: DbRequest) -> Answer {
    match database_now(cx, req).await {
        Ok(answer) => answer,
        Err(refused) => Answer::Refused(refused),
    }
}

async fn database_now(cx: &Cx, req: DbRequest) -> Result<Answer, Refusal> {
    let holder = holder_of(cx)?;
    let roster = cx.roster();
    let entry = roster.get(&holder).ok_or_else(|| refusal(RefusalKind::Gone, format!("the roster has no session {holder}")))?;
    let worktree =
        entry.worktree.clone().ok_or_else(|| refusal(RefusalKind::Invalid, "you hold no worktree, so there is no checkout to give a database to"))?;
    real_folder(cx, &worktree.join(".pantry")).await?;
    let (schema, migrations) = schema::snapshot(cx, &root(cx)?, &worktree).await?;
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
        StackState::Seeding | StackState::Starting => Answer::Queued(Condition {
            waits_for: format!("seeding {} under lease {}: Pantry is starting and seeding it; ready arrives by mail", req.name, stack.lease.0),
            on: Waits::Authored,
        }),
        StackState::InLine { place, running } => {
            let mut holders: Vec<String> = running.iter().take(HOLDERS_NAMED).map(|h| format!("{} since {})", named(&roster, &h.holder), h.since)).collect();
            if running.len() > HOLDERS_NAMED {
                holders.push(format!("and {} more", running.len() - HOLDERS_NAMED));
            }
            Answer::Queued(Condition {
                waits_for: format!("another database to stop, {} in line under lease {}; running for {}", ordinal(place), stack.lease.0, holders.join(", ")),
                on: Waits::Authored,
            })
        }
    })
}

/// Who may give back `holder`'s lease: the holder, the session that started it, or the person.
fn may_release(by: &Hand, holder: &SessionId, supervisor: Option<&SessionId>) -> bool {
    match by {
        Hand::Person => true,
        Hand::Session(session) => session == holder || supervisor == Some(session),
        Hand::Tendy(_) | Hand::Tend | Hand::Machine(_) => false,
    }
}

/// The `releaseDatabase` tool: gives a lease back for its holder, the holder's supervisor or the person.
pub async fn release(cx: &Cx, lease: &LeaseId) -> Answer {
    match release_now(cx, lease).await {
        Ok(done) => Answer::Done(done),
        Err(refused) => Answer::Refused(refused),
    }
}

async fn release_now(cx: &Cx, lease: &LeaseId) -> Result<Done, Refusal> {
    let roster = cx.roster();
    let mut held = Held::open(cx, &root(cx)?).await?;
    let Some(found) = held.record.leases.iter().find(|l| l.id == lease.0).cloned() else {
        let closest = held.record.leases.iter().filter(|l| l.id.starts_with("lease-")).take(3).map(|l| l.id.clone()).collect();
        return Err(refusal(RefusalKind::Unknown { closest }, format!("the pool holds no lease {}", lease.0)));
    };
    let supervisor = roster.get(&found.holder).and_then(|entry| entry.parent.clone());
    if !may_release(&cx.caller().who, &found.holder, supervisor.as_ref()) {
        let by = supervisor.as_ref().map_or_else(|| "its supervisor".to_owned(), |s| format!("its supervisor {}", named(&roster, s) + ")"));
        return Err(refusal(RefusalKind::Denied, format!("only its holder {}), {by} or the person may give back {}", named(&roster, &found.holder), found.id)));
    }
    pass::drop_lease(cx, &mut held.record, &found).await;
    held.save(cx).await?;
    Ok(Done::new("released", found.id))
}

/// What the pool holds: every database and lease, whether docker answers, and the Supabase stacks
/// Pantry did not start.
pub async fn status(cx: &Cx) -> Result<Value, Refusal> {
    let root = root(cx)?;
    let pool = Held::open(cx, &root).await?.record;
    let (docker, strays) = pass::strays(cx).await;
    let free = pass::free_disk(cx, &root).await;
    Ok(json!({ "databases": pool.databases, "leases": pool.leases, "docker": docker, "strays": strays, "freeKib": free }))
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

struct PoolTool(Which);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReleaseInput {
    lease: String,
}

impl Tool for PoolTool {
    fn only_reads(&self) -> bool {
        matches!(self.0, Which::Status)
    }

    fn id(&self) -> ToolId {
        ToolId::from_static(match self.0 {
            Which::Status => "pool.status",
            Which::Reclaim => "pool.reclaim",
            Which::Database => "database",
            Which::Release => "releaseDatabase",
        })
    }

    fn input(&self) -> Schema {
        Schema(match self.0 {
            Which::Status => {
                json!({ "type": "object", "additionalProperties": false, "description": "Every database Pantry runs, who leases each, and the Supabase stacks it did not start." })
            }
            Which::Reclaim => {
                json!({ "type": "object", "additionalProperties": false, "description": "Runs Pantry's pass now and answers at once: records how its running work ended, then starts waiting databases, seeds, and puts away what nobody holds." })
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
            match self.0 {
                Which::Status => match status(cx).await {
                    Ok(pool) => Answer::Done(Done::new("pool", pool)),
                    Err(refused) => Answer::Refused(refused),
                },
                Which::Reclaim => pass::pass(cx).await,
                Which::Database => match decoded::<DbRequest>(input) {
                    Ok(req) => database(cx, req).await,
                    Err(refused) => refused,
                },
                Which::Release => match decoded::<ReleaseInput>(input) {
                    Ok(req) => release(cx, &LeaseId(req.lease)).await,
                    Err(refused) => refused,
                },
            }
        })
    }
}

/// The pool's tools; the roster names each holder, its worktree and its supervisor.
pub fn toolset() -> Toolset {
    let tool = |which| Arc::new(PoolTool(which)) as Arc<dyn Tool>;
    let setting = |id: SettingId, label: &str, default: Value, control| SettingDecl { id, label: label.to_owned(), default, control };
    Toolset {
        id: ToolsetId::from_static("databases"),
        tools: vec![tool(Which::Status), tool(Which::Reclaim), tool(Which::Database), tool(Which::Release)],
        settings: vec![
            setting(ROOT, "The folder Pantry keeps its databases and record in (absolute)", Value::Null, Control::Text),
            setting(CLI, "The Supabase CLI Pantry runs", json!("supabase"), Control::Text),
            setting(MAX_RUNNING, "The most databases Pantry runs at once", json!(8), Control::Json),
            setting(SEED, "The repository's seed, run in the holder's checkout on each new database (empty: none)", json!([]), Control::Json),
        ],
        secrets: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches, no_input};

    use super::{DbRequest, ReleaseInput, ordinal, toolset};

    #[test]
    fn every_pool_tool_declares_the_input_it_decodes() {
        let inputs =
            [("pool.status", no_input()), ("pool.reclaim", no_input()), ("database", input::<DbRequest>()), ("releaseDatabase", input::<ReleaseInput>())];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }

    #[test]
    fn a_place_in_line_reads_as_english_ordinals_do() {
        let read: Vec<String> = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 111, 112].into_iter().map(ordinal).collect();
        assert_eq!(read, ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "111th", "112th"]);
    }
}
