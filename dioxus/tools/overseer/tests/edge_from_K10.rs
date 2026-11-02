//! K10's edge into T14: a press made for the person is a call like any other, so it goes through
//! `Cx::call` (admission and the gate in the runtime) and is done only when the pressed tool's answer
//! is; cross-garden work, notes and asks go to the runtime's verbs with the caller's own hand, and
//! what the overseer remembers between calls lives in the store the runtime hands its toolset.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::str::FromStr;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use futures::FutureExt;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Condition, Cx, Done, Hand, Refusal, RefusalKind, Waits};

fn parse<T: FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap()
}

const HOME_TOOLS: [&str; 10] = [
    "overseer.stalls",
    "overseer.press",
    "overseer.cross_garden",
    "overseer.note",
    "overseer.raise_expired",
    "overseer.suggest_garden",
    "overseer.end_met",
    "fake.done",
    "fake.queued",
    "fake.refused",
];

/// A garden with the overseer, three pressable tools Home picks and one it does not, and the
/// number of times that one ran.
fn garden() -> (Garden, Cx, Arc<AtomicUsize>) {
    let ran = Arc::new(AtomicUsize::new(0));
    let counted = ran.clone();
    let pressable = fixture::toolset(vec![
        fixture::tool("fake.done", |_, _| async { Answer::Done(Done::new("merged", "pr-1")) }.boxed()),
        fixture::tool("fake.queued", |_, _| async { Answer::Queued(Condition { waits_for: "CI to finish".to_owned(), on: Waits::Authored }) }.boxed()),
        fixture::tool("fake.refused", |_, _| {
            async { Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "the PR has a red check".to_owned() }) }.boxed()
        }),
        fixture::tool("fake.unpicked", move |_, _| {
            counted.fetch_add(1, Ordering::SeqCst);
            async { Answer::Done(Done::new("ran", true)) }.boxed()
        }),
    ]);
    let home = fixture::scarf("home", &HOME_TOOLS, Vec::new());
    let builder = fixture::scarf("builder", &[], Vec::new());
    let garden = Garden::new(vec![tool_overseer::toolset(), pressable], vec![home, builder]);
    let cx = garden.wear_as(&parse("home"), Hand::Session(parse("home-1"))).unwrap();
    (garden, cx, ran)
}

fn call(cx: &Cx, tool: &str, input: Value) -> Answer {
    cx.call(&parse(tool), input).now_or_never().expect("an overseer tool answers at once")
}

fn press(cx: &Cx, tool: &str) -> Answer {
    call(cx, "overseer.press", json!({ "tool": tool, "input": {} }))
}

#[test]
fn a_press_goes_through_cx_call_so_a_tool_the_wearer_does_not_pick_is_refused_and_never_runs() {
    let (_garden, cx, ran) = garden();

    let answer = press(&cx, "fake.unpicked");

    assert!(matches!(&answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied), "{answer:?}");
    assert_eq!(ran.load(Ordering::SeqCst), 0);
}

#[test]
fn a_press_is_done_only_when_the_pressed_tools_answer_is() {
    let (_garden, cx, _) = garden();

    assert!(matches!(press(&cx, "fake.done"), Answer::Done(_)));
    let queued = press(&cx, "fake.queued");
    assert!(!matches!(queued, Answer::Done(_)), "a queued press is not done: {queued:?}");
    let refused = press(&cx, "fake.refused");
    assert!(matches!(&refused, Answer::Refused(refusal) if refusal.why.contains("red check")), "{refused:?}");
}

#[test]
fn cross_garden_work_reaches_the_role_in_the_named_garden_with_the_overseers_hand() {
    let (garden, cx, _) = garden();
    garden.bind(parse("work"), parse("builder"), parse("builder"));

    let answer = call(
        &cx,
        "overseer.cross_garden",
        json!({ "garden": "work", "role": "builder", "title": "Fix the flaky test", "brief": "The login test fails one run in five; find why and fix it." }),
    );

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    let hand_offs = garden.record().hand_offs;
    assert_eq!(hand_offs.len(), 1, "{hand_offs:?}");
    assert_eq!(hand_offs[0].garden, parse("work"));
    assert_eq!(hand_offs[0].to, parse("builder"));
    assert_eq!(hand_offs[0].by, Hand::Session(parse("home-1")));
}

#[test]
fn a_note_is_drawn_with_the_overseers_hand() {
    let (garden, cx, _) = garden();

    let answer = call(&cx, "overseer.note", json!({ "kind": "steppedIn", "text": "Merged the docs PR while you were out." }));

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    let draws = garden.record().draws;
    assert_eq!(draws.len(), 1, "{draws:?}");
    assert_eq!(draws[0].by, Hand::Session(parse("home-1")));
}

#[test]
fn a_stall_already_asked_about_is_remembered_across_calls_and_not_asked_again() {
    let (garden, cx, _) = garden();
    let stalls = json!({
        "reason": "CI never started",
        "items": [{ "item": "pr-1", "why": "no check run after 30 min", "tried": "re-ran the workflow" }],
        "options": [
            { "label": "Wait", "consequence": "Nothing moves until CI starts.", "lean": true },
            { "label": "Merge anyway", "consequence": "The PR lands untested.", "lean": false }
        ]
    });

    let first = call(&cx, "overseer.stalls", stalls.clone());
    assert!(matches!(first, Answer::Queued(_) | Answer::Done(_)), "{first:?}");
    call(&cx, "overseer.stalls", stalls);

    assert_eq!(garden.record().asks.len(), 1, "{:?}", garden.record().asks);
}
