//! The pool and its tools in a fake garden: the Supabase CLI, docker, `df` and the repository's
//! seed are scripted programs, checkouts and the pool's record live in memory, and the roster is
//! one a test writes.

use std::path::{Path, PathBuf};
use std::time::Duration;

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeRoster, Garden, fixture};
use tend_sdk::world::{Bytes, Exit, Output, Script};
use tend_sdk::{Answer, Cx, Hand, MachineId, RefusalKind, RosterEntry, SessionId, SessionRef, ToolId, WorkState};

const PLENTY: u64 = 100_000_000;
const LOW: u64 = 10_000_000;

fn id<T: std::str::FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap_or_else(|error| panic!("{error:?}"))
}

fn ends(code: i32, stdout: &str, stderr: &str) -> Script {
    Script::Ends(Output { exit: Exit::Code(code), stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::from(stderr.to_owned()) })
}

fn df(free_kib: u64) -> Script {
    ends(0, &format!("Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk1 500000000 1 {free_kib} 1% /\n"), "")
}

struct Pantry {
    garden: Garden,
    roster: FakeRoster,
}

struct Worker {
    cx: Cx,
    id: SessionId,
    worktree: PathBuf,
}

impl Pantry {
    fn new() -> Pantry {
        let scarf = fixture::scarf("worker", &["database", "releaseDatabase", "pool.status", "pool.reclaim"], Vec::new());
        let garden = Garden::new(vec![tool_databases::toolset()], vec![scarf]);
        let roster = garden.roster().clone();
        garden.choose(id("databases.root"), json!("/pool"));
        let processes = &garden.world().processes;
        processes.script("supabase", ends(0, "Started supabase local development setup.", ""));
        processes.script("docker", ends(0, "", ""));
        processes.script("seed", ends(0, "seeded", ""));
        processes.script("df", df(PLENTY));
        Pantry { garden, roster }
    }

    fn script(&self, program: &str, script: Script) {
        self.garden.world().processes.script(program, script);
    }

    fn write(&self, path: &Path, text: &str) {
        block_on(self.garden.world().world.files.write_atomic(path, Bytes::from(text.to_owned()))).unwrap_or_else(|error| panic!("{error}"));
    }

    fn read(&self, path: &Path) -> Option<String> {
        block_on(self.garden.world().world.files.read(path)).ok().map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
    }

    /// A worker in its own worktree, whose checkout holds `migrations`.
    fn worker_with(&self, callsign: &str, parent: Option<&SessionId>, migrations: &[&str]) -> Worker {
        self.worker_configured(callsign, parent, "project_id = \"app\"\n[db]\nport = 54322\nmajor_version = 15\n", migrations)
    }

    /// A worker whose checkout's `supabase/config.toml` reads `config`.
    fn worker_configured(&self, callsign: &str, parent: Option<&SessionId>, config: &str, migrations: &[&str]) -> Worker {
        let cx = self.garden.wear(&id("worker")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
        let Hand::Session(session) = cx.caller().who.clone() else { panic!("a worn scarf is a session") };
        let worktree = PathBuf::from(format!("/w/{callsign}"));
        self.write(&worktree.join("supabase/config.toml"), config);
        for name in migrations {
            self.write(&worktree.join("supabase/migrations").join(name), &format!("-- {name}"));
        }
        self.roster.put(RosterEntry {
            id: session.clone(),
            callsign: callsign.to_owned(),
            scarf: id("worker"),
            garden: id("garden"),
            host: MachineId::parse("mac").unwrap_or_else(|error| panic!("{error}")),
            worktree: Some(worktree.clone()),
            state: WorkState::Working { verb: "building".to_owned() },
            parent: parent.cloned(),
        });
        Worker { cx, id: session, worktree }
    }

    fn worker(&self, callsign: &str) -> Worker {
        self.worker_with(callsign, None, &["20260101000000_init.sql"])
    }

    fn pass(&self, cx: &Cx) -> Answer {
        block_on(tool_databases::pass(cx))
    }

    fn status(&self, cx: &Cx) -> Value {
        done(block_on(cx.call(&id::<ToolId>("pool.status"), json!({}))))["pool"].clone()
    }

    /// Every mail the pool sent, to whom.
    fn mails(&self) -> Vec<(SessionId, String)> {
        self.garden.record().mails.into_iter().map(|mail| (mail.to, mail.body)).collect()
    }

    fn lease_field(&self, w: &Worker, field: &str) -> String {
        let leases = self.status(&w.cx)["leases"].as_array().cloned().unwrap_or_default();
        let lease = leases.iter().find(|lease| lease["holder"] == w.id.as_str()).unwrap_or_else(|| panic!("{} holds no lease", w.id));
        lease[field].as_str().unwrap_or_default().to_owned()
    }

    fn database_of(&self, w: &Worker) -> String {
        self.lease_field(w, "database")
    }

    fn lease_of(&self, w: &Worker) -> String {
        self.lease_field(w, "id")
    }

    fn databases(&self, cx: &Cx) -> Vec<String> {
        let all = self.status(cx)["databases"].as_array().cloned().unwrap_or_default();
        all.iter().map(|db| db["id"].as_str().unwrap_or_default().to_owned()).collect()
    }
}

fn ask(w: &Worker, input: Value) -> Answer {
    block_on(w.cx.call(&id::<ToolId>("database"), input))
}

fn release(w: &Worker, lease: &str) -> Answer {
    block_on(w.cx.call(&id::<ToolId>("releaseDatabase"), json!({ "lease": lease })))
}

fn done(answer: Answer) -> serde_json::Map<String, Value> {
    match answer {
        Answer::Done(done) => done.fields().clone(),
        other => panic!("expected done, got {other:?}"),
    }
}

fn waits_for(answer: Answer) -> String {
    match answer {
        Answer::Queued(condition) => condition.waits_for,
        other => panic!("expected queued, got {other:?}"),
    }
}

fn refused(answer: Answer) -> tend_sdk::Refusal {
    match answer {
        Answer::Refused(refusal) => refusal,
        other => panic!("expected a refusal, got {other:?}"),
    }
}

/// `w` holds a ready lease of `needs`, named `main`, after one pass; its lease id.
fn ready(p: &Pantry, w: &Worker) -> String {
    ask(w, json!({ "needs": "db" }));
    p.pass(&w.cx);
    done(ask(w, json!({ "needs": "db" })))["lease"].as_str().unwrap_or_default().to_owned()
}

// traces: T8 not "a protocol between the pool and the database tools"
#[test]
fn the_database_tool_leases_straight_from_the_pool_in_one_call() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    let first = waits_for(ask(&alpha, json!({ "needs": "db" })));
    assert!(first.contains("seeding main"), "{first}");
    assert_eq!(p.status(&alpha.cx)["leases"][0]["holder"], alpha.id.as_str());

