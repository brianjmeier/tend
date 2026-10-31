//! K12's edge into T8 `databases`: what S8 `builder` needs when it wears `database` and
//! `releaseDatabase`. A builder's ask answers at once (KI-11): it runs no CLI itself and never
//! waits behind the pool's pass starting someone else's database; its lease's connection lands
//! under `.pantry/` in its own worktree; only the holder, its supervisor or the person gives a
//! lease back, and a refusal names who may.

use std::path::PathBuf;

use futures::FutureExt;
use futures::executor::block_on;
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Exit, Files, MachineId, Output, Script};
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
    block_on(tool_databases::pass(&tend));
    let starting = garden.world().processes.ran().iter().any(|run| run.args.first().is_some_and(|arg| arg == "start"));
    assert!(starting, "supabase start is running: {:?}", garden.world().processes.ran());

    let second = as_session(&garden, "second");
    let answer = second.call(&DATABASE, json!({ "fresh": true, "needs": "db" })).now_or_never();

    assert!(matches!(answer, Some(Answer::Done(_) | Answer::Queued(_))), "the second builder's ask answers at once, not past the deadline: {answer:?}");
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

fn files(garden: &Garden, folder: &str) -> Vec<PathBuf> {
    block_on(garden.world().files.list(std::path::Path::new(folder))).unwrap_or_default()
}

#[test]
fn edge_databases_a_name_that_is_no_short_identifier_is_refused_and_nothing_is_written() {
    let garden = garden();
    let cx = as_session(&garden, "holder");
    let before = files(&garden, "/work/holder");

    for name in ["../escape", "a/b", "has space", "", &"n".repeat(33)] {
        let answer = block_on(cx.call(&DATABASE, json!({ "needs": "db", "name": name })));
        assert!(matches!(&answer, Answer::Refused(r) if r.kind == RefusalKind::Invalid), "{name:?} is refused as invalid: {answer:?}");
    }

    assert_eq!(files(&garden, "/work/holder"), before, "nothing is written in the builder's worktree");
    assert!(files(&garden, "/work/holder/.pantry").is_empty(), "no env file is written");
    let ok = block_on(cx.call(&DATABASE, json!({ "needs": "db", "name": format!("feat-2_{}", "x".repeat(25)) })));
    assert!(matches!(ok, Answer::Queued(_) | Answer::Done(_)), "a 32-character identifier is a name: {ok:?}");
}

#[test]
fn edge_databases_a_lease_named_out_of_pantry_is_refused_by_the_function_too() {
    let garden = garden();
    let cx = as_session(&garden, "holder");

    let refused = block_on(tool_databases::lease(&cx, StackSpec { name: "../../escape".to_owned(), ..spec() })).expect_err("no lease outside .pantry");

    assert_eq!(refused.kind, RefusalKind::Invalid);
    assert!(files(&garden, "/work").iter().all(|path| !path.ends_with("escape.env")), "no env file escapes .pantry");
}

#[test]
fn edge_databases_a_pantry_folder_that_is_a_symlink_is_refused_naming_it_and_nothing_is_written_through_it() {
    let garden = garden();
    garden.world().files.symlink("/elsewhere", "/work/holder/.pantry").unwrap_or_else(|error| panic!("{error}"));
    let cx = as_session(&garden, "holder");

    let answer = block_on(cx.call(&DATABASE, json!({ "needs": "db" })));

    let Answer::Refused(refusal) = answer else { panic!("a .pantry symlink is refused: {answer:?}") };
    assert!(refusal.why.contains(".pantry"), "the refusal names the folder: {}", refusal.why);
    assert!(files(&garden, "/elsewhere").is_empty(), "nothing is written through the link");
    let second = as_session(&garden, "second");
    let Answer::Queued(told) = block_on(second.call(&DATABASE, json!({ "needs": "db" }))) else { panic!("the next builder seeds") };
    assert!(!told.waits_for.contains("in line"), "the refused ask holds no place in the pool: {}", told.waits_for);
}

#[test]
fn edge_databases_a_callsign_that_reads_as_the_holders_id_does_not_give_back_its_lease() {
    let garden = garden();
    let holder = as_session(&garden, "holder");
    let stack = block_on(tool_databases::lease(&holder, spec())).expect("a lease is granted");
    garden.roster().put(RosterEntry { callsign: "holder".to_owned(), ..session("impostor", None, "/work/impostor") });

    let answer = block_on(tool_databases::release(&as_session(&garden, "impostor"), &stack.lease));

    assert!(matches!(&answer, Answer::Refused(r) if r.kind == RefusalKind::Denied), "only the holder's id gives the lease back: {answer:?}");
}

