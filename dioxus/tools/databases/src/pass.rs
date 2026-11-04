//! The pool's pass: the slow work a `database` call never waits on. It releases leases whose holder
//! is gone and begins each piece of CLI work (a start, the repository's seed, an idle stop, putting
//! a database away) as a process group the pool keeps. A later pass reads how the work ended,
//! records it and tells each holder by mail what became of its lease. A pass never waits on the
//! CLI, so a call running one answers at once, and a run dropped between passes loses nothing: the
//! work outlives it, and the record is written before any mail goes out.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::time::Duration;

use futures::FutureExt;
use serde::Serialize;
use tend_sdk::wire::Done;
use tend_sdk::world::{Command, Exit, SpawnFault};
use tend_sdk::{Answer, At, Cx, Refusal, Roster, SessionId, WorkState};

use crate::record::{Database, DbState, Held, Job, Lease, LeaseState, Needs, Record, Work, starting};
use crate::{CLI, MAX_RUNNING, SEED, named, real_folder, root, schema, write_env};

/// An unleased shared database stops, keeping its data, after this long.
const IDLE_STOP: Duration = Duration::from_secs(30 * 60);
/// What a new database takes on disk, and what must stay free after it, in KiB.
const NEED_KIB: u64 = 2 * 1024 * 1024;
const FLOOR_KIB: u64 = 15_000_000_000 / 1024;
/// A seed failing this many times gives its leases back.
const SEED_TRIES: u8 = 2;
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

/// The key a database's start asks the memory floor under.
fn memory_key(db: &str) -> String {
    format!("db:{db}")
}

fn instance(root: &Path, db: &str) -> PathBuf {
    root.join("instances").join(db)
}

