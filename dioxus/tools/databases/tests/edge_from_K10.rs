//! K10's edge into T8: every Pantry tool answers well inside the runtime's tool deadline, whatever
//! the Supabase CLI is doing (KI-11): slow work runs outside the call. Who may give a lease back is
//! read from the caller the runtime admitted and the roster, never from the call's input (KI-5).
//! A missing setting, or one chosen in a shape it cannot read, is refused naming it, never a panic.
//! Each garden's pool is its own: the tests here run side by side, one garden each.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::Path;
use std::str::FromStr;

use futures::FutureExt;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Exit, Files, MachineId, Output, Script};
use tend_sdk::{Answer, Cx, Hand, MemoryCall, RefusalKind, RosterEntry, SessionId, WorkState};

fn parse<T: FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap()
}

const TOOLS: [&str; 4] = ["database", "releaseDatabase", "pool.status", "pool.reclaim"];

fn entry(id: &str, parent: Option<&str>) -> RosterEntry {
    RosterEntry {
        id: parse(id),
        callsign: format!("{id}-sign"),
        scarf: parse("builder"),
        garden: parse("garden"),
        host: MachineId::parse("mac").unwrap(),
        worktree: Some(format!("/work/{id}").into()),
        state: WorkState::Working { verb: "building".to_owned() },
        parent: parent.map(parse),
    }
}

fn write(garden: &Garden, path: &str, text: &'static str) {
    garden.world().files.write_atomic(Path::new(path), text.into()).now_or_never().unwrap().unwrap();
}

/// A garden with Pantry, `holder` (started by `lead`) and a `stranger` on the roster, the holder's
/// and the lead's checkouts Supabase projects, `docker` answering at once and the Supabase CLI
/// hanging.
fn unrooted() -> Garden {
    let garden = Garden::new(vec![tool_databases::toolset()], vec![fixture::scarf("builder", &TOOLS, Vec::new())]);
    for (id, parent) in [("lead", None), ("holder", Some("lead")), ("stranger", None)] {
        garden.roster().put(entry(id, parent));
    }
    write(&garden, "/work/holder/supabase/config.toml", "project_id = \"holder\"\n");
    write(&garden, "/work/holder/supabase/migrations/0001_init.sql", "create table notes ();\n");
    write(&garden, "/work/lead/supabase/config.toml", "project_id = \"lead\"\n");
    write(&garden, "/work/lead/supabase/migrations/0001_init.sql", "create table notes ();\n");
    garden.world().processes.script("docker", Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() }));
    garden.world().processes.script("supabase", Script::Runs);
    garden
}

/// As `unrooted`, with the pool under `/pool`.
fn garden() -> Garden {
    let garden = unrooted();
    garden.choose(parse("databases.root"), json!("/pool"));
    garden
}

fn wear(garden: &Garden, who: Hand) -> Cx {
    garden.wear_as(&parse("builder"), who).unwrap()
}

fn session(id: &str) -> Hand {
    Hand::Session(parse::<SessionId>(id))
}

fn call(cx: &Cx, tool: &str, input: Value) -> Answer {
    cx.call(&parse(tool), input).now_or_never().unwrap_or_else(|| panic!("{tool} waited inside the call"))
}

/// The id of the lease `holder` holds, as `pool.status` lists it.
fn lease_of(cx: &Cx, holder: &str) -> String {
    let Answer::Done(done) = call(cx, "pool.status", json!({})) else { panic!("pool.status refused") };
    let leases = done.fields()["pool"]["leases"].as_array().cloned().unwrap_or_default();
    let lease = leases.iter().find(|lease| lease["holder"] == json!(holder)).unwrap_or_else(|| panic!("no lease for {holder}: {leases:?}"));
    lease["id"].as_str().unwrap().to_owned()
}

#[test]
fn a_database_ask_answers_at_once_while_the_supabase_cli_hangs() {
    let garden = garden();
    let cx = wear(&garden, session("holder"));

    let answer = call(&cx, "database", json!({ "needs": "db" }));

    assert!(matches!(answer, Answer::Queued(_) | Answer::Done(_)), "{answer:?}");
}

