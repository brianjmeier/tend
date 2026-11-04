//! Pantry's code Tendy in a fake garden running the real pool (T8) over scripted processes: the
//! Supabase CLI, docker and `df` are scripted programs, and the roster is one a test writes.

use std::path::{Path, PathBuf};

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Exit, Output, Script};
use tend_sdk::{Answer, Cx, Event, Hand, MachineId, Outcome, RefusalKind, RosterEntry, SessionId, ToolId, WorkState};

fn id<T: std::str::FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap_or_else(|error| panic!("{error:?}"))
}

fn ends(stdout: &str) -> Script {
    Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::new() })
}

struct Pantry {
    garden: Garden,
    /// The Pantry Tendy's own context.
    cx: Cx,
}

struct Holder {
    cx: Cx,
    id: SessionId,
}

impl Pantry {
    fn new() -> Pantry {
        let worker = fixture::scarf("worker", &["database"], Vec::new());
        let garden = Garden::new(vec![tool_databases::toolset()], vec![scarf_pantry::scarf(), worker]);
        garden.choose(id("databases.root"), json!("/pool"));
        let processes = &garden.world().processes;
        processes.script("supabase", ends("Started supabase local development setup."));
        processes.script("docker", ends(""));
        processes.script("df", ends("Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk1 500000000 1 100000000 1% /\n"));
        let cx = garden.wear(&id("pantry")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
        Pantry { garden, cx }
    }

    /// A session in `garden` holding a ready database named main.
    fn holder(&self, callsign: &str, garden: &str) -> Holder {
        let cx = self.garden.wear(&id("worker")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
        let Hand::Session(session) = cx.caller().who.clone() else { panic!("a worn scarf is a session") };
        let worktree = PathBuf::from(format!("/w/{callsign}"));
        let files = &self.garden.world().world.files;
        block_on(files.write_atomic(&worktree.join("supabase/config.toml"), Bytes::from("[db]\nmajor_version = 15\n"))).unwrap_or_else(|e| panic!("{e}"));
        block_on(files.write_atomic(&worktree.join("supabase/migrations/1_init.sql"), Bytes::from("-- init"))).unwrap_or_else(|e| panic!("{e}"));
        self.garden.roster().put(RosterEntry {
            id: session.clone(),
            callsign: callsign.to_owned(),
            scarf: id("worker"),
            garden: id(garden),
            host: MachineId::parse("mac").unwrap_or_else(|error| panic!("{error}")),
            worktree: Some(worktree),
            state: WorkState::Working { verb: "building".to_owned() },
            parent: None,
        });
        let holder = Holder { cx, id: session };
        block_on(holder.cx.call(&id("database"), json!({ "needs": "db" })));
        holder
    }

    fn set_state(&self, holder: &Holder, state: WorkState) {
        let mut entry = self.garden.roster().roster().get(&holder.id).cloned().unwrap_or_else(|| panic!("{} is on the roster", holder.id));
        entry.state = state;
        self.garden.roster().put(entry);
    }

    fn emit(&self, event: Event) -> Vec<Outcome> {
        block_on(self.garden.emit(&self.cx, event)).into_iter().map(|(_, outcome)| outcome).collect()
    }

    fn tick(&self) -> Vec<Outcome> {
        self.emit(Event::Tick { at: self.cx.world().clock.wall() })
    }

    fn changed(&self, session: &SessionId, state: WorkState) -> Vec<Outcome> {
        self.emit(Event::SessionChanged { session: session.clone(), state })
    }

    fn pool(&self) -> Value {
        match block_on(self.cx.call(&id::<ToolId>("pool.status"), json!({}))) {
            Answer::Done(done) => done.fields()["pool"].clone(),
            other => panic!("pool.status answered {other:?}"),
        }
    }

    fn holders(&self) -> Vec<String> {
        self.pool()["leases"].as_array().into_iter().flatten().map(|lease| lease["holder"].as_str().unwrap_or_default().to_owned()).collect()
    }

    fn database_state(&self) -> Value {
        self.pool()["databases"][0]["state"]["state"].clone()
    }

    fn env(&self, callsign: &str) -> Option<Bytes> {
        block_on(self.garden.world().world.files.read(Path::new(&format!("/w/{callsign}/.pantry/main.env")))).ok()
    }
}

fn settled(outcomes: &[Outcome]) -> bool {
    outcomes.iter().all(|outcome| *outcome == Outcome::Settled)
}

#[test]
fn each_tick_runs_the_pools_pass_so_a_waiting_database_starts_and_its_holder_hears_it_is_ready() {
    let p = Pantry::new();
    let alpha = p.holder("alpha", "workers");
    assert_eq!(p.database_state(), "queued");
    assert!(settled(&p.tick()));
    assert_eq!(p.database_state(), "running");
    assert!(p.garden.record().mails.iter().any(|mail| mail.to == alpha.id && mail.body.contains("is ready")));
}

// traces: S13 test "A lease whose holder D11 says is gone is released on the next pass; a holder merely absent from a board is not"
#[test]
fn a_lease_whose_holder_left_the_roster_is_released_on_the_next_pass_and_one_in_another_garden_is_not() {
    let p = Pantry::new();
    let alpha = p.holder("alpha", "workers");
    let beta = p.holder("beta", "elsewhere");
    p.tick();
    p.garden.roster().remove(&alpha.id);
    assert!(settled(&p.tick()));
    assert_eq!(p.holders(), [beta.id.as_str()]);
    assert_eq!(p.env("alpha"), None, "the gone holder's connection is removed");
    assert!(p.env("beta").is_some());
}

// traces: S13 not "renewing a lease for a holder that is gone, so it never expires"
#[test]
fn a_gone_holders_lease_is_released_when_it_ends_and_never_comes_back() {
    let p = Pantry::new();
    let alpha = p.holder("alpha", "workers");
    p.tick();
    p.garden.roster().remove(&alpha.id);
    assert!(settled(&p.changed(&alpha.id, WorkState::Done { handed_to: None })));
    assert!(p.holders().is_empty(), "released when the session ends, before any tick");
    p.tick();
    p.tick();
    assert!(p.holders().is_empty());
}

#[test]
fn a_session_that_rests_has_its_database_stopped_keeping_its_data_until_it_works_again() {
    let p = Pantry::new();
    let alpha = p.holder("alpha", "workers");
    p.tick();
    p.set_state(&alpha, WorkState::Idle);
    assert!(settled(&p.changed(&alpha.id, WorkState::Idle)));
    assert_eq!(p.database_state(), "stopped");
    assert_eq!(p.holders(), [alpha.id.as_str()], "a resting holder keeps its lease");
    assert!(p.env("alpha").is_some());

    p.set_state(&alpha, WorkState::Working { verb: "testing".to_owned() });
    p.tick();
    assert_eq!(p.database_state(), "running");
}

#[test]
fn a_session_that_keeps_working_changes_nothing_in_the_pool() {
    let p = Pantry::new();
    let alpha = p.holder("alpha", "workers");
    p.tick();
    let ran = p.garden.world().processes.ran().len();
    assert!(settled(&p.changed(&alpha.id, WorkState::Working { verb: "testing".to_owned() })));
    assert_eq!(p.garden.world().processes.ran().len(), ran, "no pass runs for a session still at work");
    assert_eq!(p.database_state(), "running");
}

#[test]
fn a_pass_that_cannot_run_fails_the_rule_naming_why() {
    let p = Pantry::new();
    p.garden.choose(id("databases.root"), serde_json::Value::Null);
    let outcomes = p.tick();
    let [Outcome::Failed(refusal)] = outcomes.as_slice() else { panic!("{outcomes:?}") };
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("databases.root"), "{}", refusal.why);
}

#[test]
fn pantry_calls_only_the_pool_tools_never_an_agents_database() {
    let p = Pantry::new();
    let answer = block_on(p.cx.call(&id("database"), json!({ "needs": "db" })));
    let Answer::Refused(refusal) = answer else { panic!("{answer:?}") };
    assert_eq!(refusal.kind, RefusalKind::Denied);
}

#[test]
fn pantry_says_how_the_pool_stands_amber_with_no_ask_while_a_database_waits_to_start() {
    use tend_sdk::wire::{Tone, View};
    let word = |pool: Value| match scarf_pantry::stands(&pool) {
        View::Stack(stack) => match stack.items.into_iter().next() {
            Some(View::Word(word)) => word,
            other => panic!("{other:?}"),
        },
        other => panic!("{other:?}"),
    };

    let calm = word(json!({ "databases": [{ "state": { "state": "running" } }], "leases": [{}], "strays": [], "freeKib": 100_000_000 }));
    assert_eq!((calm.words.as_str(), calm.tone), ("1 running, 1 leased", Tone::Calm));

    let waits = word(json!({ "databases": [{ "state": { "state": "queued" } }], "leases": [], "strays": [], "freeKib": 1_000_000 }));
    assert_eq!((waits.words.as_str(), waits.tone), ("1 waiting to start, 1.0 GB free", Tone::Amber));
}

// traces: S13 keep "Pantry says when Docker is not installed or not running, amber, instead of how many databases run"
#[test]
fn pantry_says_docker_is_missing_or_down_instead_of_a_calm_count() {
    use tend_sdk::wire::{Tone, View};
    let p = Pantry::new();
    let word = || match scarf_pantry::stands(&p.pool()) {
        View::Stack(stack) => match stack.items.into_iter().next() {
            Some(View::Word(word)) => (word.words, word.tone),
            other => panic!("{other:?}"),
        },
        other => panic!("{other:?}"),
    };
    assert_eq!(word(), ("0 running, 0 leased".to_owned(), Tone::Calm));

    let gone = Output { exit: Exit::NotStarted("no program at docker".to_owned()), stdout: Bytes::new(), stderr: Bytes::new() };
    p.garden.world().processes.script("docker", Script::Ends(gone));
    assert_eq!(word(), ("Docker is not installed".to_owned(), Tone::Amber));

    let down = Output { exit: Exit::Code(1), stdout: Bytes::new(), stderr: Bytes::from("Cannot connect to the Docker daemon at unix:///var/run/docker.sock.") };
    p.garden.world().processes.script("docker", Script::Ends(down));
    assert_eq!(word(), ("Docker is not running".to_owned(), Tone::Amber));
}
