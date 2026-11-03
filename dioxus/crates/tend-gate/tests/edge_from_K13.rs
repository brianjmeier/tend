//! K13's edge into D28: what S17 (the safety-gate scarf, whose `check` rule answers the gate's
//! judge event) needs of the gate in front of it. Written from the cards alone.

#![allow(clippy::expect_used)]

use std::future::Future;
use std::pin::{Pin, pin};
use std::str::FromStr;
use std::sync::Arc;
use std::task::{Context, Poll};

use futures::executor::block_on;
use futures::stream::BoxStream;
use futures::{FutureExt, StreamExt, poll};
use tend_gate::{CHECK_WAIT, Decided, Gate, STOP_AFTER};
use tend_programs::{FakeTurnEvents, TurnEvent, TurnEvents};
use tend_sdk::testing::{FakeChecker, FakeRoster, FakeWorld};
use tend_sdk::{Answer, Caller, Gated, GatedCall, Hand, Judgment, MachineId, RefusalKind, RosterEntry, SessionId, Verdict, WorkState, World};

fn id<T: FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().expect("a test id")
}

fn entry(name: &str) -> RosterEntry {
    RosterEntry {
        id: id(name),
        callsign: format!("{name}-sign"),
        scarf: id("builder"),
        garden: id("g1"),
        host: MachineId::parse("mac").expect("a machine"),
        worktree: None,
        state: WorkState::Idle,
        parent: None,
    }
}

fn call(session: &str, check: &str, line: &str) -> GatedCall {
    GatedCall {
        check: id(check),
        caller: Caller { who: Hand::Session(id(session)), scarf: id("builder"), garden: id("g1") },
        gated: Gated::Command { line: line.to_owned(), cwd: format!("/work/{session}").into() },
        at: FakeWorld::START,
    }
}

fn refuse(reason: &str) -> Verdict {
    Verdict::Refuse { reason: reason.to_owned(), by: Hand::Session(id("r1")) }
}

struct Bench {
    w: FakeWorld,
    checker: Arc<FakeChecker>,
    turns: Arc<FakeTurnEvents>,
    heard: BoxStream<'static, (SessionId, TurnEvent)>,
    gate: Gate,
}

fn bench(checker: FakeChecker) -> Bench {
    let w = World::fake();
    let checker = Arc::new(checker);
    let turns = Arc::new(FakeTurnEvents::default());
    let heard = turns.subscribe();
    let roster = FakeRoster::new(vec![entry("s1"), entry("s2")]);
    let gate = Gate::new(checker.clone(), Arc::new(|_| tend_sdk::wire::SafetySetting::Reviewing), roster.watch(), turns.clone(), w.world.clone());
    Bench { w, checker, turns, heard, gate }
}

impl Bench {
    /// Every turn event sent since the last look.
    fn stops(&mut self) -> Vec<(SessionId, TurnEvent)> {
        let mut seen = Vec::new();
        while let Some(Some(event)) = self.heard.next().now_or_never() {
            seen.push(event);
        }
        seen.into_iter().filter(|(_, event)| matches!(event, TurnEvent::Stopped(_))).collect()
    }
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

#[test]
fn the_checker_hears_the_call_as_gated_and_its_verdict_is_the_judgment_journalled() {
    let b = bench(FakeChecker::answering(Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Session(id("r1")), words: None }));

    let judged = block_on(b.gate.judge(call("s1", "chk-1", "git status")));

    assert_eq!(judged, Judgment::Verdict(Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Session(id("r1")), words: None }));
    assert_eq!(b.checker.asked(), vec![call("s1", "chk-1", "git status")]);
    let journal = b.gate.journal();
    assert_eq!(journal.len(), 1);
    assert_eq!(journal[0].id, id("chk-1"));
    assert_eq!(journal[0].verdict, Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Session(id("r1")), words: None });
    assert_eq!(journal[0].decided, Decided::Checker);
}