    let passed = done(p.pass(&alpha.cx))["pass"].as_str().unwrap_or_default().to_owned();
    assert!(passed.starts_with("started db-") && passed.ends_with(" ready"), "{passed}");
    let env = alpha.worktree.join(".pantry/main.env");
    assert_eq!(p.read(&env).as_deref(), Some("DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55022/postgres\n"));
    assert_eq!(done(p.pass(&alpha.cx))["pass"], "nothing to do");
    let told: Vec<_> = p.mails().into_iter().filter(|(to, body)| to == &alpha.id && body.contains("main is ready")).collect();
    assert_eq!(told.len(), 1, "ready is mailed once: {:?}", p.mails());

    let again = done(ask(&alpha, json!({ "needs": "db" })));
    assert_eq!(again["address"], "127.0.0.1:55022");
    assert_eq!(again["env"], env.display().to_string());
}

#[test]
fn a_second_worker_on_the_same_schema_shares_the_running_database_at_once() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    ready(&p, &alpha);
    let beta = p.worker("beta");
    let shared = done(ask(&beta, json!({ "needs": "db" })));
    assert_eq!(shared["address"], "127.0.0.1:55022");
    assert_eq!(p.databases(&beta.cx).len(), 1);
}

// traces: T8 keep "`releaseDatabase` gives back a lease only for its holder, the holder's supervisor or the person"
#[test]
fn a_stranger_releasing_a_lease_is_refused_naming_who_may() {
    let p = Pantry::new();
    let boss = p.worker("boss");
    let holder = p.worker_with("holder", Some(&boss.id), &["20260101000000_init.sql"]);
    let lease = ready(&p, &holder);
    let stranger = p.worker("stranger");

    let refusal = refused(release(&stranger, &lease));
    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert!(refusal.why.contains("holder") && refusal.why.contains("boss") && refusal.why.contains("the person"), "{}", refusal.why);
    assert_eq!(p.status(&stranger.cx)["leases"].as_array().map(Vec::len), Some(1));
}

#[test]
fn the_holders_supervisor_may_give_the_lease_back() {
    let p = Pantry::new();
    let boss = p.worker("boss");
    let holder = p.worker_with("holder", Some(&boss.id), &["20260101000000_init.sql"]);
    let lease = ready(&p, &holder);
    assert_eq!(done(release(&boss, &lease))["released"], lease.as_str());
    assert_eq!(p.status(&boss.cx)["leases"], json!([]));
}

// traces: T8 keep "or the person; anyone else is refused, naming who may"
#[test]
fn the_person_may_give_back_any_lease_and_tend_may_not() {
    let p = Pantry::new();
    let holder = p.worker("holder");
    let lease = ready(&p, &holder);
    let as_hand = |who: Hand| p.garden.wear_as(&id("worker"), who).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let by = |who: Hand| block_on(as_hand(who).call(&id::<ToolId>("releaseDatabase"), json!({ "lease": lease })));

    let refusal = refused(by(Hand::Tend));
    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert!(refusal.why.contains("the person"), "{}", refusal.why);
    assert_eq!(done(by(Hand::Person))["released"], lease.as_str());
    assert_eq!(p.status(&holder.cx)["leases"], json!([]));
}

#[test]
fn the_holder_may_give_its_own_lease_back() {
    let p = Pantry::new();
    let holder = p.worker("holder");
    let lease = ready(&p, &holder);
    assert_eq!(done(release(&holder, &lease))["released"], lease.as_str());
}

// traces: T8 keep "A start waiting for room answers its place in line and every lease holding a running database"
#[test]
fn a_start_waiting_for_room_answers_its_place_in_line_and_every_running_lease() {
    let p = Pantry::new();
    p.garden.choose(id("databases.maxRunning"), json!(1));
    let alpha = p.worker("alpha");
    ready(&p, &alpha);
    let beta = p.worker("beta");
    let line = waits_for(ask(&beta, json!({ "needs": "db", "fresh": true })));
    let lease = p.lease_of(&beta);
    assert_eq!(
        line,
        format!("another database to stop, 1st in line under lease {lease}; running for alpha (session {}, working since 2026-01-05T09:00:00Z)", alpha.id)
    );

    p.roster.remove(&alpha.id);
    let line = waits_for(ask(&beta, json!({ "needs": "db", "fresh": true })));
    assert!(line.contains(&format!("off the board · {}", alpha.id)), "{line}");
}

#[test]
fn a_paused_holder_reads_paused_in_the_line() {
    let p = Pantry::new();
    p.garden.choose(id("databases.maxRunning"), json!(1));
    let alpha = p.worker("alpha");
    ready(&p, &alpha);
    let mut resting = p.roster.roster().find(&SessionRef::from(&alpha.id)).cloned().unwrap_or_else(|| panic!("alpha is on the roster"));
    resting.state = WorkState::Idle;
    p.roster.put(resting);
    let beta = p.worker("beta");
    let line = waits_for(ask(&beta, json!({ "needs": "db", "fresh": true })));
    assert!(line.contains("alpha (session") && line.contains("paused since"), "{line}");
}

fn rest(p: &Pantry, w: &Worker, state: WorkState) {
    let mut entry = p.roster.roster().get(&w.id).cloned().unwrap_or_else(|| panic!("{} is on the roster", w.id));
    entry.state = state;
    p.roster.put(entry);
}

fn db_state(p: &Pantry, cx: &Cx) -> Value {
    p.status(cx)["databases"][0]["state"]["state"].clone()
}

#[test]
fn a_database_whose_every_holder_rests_stops_keeping_its_data_and_starts_again_when_one_works() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    let beta = p.worker("beta");
    ready(&p, &alpha);
    done(ask(&beta, json!({ "needs": "db" })));
    rest(&p, &alpha, WorkState::Idle);
    p.pass(&alpha.cx);
    assert_eq!(db_state(&p, &alpha.cx), "running", "one holder still works");

    rest(&p, &beta, WorkState::Done { handed_to: None });
    p.pass(&alpha.cx);
    assert_eq!(db_state(&p, &alpha.cx), "stopped");
    let stop = p.garden.world().processes.ran().into_iter().find(|cmd| cmd.args.first().map(String::as_str) == Some("stop"));
    assert!(stop.is_some_and(|cmd| !cmd.args.iter().any(|arg| arg == "--no-backup")), "a resting holder's data is kept");
    assert_eq!(p.status(&alpha.cx)["leases"].as_array().map(Vec::len), Some(2), "resting holders keep their leases");

    let before = p.mails().len();
    rest(&p, &beta, WorkState::Working { verb: "building".to_owned() });
    p.pass(&alpha.cx);
    assert_eq!(db_state(&p, &alpha.cx), "running");
    let told: Vec<SessionId> = p.mails().into_iter().skip(before).filter(|(_, body)| body.contains("is ready")).map(|(to, _)| to).collect();
    assert!(told.contains(&beta.id) && told.contains(&alpha.id), "both holders hear their database is back: {told:?}");

    rest(&p, &beta, WorkState::Idle);
    p.pass(&alpha.cx);
    assert_eq!(db_state(&p, &alpha.cx), "stopped");
    let waiting = waits_for(ask(&alpha, json!({ "needs": "db" })));
    assert!(waiting.contains("ready arrives by mail"), "a stopped database is never answered ready: {waiting}");
}