#[test]
fn pool_reclaim_answers_at_once_while_a_start_it_began_hangs() {
    let garden = garden();
    let holder = wear(&garden, session("holder"));
    call(&holder, "database", json!({ "needs": "db" }));
    let tend = wear(&garden, Hand::Tend);

    let answer = tend.call(&parse("pool.reclaim"), json!({})).now_or_never();

    assert!(answer.is_some(), "pool.reclaim waited inside the call on `supabase start`; the runtime drops a call at its deadline (KI-11)");
}

#[test]
fn a_database_ask_answers_at_once_while_a_pass_waits_on_a_start() {
    let garden = garden();
    let holder = wear(&garden, session("holder"));
    call(&holder, "database", json!({ "needs": "db" }));
    let tend = wear(&garden, Hand::Tend);
    let reclaim_id = parse("pool.reclaim");
    let mut reclaim = tend.call(&reclaim_id, json!({})).boxed();
    let _ = (&mut reclaim).now_or_never();

    let lead = wear(&garden, session("lead"));
    let answer = lead.call(&parse("database"), json!({ "needs": "db" })).now_or_never();

    assert!(answer.is_some(), "a database ask waited for a pass that waits on `supabase start` (KI-11)");
    drop(reclaim);
}

#[test]
fn a_lease_is_given_back_only_by_its_holder_its_supervisor_or_the_person() {
    let garden = garden();
    let holder = wear(&garden, session("holder"));
    call(&holder, "database", json!({ "needs": "db" }));
    let lease = lease_of(&holder, "holder");

    let by_stranger = call(&wear(&garden, session("stranger")), "releaseDatabase", json!({ "lease": lease }));
    assert!(matches!(&by_stranger, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied), "{by_stranger:?}");

    let by_lead = call(&wear(&garden, session("lead")), "releaseDatabase", json!({ "lease": lease }));
    assert!(matches!(by_lead, Answer::Done(_)), "the holder's supervisor gives it back: {by_lead:?}");
}

#[test]
fn the_person_gives_back_any_lease() {
    let garden = garden();
    let holder = wear(&garden, session("holder"));
    call(&holder, "database", json!({ "needs": "db" }));
    let lease = lease_of(&holder, "holder");

    let by_person = call(&wear(&garden, Hand::Person), "releaseDatabase", json!({ "lease": lease }));

    assert!(matches!(by_person, Answer::Done(_)), "{by_person:?}");
}

#[test]
fn an_unset_pool_folder_is_refused_naming_it_never_a_panic() {
    let garden = unrooted();
    let cx = wear(&garden, session("holder"));

    let answer = call(&cx, "database", json!({ "needs": "db" }));

    assert!(matches!(&answer, Answer::Refused(refusal) if refusal.why.contains("databases.root")), "{answer:?}");
    assert!(!garden.world().processes.ran().iter().any(|command| command.program == Path::new("supabase")));
}

fn starts(garden: &Garden) -> usize {
    garden.world().processes.ran().iter().filter(|command| command.program == Path::new("supabase") && command.args.iter().any(|arg| arg == "start")).count()
}

#[test]
fn a_refusal_to_a_stranger_names_who_may_give_the_lease_back() {
    let garden = garden();
    let holder = wear(&garden, session("holder"));
    call(&holder, "database", json!({ "needs": "db" }));
    let lease = lease_of(&holder, "holder");

    let answer = call(&wear(&garden, session("stranger")), "releaseDatabase", json!({ "lease": lease }));

    let Answer::Refused(refusal) = answer else { panic!("a stranger gave the lease back: {answer:?}") };
    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert!(refusal.why.contains("holder"), "the refusal names who may: {}", refusal.why);
}

