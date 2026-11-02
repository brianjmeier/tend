//! K10's edge tests for T13 -> D3: what the runtime needs from `push` and `squash`. The runtime
//! owns "only a session pushes", the worktree lookup by the caller's id and every repository fault;
//! the tool parses its input, goes through `Cx::call`, and hands D3 a `Push` or a squash, answering
//! what the runtime answers.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use futures::FutureExt;
use futures::executor::block_on;
use futures::future::ready;
use push::{PushHow, SquashHow, push, squash};
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Branch, CommitId, World};
use tend_sdk::{
    Answer, Ask, AskId, BoxFuture, Brief, Caller, CheckId, Condition, Cx, GardenId, Hand, MonitorSpec, Push, Refusal, RefusalKind, RegionId, RoleName, Roster,
    ScarfId, SessionId, SettingId, SettingValue, Settle, Store, StoreFault, Told, ToolId, Toolset, View, Waits, Work, run_tool,
};

const SHA: &str = "0123456789abcdef0123456789abcdef01234567";

fn builder() -> ScarfId {
    "builder".parse().unwrap()
}

fn garden() -> Garden {
    Garden::new(vec![push::toolset()], vec![fixture::scarf("builder", &["push", "squash"], Vec::new()), fixture::scarf("reader", &[], Vec::new())])
}

fn refused(kind: RefusalKind, why: &str) -> Answer {
    Answer::Refused(Refusal { kind, why: why.to_owned() })
}

#[test]
fn the_toolset_is_push_and_squash_each_listed_with_an_object_input() {
    let ids: Vec<String> = push::toolset().tools.iter().map(|tool| tool.id().to_string()).collect();
    assert_eq!(ids, ["push", "squash"]);
    for tool in push::toolset().tools {
        assert_eq!(tool.input().0["type"], "object", "{} lists an input MCP can show", tool.id());
    }
}

#[test]
fn a_push_hands_the_runtime_the_branch_ref_and_lease_and_spawns_nothing() {
    let garden = garden();
    let cx = garden.wear(&builder()).unwrap();
    let answer = block_on(push(&cx, PushHow { branch: "feature/edge".to_owned(), lease: Some(SHA.to_owned()) }));
    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    let to = Branch::parse("feature/edge").unwrap().refname();
    assert_eq!(garden.record().pushes, vec![(cx.caller().who.clone(), Push { to, lease: Some(CommitId::parse(SHA).unwrap()) })]);
    assert!(garden.world().processes.ran().is_empty());
}

#[test]
fn a_push_without_a_lease_hands_the_runtime_no_lease() {
    let garden = garden();
    let cx = garden.wear(&builder()).unwrap();
    block_on(push(&cx, PushHow { branch: "main".to_owned(), lease: None }));
    assert_eq!(garden.record().pushes[0].1.lease, None);
}

#[test]
fn a_push_naming_a_worktree_or_session_is_refused_invalid_and_nothing_reaches_the_runtime() {
    let garden = garden();
    let cx = garden.wear(&builder()).unwrap();
    for extra in [json!({ "branch": "main", "worktree": "/elsewhere" }), json!({ "branch": "main", "session": "session-9" })] {
        let answer = block_on(cx.call(&"push".parse().unwrap(), extra));
        assert!(matches!(answer, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })), "{answer:?}");
    }
    assert!(garden.record().pushes.is_empty());
}

#[test]
fn a_bad_branch_or_lease_is_refused_invalid_before_the_runtime_hears_it() {
    let garden = garden();
    let cx = garden.wear(&builder()).unwrap();
    for (branch, lease) in [("", None), ("a..b", None), ("main", Some("not-a-commit"))] {
        let answer = block_on(push(&cx, PushHow { branch: branch.to_owned(), lease: lease.map(str::to_owned) }));
        assert!(matches!(answer, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })), "{branch:?} {lease:?}: {answer:?}");
    }
    assert!(garden.record().pushes.is_empty());
}

#[test]
fn a_scarf_that_does_not_pick_push_is_denied_and_nothing_is_pushed() {
    let garden = garden();
    let cx = garden.wear(&"reader".parse().unwrap()).unwrap();
    let answer = block_on(push(&cx, PushHow { branch: "main".to_owned(), lease: None }));
    assert!(matches!(answer, Answer::Refused(Refusal { kind: RefusalKind::Denied, .. })), "{answer:?}");
    let answer = block_on(squash(&cx, SquashHow { base: "main".to_owned(), message: "one".to_owned() }));
    assert!(matches!(answer, Answer::Refused(Refusal { kind: RefusalKind::Denied, .. })), "{answer:?}");
    assert!(garden.record().pushes.is_empty());
    assert!(garden.record().squashes.is_empty());
}

