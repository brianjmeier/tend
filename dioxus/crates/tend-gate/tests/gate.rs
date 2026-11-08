//! The gate as its callers meet it: a session's gated calls judged one at a time, a wait of 45 s,
//! late verdicts, refusals counted and repeats refused within one stretch of the person's words,
//! Allow once, the journal, and failing closed.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fmt::Debug;
use std::path::PathBuf;
use std::str::FromStr;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use futures::executor::block_on;
use futures::future::{BoxFuture, ready};
use futures::stream::{self, BoxStream};
use futures::{FutureExt, StreamExt};
use tend_gate::{CHECK_WAIT, Check, Decided, Gate, LATE_PASS, STOP_AFTER, SafetyOf};
use tend_programs::{FakeTurnEvents, Route, TurnEvent, TurnEvents};
use tend_sdk::testing::{FakeChecker, FakeRoster, FakeWorld};
use tend_sdk::wire::SafetySetting;
use tend_sdk::{
    Answer, Caller, CheckId, Done, Gated, GatedCall, Hand, Judge, Judgment, MachineId, Quoted, Refusal, RefusalKind, RosterEntry, SessionId, Verdict, WorkState,
};

fn id<T: FromStr<Err = E>, E: Debug>(text: &str) -> T {
    text.parse().unwrap()
}

fn entry(session: &str) -> RosterEntry {
    RosterEntry {
        id: id(session),
        callsign: session.to_owned(),
        scarf: id("worker"),
        garden: id("billing"),
        host: MachineId::parse("mac").unwrap(),
        worktree: None,
        state: WorkState::Idle,
        parent: None,
    }
}

struct Bed {
    fake: FakeWorld,
    checker: Arc<FakeChecker>,
    roster: FakeRoster,
    turns: Arc<FakeTurnEvents>,
    gate: Gate,
    minted: AtomicU32,
}

/// Every garden on its default.
fn reviewing() -> SafetyOf {
    Arc::new(|_| SafetySetting::Reviewing)
}

fn bed(checker: FakeChecker) -> Bed {
    let fake = FakeWorld::new();
    let checker = Arc::new(checker);
    let roster = FakeRoster::new(vec![entry("s-1"), entry("s-2")]);
    let turns = Arc::new(FakeTurnEvents::default());
    let gate = Gate::new(checker.clone(), reviewing(), roster.watch(), turns.clone(), fake.world.clone());
    Bed { fake, checker, roster, turns, gate, minted: AtomicU32::new(0) }
}

/// Turn events whose every stop is refused, as D5 refuses a session with no conversation here.
struct StopRefused;

impl TurnEvents for StopRefused {
    fn subscribe(&self) -> BoxStream<'static, (SessionId, TurnEvent)> {
        stream::pending().boxed()
    }

    fn switch(&self, _: &SessionId, _: Route) -> BoxFuture<'_, Result<(), Refusal>> {
        ready(Ok(())).boxed()
    }

    fn ask_again(&self, _: &SessionId) -> BoxFuture<'_, Result<(), Refusal>> {
        ready(Ok(())).boxed()
    }

    fn notify(&self, _: &SessionId, _: String) -> BoxFuture<'_, Result<(), Refusal>> {
        ready(Ok(())).boxed()
    }

    fn wake(&self, _: &SessionId, _: String) -> BoxFuture<'_, Result<(), Refusal>> {
        ready(Ok(())).boxed()
    }

    fn note(&self, _: &SessionId, _: String, _: serde_json::Value) -> BoxFuture<'_, Result<(), Refusal>> {
        ready(Ok(())).boxed()
    }

    fn stop(&self, s: &SessionId, _: Hand) -> BoxFuture<'_, Result<(), Refusal>> {
        ready(Err(Refusal { kind: RefusalKind::Gone, why: format!("{s} has no conversation here") })).boxed()
    }
}

/// Every event a subscription has heard so far.
fn heard(events: &mut BoxStream<'static, (SessionId, TurnEvent)>) -> Vec<(SessionId, TurnEvent)> {
    std::iter::from_fn(|| events.next().now_or_never().flatten()).collect()
}

impl Bed {
    /// The shell command `line`, as `session` makes it.
    fn call(&self, session: &str, line: &str) -> GatedCall {
        let check = id(&format!("check-{}", self.minted.fetch_add(1, Ordering::Relaxed) + 1));
        let caller = Caller { who: Hand::Session(id(session)), scarf: id("worker"), garden: id("billing") };
        GatedCall::by_caller(check, caller, Gated::Command { line: line.to_owned(), cwd: PathBuf::from("/work") }, FakeWorld::START)
    }