fn ends(code: i32, stderr: &str) -> Script {
    Script::Ends(Output { exit: Exit::Code(code), stdout: Bytes::new(), stderr: Bytes::from(stderr.to_owned()) })
}

/// The garden, with the Supabase CLI, docker and `df` answering at once, so a pass readies what it starts.
fn ready_garden() -> Garden {
    let garden = garden();
    let processes = &garden.world().processes;
    processes.script("supabase", ends(0, ""));
    processes.script_args("supabase", ["start"], ends(0, ""));
    processes.script("docker", ends(0, ""));
    let df = "Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk1 500000000 1 100000000 1% /\n";
    processes.script("df", Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from(df.to_owned()), stderr: Bytes::new() }));
    garden
}

fn read(garden: &Garden, path: &str) -> Option<String> {
    block_on(garden.world().files.read(std::path::Path::new(path))).ok().map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
}

/// `holder` asks through the `database` tool, the pool runs, and `holder` asks again: its lease id.
fn ready_lease(garden: &Garden, holder: &Cx) -> String {
    block_on(holder.call(&DATABASE, json!({ "needs": "db" })));
    let tend = garden.wear_as(&BUILDER, Hand::Tend).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    for _ in 0..3 {
        block_on(tool_databases::pass(&tend));
    }
    let answer = block_on(holder.call(&DATABASE, json!({ "needs": "db" })));
    let Answer::Done(done) = answer else { panic!("a ready lease answers done: {answer:?}") };
    done.fields()["lease"].as_str().unwrap_or_default().to_owned()
}

#[test]
fn edge_databases_a_seeding_builder_hears_ready_by_mail_naming_its_lease_and_finds_its_env_in_its_worktree() {
    let garden = ready_garden();
    let holder = as_session(&garden, "holder");

    let lease = ready_lease(&garden, &holder);

    let mails = garden.record().mails;
    assert!(
        mails.iter().any(|mail| mail.to == SessionId::from_static("holder") && mail.body.contains(&lease)),
        "the builder hears its lease is ready: {mails:?}"
    );
    assert!(read(&garden, "/work/holder/.pantry/main.env").is_some_and(|text| text.contains("DATABASE_URL=")), "the connection is in the builder's worktree");
}

#[test]
fn edge_databases_release_database_removes_the_builders_env_file() {
    let garden = ready_garden();
    let holder = as_session(&garden, "holder");
    let lease = ready_lease(&garden, &holder);

    let answer = block_on(holder.call(&ToolId::from_static("releaseDatabase"), json!({ "lease": lease })));

    assert!(matches!(answer, Answer::Done(_)), "the holder gives its lease back: {answer:?}");
    assert_eq!(read(&garden, "/work/holder/.pantry/main.env"), None, "the env file goes with the lease");
}

#[test]
fn edge_databases_a_fresh_ask_that_fails_to_start_leaves_the_builders_env_as_it_was() {
    let garden = ready_garden();
    let holder = as_session(&garden, "holder");
    ready_lease(&garden, &holder);
    let before = read(&garden, "/work/holder/.pantry/main.env");
    garden.world().processes.script_args("supabase", ["start"], ends(1, "Error: no space left on device"));

    block_on(holder.call(&DATABASE, json!({ "needs": "db", "fresh": true })));
    let tend = garden.wear_as(&BUILDER, Hand::Tend).expect("the builder scarf is in the garden");
    for _ in 0..3 {
        block_on(tool_databases::pass(&tend));
    }

    assert!(before.is_some());
    assert_eq!(read(&garden, "/work/holder/.pantry/main.env"), before, "a failed fresh start leaves the builder's database as it was");
}

#[test]
fn edge_databases_a_call_forwarded_from_another_machine_does_not_give_back_a_lease() {
    let garden = garden();
    let holder = as_session(&garden, "holder");
    let stack = block_on(tool_databases::lease(&holder, spec())).expect("a lease is granted");
    let machine = garden.wear_as(&BUILDER, Hand::Machine("devbox".to_owned())).expect("the builder scarf is in the garden");

    let answer = block_on(tool_databases::release(&machine, &stack.lease));

    assert!(
        matches!(&answer, Answer::Refused(r) if r.kind == RefusalKind::Denied),
        "a machine's hand is neither the holder, its supervisor nor the person: {answer:?}"
    );
    let again = block_on(tool_databases::release(&holder, &stack.lease));
    assert!(matches!(again, Answer::Done(_)), "the lease is still the holder's to give back: {again:?}");
}