// D28 Must keep (devbox report 31): S17's reviewer is not asked twice for a call it refused in
// this stretch of the person's words, and is asked again once the person speaks.
#[test]
fn a_refused_call_is_refused_again_without_the_checker_until_the_person_speaks() {
    let b = bench(FakeChecker::answering(refuse("discards the work")));

    let first = block_on(b.gate.judge(call("s1", "chk-1", "git reset --hard")));
    let repeat = block_on(b.gate.judge(call("s1", "chk-2", "git reset --hard")));

    assert!(matches!(first, Judgment::Verdict(Verdict::Refuse { .. })), "{first:?}");
    assert!(matches!(repeat, Judgment::Verdict(Verdict::Refuse { .. })), "{repeat:?}");
    assert_eq!(b.checker.asked().len(), 1);
    assert_eq!(b.gate.journal()[0].decided, Decided::Repeat);

    b.turns.send(id("s1"), TurnEvent::PersonSaid);
    let after = block_on(b.gate.judge(call("s1", "chk-3", "git reset --hard")));

    assert!(matches!(after, Judgment::Verdict(Verdict::Refuse { .. })), "{after:?}");
    assert_eq!(b.checker.asked().len(), 2, "after the person spoke the reviewer is asked again");
}

// S17 runs one reviewer per session: the gate hands it one of that session's calls at a time.
#[test]
fn a_session_is_judged_one_call_at_a_time_and_other_sessions_do_not_wait() {
    let b = bench(FakeChecker::held());

    block_on(async {
        let mut first = pin!(b.gate.judge(call("s1", "chk-1", "ls")));
        let mut second = pin!(b.gate.judge(call("s1", "chk-2", "pwd")));
        let mut other = pin!(b.gate.judge(call("s2", "chk-3", "ls")));
        assert!(poll!(first.as_mut()).is_pending());
        assert!(poll!(second.as_mut()).is_pending());
        assert!(poll!(other.as_mut()).is_pending());
        let asked: Vec<String> = b.checker.asked().iter().map(|c| c.check.to_string()).collect();
        assert_eq!(asked, vec!["chk-1", "chk-3"]);

        assert!(b.checker.answer(&id("chk-1"), Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Tend, words: None }));
        assert!(matches!(first.await, Judgment::Verdict(Verdict::Allow { .. })));
        assert!(poll!(second.as_mut()).is_pending());
        let asked: Vec<String> = b.checker.asked().iter().map(|c| c.check.to_string()).collect();
        assert_eq!(asked, vec!["chk-1", "chk-3", "chk-2"]);
    });
}

// A Safety reviewer can take longer than the wait: the call answers pending (never refused, never
// unavailable), and the verdict that lands later decides the agent's next identical call.
#[test]
fn past_the_wait_a_call_is_pending_and_a_late_allow_lets_the_same_call_through() {
    let b = bench(FakeChecker::held());

    let judged = block_on(async {
        let judge = b.gate.judge(call("s1", "chk-1", "rm -r build"));
        let clock = async {
            while b.w.clock.sleeping() == 0 {
                YieldNow(false).await;
            }
            b.w.clock.advance(CHECK_WAIT);
        };
        futures::join!(judge, clock).0
    });
    assert!(matches!(judged, Judgment::Pending { .. }), "{judged:?}");

    assert!(b.checker.answer(&id("chk-1"), Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Session(id("r1")), words: None }));
    let retried = block_on(b.gate.judge(call("s1", "chk-2", "rm -r build")));

    assert_eq!(retried, Judgment::Verdict(Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Session(id("r1")), words: None }));
    assert_eq!(b.checker.asked().len(), 1, "the late verdict decided the retry");
}

#[test]
fn the_refusal_that_reaches_the_limit_stops_the_turn_by_tend() {
    let mut b = bench(FakeChecker::answering(refuse("not in this change")));

    for n in 1..STOP_AFTER {
        let judged = block_on(b.gate.judge(call("s1", &format!("chk-{n}"), &format!("cmd {n}"))));
        assert!(matches!(judged, Judgment::Verdict(Verdict::Refuse { .. })), "{judged:?}");
    }
    assert!(b.stops().is_empty(), "below the limit the turn runs on");

    let last = block_on(b.gate.judge(call("s1", "chk-last", "cmd last")));

    assert!(matches!(last, Judgment::Verdict(Verdict::Refuse { .. })), "{last:?}");
    assert_eq!(b.stops(), vec![(id("s1"), TurnEvent::Stopped(Hand::Tend))]);
}