/// Runs `program` to its end and answers what it printed, when it succeeded.
async fn printed(cx: &Cx, program: &str, args: &[&str]) -> Option<String> {
    let out = cx.world().processes.run(Command::new(program, "/").args(args.iter().copied())).await;
    out.succeeded().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// How a job's program ended, when it did not succeed.
fn ended(exit: &Exit) -> String {
    match exit {
        Exit::Code(code) => format!("ended with exit code {code}"),
        Exit::Signal(signal) => format!("was stopped by signal {signal}"),
        Exit::NotStarted(why) => format!("did not start: {why}"),
    }
}

fn not_started(fault: SpawnFault) -> String {
    match fault {
        SpawnFault::NotFound(program) => format!("there is no program {}", program.display()),
        SpawnFault::Denied(program) => format!("{} may not be run", program.display()),
        SpawnFault::Other(why) => why,
    }
}

fn stop(cli: &str, root: &Path, db: &str, keep: bool) -> Command {
    let dir = instance(root, db).to_string_lossy().into_owned();
    let args = if keep { vec!["stop", "--workdir", &dir] } else { vec!["stop", "--no-backup", "--workdir", &dir] };
    Command::new(cli, root).args(args)
}

/// Stops a database and removes its data and folder, waiting for the CLI.
pub(crate) async fn put_away(cx: &Cx, root: &Path, db: &str) -> Result<(), String> {
    let cli: String = cx.setting(&CLI).map_err(|refused| refused.why)?;
    let out = cx.world().processes.run(stop(&cli, root, db, false)).await;
    if !out.succeeded() {
        return Err(format!("{cli} stop {}", ended(&out.exit)));
    }
    remove_folder(cx, root, db).await
}

async fn remove_folder(cx: &Cx, root: &Path, db: &str) -> Result<(), String> {
    let dir = instance(root, db);
    cx.world().files.remove(&dir).await.map_err(|error| format!("Pantry could not remove {}: {error}", dir.display()))
}

/// Removes an env file, never through a `.pantry` folder that is a symlink.
async fn remove_env(cx: &Cx, env: &Path) {
    if real_folder(cx, env.parent().unwrap_or(env)).await.is_ok() {
        let _ = cx.world().files.remove(env).await;
    }
}

/// Drops a lease, and its env file once no ready lease of that name is left to it.
pub(crate) async fn drop_lease(cx: &Cx, rec: &mut Record, lease: &Lease) {
    rec.leases.retain(|other| other.id != lease.id);
    let named_alike = rec.leases.iter().any(|other| other.holder == lease.holder && other.name == lease.name && other.state == LeaseState::Ready);
    if !named_alike {
        remove_env(cx, &lease.env()).await;
    }
    let leased = rec.leased(&lease.database);
    let now = cx.world().clock.wall();
    if let Some(db) = rec.database_mut(&lease.database).filter(|_| !leased) {
        db.idle_since = Some(now);
    }
}

/// The free disk under `root` in KiB, from POSIX `df`; `None` when it cannot be read.
pub(crate) async fn free_disk(cx: &Cx, root: &Path) -> Option<u64> {
    let out = printed(cx, "df", &["-P", "-k", &root.to_string_lossy()]).await?;
    out.lines().nth(1)?.split_whitespace().nth(3)?.parse().ok()
}

fn gb(kib: u64) -> String {
    format!("{:.1} GB", kib as f64 * 1024.0 / 1e9)
}

/// The pool as a failed start's mail names it.
fn pool_said(rec: &Record, roster: &Roster, free: Option<u64>) -> String {
    let leased: Vec<String> = rec
        .leases
        .iter()
        .filter(|lease| rec.database(&lease.database).is_some_and(|db| db.state == DbState::Running))
        .map(|lease| format!("{})", named(roster, &lease.holder)))
        .collect();
    let leased = if leased.is_empty() { "none leased".to_owned() } else { format!("leased to {}", leased.join(", ")) };
    let free = free.map_or_else(|| "free disk unknown".to_owned(), |kib| format!("{} of disk free", gb(kib)));
    format!("Pantry runs {} database(s), {leased}; {free}", rec.running())
}

/// What a disk wait may free next: a stopped database nobody leases (stopped longest first), else a
/// running one nobody leases (idle longest first); none with work running on it.
fn freeable(held: &Held) -> Option<String> {
    let rec = &held.record;
    let unleased = || rec.databases.iter().filter(|db| !rec.leased(&db.id) && !held.jobs.contains_key(&db.id));
    let stopped = unleased().filter_map(|db| match db.state {
        DbState::Stopped { since } => Some((since, db)),
        _ => None,
    });
    let idle = unleased().filter(|db| db.state == DbState::Running).filter_map(|db| db.idle_since.map(|since| (since, db)));
    stopped.min_by_key(|(since, _)| *since).or_else(|| idle.min_by_key(|(since, _)| *since)).map(|(_, db)| db.id.clone())
}

fn seeding<'a>(rec: &'a Record, db: &'a str) -> impl Iterator<Item = &'a Lease> {
    rec.leases.iter().filter(move |lease| lease.database == db && lease.state == LeaseState::Seeding)
}

/// One pass, under the pool's lock.
struct Pass<'a> {
    cx: &'a Cx,
    root: PathBuf,
    cli: String,
    seed: Vec<String>,
    held: Held,
    roster: std::sync::Arc<Roster>,
    now: At,
    free: Option<u64>,
    did: Vec<String>,
    mails: Vec<(SessionId, String)>,
    /// Leases readied in this pass, told once it is recorded.
    ready: Vec<String>,
    /// The work this pass began, so work that fails at once is tried again only by the next pass.
    begun: Vec<(String, Work)>,
}