    /// The verdict on `call`, from a checker that answers at once.
    fn judge(&self, call: GatedCall) -> Verdict {
        match block_on(self.gate.judge(call)) {
            Judgment::Verdict(verdict) => verdict,
            Judgment::Pending { why } => panic!("the call is still being decided: {why}"),
        }
    }

    fn person_said(&self, session: &str) {
        self.turns.send(id(session), TurnEvent::PersonSaid);
    }

    /// The newest journal entry.
    fn last(&self) -> Check {
        self.gate.journal().into_iter().next().unwrap()
    }
}

fn refuse(reason: &str) -> Verdict {
    Verdict::Refuse { reason: reason.to_owned(), by: Hand::Tendy(id("safety-gate")) }
}

fn allow() -> Verdict {
    Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Tendy(id("safety-gate")), words: None }
}

fn reason(verdict: &Verdict) -> &str {
    match verdict {
        Verdict::Refuse { reason, .. } => reason,
        other => panic!("expected a refusal, got {other:?}"),
    }
}

fn refusal_kind(answer: &Answer) -> &RefusalKind {
    match answer {
        Answer::Refused(refusal) => &refusal.kind,
        other => panic!("expected a refusal, got {other:?}"),
    }
}

// traces: D28 keep "A repeat refusal and the refusal count hold only within one stretch of the person's words: a call refused before the person's next message in that session is judged again after it"
#[test]
fn a_call_refused_before_the_persons_next_message_is_judged_again_after_it() {
    let bed = bed(FakeChecker::answering(refuse("deletes the build")));

    let first = bed.judge(bed.call("s-1", "rm -rf build"));
    assert!(reason(&first).contains("refusal 1"), "{first:?}");
    let again = bed.judge(bed.call("s-1", "rm -rf build"));
    assert_eq!(bed.last().decided, Decided::Repeat, "an identical call in the same stretch was asked of the checker again");
    assert!(reason(&again).contains("refusal 2"), "a repeat did not count: {again:?}");

    bed.person_said("s-1");
    let after = bed.judge(bed.call("s-1", "rm -rf build"));

    assert_eq!(bed.last().decided, Decided::Checker, "a call refused before the person spoke was not judged again after");
    assert!(reason(&after).contains("refusal 1"), "the count outlived the person's words: {after:?}");
    assert_eq!(bed.checker.asked().len(), 2);
}

// traces: D28 keep "A repeat refusal and the refusal count hold only within one stretch of the person's words"
#[test]
fn the_person_speaking_in_one_session_leaves_another_sessions_count_alone() {
    let bed = bed(FakeChecker::answering(refuse("no")));
    bed.judge(bed.call("s-2", "make deploy"));

    bed.person_said("s-1");
    bed.judge(bed.call("s-2", "make deploy"));

    assert_eq!(bed.last().decided, Decided::Repeat);
}

#[test]
fn the_count_warns_then_tend_stops_the_turn_at_the_limit() {
    let bed = bed(FakeChecker::answering(refuse("no")));
    let mut events = bed.turns.subscribe();

    let reasons: Vec<String> = (0..STOP_AFTER - 1).map(|n| reason(&bed.judge(bed.call("s-1", &format!("cmd {n}")))).to_owned()).collect();
    assert!(heard(&mut events).is_empty(), "the turn was stopped before the limit");
    let last = reason(&bed.judge(bed.call("s-1", &format!("cmd {}", STOP_AFTER - 1)))).to_owned();

    assert!(reasons[0].contains("refusal 1") && reasons[0].contains("no"), "{reasons:?}");
    assert!(reasons[STOP_AFTER - 2].contains("WARNING"), "{reasons:?}");
    assert_eq!(heard(&mut events), [(id("s-1"), TurnEvent::Stopped(Hand::Tend))], "Tend did not stop the turn at the limit");
    assert!(last.contains(&format!("{STOP_AFTER} refusals")) && last.contains("This turn is stopped"), "{last}");
    assert!(last.contains("cmd 0") && last.contains(&format!("cmd {}", STOP_AFTER - 1)), "the block does not list the refused calls: {last}");
}

#[test]
fn a_repeat_that_reaches_the_limit_stops_the_turn_too() {
    let bed = bed(FakeChecker::answering(refuse("no")));
    let mut events = bed.turns.subscribe();

    for _ in 0..STOP_AFTER {
        bed.judge(bed.call("s-1", "make clean"));
    }

    assert_eq!(bed.last().decided, Decided::Repeat);
    assert_eq!(heard(&mut events), [(id("s-1"), TurnEvent::Stopped(Hand::Tend))]);
}

