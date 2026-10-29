//! What a tool or rule reads through the real `Cx`: declared settings and secrets, and its store.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::*;
use futures::FutureExt;
use futures::future::ready;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeJudge, fixture};
use tend_sdk::{Control, Event, EventKind, Outcome, Scarf, SecretDecl, SettingDecl, Toolset};

fn setting(name: &str, default: Value) -> SettingDecl {
    SettingDecl { id: id(name), label: name.to_owned(), default, control: Control::Toggle }
}

#[test]
fn a_tool_and_a_rule_read_the_defaults_their_toolset_and_scarf_declare() {
    let reads = fixture::tool("reads", |cx, _| {
        let (limit, token): (u32, Option<String>) = (cx.setting(&id("limit")), cx.setting(&id("token")));
        ready(done("read", json!([limit, token]))).boxed()
    });
    let toolset =
        Toolset { tools: vec![reads], settings: vec![setting("limit", json!(3))], secrets: vec![SecretDecl { id: id("token"), label: "token".to_owned() }] };
    let notes = fixture::rule("notes", &[EventKind::Started], |cx, _| {
        let quiet: bool = cx.setting(&id("quiet"));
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
