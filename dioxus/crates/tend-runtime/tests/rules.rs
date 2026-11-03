//! Rule runs: each one wakes on its wearer's events, is bounded by a deadline, names the step it
//! waits on, and ends `Crashed` when it panics while every other run goes on.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use common::*;
use futures::FutureExt;
use futures::future::{join, ready};
use serde_json::json;
use tend_runtime::{RUN_DEADLINE, SLOW_STEP};
use tend_sdk::testing::{FakeJudge, fixture};
use tend_sdk::{BoxFuture, Control, Cx, Event, EventKind, Outcome, RefusalKind, Rule, RuleId, SettingDecl, Tool};

/// A tool that answers once `after` has passed on the world's clock.
fn slow(after: Duration) -> std::sync::Arc<dyn Tool> {
    fixture::tool("slow", move |cx, _| {
        let world = cx.world().clone();
        async move {
            world.timers.sleep_until(world.clock.now() + after).await;
            done("waited", json!(after.as_secs()))
        }
        .boxed()
    })
}

fn waits_on_slow() -> std::sync::Arc<dyn tend_sdk::Rule> {
    fixture::rule("watch", &[EventKind::Started], |cx, _| async move { cx.call(&id("slow"), json!({})).await.into() }.boxed())
}

/// Runs the `watch` rule on a tool that answers after 40 s, moving the clock 31 s and then 10 s.
fn a_forty_second_step() -> (Vec<(tend_sdk::RuleId, Outcome)>, Vec<String>) {
    let bed = bed(vec![slow(Duration::from_secs(40))], vec![scarf("watcher", &["slow"], vec![waits_on_slow()])], FakeJudge::answering(allow()));
    let _on = automations_on(&bed);
    let clock = bed.fake.clock.clone();
    let advance = async move {
        yield_now().await;
        clock.advance(Duration::from_secs(31));
        yield_now().await;
        clock.advance(Duration::from_secs(10));
    };
    let ((ran, ()), logs) = logged(|| run(join(bed.runtime.emit(&caller("s-1", "watcher"), Event::Started), advance)));
    (ran, logs)
}

// traces: D3 keep "A rule run's steps are named: a step past 30 s logs one line naming it and keeps waiting"
#[test]
fn a_step_past_thirty_seconds_logs_one_line_naming_it_and_keeps_waiting() {
    let (ran, logs) = a_forty_second_step();

    assert_eq!(ran, vec![(id("watch"), Outcome::Settled)], "the run stopped waiting on its slow step");
    let named = lines(&logs, "WARN", "calling slow waited past 30 s");
    assert_eq!(named.len(), 1, "{logs:?}");
    assert!(named[0].contains("rule watch of watcher"), "{named:?}");
}

// traces: D3 keep "a slow run logs its slowest steps"
#[test]
fn a_slow_run_logs_its_slowest_steps_when_it_ends() {
    let (_, logs) = a_forty_second_step();

    let slowest = lines(&logs, "WARN", "rule watch of watcher on Started took 41 s");
    assert_eq!(slowest.len(), 1, "{logs:?}");
    assert!(slowest[0].contains("calling slow (41 s)"), "{slowest:?}");
}

#[test]
fn a_quick_run_logs_nothing() {
    let bed = bed(vec![slow(Duration::from_secs(5))], vec![scarf("watcher", &["slow"], vec![waits_on_slow()])], FakeJudge::answering(allow()));
    let _on = automations_on(&bed);
    let clock = bed.fake.clock.clone();
    let advance = async move {
        yield_now().await;
        clock.advance(SLOW_STEP - Duration::from_secs(1));
    };

    let ((ran, ()), logs) = logged(|| run(join(bed.runtime.emit(&caller("s-1", "watcher"), Event::Started), advance)));

    assert_eq!(ran, vec![(id("watch"), Outcome::Settled)]);
    assert!(logs.is_empty(), "{logs:?}");
}

// traces: D3 keep "Every rule run has a deadline; a run past it is cancelled and logged once, naming the rule, step and item"
// traces: D3 keep "an overrun names the step it was at"
#[test]
fn a_run_past_its_deadline_is_cancelled_and_logged_once_naming_rule_step_and_item() {
    let retries = fixture::rule("retry", &[EventKind::Started], |cx, _| {
        async move {
            loop {
                cx.call(&id("slow"), json!({})).await;
            }
        }
        .boxed()
    });
    let bed = bed(vec![slow(Duration::from_secs(3600))], vec![scarf("watcher", &["slow"], vec![retries])], FakeJudge::answering(allow()));
    let _on = automations_on(&bed);
    let clock = bed.fake.clock.clone();
    let advance = async move {
        yield_now().await;
        clock.advance(RUN_DEADLINE);
    };

    let ((ran, ()), logs) = logged(|| run(join(bed.runtime.emit(&caller("s-1", "watcher"), Event::Started), advance)));

    let [(rule, Outcome::Failed(refusal))] = ran.as_slice() else { panic!("the run did not fail: {ran:?}") };
    assert_eq!(rule, &id::<tend_sdk::RuleId, _>("retry"));
    assert_eq!(refusal.kind, RefusalKind::Unreachable);
    let overran = lines(&logs, "WARN", "rule retry of watcher on Started waited past 180 s at calling slow");
    assert_eq!(overran.len(), 1, "{logs:?}");
    assert!(bed.runtime.runs().is_empty(), "the overrun run is still listed");
}

