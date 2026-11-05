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
use tend_sdk::{Answer, BoxFuture, Caller, Cx, GardenId, Hand, MachineId, MadeBy, MonitorId, RosterEntry, Schema, SessionId, Tool, ToolId, WorkState};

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

// traces: D3 keep "a monitor's repeat check reaches the gate marked as the monitor's"
#[test]
fn a_monitors_repeat_check_reaches_the_gate_marked_as_the_monitors_and_a_call_as_its_callers() {
    let (tool, _) = counted("count");
    let bed = bed(vec![tool], vec![scarf("worker", &["count"], vec![])], FakeJudge::answering(allow()));
    let monitor: MonitorId = id("watch-ci");

    run(bed.runtime.call(caller("s-1", "worker"), &id("count"), json!({})));
    run(bed.runtime.check(caller("s-1", "worker"), &monitor, &id("count"), json!({})));

    let made_by: Vec<MadeBy> = bed.judge.asked().into_iter().map(|call| call.made_by).collect();
    assert_eq!(made_by, vec![MadeBy::Caller, MadeBy::Monitor(monitor)]);
}
