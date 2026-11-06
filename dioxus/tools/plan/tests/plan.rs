#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::time::Duration;

use futures::executor::block_on;
use plan::{CellRef, Column, Settle, board, claim, grid, rail, settle, start};
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::wire::{Chip, Face, Grid, Prose, Setting};
use tend_sdk::{Answer, Brief, Control, Cx, Hand, RefusalKind, ScarfId, View, WorkState};
use tickets::TicketRow;

const PICKS: [&str; 8] = ["plan.start", "plan.rail", "plan.claim", "plan.settle", "plan.board", "plan.carry", "plan.rows", "plan.batch"];

fn scarf(id: &str) -> ScarfId {
    id.parse().unwrap()
}

/// A plan scarf and a lander picking every plan tool, a builder and a reviewer to start, and `build`
/// on Auto starting builders.
fn garden() -> Garden {
    let scarves = vec![
        fixture::scarf("plan", &PICKS, Vec::new()),
        fixture::scarf("lander", &PICKS, Vec::new()),
        fixture::scarf("builder", &[], Vec::new()),
        fixture::scarf("reviewer", &[], Vec::new()),
    ];
    let garden = Garden::new(vec![plan::toolset()], scarves);
    garden.choose(plan::columns_id(), json!({ "build": { "auto": true, "scarf": "builder" }, "review": { "auto": false, "scarf": "builder" } }));
    garden
}

fn wear(garden: &Garden, id: &str) -> Cx {
    garden.wear(&scarf(id)).unwrap()
}

fn cell(ticket: &str, step: &str) -> CellRef {
    CellRef { route: "garden/plan".to_owned(), ticket: ticket.to_owned(), step: step.to_owned() }
}

fn started(answer: &Answer) -> String {
    let Answer::Done(done) = answer else { panic!("{answer:?}") };
    done.fields().values().next().unwrap().as_str().unwrap().to_owned()
}

