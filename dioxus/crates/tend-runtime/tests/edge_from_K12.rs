//! K12's edges into D3: what K12's tools (T2, T3, T5 unblock, T6 plan, T7, T13 push) need from the
//! real `Cx` the runtime builds, written from the cards before reading D3. Tool ids are neutral.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fmt::Debug;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::executor::block_on;
use serde_json::{Value, json};
use tend_repo::{Branch, CommitId, FakeRepo, RefName, Remote, Repo};
use tend_runtime::{Ports, RuleTable, Runtime, ToolTable};
use tend_sdk::testing::{FakeAdmit, FakeJudge, FakeLookup, FakeRoster, FakeVerbs, FakeWords, FakeWorld, fixture};
use tend_sdk::{
    Answer, Brief, Caller, Condition, Control, Cx, Done, Hand, Judgment, MachineId, Push, Refusal, RefusalKind, RosterEntry, Scarf, SettingDecl, TOOL_DEADLINE,
    Tool, ToolId, Toolset, Verb, Verdict, Waits, WorkState,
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

fn session(name: &str, scarf: &str) -> Caller {
    Caller { who: Hand::Session(id(name)), scarf: id(scarf), garden: id("garden") }
}

fn entry(name: &str, scarf: &str, garden: &str, worktree: Option<&Path>) -> RosterEntry {
    RosterEntry {
        id: id(name),
        callsign: format!("{name}-sign"),
        scarf: id(scarf),
        garden: id(garden),
        host: MachineId::parse("mac").unwrap(),
        worktree: worktree.map(Path::to_path_buf),
        state: WorkState::Idle,
        parent: None,
    }
}

fn done(field: &str, value: impl Into<Value>) -> Answer {
    Answer::Done(Done::new(field, value))
}

fn kind(answer: &Answer) -> Option<&RefusalKind> {
    match answer {
        Answer::Refused(Refusal { kind, .. }) => Some(kind),
        Answer::Done(_) | Answer::Queued(_) => None,
    }
}

fn why(answer: &Answer) -> &str {
    match answer {
        Answer::Refused(Refusal { why, .. }) => why,
        Answer::Done(_) | Answer::Queued(_) => "",
    }
}

/// A tool that counts its calls and answers `answer`.
fn counted(name: &str, answer: Answer) -> (Arc<dyn Tool>, Arc<AtomicUsize>) {
    let ran = Arc::new(AtomicUsize::new(0));
    let seen = ran.clone();
    let tool = fixture::tool(name, move |_, _| {
        seen.fetch_add(1, Ordering::SeqCst);
        futures::future::ready(answer.clone()).boxed()
    });
    (tool, ran)
}

/// A tool that calls `inner` through its own `Cx` and answers what it answers, as a typed wrapper
/// (`change.merge` over `forge.pulls`) does.
fn wrapper(name: &str, inner: &str) -> Arc<dyn Tool> {
    let inner: ToolId = id(inner);
    fixture::tool(name, move |cx, input| {
        let inner = inner.clone();
        async move { cx.call(&inner, input).await }.boxed()
    })
}

struct Edge {
    fw: FakeWorld,
    roster: FakeRoster,
    admit: Arc<FakeAdmit>,
    judge: Arc<FakeJudge>,
    repo: FakeRepo,
    verbs: Arc<FakeVerbs>,
}

impl Edge {
    fn new(judge: FakeJudge) -> Edge {
        Edge {
            fw: FakeWorld::new(),
            roster: FakeRoster::new(vec![entry("s1", "builder", "garden", None)]),
            admit: Arc::new(FakeAdmit::default()),
            judge: Arc::new(judge),
            repo: FakeRepo::default(),
            verbs: Arc::new(FakeVerbs::answering(done("acted", true))),
        }
    }

    fn allowing() -> Edge {
        Edge::new(FakeJudge::answering(Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Person, words: None }))
    }

    fn runtime(&self, toolsets: Vec<Toolset>, scarves: Vec<Scarf>) -> Runtime {
        let ports = Ports {
            admit: self.admit.clone(),
            judge: self.judge.clone(),
            sessions: Arc::new(FakeLookup::new(self.roster.clone())),
            words: Arc::new(FakeWords::new(self.roster.clone())),
            repo: Arc::new(self.repo.clone()),
            verbs: self.verbs.clone(),
        };
        Runtime::new(self.fw.world.clone(), ToolTable::new(toolsets), RuleTable::new(scarves, None).unwrap(), ports, state(&self.fw.world))
    }
}

