//! What a tool lets go of once a session leaves the roster, and how the gate knows a monitor
//! repeated a check.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::path::PathBuf;
use std::pin::pin;
use std::sync::{Arc, Mutex};

use common::*;
use futures::FutureExt;
use futures::future::{Either, select};
use serde_json::{Value, json};
use tend_sdk::testing::{FakeJudge, fixture};
use tend_sdk::{Answer, BoxFuture, CallHash, Caller, Cx, GardenId, Hand, MachineId, MadeBy, Repeat, RosterEntry, Schema, SessionId, Tool, ToolId, WorkState};

/// A tool that keeps each session it was told ended, with the hand it was told in.
struct Lets {
    went: Arc<Mutex<Vec<(SessionId, Caller)>>>,
}

impl Tool for Lets {
    fn id(&self) -> ToolId {
        id("lets")
    }

    fn input(&self) -> Schema {
        Schema(json!({ "type": "object" }))
    }

    fn call<'a>(&'a self, _: &'a Cx, _: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async { done("ok", json!(true)) })
    }

    fn ended<'a>(&'a self, cx: &'a Cx, session: &'a SessionId) -> BoxFuture<'a, ()> {
        self.went.lock().unwrap().push((session.clone(), cx.caller().clone()));
        Box::pin(async {})
    }
}

fn entry(session: &str) -> RosterEntry {
    RosterEntry {
        id: id(session),
        callsign: format!("{session}-heron"),
        scarf: id("worker"),
        garden: GardenId::parse("garden").unwrap(),
        host: MachineId::parse("mac").unwrap(),
        worktree: None::<PathBuf>,
        state: WorkState::Idle,
        parent: None,
    }
}

// traces: D3 keep "a session that leaves the roster has each tool's `ended` run once, in Tend's hand standing where it stood"
#[test]
fn a_session_that_leaves_the_roster_has_each_tool_let_go_of_it_once_in_tends_hand() {
    let went = Arc::new(Mutex::new(Vec::new()));
    let lets: Arc<dyn Tool> = Arc::new(Lets { went: went.clone() });
    let bed = bed(
        vec![lets, fixture::tool("other", |_, _| async { done("ok", json!(true)) }.boxed())],
        vec![scarf("worker", &["lets"], vec![])],
        FakeJudge::answering(allow()),
    );
    bed.roster.put(entry("s-1"));
    bed.roster.put(entry("s-2"));

    let following = pin!(bed.runtime.follow_endings());
    let leaving = pin!(async {
        yield_now().await;
        bed.roster.remove(&id("s-1"));
        yield_now().await;
        bed.roster.put(entry("s-3"));
        yield_now().await;
    });
    match run(select(following, leaving)) {
        Either::Left(((), _)) => panic!("following endings stopped while the roster still changes"),
        Either::Right(((), _)) => {}
    }

    let tend = Caller { who: Hand::Tend, scarf: id("worker"), garden: id("garden") };
    assert_eq!(*went.lock().unwrap(), vec![(id("s-1"), tend)]);
}

/// A tool that changes nothing.
struct Reads;

impl Tool for Reads {
    fn id(&self) -> ToolId {
        id("reads")
    }

    fn input(&self) -> Schema {
        Schema(json!({ "type": "object" }))
    }

    fn call<'a>(&'a self, _: &'a Cx, _: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async { done("head", json!("abc")) })
    }

    fn only_reads(&self) -> bool {
        true
    }
}

/// A bed whose worker picks `reads`, which only reads, and `count`, which does more.
fn reads_and_writes() -> Bed {
    let (count, _) = counted("count");
    bed(vec![Arc::new(Reads), count], vec![scarf("worker", &["reads", "count"], vec![])], FakeJudge::answering(allow()))
}

fn repeat(tool: &str, input: &Value) -> Repeat {
    Repeat { monitor: id("watch-ci"), allowed: CallHash::of(&id(tool), input) }
}

fn made_by(bed: &Bed) -> Vec<MadeBy> {
    bed.judge.asked().into_iter().map(|call| call.made_by).collect()
}

// traces: D3 keep "a monitor's exact repeat of a read reaches the gate marked as the monitor's"
#[test]
fn a_monitors_exact_repeat_of_a_read_reaches_the_gate_marked_as_the_monitors_and_a_call_as_its_callers() {
    let bed = reads_and_writes();
    let input = json!({ "item": 7 });

    run(bed.runtime.call(caller("s-1", "worker"), &id("reads"), input.clone()));
    run(bed.runtime.check(caller("s-1", "worker"), &repeat("reads", &input), &id("reads"), input.clone()));

    assert_eq!(made_by(&bed), vec![MadeBy::Caller, MadeBy::Monitor(id("watch-ci"))]);
}

// traces: D3 keep "a monitor's exact repeat of a read reaches the gate marked as the monitor's"
#[test]
fn a_monitor_on_a_tool_that_does_more_than_read_is_judged_as_its_callers_on_every_beat() {
    let bed = reads_and_writes();
    let input = json!({});

    for _ in 0..3 {
        run(bed.runtime.check(caller("s-1", "worker"), &repeat("count", &input), &id("count"), input.clone()));
    }

    assert_eq!(made_by(&bed), vec![MadeBy::Caller; 3]);
}

// traces: D3 keep "a monitor's exact repeat of a read reaches the gate marked as the monitor's"
#[test]
fn a_repeat_whose_call_is_not_the_one_allowed_is_judged_as_its_callers() {
    let bed = reads_and_writes();
    let allowed = repeat("reads", &json!({ "item": 7 }));

    run(bed.runtime.check(caller("s-1", "worker"), &allowed, &id("reads"), json!({ "item": 8 })));
    run(bed.runtime.check(caller("s-1", "worker"), &allowed, &id("count"), json!({ "item": 7 })));

    assert_eq!(made_by(&bed), vec![MadeBy::Caller, MadeBy::Caller]);
}

#[test]
fn a_calls_hash_is_its_tool_and_input_whatever_order_the_input_names_its_fields_in() {
    let tool: ToolId = id("reads");
    let one = CallHash::of(&tool, &json!({ "a": 1, "b": { "c": [1, 2], "d": null } }));

    assert_eq!(one, CallHash::of(&tool, &json!({ "b": { "d": null, "c": [1, 2] }, "a": 1 })));
    assert_ne!(one, CallHash::of(&tool, &json!({ "a": 1, "b": { "c": [2, 1], "d": null } })));
    assert_ne!(one, CallHash::of(&id("count"), &json!({ "a": 1, "b": { "c": [1, 2], "d": null } })));
}