impl Pass<'_> {
    /// The program a piece of work runs on `db`, with whatever it needs written first.
    async fn command(&mut self, db: &str, work: Work) -> Result<Command, String> {
        let rec = &self.held.record;
        let found = rec.database(db).ok_or_else(|| format!("the pool holds no database {db}"))?;
        match work {
            Work::Start => {
                let dir = instance(&self.root, db);
                schema::build(self.cx, &self.root, found, &dir.join("supabase")).await?;
                Ok(Command::new(&self.cli, &self.root).args(["start", "--workdir", &dir.to_string_lossy(), "-x", &excluded(found.needs)]))
            }
            Work::Seed { .. } => {
                let [program, args @ ..] = self.seed.as_slice() else { return Err("no seed is set".to_owned()) };
                let leases: Vec<&Lease> = seeding(rec, db).collect();
                let first = leases.first().ok_or_else(|| format!("no lease waits on the seed of {db}"))?;
                for lease in leases.iter().filter(|lease| lease.replaces.is_none()) {
                    write_env(self.cx, &lease.env(), &found.url()).await.map_err(|refused| refused.why)?;
                }
                Ok(Command::new(program, &first.worktree).args(args.iter().cloned()).env("DATABASE_URL", found.url()))
            }
            Work::Stop => Ok(stop(&self.cli, &self.root, db, true)),
            Work::PutAway => Ok(stop(&self.cli, &self.root, db, false)),
        }
    }

    /// Begins `work` on `db`, and again as long as what became of it asks for another try.
    async fn begin(&mut self, db: &str, work: Work) {
        self.begun.push((db.to_owned(), work));
        let mut next = Some(work);
        while let Some(work) = next.take() {
            let started = match self.command(db, work).await {
                Ok(command) => self.cx.world().processes.group(command).await.map_err(not_started),
                Err(why) => Err(why),
            };
            next = match started {
                Ok(group) => {
                    self.held.jobs.insert(db.to_owned(), Job { work, group });
                    None
                }
                Err(why) => self.settle(db, work, Err(why)).await,
            };
        }
    }

    /// Reads each job that has ended and records what became of it; whether any had.
    async fn reap(&mut self) -> bool {
        let ended: Vec<(String, Exit)> =
            self.held.jobs.iter_mut().filter_map(|(db, job)| job.group.wait().now_or_never().map(|exit| (db.clone(), exit))).collect();
        for (db, exit) in &ended {
            let Some(job) = self.held.jobs.remove(db) else { continue };
            let outcome = if *exit == Exit::Code(0) { Ok(()) } else { Err(ended_words(job.work, &self.cli, &self.seed, exit)) };
            if let Some(again) = self.settle(db, job.work, outcome).await {
                self.begin(db, again).await;
            }
        }
        !ended.is_empty()
    }

    /// Records what became of `work` on `db`; the work to begin on it next, when there is one.
    async fn settle(&mut self, id: &str, work: Work, outcome: Result<(), String>) -> Option<Work> {
        let (cx, now) = (self.cx, self.now);
        // The start's memory ask ends with it, as TS's pool settles it whatever the outcome
        // (`pantry/pool.ts:236`); a host with no memory line has nothing to let go.
        let key = memory_key(id);
        match work {
            Work::Start => drop(cx.memory_settle(&key).await),
            Work::PutAway => drop(cx.memory_withdraw(&key).await),
            Work::Seed { .. } | Work::Stop => {}
        }
        let rec = &mut self.held.record;
        match (work, outcome) {
            (Work::Start, Ok(())) => {
                let leased = rec.leased(id);
                let db = rec.database_mut(id)?;
                db.state = DbState::Running;
                db.idle_since = (!leased).then_some(now);
                let seeded = db.seeded || self.seed.is_empty();
                for lease in rec.leases.iter_mut().filter(|lease| lease.database == id && lease.state == LeaseState::Waiting) {
                    lease.state = if seeded {
                        self.ready.push(lease.id.clone());
                        LeaseState::Ready
                    } else {
                        LeaseState::Seeding
                    };
                }
                self.did.push(format!("started {id}"));
                None
            }
            (Work::Start, Err(why)) => {
                let said = format!(
                    "The database failed to start: {why}. This is Pantry's trouble, not your source's: ask again, and report it if it repeats. {}.",
                    pool_said(rec, &self.roster, self.free)
                );
                for lease in rec.leases.iter().filter(|lease| lease.database == id) {
                    self.mails.push((lease.holder.clone(), format!("Your database {} (lease {}) was not started. {said}", lease.name, lease.id)));
                }
                rec.leases.retain(|lease| lease.database != id);
                self.did.push(format!("{id} failed to start: {why}"));
                Some(Work::PutAway)
            }
            (Work::Seed { .. }, Ok(())) => {
                rec.database_mut(id)?.seeded = true;
                for lease in rec.leases.iter_mut().filter(|lease| lease.database == id && lease.state == LeaseState::Seeding) {
                    lease.state = LeaseState::Ready;
                    self.ready.push(lease.id.clone());
                }
                None
            }
            (Work::Seed { tries }, Err(_)) if tries < SEED_TRIES => Some(Work::Seed { tries: tries + 1 }),
            (Work::Seed { .. }, Err(why)) => {
                let failed: Vec<Lease> = seeding(rec, id).cloned().collect();
                rec.leases.retain(|lease| !failed.contains(lease));
                for lease in failed {
                    if lease.replaces.is_none() {
                        remove_env(cx, &lease.env()).await;
                    }
                    let body = format!("The seed failed twice on your database {}, so Pantry gave the lease {} back: {why}", lease.name, lease.id);
                    self.mails.push((lease.holder, body));
                    self.did.push(format!("gave back {}: its seed failed twice", lease.id));
                }
                None
            }
            (Work::Stop, Ok(())) => {
                let db = rec.database_mut(id)?;
                db.state = DbState::Stopped { since: now };
                let said = db.idle_since.map_or_else(|| "its holders rest".to_owned(), |since| format!("idle since {since}"));
                for lease in rec.leases.iter_mut().filter(|lease| lease.database == id) {
                    lease.state = LeaseState::Waiting;
                }
                self.did.push(format!("stopped {id}, {said}; its data is kept"));
                None
            }
            (Work::PutAway, Ok(())) => {
                rec.databases.retain(|db| db.id != id);
                match remove_folder(cx, &self.root, id).await {
                    Ok(()) => self.did.push(format!("put away {id}")),
                    Err(why) => self.did.push(why),
                }
                None
            }
            (Work::Stop, Err(why)) => {
                self.did.push(format!("could not stop {id}: {why}"));
                None
            }
            (Work::PutAway, Err(why)) => {
                self.did.push(format!("could not put away {id}: {why}"));
                None
            }
        }
    }

    /// Whether `holder` rests: its turn is over, so its databases may stop until it works again.
    fn rests(&self, holder: &SessionId) -> bool {
        self.roster.get(holder).is_some_and(|entry| matches!(entry.state, WorkState::Idle | WorkState::Done { .. }))
    }

    /// Begins the work each database waits on that has none running. A database whose every holder
    /// rests stops, keeping its data, and its leases wait for it to start again once one works.
    async fn plan(&mut self, most: usize, room: bool) {
        let free: Vec<Database> = self.held.record.databases.iter().filter(|db| !self.held.jobs.contains_key(&db.id)).cloned().collect();
        let mut queued = Vec::new();
        for mut db in free {
            let rec = &self.held.record;
            let idle = db.idle_since.is_some_and(|since| since.checked_add(IDLE_STOP).is_ok_and(|due| due <= self.now));
            let resting = rec.leases.iter().filter(|lease| lease.database == db.id).all(|lease| self.rests(&lease.holder));
            let work = match (rec.leased(&db.id), db.shared, &db.state) {
                (false, false, _) => Work::PutAway,
                (false, true, DbState::Running) if idle => Work::Stop,
                (_, _, DbState::Running) if seeding(rec, &db.id).next().is_some() => Work::Seed { tries: 1 },
                (true, _, DbState::Running) if resting => Work::Stop,
                (true, _, DbState::Stopped { .. }) if !resting => {
                    if let Some(waking) = self.held.record.database_mut(&db.id) {
                        waking.state = DbState::Queued;
                        waking.queued_at = self.now;
                        db = waking.clone();
                    }
                    queued.push(db);
                    continue;
                }
                (_, _, DbState::Queued) => {
                    queued.push(db);
                    continue;
                }
                _ => continue,
            };
            if !self.begun.contains(&(db.id.clone(), work)) {
                self.begin(&db.id, work).await;
            }
        }
        queued.sort_by(|a, b| (a.queued_at, &a.id).cmp(&(b.queued_at, &b.id)));
        for db in queued.iter().filter(|db| !self.begun.contains(&(db.id.clone(), Work::Start))).collect::<Vec<_>>() {
            if !room || self.held.record.running() + starting(&self.held.jobs) >= most {
                break;
            }
            if !self.memory_lets(db).await {
                continue;
            }
            self.begin(&db.id, Work::Start).await;
        }
    }

    /// Whether the machine's memory floor (D16) lets `db` start now. One waiting stays queued and is
    /// asked again next pass, while starts behind it that fit go by; a host with no memory line
    /// lets every start go (TS `pantry/pool.ts:300-320`).
    async fn memory_lets(&mut self, db: &Database) -> bool {
        let bytes = match db.needs {
            Needs::Db => 512 << 20,
            Needs::Auth => 768 << 20,
            Needs::Full => 1280 << 20,
        };
        let Answer::Done(done) = self.cx.memory_ask(&memory_key(&db.id), bytes).await else { return true };
        let admitted = done.fields().get("admitted").and_then(serde_json::Value::as_bool).unwrap_or(true);
        if !admitted {
            let ahead = done.fields().get("ahead").and_then(serde_json::Value::as_u64).unwrap_or_default();
            self.did.push(format!("{} waits for memory, {ahead} starts ahead of it", db.id));
        }
        admitted
    }

    /// Frees one thing for a database waiting on the disk floor, or says nothing can be.
    async fn free_for_disk(&mut self, most: usize) -> bool {
        let rec = &self.held.record;
        let waits = rec.databases.iter().find(|db| db.state == DbState::Queued && !self.held.jobs.contains_key(&db.id)).map(|db| db.id.clone());
        let (Some(waits), Some(free)) = (waits, self.free) else { return true };
        if free >= NEED_KIB + FLOOR_KIB || rec.running() + starting(&self.held.jobs) >= most {
            return true;
        }
        match freeable(&self.held) {
            Some(victim) => self.begin(&victim, Work::PutAway).await,
            None => self.did.push(format!("{waits} waits for disk: {} free, nothing Pantry holds can be freed", gb(free))),
        }
        false
    }

    /// Writes each readied lease's connection, retires the lease it replaces and tells its holder.
    async fn tell_ready(&mut self) {
        for id in std::mem::take(&mut self.ready) {
            let rec = &self.held.record;
            let Some(lease) = rec.leases.iter().find(|lease| lease.id == id && lease.state == LeaseState::Ready).cloned() else { continue };
            let Some(db) = rec.database(&lease.database).cloned() else { continue };
            if let Err(refused) = write_env(self.cx, &lease.env(), &db.url()).await {
                self.mails.push((
                    lease.holder,
                    format!("Your database {} is ready under lease {}, but Pantry wrote no connection: {}", lease.name, lease.id, refused.why),
                ));
                self.did.push(refused.why);
                continue;
            }
            let rec = &mut self.held.record;
            if let Some(old) = rec.leases.iter().find(|other| Some(&other.id) == lease.replaces.as_ref()).cloned() {
                drop_lease(self.cx, rec, &old).await;
            }
            if let Some(lease) = rec.leases.iter_mut().find(|other| other.id == id) {
                lease.replaces = None;
            }
            let body = format!(
                "Your database {} is ready at 127.0.0.1:{} under lease {}; its connection is in {}.",
                lease.name,
                db.port(),
                lease.id,
                lease.env().display()
            );
            self.mails.push((lease.holder, body));
            self.did.push(format!("{id} ready"));
        }
    }
}

