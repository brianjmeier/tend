//! K7's edge into S13 `pantry`: what D24 `tendies` needs to run Pantry as a code Tendy. D24 runs
//! a code-only scarf's rules as `Hand::Tendy(id)`, never as a session; a rule run that has nothing
//! to do settles (a failure is the run's own, which D24 logs); and a lease is released only when
//! the roster D11 fills no longer holds its holder, never when the holder is merely elsewhere.

use std::path::PathBuf;

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Clock, Exit, Files, MachineId, Output, Script};
use tend_sdk::{Answer, Cx, Event, GardenId, Hand, Outcome, RosterEntry, ScarfId, SessionId, TendyId, ToolId, WorkState};

const PANTRY: ScarfId = ScarfId::from_static("pantry");
const BUILDER: ScarfId = ScarfId::from_static("builder");
const DATABASE: ToolId = ToolId::from_static("database");
const STATUS: ToolId = ToolId::from_static("pool.status");
const RECLAIM: ToolId = ToolId::from_static("pool.reclaim");

fn ends(stdout: &str) -> Script {
    Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::new() })
}

fn holder(id: &'static str, garden: &'static str) -> RosterEntry {
    RosterEntry {
        id: SessionId::from_static(id),
        callsign: format!("{id}-sign"),
        scarf: BUILDER,
        garden: GardenId::from_static(garden),
        host: MachineId::parse("mac").unwrap_or_else(|error| panic!("{error}")),
        worktree: Some(PathBuf::from(format!("/work/{id}"))),
        state: WorkState::Working { verb: "building".to_owned() },
        parent: None,
    }
}

/// A garden holding the real T8 pool, a builder that leases from it, and Pantry; the Supabase CLI,
/// docker, the seed and `df` are scripted programs.
fn garden() -> Garden {
    let garden =
        Garden::new(vec![tool_databases::toolset()], vec![scarf_pantry::scarf(), fixture::scarf("builder", &["database", "releaseDatabase"], Vec::new())]);
    garden.choose("databases.root".parse().unwrap_or_else(|error| panic!("{error:?}")), json!("/pool"));
    let processes = &garden.world().processes;
    processes.script("supabase", ends("Started supabase local development setup."));
    processes.script("docker", ends(""));
    processes.script("seed", ends("seeded"));
    processes.script("df", ends("Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk1 500000000 1 100000000 1% /\n"));
    garden
}

/// `id` (on the roster in `in_garden`) leases a database from the pool.
fn lease(garden: &Garden, id: &'static str, in_garden: &'static str) {
    garden.roster().put(holder(id, in_garden));
    let worktree = PathBuf::from(format!("/work/{id}"));
    for (path, text) in [("supabase/config.toml", "project_id = \"app\"\n"), ("supabase/migrations/0001_init.sql", "create table t ();\n")] {
        block_on(garden.world().files.write_atomic(&worktree.join(path), Bytes::from_static(text.as_bytes()))).unwrap_or_else(|error| panic!("{error}"));
    }
    let cx = garden.wear_as(&BUILDER, Hand::Session(SessionId::from_static(id))).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let answer = block_on(cx.call(&DATABASE, json!({ "needs": "db" })));
    assert!(matches!(answer, Answer::Done(_) | Answer::Queued(_)), "{id} is granted a lease: {answer:?}");
}

/// Pantry as D24 runs it: a code Tendy acting as its own hand.
fn tendy(garden: &Garden) -> Cx {
    garden.wear_as(&PANTRY, Hand::Tendy(TendyId::from_static("pantry"))).unwrap_or_else(|refusal| panic!("{refusal:?}"))
}

fn tick(garden: &Garden, pantry: &Cx) -> Vec<(tend_sdk::RuleId, Outcome)> {
    let at = garden.world().clock.wall();
    block_on(garden.emit(pantry, Event::Tick { at }))
}

fn holders(cx: &Cx) -> Vec<Value> {
    let Answer::Done(done) = block_on(cx.call(&STATUS, json!({}))) else { panic!("Pantry reads its pool through pool.status") };
    let leases = done.fields()["pool"]["leases"].as_array().cloned().unwrap_or_default();
    leases.iter().map(|lease| lease["holder"].clone()).collect()
}

fn failed(outcomes: &[(tend_sdk::RuleId, Outcome)]) -> Vec<String> {
    outcomes.iter().filter(|(_, outcome)| matches!(outcome, Outcome::Failed(_))).map(|(rule, outcome)| format!("{rule}: {outcome:?}")).collect()
}

#[test]
fn edge_pantry_is_a_code_tendy_scarf_whose_rules_d24_can_tell_apart() {
    let scarf = scarf_pantry::scarf();

    assert!(scarf.code_only, "D24 runs Pantry's rules; D11 never launches a program for it");
    assert!(scarf.tools.contains(&STATUS) && scarf.tools.contains(&RECLAIM), "picks {:?}", scarf.tools);
    let mut ids: Vec<_> = scarf.rules.iter().map(|rule| rule.id()).collect();
    let all = ids.len();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), all, "D24 logs and counts each run by its rule id, so no two rules share one");
    assert!(scarf.rules.iter().all(|rule| !rule.wakes_on().is_empty()), "a rule that wakes on nothing never runs");
}

#[test]
fn edge_pantry_releases_the_lease_of_a_holder_the_roster_no_longer_holds_running_as_its_tendy_hand() {
    let garden = garden();
    lease(&garden, "gone", "garden");
    lease(&garden, "elsewhere", "other-garden");
    let pantry = tendy(&garden);
    tick(&garden, &pantry);
    assert_eq!(holders(&pantry), vec![json!("gone"), json!("elsewhere")], "the pass starts both databases");
    garden.roster().remove(&SessionId::from_static("gone"));

    let outcomes =
        block_on(garden.emit(&pantry, Event::SessionChanged { session: SessionId::from_static("gone"), state: WorkState::Done { handed_to: None } }));

    assert_eq!(failed(&outcomes), Vec::<String>::new(), "a pass run as the Tendy's own hand settles");
    assert_eq!(holders(&pantry), vec![json!("elsewhere")], "the gone holder's lease is released; a holder in another garden keeps its own");
}

#[test]
fn edge_pantry_catches_a_holder_that_left_without_an_event_on_the_next_tick() {
    let garden = garden();
    lease(&garden, "gone", "garden");
    lease(&garden, "here", "garden");
    let pantry = tendy(&garden);
    tick(&garden, &pantry);
    assert_eq!(holders(&pantry), vec![json!("gone"), json!("here")], "the pass starts both databases");
    garden.roster().remove(&SessionId::from_static("gone"));

    let outcomes = tick(&garden, &pantry);

    assert_eq!(failed(&outcomes), Vec::<String>::new());
    assert_eq!(holders(&pantry), vec![json!("here")], "D24's tick is the pass that catches an end it never heard");
}

#[test]
fn edge_pantry_a_change_of_a_working_session_settles_and_keeps_every_lease() {
    let garden = garden();
    lease(&garden, "here", "garden");
    let pantry = tendy(&garden);
    tick(&garden, &pantry);

    let outcomes = block_on(
        garden.emit(&pantry, Event::SessionChanged { session: SessionId::from_static("here"), state: WorkState::Working { verb: "building".to_owned() } }),
    );

    assert_eq!(failed(&outcomes), Vec::<String>::new(), "nothing to do is not a failure D24 would count");
    assert_eq!(holders(&pantry), vec![json!("here")]);
}