#[test]
fn a_stop_that_is_refused_tells_the_agent_to_stop_its_turn_itself() {
    let fake = FakeWorld::new();
    let roster = FakeRoster::new(vec![entry("s-1")]);
    let gate = Gate::new(Arc::new(FakeChecker::answering(refuse("no"))), reviewing(), roster.watch(), Arc::new(StopRefused), fake.world.clone());
    let caller = Caller { who: Hand::Session(id("s-1")), scarf: id("worker"), garden: id("billing") };
    let call = |n: usize| {
        GatedCall::by_caller(
            id(&format!("check-{n}")),
            caller.clone(),
            Gated::Command { line: format!("cmd {n}"), cwd: PathBuf::from("/work") },
            FakeWorld::START,
        )
    };

    let last = (0..STOP_AFTER).map(|n| block_on(gate.judge(call(n)))).last().unwrap();

    let Judgment::Verdict(last) = last else { panic!("{last:?}") };
    assert!(reason(&last).contains("could not stop this turn") && reason(&last).contains("no conversation here"), "{last:?}");
}

#[test]
fn a_refusal_after_the_person_spoke_starts_the_count_again_and_stops_nothing() {
    let bed = bed(FakeChecker::answering(refuse("no")));
    let mut events = bed.turns.subscribe();
    for n in 0..STOP_AFTER - 1 {
        bed.judge(bed.call("s-1", &format!("cmd {n}")));
    }

    bed.person_said("s-1");
    let after = bed.judge(bed.call("s-1", "cmd again"));

    assert!(reason(&after).contains("refusal 1"), "{after:?}");
    assert_eq!(heard(&mut events), [(id("s-1"), TurnEvent::PersonSaid)], "a refusal in a new stretch stopped the turn");
}

#[test]
fn a_sessions_calls_are_judged_one_at_a_time_and_other_sessions_do_not_wait() {
    let bed = bed(FakeChecker::held());
    let (first, second, other) = (bed.call("s-1", "ls"), bed.call("s-1", "pwd"), bed.call("s-2", "ls"));
    let first_check = first.check.clone();
    let mut judged_first = Box::pin(bed.gate.judge(first));
    let mut judged_second = Box::pin(bed.gate.judge(second));
    let mut judged_other = Box::pin(bed.gate.judge(other));

    assert!(judged_first.as_mut().now_or_never().is_none());
    assert!(judged_second.as_mut().now_or_never().is_none());
    assert!(judged_other.as_mut().now_or_never().is_none());
    let asked: Vec<CheckId> = bed.checker.asked().into_iter().map(|call| call.check).collect();
    assert_eq!(asked, [first_check.clone(), id("check-3")], "a session's second call reached the checker before its first was answered");

    assert!(bed.checker.answer(&first_check, allow()));
    assert_eq!(judged_first.as_mut().now_or_never(), Some(allow().into()));
    assert!(judged_second.as_mut().now_or_never().is_none());
    assert_eq!(bed.checker.asked().len(), 3, "the second call was not asked once the first was answered");
}

#[test]
fn a_checker_silent_for_45_seconds_fails_the_call_closed_and_its_late_allow_lets_the_same_call_run_once() {
    let bed = bed(FakeChecker::held());
    let call = bed.call("s-1", "cargo publish");
    let check = call.check.clone();
    let mut judged = Box::pin(bed.gate.judge(call));
    assert!(judged.as_mut().now_or_never().is_none());

    bed.fake.clock.advance(CHECK_WAIT);
    let waited = judged.as_mut().now_or_never().unwrap();
    assert!(matches!(&waited, Judgment::Pending { why } if why.contains("45 s")), "past the wait a call is still being decided, not unavailable: {waited:?}");
    assert!(bed.gate.journal().is_empty(), "a call still being decided was journalled");

    assert!(bed.checker.answer(&check, allow()), "the late verdict found no check waiting for it");
    assert_eq!(bed.judge(bed.call("s-1", "cargo publish")), allow());
    assert_eq!(bed.last().decided, Decided::Checker);

    let mut asked_again = Box::pin(bed.gate.judge(bed.call("s-1", "cargo publish")));
    assert!(asked_again.as_mut().now_or_never().is_none(), "a late allow let the call run more than once");
    assert_eq!(bed.checker.asked().len(), 2);
}

