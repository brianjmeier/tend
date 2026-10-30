//! K12's edge into T8 `databases`: what S8 `builder` needs when it wears `database` and
//! `releaseDatabase`. A builder's ask answers at once (KI-11): it runs no CLI itself and never
//! waits behind the pool's pass starting someone else's database; its lease's connection lands
//! under `.pantry/` in its own worktree; only the holder, its supervisor or the person gives a
//! lease back, and a refusal names who may.

use std::future::Future;
use std::path::PathBuf;
use std::pin::pin;
use std::task::{Context, Poll};
use std::time::Duration;

use futures::executor::block_on;
use futures::task::noop_waker_ref;
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Files, MachineId, Script};
use tend_sdk::{Answer, Cx, GardenId, Hand, RefusalKind, RosterEntry, ScarfId, SessionId, SettingId, ToolId, WorkState};
use tool_databases::{LeaseId, Needs, StackSpec};

const BUILDER: ScarfId = ScarfId::from_static("builder");
const DATABASE: ToolId = ToolId::from_static("database");
const ROOT: SettingId = SettingId::from_static("databases.root");

fn session(id: &'static str, parent: Option<&'static str>, worktree: &str) -> RosterEntry {
    RosterEntry {
        id: SessionId::from_static(id),
        callsign: format!("{id}-sign"),
        scarf: BUILDER,
        garden: GardenId::from_static("garden"),
        host: MachineId::parse("mac").unwrap_or_else(|error| panic!("{error}")),
        worktree: Some(PathBuf::from(worktree)),
        state: WorkState::Working { verb: "fixing".to_owned() },
        parent: parent.map(SessionId::from_static),
    }
}

/// A garden with a builder `holder` (started by `lead`), a stranger and a second builder, the
/// pool's root chosen, and `supabase start` scripted to run until the test ends it.
fn garden() -> Garden {
    let garden = Garden::new(vec![tool_databases::toolset()], vec![fixture::scarf("builder", &["database", "releaseDatabase"], vec![])]);
    garden.choose(ROOT, json!("/pool"));
    garden.roster().put(session("lead", None, "/work/lead"));
    garden.roster().put(session("holder", Some("lead"), "/work/holder"));
    garden.roster().put(session("stranger", None, "/work/stranger"));
    garden.roster().put(session("second", None, "/work/second"));
    garden.world().processes.script_args("supabase", ["start"], Script::Runs);
    for worktree in ["/work/holder", "/work/second"] {
        for (path, text) in [("supabase/config.toml", "project_id = \"app\"\n"), ("supabase/migrations/0001_init.sql", "create table t ();\n")] {
            let path = PathBuf::from(worktree).join(path);
            block_on(garden.world().files.write_atomic(&path, Bytes::from_static(text.as_bytes()))).unwrap_or_else(|error| panic!("{error}"));
        }
    }
    garden
}

fn as_session(garden: &Garden, id: &'static str) -> Cx {
    garden.wear_as(&BUILDER, Hand::Session(SessionId::from_static(id))).unwrap_or_else(|refusal| panic!("{refusal:?}"))
}

fn spec() -> StackSpec {
    StackSpec {
        name: "main".to_owned(),
        needs: Needs::Db,
        fresh: false,
        worktree: PathBuf::from("/work/holder"),
        schema: "digest-of-the-holders-schema".to_owned(),
        migrations: vec!["0001_init.sql".to_owned()],
    }
}

#[test]
fn edge_databases_a_builders_ask_runs_no_cli_and_answers_seeding() {
    let garden = garden();
    let cx = as_session(&garden, "holder");

    let answer = block_on(cx.call(&DATABASE, json!({ "needs": "db" })));

    let Answer::Queued(condition) = answer else { panic!("a fresh ask with room is seeding: {answer:?}") };
    assert!(condition.waits_for.contains("seeding"), "the builder is told it is seeding: {}", condition.waits_for);
    assert!(garden.world().processes.ran().is_empty(), "the slow work is the pass's: {:?}", garden.world().processes.ran());
}

