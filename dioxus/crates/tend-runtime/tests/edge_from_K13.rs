//! K13's edges into D3: what the tools K13 builds (T1 hours, T8 databases, T10 tunnels, T11
//! safety-rules, T12 verdicts, T14 overseer) need of the runtime that runs them, and what S17's
//! judging rule needs of the checker D3 fills. Written from the cards alone.

#![allow(clippy::expect_used)]

use std::future::Future;
use std::pin::{Pin, pin};
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll};

use futures::executor::block_on;
use futures::{FutureExt, poll};
use serde_json::{Value, json};
use tend_repo::FakeRepo;
use tend_runtime::{Ports, RuleTable, Runtime, ToolTable};
use tend_sdk::testing::{FakeAdmit, FakeJudge, FakeLookup, FakeRoster, FakeVerbs, FakeWords, FakeWorld, fixture};
use tend_sdk::wire::Control;
use tend_sdk::{
    Answer, Caller, CheckId, Done, EventKind, Gated, GatedCall, Hand, Judgment, MachineId, Outcome, Refusal, RefusalKind, RosterEntry, Scarf, SettingDecl,
    Settle, TOOL_DEADLINE, Tool, Toolset, Verb, Verdict, WorkState, World,
};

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

fn session(name: &str, scarf: &str, garden: &str) -> Caller {
    Caller { who: Hand::Session(id(name)), scarf: id(scarf), garden: id(garden) }
}

fn entry(name: &str, scarf: &str, garden: &str, parent: Option<&str>) -> RosterEntry {
    RosterEntry {
        id: id(name),
        callsign: format!("{name}-sign"),
        scarf: id(scarf),
        garden: id(garden),
        host: MachineId::parse("mac").expect("a machine"),
        worktree: None,
        state: WorkState::Idle,
        parent: parent.map(id),
    }
}

fn done(field: &str, value: impl Into<Value>) -> Answer {
    Answer::Done(Done::new(field, value))
}

fn allow() -> FakeJudge {
    FakeJudge::answering(Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Tend, words: None })
}

struct Bench {
    w: FakeWorld,
    admit: Arc<FakeAdmit>,
    judge: Arc<FakeJudge>,
    roster: FakeRoster,
    verbs: Arc<FakeVerbs>,
    rt: Runtime,
}

fn bench(toolsets: Vec<Toolset>, scarves: Vec<Scarf>, judging: Option<&str>, judge: FakeJudge, roster: Vec<RosterEntry>) -> Bench {
    let w = World::fake();
    let admit = Arc::new(FakeAdmit::default());
    let judge = Arc::new(judge);
    let roster = FakeRoster::new(roster);
    let verbs = Arc::new(FakeVerbs::answering(done("handed", "on")));
    let rules = RuleTable::new(scarves, judging.map(id)).expect("the table K13's scarves make");
    let ports = Ports {
        admit: admit.clone(),
        judge: judge.clone(),
        sessions: Arc::new(FakeLookup::new(roster.clone())),
        words: Arc::new(FakeWords::new(roster.clone())),
        repo: Arc::new(FakeRepo::default()),
        verbs: verbs.clone(),
    };
    let rt = Runtime::new(w.world.clone(), ToolTable::new(toolsets), rules, ports, state(&w.world));
    Bench { w, admit, judge, roster, verbs, rt }
}

/// A tool that counts its runs and answers `answer`.
fn counted(name: &str, runs: Arc<AtomicUsize>) -> Arc<dyn Tool> {
    fixture::tool(name, move |_, _| {
        runs.fetch_add(1, Ordering::SeqCst);
        async { done("ran", true) }.boxed()
    })
}

/// Lets every other future in a join take a turn.
struct YieldNow(bool);

impl Future for YieldNow {
    type Output = ();
    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        if self.0 {
            return Poll::Ready(());
        }
        self.0 = true;
        cx.waker().wake_by_ref();
        Poll::Pending
    }
}

// T8, T12, T14: a tool decides by who calls it (a lease's holder, a verdict's hand), so its `Cx`
// carries the caller as admission found it on this call, never the call's own copy (KI-4).
#[test]
fn a_tool_runs_as_the_scarf_admission_says_its_caller_wears_now() {
    let tool = fixture::tool("database", |cx, _| {
        let scarf = cx.caller().scarf.to_string();
        async move { done("scarf", scarf) }.boxed()
    });
    let b = bench(vec![fixture::toolset(vec![tool])], Vec::new(), None, allow(), Vec::new());
    b.admit.wears(session("s1", "larder", "g1"));

    let answer = block_on(b.rt.call(session("s1", "builder", "g1"), &id("database"), json!({})));

    assert_eq!(answer, done("scarf", "larder"));
    let heard = b.judge.asked();
    assert_eq!(heard.len(), 1);
    assert_eq!(heard[0].caller, session("s1", "larder", "g1"));
}

