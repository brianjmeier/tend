//! The overseer tools in a fake garden: the Home Tendy's session and the tools it presses.

use std::time::Duration;

use futures::FutureExt;
use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::wire::{Condition, Done, Note, Waits};
use tend_sdk::{Answer, Asker, Cx, GardensCall, Hand, Refusal, RefusalKind, ToolId, View};

fn id<T: std::str::FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap_or_else(|error| panic!("{error:?}"))
}

const OVERSEER: [&str; 8] = [
    "overseer.stalls",
    "overseer.press",
    "overseer.cross_garden",
    "overseer.note",
    "overseer.raise_expired",
    "overseer.suggest_garden",
    "overseer.end_met",
    "overseer.garden",
];

fn garden() -> (Garden, Cx) {
    let pressed = fixture::toolset(vec![
        fixture::tool("pr.merge", |_, _| async { Answer::Done(Done::new("merged", 42)) }.boxed()),
        fixture::tool("pr.fix", |_, _| async { Answer::Queued(Condition { waits_for: "a fixer to start".to_owned(), on: Waits::Authored }) }.boxed()),
        fixture::tool("pr.push", |_, _| {
            async { Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "an ADR PR is pushed from its desk".to_owned() }) }.boxed()
        }),
    ]);
    let picks: Vec<&str> = OVERSEER.into_iter().chain(["pr.merge", "pr.fix", "pr.push"]).collect();
    let garden =
        Garden::new(vec![tool_overseer::toolset(), pressed], vec![fixture::scarf("home", &picks, Vec::new()), fixture::scarf("planner", &[], Vec::new())]);
    let cx = garden.wear(&id("home")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    (garden, cx)
}

fn call(cx: &Cx, tool: &str, input: Value) -> Answer {
    block_on(cx.call(&id::<ToolId>(tool), input))
}

fn done(answer: Answer) -> serde_json::Map<String, Value> {
    match answer {
        Answer::Done(done) => done.fields().clone(),
        other => panic!("expected done, got {other:?}"),
    }
}

fn options() -> Value {
    json!([
        { "label": "Retry the lane", "consequence": "a fresh fixer starts on each", "lean": true },
        { "label": "Leave them", "consequence": "they stay stuck", "lean": false }
    ])
}

fn stall(item: &str, why: &str) -> Value {
    json!({ "item": item, "why": why, "tried": "retried the lane twice" })
}

fn session(cx: &Cx) -> String {
    match &cx.caller().who {
        Hand::Session(session) => session.as_str().to_owned(),
        other => panic!("{other:?}"),
    }
}

// traces: T14 not "Leads per station"
#[test]
fn stalls_from_every_garden_are_one_ask_per_reason_listing_each_item_why_and_what_was_tried() {
    let (garden, cx) = garden();
    let red =
        json!({ "reason": "CI red at head", "items": [stall("tend#42", "lint fails"), stall("backlog THE-7", "spec check fails")], "options": options() });
    assert_eq!(done(call(&cx, "overseer.stalls", red))["items"], json!(["tend#42", "backlog THE-7"]));
    done(call(&cx, "overseer.stalls", json!({ "reason": "review bot over budget", "items": [stall("tend#43", "no approval")], "options": options() })));
    let asks = garden.record().asks;
    assert_eq!(asks.len(), 2);
    assert_eq!(
        asks[0].context,
        "2 stalled: CI red at head\n- tend#42: lint fails (tried: retried the lane twice)\n- backlog THE-7: spec check fails (tried: retried the lane twice)"
    );
    assert_eq!(Asker::of(&cx.caller().who), Some(asks[0].from.clone()));
    assert_eq!(asks[0].answer_by, FakeWorld::START.checked_add(Duration::from_secs(24 * 3600)).unwrap_or_else(|error| panic!("{error}")));
}

#[test]
fn an_item_already_on_its_reasons_ask_is_not_asked_again_and_a_new_one_gets_an_ask_of_its_own() {
    let (garden, cx) = garden();
    let ask = |items: Value| call(&cx, "overseer.stalls", json!({ "reason": "CI red at head", "items": items, "options": options() }));
    done(ask(json!([stall("tend#42", "lint fails")])));
    assert_eq!(done(ask(json!([stall("tend#42", "lint fails")])))["asked"], Value::Null);
    assert_eq!(done(ask(json!([stall("tend#42", "lint fails"), stall("tend#44", "tests fail")])))["items"], json!(["tend#44"]));
    let asks = garden.record().asks;
    assert_eq!(asks.len(), 2);
    assert!(asks[1].context.starts_with("1 stalled") && !asks[1].context.contains("tend#42"), "{}", asks[1].context);
}