/// Why a job's work failed, in words.
fn ended_words(work: Work, cli: &str, seed: &[String], exit: &Exit) -> String {
    let program = match work {
        Work::Seed { .. } => seed.first().map_or("the seed", String::as_str),
        Work::Start | Work::Stop | Work::PutAway => cli,
    };
    format!("{program} {}", ended(exit))
}

/// One pass: what it did.
async fn pass_once(cx: &Cx) -> Result<Vec<String>, Refusal> {
    let root = root(cx)?;
    let (cli, most, seed): (String, usize, Vec<String>) = (cx.setting(&CLI)?, cx.setting(&MAX_RUNNING)?, cx.setting(&SEED)?);
    let free = free_disk(cx, &root).await;
    let held = Held::open(cx, &root).await?;
    let now = cx.world().clock.wall();
    let mut pass = Pass { cx, root, cli, seed, held, roster: cx.roster(), now, free, did: Vec::new(), mails: Vec::new(), ready: Vec::new(), begun: Vec::new() };

    let gone: Vec<Lease> = pass.held.record.leases.iter().filter(|lease| pass.roster.get(&lease.holder).is_none()).cloned().collect();
    for lease in gone {
        drop_lease(cx, &mut pass.held.record, &lease).await;
        pass.did.push(format!("released {}: its holder {} is gone", lease.id, lease.holder));
    }
    pass.reap().await;
    let room = pass.free_for_disk(most).await;
    loop {
        pass.plan(most, room).await;
        if !pass.reap().await {
            break;
        }
    }
    pass.tell_ready().await;
    pass.held.save(cx).await?;
    let Pass { held, mails, did, .. } = pass;
    drop(held);
    for (to, body) in mails {
        let _ = cx.mail(to, body).await;
    }
    Ok(did)
}