#[test]
fn whether_a_hand_may_push_or_squash_is_the_runtimes_check_so_the_tool_hands_tends_on() {
    let garden = garden();
    let cx = garden.wear_as(&builder(), Hand::Tend).unwrap();
    block_on(push(&cx, PushHow { branch: "main".to_owned(), lease: None }));
    block_on(squash(&cx, SquashHow { base: "main".to_owned(), message: "one".to_owned() }));
    assert_eq!(garden.record().pushes.len(), 1);
    assert_eq!(garden.record().squashes.len(), 1);
}

#[test]
fn a_squash_goes_through_the_runtime_with_its_base_and_message_and_spawns_nothing() {
    let garden = garden();
    let cx = garden.wear(&builder()).unwrap();
    let answer = block_on(squash(&cx, SquashHow { base: "main".to_owned(), message: "feat: one commit".to_owned() }));
    let Answer::Done(done) = answer else { panic!("{answer:?}") };
    assert!(serde_json::to_value(&done).unwrap().get("squashed").is_some(), "{done:?}");
    let squashed = garden.record().squashes;
    assert_eq!(squashed.len(), 1);
    assert_eq!(squashed[0].base, Branch::parse("main").unwrap());
    assert_eq!(squashed[0].message, "feat: one commit");
    assert!(garden.world().processes.ran().is_empty());
}

#[test]
fn a_squash_naming_a_worktree_is_refused_invalid_and_nothing_reaches_the_runtime() {
    let garden = garden();
    let cx = garden.wear(&builder()).unwrap();
    let answer = block_on(cx.call(&"squash".parse().unwrap(), json!({ "base": "main", "message": "m", "worktree": "/elsewhere" })));
    assert!(matches!(answer, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })), "{answer:?}");
    let answer = block_on(squash(&cx, SquashHow { base: "a..b".to_owned(), message: "m".to_owned() }));
    assert!(matches!(answer, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })), "{answer:?}");
    assert!(garden.record().squashes.is_empty());
}

/// D3 as far as T13 meets it: the gate's answer on `Cx::call`, then the tool, then the repository's
/// answer on `Cx::push` and `Cx::squash`, mapped as D3 maps a `RepoFault`.
struct Runtime {
    tools: Toolset,
    gate: Option<Answer>,
    repo: Answer,
    reached: AtomicUsize,
}

impl Runtime {
    fn cx(gate: Option<Answer>, repo: Answer) -> (Cx, Arc<Runtime>) {
        let runtime = Arc::new(Runtime { tools: push::toolset(), gate, repo, reached: AtomicUsize::new(0) });
        let caller = Caller { who: Hand::Session("session-1".parse().unwrap()), scarf: builder(), garden: "garden".parse().unwrap() };
        (Cx::new(runtime.clone(), caller, World::fake().world, Arc::new(Nothing)), runtime)
    }

    fn reach(&self) -> BoxFuture<'_, Answer> {
        self.reached.fetch_add(1, Ordering::SeqCst);
        ready(self.repo.clone()).boxed()
    }
}

fn not_here<'a>() -> BoxFuture<'a, Answer> {
    ready(refused(RefusalKind::Unreachable, "not in this test")).boxed()
}

