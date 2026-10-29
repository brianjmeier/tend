//! The pool's pass: the slow work a `database` call never waits on. It releases leases whose holder
//! is gone, stops idle shared databases, puts away private ones nobody leases, starts waiting
//! databases under the running cap and the disk floor, runs the repository's seed, and tells each
//! holder by mail what became of its lease.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::time::Duration;

use tend_sdk::wire::Done;
use tend_sdk::world::Command;
use tend_sdk::{Answer, Cx, Refusal, SessionLookup, SessionRef};

use crate::record::{Database, DbState, Held, Lease, LeaseState, Needs, Record};
use crate::{CLI, MAX_RUNNING, SEED, id, named, root, tell, write_env};

/// An unleased shared database stops, keeping its data, after this long.
const IDLE_STOP: Duration = Duration::from_secs(30 * 60);
/// What a new database takes on disk, and what must stay free after it, in KiB.
const NEED_KIB: u64 = 2 * 1024 * 1024;
const FLOOR_KIB: u64 = 15_000_000_000 / 1024;
/// Every service the CLI starts besides Postgres, and the weakest need that keeps each.
const SERVICES: [(&str, Option<Needs>); 13] = [
    ("kong", Some(Needs::Auth)),
    ("gotrue", Some(Needs::Auth)),
    ("postgrest", Some(Needs::Auth)),
    ("mailpit", Some(Needs::Auth)),
    ("realtime", Some(Needs::Full)),
    ("storage-api", None),
    ("imgproxy", None),
    ("edge-runtime", None),
    ("studio", None),
    ("postgres-meta", None),
    ("logflare", None),
    ("vector", None),
    ("supavisor", None),
];

fn excluded(needs: Needs) -> String {
    SERVICES.iter().filter(|(_, kept)| kept.is_none_or(|kept| needs < kept)).map(|(name, _)| *name).collect::<Vec<_>>().join(",")
}

fn instance(root: &Path, db: &Database) -> PathBuf {
    root.join("instances").join(&db.id)
}

/// Runs `program` and answers its output, or the first line that says why it failed.
async fn run(cx: &Cx, program: &str, args: &[&str], cwd: &Path, env: &[(&str, &str)]) -> Result<String, String> {
    let mut command = Command::new(program, cwd).args(args.iter().copied());
    for (key, value) in env {
        command = command.env(*key, *value);
    }
    let out = cx.world().processes.run(command).await;
    if out.succeeded() {
        return Ok(String::from_utf8_lossy(&out.stdout).into_owned());
    }
    let said = [&out.stderr, &out.stdout]
        .into_iter()
        .flat_map(|text| String::from_utf8_lossy(text).lines().map(str::trim).map(str::to_owned).collect::<Vec<_>>())
        .find(|line| !line.is_empty());
    Err(said.unwrap_or_else(|| format!("{program} ended {:?}", out.exit)))
}

fn cli(cx: &Cx) -> String {
    cx.setting(&id(CLI))
}

/// Stops a database and removes its data and folder.
pub(crate) async fn put_away(cx: &Cx, root: &Path, db: &Database) -> Result<(), String> {
    let dir = instance(root, db);
    run(cx, &cli(cx), &["stop", "--no-backup", "--workdir", &dir.to_string_lossy()], root, &[]).await?;
    cx.world().files.remove(&dir).await.map_err(|error| format!("Pantry could not remove {}: {error}", dir.display()))
}

/// Drops a lease, and its env file once no ready lease of that name is left to it.
pub(crate) async fn drop_lease(cx: &Cx, rec: &mut Record, lease: &Lease) {
    rec.leases.retain(|other| other.id != lease.id);
    let named_alike = rec.leases.iter().any(|other| other.holder == lease.holder && other.name == lease.name && other.state == LeaseState::Ready);
    if !named_alike {
        let _ = cx.world().files.remove(&lease.env()).await;
    }
    let leased = rec.leased(&lease.database);
    let now = cx.world().clock.wall();
    if let Some(db) = rec.database_mut(&lease.database).filter(|_| !leased) {
        db.idle_since = Some(now);
    }
}