// traces: T8 keep "A fresh named lease is seeded like main, in the background (the call answers \"seeding\", ready arrives by mail)"
#[test]
fn a_fresh_named_lease_answers_seeding_then_mails_ready_with_its_env_file() {
    let p = Pantry::new();
    p.garden.choose(id("databases.seed"), json!(["seed", "--all"]));
    let alpha = p.worker("alpha");
    let answer = waits_for(ask(&alpha, json!({ "needs": "auth", "name": "scratch", "fresh": true })));
    assert!(answer.starts_with("seeding scratch"), "{answer}");

    p.pass(&alpha.cx);
    let env = alpha.worktree.join(".pantry/scratch.env");
    assert!(p.read(&env).is_some_and(|text| text.starts_with("DATABASE_URL=")));
    assert_eq!(p.read(&alpha.worktree.join(".pantry/.gitignore")).as_deref(), Some("*\n"));
    assert!(p.mails().iter().any(|(to, body)| to == &alpha.id && body.contains("scratch is ready")));
    let seeds: Vec<_> = p.garden.world().processes.ran().into_iter().filter(|cmd| cmd.program == Path::new("seed")).collect();
    assert_eq!(seeds.len(), 1);
    assert_eq!(seeds[0].cwd, alpha.worktree);
    assert!(seeds[0].env.iter().any(|(key, _)| key == "DATABASE_URL"));

    assert_eq!(done(p.pass(&alpha.cx))["pass"], "nothing to do", "a seeded database is not seeded again");
}

#[test]
fn a_seed_that_ends_readies_only_the_leases_on_its_own_database() {
    let p = Pantry::new();
    p.garden.choose(id("databases.seed"), json!(["seed"]));
    let processes = &p.garden.world().processes;
    processes.script("seed", Script::Runs);
    let (alpha, beta) = (p.worker("alpha"), p.worker("beta"));
    ask(&alpha, json!({ "needs": "db", "name": "one", "fresh": true }));
    ask(&beta, json!({ "needs": "db", "name": "two", "fresh": true }));
    let reclaim = || block_on(alpha.cx.call(&id::<ToolId>("pool.reclaim"), json!({})));
    reclaim();
    let Some(&first) = processes.live().first() else { panic!("a seed runs") };
    processes.end(first, Exit::Code(0));
    reclaim();

    assert_eq!(p.mails().iter().filter(|(_, body)| body.contains("is ready")).count(), 1, "{:?}", p.mails());
}

#[test]
fn a_seed_program_that_is_not_there_is_named_in_the_mail_that_gives_the_lease_back() {
    let p = Pantry::new();
    p.garden.choose(id("databases.seed"), json!(["no-seed"]));
    let alpha = p.worker("alpha");
    ask(&alpha, json!({ "needs": "db", "name": "scratch", "fresh": true }));
    p.pass(&alpha.cx);

    assert!(p.mails().iter().any(|(to, body)| to == &alpha.id && body.contains("there is no program no-seed")), "{:?}", p.mails());
}

#[test]
fn a_start_a_pass_began_is_read_by_a_later_pass_which_tells_the_holder_its_lease() {
    let p = Pantry::new();
    let processes = &p.garden.world().processes;
    processes.script_args("supabase", ["start"], Script::Runs);
    let alpha = p.worker("alpha");
    ask(&alpha, json!({ "needs": "db" }));
    let lease = p.lease_of(&alpha);
    let reclaim = || block_on(alpha.cx.call(&id::<ToolId>("pool.reclaim"), json!({})));

    assert!(done(reclaim())["pass"].as_str().is_some_and(|did| !did.contains("ready")));
    let [start] = processes.live()[..] else { panic!("one start runs: {:?}", processes.live()) };
    processes.end(start, Exit::Code(0));
    reclaim();

    assert!(p.mails().iter().any(|(to, body)| to == &alpha.id && body.contains(&format!("under lease {lease}"))), "{:?}", p.mails());
}

// traces: T8 keep "a seed failing twice gives the lease back and removes the file"
#[test]
fn a_seed_failing_twice_gives_the_lease_back_and_removes_its_file() {
    let p = Pantry::new();
    p.garden.choose(id("databases.seed"), json!(["seed"]));
    p.script("seed", ends(1, "", "relation \"users\" does not exist"));
    let alpha = p.worker("alpha");
    ask(&alpha, json!({ "needs": "db", "name": "scratch", "fresh": true }));
    p.pass(&alpha.cx);

    assert_eq!(p.garden.world().processes.ran().iter().filter(|cmd| cmd.program == Path::new("seed")).count(), 2);
    assert_eq!(p.read(&alpha.worktree.join(".pantry/scratch.env")), None);
    assert_eq!(p.status(&alpha.cx)["leases"], json!([]));
    assert!(p.mails().iter().any(|(to, body)| to == &alpha.id && body.contains("failed twice") && body.contains("seed ended with exit code 1")));
}

// traces: T8 keep "a release removes it"
#[test]
fn a_release_removes_the_env_file() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    let lease = ready(&p, &alpha);
    let env = alpha.worktree.join(".pantry/main.env");
    assert!(p.read(&env).is_some());
    done(release(&alpha, &lease));
    assert_eq!(p.read(&env), None);
}

#[test]
fn a_release_removes_its_env_file_whatever_other_leases_of_that_name_or_holder_are_ready() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    let beta = p.worker("beta");
    let main = ready(&p, &alpha);
    ready(&p, &beta);
    let scratch = done(ask(&alpha, json!({ "needs": "db", "name": "scratch" })))["lease"].as_str().unwrap_or_default().to_owned();
    let env = |name: &str| p.read(&alpha.worktree.join(format!(".pantry/{name}.env")));
    done(release(&alpha, &scratch));
    assert_eq!(env("scratch"), None, "alpha's main is ready under another name");
    waits_for(ask(&alpha, json!({ "needs": "db", "fresh": true })));
    done(release(&alpha, &main));
    assert_eq!(env("main"), None, "beta's main is ready, and alpha's new main is not");
}