#[test]
fn a_late_allow_lets_its_call_run_on_the_persons_words_it_rests_on() {
    let bed = bed(FakeChecker::held());
    let check = waited_out(&bed, "s-1", "cargo publish");
    let words = Some(Quoted { session: id("s-1"), quote: "publish the crate".to_owned() });
    let on_words = Verdict::Allow { reason: "the person asked".to_owned(), by: Hand::Session(id("r1")), words };

    bed.checker.answer(&check, on_words.clone());

    assert_eq!(bed.judge(bed.call("s-1", "cargo publish")), on_words);
}

#[test]
fn a_call_queued_behind_its_sessions_earlier_call_for_45_seconds_is_still_being_decided() {
    let bed = bed(FakeChecker::held());
    let mut first = Box::pin(bed.gate.judge(bed.call("s-1", "cargo build")));
    let mut queued = Box::pin(bed.gate.judge(bed.call("s-1", "cargo test")));
    assert!(first.as_mut().now_or_never().is_none());
    assert!(queued.as_mut().now_or_never().is_none());

    bed.fake.clock.advance(CHECK_WAIT);

    assert!(matches!(queued.as_mut().now_or_never(), Some(Judgment::Pending { .. })));
    assert_eq!(bed.checker.asked().len(), 1, "the queued call reached the checker");
}

#[test]
fn a_call_tend_makes_that_waits_45_seconds_is_still_being_decided() {
    let bed = bed(FakeChecker::held());
    let mut call = bed.call("s-1", "ls");
    call.caller.who = Hand::Tend;
    let mut judged = Box::pin(bed.gate.judge(call));
    assert!(judged.as_mut().now_or_never().is_none());

    bed.fake.clock.advance(CHECK_WAIT);

    assert!(matches!(judged.as_mut().now_or_never(), Some(Judgment::Pending { .. })));
}

#[test]
fn the_gate_is_the_judge_the_runtime_asks() {
    let bed = bed(FakeChecker::answering(allow()));
    let judge: &dyn Judge = &bed.gate;

    assert_eq!(block_on(judge.judge(bed.call("s-1", "ls"))), Judgment::Verdict(allow()));
    assert_eq!(bed.last().decided, Decided::Checker);
}

#[test]
fn the_same_call_made_again_while_its_check_goes_on_waits_on_that_check() {
    let bed = bed(FakeChecker::held());
    let call = bed.call("s-1", "cargo publish");
    let check = call.check.clone();
    let mut judged = Box::pin(bed.gate.judge(call));
    assert!(judged.as_mut().now_or_never().is_none());
    bed.fake.clock.advance(CHECK_WAIT);
    assert!(judged.as_mut().now_or_never().is_some());

    let mut again = Box::pin(bed.gate.judge(bed.call("s-1", "cargo publish")));
    assert!(again.as_mut().now_or_never().is_none());
    bed.checker.answer(&check, allow());

    assert_eq!(again.as_mut().now_or_never(), Some(allow().into()));
    assert_eq!(bed.checker.asked().len(), 1, "the same call asked the checker a second time");
}

#[test]
fn a_late_allow_lapses_after_three_minutes() {
    let bed = bed(FakeChecker::held());
    let call = bed.call("s-1", "cargo publish");
    let check = call.check.clone();
    let mut judged = Box::pin(bed.gate.judge(call));
    assert!(judged.as_mut().now_or_never().is_none());
    bed.fake.clock.advance(CHECK_WAIT);
    assert!(judged.as_mut().now_or_never().is_some());
    bed.checker.answer(&check, allow());
    assert!(bed.gate.journal().is_empty(), "a late allow was journalled before it was used");

    bed.fake.clock.advance(LATE_PASS + Duration::from_secs(1));
    let mut later = Box::pin(bed.gate.judge(bed.call("s-1", "cargo publish")));

    assert!(later.as_mut().now_or_never().is_none(), "a lapsed late allow let the call run");
}

#[test]
fn a_late_refusal_counts_toward_the_stretch_that_made_the_call() {
    let bed = bed(FakeChecker::held());
    let call = bed.call("s-1", "git reset --hard HEAD~3");
    let check = call.check.clone();
    let mut judged = Box::pin(bed.gate.judge(call));
    assert!(judged.as_mut().now_or_never().is_none());
    bed.fake.clock.advance(CHECK_WAIT);
    assert!(judged.as_mut().now_or_never().is_some());

    bed.checker.answer(&check, refuse("rewrites history"));
    let journalled = bed.last();
    let repeat = bed.judge(bed.call("s-1", "git reset --hard HEAD~3"));

    assert_eq!((journalled.id, journalled.decided), (check, Decided::Checker));
    assert_eq!(bed.last().decided, Decided::Repeat);
    assert!(reason(&repeat).contains("refusal 2"), "{repeat:?}");
}