fn builder() -> Scarf {
    fixture::scarf("builder", &["push", "change.merge", "forge.pulls"], Vec::new())
}

// T3 → D3: a typed wrapper's `Cx::call` takes the same admit → judge → call path as an agent's call.

#[test]
fn a_tools_own_call_through_cx_is_admitted_and_gated_and_its_answer_comes_back() {
    let edge = Edge::allowing();
    let (pulls, ran) = counted("forge.pulls", done("pulls", 3));
    let rt = edge.runtime(vec![fixture::toolset(vec![wrapper("change.merge", "forge.pulls"), pulls])], vec![builder()]);

    let answer = block_on(rt.call(session("s1", "builder"), &id("change.merge"), json!({"change": 7})));

    assert_eq!(answer, done("pulls", 3));
    assert_eq!(ran.load(Ordering::SeqCst), 1);
    let admitted: Vec<String> = edge.admit.asked().iter().map(|call| call.tool.to_string()).collect();
    assert_eq!(admitted, ["change.merge", "forge.pulls"]);
    let gated: Vec<String> = edge.judge.asked().iter().map(|call| format!("{:?}", call.gated)).collect();
    assert_eq!(gated.len(), 2);
    assert!(gated[1].contains("forge.pulls"), "{gated:?}");
}

#[test]
fn a_tools_own_call_refused_by_admission_never_runs_and_the_refusal_comes_back_whole() {
    let edge = Edge::allowing();
    let refusal = Refusal { kind: RefusalKind::Denied, why: "builder does not pick forge.pulls".to_owned() };
    edge.admit.refuse(id("forge.pulls"), refusal.clone());
    let (pulls, ran) = counted("forge.pulls", done("pulls", 3));
    let rt = edge.runtime(vec![fixture::toolset(vec![wrapper("change.merge", "forge.pulls"), pulls])], vec![builder()]);

    let answer = block_on(rt.call(session("s1", "builder"), &id("change.merge"), json!({})));

    assert_eq!(answer, Answer::Refused(refusal));
    assert_eq!(ran.load(Ordering::SeqCst), 0);
    assert_eq!(edge.judge.asked().len(), 1, "the refused inner call never reached the gate");
}

#[test]
fn a_call_the_gate_refuses_is_denied_with_its_reason_and_the_tool_never_runs() {
    let edge = Edge::new(FakeJudge::answering(Verdict::Refuse { reason: "merges wait for Brian".to_owned(), by: Hand::Person }));
    let (merge, ran) = counted("change.merge", done("merged", true));
    let rt = edge.runtime(vec![fixture::toolset(vec![merge])], vec![builder()]);

    let answer = block_on(rt.call(session("s1", "builder"), &id("change.merge"), json!({})));

    assert_eq!(kind(&answer), Some(&RefusalKind::Denied));
    assert!(why(&answer).contains("merges wait for Brian"), "{answer:?}");
    assert_eq!(ran.load(Ordering::SeqCst), 0);
}

#[test]
fn a_call_the_gate_is_still_deciding_is_queued_and_the_tool_never_runs() {
    let edge = Edge::new(FakeJudge::answering(Judgment::Pending { why: "the safety reviewer is reading it".to_owned() }));
    let (merge, ran) = counted("change.merge", done("merged", true));
    let rt = edge.runtime(vec![fixture::toolset(vec![merge])], vec![builder()]);

    let answer = block_on(rt.call(session("s1", "builder"), &id("change.merge"), json!({})));

    assert!(matches!(answer, Answer::Queued(_)), "{answer:?}");
    assert_eq!(ran.load(Ordering::SeqCst), 0);
}

// T2, T5 → D3: what a tool answers reaches its caller unchanged; the runtime adds no meaning.

