//! The automations switch: while off, what Tend would start, wake or write out on its own is held,
//! never dropped, and goes once the person turns automations on; what the person or an agent
//! does always goes.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::sync::Arc;

use common::*;
use futures::FutureExt;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeJudge, FakeWorld, fixture};
use tend_sdk::wire::{ActionId, Heading};
use tend_sdk::world::{Bytes, HttpRequest, HttpResponse, Method};
use tend_sdk::{Answer, Brief, Caller, Cx, Event, EventKind, Hand, Outcome, Rule, ScarfId, Verb, View, Waits, Work};
use tokio::sync::watch;

const GRAPHQL: &str = "https://api.example.com/graphql";
const COMMENTS: &str = "https://api.example.com/repos/o/r/issues/7/comments";

fn tendy() -> Caller {
    Caller { who: Hand::Tendy(id("watcher-1")), scarf: id("watcher"), garden: id("garden") }
}

fn tick() -> Event {
    Event::Tick { at: FakeWorld::START }
}

fn press(by: Hand) -> Event {
    Event::Pressed { action: ActionId::parse("go").unwrap(), input: Value::Null, by }
}

/// A rule that starts a helper, hands work to a role, mails a session and draws, on every event
/// it wakes on, ending parked on the first answer that is not done.
fn starts() -> Arc<dyn Rule> {
    fixture::rule("starts", &[EventKind::Tick, EventKind::Pressed], |cx: &Cx, _| {
        async move {
            let answers = [
                cx.start(&id::<ScarfId, _>("helper"), Brief::new("Read o/r#7.")).await,
                cx.hand_off(id("garden"), id("holder"), Work { title: "o/r#7".to_owned(), brief: Brief::new("Take o/r#7 on."), report: None }).await,
                cx.mail(id("s-1"), "o/r#7 moved".to_owned()).await,
                cx.draw(id("status"), View::Heading(Heading { text: "o/r#7 waits".to_owned(), level: 1 })).await,
            ];
            answers.into_iter().find(|answer| !matches!(answer, Answer::Done(_))).map_or(Outcome::Settled, Outcome::from)
        }
        .boxed()
    })
}

fn watcher() -> Bed {
    bed(Vec::new(), vec![fixture::scarf("watcher", &[], vec![starts()])], FakeJudge::answering(allow()))
}

fn switch(bed: &Bed, on: bool) -> watch::Sender<bool> {
    let (turn, on) = watch::channel(on);
    bed.runtime.automate(on);
    turn
}

/// The verbs that start or wake an agent, as they reached the verbs; draws go whatever the switch.
fn kinds(bed: &Bed) -> Vec<&'static str> {
    bed.verbs
        .asked()
        .into_iter()
        .filter_map(|(_, verb)| match verb {
            Verb::Start { .. } => Some("start"),
            Verb::HandOff { .. } => Some("hand-off"),
            Verb::Mail { .. } => Some("mail"),
            _ => None,
        })
        .collect()
}

fn draws(bed: &Bed) -> usize {
    bed.verbs.asked().into_iter().filter(|(_, verb)| matches!(verb, Verb::Draw { .. })).count()
}

fn parked_on_automations(outcomes: &[(tend_sdk::RuleId, Outcome)]) -> bool {
    outcomes.iter().all(|(_, outcome)| matches!(outcome, Outcome::Parked(waits) if waits.on == Waits::Automations && waits.waits_for == "Automations are off"))
}

// traces: D3 keep "While Home's `automations.run` is off, a context that acts on Tend's own"
#[test]
fn a_tendys_tick_while_automations_are_off_starts_hands_off_and_mails_nothing_and_says_it_is_held() {
    let bed = watcher();
    let _turn = switch(&bed, false);

    let ran = run(bed.runtime.emit(&tendy(), tick()));

    assert!(parked_on_automations(&ran), "each held verb answers queued on automations: {ran:?}");
    assert!(kinds(&bed).is_empty(), "nothing reached the verbs while off: {:?}", bed.verbs.asked());
    assert_eq!(draws(&bed), 1, "the board still shows what would happen");
}

#[test]
fn automations_are_off_until_r2_hands_over_homes_choice() {
    let bed = watcher();

    let ran = run(bed.runtime.emit(&tendy(), tick()));

    assert!(parked_on_automations(&ran), "{ran:?}");
    assert!(kinds(&bed).is_empty());
}

// traces: D3 keep "turning automations on lets the held work go"
#[test]
fn turning_automations_on_runs_the_held_rule_again_once_and_its_work_goes() {
    let bed = watcher();
    let turn = switch(&bed, false);
    run(bed.runtime.emit(&tendy(), tick()));
    run(bed.runtime.emit(&tendy(), Event::Tick { at: FakeWorld::START + std::time::Duration::from_secs(60) }));

    assert_eq!(run(bed.runtime.let_go()), 0, "nothing goes while off");
    turn.send_replace(true);
    let went = run(bed.runtime.let_go());

    assert_eq!(went, 1, "two held ticks of one Tendy run again once");
    assert_eq!(kinds(&bed), ["start", "hand-off", "mail"]);
    assert_eq!(run(bed.runtime.let_go()), 0, "held work goes once");
}