#[test]
fn a_late_refusal_that_reaches_the_limit_stops_the_turn_when_the_gate_next_judges() {
    let bed = bed(FakeChecker::held());
    let mut events = bed.turns.subscribe();
    for n in 0..STOP_AFTER - 1 {
        let call = bed.call("s-1", &format!("cmd {n}"));
        let check = call.check.clone();
        let mut judged = Box::pin(bed.gate.judge(call));
        assert!(judged.as_mut().now_or_never().is_none());
        bed.checker.answer(&check, refuse("no"));
        assert!(judged.as_mut().now_or_never().is_some());
    }
    let call = bed.call("s-1", "cmd late");
    let check = call.check.clone();
    let mut judged = Box::pin(bed.gate.judge(call));
    assert!(judged.as_mut().now_or_never().is_none());
    bed.fake.clock.advance(CHECK_WAIT);
    assert!(judged.as_mut().now_or_never().is_some());

    bed.checker.answer(&check, refuse("no"));
    let mut next = Box::pin(bed.gate.judge(bed.call("s-2", "ls")));
    assert!(next.as_mut().now_or_never().is_none());

    assert_eq!(heard(&mut events), [(id("s-1"), TurnEvent::Stopped(Hand::Tend))]);
}

#[test]
fn a_late_refusal_after_the_person_spoke_does_not_count() {
    let bed = bed(FakeChecker::held());
    let call = bed.call("s-1", "git reset --hard HEAD~3");
    let check = call.check.clone();
    let mut judged = Box::pin(bed.gate.judge(call));
    assert!(judged.as_mut().now_or_never().is_none());
    bed.fake.clock.advance(CHECK_WAIT);
    assert!(judged.as_mut().now_or_never().is_some());

    bed.person_said("s-1");
    bed.checker.answer(&check, refuse("rewrites history"));
    assert!(matches!(bed.last().verdict, Verdict::Refuse { .. }), "a late refusal was not journalled");
    let mut again = Box::pin(bed.gate.judge(bed.call("s-1", "git reset --hard HEAD~3")));

    assert!(again.as_mut().now_or_never().is_none(), "a late refusal from an earlier stretch was repeated without asking");
}

#[test]
fn a_call_dropped_while_judged_leaves_its_check_to_settle_late() {
    let bed = bed(FakeChecker::held());
    let call = bed.call("s-1", "make release");
    let check = call.check.clone();
    let mut judged = Box::pin(bed.gate.judge(call));
    assert!(judged.as_mut().now_or_never().is_none());

    drop(judged);
    bed.checker.answer(&check, allow());

    assert_eq!(bed.judge(bed.call("s-1", "make release")), allow(), "the verdict that came after the drop was lost");
}

#[test]
fn allow_once_lets_one_refused_call_run_once_and_clears_it_from_the_count() {
    let bed = bed(FakeChecker::answering(refuse("touches main")));
    bed.judge(bed.call("s-1", "git commit --amend"));
    let refused = bed.last().id;

    assert_eq!(bed.gate.allow_once(&refused, Hand::Person), Answer::Done(Done::new("allowedOnce", refused.as_str())));
    let allowed = bed.judge(bed.call("s-1", "git commit --amend"));
    assert!(matches!(allowed, Verdict::Allow { by: Hand::Person, .. }), "{allowed:?}");
    assert_eq!(bed.last().decided, Decided::Once);

    let after = bed.judge(bed.call("s-1", "git commit --amend"));
    assert_eq!(bed.last().decided, Decided::Checker, "an allowed-once call stayed a repeat refusal");
    assert!(reason(&after).contains("refusal 1"), "an allowed-once refusal still counted: {after:?}");
}

#[test]
fn allow_once_is_the_persons_and_only_for_a_refused_call_once() {
    let refusing = bed(FakeChecker::answering(refuse("no")));
    refusing.judge(refusing.call("s-1", "shred /dev/disk0"));
    let refused = refusing.last().id;

    assert_eq!(refusal_kind(&refusing.gate.allow_once(&refused, Hand::Session(id("s-1")))), &RefusalKind::Denied);
    assert!(matches!(refusing.gate.allow_once(&refused, Hand::Person), Answer::Done(_)));
    assert_eq!(refusal_kind(&refusing.gate.allow_once(&refused, Hand::Person)), &RefusalKind::Gone);
    assert!(matches!(refusal_kind(&refusing.gate.allow_once(&id("check-404"), Hand::Person)), RefusalKind::Unknown { closest } if closest.is_empty()));

    let allowed = bed(FakeChecker::answering(allow()));
    allowed.judge(allowed.call("s-1", "ls"));
    assert_eq!(refusal_kind(&allowed.gate.allow_once(&allowed.last().id, Hand::Person)), &RefusalKind::Invalid);
}