#[test]
fn a_tools_own_refusal_and_queue_reach_the_caller_unchanged() {
    let edge = Edge::allowing();
    let rested = Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "The forge's budget rests until 10:15".to_owned() });
    let parked = Answer::Queued(Condition { waits_for: "CI on #7".to_owned(), on: Waits::Authored });
    let (pulls, _) = counted("forge.pulls", rested.clone());
    let (step, _) = counted("unblock.step", parked.clone());
    let rt = edge.runtime(vec![fixture::toolset(vec![pulls]), fixture::toolset(vec![step])], vec![builder()]);

    assert_eq!(block_on(rt.call(session("s1", "builder"), &id("forge.pulls"), json!({}))), rested);
    assert_eq!(block_on(rt.call(session("s1", "builder"), &id("unblock.step"), json!({}))), parked);
}

#[test]
fn a_call_to_a_tool_no_toolset_has_is_refused_unknown_naming_the_nearest() {
    let edge = Edge::allowing();
    let (pulls, _) = counted("forge.pulls", done("pulls", 0));
    let rt = edge.runtime(vec![fixture::toolset(vec![pulls])], vec![builder()]);

    let answer = block_on(rt.call(session("s1", "builder"), &id("forge.pull"), json!({})));

    match kind(&answer) {
        Some(RefusalKind::Unknown { closest }) => assert!(closest.iter().any(|c| c == "forge.pulls"), "{closest:?}"),
        other => panic!("expected Unknown, got {other:?}"),
    }
}

// T2, T6 → D3: a toolset's store is shared by its tools across calls (one budget, one plan
// ledger) and no other toolset reaches it.

#[test]
fn the_tools_of_one_toolset_share_its_store_across_calls_and_another_toolset_never_sees_it() {
    let edge = Edge::allowing();
    let spend = fixture::tool("forge.pulls", |cx, _| {
        async move {
            match cx.store().put("budget", json!(4_990)) {
                Ok(()) => done("spent", 10),
                Err(fault) => panic!("{fault:?}"),
            }
        }
        .boxed()
    });
    let read = |name: &str| fixture::tool(name, |cx, _| async move { done("budget", cx.store().get("budget").unwrap_or(Value::Null)) }.boxed());
    let rt = edge.runtime(vec![fixture::toolset(vec![spend, read("forge.budget")]), fixture::toolset(vec![read("change.view")])], vec![builder()]);
    let me = || session("s1", "builder");

    assert_eq!(block_on(rt.call(me(), &id("forge.pulls"), json!({}))), done("spent", 10));
    assert_eq!(block_on(rt.call(me(), &id("forge.budget"), json!({}))), done("budget", 4_990));
    assert_eq!(block_on(rt.call(me(), &id("change.view"), json!({}))), done("budget", Value::Null));
}

// T5, T6 → D3: work a tool leaves behind after its call ends does nothing (KI-7).

#[test]
fn once_a_call_has_answered_its_cx_refuses_every_verb_gone_and_its_store_every_write() {
    let edge = Edge::allowing();
    let kept: Arc<Mutex<Option<Cx>>> = Arc::default();
    let keep = kept.clone();
    let claim = fixture::tool("plan.claim", move |cx, _| {
        *keep.lock().unwrap() = Some(cx.clone());
        futures::future::ready(done("held", "cell-1")).boxed()
    });
    let (pulls, ran) = counted("forge.pulls", done("pulls", 0));
    let rt = edge.runtime(vec![fixture::toolset(vec![claim, pulls])], vec![builder()]);

    assert_eq!(block_on(rt.call(session("s1", "builder"), &id("plan.claim"), json!({}))), done("held", "cell-1"));
    let late = kept.lock().unwrap().clone().unwrap();

    assert_eq!(kind(&block_on(late.call(&id("forge.pulls"), json!({})))), Some(&RefusalKind::Gone));
    assert!(late.store().put("holder", json!("s1")).is_err());
    assert_eq!(ran.load(Ordering::SeqCst), 0);
}

// Every tool call has a deadline (KI-11).

#[test]
fn a_tool_that_never_answers_is_refused_unreachable_at_the_tool_deadline() {
    let edge = Edge::allowing();
    let stuck = fixture::tool("tasks.rows", |_, _| futures::future::pending().boxed());
    let rt = edge.runtime(vec![fixture::toolset(vec![stuck])], vec![builder()]);
    let rows: ToolId = id("tasks.rows");
    let mut call = Box::pin(rt.call(session("s1", "builder"), &rows, json!({})));

    let answer = block_on(async {
        assert!(futures::poll!(&mut call).is_pending());
        edge.fw.clock.advance(TOOL_DEADLINE - Duration::from_secs(1));
        assert!(futures::poll!(&mut call).is_pending(), "answered before its deadline");
        edge.fw.clock.advance(Duration::from_secs(1));
        call.await
    });

    assert_eq!(kind(&answer), Some(&RefusalKind::Unreachable));
}

