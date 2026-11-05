#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use plan::{CellRef, Settle};
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Clock, HttpResponse, Method};
use tend_sdk::{Asker, Cx, Event, Hand, Outcome, ScarfId, SessionId, SettingId, TendyId, WorkState};

const LINEAR: &str = "https://api.linear.app/graphql";

fn scarf(id: &str) -> ScarfId {
    id.parse().unwrap()
}

fn setting(id: &str) -> SettingId {
    SettingId::parse(id).unwrap()
}

/// A garden wearing the plan scarf, with a builder scarf, the steps spec then build, and the build
/// column on Auto when `auto`.
fn garden(auto: bool) -> Garden {
    let garden = Garden::new(
        vec![plan::toolset(), tickets::toolset(), pr::toolset(), tool_hours::toolset(), unblock::toolset()],
        vec![scarf_plan::scarf(), fixture::scarf("builder", &[], Vec::new())],
    );
    garden.choose(setting("linear.token"), json!("lin_key"));
    garden.choose(setting("plan.team"), json!("THE"));
    garden.choose(setting("plan.steps"), json!(["spec", "build", "review"]));
    garden.choose(plan::columns_id(), json!({ "build": { "auto": auto, "scarf": "builder" } }));
    garden
}

fn cell(step: &str) -> CellRef {
    CellRef { route: "plan".to_owned(), ticket: "THE-1".to_owned(), step: step.to_owned() }
}

/// A session that claimed `step`, and the plan scarf worn as Tend.
fn held(garden: &Garden, step: &str) -> (SessionId, Cx) {
    let holder = garden.wear(&scarf("plan")).unwrap();
    block_on(plan::claim(&holder, &cell(step))).unwrap();
    let Hand::Session(session) = holder.caller().who.clone() else { panic!() };
    (session, garden.wear_as(&scarf("plan"), Hand::Tend).unwrap())
}

fn done(session: SessionId) -> Event {
    Event::SessionChanged { session, state: WorkState::Done { handed_to: None } }
}

fn outcomes(garden: &Garden, cx: &Cx, event: Event) -> Vec<Outcome> {
    block_on(garden.emit(cx, event)).into_iter().filter(|(rule, _)| rule.as_str().starts_with("plan.")).map(|(_, outcome)| outcome).collect()
}

#[test]
fn a_done_holders_next_step_starts_in_its_columns_scarf_when_that_column_is_on_auto() {
    let garden = garden(true);
    let (session, tend) = held(&garden, "spec");

    assert_eq!(outcomes(&garden, &tend, done(session)), vec![Outcome::Settled, Outcome::Settled]);

    let starts = garden.record().starts;
    assert_eq!(starts.len(), 1);
    assert_eq!(starts[0].scarf, scarf("builder"));
    assert_eq!(starts[0].brief.text, "Ticket THE-1 is through spec. Take it through build.");
    let board = block_on(plan::board(&tend, "plan")).unwrap();
    assert_eq!(board.settled[0].settle, Settle::Done);
}

// traces: S2 not "KI-15"
#[test]
fn a_done_holders_next_step_waits_for_the_person_when_its_column_is_off_and_counts_no_give_up() {
    let garden = garden(false);
    let (session, tend) = held(&garden, "spec");

    assert_eq!(outcomes(&garden, &tend, done(session)), vec![Outcome::Settled, Outcome::Settled]);

    assert!(garden.record().starts.is_empty());
    let board = block_on(plan::board(&tend, "plan")).unwrap();
    assert_eq!(board.give_ups("THE-1", "spec"), 0);
    assert!(board.held.is_empty());
}

#[test]
fn a_holder_still_working_changes_nothing() {
    let garden = garden(true);
    let (session, tend) = held(&garden, "spec");

    outcomes(&garden, &tend, Event::SessionChanged { session, state: WorkState::Working { verb: "writing".to_owned() } });

    assert!(garden.record().starts.is_empty());
    assert_eq!(block_on(plan::board(&tend, "plan")).unwrap().held.len(), 1);
}

#[test]
fn a_done_session_that_holds_no_cell_changes_nothing() {
    let garden = garden(true);
    let (_, tend) = held(&garden, "spec");

    assert_eq!(outcomes(&garden, &tend, done("session-99".parse().unwrap())), vec![Outcome::Settled, Outcome::Settled]);

    assert!(garden.record().starts.is_empty());
}

#[test]
fn the_last_steps_holder_settles_and_nothing_starts() {
    let garden = garden(true);
    garden.choose(plan::columns_id(), json!({ "review": { "auto": true, "scarf": "builder" } }));
    let (session, tend) = held(&garden, "review");

    outcomes(&garden, &tend, done(session));

    assert!(garden.record().starts.is_empty());
    assert_eq!(block_on(plan::board(&tend, "plan")).unwrap().settled.len(), 1);
}