/// The free disk under `root` in KiB, from POSIX `df`; `None` when it cannot be read.
async fn free_disk(cx: &Cx, root: &Path) -> Option<u64> {
    let out = run(cx, "df", &["-P", "-k", &root.to_string_lossy()], root, &[]).await.ok()?;
    out.lines().nth(1)?.split_whitespace().nth(3)?.parse().ok()
}

fn gb(kib: u64) -> String {
    format!("{:.1} GB", kib as f64 * 1024.0 / 1e9)
}

/// What the disk wait may free next: a stopped shared database nobody leases (stopped longest
/// first), else a running one nobody leases (idle longest first).
fn freeable(rec: &Record, keep: &str) -> Option<Database> {
    let unleased = || rec.databases.iter().filter(|db| db.shared && db.id != keep && !rec.leased(&db.id));
    let stopped = unleased().filter_map(|db| match db.state {
        DbState::Stopped { since } => Some((since, db)),
        _ => None,
    });
    let idle = unleased().filter(|db| db.state == DbState::Running).filter_map(|db| db.idle_since.map(|since| (since, db)));
    stopped.min_by_key(|(since, _)| *since).or_else(|| idle.min_by_key(|(since, _)| *since)).map(|(_, db)| db.clone())
}

/// The pool as a failed start's refusal names it.
fn pool_said(rec: &Record, sessions: &dyn SessionLookup, free: Option<u64>) -> String {
    let leased: Vec<String> = rec
        .leases
        .iter()
        .filter(|lease| rec.database(&lease.database).is_some_and(|db| db.state == DbState::Running))
        .map(|lease| format!("{})", named(sessions, &lease.holder)))
        .collect();
    let leased = if leased.is_empty() { "none leased".to_owned() } else { format!("leased to {}", leased.join(", ")) };
    let free = free.map_or_else(|| "free disk unknown".to_owned(), |kib| format!("{} of disk free", gb(kib)));
    format!("Pantry runs {} database(s), {leased}; {free}", rec.running())
}

/// Copies the database's schema from its source checkout into its own folder, on its own project
/// and port block.
async fn prepare(cx: &Cx, root: &Path, db: &Database) -> Result<(), String> {
    let files = &cx.world().files;
    let dir = instance(root, db).join("supabase");
    let copy_failed = |what: &Path, error: std::io::Error| format!("Pantry could not copy {}: {error}", what.display());
    let from = db.source.join("config.toml");
    let config = files.read(&from).await.map_err(|error| copy_failed(&from, error))?;
    let config: String = String::from_utf8_lossy(&config)
        .lines()
        .map(|line| match line.trim_start().split_once('=').map(|(key, value)| (key.trim(), value.trim())) {
            Some(("project_id", _)) => format!("project_id = \"pantry-{}\"", db.id),
            Some(("port", port)) => {
                port.parse::<u32>().map_or_else(|_| line.to_owned(), |port| format!("port = {}", 55_000 + 100 * u32::from(db.slot) + port % 100))
            }
            _ => line.to_owned(),
        })
        .map(|line| line + "\n")
        .collect();
    files.write_atomic(&dir.join("config.toml"), config.into()).await.map_err(|error| copy_failed(&dir, error))?;
    for name in &db.migrations {
        let from = db.source.join("migrations").join(name);
        let bytes = files.read(&from).await.map_err(|error| copy_failed(&from, error))?;
        files.write_atomic(&dir.join("migrations").join(name), bytes).await.map_err(|error| copy_failed(&dir, error))?;
    }
    Ok(())
}