#[test]
fn cancelling_a_waiting_tool_call_answers_gone_at_once() {
    let edge = Edge::allowing();
    let stuck = fixture::tool("tasks.rows", |_, _| futures::future::pending().boxed());
    let rt = edge.runtime(vec![fixture::toolset(vec![stuck])], vec![builder()]);
    let rows: ToolId = id("tasks.rows");
    let mut call = Box::pin(rt.call(session("s1", "builder"), &rows, json!({})));

    let answer = block_on(async {
        assert!(futures::poll!(&mut call).is_pending());
        let runs = rt.runs();
        assert_eq!(runs.len(), 1, "{runs:?}");
        assert!(rt.cancel(&runs[0].0));
        call.await
    });

    assert_eq!(kind(&answer), Some(&RefusalKind::Gone));
    assert!(rt.runs().is_empty());
}

#[test]
fn a_tool_that_panics_is_refused_unreachable_and_the_next_call_still_runs() {
    let edge = Edge::allowing();
    let broken = fixture::tool("tasks.file", |_, _| async { panic!("a task with no title") }.boxed());
    let (rows, ran) = counted("tasks.rows", done("rows", 2));
    let rt = edge.runtime(vec![fixture::toolset(vec![broken, rows])], vec![builder()]);

    let answer = block_on(rt.call(session("s1", "builder"), &id("tasks.file"), json!({})));
    assert_eq!(kind(&answer), Some(&RefusalKind::Unreachable));

    assert_eq!(block_on(rt.call(session("s1", "builder"), &id("tasks.rows"), json!({}))), done("rows", 2));
    assert_eq!(ran.load(Ordering::SeqCst), 1);
}

// T3 → D3: the rulings are declared settings a tool reads.

#[test]
fn a_tool_reads_the_default_its_toolset_declares() {
    let edge = Edge::allowing();
    let owes = fixture::tool("change.owes", |cx, _| {
        async move { done("rulings", cx.setting::<Value>(&id("change.rulings")).expect("the declared default reads")) }.boxed()
    });
    let mut set = fixture::toolset(vec![owes]);
    set.settings.push(SettingDecl {
        id: id("change.rulings"),
        label: "Rulings".to_owned(),
        default: json!({"draftsStayDrafts": true}),
        control: Control::Toggle,
    });
    let rt = edge.runtime(vec![set], vec![builder()]);

    assert_eq!(block_on(rt.call(session("s1", "builder"), &id("change.owes"), json!({}))), done("rulings", json!({"draftsStayDrafts": true})));
}

// T5, T6 → D3: a tool sees the roster as it is now, every garden's sessions (C5, bc6dd9132).

#[test]
fn a_tool_sees_the_roster_as_it_is_now_across_every_garden() {
    let edge = Edge::allowing();
    let count = fixture::tool("unblock.step", |cx, _| async move { done("sessions", cx.roster().entries.len()) }.boxed());
    let rt = edge.runtime(vec![fixture::toolset(vec![count])], vec![builder()]);
    edge.roster.put(entry("s2", "builder", "garden", None));
    edge.roster.put(entry("s3", "builder", "elsewhere", None));

    assert_eq!(block_on(rt.call(session("s1", "builder"), &id("unblock.step"), json!({}))), done("sessions", 3));
}

// T13 → D3: the one push path, from the pusher's worktree as the session lookup finds it.

fn remote() -> Remote {
    Remote::parse("git@example.com:theo/tend.git").unwrap()
}

/// A worktree at `at` on `branch` with one commit the remote lacks.
fn worktree(repo: &FakeRepo, at: &Path, branch: &Branch) {
    block_on(async {
        let dir = repo.ensure(&remote()).await.unwrap();
        repo.add_worktree(&dir, branch, at).await.unwrap();
    });
    repo.commit(at).unwrap();
}

fn pusher() -> Arc<dyn Tool> {
    fixture::tool("push", |cx, input| {
        async move {
            let to = RefName::parse(input["to"].as_str().unwrap()).unwrap();
            cx.push(Push { to, lease: None }).await
        }
        .boxed()
    })
}