// traces: D3 keep "A rule or tool that panics (an undeclared setting, a wrong setting type) ends its run"
#[test]
fn a_rule_that_panics_crashes_logged_once_while_one_handing_on_a_panicked_call_fails_and_the_others_settle() {
    let wrong = fixture::rule("wrong", &[EventKind::Started], |cx, _| {
        let _limit = cx.setting::<u32>(&id("undeclared"));
        ready(Outcome::Settled).boxed()
    });
    let typed = fixture::rule("typed", &[EventKind::Started], |cx, _| {
        let _quiet = cx.setting::<u32>(&id("quiet"));
        ready(Outcome::Settled).boxed()
    });
    let relays = fixture::rule("relays", &[EventKind::Started], |cx, _| async move { cx.call(&id("reads"), json!({})).await.into() }.boxed());
    let fine = fixture::rule("fine", &[EventKind::Started], |cx, _| {
        cx.store().put("ran", json!(true)).unwrap();
        ready(Outcome::Settled).boxed()
    });
    let reads = fixture::tool("reads", |cx, _| {
        let limit: u32 = cx.setting(&id("undeclared")).unwrap();
        ready(done("limit", json!(limit))).boxed()
    });
    let mut worker = scarf("worker", &["reads"], vec![wrong, typed, relays, fine]);
    worker.settings = vec![SettingDecl { id: id("quiet"), label: "quiet".to_owned(), default: json!(true), control: Control::Toggle }];
    let bed = bed(vec![reads], vec![worker], FakeJudge::answering(allow()));
    let _on = automations_on(&bed);

    let (ran, logs) = logged(|| run(bed.runtime.emit(&caller("s-1", "worker"), Event::Started)));

    let [(first, Outcome::Crashed(undeclared)), (second, Outcome::Crashed(mistyped)), (third, Outcome::Failed(handed_on)), (fourth, Outcome::Settled)] =
        ran.as_slice()
    else {
        panic!("{ran:?}")
    };
    assert_eq!((first.as_str(), second.as_str(), third.as_str(), fourth.as_str()), ("wrong", "typed", "relays", "fine"));
    assert!(undeclared.contains("nothing declares the setting undeclared"), "{undeclared:?}");
    assert!(mistyped.contains("the setting quiet is declared as another type"), "{mistyped:?}");
    assert_eq!(handed_on.kind, RefusalKind::Unreachable, "{handed_on:?}");
    assert_eq!(lines(&logs, "ERROR", "rule wrong of worker on Started panicked").len(), 1, "{logs:?}");
    assert_eq!(lines(&logs, "ERROR", "rule typed of worker on Started panicked").len(), 1, "{logs:?}");
    assert_eq!(bed.runtime.cx(caller("s-2", "worker")).store().get("ran"), Some(json!(true)));
}

#[test]
fn a_rule_wakes_only_on_its_own_events_and_scarf() {
    let fine = fixture::rule("on-mail", &[EventKind::Mail], |_, _| ready(Outcome::Settled).boxed());
    let bed = bed(vec![], vec![scarf("worker", &[], vec![fine]), scarf("other", &[], vec![])], FakeJudge::answering(allow()));
    let mail = || Event::Mail { from: tend_sdk::Hand::Person, body: "hello".to_owned() };

    let heard = run(bed.runtime.emit(&caller("s-1", "worker"), mail()));
    let started = run(bed.runtime.emit(&caller("s-1", "worker"), Event::Started));
    let other = run(bed.runtime.emit(&caller("s-2", "other"), mail()));

    assert_eq!(heard, vec![(id("on-mail"), Outcome::Settled)]);
    assert!(started.is_empty() && other.is_empty());
}

#[test]
fn a_cancelled_run_ends_failed_gone_and_the_call_it_waited_on_with_it() {
    let waits = fixture::rule("waits", &[EventKind::Started], |cx, _| async move { cx.call(&id("slow"), json!({})).await.into() }.boxed());
    let bed = bed(vec![slow(Duration::from_secs(3600))], vec![scarf("worker", &["slow"], vec![waits])], FakeJudge::answering(allow()));
    let _on = automations_on(&bed);

    let cancel = async {
        let rule = bed.runtime.runs().into_iter().find(|(_, what)| what.starts_with("rule waits")).unwrap();
        bed.runtime.cancel(&rule.0)
    };
    let (ran, cancelled) = run(join(bed.runtime.emit(&caller("s-1", "worker"), Event::Started), cancel));

    assert!(cancelled);
    let [(_, Outcome::Failed(refusal))] = ran.as_slice() else { panic!("{ran:?}") };
    assert_eq!(refusal.kind, RefusalKind::Gone);
    assert!(bed.runtime.runs().is_empty(), "the call the run waited on outlived it");
}