#[test]
fn a_ready_database_reaches_its_holder_by_mail_through_cx_naming_its_lease() {
    let garden = garden();
    garden.world().processes.script("supabase", Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() }));
    let holder = wear(&garden, session("holder"));
    call(&holder, "database", json!({ "needs": "db" }));
    let lease = lease_of(&holder, "holder");
    let tend = wear(&garden, Hand::Tend);

    for _ in 0..4 {
        call(&tend, "pool.reclaim", json!({}));
    }

    let mails = garden.record().mails;
    let holder_id = parse::<SessionId>("holder");
    assert!(mails.iter().any(|mail| mail.to == holder_id && mail.body.contains(&lease)), "the holder hears its lease is ready, by its id: {mails:?}");
}

#[test]
fn a_maximum_chosen_in_another_shape_is_refused_naming_it_and_starts_nothing() {
    let garden = garden();
    garden.choose(parse("databases.maxRunning"), json!("eight"));
    let holder = wear(&garden, session("holder"));
    let tend = wear(&garden, Hand::Tend);

    let answers = [call(&holder, "database", json!({ "needs": "db" })), call(&tend, "pool.reclaim", json!({}))];

    assert!(
        answers
            .iter()
            .any(|answer| matches!(answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid && refusal.why.contains("databases.maxRunning"))),
        "{answers:?}"
    );
    assert_eq!(starts(&garden), 0, "nothing starts on a maximum nobody chose");
}

#[test]
fn a_pass_in_one_garden_never_reads_another_gardens_work_on_the_same_folder() {
    let first = garden();
    call(&wear(&first, session("holder")), "database", json!({ "needs": "db" }));
    call(&wear(&first, Hand::Tend), "pool.reclaim", json!({}));
    assert_eq!(starts(&first), 1, "the first garden's pass begins its start");

    let second = garden();
    call(&wear(&second, session("holder")), "database", json!({ "needs": "db" }));
    call(&wear(&second, Hand::Tend), "pool.reclaim", json!({}));

    assert_eq!(starts(&second), 1, "the second garden's pool begins its own start, whatever the first's is doing");
}

/// `pass` is the pool's slow work as a Rust function, what Pantry's tick rule runs; the runtime cuts a
/// rule run at its deadline (180 s) and warns, so a pass begins the CLI's work and ends, and the next
/// tick reads how it ended (KI-D, KI-11).
#[test]
fn a_pass_a_rule_runs_ends_while_the_cli_work_it_began_still_runs() {
    let garden = garden();
    call(&wear(&garden, session("holder")), "database", json!({ "needs": "db" }));
    let tend = wear(&garden, Hand::Tend);

    let passed = tool_databases::pass(&tend).now_or_never();

    assert_eq!(starts(&garden), 1, "the pass began the start");
    assert!(passed.is_some(), "the pass waited on `supabase start` inside the rule's run");
}

// traces: T8 keep "A database start asks the machine's memory floor first"
// traces: T8 test "A queued database waits while the memory floor holds it and starts once memory frees, settling its ask"
#[test]
fn a_queued_database_waits_for_memory_and_starts_once_it_frees() {
    let garden = garden();
    garden.world().processes.script("supabase", Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() }));
    call(&wear(&garden, session("holder")), "database", json!({ "needs": "db" }));
    let tend = wear(&garden, Hand::Tend);
    garden.memory_full(true);

    tool_databases::pass(&tend).now_or_never().unwrap();
    assert_eq!(starts(&garden), 0, "the floor holds the start");

    garden.memory_full(false);
    tool_databases::pass(&tend).now_or_never().unwrap();
    tool_databases::pass(&tend).now_or_never().unwrap();

    assert_eq!(starts(&garden), 1, "the start goes once memory frees");
    let calls: Vec<MemoryCall> = garden.record().memory.into_iter().map(|(_, call)| call).collect();
    let asked = |call: &MemoryCall| matches!(call, MemoryCall::Ask { bytes, .. } if *bytes == 512 << 20);
    assert!(calls.iter().filter(|call| asked(call)).count() >= 2, "{calls:?}");
    assert!(calls.iter().any(|call| matches!(call, MemoryCall::Settle { .. })), "the ask is settled once the start ends: {calls:?}");
}