#[test]
fn push_sends_the_calling_sessions_worktree_as_the_roster_has_it_now() {
    let edge = Edge::allowing();
    edge.repo.serve(&remote());
    let (old, new): (PathBuf, PathBuf) = ("/w/old".into(), "/w/new".into());
    let branch: Branch = Branch::parse("feature").unwrap();
    worktree(&edge.repo, &old, &branch);
    edge.roster.put(entry("s1", "builder", "garden", Some(&old)));
    let rt = edge.runtime(vec![fixture::toolset(vec![pusher()])], vec![builder()]);
    let moved: Branch = Branch::parse("moved").unwrap();
    worktree(&edge.repo, &new, &moved);
    edge.roster.put(entry("s1", "builder", "garden", Some(&new)));

    let answer = block_on(rt.call(session("s1", "builder"), &id("push"), json!({"to": "refs/heads/moved"})));

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert!(edge.repo.tip(&remote(), &moved.refname()).is_some());
    assert!(edge.repo.tip(&remote(), &branch.refname()).is_none(), "pushed from the old worktree");
}

#[test]
fn push_from_a_session_holding_no_worktree_is_refused_invalid() {
    let edge = Edge::allowing();
    let rt = edge.runtime(vec![fixture::toolset(vec![pusher()])], vec![builder()]);

    let answer = block_on(rt.call(session("s1", "builder"), &id("push"), json!({"to": "refs/heads/feature"})));

    assert_eq!(kind(&answer), Some(&RefusalKind::Invalid));
}

#[test]
fn push_by_a_hand_that_is_no_session_is_refused_invalid() {
    let edge = Edge::allowing();
    let rt = edge.runtime(vec![fixture::toolset(vec![pusher()])], vec![builder()]);
    rt.automate(tokio::sync::watch::channel(true).1);
    let tend = Caller { who: Hand::Tend, scarf: id("builder"), garden: id("garden") };

    let answer = block_on(rt.call(tend, &id("push"), json!({"to": "refs/heads/feature"})));

    assert_eq!(kind(&answer), Some(&RefusalKind::Invalid));
}

#[test]
fn a_push_the_remote_rejects_is_refused_naming_the_ref() {
    let edge = Edge::allowing();
    edge.repo.serve(&remote());
    let at: PathBuf = "/w/a".into();
    let branch: Branch = Branch::parse("feature").unwrap();
    worktree(&edge.repo, &at, &branch);
    edge.repo.advance(&remote(), &branch).unwrap();
    edge.roster.put(entry("s1", "builder", "garden", Some(&at)));
    let rt = edge.runtime(vec![fixture::toolset(vec![pusher()])], vec![builder()]);

    let answer = block_on(rt.call(session("s1", "builder"), &id("push"), json!({"to": "refs/heads/feature"})));

    assert_eq!(kind(&answer), Some(&RefusalKind::Denied));
    assert!(why(&answer).contains("refs/heads/feature"), "{answer:?}");
}

// T6 → D3: plan.start's starts go to Verbs with the caller as owner state has it, and a brief that
// names a tool the started scarf does not pick is refused here first.

fn starter(brief: &'static str) -> Arc<dyn Tool> {
    fixture::tool("plan.start", move |cx, _| async move { cx.start(&id("builder"), Brief::new(brief)).await }.boxed())
}

#[test]
fn a_start_whose_brief_names_a_tool_the_started_scarf_does_not_pick_is_refused_invalid_before_verbs() {
    let edge = Edge::allowing();
    let plan = fixture::scarf("plan", &["plan.start"], Vec::new());
    let (file, _) = counted("tasks.file", done("filed", true));
    let tools = vec![fixture::toolset(vec![starter("Build it, then call `tasks.file`.")]), fixture::toolset(vec![file])];
    let rt = edge.runtime(tools, vec![plan, builder()]);

    let answer = block_on(rt.call(session("s1", "plan"), &id("plan.start"), json!({})));

    assert_eq!(kind(&answer), Some(&RefusalKind::Invalid));
    assert!(why(&answer).contains("tasks.file"), "{answer:?}");
    assert!(edge.verbs.asked().is_empty());
}