// T11: `classify` judges a call to Tend's tools by the tool and its input, so the gate hears both.
#[test]
fn the_gate_hears_the_tool_and_its_input_before_the_tool_runs() {
    let runs = Arc::new(AtomicUsize::new(0));
    let b = bench(vec![fixture::toolset(vec![counted("tunnel", runs.clone())])], Vec::new(), None, allow(), Vec::new());

    let answer = block_on(b.rt.call(session("s1", "builder", "g1"), &id("tunnel"), json!({ "port": 5173 })));

    assert_eq!(answer, done("ran", true));
    assert_eq!(runs.load(Ordering::SeqCst), 1);
    let heard = b.judge.asked();
    assert_eq!(heard.len(), 1);
    assert_eq!(heard[0].gated, Gated::Tool { tool: id("tunnel"), input: json!({ "port": 5173 }) });
}

#[test]
fn an_admission_refusal_is_the_answer_and_neither_the_gate_nor_the_tool_hears_the_call() {
    let runs = Arc::new(AtomicUsize::new(0));
    let b = bench(vec![fixture::toolset(vec![counted("safety.verdict", runs.clone())])], Vec::new(), None, allow(), Vec::new());
    let refusal = Refusal { kind: RefusalKind::Denied, why: "builder does not pick safety.verdict".to_owned() };
    b.admit.refuse(id("safety.verdict"), refusal.clone());

    let answer = block_on(b.rt.call(session("s1", "builder", "g1"), &id("safety.verdict"), json!({})));

    assert_eq!(answer, Answer::Refused(refusal));
    assert!(b.judge.asked().is_empty());
    assert_eq!(runs.load(Ordering::SeqCst), 0);
}

#[test]
fn a_refused_verdict_answers_denied_with_its_reason_and_the_tool_never_runs() {
    let runs = Arc::new(AtomicUsize::new(0));
    let judge = FakeJudge::answering(Verdict::Refuse { reason: "closing a tunnel you do not hold".to_owned(), by: Hand::Tend });
    let b = bench(vec![fixture::toolset(vec![counted("closeTunnel", runs.clone())])], Vec::new(), None, judge, Vec::new());

    let answer = block_on(b.rt.call(session("s1", "builder", "g1"), &id("closeTunnel"), json!({})));

    let Answer::Refused(refusal) = answer else { panic!("a refused verdict answered {answer:?}") };
    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert!(refusal.why.contains("closing a tunnel you do not hold"), "{}", refusal.why);
    assert_eq!(runs.load(Ordering::SeqCst), 0);
}

#[test]
fn a_call_the_gate_is_still_deciding_is_queued_and_its_tool_does_not_run() {
    let runs = Arc::new(AtomicUsize::new(0));
    let judge = FakeJudge::answering(Judgment::Pending { why: "the reviewer is still reading".to_owned() });
    let b = bench(vec![fixture::toolset(vec![counted("database", runs.clone())])], Vec::new(), None, judge, Vec::new());

    let answer = block_on(b.rt.call(session("s1", "builder", "g1"), &id("database"), json!({})));

    assert!(matches!(answer, Answer::Queued(_)), "{answer:?}");
    assert_eq!(runs.load(Ordering::SeqCst), 0);
}

#[test]
fn an_unavailable_verdict_fails_closed_and_the_tool_does_not_run() {
    let runs = Arc::new(AtomicUsize::new(0));
    let judge = FakeJudge::answering(Verdict::Unavailable { why: "no reviewer answers".to_owned() });
    let b = bench(vec![fixture::toolset(vec![counted("database", runs.clone())])], Vec::new(), None, judge, Vec::new());

    let answer = block_on(b.rt.call(session("s1", "builder", "g1"), &id("database"), json!({})));

    assert!(matches!(&answer, Answer::Refused(r) if r.kind == RefusalKind::Unreachable), "{answer:?}");
    assert_eq!(runs.load(Ordering::SeqCst), 0);
}