/// One pass of the pool, as `pool.reclaim` and Pantry's tick rule run it. It begins CLI work and
/// reads how earlier work ended, never waiting on it, so it answers at once and the next pass reads
/// what this one began.
pub async fn pass(cx: &Cx) -> Answer {
    match pass_once(cx).await {
        Ok(did) if did.is_empty() => Answer::Done(Done::new("pass", "nothing to do")),
        Ok(did) => Answer::Done(Done::new("pass", did.join("; "))),
        Err(refused) => Answer::Refused(refused),
    }
}

/// Whether docker answered `docker ps`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Docker {
    Running,
    NotInstalled,
    NotRunning,
}

/// Whether docker answers, and the Supabase stacks running on this machine that Pantry did not
/// start. They are listed, never stopped.
pub(crate) async fn strays(cx: &Cx) -> (Docker, Vec<String>) {
    let args = ["ps", "--format", "{{.Label \"com.supabase.cli.project\"}}"];
    let out = cx.world().processes.run(Command::new("docker", "/").args(args)).await;
    let docker = match (&out.exit, out.succeeded()) {
        (_, true) => Docker::Running,
        (Exit::NotStarted(_), false) => Docker::NotInstalled,
        (_, false) => Docker::NotRunning,
    };
    let listed = String::from_utf8_lossy(&out.stdout);
    let projects: BTreeSet<&str> = match docker {
        Docker::Running => listed.lines().map(str::trim).filter(|project| !project.is_empty() && !project.starts_with("pantry-")).collect(),
        Docker::NotInstalled | Docker::NotRunning => BTreeSet::new(),
    };
    (docker, projects.into_iter().map(str::to_owned).collect())
}