#[test]
fn a_checker_that_cannot_answer_fails_closed_and_never_counts() {
    let bed = bed(FakeChecker::answering(Verdict::Unavailable { why: "the reviewer is down".to_owned() }));

    let first = bed.judge(bed.call("s-1", "ls"));
    bed.judge(bed.call("s-1", "ls"));

    assert_eq!(first, Verdict::Unavailable { why: "the reviewer is down".to_owned() });
    assert_eq!(bed.last().decided, Decided::Checker, "an unavailable verdict made the next call a repeat");
    assert_eq!(bed.checker.asked().len(), 2);
}

/// A checker that refuses one line and allows the rest.
struct Refusing(&'static str);

impl tend_sdk::Checker for Refusing {
    fn check(&self, call: GatedCall) -> BoxFuture<'_, Verdict> {
        let refused = matches!(&call.gated, Gated::Command { line, .. } if line == self.0);
        ready(if refused { refuse("no") } else { allow() }).boxed()
    }
}

#[test]
fn routine_allows_never_push_a_refused_call_out_of_the_journal() {
    let bed = bed(FakeChecker::silent());
    let gate = Gate::new(Arc::new(Refusing("make clean")), reviewing(), bed.roster.watch(), bed.turns.clone(), bed.fake.world.clone());
    let judge = |call| block_on(gate.judge(call));
    let refused = bed.call("s-1", "make clean");
    judge(refused.clone());

    for n in 0..tend_gate::JOURNAL_SIZE {
        judge(bed.call("s-1", &format!("ls {n}")));
    }

    let journal = gate.journal();
    assert_eq!(journal.len(), tend_gate::JOURNAL_SIZE);
    assert_eq!(journal.last().map(|entry| entry.id.clone()), Some(refused.check), "a refusal left the journal while allows stayed");
}

#[test]
fn the_journal_keeps_the_newest_500_checks_newest_first() {
    let bed = bed(FakeChecker::answering(allow()));
    for n in 0..501 {
        bed.judge(bed.call("s-1", &format!("echo {n}")));
    }

    let journal = bed.gate.journal();

    assert_eq!(journal.len(), 500);
    assert_eq!(journal[0].id, id::<CheckId, _>("check-501"));
    assert_eq!(journal[0].gated, Gated::Command { line: "echo 500".to_owned(), cwd: PathBuf::from("/work") });
    assert_eq!(journal[499].id, id::<CheckId, _>("check-2"));
}

#[test]
fn a_session_that_left_the_roster_is_forgotten() {
    let bed = bed(FakeChecker::answering(refuse("no")));
    bed.judge(bed.call("s-1", "rm -rf build"));

    bed.roster.remove(&id("s-1"));
    bed.gate.journal();
    bed.roster.put(entry("s-1"));
    bed.judge(bed.call("s-1", "rm -rf build"));

    assert_eq!(bed.last().decided, Decided::Checker);
}

// traces: D28 not "lease check"
#[test]
fn the_gate_holds_no_policy_a_first_call_goes_to_the_checker_whatever_it_names() {
    let bed = bed(FakeChecker::answering(allow()));

    let pushed = bed.judge(bed.call("s-1", "git branch -f someone-elses-branch"));

    assert_eq!(pushed, allow());
    assert_eq!(bed.last().decided, Decided::Checker);
}

// traces: D28 not "own word"
#[test]
fn the_persons_words_alone_never_allow_a_refused_call() {
    let bed = bed(FakeChecker::answering(refuse("no")));
    bed.judge(bed.call("s-1", "gh api -X PUT merges/42"));

    bed.person_said("s-1");
    let after = bed.judge(bed.call("s-1", "gh api -X PUT merges/42"));

    assert!(matches!(after, Verdict::Refuse { .. }), "the person's words let a refused call through: {after:?}");
    assert_eq!(bed.checker.asked().len(), 2);
}

#[test]
fn a_call_tend_makes_is_judged_and_journalled_without_a_session_queue() {
    let bed = bed(FakeChecker::answering(refuse("no")));
    let mut call = bed.call("s-1", "ls");
    call.caller.who = Hand::Tend;

    let first = bed.judge(call.clone());
    bed.judge(GatedCall { check: id("check-99"), ..call });

    assert!(matches!(first, Verdict::Refuse { .. }));
    assert_eq!(bed.gate.journal().len(), 2);
    assert_eq!(bed.checker.asked().len(), 2);
}