#[test]
fn allow_once_is_the_persons_alone_and_lets_the_same_call_through_once() {
    let b = bench(FakeChecker::answering(refuse("deletes the database")));
    let refused = block_on(b.gate.judge(call("s1", "chk-1", "dropdb app")));
    assert!(matches!(refused, Judgment::Verdict(Verdict::Refuse { .. })), "{refused:?}");

    let by_agent = b.gate.allow_once(&id("chk-1"), Hand::Session(id("s1")));
    assert!(matches!(by_agent, Answer::Refused(_)), "{by_agent:?}");
    let by_person = b.gate.allow_once(&id("chk-1"), Hand::Person);
    assert!(matches!(by_person, Answer::Done(_)), "{by_person:?}");

    let allowed = block_on(b.gate.judge(call("s1", "chk-2", "dropdb app")));
    assert!(matches!(allowed, Judgment::Verdict(Verdict::Allow { by: Hand::Person, .. })), "{allowed:?}");
    assert_eq!(b.gate.journal()[0].decided, Decided::Once);
    assert_eq!(b.checker.asked().len(), 1);

    let again = b.gate.allow_once(&id("chk-1"), Hand::Person);
    assert!(matches!(&again, Answer::Refused(r) if r.kind == RefusalKind::Gone), "{again:?}");
    let next = block_on(b.gate.judge(call("s1", "chk-3", "dropdb app")));
    assert!(matches!(next, Judgment::Verdict(Verdict::Refuse { .. })), "{next:?}");
    assert_eq!(b.checker.asked().len(), 2, "the pass was used once");
}

// S17 reports an outage once; the gate fails closed on it and never counts it as a refusal.
#[test]
fn an_unavailable_checker_fails_closed_and_never_counts_toward_a_stop() {
    let mut b = bench(FakeChecker::answering(Verdict::Unavailable { why: "no reviewer".to_owned() }));

    for n in 0..=STOP_AFTER {
        let judged = block_on(b.gate.judge(call("s1", &format!("chk-{n}"), "make deploy")));
        assert!(matches!(judged, Judgment::Verdict(Verdict::Unavailable { .. })), "{judged:?}");
    }

    assert_eq!(b.checker.asked().len(), STOP_AFTER + 1, "an outage is never repeated as a refusal");
    assert!(b.stops().is_empty());
}

/// Lets the other futures in a join run until `ready` holds; panics past a bound, so a gate that
/// never gets there fails the test instead of hanging it.
async fn until(ready: impl Fn() -> bool) {
    for _ in 0..10_000 {
        if ready() {
            return;
        }
        YieldNow(false).await;
    }
    panic!("the gate never got there");
}

/// Judges `c` while the clock passes `CHECK_WAIT`, so a held check answers pending.
fn pending_past_the_wait(b: &Bench, c: GatedCall) -> Judgment {
    block_on(async {
        let clock = async {
            until(|| b.w.clock.sleeping() > 0).await;
            b.w.clock.advance(CHECK_WAIT);
        };
        futures::join!(b.gate.judge(c), clock).0
    })
}

fn allow_by_reviewer() -> Verdict {
    Verdict::Allow { reason: "fits the work".to_owned(), by: Hand::Session(id("r1")), words: None }
}

/// Judges `c` while S17's reviewer, once the gate has asked about `c`, settles it with `v`.
fn judged_by_reviewer(b: &Bench, c: GatedCall, v: Verdict) -> Judgment {
    let check = c.check.clone();
    block_on(async {
        let reviewer = async {
            until(|| b.checker.asked().iter().any(|asked| asked.check == check)).await;
            assert!(b.checker.answer(&check, v));
        };
        futures::join!(b.gate.judge(c), reviewer).0
    })
}

