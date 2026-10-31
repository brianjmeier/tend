//! K7's edge into S18 `safety-reviewer`: what D11 `sessions` needs to spawn a reviewer. D11
//! launches a program for an agent scarf only, under the scarf id Home's ladders and the gate's
//! start name; the brief the reviewer is started with names only tools it picks (D3 refuses any
//! other start), and D11 keeps that brief whole for `Words`.

use futures::executor::block_on;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Hand, ScarfId, SessionId, TendyId, ToolId};

const REVIEWER: ScarfId = ScarfId::from_static("safety-reviewer");

#[test]
fn edge_safety_reviewer_is_an_agent_scarf_under_the_id_its_starter_names() {
    let scarf = scarf_safety_reviewer::scarf();

    assert_eq!(scarf.id, REVIEWER, "the gate starts it, and Home's ladders serve it, by this id");
    assert!(!scarf.code_only, "D11 launches a program for the reviewer; D24 never runs it as code");
    for tool in ["safety.verdict", "safety.askBrianSaid", "safety.brianSaid"] {
        assert!(scarf.tools.contains(&ToolId::from_static(tool)), "the reviewer answers through {tool}: {:?}", scarf.tools);
    }
}

#[test]
fn edge_safety_reviewer_a_reviewer_started_with_its_brief_joins_the_roster_and_is_told_that_brief_whole() {
    let garden = Garden::new(vec![tool_verdicts::toolset()], vec![scarf_safety_reviewer::scarf(), fixture::scarf("safety-gate", &[], Vec::new())]);
    let gate =
        garden.wear_as(&ScarfId::from_static("safety-gate"), Hand::Tendy(TendyId::from_static("safety"))).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let brief = tool_verdicts::reviewer_brief();

    let answer = block_on(gate.start(&REVIEWER, brief.clone()));

    let Answer::Done(done) = answer else { panic!("the reviewer's own brief names only tools it picks, so its start is not refused: {answer:?}") };
    let session: SessionId = done.fields()["started"].as_str().unwrap_or_default().parse().unwrap_or_else(|error| panic!("{error:?}"));
    let entry = gate.roster().get(&session).cloned().unwrap_or_else(|| panic!("{session} is on the roster at once"));
    assert_eq!(entry.scarf, REVIEWER);
    assert_eq!(entry.parent, None, "a Tendy's start has no parent, so the reviewer sits in no reviewed session's tree");
    let told = block_on(gate.told(&session)).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    assert_eq!(told.brief, Some(brief), "D11 keeps the brief the reviewer was started with, whole");
}