// traces: T8 keep "The disk wait frees, after stopped databases, a running database nobody leases, longest idle first"
#[test]
fn the_disk_wait_frees_stopped_databases_then_the_longest_idle_unleased_running_one() {
    let p = Pantry::new();
    let clock = &p.garden.world().clock;
    let held_on = |callsign: &str| {
        let w = p.worker_with(callsign, None, &[&format!("20260101000000_{callsign}.sql")]);
        let lease = ready(&p, &w);
        (w, lease)
    };
    let (stopped, lease) = held_on("stopped");
    done(release(&stopped, &lease));
    clock.advance(Duration::from_secs(31 * 60));
    p.pass(&stopped.cx);
    let (older, lease) = held_on("older");
    done(release(&older, &lease));
    clock.advance(Duration::from_secs(60));
    let (newer, lease) = held_on("newer");
    done(release(&newer, &lease));
    let (keeper, _) = held_on("keeper");
    let kept = p.database_of(&keeper);
    let all = p.databases(&keeper.cx);
    let [stopped_db, older_db, newer_db, ..] = all.as_slice() else { panic!("{all:?}") };
    assert_eq!(p.status(&keeper.cx)["databases"][0]["state"]["state"], "stopped");

    p.script("df", df(LOW));
    let late = p.worker_with("late", None, &["20260101000000_late.sql"]);
    ask(&late, json!({ "needs": "db" }));
    let mut gone = Vec::new();
    for _ in 0..4 {
        let before = p.databases(&keeper.cx);
        p.pass(&keeper.cx);
        let after = p.databases(&keeper.cx);
        gone.extend(before.into_iter().filter(|db| !after.contains(db)));
    }
    assert_eq!(gone, vec![stopped_db.clone(), older_db.clone(), newer_db.clone()]);
    assert!(p.databases(&keeper.cx).contains(&kept));
    let line = waits_for(ask(&late, json!({ "needs": "db" })));
    assert!(line.contains("seeding main"), "{line}");
}

// traces: T8 keep "a failed start's refusal names the cause and the pool (running, leased to whom, free disk and memory)"
#[test]
fn a_failed_start_names_its_cause_and_the_pool() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    ready(&p, &alpha);
    p.script("supabase", ends(3, "", "Error: port 55122 is already allocated"));
    let beta = p.worker_with("beta", None, &["20260101000000_beta.sql"]);
    ask(&beta, json!({ "needs": "db" }));
    p.pass(&beta.cx);
    let (_, said) = p.mails().into_iter().find(|(to, _)| to == &beta.id).unwrap_or_else(|| panic!("beta was told nothing"));
    assert!(said.contains("The database failed to start: supabase ended with exit code 3"), "{said}");
    assert!(said.contains("Pantry runs 1 database(s), leased to alpha (session"), "{said}");
    assert!(said.contains("102.4 GB of disk free"), "{said}");
}

// traces: T8 keep "A request that fails leaves the caller's existing database and its `.env` as they were"
#[test]
fn a_failed_request_leaves_the_existing_database_and_env_as_they_were() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    let lease = ready(&p, &alpha);
    let env = alpha.worktree.join(".pantry/main.env");
    let before = p.read(&env);
    p.script("supabase", ends(1, "", "Error: no space left on device"));

    waits_for(ask(&alpha, json!({ "needs": "full", "fresh": true })));
    assert_eq!(p.read(&env), before);
    p.pass(&alpha.cx);

    assert_eq!(p.read(&env), before);
    let pool = p.status(&alpha.cx);
    assert_eq!(pool["leases"].as_array().map(Vec::len), Some(1));
    assert_eq!(pool["leases"][0]["id"], lease.as_str());
    assert_eq!(pool["databases"][0]["state"]["state"], "running");
    assert!(p.mails().iter().any(|(to, body)| to == &alpha.id && body.contains("failed to start: supabase ended with exit code 1")));
}

// traces: T8 keep "A shared lease's answer names any migrations the database holds that the caller's checkout lacks, and points to `fresh`"
#[test]
fn a_shared_lease_names_migrations_the_checkout_lacks_and_points_to_fresh() {
    let p = Pantry::new();
    let alpha = p.worker_with("alpha", None, &["20260101000000_init.sql", "20260102000000_users.sql"]);
    ready(&p, &alpha);
    block_on(p.garden.world().world.files.remove(&alpha.worktree.join("supabase/migrations/20260102000000_users.sql"))).unwrap_or_else(|e| panic!("{e}"));

    let answer = done(ask(&alpha, json!({ "needs": "db" })));
    let note = answer["note"].as_str().unwrap_or_default();
    assert!(note.contains("20260102000000_users.sql") && note.contains("fresh: true"), "{note}");
}

#[test]
fn two_migrations_sharing_a_version_are_refused_naming_both_and_start_nothing() {
    let p = Pantry::new();
    let alpha = p.worker_with("alpha", None, &["20260101000000_a.sql", "20260101000000_b.sql"]);
    let refusal = refused(ask(&alpha, json!({ "needs": "db" })));
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.starts_with("Your source is broken") && refusal.why.contains("20260101000000_a.sql") && refusal.why.contains("20260101000000_b.sql"));
    assert_eq!(p.status(&alpha.cx)["databases"], json!([]));
}

// traces: T8 not "Legacy pool readers"
#[test]
fn a_record_in_another_shape_is_refused_naming_it_never_read_as_a_pool() {
    let p = Pantry::new();
    let legacy = "{\"instances\":[],\"leases\":[],\"goldens\":[]}";
    p.write(Path::new("/pool/pool.json"), legacy);
    let alpha = p.worker("alpha");
    let refusal = refused(ask(&alpha, json!({ "needs": "db" })));
    assert_eq!(refusal.kind, RefusalKind::Unreachable);
    assert!(refusal.why.contains("/pool/pool.json"), "{}", refusal.why);
    assert_eq!(p.read(Path::new("/pool/pool.json")).as_deref(), Some(legacy));
}

// traces: T8 not "pre-2.17 `inbucket`"
#[test]
fn a_start_leaves_out_only_services_its_need_does_not_keep_and_never_names_inbucket() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    ask(&alpha, json!({ "needs": "auth" }));
    p.pass(&alpha.cx);
    let start = p
        .garden
        .world()
        .processes
        .ran()
        .into_iter()
        .find(|cmd| cmd.args.first().map(String::as_str) == Some("start"))
        .unwrap_or_else(|| panic!("nothing started"));
    let left_out = start.args.iter().skip_while(|arg| *arg != "-x").nth(1).cloned().unwrap_or_default();
    assert!(!left_out.contains("inbucket") && !left_out.contains("mailpit") && !left_out.contains("gotrue"), "{left_out}");
    assert!(left_out.contains("realtime") && left_out.contains("studio"), "{left_out}");
}