impl tend_sdk::Host for Runtime {
    fn call<'a>(&'a self, cx: &'a Cx, tool: &'a ToolId, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            if let Some(answer) = &self.gate {
                return answer.clone();
            }
            let found = self.tools.tools.iter().find(|candidate| &candidate.id() == tool).expect("a push tool");
            let (run, _open) = cx.for_run(Arc::new(Nothing));
            run_tool(found.as_ref(), &run, input).await
        }
        .boxed()
    }
    fn hand_off<'a>(&'a self, _: &'a Cx, _: GardenId, _: RoleName, _: Work) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn start<'a>(&'a self, _: &'a Cx, _: &'a ScarfId, _: Brief, _: Option<&'a str>) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn end<'a>(&'a self, _: &'a Cx, _: &'a SessionId, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn ask<'a>(&'a self, _: &'a Cx, _: Ask) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn withdraw<'a>(&'a self, _: &'a Cx, _: &'a AskId, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn mail<'a>(&'a self, _: &'a Cx, _: SessionId, _: String) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn draw<'a>(&'a self, _: &'a Cx, _: RegionId, _: View) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn monitor<'a>(&'a self, _: &'a Cx, _: MonitorSpec) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn unmonitor<'a>(&'a self, _: &'a Cx, _: &'a tend_sdk::MonitorId) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn monitors(&self, _: &Cx) -> Vec<(tend_sdk::MonitorId, MonitorSpec)> {
        Vec::new()
    }
    fn push<'a>(&'a self, _: &'a Cx, _: Push) -> BoxFuture<'a, Answer> {
        self.reach()
    }
    fn squash<'a>(&'a self, _: &'a Cx, _: Branch, _: String) -> BoxFuture<'a, Answer> {
        self.reach()
    }
    fn verdict<'a>(&'a self, _: &'a Cx, _: &'a CheckId, _: Settle) -> BoxFuture<'a, Answer> {
        not_here()
    }
    fn step<'a>(&'a self, _: &'a Cx, _: &'a str, work: BoxFuture<'a, ()>) -> BoxFuture<'a, ()> {
        work
    }
    fn setting(&self, _: &Cx, _: &SettingId) -> Option<SettingValue> {
        None
    }
    fn told<'a>(&'a self, _: &'a SessionId) -> BoxFuture<'a, Result<Told, Refusal>> {
        futures::future::ready(Err(Refusal { kind: RefusalKind::Unreachable, why: "not in this test".to_owned() })).boxed()
    }
    fn roster(&self) -> Arc<Roster> {
        Arc::default()
    }
}

struct Nothing;

impl Store for Nothing {
    fn get(&self, _: &str) -> Option<Value> {
        None
    }
    fn put(&self, _: &str, _: Value) -> Result<(), StoreFault> {
        Ok(())
    }
    fn remove(&self, _: &str) -> Result<(), StoreFault> {
        Ok(())
    }
    fn keys(&self) -> Vec<String> {
        Vec::new()
    }
    fn update(&self, _: &str, _: &mut dyn FnMut(&mut Option<Value>)) -> Result<(), StoreFault> {
        Ok(())
    }
}

#[test]
fn what_the_runtime_answers_a_push_or_squash_reaches_the_caller_unchanged() {
    let answers = [
        refused(RefusalKind::Denied, "refs/heads/main was rejected: the remote moved"),
        refused(RefusalKind::Invalid, "the session has no worktree"),
        refused(RefusalKind::Gone, "/work/edge is gone"),
        refused(RefusalKind::Unreachable, "session-1 runs on another machine"),
    ];
    for repo in answers {
        let (cx, _) = Runtime::cx(None, repo.clone());
        assert_eq!(block_on(push(&cx, PushHow { branch: "main".to_owned(), lease: None })), repo);
        assert_eq!(block_on(squash(&cx, SquashHow { base: "main".to_owned(), message: "m".to_owned() })), repo);
    }
}

#[test]
fn a_push_or_squash_the_gate_is_still_deciding_answers_queued_and_never_reaches_the_repository() {
    let queued = Answer::Queued(Condition { waits_for: "the safety check to answer".to_owned(), on: Waits::Gate });
    let (cx, runtime) = Runtime::cx(Some(queued.clone()), refused(RefusalKind::Unreachable, "unused"));
    assert_eq!(block_on(push(&cx, PushHow { branch: "main".to_owned(), lease: None })), queued);
    assert_eq!(block_on(squash(&cx, SquashHow { base: "main".to_owned(), message: "m".to_owned() })), queued);
    assert_eq!(runtime.reached.load(Ordering::SeqCst), 0);
}

#[test]
fn a_push_the_gate_refused_never_reaches_the_repository() {
    let denied = refused(RefusalKind::Denied, "the safety check refused: not today");
    let (cx, runtime) = Runtime::cx(Some(denied.clone()), refused(RefusalKind::Unreachable, "unused"));
    assert_eq!(block_on(push(&cx, PushHow { branch: "main".to_owned(), lease: None })), denied);
    assert_eq!(runtime.reached.load(Ordering::SeqCst), 0);
}