#[test]
fn what_is_held_reads_in_words_each_thing_once_until_it_goes() {
    let bed = watcher();
    let turn = switch(&bed, false);
    run(bed.runtime.emit(&tendy(), tick()));
    run(bed.runtime.emit(&tendy(), Event::Tick { at: FakeWorld::START + std::time::Duration::from_secs(60) }));

    let held = bed.runtime.held();
    assert_eq!(held.len(), 3, "a start, a hand-off and a mail, each once: {held:?}");
    assert!(held.iter().all(|what| !what.is_empty()), "{held:?}");

    turn.send_replace(true);
    run(bed.runtime.let_go());
    assert!(bed.runtime.held().is_empty(), "held work that went is no longer held");
}

// traces: D3 keep "A press, an answer or mail from the person or an agent acts for the person"
#[test]
fn the_persons_press_starts_while_automations_are_off_and_a_tendys_press_is_held() {
    let bed = watcher();
    let _turn = switch(&bed, false);

    let pressed = run(bed.runtime.emit(&tendy(), press(Hand::Person)));
    assert!(pressed.iter().all(|(_, outcome)| matches!(outcome, Outcome::Settled)), "{pressed:?}");
    assert_eq!(kinds(&bed), ["start", "hand-off", "mail"]);

    let by_a_tendy = run(bed.runtime.emit(&tendy(), press(Hand::Tendy(id("other-1")))));
    assert!(parked_on_automations(&by_a_tendy), "{by_a_tendy:?}");
    assert_eq!(kinds(&bed).len(), 3, "a Tendy's press is Tend's own");
}

/// A tool that mails `s-1`, as an agent's `messages.mail` does.
fn mails() -> Arc<dyn tend_sdk::Tool> {
    fixture::tool("mail", |cx, _| async move { cx.mail(id("s-1"), "the tests pass".to_owned()).await }.boxed())
}

#[test]
fn an_agents_own_mail_flows_while_automations_are_off_and_a_tendys_is_held() {
    let bed = bed(vec![mails()], vec![scarf("worker", &["mail"], Vec::new()), scarf("watcher", &["mail"], Vec::new())], FakeJudge::answering(allow()));
    let _turn = switch(&bed, false);

    let agent = run(bed.runtime.call(caller("s-2", "worker"), &id("mail"), json!({})));
    let code = run(bed.runtime.call(tendy(), &id("mail"), json!({})));

    assert!(matches!(agent, Answer::Done(_)), "{agent:?}");
    assert!(matches!(code, Answer::Queued(ref waits) if waits.on == Waits::Automations), "{code:?}");
    assert_eq!(kinds(&bed), ["mail"]);
}

/// A tool that counts its runs, reading or acting as `reads` says.
struct Counted {
    id: tend_sdk::ToolId,
    reads: bool,
    ran: Arc<std::sync::atomic::AtomicUsize>,
}

impl tend_sdk::Tool for Counted {
    fn id(&self) -> tend_sdk::ToolId {
        self.id.clone()
    }

    fn input(&self) -> tend_sdk::Schema {
        tend_sdk::Schema(json!({ "type": "object" }))
    }

    fn call<'a>(&'a self, _cx: &'a Cx, _input: Value) -> tend_sdk::BoxFuture<'a, Answer> {
        self.ran.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        async { Answer::Done(tend_sdk::Done::new("ran", true)) }.boxed()
    }

    fn only_reads(&self) -> bool {
        self.reads
    }
}

// traces: D3 keep "While Home's `automations.run` is off, a context that acts on Tend's own"
#[test]
fn a_tendys_tick_runs_a_tool_that_only_reads_and_holds_one_that_acts_until_automations_are_on() {
    let ran = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let tool = |name: &str, reads| Arc::new(Counted { id: id(name), reads, ran: ran.clone() }) as Arc<dyn tend_sdk::Tool>;
    let calls = |name: &'static str| {
        fixture::rule(name, &[EventKind::Tick], move |cx: &Cx, _| async move { Outcome::from(cx.call(&id(name), json!({})).await) }.boxed())
    };
    let tick_on = |bed: &Bed| run(bed.runtime.emit(&tendy(), tick()));
    let bed = bed(
        vec![tool("look", true), tool("act", false)],
        vec![fixture::scarf("watcher", &["look", "act"], vec![calls("look"), calls("act")])],
        FakeJudge::answering(allow()),
    );
    let turn = switch(&bed, false);

    let off = tick_on(&bed);

    let ended = |rule: &str| off.iter().find(|(id, _)| id.as_str() == rule).map(|(_, outcome)| outcome.clone()).unwrap();
    assert!(matches!(ended("look"), Outcome::Settled), "{off:?}");
    assert!(matches!(ended("act"), Outcome::Parked(ref waits) if waits.on == Waits::Automations), "{off:?}");
    assert_eq!(ran.load(std::sync::atomic::Ordering::SeqCst), 1, "the tool that acts ran while automations were off");

    turn.send_replace(true);
    run(bed.runtime.let_go());
    assert_eq!(ran.load(std::sync::atomic::Ordering::SeqCst), 3, "the held rule did not run again once they were on");
}

