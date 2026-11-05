//! What a tool or rule reads through the real `Cx`: declared settings and secrets, its store, every
//! session on the roster, whatever its garden, and what each session was told.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::*;
use futures::FutureExt;
use futures::future::ready;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeJudge, FakeWorld, fixture};
use tend_sdk::{Control, Event, EventKind, MachineId, Outcome, Refusal, RefusalKind, RosterEntry, Said, Scarf, SecretDecl, SettingDecl, Toolset, WorkState};

fn setting(name: &str, default: Value) -> SettingDecl {
    SettingDecl { id: id(name), label: name.to_owned(), default, control: Control::Json }
}

#[test]
fn a_tool_and_a_rule_read_the_defaults_their_toolset_and_scarf_declare() {
    let reads = fixture::tool("reads", |cx, _| {
        let (limit, token): (u32, Option<String>) = (cx.setting(&id("limit")).unwrap(), cx.setting(&id("token")).unwrap());
        ready(done("read", json!([limit, token]))).boxed()
    });
    let toolset = Toolset {
        id: id("reads"),
        tools: vec![reads],
        settings: vec![setting("limit", json!(3))],
        secrets: vec![SecretDecl { id: id("token"), label: "token".to_owned() }],
    };
    let notes = fixture::rule("notes", &[EventKind::Started], |cx, _| {
        let quiet: bool = cx.setting(&id("quiet")).unwrap();
        cx.store().put("quiet", json!(quiet)).unwrap();
        ready(Outcome::Settled).boxed()
    });
    let mut worker: Scarf = scarf("worker", &["reads"], vec![notes]);
    worker.settings = vec![setting("quiet", json!(true))];
    let runtime = bed_of(vec![toolset], vec![worker], None, FakeJudge::answering(allow())).runtime;

    let read = run(runtime.call(caller("s-1", "worker"), &id("reads"), json!({})));
    run(runtime.emit(&caller("s-1", "worker"), Event::Started));

    assert_eq!(read, done("read", json!([3, null])));
    assert_eq!(runtime.cx(caller("s-1", "worker")).store().get("quiet"), Some(json!(true)));
}

#[test]
fn a_caller_wears_its_scarf_in_its_own_context_and_one_wearing_a_scarf_not_compiled_in_is_refused_naming_the_closest() {
    let bed = bed(vec![], vec![scarf("worker", &[], vec![])], FakeJudge::answering(allow()));

    let worn = bed.runtime.wear(&caller("s-1", "worker")).map(|cx| cx.caller().clone());
    let refused = bed.runtime.wear(&caller("s-1", "worke")).err();

    assert_eq!(worn, Ok(caller("s-1", "worker")));
    assert!(matches!(&refused, Some(Refusal { kind: RefusalKind::Unknown { closest }, .. }) if closest == &["worker".to_owned()]), "{refused:?}");
}

#[test]
fn a_store_forgets_what_is_removed_and_lists_what_it_keeps() {
    let tidy = fixture::rule("tidy", &[EventKind::Started], |cx, _| {
        let store = cx.store();
        store.put("first", json!(1)).unwrap();
        store.put("second", json!(2)).unwrap();
        store.remove("first").unwrap();
        ready(Outcome::Settled).boxed()
    });
    let bed = bed(vec![], vec![scarf("worker", &[], vec![tidy])], FakeJudge::answering(allow()));

    run(bed.runtime.emit(&caller("s-1", "worker"), Event::Started));

    let store = bed.runtime.cx(caller("s-2", "worker"));
    assert_eq!(store.store().keys(), vec!["second".to_owned()]);
    assert_eq!(store.store().get("first"), None);
}

/// The resting session `name` of `garden`, wearing `worker` on `mac`.
fn session_of(garden: &str, name: &str) -> RosterEntry {
    let host = MachineId::parse("mac").unwrap();
    RosterEntry {
        id: id(name),
        callsign: "quiet-heron".to_owned(),
        scarf: id("worker"),
        garden: id(garden),
        host,
        worktree: None,
        state: WorkState::Idle,
        parent: None,
    }
}

#[test]
fn a_tool_reads_every_session_whatever_its_garden_as_the_sessions_port_has_them_now() {
    let reads = fixture::tool("roster.read", |cx, _| {
        let roster = cx.roster();
        let sessions: Vec<[&str; 2]> = roster.entries.iter().map(|entry| [entry.id.as_str(), entry.garden.as_str()]).collect();
        ready(done("sessions", json!(sessions))).boxed()
    });
    let bed = bed(vec![reads], vec![scarf("worker", &["roster.read"], vec![])], FakeJudge::answering(allow()));
    bed.roster.put(session_of("garden", "s-1"));
    bed.roster.put(session_of("elsewhere", "s-2"));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("roster.read"), json!({})));

    assert_eq!(answer, done("sessions", json!([["s-1", "garden"], ["s-2", "elsewhere"]])));
}

#[test]
fn a_tool_reads_what_another_session_was_told_as_the_words_port_has_it() {
    let reads = fixture::tool("told.read", |cx, _| {
        async move {
            let told = cx.told(&id("s-2")).await.unwrap();
            done("lines", json!(told.said.iter().map(|said| said.line.as_str()).collect::<Vec<_>>()))
        }
        .boxed()
    });
    let bed = bed(vec![reads], vec![scarf("worker", &["told.read"], vec![])], FakeJudge::answering(allow()));
    bed.roster.put(session_of("elsewhere", "s-2"));
    bed.words.say(&id("s-2"), Said { line: "Merge it once CI is green.".to_owned(), answered: None, at: FakeWorld::START });

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("told.read"), json!({})));

    assert_eq!(answer, done("lines", json!(["Merge it once CI is green."])));
}

// traces: D3 keep "A tool finds the garden its caller works in"
#[test]
fn a_tool_finds_the_garden_its_caller_works_in_climbing_only_past_sessions_own_gardens() {
    let worked = fixture::tool("worked", |cx, _| ready(done("garden", json!(cx.garden_worked()))).boxed());
    let bed = bed(vec![worked], vec![scarf("worker", &["worked"], vec![])], FakeJudge::answering(allow()));
    bed.roster.put(session_of("billing", "s-1"));
    bed.roster.put(session_of("s-1", "s-2"));
    bed.roster.put(session_of("s-2", "s-3"));
    let standing = |session: &str, garden: &str| tend_sdk::Caller { garden: id(garden), ..caller(session, "worker") };

    let helper = run(bed.runtime.call(standing("s-3", "s-2"), &id("worked"), json!({})));
    let worker = run(bed.runtime.call(standing("s-4", "errands"), &id("worked"), json!({})));

    assert_eq!(helper, done("garden", json!("billing")), "a helper's helper works its planter's garden");
    assert_eq!(worker, done("garden", json!("errands")), "a worker works its own garden, whatever it picks, never Home's");
}