// traces: T6 keep "A start records its holder in the same step as the spawn"
// traces: T6 not "a spawn whose holder record a cancelled pass never wrote (UPK-179)"
#[test]
fn a_start_records_its_holder_with_the_spawn() {
    let garden = garden();
    let cx = wear(&garden, "plan");

    let answer = block_on(start(&cx, &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1.")));

    let session = started(&answer);
    let held = block_on(board(&cx, "garden/plan")).unwrap().held;
    assert_eq!(held.len(), 1);
    assert_eq!(held[0].holder, Hand::Session(session.parse().unwrap()));
    assert_eq!(garden.record().starts.len(), 1);
}

// traces: T6 keep "a live session already named for the cell is adopted, never a second one started"
#[test]
fn a_second_start_on_a_held_cell_adopts_its_holder() {
    let garden = garden();
    let first = block_on(start(&wear(&garden, "plan"), &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1.")));

    let second = block_on(start(&wear(&garden, "lander"), &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1.")));

    assert_eq!(second, Answer::Done(tend_sdk::Done::new("adopted", started(&first))));
    assert_eq!(garden.record().starts.len(), 1);
}

// traces: T6 keep "recording the same holder twice is a no-op"
#[test]
fn claiming_a_cell_twice_is_a_no_op() {
    let garden = garden();
    let cx = wear(&garden, "plan");
    let first = block_on(claim(&cx, &cell("THE-1", "spec"))).unwrap();
    garden.world().clock.advance(Duration::from_secs(60));

    let again = block_on(claim(&cx, &cell("THE-1", "spec"))).unwrap();

    assert_eq!(again, first);
    assert_eq!(block_on(board(&cx, "garden/plan")).unwrap().held.len(), 1);
}

// traces: T6 not "`isBusy`/`isNotClaimedByAnother` for our own agents"
#[test]
fn a_cell_held_by_another_is_refused_naming_who_and_since() {
    let garden = garden();
    let holder = wear(&garden, "plan");
    block_on(claim(&holder, &cell("THE-1", "spec"))).unwrap();

    let answer = block_on(claim(&wear(&garden, "lander"), &cell("THE-1", "spec"))).unwrap_err();

    let Answer::Refused(refusal) = answer else { panic!("{answer:?}") };
    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert_eq!(refusal.why, "THE-1 at spec is held by session-1 since 2026-01-05T09:00:00Z");
}

#[test]
fn one_holder_per_ticket_and_step_so_another_step_is_free() {
    let garden = garden();
    block_on(claim(&wear(&garden, "plan"), &cell("THE-1", "spec"))).unwrap();

    let other_step = block_on(claim(&wear(&garden, "lander"), &cell("THE-1", "build")));

    assert!(other_step.is_ok());
}

#[test]
fn a_settle_releases_its_holder_in_the_same_transition() {
    let garden = garden();
    let cx = wear(&garden, "plan");
    block_on(claim(&cx, &cell("THE-1", "spec"))).unwrap();

    block_on(settle(&cx, &cell("THE-1", "spec"), Settle::Done));

    let after = block_on(board(&cx, "garden/plan")).unwrap();
    assert!(after.held.is_empty());
    assert_eq!(after.settled.len(), 1);
    assert!(block_on(claim(&wear(&garden, "lander"), &cell("THE-1", "spec"))).is_ok());
}

#[test]
fn settling_a_cell_nobody_holds_is_refused() {
    let garden = garden();

    let answer = block_on(settle(&wear(&garden, "plan"), &cell("THE-1", "spec"), Settle::Done));

    assert!(matches!(answer, Answer::Refused(refusal) if refusal.why == "nobody holds THE-1 at spec"));
}

// traces: T6 test "A hand-off whose holder is gone starts a new holder or revives an archived one, never a standing refusal"
#[test]
fn a_cell_whose_holder_is_gone_starts_a_new_holder() {
    let garden = garden();
    let cx = wear(&garden, "plan");
    let first = started(&block_on(start(&cx, &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1."))));
    let tend = garden.wear_as(&scarf("plan"), Hand::Tend).unwrap();
    block_on(settle(&tend, &cell("THE-1", "build"), Settle::Gone));

    let second = block_on(start(&cx, &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1.")));

    assert_ne!(started(&second), first);
    assert_eq!(garden.record().starts.len(), 2);
}

// traces: T6 not "KI-15: parks counted as give-ups"
#[test]
fn a_park_never_counts_as_giving_up() {
    let garden = garden();
    let cx = wear(&garden, "plan");
    let here = cell("THE-1", "build");
    for settled in [
        Settle::Parked { waits_for: "the checker".to_owned() },
        Settle::Parked { waits_for: "a usage limit".to_owned() },
        Settle::GaveBack { why: "tests red".to_owned() },
    ] {
        block_on(claim(&cx, &here)).unwrap();
        block_on(settle(&cx, &here, settled));
    }

    let after = block_on(board(&cx, "garden/plan")).unwrap();

    assert_eq!(after.give_ups("THE-1", "build"), 1);
}

#[test]
fn a_tendy_starts_work_only_in_a_column_on_auto() {
    let garden = garden();
    let cx = wear(&garden, "plan");

    let refused = block_on(start(&cx, &cell("THE-1", "review"), &scarf("builder"), &Brief::new("Review THE-1.")));

    assert!(matches!(refused, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied));
    assert_eq!((block_on(rail(&cx, "build")), block_on(rail(&cx, "review"))), (Ok(true), Ok(false)));
    assert!(garden.record().starts.is_empty());
}

// traces: T6 keep "A helper works the plan of the garden above it, and a step stands in the plan's garden"
#[test]
fn a_helper_works_the_plan_of_the_garden_above_and_the_step_it_starts_stands_there() {
    let garden = garden();
    let planter = "s-planter".parse().unwrap();
    let helper = garden.wear_helper(&scarf("lander"), &planter).unwrap();

    let step = started(&block_on(start(&helper, &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1."))));

    let held = block_on(board(&wear(&garden, "plan"), "garden/plan")).unwrap().held;
    assert_eq!(held.iter().map(|held| held.holder.clone()).collect::<Vec<_>>(), [Hand::Session(step.parse().unwrap())], "the garden's plan holds it");
    let entry = garden.roster().roster().get(&step.parse().unwrap()).cloned().unwrap();
    assert_eq!(entry.garden.as_str(), "garden", "the step stands in the plan's garden, not the helper's planter's");
}

#[test]
fn the_grid_shows_each_holder_and_how_each_cell_settled() {
    let garden = garden();
    let cx = wear(&garden, "plan");
    let builder = started(&block_on(start(&cx, &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1."))));
    block_on(claim(&cx, &cell("THE-2", "spec"))).unwrap();
    block_on(settle(&cx, &cell("THE-2", "spec"), Settle::Parked { waits_for: "the person".to_owned() }));

    let drawn = draw(&cx, &[row("THE-1", "Refund webhook"), row("THE-2", "Card retries")], &["spec", "build"]);

    assert_eq!(drawn.rows[0].cells, vec![View::Chip(Chip { state: WorkState::Idle }), View::Face(Face { session: builder.parse().unwrap() })]);
    assert_eq!(drawn.rows[1].cells[0], View::Chip(Chip { state: WorkState::Waits { for_step: "the person".to_owned() } }));
}

fn row(identifier: &str, title: &str) -> TicketRow {
    TicketRow {
        identifier: identifier.to_owned(),
        title: title.to_owned(),
        url: format!("https://linear.app/{identifier}"),
        state: "In Progress".to_owned(),
        priority: 2,
        project: Some("payments".to_owned()),
        assignee: None,
        ..TicketRow::default()
    }
}

fn draw(cx: &Cx, tickets: &[TicketRow], steps: &[&str]) -> Grid {
    let columns = cx.setting::<BTreeMap<String, Column>>(&plan::columns_id()).unwrap();
    let steps: Vec<String> = steps.iter().map(|step| (*step).to_owned()).collect();
    grid(&block_on(board(cx, "garden/plan")).unwrap(), &columns, tickets, &steps)
}

fn prose(text: &str) -> View {
    View::Prose(Prose { markdown: text.to_owned() })
}

// traces: T6 keep "Each column names the scarf its work starts in (the setting, beside its Auto switch)"
#[test]
fn the_grid_draws_each_columns_auto_and_scarf_beside_its_label_and_each_tickets_marks_beside_its_title() {
    let garden = garden();
    let cx = wear(&garden, "plan");

    let drawn = draw(&cx, &[row("THE-1", "Refund webhook")], &["spec", "build", "review"]);

    let beside: Vec<(&str, &[View])> = drawn.columns.iter().map(|column| (column.label.as_str(), column.beside.as_slice())).collect();
    assert_eq!(
        beside,
        vec![("spec", &[][..]), ("build", &[switch("build", true), prose("builder")][..]), ("review", &[switch("review", false), prose("builder")][..])]
    );
    assert_eq!(drawn.rows[0].header, "Refund webhook");
    assert_eq!(drawn.rows[0].beside, vec![prose("In Progress"), prose("payments")]);
}

fn switch(step: &str, on: bool) -> View {
    View::Setting(Setting {
        id: plan::columns_id(),
        path: vec![step.to_owned(), "auto".to_owned()],
        label: "Auto".to_owned(),
        value: json!(on),
        control: Control::Toggle,
    })
}

// traces: T6 keep "Each column names the scarf its work starts in (the setting, beside its Auto switch)"
#[test]
fn flipping_a_columns_drawn_auto_switch_turns_that_column_alone_off() {
    let garden = garden();
    let cx = wear(&garden, "plan");
    let drawn = draw(&cx, &[], &["build", "review"]);
    let Some(View::Setting(build)) = drawn.columns[0].beside.first() else { panic!("no switch beside build: {:?}", drawn.columns[0]) };

    garden.write(build, json!(false));

    assert_eq!(block_on(rail(&cx, "build")), Ok(false));
    let columns = cx.setting::<BTreeMap<String, Column>>(&plan::columns_id()).unwrap();
    assert_eq!(columns["review"], Column { auto: false, scarf: scarf("builder"), batch: 0 });
    assert_eq!(columns["build"].scarf, scarf("builder"));
    let after = draw(&cx, &[], &["build", "review"]);
    assert_eq!(after.columns[0].beside, vec![switch("build", false), prose("builder")]);
}

#[test]
fn a_cell_given_back_or_held_by_the_person_draws_a_note_naming_who() {
    let garden = garden();
    let cx = wear(&garden, "plan");
    let person = garden.wear_as(&scarf("plan"), Hand::Person).unwrap();
    block_on(claim(&cx, &cell("THE-1", "spec"))).unwrap();
    block_on(settle(&cx, &cell("THE-1", "spec"), Settle::GaveBack { why: "the spec contradicts the ticket".to_owned() }));
    block_on(claim(&person, &cell("THE-1", "build"))).unwrap();

    let drawn = draw(&cx, &[row("THE-1", "Refund webhook")], &["spec", "build"]);

    let [View::Note(gave_back), View::Note(held)] = drawn.rows[0].cells.as_slice() else { panic!("{:?}", drawn.rows[0].cells) };
    assert_eq!((gave_back.by.as_str(), gave_back.text.as_str()), ("session-1", "the spec contradicts the ticket"));
    assert_eq!((held.by.as_str(), held.text.as_str()), ("the person", "holds this"));
}

// traces: T6 keep "Only a cell's holder, the person or Tend settles it; another session's `plan.settle` is refused `Denied` with who holds the cell."
#[test]
fn another_sessions_settle_is_refused_naming_who_holds_the_cell() {
    let garden = garden();
    let holder = wear(&garden, "plan");
    block_on(claim(&holder, &cell("THE-1", "spec"))).unwrap();

    let answer = block_on(settle(&wear(&garden, "lander"), &cell("THE-1", "spec"), Settle::Done));

    let Answer::Refused(refusal) = answer else { panic!("{answer:?}") };
    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert_eq!(refusal.why, "THE-1 at spec is held by session-1; only its holder, the person or Tend settles it");
    assert_eq!(block_on(board(&holder, "garden/plan")).unwrap().held.len(), 1);
}

#[test]
fn the_person_and_tend_settle_a_cell_someone_else_holds() {
    let garden = garden();
    let holder = wear(&garden, "plan");
    let here = cell("THE-1", "spec");

    let settles = [Hand::Person, Hand::Tend].map(|hand| {
        block_on(claim(&holder, &here)).unwrap();
        block_on(settle(&garden.wear_as(&scarf("plan"), hand).unwrap(), &here, Settle::Done))
    });

    assert!(settles.iter().all(|answer| matches!(answer, Answer::Done(_))), "{settles:?}");
    assert_eq!(block_on(board(&holder, "garden/plan")).unwrap().settled.len(), 2);
}

// traces: T6 keep "Each column names the scarf its work starts in (the setting, beside its Auto switch); an agent's `plan.start` on an Auto column starts that scarf and no other"
#[test]
fn an_agent_starts_only_the_scarf_its_auto_column_names() {
    let garden = garden();
    let cx = wear(&garden, "plan");

    let answer = block_on(start(&cx, &cell("THE-1", "build"), &scarf("reviewer"), &Brief::new("Review THE-1.")));

    let Answer::Refused(refusal) = answer else { panic!("{answer:?}") };
    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert_eq!(refusal.why, "the build column starts builder; only the person starts another scarf there");
    assert!(garden.record().starts.is_empty());
}

// traces: T6 keep "and only the person picks a different one"
#[test]
fn the_person_starts_any_scarf_in_any_column() {
    let garden = garden();
    let person = garden.wear_as(&scarf("plan"), Hand::Person).unwrap();

    let answers =
        [cell("THE-1", "build"), cell("THE-1", "review")].map(|here| block_on(start(&person, &here, &scarf("reviewer"), &Brief::new("Review THE-1."))));

    assert!(answers.iter().all(|answer| matches!(answer, Answer::Done(_))), "{answers:?}");
    assert!(garden.record().starts.iter().all(|start| start.scarf == scarf("reviewer")));
}

#[test]
fn columns_the_setting_cannot_read_are_refused_not_read_as_off() {
    let garden = garden();
    garden.choose(plan::columns_id(), json!({ "build": { "auto": true } }));
    let cx = wear(&garden, "plan");

    let answer = block_on(start(&cx, &cell("THE-1", "build"), &scarf("builder"), &Brief::new("Build THE-1.")));

    assert!(matches!(&answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid), "{answer:?}");
    assert!(block_on(rail(&cx, "build")).is_err());
}

#[test]
fn only_the_person_tend_or_the_plans_own_code_tendy_carries_a_tickets_work() {
    let garden = garden();
    let tendy = |scarf_id: &str| garden.wear_as(&scarf(scarf_id), Hand::Tendy(tend_sdk::TendyId::parse(scarf_id).unwrap())).unwrap();
    let carry = |cx: &Cx| block_on(plan::carry(cx, "garden/plan", "THE-1", "THE-9"));

    let refused = [wear(&garden, "plan"), tendy("lander")].map(|cx| carry(&cx));
    let allowed =
        [garden.wear_as(&scarf("plan"), Hand::Person).unwrap(), garden.wear_as(&scarf("plan"), Hand::Tend).unwrap(), tendy("plan")].map(|cx| carry(&cx));

    for answer in refused {
        let Err(Answer::Refused(refusal)) = answer else { panic!("{answer:?}") };
        assert_eq!(refusal.kind, RefusalKind::Denied);
    }
    assert!(allowed.iter().all(Result::is_ok), "{allowed:?}");
}

#[test]
fn a_first_step_only_the_person_starts_is_read_on_the_plans_own_route_and_an_unknown_ticket_is_refused() {
    let garden = garden();
    garden.choose(plan::steps_id(), json!(["build", "review"]));
    let tend = garden.wear_as(&scarf("plan"), Hand::Tend).unwrap();
    let row = plan::Row { ticket: "THE-1".to_owned(), person_only: Some("a follow-up of a follow-up".to_owned()), ..plan::Row::default() };
    block_on(plan::told(&tend, "plan", vec![row])).unwrap();
    let agent = wear(&garden, "plan");
    let elsewhere = CellRef { route: "garden/elsewhere".to_owned(), ticket: "THE-1".to_owned(), step: "build".to_owned() };
    let unknown = CellRef { route: "plan".to_owned(), ticket: "THE-2".to_owned(), step: "build".to_owned() };

    let answers = [elsewhere, unknown].map(|here| block_on(start(&agent, &here, &scarf("builder"), &Brief::new("Build it."))));

    let whys: Vec<String> = answers
        .iter()
        .map(|answer| match answer {
            Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied => refusal.why.clone(),
            other => panic!("{other:?}"),
        })
        .collect();
    assert_eq!(whys, ["THE-1 is a follow-up of a follow-up: only the person starts its build", "THE-2 is not on the plan: only the person starts its build"]);
    assert!(garden.record().starts.is_empty());
}

/// The test garden with the steps build then review, each column taking batches of up to five.
fn batching() -> Garden {
    let garden = garden();
    garden.choose(plan::steps_id(), json!(["build", "review"]));
    garden.choose(
        plan::columns_id(),
        json!({ "build": { "auto": true, "scarf": "builder", "batch": 5 }, "review": { "auto": false, "scarf": "builder", "batch": 5 } }),
    );
    garden
}

fn tickets(names: &[&str]) -> Vec<String> {
    names.iter().map(|name| (*name).to_owned()).collect()
}

// traces: T6 keep "plan.batch starts one holder in a column's scarf for several tickets at once, Auto or not, and only the plan's own rules, the person or Tend start one (R-488)"
#[test]
fn the_plans_own_code_tendy_starts_one_holder_for_a_batch_in_a_column_off_auto() {
    let garden = batching();
    let planner = garden.wear_as(&scarf("plan"), Hand::Tendy(tend_sdk::TendyId::parse("plan").unwrap())).unwrap();

    let answer = block_on(plan::batch(&planner, "garden/plan", "review", &tickets(&["THE-1", "THE-2", "THE-3"]), &Brief::new("Build these together.")));

    let session = started(&answer);
    let record = garden.record();
    assert_eq!(record.starts.len(), 1, "one holder for the batch");
    assert_eq!(record.starts[0].scarf, scarf("builder"), "the review column's scarf, though it is off Auto");
    let held = block_on(board(&planner, "garden/plan")).unwrap().held;
    assert_eq!(
        held.iter().map(|each| (each.ticket.as_str(), each.step.as_str())).collect::<Vec<_>>(),
        [("THE-1", "review"), ("THE-2", "review"), ("THE-3", "review")]
    );
    assert!(held.iter().all(|each| each.holder == Hand::Session(session.parse().unwrap()) && !each.starting));
}

#[test]
fn only_the_plans_rules_the_person_or_tend_start_a_batch_and_a_held_ticket_starts_none() {
    let garden = batching();
    let lander = garden.wear_as(&scarf("lander"), Hand::Tendy(tend_sdk::TendyId::parse("lander").unwrap())).unwrap();
    let batch = |cx: &Cx, names: &[&str]| block_on(plan::batch(cx, "garden/plan", "build", &tickets(names), &Brief::new("Build these.")));

    let refused = [wear(&garden, "plan"), lander].map(|cx| batch(&cx, &["THE-1", "THE-2"]));
    let person = garden.wear_as(&scarf("plan"), Hand::Person).unwrap();
    block_on(claim(&person, &cell("THE-2", "build"))).unwrap();
    let held = batch(&person, &["THE-1", "THE-2"]);

    for answer in refused {
        assert!(matches!(&answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied), "{answer:?}");
    }
    assert!(matches!(&held, Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid && refusal.why.contains("THE-2")), "{held:?}");
    assert!(garden.record().starts.is_empty());
    assert_eq!(block_on(board(&person, "garden/plan")).unwrap().held.len(), 1, "only the person's own claim");
}

// traces: T6 keep "plan.batch checks each ticket as plan.start does for a first step, refuses a step the plan does not name and never holds more than its column's batch"
#[test]
fn a_batch_is_refused_a_first_step_ticket_off_the_plan_or_the_persons_an_unknown_step_and_more_than_its_columns_batch() {
    let garden = batching();
    let tend = garden.wear_as(&scarf("plan"), Hand::Tend).unwrap();
    let rows = [("THE-1", None), ("THE-2", Some("a follow-up of a follow-up".to_owned()))].map(|(ticket, person_only)| plan::Row {
        ticket: ticket.to_owned(),
        person_only,
        ..plan::Row::default()
    });
    block_on(plan::told(&tend, "plan", rows.to_vec())).unwrap();
    let planner = garden.wear_as(&scarf("plan"), Hand::Tendy(tend_sdk::TendyId::parse("plan").unwrap())).unwrap();
    let batch = |step: &str, names: &[&str]| block_on(plan::batch(&planner, "garden/plan", step, &tickets(names), &Brief::new("Build these.")));
    let why = |answer: Answer, kind: RefusalKind| match answer {
        Answer::Refused(refusal) if refusal.kind == kind => refusal.why,
        other => panic!("{other:?}"),
    };

    let persons = why(batch("build", &["THE-1", "THE-2"]), RefusalKind::Denied);
    let off_plan = why(batch("build", &["THE-1", "THE-3"]), RefusalKind::Denied);
    let unknown = why(batch("deploy", &["THE-1"]), RefusalKind::Invalid);
    let long = why(batch("review", &["THE-1", "THE-2", "THE-3", "THE-4", "THE-5", "THE-6"]), RefusalKind::Invalid);

    assert_eq!(persons, "THE-2 is a follow-up of a follow-up: only the person starts its build");
    assert_eq!(off_plan, "THE-3 is not on the plan: only the person starts its build");
    assert!(unknown.contains("deploy"), "{unknown}");
    assert!(long.contains('5') && long.contains('6'), "{long}");
    assert!(garden.record().starts.is_empty());
    assert!(block_on(board(&planner, "garden/plan")).unwrap().held.is_empty());
}