#[test]
fn a_hand_off_tend_makes_outside_a_run_is_held_and_acts_as_asked_once_automations_are_on() {
    let bed = watcher();
    let turn = switch(&bed, false);
    let holder = Caller { who: Hand::Tend, scarf: id("watcher"), garden: id("garden") };
    let work = || Work { title: "watcher-1 is failing".to_owned(), brief: Brief::new("Find why."), report: None };

    let cx = bed.runtime.wear(&holder).unwrap();
    let first = run(cx.hand_off(id("garden"), id("holder"), work()));
    let second = run(cx.hand_off(id("garden"), id("holder"), work()));
    assert!(matches!(first, Answer::Queued(ref waits) if waits.on == Waits::Automations), "{first:?}");
    assert!(matches!(second, Answer::Queued(_)));
    assert!(kinds(&bed).is_empty());

    turn.send_replace(true);
    assert_eq!(run(bed.runtime.let_go()), 2, "each hand-off asked of it is kept");
    assert_eq!(kinds(&bed), ["hand-off", "hand-off"]);
}

fn ok() -> HttpResponse {
    HttpResponse { status: 200, headers: Vec::new(), body: Bytes::from_static(b"{}") }
}

fn request(method: Method, url: &str, body: Value) -> HttpRequest {
    HttpRequest { method, url: url.to_owned(), headers: Vec::new(), body: Bytes::from(body.to_string()) }
}

/// A rule that reads, queries, comments and mutates, in that order, saying how each went.
fn writes_out() -> Arc<dyn Rule> {
    fixture::rule("writes", &[EventKind::Tick, EventKind::Pressed], |cx: &Cx, _| {
        async move {
            let http = &cx.world().http;
            let sent = [
                http.send(request(Method::Get, COMMENTS, Value::Null)).await,
                http.send(request(Method::Post, GRAPHQL, json!({ "query": "query { viewer { login } }" }))).await,
                http.send(request(Method::Post, COMMENTS, json!({ "body": "Placed." }))).await,
                http.send(request(Method::Post, GRAPHQL, json!({ "query": "mutation { merge }" }))).await,
            ];
            let said: Vec<String> = sent.iter().map(|sent| sent.as_ref().map_or_else(|fault| format!("{fault:?}"), |_| "sent".to_owned())).collect();
            cx.store().put("said", json!(said)).unwrap();
            Outcome::Settled
        }
        .boxed()
    })
}

// traces: D3 keep "its writes out through HTTP (any method but GET, and a GraphQL mutation) are held"
#[test]
fn a_tendys_reads_go_and_its_writes_out_are_held_while_automations_are_off() {
    let bed = bed(Vec::new(), vec![fixture::scarf("watcher", &[], vec![writes_out()])], FakeJudge::answering(allow()));
    let turn = switch(&bed, false);
    for (method, url) in [(Method::Get, COMMENTS), (Method::Post, GRAPHQL), (Method::Post, COMMENTS), (Method::Post, GRAPHQL)] {
        bed.fake.http.respond(method, url, Ok(ok()));
    }

    run(bed.runtime.emit(&tendy(), tick()));

    let sent: Vec<(Method, String)> = bed.fake.http.sent().into_iter().map(|sent| (sent.method, sent.url)).collect();
    assert_eq!(sent, [(Method::Get, COMMENTS.to_owned()), (Method::Post, GRAPHQL.to_owned())], "only the reads went out");

    turn.send_replace(true);
    run(bed.runtime.let_go());
    assert_eq!(bed.fake.http.sent().len(), 2 + 4, "once on, the rule runs again and its writes go");
}

#[test]
fn the_persons_press_writes_out_while_automations_are_off() {
    let bed = bed(Vec::new(), vec![fixture::scarf("watcher", &[], vec![writes_out()])], FakeJudge::answering(allow()));
    let _turn = switch(&bed, false);
    for (method, url) in [(Method::Get, COMMENTS), (Method::Post, GRAPHQL), (Method::Post, COMMENTS), (Method::Post, GRAPHQL)] {
        bed.fake.http.respond(method, url, Ok(ok()));
    }

    run(bed.runtime.emit(&tendy(), press(Hand::Person)));

    assert_eq!(bed.fake.http.sent().len(), 4);
}