#[test]
fn a_start_reaches_verbs_with_the_caller_admission_found_not_the_calls_copy() {
    let edge = Edge::allowing();
    let now = session("s1", "plan");
    edge.admit.wears(now.clone());
    let plan = fixture::scarf("plan", &["plan.start"], Vec::new());
    let rt = edge.runtime(vec![fixture::toolset(vec![starter("Build it, then `push`.")])], vec![plan, builder()]);

    let answer = block_on(rt.call(session("s1", "stale"), &id("plan.start"), json!({})));

    assert_eq!(answer, done("acted", true));
    let asked = edge.verbs.asked();
    assert_eq!(asked.len(), 1);
    assert_eq!(asked[0].0, now);
    assert_eq!(asked[0].1, Verb::Start { garden: id("s1"), scarf: id("builder"), brief: Brief::new("Build it, then `push`."), once: None });
}

// T2 → D3: a named step answers what its work answers.

#[test]
fn a_named_step_answers_its_works_value() {
    let edge = Edge::allowing();
    let pulls = fixture::tool("forge.pulls", |cx, _| async move { done("read", cx.step("reading the change list", async { 4 }).await) }.boxed());
    let rt = edge.runtime(vec![fixture::toolset(vec![pulls])], vec![builder()]);

    assert_eq!(block_on(rt.call(session("s1", "builder"), &id("forge.pulls"), json!({}))), done("read", 4));
}

// T13 → D3 (fd67d6cf7's Must keep): a push names only the branch its caller's worktree holds, as
// the repository port lists it; D3 is the one place that judges it, so T13 hands any ref on.

fn leased_pusher() -> Arc<dyn Tool> {
    fixture::tool("push", |cx, input| {
        async move {
            let to = RefName::parse(input["to"].as_str().unwrap()).unwrap();
            let lease = input["lease"].as_str().map(|tip| CommitId::parse(tip).unwrap());
            cx.push(Push { to, lease }).await
        }
        .boxed()
    })
}

fn squasher() -> Arc<dyn Tool> {
    fixture::tool("squash", |cx, _| async move { cx.squash(Branch::parse("main").unwrap(), "One change".to_owned()).await }.boxed())
}

fn push_scarf() -> Scarf {
    fixture::scarf("builder", &["push", "squash"], Vec::new())
}

#[test]
fn a_push_to_any_ref_but_the_worktrees_own_branch_is_denied_naming_that_branch_and_never_sent() {
    let edge = Edge::allowing();
    let main_tip = edge.repo.serve(&remote());
    let (mine, theirs): (PathBuf, PathBuf) = ("/w/mine".into(), "/w/theirs".into());
    worktree(&edge.repo, &mine, &Branch::parse("feature").unwrap());
    worktree(&edge.repo, &theirs, &Branch::parse("other").unwrap());
    edge.roster.put(entry("s1", "builder", "garden", Some(&mine)));
    edge.roster.put(entry("s2", "builder", "garden", Some(&theirs)));
    let rt = edge.runtime(vec![fixture::toolset(vec![leased_pusher()])], vec![push_scarf()]);

    for to in ["refs/tend/stash", "refs/heads/other", "refs/tags/v1", "refs/heads/main"] {
        let answer = block_on(rt.call(session("s1", "builder"), &id("push"), json!({"to": to})));

        assert_eq!(kind(&answer), Some(&RefusalKind::Denied), "{to}: {answer:?}");
        assert!(why(&answer).contains("feature"), "{to}: the refusal names the branch it may push: {answer:?}");
        let before = (to == "refs/heads/main").then(|| main_tip.clone());
        assert_eq!(edge.repo.tip(&remote(), &RefName::parse(to).unwrap()), before, "{to} reached the remote");
    }
    assert!(edge.repo.tip(&remote(), &RefName::parse("refs/heads/feature").unwrap()).is_none());
}

#[test]
fn a_push_from_a_worktree_the_repository_does_not_list_is_refused_and_never_sent() {
    let edge = Edge::allowing();
    edge.repo.serve(&remote());
    edge.roster.put(entry("s1", "builder", "garden", Some(Path::new("/w/unlisted"))));
    let rt = edge.runtime(vec![fixture::toolset(vec![leased_pusher()])], vec![push_scarf()]);

    let answer = block_on(rt.call(session("s1", "builder"), &id("push"), json!({"to": "refs/heads/feature"})));

    assert!(matches!(answer, Answer::Refused(_)), "{answer:?}");
    assert!(edge.repo.tip(&remote(), &RefName::parse("refs/heads/feature").unwrap()).is_none());
}