/// Runs one pass of the pool and answers what it did.
pub async fn pass(cx: &Cx, sessions: &dyn SessionLookup) -> Answer {
    match pass_now(cx, sessions).await {
        Ok(did) if did.is_empty() => Answer::Done(Done::new("pass", "nothing to do")),
        Ok(did) => Answer::Done(Done::new("pass", did.join("; "))),
        Err(refused) => Answer::Refused(refused),
    }
}

async fn pass_now(cx: &Cx, sessions: &dyn SessionLookup) -> Result<Vec<String>, Refusal> {
    let root = root(cx)?;
    let (cli, most, seed): (String, usize, Vec<String>) = (cli(cx), cx.setting(&id(MAX_RUNNING)), cx.setting(&id(SEED)));
    let mut held = Held::open(cx, &root).await?;
    let rec = &mut held.record;
    let now = cx.world().clock.wall();
    let mut did = Vec::new();

    for lease in rec.leases.clone().iter().filter(|lease| sessions.find(&SessionRef::from(&lease.holder)).is_none()) {
        drop_lease(cx, rec, lease).await;
        did.push(format!("released {}: its holder {} is gone", lease.id, lease.holder));
    }

    for db in rec.databases.clone() {
        let idle = db.idle_since.is_some_and(|since| since.checked_add(IDLE_STOP).is_ok_and(|due| due <= now));
        if !(db.shared && db.state == DbState::Running && idle && !rec.leased(&db.id)) {
            continue;
        }
        match run(cx, &cli, &["stop", "--workdir", &instance(&root, &db).to_string_lossy()], &root, &[]).await {
            Ok(_) => {
                if let Some(db) = rec.database_mut(&db.id) {
                    db.state = DbState::Stopped { since: now };
                }
                did.push(format!("stopped {}, idle since {}; its data is kept", db.id, db.idle_since.unwrap_or(now)));
            }
            Err(why) => did.push(format!("could not stop {}: {why}", db.id)),
        }
    }

    let private: Vec<Database> = rec.databases.iter().filter(|db| !db.shared && !rec.leased(&db.id)).cloned().collect();
    for db in &private {
        match put_away(cx, &root, db).await {
            Ok(()) => {
                rec.databases.retain(|other| other.id != db.id);
                did.push(format!("put away {}: nobody leases it", db.id));
            }
            Err(why) => did.push(format!("could not put away {}: {why}", db.id)),
        }
    }

    let mut queued: Vec<Database> = rec.databases.iter().filter(|db| db.state == DbState::Queued).cloned().collect();
    queued.sort_by(|a, b| (a.queued_at, &a.id).cmp(&(b.queued_at, &b.id)));
    let mut ready = Vec::new();
    for db in queued {
        if rec.running() >= most {
            break;
        }
        let free = free_disk(cx, &root).await;
        if free.is_some_and(|free| free < NEED_KIB + FLOOR_KIB) {
            match freeable(rec, &db.id) {
                Some(victim) => match put_away(cx, &root, &victim).await {
                    Ok(()) => {
                        rec.databases.retain(|other| other.id != victim.id);
                        did.push(format!("freed {} for disk", victim.id));
                    }
                    Err(why) => did.push(format!("could not free {}: {why}", victim.id)),
                },
                None => did.push(format!("{} waits for disk: {} free, nothing Pantry holds can be freed", db.id, gb(free.unwrap_or_default()))),
            }
            break;
        }
        let dir = instance(&root, &db);
        let started = match prepare(cx, &root, &db).await {
            Ok(()) => run(cx, &cli, &["start", "--workdir", &dir.to_string_lossy(), "-x", &excluded(db.needs)], &root, &[]).await,
            Err(why) => Err(why),
        };
        match started {
            Ok(_) => {
                let leased = rec.leased(&db.id);
                if let Some(running) = rec.database_mut(&db.id) {
                    running.state = DbState::Running;
                    running.idle_since = (!leased).then_some(now);
                }
                for lease in rec.leases.iter_mut().filter(|lease| lease.database == db.id && lease.state == LeaseState::Waiting) {
                    lease.state = if db.seeded || seed.is_empty() { LeaseState::Ready } else { LeaseState::Seeding };
                    ready.push(lease.id.clone());
                }
                did.push(format!("started {}", db.id));
            }
            Err(why) => {
                let said = format!(
                    "The database failed to start: {why}. This is Pantry's trouble, not your source's: ask again, and report it if it repeats. {}.",
                    pool_said(rec, sessions, free)
                );
                for lease in rec.leases.clone().iter().filter(|lease| lease.database == db.id) {
                    rec.leases.retain(|other| other.id != lease.id);
                    let _ = tell(cx, &lease.holder, format!("Your database {} was not started. {said}", lease.name)).await;
                }
                let _ = put_away(cx, &root, &db).await;
                rec.databases.retain(|other| other.id != db.id);
                did.push(format!("{} failed to start: {why}", db.id));
            }
        }
    }

    for lease in rec.leases.clone().iter().filter(|lease| lease.state == LeaseState::Seeding) {
        let Some(db) = rec.database(&lease.database).cloned() else { continue };
        if lease.replaces.is_none()
            && let Err(refused) = write_env(cx, &lease.env(), &db.url()).await
        {
            did.push(refused.why);
            continue;
        }
        let [program, args @ ..] = seed.as_slice() else { continue };
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        let url = db.url();
        let mut seeded = Err(String::new());
        for _ in 0..2 {
            seeded = run(cx, program, &args, &lease.worktree, &[("DATABASE_URL", &url)]).await;
            if seeded.is_ok() {
                break;
            }
        }
        match seeded {
            Ok(_) => {
                if let Some(db) = rec.database_mut(&db.id) {
                    db.seeded = true;
                }
                if let Some(lease) = rec.leases.iter_mut().find(|other| other.id == lease.id) {
                    lease.state = LeaseState::Ready;
                }
            }
            Err(why) => {
                rec.leases.retain(|other| other.id != lease.id);
                if lease.replaces.is_none() {
                    let _ = cx.world().files.remove(&lease.env()).await;
                }
                ready.retain(|id| id != &lease.id);
                let _ = tell(cx, &lease.holder, format!("The seed failed twice on your database {}, so Pantry gave the lease back: {why}", lease.name)).await;
                did.push(format!("gave back {}: its seed failed twice", lease.id));
            }
        }
    }

    for lease in rec.leases.clone().iter().filter(|lease| ready.contains(&lease.id) && lease.state == LeaseState::Ready) {
        let Some(db) = rec.database(&lease.database).cloned() else { continue };
        if let Err(refused) = write_env(cx, &lease.env(), &db.url()).await {
            did.push(refused.why);
            continue;
        }
        if let Some(old) = rec.leases.iter().find(|other| Some(&other.id) == lease.replaces.as_ref()).cloned() {
            drop_lease(cx, rec, &old).await;
        }
        if let Some(lease) = rec.leases.iter_mut().find(|other| other.id == lease.id) {
            lease.replaces = None;
        }
        let _ = tell(
            cx,
            &lease.holder,
            format!("Your database {} is ready at 127.0.0.1:{}; its connection is in {}.", lease.name, db.port(), lease.env().display()),
        )
        .await;
        did.push(format!("{} ready", lease.id));
    }

    held.save(cx).await?;
    Ok(did)
}

/// Supabase stacks running on this machine that Pantry did not start. They are listed, never stopped.
pub(crate) async fn strays(cx: &Cx) -> Vec<String> {
    let listed = run(cx, "docker", &["ps", "--format", "{{.Label \"com.supabase.cli.project\"}}"], Path::new("/"), &[]).await.unwrap_or_default();
    let projects: BTreeSet<&str> = listed.lines().map(str::trim).filter(|project| !project.is_empty() && !project.starts_with("pantry-")).collect();
    projects.into_iter().map(str::to_owned).collect()
}