// T8: a pool start can wait on disk or memory; past the tool deadline the call answers, it never
// hangs the agent (KI-11).
#[test]
fn a_tool_past_its_deadline_answers_unreachable() {
    let tool = fixture::tool("database", |_, _| futures::future::pending().boxed());
    let b = bench(vec![fixture::toolset(vec![tool])], Vec::new(), None, allow(), Vec::new());

    let answer = block_on(async {
        let database = id("database");
        let call = b.rt.call(session("s1", "builder", "g1"), &database, json!({}));
        let clock = async {
            while b.w.clock.sleeping() == 0 {
                YieldNow(false).await;
            }
            b.w.clock.advance(TOOL_DEADLINE);
        };
        futures::join!(call, clock).0
    });

    assert!(matches!(&answer, Answer::Refused(r) if r.kind == RefusalKind::Unreachable), "{answer:?}");
}

#[test]
fn a_tool_that_panics_ends_only_its_own_call() {
    let panics = fixture::tool("pool.reclaim", |_, _| async { panic!("a wrong setting type") }.boxed());
    let runs = Arc::new(AtomicUsize::new(0));
    let b = bench(vec![fixture::toolset(vec![panics, counted("pool.status", runs.clone())])], Vec::new(), None, allow(), Vec::new());

    let panicked = block_on(b.rt.call(session("s1", "larder", "g1"), &id("pool.reclaim"), json!({})));
    let next = block_on(b.rt.call(session("s1", "larder", "g1"), &id("pool.status"), json!({})));

    assert!(matches!(&panicked, Answer::Refused(r) if r.kind == RefusalKind::Unreachable), "{panicked:?}");
    assert_eq!(next, done("ran", true));
}

struct Dropped(Arc<AtomicBool>);

impl Drop for Dropped {
    fn drop(&mut self) {
        self.0.store(true, Ordering::SeqCst);
    }
}

// T8, T10: a lease or tunnel request the agent gives up on must not keep running behind it (KI-7).
#[test]
fn a_dropped_call_drops_its_tool_where_it_waits() {
    let dropped = Arc::new(AtomicBool::new(false));
    let flag = dropped.clone();
    let tool = fixture::tool("tunnel", move |_, _| {
        let guard = Dropped(flag.clone());
        async move {
            futures::future::pending::<()>().await;
            drop(guard);
            done("ran", true)
        }
        .boxed()
    });
    let b = bench(vec![fixture::toolset(vec![tool])], Vec::new(), None, allow(), Vec::new());

    block_on(async {
        let tunnel = id("tunnel");
        let mut call = pin!(b.rt.call(session("s1", "builder", "g1"), &tunnel, json!({})));
        assert!(poll!(call.as_mut()).is_pending());
        assert!(!dropped.load(Ordering::SeqCst), "the tool is waiting");
    });

    assert!(dropped.load(Ordering::SeqCst), "the tool's future went with the call");
}

// T8: `pool.status`, `database` and `releaseDatabase` share the pool's state through the
// toolset's store; T10's tunnels never see it (KI-B).
#[test]
fn the_tools_of_one_toolset_share_a_store_no_other_toolset_reaches() {
    let lease = fixture::tool("database", |cx, _| {
        let put = cx.store().put("lease", json!("l1"));
        async move { done("stored", put.is_ok()) }.boxed()
    });
    let status = fixture::tool("pool.status", |cx, _| {
        let lease = cx.store().get("lease").unwrap_or(Value::Null);
        async move { done("lease", lease) }.boxed()
    });
    let tunnels = fixture::tool("tunnels.list", |cx, _| {
        let lease = cx.store().get("lease").unwrap_or(Value::Null);
        async move { done("lease", lease) }.boxed()
    });
    let b = bench(vec![fixture::toolset(vec![lease, status]), fixture::toolset(vec![tunnels])], Vec::new(), None, allow(), Vec::new());
    let caller = session("s1", "larder", "g1");

    assert_eq!(block_on(b.rt.call(caller.clone(), &id("database"), json!({}))), done("stored", true));
    assert_eq!(block_on(b.rt.call(caller.clone(), &id("pool.status"), json!({}))), done("lease", "l1"));
    assert_eq!(block_on(b.rt.call(caller, &id("tunnels.list"), json!({}))), done("lease", Value::Null));
}

// T1: `hours.now` reads the week from its toolset's declared setting and the time from the world
// the runtime was given.
#[test]
fn a_tool_reads_its_toolsets_declared_setting_and_the_runtimes_clock() {
    let now = fixture::tool("hours.now", |cx, _| {
        let week: String = cx.setting(&id("hours.week")).expect("the declared default reads");
        let at = cx.world().clock.wall().to_string();
        async move { Answer::Done(Done::new("week", week).with("at", at)) }.boxed()
    });
    let week = SettingDecl { id: id("hours.week"), label: "Working hours".to_owned(), default: json!("mon-fri 09:00-18:00"), control: Control::Text };
    let hours = Toolset { id: id("hours"), tools: vec![now], settings: vec![week], secrets: Vec::new() };
    let b = bench(vec![hours], Vec::new(), None, allow(), Vec::new());

    let answer = block_on(b.rt.call(session("s1", "lander", "g1"), &id("hours.now"), json!({})));

    assert_eq!(answer, Answer::Done(Done::new("week", "mon-fri 09:00-18:00").with("at", FakeWorld::START.to_string())));
}