// traces: T8 not "the renew protocol and Workers' grace clock"
#[test]
fn a_lease_needs_no_renew_and_ends_when_its_holder_is_gone() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    ready(&p, &alpha);
    let other = p.worker_with("other", None, &["20260101000000_other.sql"]);
    p.garden.world().clock.advance(Duration::from_secs(10 * 3600));
    p.pass(&other.cx);
    assert_eq!(p.status(&other.cx)["leases"].as_array().map(Vec::len), Some(1));

    p.roster.remove(&alpha.id);
    p.pass(&other.cx);
    assert_eq!(p.status(&other.cx)["leases"], json!([]));
    assert_eq!(p.read(&alpha.worktree.join(".pantry/main.env")), None);
}

#[test]
fn stacks_pantry_did_not_start_are_listed_and_never_stopped() {
    let p = Pantry::new();
    p.script("docker", ends(0, "pantry-db-id-1\nmyapp\nmyapp\n", ""));
    let alpha = p.worker("alpha");
    assert_eq!(p.status(&alpha.cx)["strays"], json!(["myapp"]));
    ask(&alpha, json!({ "needs": "db" }));
    p.pass(&alpha.cx);
    assert!(p.garden.world().processes.ran().iter().all(|cmd| !cmd.args.iter().any(|arg| arg.contains("myapp"))));
}

// traces: T8 keep "`pool.status` says whether docker answers: running, not installed, or not running"
#[test]
fn the_pool_says_whether_docker_is_installed_and_running() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    assert_eq!(p.status(&alpha.cx)["docker"], "running");
    p.script("docker", Script::Ends(Output { exit: Exit::NotStarted("no program at docker".to_owned()), stdout: Bytes::new(), stderr: Bytes::new() }));
    assert_eq!(p.status(&alpha.cx)["docker"], "notInstalled");
    p.script("docker", ends(1, "", "Cannot connect to the Docker daemon at unix:///var/run/docker.sock."));
    assert_eq!(p.status(&alpha.cx)["docker"], "notRunning");
    assert_eq!(p.status(&alpha.cx)["strays"], json!([]));
}

#[test]
fn a_pool_with_no_folder_set_refuses_naming_the_setting() {
    let p = Pantry::new();
    p.garden.choose(id("databases.root"), Value::Null);
    let alpha = p.worker("alpha");
    let refusal = refused(ask(&alpha, json!({ "needs": "db" })));
    assert!(refusal.why.contains("databases.root"), "{}", refusal.why);
}

/// Every lease the pool holds, as (holder, name, database).
fn leases(p: &Pantry, cx: &Cx) -> Vec<(String, String, String)> {
    let all = p.status(cx)["leases"].as_array().cloned().unwrap_or_default();
    let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();
    all.iter().map(|lease| (text(&lease["holder"]), text(&lease["name"]), text(&lease["database"]))).collect()
}

#[test]
fn each_holder_and_name_is_its_own_lease() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    let main = ready(&p, &alpha);
    let scratch = done(ask(&alpha, json!({ "needs": "db", "name": "scratch" })));
    assert_ne!(scratch["lease"], main.as_str());
    let beta = p.worker("beta");
    let shared = done(ask(&beta, json!({ "needs": "db" })));
    assert_ne!(shared["lease"], main.as_str());
    let db = p.database_of(&alpha);
    let mine = |w: &Worker, name: &str| (w.id.as_str().to_owned(), name.to_owned(), db.clone());
    assert_eq!(leases(&p, &alpha.cx), vec![mine(&alpha, "main"), mine(&alpha, "scratch"), mine(&beta, "main")]);
}

#[test]
fn a_session_holds_three_names_at_most_and_may_ask_again_for_one_it_holds() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    for name in ["main", "a", "b"] {
        ask(&alpha, json!({ "needs": "db", "name": name }));
    }
    let refusal = refused(ask(&alpha, json!({ "needs": "db", "name": "c" })));
    assert!(refusal.kind == RefusalKind::Invalid && refusal.why.contains("at most 3"), "{refusal:?}");
    waits_for(ask(&alpha, json!({ "needs": "auth", "name": "b" })));
    let beta = p.worker("beta");
    waits_for(ask(&beta, json!({ "needs": "db", "name": "c" })));
}

#[test]
fn a_changed_ask_before_the_start_replaces_only_the_callers_waiting_lease() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    let beta = p.worker_with("beta", None, &["20260101000000_beta.sql"]);
    ask(&beta, json!({ "needs": "db" }));
    ask(&alpha, json!({ "needs": "db" }));
    ask(&alpha, json!({ "needs": "auth" }));
    let held: Vec<(String, String)> = leases(&p, &alpha.cx).into_iter().map(|(holder, name, _)| (holder, name)).collect();
    assert_eq!(held, vec![(beta.id.as_str().to_owned(), "main".to_owned()), (alpha.id.as_str().to_owned(), "main".to_owned())]);
}

#[test]
fn a_fresh_ask_replaces_a_ready_lease_once_the_new_database_is_ready_and_rewrites_the_env_file() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    let old = ready(&p, &alpha);
    let env = alpha.worktree.join(".pantry/main.env");
    let before = p.read(&env);
    assert!(waits_for(ask(&alpha, json!({ "needs": "db", "fresh": true }))).contains("seeding main"));
    assert_eq!(p.read(&env), before);
    p.pass(&alpha.cx);
    assert_eq!(p.read(&env).as_deref(), Some("DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55122/postgres\n"));
    let held = p.status(&alpha.cx)["leases"].as_array().cloned().unwrap_or_default();
    assert_eq!(held.len(), 1);
    assert_ne!(held[0]["id"], old.as_str());
    assert_eq!(held[0]["replaces"], Value::Null, "the new lease replaces nothing once the old is gone");
}

#[test]
fn a_checkout_ahead_of_its_shared_database_or_asking_more_of_it_gets_another() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    ready(&p, &alpha);
    p.write(&alpha.worktree.join("supabase/migrations/20260102000000_users.sql"), "-- users");
    assert!(waits_for(ask(&alpha, json!({ "needs": "db" }))).contains("seeding main"), "a checkout ahead keeps no older database");

    let beta = p.worker_with("beta", None, &["20260101000000_init.sql", "20260102000000_users.sql"]);
    ready(&p, &beta);
    block_on(p.garden.world().world.files.remove(&beta.worktree.join("supabase/migrations/20260102000000_users.sql"))).unwrap_or_else(|e| panic!("{e}"));
    assert!(matches!(ask(&beta, json!({ "needs": "auth" })), Answer::Queued(_)), "a stronger need is not served by the database it holds");
    p.garden.choose(id("databases.cli"), json!("supabase2"));
    assert!(matches!(ask(&beta, json!({ "needs": "db" })), Answer::Queued(_)), "another CLI is not served by the database it holds");
}