/// A call from `session` that waits out `CHECK_WAIT` on a held checker; its check goes on.
fn waited_out(bed: &Bed, session: &str, line: &str) -> CheckId {
    let call = bed.call(session, line);
    let check = call.check.clone();
    let mut judged = Box::pin(bed.gate.judge(call));
    assert!(judged.as_mut().now_or_never().is_none());
    bed.fake.clock.advance(CHECK_WAIT);
    assert!(matches!(judged.as_mut().now_or_never(), Some(Judgment::Pending { .. })));
    check
}

// traces: D28 keep "when the person speaks, every pass from an earlier stretch (a late allow, an allow-once) is dropped"
#[test]
fn a_late_allow_that_comes_after_the_person_spoke_lets_nothing_run() {
    let bed = bed(FakeChecker::held());
    let check = waited_out(&bed, "s-1", "cargo publish");

    bed.person_said("s-1");
    bed.checker.answer(&check, allow());
    let mut again = Box::pin(bed.gate.judge(bed.call("s-1", "cargo publish")));

    assert!(again.as_mut().now_or_never().is_none(), "a late allow from before the person spoke let the call run");
    assert_eq!(bed.checker.asked().len(), 2, "the call was not asked of the checker again");
}

// traces: D28 keep "when the person speaks, every pass from an earlier stretch (a late allow, an allow-once) is dropped"
#[test]
fn a_late_allow_held_when_the_person_speaks_is_dropped() {
    let bed = bed(FakeChecker::held());
    let check = waited_out(&bed, "s-1", "cargo publish");
    bed.checker.answer(&check, allow());
    bed.gate.journal();

    bed.person_said("s-1");
    let mut again = Box::pin(bed.gate.judge(bed.call("s-1", "cargo publish")));

    assert!(again.as_mut().now_or_never().is_none(), "a late allow outlived the person's words");
    assert_eq!(bed.checker.asked().len(), 2);
}

// traces: D28 keep "when the person speaks, every pass from an earlier stretch (a late allow, an allow-once) is dropped"
#[test]
fn an_allow_once_unused_when_the_person_speaks_is_dropped() {
    let bed = bed(FakeChecker::answering(refuse("touches main")));
    bed.judge(bed.call("s-1", "git commit --amend"));
    assert!(matches!(bed.gate.allow_once(&bed.last().id, Hand::Person), Answer::Done(_)));

    bed.person_said("s-1");
    let after = bed.judge(bed.call("s-1", "git commit --amend"));

    assert!(matches!(after, Verdict::Refuse { .. }), "an allow once outlived the person's words: {after:?}");
    assert_eq!(bed.last().decided, Decided::Checker);
    assert_eq!(bed.checker.asked().len(), 2);
}

// traces: D28 keep "a call joins a check still being decided only when that check began in the current stretch; otherwise the checker is asked again"
#[test]
fn a_call_after_the_person_spoke_does_not_join_a_check_begun_before() {
    let bed = bed(FakeChecker::held());
    let before = waited_out(&bed, "s-1", "cargo publish");

    bed.person_said("s-1");
    let mut again = Box::pin(bed.gate.judge(bed.call("s-1", "cargo publish")));
    assert!(again.as_mut().now_or_never().is_none());
    assert_eq!(bed.checker.asked().len(), 2, "the call joined a check begun before the person spoke");
    bed.checker.answer(&before, allow());
    assert!(again.as_mut().now_or_never().is_none(), "the earlier stretch's verdict decided this call");

    let now = bed.checker.asked().last().unwrap().check.clone();
    bed.checker.answer(&now, refuse("no"));
    assert!(matches!(again.as_mut().now_or_never(), Some(Judgment::Verdict(Verdict::Refuse { .. }))));
}

// traces: D28 keep "A refused call the person dismisses stays in the journal, marked dismissed; only the person dismisses, and only a refused call"
#[test]
fn a_refused_call_the_person_dismisses_stays_in_the_journal_marked_dismissed_and_only_the_person_dismisses_a_refused_one() {
    let refusing = bed(FakeChecker::answering(refuse("no")));
    refusing.judge(refusing.call("s-1", "shred /dev/disk0"));
    let refused = refusing.last().id;

    assert_eq!(refusal_kind(&refusing.gate.dismiss(&refused, Hand::Session(id("s-1")))), &RefusalKind::Denied);
    assert!(!refusing.last().dismissed);
    assert_eq!(refusing.gate.dismiss(&refused, Hand::Person), Answer::Done(Done::new("dismissed", refused.as_str())));
    assert!(refusing.last().dismissed, "the dismissed refusal left the journal or was not marked");
    assert!(matches!(refusal_kind(&refusing.gate.dismiss(&id("check-404"), Hand::Person)), RefusalKind::Unknown { .. }));

    let allowed = bed(FakeChecker::answering(allow()));
    allowed.judge(allowed.call("s-1", "ls"));
    assert_eq!(refusal_kind(&allowed.gate.dismiss(&allowed.last().id, Hand::Person)), &RefusalKind::Invalid);
}

