//! K7's edge into S15 `tunnels`: what D24 `tendies` needs to run Tunnels as a code Tendy. D24
//! runs its rules as `Hand::Tendy(id)`; an agent's tunnel closes once the roster D11 fills no
//! longer holds the agent, whether D24 hands the rule that session's change or only its next tick;
//! a tunnel whose opener still works, or that nobody in Tend opened, stays up; a run with nothing
//! to close settles.

use std::path::PathBuf;

use futures::executor::block_on;
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Clock, Command, Exit, MachineId, Output, Script};
use tend_sdk::{Answer, Cx, Event, GardenId, Hand, Outcome, RosterEntry, RuleId, ScarfId, SessionId, TendyId, ToolId, WorkState};

const TUNNELS: ScarfId = ScarfId::from_static("tunnels");
const BUILDER: ScarfId = ScarfId::from_static("builder");
const TUNNEL: ToolId = ToolId::from_static("tunnel");

fn ends(stdout: &str) -> Script {
    Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::new() })
}

fn builder(id: &'static str) -> RosterEntry {
    RosterEntry {
        id: SessionId::from_static(id),
        callsign: format!("{id}-sign"),
        scarf: BUILDER,
        garden: GardenId::from_static("garden"),
        host: MachineId::parse("mac").unwrap_or_else(|error| panic!("{error}")),
        worktree: Some(PathBuf::from(format!("/work/{id}"))),
        state: WorkState::Working { verb: "building".to_owned() },
        parent: None,
    }
}

/// A garden with the real T10 over a scripted tunnel script, where builder `gone` opened :3000,
/// builder `here` opened :4000, and :5000 was opened outside Tend; and Tunnels as D24 runs it.
fn garden() -> (Garden, Cx) {
    let garden = Garden::new(vec![tool_tunnels::toolset()], vec![scarf_tunnels::scarf(), fixture::scarf("builder", &["tunnel"], Vec::new())]);
    garden.choose("tunnels.host".parse().unwrap_or_else(|error| panic!("{error:?}")), json!("devbox"));
    garden.choose("tunnels.user".parse().unwrap_or_else(|error| panic!("{error:?}")), json!("brian"));
    let processes = &garden.world().processes;
    processes.script_args("tunnel", ["3000"], ends("Tunnel :3000 up (PID 30)\n"));
    processes.script_args("tunnel", ["4000"], ends("Tunnel :4000 up (PID 40)\n"));
    processes.script_args("tunnel", ["stop"], ends(""));
    processes.script_args("tunnel", ["ls"], ends(":3000 PID 30\n:4000 PID 40\n:5000 PID 50\n"));
    for (id, port) in [("gone", 3000), ("here", 4000)] {
        garden.roster().put(builder(id));
        let cx = garden.wear_as(&BUILDER, Hand::Session(SessionId::from_static(id))).unwrap_or_else(|refusal| panic!("{refusal:?}"));
        let answer = block_on(cx.call(&TUNNEL, json!({ "port": port })));
        assert!(matches!(answer, Answer::Done(_)), "{id} opens :{port}: {answer:?}");
    }
    let tunnels = garden.wear_as(&TUNNELS, Hand::Tendy(TendyId::from_static("tunnels"))).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    (garden, tunnels)
}

/// The ports a stop was run for: the tunnel script is the system this scarf drives, and a stop is
/// what it reads.
fn stopped(garden: &Garden) -> Vec<String> {
    let stops = garden.world().processes.ran().into_iter().filter(|run: &Command| run.args.first().is_some_and(|arg| arg == "stop"));
    stops.flat_map(|run| run.args.into_iter().skip(1)).collect()
}

fn failed(outcomes: &[(RuleId, Outcome)]) -> Vec<String> {
    outcomes.iter().filter(|(_, outcome)| matches!(outcome, Outcome::Failed(_))).map(|(rule, outcome)| format!("{rule}: {outcome:?}")).collect()
}

#[test]
fn edge_tunnels_is_a_code_tendy_scarf_whose_rules_d24_can_tell_apart() {
    let scarf = scarf_tunnels::scarf();

    assert!(scarf.code_only, "D24 runs Tunnels' rules; D11 never launches a program for it");
    let mut ids: Vec<_> = scarf.rules.iter().map(|rule| rule.id()).collect();
    let all = ids.len();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), all, "D24 logs and counts each run by its rule id, so no two rules share one");
    assert!(!scarf.rules.is_empty() && scarf.rules.iter().all(|rule| !rule.wakes_on().is_empty()), "a rule that wakes on nothing never runs");
}

#[test]
fn edge_tunnels_an_agents_tunnel_closes_when_the_roster_no_longer_holds_it_and_no_other_does() {
    let (garden, tunnels) = garden();
    garden.roster().remove(&SessionId::from_static("gone"));

    let outcomes =
        block_on(garden.emit(&tunnels, Event::SessionChanged { session: SessionId::from_static("gone"), state: WorkState::Done { handed_to: None } }));

    assert_eq!(failed(&outcomes), Vec::<String>::new(), "a close run as the Tendy's own hand settles");
    assert_eq!(stopped(&garden), vec!["3000".to_owned()], "only the gone agent's tunnel closes; a working agent's and one opened outside Tend stay up");
}

#[test]
fn edge_tunnels_the_next_tick_closes_the_tunnel_of_an_agent_that_left_without_an_event() {
    let (garden, tunnels) = garden();
    garden.roster().remove(&SessionId::from_static("gone"));

    let at = garden.world().clock.wall();
    let outcomes = block_on(garden.emit(&tunnels, Event::Tick { at }));

    assert_eq!(failed(&outcomes), Vec::<String>::new());
    assert_eq!(stopped(&garden), vec!["3000".to_owned()], "D24's tick is the pass that catches an end it never heard");
}

#[test]
fn edge_tunnels_a_change_of_a_working_agent_closes_nothing_and_settles() {
    let (garden, tunnels) = garden();

    let outcomes = block_on(garden.emit(&tunnels, Event::SessionChanged { session: SessionId::from_static("here"), state: WorkState::Idle }));

    assert_eq!(failed(&outcomes), Vec::<String>::new(), "nothing to close is not a failure D24 would count");
    assert_eq!(stopped(&garden), Vec::<String>::new(), "a resting agent keeps its tunnel");
}