#[test]
fn a_shared_ask_takes_a_running_database_of_its_schema_over_a_stopped_one() {
    let p = Pantry::new();
    let clock = &p.garden.world().clock;
    let alpha = p.worker("alpha");
    let lease = ready(&p, &alpha);
    done(release(&alpha, &lease));
    clock.advance(Duration::from_secs(30 * 60));
    p.pass(&alpha.cx);
    assert_eq!(p.status(&alpha.cx)["databases"][0]["state"]["state"], "stopped");
    let beta = p.worker("beta");
    ask(&beta, json!({ "needs": "auth" }));
    p.pass(&beta.cx);
    let gamma = p.worker("gamma");
    assert_eq!(done(ask(&gamma, json!({ "needs": "db" })))["address"], "127.0.0.1:55122");
}

#[test]
fn an_ask_a_running_database_serves_at_once_lets_the_old_one_idle_until_it_stops() {
    let p = Pantry::new();
    let clock = &p.garden.world().clock;
    let alpha = p.worker("alpha");
    ready(&p, &alpha);
    let old_db = p.database_of(&alpha);
    let beta = p.worker("beta");
    ask(&beta, json!({ "needs": "auth" }));
    p.pass(&beta.cx);
    let moved = done(ask(&alpha, json!({ "needs": "auth" })));
    assert_eq!(moved["address"], "127.0.0.1:55122");
    let new_db = p.database_of(&alpha);
    assert_eq!(
        leases(&p, &alpha.cx),
        vec![(beta.id.as_str().to_owned(), "main".to_owned(), new_db.clone()), (alpha.id.as_str().to_owned(), "main".to_owned(), new_db)]
    );
    clock.advance(Duration::from_secs(30 * 60));
    p.pass(&alpha.cx);
    let dbs = p.status(&alpha.cx)["databases"].as_array().cloned().unwrap_or_default();
    let old = dbs.iter().find(|db| db["id"] == old_db.as_str()).unwrap_or_else(|| panic!("{old_db} is gone"));
    assert_eq!(old["state"]["state"], "stopped");
}

#[test]
fn a_place_in_line_counts_only_databases_waiting_to_start() {
    let p = Pantry::new();
    p.garden.choose(id("databases.maxRunning"), json!(1));
    let alpha = p.worker("alpha");
    ready(&p, &alpha);
    let beta = p.worker("beta");
    assert!(waits_for(ask(&beta, json!({ "needs": "db", "fresh": true }))).contains("1st in line"));
    let gamma = p.worker("gamma");
    let line = waits_for(ask(&gamma, json!({ "needs": "db", "fresh": true })));
    assert!(line.contains("2nd in line"), "{line}");
}

/// The instance config Pantry writes for database `db` on the port block starting at `base`. A
/// contract pin: the Supabase CLI reads it, and no test runs the CLI.
fn template(db: &str, base: u32, version: Option<u32>) -> String {
    let version = version.map_or_else(String::new, |v| format!("major_version = {v}\n"));
    format!(
        "project_id = \"pantry-{db}\"\n\n[api]\nport = {}\n\n[db]\nport = {}\nshadow_port = {}\n{version}\n[db.pooler]\nport = {}\n\n[studio]\nport = {}\n\n[inbucket]\nport = {}\nsmtp_port = {}\npop3_port = {}\n\n[analytics]\nport = {}\n",
        base + 21,
        base + 22,
        base + 20,
        base + 29,
        base + 23,
        base + 24,
        base + 25,
        base + 26,
        base + 27,
    )
}

fn instance_of(p: &Pantry, w: &Worker) -> PathBuf {
    PathBuf::from("/pool/instances").join(p.database_of(w)).join("supabase")
}

#[test]
fn each_database_runs_on_its_own_project_and_port_block() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    ready(&p, &alpha);
    let beta = p.worker_with("beta", None, &["20260101000000_beta.sql"]);
    ask(&beta, json!({ "needs": "db" }));
    p.pass(&beta.cx);
    assert_eq!(done(ask(&beta, json!({ "needs": "db" })))["address"], "127.0.0.1:55122");
    let config = |w: &Worker| p.read(&instance_of(&p, w).join("config.toml")).unwrap_or_default();
    assert_eq!(config(&alpha), template(&p.database_of(&alpha), 55_000, Some(15)));
    assert_eq!(config(&beta), template(&p.database_of(&beta), 55_100, Some(15)));
    assert_eq!(p.read(&instance_of(&p, &beta).join("migrations/20260101000000_beta.sql")).as_deref(), Some("-- 20260101000000_beta.sql"));
}

// traces: T8 keep "The instance config is written from a fixed template that takes only the schema's values"
#[test]
fn the_instance_config_is_pantrys_template_and_takes_only_the_postgres_version_from_the_checkout() {
    let p = Pantry::new();
    let config = "project_id = \"app\"\n[experimental]\nmajor_version = 2\n[api]\nport = 8000\n[db]\nport = 6543\nmajor_version = 17\n[db.seed]\nsql_paths = [\"../../../etc/seed.sql\"]\n[auth]\nsite_url = \"env(SITE_URL)\"\n[storage.buckets.media]\nobjects_path = \"/Users/someone/media\"\n[edge_runtime]\nport = 8083\n";
    let alpha = p.worker_configured("alpha", None, config, &["20260101000000_init.sql"]);
    ready(&p, &alpha);
    let written = p.read(&instance_of(&p, &alpha).join("config.toml")).unwrap_or_default();
    assert_eq!(written, template(&p.database_of(&alpha), 55_000, Some(17)));
    assert!(!written.contains("env(") && !written.contains("_path") && !written.contains("8000") && !written.contains("6543"), "{written}");
}

#[test]
fn a_checkout_naming_no_postgres_version_gets_the_template_without_one() {
    let p = Pantry::new();
    let alpha = p.worker_configured("alpha", None, "project_id = \"app\"\n", &["20260101000000_init.sql"]);
    ready(&p, &alpha);
    assert_eq!(p.read(&instance_of(&p, &alpha).join("config.toml")).unwrap_or_default(), template(&p.database_of(&alpha), 55_000, None));
}

#[test]
fn a_postgres_version_that_is_no_plain_number_is_refused_as_the_sources_fault_and_leases_nothing() {
    let p = Pantry::new();
    let alpha = p.worker_configured("alpha", None, "[db]\nmajor_version = \"env(PG_MAJOR)\"\n", &["20260101000000_init.sql"]);
    let refusal = refused(ask(&alpha, json!({ "needs": "db" })));
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("Your source is broken") && refusal.why.contains("major_version"), "{}", refusal.why);
    assert_eq!(p.status(&alpha.cx)["leases"], json!([]));
}