/// A rule that waits `after` on the world's clock inside the step it names "reading the ledger".
fn reads_the_ledger(after: Duration) -> Arc<dyn Rule> {
    fixture::rule("ledger", &[EventKind::Started], move |cx, _| {
        async move {
            let world = cx.world().clone();
            cx.step("reading the ledger", world.timers.sleep_until(world.clock.now() + after)).await;
            Outcome::Settled
        }
        .boxed()
    })
}

// traces: D3 keep "A rule run's steps are named: a step past 30 s logs one line naming it and keeps waiting"
#[test]
fn a_step_the_rule_names_itself_logs_one_line_past_thirty_seconds_and_keeps_waiting() {
    let bed = bed(vec![], vec![scarf("holder", &[], vec![reads_the_ledger(Duration::from_secs(40))])], FakeJudge::answering(allow()));
    let clock = bed.fake.clock.clone();
    let advance = async move {
        yield_now().await;
        clock.advance(Duration::from_secs(31));
        yield_now().await;
        clock.advance(Duration::from_secs(10));
    };

    let ((ran, ()), logs) = logged(|| run(join(bed.runtime.emit(&caller("s-1", "holder"), Event::Started), advance)));

    assert_eq!(ran, vec![(id("ledger"), Outcome::Settled)]);
    assert_eq!(lines(&logs, "WARN", "rule ledger of holder on Started: reading the ledger waited past 30 s").len(), 1, "{logs:?}");
}

// traces: D3 keep "an overrun names the step it was at"
#[test]
fn an_overrun_names_the_step_the_rule_named() {
    let bed = bed(vec![], vec![scarf("holder", &[], vec![reads_the_ledger(Duration::from_secs(3600))])], FakeJudge::answering(allow()));
    let clock = bed.fake.clock.clone();
    let advance = async move {
        yield_now().await;
        clock.advance(RUN_DEADLINE);
    };

    let ((ran, ()), logs) = logged(|| run(join(bed.runtime.emit(&caller("s-1", "holder"), Event::Started), advance)));

    assert!(matches!(ran.as_slice(), [(_, Outcome::Failed(_))]), "{ran:?}");
    assert_eq!(lines(&logs, "WARN", "waited past 180 s at reading the ledger").len(), 1, "{logs:?}");
}

/// A rule that counts how often its wake-up kinds are read and how often it runs.
struct Counted {
    rule: Arc<dyn Rule>,
    reads: Arc<AtomicUsize>,
    runs: Arc<AtomicUsize>,
}

impl Rule for Counted {
    fn id(&self) -> RuleId {
        self.rule.id()
    }

    fn wakes_on(&self) -> &[EventKind] {
        self.reads.fetch_add(1, Ordering::SeqCst);
        self.rule.wakes_on()
    }

    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
        self.runs.fetch_add(1, Ordering::SeqCst);
        self.rule.run(cx, event)
    }
}

// traces: D3 keep "Settled assignments and receipts are indexed by route once per revision; a rule touches only its own route"
#[test]
fn rules_are_indexed_by_route_once_and_an_event_reads_and_runs_only_its_own_routes_rules() {
    let (reads, runs) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
    let note = |n: usize| -> Arc<dyn Rule> {
        let rule = fixture::rule(&format!("note-{n}"), &[EventKind::Started, EventKind::Started], |cx, _| {
            cx.store().put(cx.caller().scarf.as_str(), json!(true)).unwrap();
            ready(Outcome::Settled).boxed()
        });
        Arc::new(Counted { rule, reads: reads.clone(), runs: runs.clone() })
    };
    let scarves = (0..300).map(|s| scarf(&format!("route-{s}"), &[], (0..11).map(note).collect())).collect();
    let bed = bed(vec![], scarves, FakeJudge::answering(allow()));
    assert_eq!(reads.load(Ordering::SeqCst), 3300, "the table did not read each rule's wake-ups once when built");

    let ran: Vec<_> = (0..50).flat_map(|_| run(bed.runtime.emit(&caller("s-1", "route-7"), Event::Started))).collect();

    assert_eq!(reads.load(Ordering::SeqCst), 3300, "an event read the rules again");
    assert_eq!(ran.len(), 50 * 11, "a rule ran twice for one event, or not at all");
    assert_eq!(runs.load(Ordering::SeqCst), 50 * 11, "a rule of another route ran");
    assert_eq!(bed.runtime.cx(caller("s-2", "route-7")).store().keys(), vec!["route-7".to_owned()]);
    assert!(bed.runtime.cx(caller("s-3", "route-8")).store().keys().is_empty(), "a rule touched another route's store");
}