#[test]
fn edge_databases_an_ask_answers_while_the_pass_is_starting_another_database() {
    let garden = garden();
    let holder = as_session(&garden, "holder");
    block_on(holder.call(&DATABASE, json!({ "needs": "db" })));
    let tend = garden.wear_as(&BUILDER, Hand::Tend).expect("the builder scarf is in the garden");
    let mut pass = pin!(tool_databases::pass(&tend));
    let mut poll = Context::from_waker(noop_waker_ref());
    let starting = || garden.world().processes.ran().iter().any(|run| run.args.first().is_some_and(|arg| arg == "start"));
    // Other tests in this binary share the pool's lock for an instant; poll until the pass is in.
    for _ in 0..100_000 {
        assert!(pass.as_mut().poll(&mut poll).is_pending(), "the pass waits on supabase start");
        if starting() {
            break;
        }
        std::thread::yield_now();
    }
    assert!(starting(), "supabase start is running: {:?}", garden.world().processes.ran());

    let second = as_session(&garden, "second");
    let tool = DATABASE;
    let mut ask = pin!(second.call(&tool, json!({ "fresh": true, "needs": "db" })));
    let answered = (0..100_000).find_map(|_| match ask.as_mut().poll(&mut poll) {
        Poll::Ready(answer) => Some(answer),
        Poll::Pending => {
            std::thread::yield_now();
            None
        }
    });
    let answer = answered.unwrap_or_else(|| {
        garden.world().clock.advance(Duration::from_secs(61));
        block_on(ask)
    });

    assert!(matches!(answer, Answer::Done(_) | Answer::Queued(_)), "the second builder's ask answers at once, not past the deadline: {answer:?}");
}

#[test]
fn edge_databases_an_unset_root_is_refused_naming_the_setting() {
    let garden = garden();
    garden.choose(ROOT, serde_json::Value::Null);
    let cx = as_session(&garden, "holder");

    let answer = block_on(cx.call(&DATABASE, json!({ "needs": "db" })));

    let Answer::Refused(refusal) = answer else { panic!("an unset root is refused: {answer:?}") };
    assert!(refusal.why.contains("databases.root"), "the refusal names the setting: {}", refusal.why);
}

#[test]
fn edge_databases_the_lease_connection_lands_under_pantry_in_the_callers_worktree() {
    let garden = garden();
    let cx = as_session(&garden, "holder");

    let stack = block_on(tool_databases::lease(&cx, spec())).expect("a lease is granted");

    assert!(stack.env.starts_with("/work/holder/.pantry"), "the env file is in the holder's worktree: {}", stack.env.display());
    assert_eq!(stack.env.extension().and_then(|e| e.to_str()), Some("env"));
}

#[test]
fn edge_databases_a_stranger_cannot_give_back_a_lease_and_is_told_who_may() {
    let garden = garden();
    let holder = as_session(&garden, "holder");
    let stack = block_on(tool_databases::lease(&holder, spec())).expect("a lease is granted");

    let answer = block_on(tool_databases::release(&as_session(&garden, "stranger"), &stack.lease));

    let Answer::Refused(refusal) = answer else { panic!("a stranger is refused: {answer:?}") };
    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert!(refusal.why.contains("holder"), "the refusal names the holder: {}", refusal.why);
    assert!(refusal.why.contains("lead"), "the refusal names the holder's supervisor: {}", refusal.why);
}

#[test]
fn edge_databases_the_holder_its_supervisor_and_the_person_may_give_back_a_lease() {
    for who in [Hand::Session(SessionId::from_static("holder")), Hand::Session(SessionId::from_static("lead")), Hand::Person] {
        let garden = garden();
        let holder = as_session(&garden, "holder");
        let stack = block_on(tool_databases::lease(&holder, spec())).expect("a lease is granted");
        let releaser = garden.wear_as(&BUILDER, who.clone()).expect("the builder scarf is in the garden");

        let answer = block_on(tool_databases::release(&releaser, &stack.lease));

        assert!(matches!(answer, Answer::Done(_)), "{who:?} may give the lease back: {answer:?}");
    }
}

#[test]
fn edge_databases_an_unknown_lease_is_not_given_back() {
    let garden = garden();
    let cx = as_session(&garden, "holder");

    let answer = block_on(tool_databases::release(&cx, &LeaseId("no-such-lease".to_owned())));

    assert!(matches!(answer, Answer::Refused(_)), "an unknown lease is refused: {answer:?}");
}

#[test]
fn edge_databases_a_builder_told_seeding_can_give_its_lease_back_with_what_it_was_told() {
    let garden = garden();
    let cx = as_session(&garden, "holder");
    let Answer::Queued(told) = block_on(cx.call(&DATABASE, json!({ "needs": "db" }))) else { panic!("a fresh ask with room is seeding") };

    let release = ToolId::from_static("releaseDatabase");
    let mut words = told.waits_for.split(|c: char| c.is_whitespace() || matches!(c, ':' | ',' | ';' | '(' | ')')).filter(|word| !word.is_empty());
    let given_back = words.any(|word| matches!(block_on(cx.call(&release, json!({ "lease": word }))), Answer::Done(_)));

    assert!(given_back, "the seeding answer names the lease releaseDatabase takes: {}", told.waits_for);
}