// D28 Must keep (stretch): S17's reviewer allows a call it was asked about before the person
// spoke, and the allow lands after the person's words: it lets nothing run in the new stretch,
// and the reviewer is asked again.
#[test]
fn a_late_allow_that_lands_after_the_person_spoke_lets_nothing_run_and_the_reviewer_is_asked_again() {
    let b = bench(FakeChecker::held());
    let judged = pending_past_the_wait(&b, call("s1", "chk-1", "rm -r build"));
    assert!(matches!(judged, Judgment::Pending { .. }), "{judged:?}");

    b.turns.send(id("s1"), TurnEvent::PersonSaid);
    assert!(b.checker.answer(&id("chk-1"), allow_by_reviewer()));
    let retried = judged_by_reviewer(&b, call("s1", "chk-2", "rm -r build"), refuse("the person asked to keep build"));

    assert!(matches!(retried, Judgment::Verdict(Verdict::Refuse { .. })), "{retried:?}");
}

// D28 Must keep (stretch): a late allow already held as a pass when the person speaks is dropped.
#[test]
fn a_late_allow_held_when_the_person_speaks_is_dropped_and_the_reviewer_is_asked_again() {
    let b = bench(FakeChecker::held());
    let judged = pending_past_the_wait(&b, call("s1", "chk-1", "rm -r build"));
    assert!(matches!(judged, Judgment::Pending { .. }), "{judged:?}");
    assert!(b.checker.answer(&id("chk-1"), allow_by_reviewer()));
    // The person reads the journal before they speak, so the gate has heard the allow by then.
    let _ = b.gate.journal();

    b.turns.send(id("s1"), TurnEvent::PersonSaid);
    let retried = judged_by_reviewer(&b, call("s1", "chk-2", "rm -r build"), refuse("the person asked to keep build"));

    assert!(matches!(retried, Judgment::Verdict(Verdict::Refuse { .. })), "{retried:?}");
}

// D28 Must keep (stretch): the person's allow once, unused when they speak again, is dropped; S17
// judges the call afresh.
#[test]
fn an_allow_once_unused_when_the_person_speaks_is_dropped_and_the_checker_judges_again() {
    let b = bench(FakeChecker::answering(refuse("deletes the database")));
    let refused = block_on(b.gate.judge(call("s1", "chk-1", "dropdb app")));
    assert!(matches!(refused, Judgment::Verdict(Verdict::Refuse { .. })), "{refused:?}");
    assert!(matches!(b.gate.allow_once(&id("chk-1"), Hand::Person), Answer::Done(_)));

    b.turns.send(id("s1"), TurnEvent::PersonSaid);
    let next = block_on(b.gate.judge(call("s1", "chk-2", "dropdb app")));

    assert!(matches!(next, Judgment::Verdict(Verdict::Refuse { by: Hand::Session(_), .. })), "{next:?}");
    assert_eq!(b.checker.asked().len(), 2, "the checker judged the call again");
}

// D28 Must keep (stretch): the same call made again after the person spoke does not join the check
// S17 began before; that check's late refusal does not decide it.
#[test]
fn a_call_after_the_person_spoke_is_its_own_check_and_the_earlier_late_refusal_does_not_decide_it() {
    let b = bench(FakeChecker::held());
    let judged = pending_past_the_wait(&b, call("s1", "chk-1", "rm -r build"));
    assert!(matches!(judged, Judgment::Pending { .. }), "{judged:?}");

    b.turns.send(id("s1"), TurnEvent::PersonSaid);
    let retried = block_on(async {
        let reviewer = async {
            assert!(b.checker.answer(&id("chk-1"), refuse("discards the build")));
            until(|| b.checker.asked().iter().any(|asked| asked.check == id("chk-2"))).await;
            assert!(b.checker.answer(&id("chk-2"), allow_by_reviewer()));
        };
        futures::join!(b.gate.judge(call("s1", "chk-2", "rm -r build")), reviewer).0
    });

    assert_eq!(retried, Judgment::Verdict(allow_by_reviewer()));
}