fn linear(garden: &Garden, body: Value) {
    garden.world().http.respond(Method::Post, LINEAR, Ok(HttpResponse { status: 200, headers: Vec::new(), body: Bytes::from(body.to_string()) }));
}

fn led(garden: &Garden, due: &str) {
    linear(garden, json!({ "data": { "projects": { "nodes": [{ "id": "p1", "name": "Packs", "targetDate": due }] } } }));
}

/// Open tickets: `packs` on Packs, `other` on a project the person does not lead.
fn rows(garden: &Garden, packs: usize, other: usize) {
    let row = |n: usize, project: &str| json!({ "identifier": format!("THE-{n}"), "title": "t", "url": "u", "priority": 2, "state": { "name": "Todo" }, "project": { "name": project }, "assignee": null });
    let nodes: Vec<Value> = (0..packs).map(|n| row(n, "Packs")).chain((0..other).map(|n| row(100 + n, "Other"))).collect();
    linear(garden, json!({ "data": { "issues": { "nodes": nodes, "pageInfo": { "hasNextPage": false, "endCursor": null } } } }));
}

/// Tomorrow, as the garden's clock reads it: two days of eight hours left, room for four tickets.
fn tomorrow(garden: &Garden) -> String {
    let today = garden.world().clock.wall().to_zoned(jiff::tz::TimeZone::UTC).date();
    today.tomorrow().unwrap().to_string()
}

fn tick(garden: &Garden, cx: &Cx) -> Vec<Outcome> {
    outcomes(garden, cx, Event::Tick { at: garden.world().clock.wall() })
}

#[test]
fn a_led_project_whose_open_tickets_will_not_fit_before_its_date_is_asked_about_once() {
    let garden = garden(false);
    let cx = garden.wear(&scarf("plan")).unwrap();
    let due = tomorrow(&garden);
    for _ in 0..2 {
        led(&garden, &due);
        rows(&garden, 5, 0);
        assert_eq!(tick(&garden, &cx), vec![Outcome::Settled; 3], "the due-date, carry-closed and rested-work rules each settle");
    }

    let asks = garden.record().asks;
    assert_eq!(asks.len(), 1);
    assert_eq!(asks[0].questions[0].question, format!("Packs will not make {due} at this pace. How should it be reprioritized or simplified?"));
}

// traces: S2 not "KI-18: due-date asks on every project"
#[test]
fn a_project_the_person_does_not_lead_is_never_asked_about() {
    let garden = garden(false);
    let cx = garden.wear(&scarf("plan")).unwrap();
    led(&garden, &tomorrow(&garden));
    rows(&garden, 1, 40);

    tick(&garden, &cx);

    assert!(garden.record().asks.is_empty());
}

#[test]
fn an_ask_whose_project_fits_again_is_withdrawn() {
    let garden = garden(false);
    let cx = garden.wear(&scarf("plan")).unwrap();
    let due = tomorrow(&garden);
    led(&garden, &due);
    rows(&garden, 5, 0);
    tick(&garden, &cx);
    led(&garden, &due);
    rows(&garden, 3, 0);

    tick(&garden, &cx);

    let record = garden.record();
    assert_eq!(record.withdrawals.len(), 1);
    assert_eq!(record.withdrawals[0].0, record.asks[0].id);
}

#[test]
fn a_code_tendy_wearing_the_plan_scarf_raises_and_withdraws_the_due_date_ask_as_its_own() {
    let garden = garden(false);
    let tendy = TendyId::parse("planner").unwrap();
    let cx = garden.wear_as(&scarf("plan"), Hand::Tendy(tendy.clone())).unwrap();
    let due = tomorrow(&garden);
    led(&garden, &due);
    rows(&garden, 5, 0);
    tick(&garden, &cx);
    led(&garden, &due);
    rows(&garden, 3, 0);

    tick(&garden, &cx);

    let record = garden.record();
    assert_eq!(record.asks.len(), 1);
    assert_eq!(record.asks[0].from, Asker::Tendy(tendy));
    assert_eq!(record.withdrawals.len(), 1);
    assert_eq!(record.withdrawals[0].0, record.asks[0].id);
}

#[test]
fn tend_wearing_the_plan_scarf_raises_no_due_date_ask() {
    let garden = garden(false);
    let cx = garden.wear_as(&scarf("plan"), Hand::Tend).unwrap();
    led(&garden, &tomorrow(&garden));
    rows(&garden, 5, 0);

    tick(&garden, &cx);

    assert!(garden.record().asks.is_empty());
}