// traces: T8 keep "A shared database is built from a snapshot of the config and migrations taken when it was leased"
#[test]
fn a_database_starts_from_the_schema_as_it_was_leased_never_from_the_worktree_read_again() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    ask(&alpha, json!({ "needs": "db" }));
    p.write(&alpha.worktree.join("supabase/migrations/20260101000000_init.sql"), "drop schema public cascade;");
    p.write(&alpha.worktree.join("supabase/config.toml"), "[db]\nmajor_version = 99\n");
    p.pass(&alpha.cx);
    let instance = instance_of(&p, &alpha);
    assert_eq!(p.read(&instance.join("migrations/20260101000000_init.sql")).as_deref(), Some("-- 20260101000000_init.sql"));
    assert_eq!(p.read(&instance.join("config.toml")).unwrap_or_default(), template(&p.database_of(&alpha), 55_000, Some(15)));
    assert!(p.mails().iter().any(|(to, body)| to == &alpha.id && body.contains("main is ready")), "{:?}", p.mails());
}

#[test]
fn a_schema_snapshot_that_no_longer_matches_its_digest_starts_nothing_and_tells_the_holder() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    ask(&alpha, json!({ "needs": "db" }));
    let schemas = block_on(p.garden.world().world.files.list(Path::new("/pool/schemas"))).unwrap_or_default();
    assert_eq!(schemas.len(), 1, "one snapshot for one schema: {schemas:?}");
    p.write(&schemas[0].join("migrations/20260101000000_init.sql"), "drop schema public cascade;");
    let instance = instance_of(&p, &alpha);
    p.pass(&alpha.cx);
    let started = p.garden.world().processes.ran().into_iter().any(|cmd| cmd.args.first().map(String::as_str) == Some("start"));
    assert!(!started, "nothing was started");
    let told: Vec<String> = p.mails().into_iter().filter(|(to, _)| to == &alpha.id).map(|(_, body)| body).collect();
    assert!(told.iter().any(|body| body.contains("was not started") && body.contains("does not match its digest")), "{told:?}");
    assert!(p.read(&instance.join("migrations/20260101000000_init.sql")).is_none());
}

// traces: T8 keep "A database's name is a short identifier (letters, digits, `-`, `_`; at most 32)"
#[test]
fn a_database_name_that_is_no_short_identifier_is_refused_and_writes_nothing() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    for name in ["../escape", "a/b", "", "dot.env", "naïve", &"a".repeat(33)] {
        let refusal = refused(ask(&alpha, json!({ "needs": "db", "name": name })));
        assert_eq!(refusal.kind, RefusalKind::Invalid, "{name}");
        assert!(refusal.why.contains("letters, digits"), "{name}: {}", refusal.why);
    }
    assert_eq!(p.status(&alpha.cx)["leases"], json!([]));
    p.pass(&alpha.cx);
    assert!(p.read(Path::new("/w/escape.env")).is_none() && p.read(&alpha.worktree.join(".pantry/a/b.env")).is_none());
    assert!(matches!(ask(&alpha, json!({ "needs": "db", "name": format!("feature_2-{}", "x".repeat(22)) })), Answer::Queued(_)));
}

impl Pantry {
    /// Makes `w`'s `.pantry` a symlink to `/elsewhere`, which holds a `main.env` of its own.
    fn pantry_links_elsewhere(&self, w: &Worker) {
        self.write(Path::new("/elsewhere/main.env"), "theirs");
        self.garden.world().files.symlink("/elsewhere", w.worktree.join(".pantry")).unwrap_or_else(|error| panic!("{error}"));
    }

    fn elsewhere_untouched(&self) -> bool {
        self.read(Path::new("/elsewhere/main.env")).as_deref() == Some("theirs") && self.read(Path::new("/elsewhere/.gitignore")).is_none()
    }
}

// traces: T8 keep "stay inside the worktree's `.pantry` folder, which is never a symlink"
#[test]
fn a_pantry_folder_that_is_a_symlink_is_refused_naming_it_and_nothing_is_leased_or_written_through_it() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    p.pantry_links_elsewhere(&alpha);
    let refusal = refused(ask(&alpha, json!({ "needs": "db" })));
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains(".pantry is a symlink"), "{}", refusal.why);
    assert_eq!(p.status(&alpha.cx)["leases"], json!([]));
    assert!(p.elsewhere_untouched());
}

#[test]
fn a_pantry_folder_made_a_symlink_while_seeding_is_never_written_or_emptied_through() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    waits_for(ask(&alpha, json!({ "needs": "db" })));
    p.pantry_links_elsewhere(&alpha);
    p.pass(&alpha.cx);
    assert!(p.elsewhere_untouched());
    let lease = p.lease_of(&alpha);
    assert_eq!(
        p.mails(),
        vec![(
            alpha.id.clone(),
            format!(
                "Your database main is ready under lease {lease}, but Pantry wrote no connection: /w/alpha/.pantry is a symlink; Pantry writes only into a real folder: remove the link"
            )
        )]
    );
    assert!(matches!(release(&alpha, &lease), Answer::Done(_)));
    assert!(p.elsewhere_untouched());
}

#[test]
fn a_private_database_nobody_leases_is_put_away_and_its_port_block_taken_again() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    ask(&alpha, json!({ "needs": "db", "name": "scratch", "fresh": true }));
    let beta = p.worker_with("beta", None, &["20260101000000_beta.sql"]);
    ask(&beta, json!({ "needs": "db" }));
    p.pass(&alpha.cx);
    let scratch = p.status(&alpha.cx)["leases"][0].clone();
    assert_eq!(scratch["name"], "scratch");
    let url = |w: &Worker, name: &str| p.read(&w.worktree.join(format!(".pantry/{name}.env"))).unwrap_or_default();
    assert!(url(&alpha, "scratch").contains(":55022/"), "{}", url(&alpha, "scratch"));
    let folder = PathBuf::from("/pool/instances").join(scratch["database"].as_str().unwrap_or_default());
    done(release(&alpha, scratch["id"].as_str().unwrap_or_default()));
    p.pass(&alpha.cx);
    assert_eq!(p.read(&folder.join("supabase/config.toml")), None);
    assert_eq!(p.databases(&alpha.cx).len(), 1);

    let gamma = p.worker_with("gamma", None, &["20260101000000_gamma.sql"]);
    ask(&gamma, json!({ "needs": "db" }));
    p.pass(&gamma.cx);
    assert_eq!(done(ask(&gamma, json!({ "needs": "db" })))["address"], "127.0.0.1:55022");
}

/// What a new database takes (2 GiB) above the 15 GB that must stay free, in KiB.
const ROOM_KIB: u64 = 2 * 1024 * 1024 + 15_000_000_000 / 1024;

#[test]
fn a_start_needs_room_for_the_database_above_the_disk_floor() {
    let p = Pantry::new();
    p.script("df", df(ROOM_KIB - 1));
    let alpha = p.worker("alpha");
    ask(&alpha, json!({ "needs": "db" }));
    let passed = done(p.pass(&alpha.cx));
    assert!(passed["pass"].as_str().is_some_and(|did| did.contains("waits for disk")), "{passed:?}");
    p.script("df", df(ROOM_KIB));
    p.pass(&alpha.cx);
    done(ask(&alpha, json!({ "needs": "db" })));
}

