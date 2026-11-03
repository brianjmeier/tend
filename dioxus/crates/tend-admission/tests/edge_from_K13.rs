//! K13's edge from T12 (verdicts) through D3 into D19: a verdict is admitted only from a caller
//! whose scarf picks T12, as the roster has it on this call. Written from the cards alone.

#![allow(clippy::expect_used)]

use std::str::FromStr;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use futures::FutureExt;
use futures::executor::block_on;
use serde_json::json;
use tend_admission::Admission;
use tend_repo::FakeRepo;
use tend_runtime::{Ports, RuleTable, Runtime, ToolTable};
use tend_sdk::testing::{FakeJudge, FakeLookup, FakeRoster, FakeVerbs, FakeWords, Garden, fixture};
use tend_sdk::{Answer, Caller, Done, Hand, MachineId, RefusalKind, RosterEntry, Toolset, Verdict, WorkState, World};

/// A state writer of its own, on the fake files, for a runtime that keeps nothing across a daemon.
fn state(w: &tend_sdk::World) -> Arc<tend_state::Writer> {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let dir = format!("/state-{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    Arc::new(futures::executor::block_on(tend_state::Writer::open(std::path::Path::new(&dir), w)).expect("the state folder opens").0)
}

fn id<T: FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().expect("a test id")
}

fn entry(name: &str, scarf: &str) -> RosterEntry {
    RosterEntry {
        id: id(name),
        callsign: format!("{name}-sign"),
        scarf: id(scarf),
        garden: id("g1"),
        host: MachineId::parse("mac").expect("a machine"),
        worktree: None,
        state: WorkState::Idle,
        parent: None,
    }
}

fn verdicts(runs: Arc<AtomicUsize>) -> Toolset {
    fixture::toolset(vec![fixture::tool("safety.verdict", move |_, _| {
        runs.fetch_add(1, Ordering::SeqCst);
        async { Answer::Done(Done::new("settled", "chk-1")) }.boxed()
    })])
}

// D19 Must keep, on the real runtime: a worker's `safety.verdict` is refused before the gate hears
// it; the session's own Safety reviewer is admitted; a session that takes the reviewer scarf off is
// refused on its next call, whatever scarf its call still carries (KI-4).
#[test]
fn a_verdict_is_admitted_only_from_a_session_whose_scarf_picks_the_verdict_tools_now() {
    let runs = Arc::new(AtomicUsize::new(0));
    let scarves = vec![fixture::scarf("safety-reviewer", &["safety.verdict"], Vec::new()), fixture::scarf("builder", &["push"], Vec::new())];
    let book = Arc::new(Garden::new(vec![verdicts(runs.clone())], scarves.clone()));
    let roster = FakeRoster::new(vec![entry("w1", "builder"), entry("r1", "safety-reviewer")]);
    let judge = Arc::new(FakeJudge::answering(Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Tend, words: None }));
    let ports = Ports {
        admit: Arc::new(Admission::new(roster.watch(), book)),
        judge: judge.clone(),
        sessions: Arc::new(FakeLookup::new(roster.clone())),
        words: Arc::new(FakeWords::new(roster.clone())),
        repo: Arc::new(FakeRepo::default()),
        verbs: Arc::new(FakeVerbs::answering(Answer::Done(Done::new("handed", "on")))),
    };
    let w = World::fake();
    let rt =
        Runtime::new(w.world.clone(), ToolTable::new(vec![verdicts(runs.clone())]), RuleTable::new(scarves, None).expect("a table"), ports, state(&w.world));
    let as_reviewer = |who: &str| Caller { who: Hand::Session(id(who)), scarf: id("safety-reviewer"), garden: id("g1") };

    let worker = block_on(rt.call(as_reviewer("w1"), &id("safety.verdict"), json!({ "check": "chk-1" })));
    assert!(matches!(&worker, Answer::Refused(r) if r.kind == RefusalKind::Denied), "{worker:?}");
    assert!(judge.asked().is_empty(), "the gate never heard the worker's verdict");
    assert_eq!(runs.load(Ordering::SeqCst), 0);

    let reviewer = block_on(rt.call(as_reviewer("r1"), &id("safety.verdict"), json!({ "check": "chk-1" })));
    assert!(matches!(reviewer, Answer::Done(_)), "{reviewer:?}");
    assert_eq!(runs.load(Ordering::SeqCst), 1);

    roster.put(entry("r1", "builder"));
    let changed = block_on(rt.call(as_reviewer("r1"), &id("safety.verdict"), json!({ "check": "chk-1" })));
    assert!(matches!(&changed, Answer::Refused(r) if r.kind == RefusalKind::Denied), "{changed:?}");
    assert_eq!(runs.load(Ordering::SeqCst), 1);
}