// T8 (`releaseDatabase` for the holder's supervisor) and T14 read the session tree through
// `Cx::roster`: every garden's sessions as they stand on this call (C5, bc6dd9132).
#[test]
fn a_tools_roster_is_every_gardens_sessions_as_they_stand_on_each_call() {
    let tool = fixture::tool("releaseDatabase", |cx, _| {
        let tree: Vec<String> = cx.roster().entries.iter().map(|e| format!("{}<{}", e.id, e.parent.as_ref().map_or("", |p| p.as_str()))).collect();
        async move { done("tree", tree) }.boxed()
    });
    let roster = vec![entry("s1", "builder", "g1", None), entry("s2", "builder", "g1", Some("s1")), entry("s3", "builder", "g2", None)];
    let b = bench(vec![fixture::toolset(vec![tool])], Vec::new(), None, allow(), roster);
    let caller = session("s1", "builder", "g1");

    assert_eq!(block_on(b.rt.call(caller.clone(), &id("releaseDatabase"), json!({}))), done("tree", json!(["s1<", "s2<s1", "s3<"])));
    b.roster.put(entry("s4", "larder", "g1", Some("s2")));
    assert_eq!(block_on(b.rt.call(caller, &id("releaseDatabase"), json!({}))), done("tree", json!(["s1<", "s2<s1", "s3<", "s4<s2"])));
}

// T8 mails a lease's holder and T14 the sessions it oversees through `Cx::mail`: D3 hands the mail
// to D26 with the caller as admission found it on this call (KI-4), and the tool gets D26's answer.
#[test]
fn a_tools_mail_goes_on_with_the_caller_admission_found_and_answers_as_the_mail_owner_does() {
    let tool = fixture::tool("releaseDatabase", |cx, _| async move { cx.mail(id("s2"), "lease l1 is released".to_owned()).await }.boxed());
    let b = bench(vec![fixture::toolset(vec![tool])], Vec::new(), None, allow(), Vec::new());
    b.admit.wears(session("s1", "larder", "g1"));

    let answer = block_on(b.rt.call(session("s1", "builder", "g1"), &id("releaseDatabase"), json!({})));

    assert_eq!(answer, done("handed", "on"));
    assert_eq!(b.verbs.asked(), vec![(session("s1", "larder", "g1"), Verb::Mail { to: id("s2"), body: "lease l1 is released".to_owned() })]);
}

fn gated(check: &str) -> GatedCall {
    GatedCall {
        check: id(check),
        caller: session("s1", "builder", "g1"),
        gated: Gated::Command { line: "git reset --hard".to_owned(), cwd: "/work/s1".into() },
        at: FakeWorld::START,
    }
}

type Heard = Arc<Mutex<Vec<GatedCall>>>;

/// S17's `check`: hears the gated call and leaves the verdict to a reviewer.
fn safety_gate(heard: Heard) -> Scarf {
    let check = fixture::rule("check", &[EventKind::Judge], move |_, event| {
        if let tend_sdk::Event::Judge(call) = event {
            heard.lock().expect("heard").push(call);
        }
        async { Outcome::Settled }.boxed()
    });
    let mut scarf = fixture::scarf("safety-gate", &["safety.classify", "safety.verdict", "hours.now"], vec![check]);
    scarf.code_only = true;
    scarf
}

/// T12's `safety.verdict`: settles a check with the calling reviewer's verdict.
fn verdict_tool() -> Arc<dyn Tool> {
    fixture::tool("safety.verdict", |cx, input| {
        async move {
            let check: CheckId = id(input["check"].as_str().unwrap_or("none"));
            let verdict = match input["allow"].as_bool() {
                Some(true) => Settle::Allow { reason: input["reason"].as_str().unwrap_or("").to_owned(), words: None },
                _ => Settle::Refuse { reason: input["reason"].as_str().unwrap_or("").to_owned() },
            };
            cx.verdict(&check, verdict).await
        }
        .boxed()
    })
}