#[test]
fn a_stall_ask_with_two_leaning_options_is_refused_and_asks_nothing() {
    let (garden, cx) = garden();
    let leaning = json!([{ "label": "a", "consequence": "x", "lean": true }, { "label": "b", "consequence": "y", "lean": true }]);
    let answer = call(&cx, "overseer.stalls", json!({ "reason": "CI red", "items": [stall("tend#42", "lint")], "options": leaning }));
    assert!(matches!(answer, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })), "{answer:?}");
    assert!(garden.record().asks.is_empty());
}

#[test]
fn a_press_is_done_only_when_its_answer_says_so() {
    let (_garden, cx) = garden();
    let pressed = done(call(&cx, "overseer.press", json!({ "tool": "pr.merge", "input": { "pr": 42 } })));
    assert_eq!((pressed["merged"].clone(), pressed["said"].clone()), (json!(42), json!("pr.merge is done.")));
    let Answer::Queued(waits) = call(&cx, "overseer.press", json!({ "tool": "pr.fix", "input": { "pr": 42 } })) else { panic!("a queued press reported done") };
    assert_eq!(waits.waits_for, "pr.fix is not done yet: it waits for a fixer to start");
    let Answer::Refused(refused) = call(&cx, "overseer.press", json!({ "tool": "pr.push", "input": { "pr": 42 } })) else {
        panic!("a refused press reported done")
    };
    assert_eq!((refused.kind, refused.why), (RefusalKind::Denied, "pr.push was refused: an ADR PR is pushed from its desk".to_owned()));
}

#[test]
fn work_for_another_garden_goes_to_the_role_that_garden_binds_and_waits_while_nobody_holds_it_there() {
    let (garden, cx) = garden();
    let work = json!({ "garden": "backlog", "role": "planner", "title": "File the follow-up from tend#42", "brief": "Brian asked for a ticket: the lint rule misses generated files." });
    garden.bind(cx.caller().garden.clone(), id("planner"), id("planner"));
    let Answer::Queued(waits) = call(&cx, "overseer.cross_garden", work.clone()) else { panic!("handed to the overseer's own garden's planner") };
    assert!(waits.waits_for.contains("planner") && waits.waits_for.contains("backlog"), "{}", waits.waits_for);
    garden.bind(id("backlog"), id("planner"), id("planner"));
    assert_eq!(done(call(&cx, "overseer.cross_garden", work))["handedTo"], json!("planner"));
    let handed = garden.record().hand_offs;
    assert_eq!(
        (handed[0].garden.as_str(), handed[0].work.title.as_str(), handed[0].by.clone()),
        ("backlog", "File the follow-up from tend#42", cx.caller().who.clone())
    );
    let empty = call(&cx, "overseer.cross_garden", json!({ "garden": "backlog", "role": "planner", "title": "x", "brief": " " }));
    assert!(matches!(empty, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })));
}

#[test]
fn a_stepped_in_note_naming_a_garden_is_kept_on_that_gardens_board() {
    let (garden, cx) = garden();
    done(call(&cx, "overseer.note", json!({ "kind": "steppedIn", "text": "Merged it into BIL-36.", "garden": "billing" })));
    let said = garden.record().gardens;
    let [(_, tend_sdk::GardensCall::Note { garden: on, kind: tend_sdk::wire::NoteKind::SteppedIn, text })] = said.as_slice() else { panic!("{said:?}") };
    assert_eq!((on.as_str(), text.as_str()), ("billing", "Merged it into BIL-36."));
}

