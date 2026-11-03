//! The SDK's garden scenarios, run on the runtime's real `Cx` as `Garden` runs them on the fake.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use common::*;
use futures::FutureExt;
use serde_json::json;
use tend_repo::FakeRepo;
use tend_runtime::{RuleTable, Runtime, ToolTable};
use tend_sdk::testing::contract::{self, Bench};
use tend_sdk::testing::{FakeJudge, FakeRoster, FakeVerbs, FakeWords, FakeWorld};
use tend_sdk::{Admit, Admitted, BoxFuture, Call, Cx, Event, Outcome, Refusal, RefusalKind, RuleId, Scarf, ScarfId, Toolset};

/// A state writer of its own, on the fake files, for a runtime that keeps nothing across a daemon.
fn state(w: &tend_sdk::World) -> Arc<tend_state::Writer> {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let dir = format!("/state-{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    let w = w.clone();
    // The contract's scenarios build their runtime inside their own executor.
    let opened = std::thread::spawn(move || futures::executor::block_on(tend_state::Writer::open(std::path::Path::new(&dir), &w)).map(|(writer, _)| writer));
    Arc::new(opened.join().unwrap().unwrap())
}

/// Admission as far as the scenarios need it: a session calls only what its scarf picks.
struct Picks(Vec<Scarf>);

impl Admit for Picks {
    fn admit(&self, call: &Call) -> Result<Admitted, Refusal> {
        match self.0.iter().any(|scarf| scarf.id == call.caller.scarf && scarf.tools.contains(&call.tool)) {
            true => Ok(Admitted { caller: call.caller.clone() }),
            false => Err(Refusal { kind: RefusalKind::Denied, why: format!("{} does not pick {}", call.caller.scarf, call.tool) }),
        }
    }
}

struct OnRuntime {
    runtime: Runtime,
    minted: AtomicU64,
}

fn runtime(toolsets: Vec<Toolset>, scarves: Vec<Scarf>) -> OnRuntime {
    let (verbs, roster) = (Arc::new(FakeVerbs::answering(done("acted", json!(true)))), FakeRoster::new(Vec::new()));
    let words = Arc::new(FakeWords::new(roster.clone()));
    let ports = ports(Arc::new(Picks(scarves.clone())), Arc::new(FakeJudge::answering(allow())), &roster, &FakeRepo::default(), verbs, words);
    let world = FakeWorld::new().world;
    let kept = state(&world);
    let runtime = Runtime::new(world, ToolTable::new(toolsets), RuleTable::new(scarves, None).unwrap(), ports, kept);
    runtime.automate(tokio::sync::watch::channel(true).1);
    OnRuntime { runtime, minted: AtomicU64::new(0) }
}

impl Bench for OnRuntime {
    fn wear(&self, scarf: &ScarfId) -> Result<Cx, Refusal> {
        let session = format!("s-{}", self.minted.fetch_add(1, Ordering::Relaxed) + 1);
        Ok(self.runtime.cx(caller(&session, scarf.as_str())))
    }

    fn emit<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Vec<(RuleId, Outcome)>> {
        self.runtime.emit(cx.caller(), event).boxed()
    }
}

// traces: D3 not "KI-3: empty success"
#[test]
fn the_runtime_passes_the_calls_contract() {
    run(contract::calls(runtime));
}

// traces: D3 not "KI-7 and KI-D: opt-in cancellation"
#[test]
fn the_runtime_passes_the_stores_contract() {
    run(contract::stores(runtime));
}

#[test]
fn the_runtime_passes_the_briefs_contract() {
    run(contract::briefs(runtime));
}

#[test]
fn the_runtime_passes_the_rules_contract() {
    run(contract::rules(runtime));
}
