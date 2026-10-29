//! The pool and its tools in a fake garden: the Supabase CLI, docker, `df` and the repository's
//! seed are scripted programs, checkouts and the pool's record live in memory, and the roster is
//! one a test writes.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeLookup, FakeRoster, Garden, fixture};
use tend_sdk::world::{Bytes, Exit, Output, Script};
use tend_sdk::{Answer, Cx, Hand, MachineId, RefusalKind, RosterEntry, SessionId, SessionLookup, Then, ToolId, WorkState};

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
    lookup: Arc<FakeLookup>,
}

struct Worker {
    cx: Cx,
    id: SessionId,
    worktree: PathBuf,
}

impl Pantry {
    fn new() -> Pantry {
        let roster = FakeRoster::new(Vec::new());
        let lookup = Arc::new(FakeLookup::new(roster.clone()));
        let scarf = fixture::scarf("worker", &["database", "releaseDatabase", "pool.status", "pool.reclaim"], Vec::new());
        let garden = Garden::new(vec![tool_databases::toolset(lookup.clone())], vec![scarf]);
        garden.choose(id("databases.root"), json!("/pool"));
        let processes = &garden.world().processes;
        processes.script("supabase", ends(0, "Started supabase local development setup.", ""));
        processes.script("docker", ends(0, "", ""));
        processes.script("seed", ends(0, "seeded", ""));
        processes.script("df", df(PLENTY));
        Pantry { garden, roster, lookup }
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
        let cx = self.garden.wear(&id("worker")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
        let Hand::Session(session) = cx.caller().who.clone() else { panic!("a worn scarf is a session") };
        let worktree = PathBuf::from(format!("/w/{callsign}"));
        self.write(&worktree.join("supabase/config.toml"), "project_id = \"app\"\n[db]\nport = 54322\n");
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
        block_on(tool_databases::pass(cx, self.lookup.as_ref()))
    }

    fn status(&self, cx: &Cx) -> Value {
        done(block_on(cx.call(&id::<ToolId>("pool.status"), json!({}))))["pool"].clone()
    }

    /// Every mail the pool sent, to whom.
    fn mails(&self) -> Vec<(SessionId, String)> {
        self.garden
            .record()
            .monitors
            .into_iter()
            .map(|(_, spec)| match spec.then {
                Then::Wake { to, body } => (to, body),
            })
            .collect()
    }

    fn database_of(&self, w: &Worker) -> String {
        let leases = self.status(&w.cx)["leases"].as_array().cloned().unwrap_or_default();
        let lease = leases.iter().find(|lease| lease["holder"] == w.id.as_str()).unwrap_or_else(|| panic!("{} holds no lease", w.id));
        lease["database"].as_str().unwrap_or_default().to_owned()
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

    p.pass(&alpha.cx);
    let env = alpha.worktree.join(".pantry/main.env");
    assert_eq!(p.read(&env).as_deref(), Some("DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55022/postgres\n"));
    assert!(p.mails().iter().any(|(to, body)| to == &alpha.id && body.contains("main is ready")), "{:?}", p.mails());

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
    assert_eq!(line, format!("another database to stop, 1st in line; running for alpha (session {}, working since 2026-01-05T09:00:00Z)", alpha.id));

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
    let mut resting = p.lookup.find(&tend_sdk::SessionRef::from(&alpha.id)).unwrap_or_else(|| panic!("alpha is on the roster"));
    resting.state = WorkState::Idle;
    p.roster.put(resting);
    let beta = p.worker("beta");
    let line = waits_for(ask(&beta, json!({ "needs": "db", "fresh": true })));
    assert!(line.contains("alpha (session") && line.contains("paused since"), "{line}");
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
    assert!(p.mails().iter().any(|(to, body)| to == &alpha.id && body.contains("failed twice") && body.contains("relation \"users\" does not exist")));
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
    p.script("supabase", ends(1, "", "Error: port 55122 is already allocated"));
    let beta = p.worker_with("beta", None, &["20260101000000_beta.sql"]);
    ask(&beta, json!({ "needs": "db" }));
    p.pass(&beta.cx);
    let (_, said) = p.mails().into_iter().find(|(to, _)| to == &beta.id).unwrap_or_else(|| panic!("beta was told nothing"));
    assert!(said.contains("port 55122 is already allocated"), "{said}");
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
    assert!(p.mails().iter().any(|(to, body)| to == &alpha.id && body.contains("no space left on device")));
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

#[test]
fn a_pool_with_no_folder_set_refuses_naming_the_setting() {
    let p = Pantry::new();
    p.garden.choose(id("databases.root"), Value::Null);
    let alpha = p.worker("alpha");
    let refusal = refused(ask(&alpha, json!({ "needs": "db" })));
    assert!(refusal.why.contains("databases.root"), "{}", refusal.why);
}