#[test]
fn the_stand_up_and_a_stepped_in_note_are_drawn_by_the_overseer_at_the_time() {
    let (garden, cx) = garden();
    done(call(&cx, "overseer.note", json!({ "kind": "standup", "text": "3 PRs landed overnight; 1 waits for you." })));
    done(call(&cx, "overseer.note", json!({ "kind": "steppedIn", "text": "Retried tend#42's fixer after it stalled." })));
    let drawn: Vec<(String, View)> = garden.record().draws.into_iter().map(|draw| (draw.region.as_str().to_owned(), draw.view)).collect();
    let note = |text: &str| View::Note(Note { by: session(&cx), at: FakeWorld::START, text: text.to_owned() });
    assert_eq!(
        drawn,
        vec![("standup".to_owned(), note("3 PRs landed overnight; 1 waits for you.")), ("notes".to_owned(), note("Retried tend#42's fixer after it stalled."))]
    );
}

#[test]
fn an_ask_past_its_answer_by_time_is_raised_once_and_not_before() {
    let (garden, cx) = garden();
    let due = FakeWorld::START.checked_add(Duration::from_secs(3600)).unwrap_or_else(|error| panic!("{error}"));
    let ask = json!({ "ask": "ask-7", "session": "session-9", "context": "Which base for the stack?", "answerBy": due.to_string() });
    assert_eq!(done(call(&cx, "overseer.raise_expired", ask.clone()))["raised"], json!(false));
    assert!(garden.record().draws.is_empty());
    garden.world().clock.advance(Duration::from_secs(3600));
    assert_eq!(done(call(&cx, "overseer.raise_expired", ask.clone()))["raised"], json!(true));
    assert_eq!(done(call(&cx, "overseer.raise_expired", ask))["raised"], json!(false));
    let draws = garden.record().draws;
    assert_eq!(draws.len(), 1);
    let View::Note(raised) = &draws[0].view else { panic!("{:?}", draws[0].view) };
    assert!(raised.text.starts_with("session-9's ask is past its answer-by time") && raised.text.ends_with("Which base for the stack?"), "{}", raised.text);
    assert!(garden.record().asks.is_empty(), "the expired ask was asked again");
}

// traces: T14 keep "reads any garden"
#[test]
fn reading_a_garden_asks_the_daemon_for_it_in_the_overseers_hand_and_a_bad_name_is_refused() {
    let (garden, cx) = garden();

    done(call(&cx, "overseer.garden", json!({ "garden": "billing" })));
    let bad = call(&cx, "overseer.garden", json!({ "garden": "Not A Garden!" }));

    let said = garden.record().gardens;
    assert!(matches!(said.as_slice(), [(by, GardensCall::Read { garden })] if *by == cx.caller().who && garden.as_str() == "billing"), "{said:?}");
    assert!(matches!(bad, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })), "{bad:?}");
}

// traces: T14 keep "only says of a garden"
#[test]
fn a_garden_suggested_or_said_to_be_met_reaches_the_person_with_the_overseers_hand_and_a_blank_why_says_nothing() {
    let (garden, cx) = garden();
    let new = json!({ "name": "Docs search", "goal": "Search the docs", "scarves": ["builder"], "roles": {}, "template": "garden", "why": "3 drafts from your notes" });
    let met = json!({ "garden": "docs", "why": "search shipped" });

    done(call(&cx, "overseer.suggest_garden", new.clone()));
    done(call(&cx, "overseer.end_met", met));
    let said = garden.record().gardens;

    assert_eq!(said.iter().map(|(by, _)| by).collect::<Vec<_>>(), [&cx.caller().who, &cx.caller().who]);
    assert!(
        matches!(&said[0].1, GardensCall::SuggestOn { new, template, why } if new.name == "Docs search" && new.end_condition.is_none() && template.as_str() == "garden" && why == "3 drafts from your notes")
    );
    assert!(matches!(&said[1].1, GardensCall::EndMet { garden, why } if garden.as_str() == "docs" && why == "search shipped"));
    let blank_suggestion =
        call(&cx, "overseer.suggest_garden", json!({ "name": "x", "goal": "y", "scarves": [], "roles": {}, "template": "garden", "why": " " }));
    let blank_end = call(&cx, "overseer.end_met", json!({ "garden": "docs", "why": " " }));
    assert!(matches!(blank_suggestion, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })));
    assert!(matches!(blank_end, Answer::Refused(Refusal { kind: RefusalKind::Invalid, .. })));
    assert_eq!(garden.record().gardens.len(), 2);
}