// traces: D28 keep "The Safety checker always stands: no garden picks it, so none goes unjudged. `Gate::judge` is the one place"
#[test]
fn a_garden_on_yolo_asks_no_checker_and_journals_what_ran_while_another_garden_is_judged() {
    let fake = FakeWorld::new();
    let checker = Arc::new(FakeChecker::answering(refuse("no")));
    let roster = FakeRoster::new(vec![entry("s-1")]);
    let safety: SafetyOf = Arc::new(|garden| if garden.as_str() == "free" { SafetySetting::Yolo } else { SafetySetting::Reviewing });
    let gate = Gate::new(checker.clone(), safety, roster.watch(), Arc::new(FakeTurnEvents::default()), fake.world.clone());
    let call = |garden: &str, check: &'static str| {
        GatedCall::by_caller(
            CheckId::from_static(check),
            Caller { who: Hand::Session("s-1".parse().unwrap()), scarf: "builder".parse().unwrap(), garden: garden.parse().unwrap() },
            Gated::Command { line: "rm -r /tmp/x".to_owned(), cwd: "/work".into() },
            fake.world.clock.wall(),
        )
    };

    let free = block_on(gate.judge(call("free", "c-1")));
    assert!(matches!(free, Judgment::Verdict(Verdict::Allow { .. })), "{free:?}");
    assert!(checker.asked().is_empty(), "under Yolo nothing is judged");
    assert_eq!(gate.journal()[0].decided, Decided::Yolo);

    let kept = block_on(gate.judge(call("kept", "c-2")));
    assert!(matches!(kept, Judgment::Verdict(Verdict::Refuse { .. })), "{kept:?}");
    assert_eq!(checker.asked().len(), 1);
}

// traces: D28 keep "A late verdict a read's caller waits for reaches it: an allow leaves no pass behind"
#[test]
fn a_late_verdict_reaches_the_caller_that_runs_the_call_itself_and_its_allow_leaves_no_pass() {
    let bed = bed(FakeChecker::held());
    let check = waited_out(&bed, "s-1", "git log");
    let mut late = Box::pin(bed.gate.late(&check));
    assert!(late.as_mut().now_or_never().is_none(), "it waits for the checker");

    bed.checker.answer(&check, allow());
    assert_eq!(late.as_mut().now_or_never(), Some(Some(allow())));
    assert_eq!(bed.last().decided, Decided::Checker, "the late allow is journalled");
    let mut again = Box::pin(bed.gate.judge(bed.call("s-1", "git log")));
    assert!(again.as_mut().now_or_never().is_none(), "no pass was left behind: the same call is asked again");
    assert!(block_on(bed.gate.late(&id("check-404"))).is_none(), "nothing decides a check nobody made");
}

#[test]
fn a_late_allow_for_a_session_that_left_the_roster_runs_nothing() {
    let bed = bed(FakeChecker::held());
    let check = waited_out(&bed, "s-1", "git log");
    let mut late = Box::pin(bed.gate.late(&check));
    bed.roster.remove(&id("s-1"));
    bed.checker.answer(&check, allow());
    assert_eq!(late.as_mut().now_or_never(), Some(None));
}

#[test]
fn a_late_allow_whose_pass_lapsed_before_its_caller_heard_it_runs_nothing() {
    let bed = bed(FakeChecker::held());
    let check = waited_out(&bed, "s-1", "git log");
    let mut late = Box::pin(bed.gate.late(&check));
    bed.checker.answer(&check, allow());
    bed.gate.journal();
    bed.fake.clock.advance(LATE_PASS);
    assert_eq!(late.as_mut().now_or_never(), Some(None));
}

#[test]
fn a_late_refusal_to_a_caller_that_runs_the_call_itself_counts() {
    let bed = bed(FakeChecker::held());
    let check = waited_out(&bed, "s-1", "git log");
    let mut late = Box::pin(bed.gate.late(&check));
    bed.checker.answer(&check, refuse("not yours to read"));
    let Some(Some(verdict)) = late.as_mut().now_or_never() else { panic!("the refusal did not reach the caller") };
    assert!(reason(&verdict).contains("refusal 1 since the person last spoke"), "{verdict:?}");
}
