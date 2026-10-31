//! K7's edge into S17 `safety-gate` where it meets D11 `sessions`: the reviewer's lifecycle. The
//! gate, run by D24 as its Tendy's own hand, spawns one reviewer per working session through
//! `Cx::start` (D11's spawn) and, once the roster no longer holds that session, ends the reviewer
//! through `Cx::end` (D11's end, which only the starting hand may call), so no reviewer outlives
//! its session waiting for a sweep (KI-24, CS-08).

use std::path::PathBuf;

use futures::executor::block_on;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::Clock;
use tend_sdk::{Event, GardenId, Hand, MachineId, Outcome, RosterEntry, RuleId, ScarfId, SessionId, TendyId, WorkState};

const GATE: ScarfId = ScarfId::from_static("safety-gate");
const REVIEWER: ScarfId = ScarfId::from_static("safety-reviewer");

fn worker() -> RosterEntry {
    RosterEntry {
        id: SessionId::from_static("worker"),
        callsign: "worker-sign".to_owned(),
        scarf: ScarfId::from_static("builder"),
        garden: GardenId::from_static("garden"),
        host: MachineId::parse("mac").unwrap_or_else(|error| panic!("{error}")),
        worktree: Some(PathBuf::from("/work/worker")),
        state: WorkState::Working { verb: "building".to_owned() },
        parent: None,
    }
}

fn garden() -> Garden {
    Garden::new(
        vec![tool_verdicts::toolset(), tool_hours::toolset(), tool_safety_rules::toolset()],
        vec![
            scarf_safety_gate::scarf(),
            fixture::scarf("safety-reviewer", &["safety.verdict", "safety.askBrianSaid", "safety.brianSaid"], Vec::new()),
            fixture::scarf("builder", &[], Vec::new()),
        ],
    )
}

fn failed(outcomes: &[(RuleId, Outcome)]) -> Vec<String> {
    outcomes.iter().filter(|(_, outcome)| matches!(outcome, Outcome::Failed(_))).map(|(rule, outcome)| format!("{rule}: {outcome:?}")).collect()
}

#[test]
fn edge_safety_gate_spawns_one_reviewer_per_working_session_and_ends_it_once_the_session_leaves_the_roster() {
    let garden = garden();
    garden.roster().put(worker());
    let gate = garden.wear_as(&GATE, Hand::Tendy(TendyId::from_static("safety"))).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let working = || Event::SessionChanged { session: SessionId::from_static("worker"), state: WorkState::Working { verb: "building".to_owned() } };

    let first = block_on(garden.emit(&gate, working()));
    let again = block_on(garden.emit(&gate, working()));

    assert_eq!(failed(&first).into_iter().chain(failed(&again)).collect::<Vec<_>>(), Vec::<String>::new());
    let starts = garden.record().starts;
    assert_eq!(starts.len(), 1, "one reviewer per session, however often D11 says it works: {starts:?}");
    assert_eq!((&starts[0].scarf, &starts[0].by), (&REVIEWER, &Hand::Tendy(TendyId::from_static("safety"))));
    let reviewer = starts[0].session.clone();

    garden.roster().remove(&SessionId::from_static("worker"));
    let gone = block_on(garden.emit(&gate, Event::SessionChanged { session: SessionId::from_static("worker"), state: WorkState::Done { handed_to: None } }));

    assert_eq!(failed(&gone), Vec::<String>::new());
    let ended: Vec<SessionId> = garden.record().ends.into_iter().map(|(session, _)| session).collect();
    assert_eq!(ended, vec![reviewer.clone()], "the gate ends its reviewer through D11's end, by the hand that started it");
    assert!(garden.roster().roster().get(&reviewer).is_none(), "no reviewer is left for a sweep");
}

#[test]
fn edge_safety_gate_restarted_by_d24_ends_the_reviewer_of_a_session_that_left_while_it_was_down() {
    let garden = garden();
    garden.roster().put(worker());
    let safety = || garden.wear_as(&GATE, Hand::Tendy(TendyId::from_static("safety"))).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let working = Event::SessionChanged { session: SessionId::from_static("worker"), state: WorkState::Working { verb: "building".to_owned() } };
    block_on(garden.emit(&safety(), working));
    let reviewer = garden.record().starts.first().map(|start| start.session.clone()).unwrap_or_else(|| panic!("the working session has a reviewer"));

    garden.roster().remove(&SessionId::from_static("worker"));
    let restarted = safety();
    let at = garden.world().clock.wall();
    let woke: Vec<_> = [Event::Started, Event::Tick { at }].into_iter().flat_map(|event| block_on(garden.emit(&restarted, event))).collect();

    assert_eq!(failed(&woke), Vec::<String>::new());
    let ended: Vec<SessionId> = garden.record().ends.into_iter().map(|(session, _)| session).collect();
    assert_eq!(
        ended,
        vec![reviewer],
        "D24 hands a restarted Tendy `Started` and its ticks, never the changes it missed; the gate's own record says which reviewers it still runs"
    );
}
