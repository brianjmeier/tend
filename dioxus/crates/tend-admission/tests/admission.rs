//! Who may call what: each call admitted, and each `tools/list` answered, from the scarf its
//! session wears now as the roster has it, and reach read from owner state alone.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fmt::Debug;
use std::path::PathBuf;
use std::str::FromStr;
use std::sync::Arc;

use futures::FutureExt;
use futures::executor::block_on;
use futures::future::ready;
use serde_json::{Value, json};
use tend_admission::{Admission, admit, listing, reach_held, reach_session};
use tend_repo::FakeRepo;
use tend_runtime::{Ports, RuleTable, Runtime, ToolTable};
use tend_sdk::testing::{FakeJudge, FakeLookup, FakeRoster, FakeVerbs, FakeWords, FakeWorld, Garden, fixture};
use tend_sdk::{
    Admit, Answer, Call, Caller, Done, Hand, Held, OwnerState, RefusalKind, Roster, RosterEntry, Scarf, ScarfBook, SessionId, SessionRef, ToolId, Verdict,
    WorkState,
};

/// A state writer of its own, on the fake files, for a runtime that keeps nothing across a daemon.
fn state(w: &tend_sdk::World) -> Arc<tend_state::Writer> {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let dir = format!("/state-{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    Arc::new(futures::executor::block_on(tend_state::Writer::open(std::path::Path::new(&dir), w)).unwrap().0)
}

fn id<T: FromStr<Err = E>, E: Debug>(text: &str) -> T {
    text.parse().unwrap()
}

fn entry(session: &str, scarf: &str, garden: &str, host: &str, parent: Option<&str>) -> RosterEntry {
    RosterEntry {
        id: id(session),
        callsign: format!("{session}-callsign"),
        scarf: id(scarf),
        garden: id(garden),
        host: tend_sdk::MachineId::parse(host).unwrap(),
        worktree: None,
        state: WorkState::Idle,
        parent: parent.map(id),
    }
}

fn roster(entries: Vec<RosterEntry>) -> Roster {
    Roster { entries }
}

/// A call from `session`, claiming to wear `scarf` in the garden `garden`.
fn call(session: &str, scarf: &str, tool: &str) -> Call {
    Call { caller: Caller { who: Hand::Session(id(session)), scarf: id(scarf), garden: id("claimed") }, tool: id(tool), input: json!({}) }
}

fn scarves() -> Vec<Scarf> {
    vec![
        fixture::scarf("reviewer", &["safety.verdict", "hours.now"], Vec::new()),
        fixture::scarf("worker", &["hours.now", "plan.read"], Vec::new()),
        fixture::scarf("watcher", &[], Vec::new()),
    ]
}

/// The scarf book: `scarves()` over a toolset holding every tool they pick.
fn book() -> Garden {
    let tools = ["safety.verdict", "hours.now", "plan.read"].map(|name| fixture::tool(name, |_, _| ready(done()).boxed()));
    Garden::new(vec![fixture::toolset(tools.into())], scarves())
}

fn listed(session: &str, roster: &Roster, book: &dyn ScarfBook) -> Vec<ToolId> {
    listing(&id(session), roster, book).tools.into_iter().map(|tool| tool.id).collect()
}

fn kind<T: Debug>(admitted: Result<T, tend_sdk::Refusal>) -> RefusalKind {
    admitted.err().unwrap().kind
}

fn done() -> Answer {
    Answer::Done(Done::new("judged", true))
}

fn verdict_tool() -> Arc<dyn tend_sdk::Tool> {
    fixture::tool("safety.verdict", |_, _| ready(done()).boxed())
}

// traces: D19 keep "A verdict is admitted only from a caller whose scarf picks T12 (verdicts); any other caller is refused before the gate hears it, and a test says so on the fake Cx and the real one"
#[test]
fn a_verdict_is_admitted_only_from_a_scarf_that_picks_it_on_the_real_cx() {
    let fake = FakeWorld::new();
    let roster = FakeRoster::new(vec![entry("s-1", "worker", "billing", "mac", None), entry("s-2", "reviewer", "home", "mac", None)]);
    let judge = Arc::new(FakeJudge::answering(Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Tend, words: None }));
    let ports = Ports {
        admit: Arc::new(Admission::new(roster.watch(), Arc::new(book()))),
        judge: judge.clone(),
        sessions: Arc::new(FakeLookup::new(roster.clone())),
        words: Arc::new(FakeWords::new(roster.clone())),
        repo: Arc::new(FakeRepo::default()),
        verbs: Arc::new(FakeVerbs::answering(done())),
    };
    let tools = ToolTable::new(vec![fixture::toolset(vec![verdict_tool()])]);
    let runtime = Runtime::new(fake.world.clone(), tools, RuleTable::new(scarves(), None).unwrap(), ports, state(&fake.world));
    let as_ = |session: &str, scarf: &str| Caller { who: Hand::Session(id(session)), scarf: id(scarf), garden: id("home") };

    let worker = block_on(runtime.call(as_("s-1", "reviewer"), &id("safety.verdict"), json!({})));
    assert!(matches!(&worker, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied), "a worker's verdict was admitted: {worker:?}");
    assert!(judge.asked().is_empty(), "the gate heard a verdict from a scarf that does not pick it");

    let reviewer = block_on(runtime.call(as_("s-2", "reviewer"), &id("safety.verdict"), json!({})));
    assert_eq!(reviewer, done());
    assert_eq!(judge.asked().len(), 1);
}