// S17 hands a check to its reviewer; T12's `safety.verdict`, called by that reviewer, settles it
// in the reviewer's hand, since a settle names no hand.
#[test]
fn a_reviewers_verdict_tool_settles_the_check_the_judging_rule_heard_in_the_reviewers_hand() {
    let heard = Heard::default();
    let b = bench(
        vec![fixture::toolset(vec![verdict_tool()])],
        vec![safety_gate(heard.clone()), fixture::scarf("safety-reviewer", &["safety.verdict"], Vec::new())],
        Some("safety-gate"),
        allow(),
        Vec::new(),
    );
    let checker = b.rt.checker();
    let reviewer = session("r1", "safety-reviewer", "g1");

    let verdict = block_on(async {
        let mut check = pin!(checker.check(gated("chk-1")));
        assert!(poll!(check.as_mut()).is_pending(), "the check waits for its reviewer");
        assert_eq!(*heard.lock().expect("heard"), vec![gated("chk-1")]);
        let settled = b.rt.call(reviewer.clone(), &id("safety.verdict"), json!({ "check": "chk-1", "allow": true, "reason": "fits the work" })).await;
        assert!(matches!(settled, Answer::Done(_)), "{settled:?}");
        check.await
    });

    assert_eq!(verdict, Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Session(id("r1")), words: None });
}

#[test]
fn a_check_settled_once_is_gone_and_an_unknown_one_names_no_other_check() {
    let heard = Heard::default();
    let b = bench(
        vec![fixture::toolset(vec![verdict_tool()])],
        vec![safety_gate(heard), fixture::scarf("safety-reviewer", &["safety.verdict"], Vec::new())],
        Some("safety-gate"),
        allow(),
        Vec::new(),
    );
    let checker = b.rt.checker();
    let reviewer = session("r1", "safety-reviewer", "g1");

    block_on(async {
        let mut waiting = pin!(checker.check(gated("chk-2")));
        assert!(poll!(waiting.as_mut()).is_pending());
        let mut check = pin!(checker.check(gated("chk-1")));
        assert!(poll!(check.as_mut()).is_pending());
        let first = b.rt.call(reviewer.clone(), &id("safety.verdict"), json!({ "check": "chk-1", "allow": false, "reason": "no" })).await;
        assert!(matches!(first, Answer::Done(_)), "{first:?}");
        check.await;
        let again = b.rt.call(reviewer.clone(), &id("safety.verdict"), json!({ "check": "chk-1", "allow": true, "reason": "fits the work" })).await;
        assert!(matches!(&again, Answer::Refused(r) if r.kind == RefusalKind::Gone), "{again:?}");
        let unknown = b.rt.call(reviewer, &id("safety.verdict"), json!({ "check": "chk-9", "allow": true })).await;
        assert!(matches!(&unknown, Answer::Refused(r) if r.kind == RefusalKind::Unknown { closest: Vec::new() }), "{unknown:?}");
    });
}

// S17's code-only answers (`denyAbsolute`, off hours) settle the check from the rule itself.
#[test]
fn the_judging_rules_own_verdict_answers_the_check() {
    let check = fixture::rule("check", &[EventKind::Judge], |cx, event| {
        async move {
            let tend_sdk::Event::Judge(call) = event else { return Outcome::Settled };
            cx.verdict(&call.check, Settle::Refuse { reason: "denyAbsolute: git reset --hard".to_owned() }).await.into()
        }
        .boxed()
    });
    let b = bench(Vec::new(), vec![fixture::scarf("safety-gate", &["safety.verdict"], vec![check])], Some("safety-gate"), allow(), Vec::new());

    let verdict = block_on(b.rt.checker().check(gated("chk-1")));

    assert!(matches!(&verdict, Verdict::Refuse { reason, .. } if reason == "denyAbsolute: git reset --hard"), "{verdict:?}");
}

// S17's outage-once note needs the gate to hear an outage as `Unavailable`, never as a pass.
#[test]
fn a_judging_rule_that_fails_leaves_the_check_unavailable() {
    let check = fixture::rule("check", &[EventKind::Judge], |_, _| {
        async { Outcome::Failed(Refusal { kind: RefusalKind::Unreachable, why: "the rules file is unreadable".to_owned() }) }.boxed()
    });
    let b = bench(Vec::new(), vec![fixture::scarf("safety-gate", &["safety.verdict"], vec![check])], Some("safety-gate"), allow(), Vec::new());

    let verdict = block_on(b.rt.checker().check(gated("chk-1")));

    assert!(matches!(verdict, Verdict::Unavailable { .. }), "{verdict:?}");
}

#[test]
fn with_no_judging_scarf_every_check_is_unavailable() {
    let b = bench(Vec::new(), Vec::new(), None, allow(), Vec::new());

    let verdict = block_on(b.rt.checker().check(gated("chk-1")));

    assert!(matches!(verdict, Verdict::Unavailable { .. }), "{verdict:?}");
}