#[test]
fn a_shared_database_nobody_leases_stops_after_thirty_idle_minutes_keeping_its_data() {
    let p = Pantry::new();
    let clock = &p.garden.world().clock;
    let alpha = p.worker("alpha");
    let lease = ready(&p, &alpha);
    done(release(&alpha, &lease));
    let state = || p.status(&alpha.cx)["databases"][0]["state"]["state"].clone();
    clock.advance(Duration::from_secs(30 * 60 - 1));
    p.pass(&alpha.cx);
    assert_eq!(state(), "running");
    clock.advance(Duration::from_secs(1));
    p.pass(&alpha.cx);
    assert_eq!(state(), "stopped");
    clock.advance(Duration::from_secs(60));
    assert_eq!(done(p.pass(&alpha.cx))["pass"], "nothing to do", "a stopped database is not stopped again");
    let stops = p.garden.world().processes.ran().into_iter().filter(|cmd| cmd.args.first().map(String::as_str) == Some("stop")).count();
    assert_eq!(stops, 1);
    p.script("df", df(LOW));
    assert_eq!(done(p.pass(&alpha.cx))["pass"], "nothing to do", "low disk frees nothing while no database waits");
}

#[test]
fn the_disk_wait_never_puts_away_a_database_whose_stop_is_still_running() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    let lease = ready(&p, &alpha);
    done(release(&alpha, &lease));
    p.script("supabase", Script::Runs);
    p.garden.world().clock.advance(Duration::from_secs(30 * 60));
    p.pass(&alpha.cx);
    p.script("df", df(LOW));
    let late = p.worker_with("late", None, &["20260101000000_late.sql"]);
    ask(&late, json!({ "needs": "db" }));

    let passed = done(p.pass(&late.cx));

    assert!(passed["pass"].as_str().is_some_and(|did| did.contains("nothing Pantry holds can be freed")), "{passed:?}");
    let put_away = p.garden.world().processes.ran().into_iter().filter(|cmd| cmd.args.iter().any(|arg| arg == "--no-backup")).count();
    assert_eq!(put_away, 0, "the stopping database is left to its stop");
}

#[test]
fn the_disk_wait_frees_nothing_while_running_and_starting_databases_fill_the_pool() {
    let p = Pantry::new();
    p.garden.choose(id("databases.maxRunning"), json!(2));
    let alpha = p.worker("alpha");
    let lease = ready(&p, &alpha);
    done(release(&alpha, &lease));
    p.script("supabase", Script::Runs);
    let beta = p.worker_with("beta", None, &["20260101000000_beta.sql"]);
    ask(&beta, json!({ "needs": "db" }));
    p.pass(&beta.cx);
    p.script("df", df(LOW));
    let gamma = p.worker_with("gamma", None, &["20260101000000_gamma.sql"]);
    ask(&gamma, json!({ "needs": "db" }));

    p.pass(&gamma.cx);

    let put_away = p.garden.world().processes.ran().into_iter().filter(|cmd| cmd.args.iter().any(|arg| arg == "--no-backup")).count();
    assert_eq!(put_away, 0, "alpha's idle database stays while beta's start holds the second place");
}

#[test]
fn a_database_given_back_before_it_starts_idles_from_its_start() {
    let p = Pantry::new();
    let clock = &p.garden.world().clock;
    let alpha = p.worker("alpha");
    ask(&alpha, json!({ "needs": "db" }));
    let lease = p.status(&alpha.cx)["leases"][0]["id"].as_str().unwrap_or_default().to_owned();
    done(release(&alpha, &lease));
    clock.advance(Duration::from_secs(60));
    p.pass(&alpha.cx);
    clock.advance(Duration::from_secs(30 * 60));
    p.pass(&alpha.cx);
    assert_eq!(p.status(&alpha.cx)["databases"][0]["state"]["state"], "stopped");
}

#[test]
fn a_start_readies_only_the_leases_of_the_database_it_started() {
    let p = Pantry::new();
    p.garden.choose(id("databases.maxRunning"), json!(1));
    let alpha = p.worker("alpha");
    ask(&alpha, json!({ "needs": "db" }));
    let beta = p.worker_with("beta", None, &["20260101000000_beta.sql"]);
    ask(&beta, json!({ "needs": "db" }));
    p.pass(&alpha.cx);
    assert!(waits_for(ask(&beta, json!({ "needs": "db" }))).contains("1st in line"));
    assert_eq!(p.read(&beta.worktree.join(".pantry/main.env")), None);
}

#[test]
fn giving_back_a_database_puts_away_only_one_nobody_leases() {
    let p = Pantry::new();
    let alpha = p.worker("alpha");
    let lease = ready(&p, &alpha);
    let db = p.database_of(&alpha);
    let give_back = |which: &str| block_on(tool_databases::give_back(&alpha.cx, &tool_databases::StackId(which.to_owned())));
    assert!(matches!(refused(give_back("db-9")).kind, RefusalKind::Unknown { .. }));
    assert_eq!(refused(give_back(&db)).kind, RefusalKind::Denied);
    done(release(&alpha, &lease));
    assert_eq!(done(give_back(&db))["putAway"], db.as_str());
    assert_eq!(p.databases(&alpha.cx), Vec::<String>::new());
    assert_eq!(p.read(&PathBuf::from("/pool/instances").join(&db).join("supabase/config.toml")), None);
}

#[test]
fn a_record_that_cannot_be_read_is_refused_naming_it() {
    let p = Pantry::new();
    p.write(Path::new("/pool/pool.json/inside"), "");
    let alpha = p.worker("alpha");
    let refusal = refused(ask(&alpha, json!({ "needs": "db" })));
    assert_eq!(refusal.kind, RefusalKind::Unreachable);
    assert!(refusal.why.starts_with("Pantry cannot read its record /pool/pool.json"), "{}", refusal.why);
}

// traces: T8 keep "A start waiting for room names three running holders and counts the rest"
#[test]
fn a_waiting_note_names_three_running_holders_and_counts_the_rest() {
    let p = Pantry::new();
    p.garden.choose(id("databases.maxRunning"), json!(9));
    let holders: Vec<Worker> = (0..9).map(|n| p.worker(&format!("holder{n}"))).collect();
    for holder in &holders {
        ask(holder, json!({ "needs": "db", "fresh": true }));
        p.pass(&holder.cx);
    }
    let late = p.worker("late");
    let line = waits_for(ask(&late, json!({ "needs": "db", "fresh": true })));
    assert!(line.ends_with(", and 6 more"), "{line}");
    assert_eq!(line.matches("(session ").count(), 3, "{line}");
}