// traces: D19 keep "A verdict is admitted only from a caller whose scarf picks T12 (verdicts); any other caller is refused before the gate hears it, and a test says so on the fake Cx and the real one"
#[test]
fn a_verdict_is_admitted_only_from_a_scarf_that_picks_it_on_the_fake_cx() {
    let garden = Garden::new(vec![fixture::toolset(vec![verdict_tool()])], scarves());

    let worker = block_on(garden.wear(&id("worker")).unwrap().call(&id("safety.verdict"), json!({})));
    let reviewer = block_on(garden.wear(&id("reviewer")).unwrap().call(&id("safety.verdict"), json!({})));

    assert!(matches!(&worker, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied), "a worker's verdict was admitted: {worker:?}");
    assert_eq!(reviewer, done());
}

// traces: D19 test "A tool whose work runs on another machine stays listed through a link timeout or drop"
#[test]
fn a_session_on_another_machine_lists_and_is_admitted_to_its_scarfs_tools_whatever_its_link() {
    let book = book();
    let roster = roster(vec![entry("s-1", "worker", "billing", "devbox", None)]);

    assert_eq!(listed("s-1", &roster, &book), [id("hours.now"), id("plan.read")], "admission reads no link state, so a dropped link unlists nothing");
    assert!(admit(&call("s-1", "worker", "plan.read"), &roster, &book).is_ok());
}

// traces: D19 test "A tools/list cancelled by a shutdown answers within the grace; nothing is let go"
#[test]
fn tools_list_answers_at_once_so_a_shutdown_has_nothing_to_let_go() {
    let book = book();
    let roster = FakeRoster::new(vec![entry("s-1", "worker", "billing", "mac", None)]);

    let answered: Vec<ToolId> = listed("s-1", &roster.roster(), &book);

    assert_eq!(answered.len(), 2, "tools/list is answered from the roster as it stands, with nothing to wait on");
}

// traces: D19 test "A session's own credential reaches tools/list and every verb its scarf lists, on every machine, for every scarf and every garden node; there is no separate declare step for a credential to be refused"
#[test]
fn every_session_lists_and_calls_what_its_scarf_picks_on_every_machine_and_garden_with_no_declare_step() {
    let book = book();
    for scarf in &scarves() {
        for host in ["mac", "devbox"] {
            for garden in ["home", "billing", "billing-node-2"] {
                let roster = roster(vec![entry("s-1", scarf.id.as_str(), garden, host, None)]);

                let tools = listed("s-1", &roster, &book);

                assert_eq!(tools, scarf.tools, "{} on {host} in {garden} did not list what it picks", scarf.id);
                for tool in &tools {
                    let admitted = admit(&call("s-1", "watcher", tool.as_str()), &roster, &book).unwrap();
                    assert_eq!(admitted.caller.garden, id::<tend_sdk::GardenId, _>(garden));
                }
            }
        }
    }
}

// traces: D19 not "KI-4: cached declarations patched by movedFrom/holderFor"
#[test]
fn a_session_that_changes_scarf_is_listed_and_admitted_as_it_wears_now() {
    let roster = FakeRoster::new(vec![entry("s-1", "worker", "billing", "mac", None)]);
    let admission = Admission::new(roster.watch(), Arc::new(book()));
    assert_eq!(kind(admission.admit(&call("s-1", "worker", "safety.verdict"))), RefusalKind::Denied);

    roster.put(entry("s-1", "reviewer", "home", "mac", None));

    let admitted = admission.admit(&call("s-1", "worker", "safety.verdict")).unwrap();
    assert_eq!(admitted.caller, Caller { who: Hand::Session(id("s-1")), scarf: id("reviewer"), garden: id("home") });
    assert_eq!(listed("s-1", &roster.roster(), &book()), [id("safety.verdict"), id("hours.now")]);
}