#[test]
fn a_push_hands_its_lease_on_so_a_squashed_branch_replaces_the_tip_it_last_pushed() {
    let edge = Edge::allowing();
    edge.repo.serve(&remote());
    let at: PathBuf = "/w/a".into();
    let feature = Branch::parse("feature").unwrap();
    worktree(&edge.repo, &at, &feature);
    edge.roster.put(entry("s1", "builder", "garden", Some(&at)));
    let rt = edge.runtime(vec![fixture::toolset(vec![leased_pusher(), squasher()])], vec![push_scarf()]);
    let me = || session("s1", "builder");
    let to = json!({"to": "refs/heads/feature"});

    assert!(matches!(block_on(rt.call(me(), &id("push"), to.clone())), Answer::Done(_)));
    let pushed = edge.repo.tip(&remote(), &feature.refname()).unwrap();
    edge.repo.commit(&at).unwrap();
    assert!(matches!(block_on(rt.call(me(), &id("squash"), json!({}))), Answer::Done(_)));

    assert_eq!(kind(&block_on(rt.call(me(), &id("push"), to))), Some(&RefusalKind::Denied), "a rewrite sent without a lease");
    let leased = json!({"to": "refs/heads/feature", "lease": pushed.to_string()});
    let answer = block_on(rt.call(me(), &id("push"), leased));

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_ne!(edge.repo.tip(&remote(), &feature.refname()), Some(pushed));
}

// T13 → D3: a squash goes to the repository port from the caller's worktree, as a push does.

#[test]
fn a_squash_rewrites_the_calling_sessions_worktree_into_one_commit() {
    let edge = Edge::allowing();
    edge.repo.serve(&remote());
    let at: PathBuf = "/w/a".into();
    worktree(&edge.repo, &at, &Branch::parse("feature").unwrap());
    edge.repo.commit(&at).unwrap();
    edge.roster.put(entry("s1", "builder", "garden", Some(&at)));
    let rt = edge.runtime(vec![fixture::toolset(vec![squasher()])], vec![push_scarf()]);
    assert_eq!(block_on(edge.repo.unpushed(&at)).unwrap().len(), 2);

    let answer = block_on(rt.call(session("s1", "builder"), &id("squash"), json!({})));

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_eq!(block_on(edge.repo.unpushed(&at)).unwrap().len(), 1);
}

#[test]
fn a_squash_by_a_hand_that_is_no_session_or_holds_no_worktree_is_refused_invalid() {
    let edge = Edge::allowing();
    let rt = edge.runtime(vec![fixture::toolset(vec![squasher()])], vec![push_scarf()]);
    rt.automate(tokio::sync::watch::channel(true).1);
    let tend = Caller { who: Hand::Tend, scarf: id("builder"), garden: id("garden") };

    assert_eq!(kind(&block_on(rt.call(tend, &id("squash"), json!({})))), Some(&RefusalKind::Invalid));
    assert_eq!(kind(&block_on(rt.call(session("s1", "builder"), &id("squash"), json!({})))), Some(&RefusalKind::Invalid));
}

#[test]
fn a_squash_the_gate_is_still_deciding_is_queued_and_the_worktree_is_untouched() {
    let edge = Edge::new(FakeJudge::answering(Judgment::Pending { why: "the safety reviewer is reading it".to_owned() }));
    edge.repo.serve(&remote());
    let at: PathBuf = "/w/a".into();
    worktree(&edge.repo, &at, &Branch::parse("feature").unwrap());
    edge.repo.commit(&at).unwrap();
    edge.roster.put(entry("s1", "builder", "garden", Some(&at)));
    let rt = edge.runtime(vec![fixture::toolset(vec![squasher()])], vec![push_scarf()]);

    let answer = block_on(rt.call(session("s1", "builder"), &id("squash"), json!({})));

    assert!(matches!(answer, Answer::Queued(_)), "{answer:?}");
    assert_eq!(block_on(edge.repo.unpushed(&at)).unwrap().len(), 2);
}