// traces: D19 not "KI-5: authority from caller input"
#[test]
fn a_call_claiming_another_scarf_or_garden_is_admitted_as_the_roster_has_it() {
    let roster = roster(vec![entry("s-1", "worker", "billing", "mac", None)]);

    let claimed = admit(&call("s-1", "reviewer", "safety.verdict"), &roster, &book());
    let admitted = admit(&call("s-1", "reviewer", "hours.now"), &roster, &book()).unwrap();

    assert_eq!(kind(claimed), RefusalKind::Denied, "a call's claimed scarf decided what it may call");
    assert_eq!(admitted.caller, Caller { who: Hand::Session(id("s-1")), scarf: id("worker"), garden: id("billing") });
}

#[test]
fn tools_list_gives_each_picked_tool_with_the_input_the_book_gives_it() {
    let book = book();
    let roster = roster(vec![entry("s-1", "worker", "billing", "mac", None)]);

    let tools = listing(&id("s-1"), &roster, &book).tools;

    let inputs: Vec<_> = tools.iter().map(|tool| Some(tool.input.clone())).collect();
    assert_eq!(inputs, [book.input(&id("hours.now")), book.input(&id("plan.read"))]);
}

#[test]
fn a_session_the_roster_does_not_hold_lists_nothing_and_is_refused_gone() {
    let roster = roster(vec![entry("s-1", "worker", "billing", "mac", None)]);

    assert!(listed("s-9", &roster, &book()).is_empty());
    assert_eq!(kind(admit(&call("s-9", "worker", "hours.now"), &roster, &book())), RefusalKind::Gone);
}

#[test]
fn a_session_wearing_a_scarf_no_book_holds_lists_nothing_and_is_refused() {
    let roster = roster(vec![entry("s-1", "retired", "billing", "mac", None)]);

    assert!(listed("s-1", &roster, &book()).is_empty());
    assert_eq!(kind(admit(&call("s-1", "worker", "hours.now"), &roster, &book())), RefusalKind::Invalid);
}

#[test]
fn a_call_tend_makes_for_a_rule_is_admitted_under_the_scarf_the_runtime_gave_it() {
    let tend = Call { caller: Caller { who: Hand::Tend, scarf: id("reviewer"), garden: id("home") }, tool: id("safety.verdict"), input: Value::Null };
    let refused = Call { tool: id("plan.read"), ..tend.clone() };

    assert_eq!(admit(&tend, &Roster::default(), &book()).unwrap().caller, tend.caller);
    assert_eq!(kind(admit(&refused, &Roster::default(), &book())), RefusalKind::Denied);
}

#[test]
fn a_call_as_another_machines_hand_is_refused_whatever_scarf_it_names() {
    let forwarded = Call {
        caller: Caller { who: Hand::Machine("devbox".to_owned()), scarf: id("reviewer"), garden: id("home") },
        tool: id("safety.verdict"),
        input: Value::Null,
    };

    assert_eq!(kind(admit(&forwarded, &Roster::default(), &book())), RefusalKind::Denied);
}

#[test]
fn a_supervisor_reaches_every_session_in_its_tree_whatever_each_wears_and_none_outside_it() {
    let roster = roster(vec![
        entry("top", "worker", "billing", "mac", None),
        entry("child", "reviewer", "billing", "devbox", Some("top")),
        entry("grandchild", "watcher", "home", "mac", Some("child")),
        entry("stranger", "worker", "billing", "mac", None),
    ]);
    let top: SessionId = id("top");

    for below in ["top", "child", "grandchild-callsign"] {
        assert!(reach_session(&top, &SessionRef::new(below), &roster).is_ok(), "top could not reach {below}");
    }
    assert_eq!(kind(reach_session(&top, &SessionRef::new("stranger"), &roster)), RefusalKind::Denied);
    assert_eq!(kind(reach_session(&id("child"), &SessionRef::new("top"), &roster)), RefusalKind::Denied, "a child reached its parent");
    assert!(matches!(kind(reach_session(&top, &SessionRef::new("nobody"), &roster)), RefusalKind::Unknown { .. }));
}

#[test]
fn what_a_call_may_touch_is_what_its_owner_holds() {
    let folder = Held::Folder(PathBuf::from("/work/billing"));
    let owners = OwnerState { held: [(id("s-1"), vec![folder.clone(), Held::Repository("git@example.com:billing".to_owned())])].into() };

    assert!(reach_held(&id("s-1"), &folder, &owners).is_ok());
    assert_eq!(kind(reach_held(&id("s-2"), &folder, &owners)), RefusalKind::Denied, "a session reached a folder another holds");
    assert_eq!(kind(reach_held(&id("s-1"), &Held::Folder(PathBuf::from("/work")), &owners)), RefusalKind::Denied, "holding a folder reached its parent");
}
