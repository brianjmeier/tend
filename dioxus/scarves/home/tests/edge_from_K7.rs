//! K7's edge into S20 `home`: what D11 `sessions` needs to spawn the Home Tendy. D11 launches a
//! program for an agent scarf only, under the scarf id Home's ladders and the unblock ladder's last
//! rung name; R2 spawns it by Tend's hand with the brief K13's ledger names (`scarf_home::brief`),
//! which must name only tools `home` picks (D3 refuses any other start), and D11 keeps that brief
//! whole for `Words`.

use futures::executor::block_on;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Hand, ScarfId, SessionId, ToolId};

const HOME: ScarfId = ScarfId::from_static("home");
const OVERSEER: [&str; 7] =
    ["overseer.stalls", "overseer.press", "overseer.cross_garden", "overseer.note", "overseer.raise_expired", "overseer.suggest_garden", "overseer.end_met"];

#[test]
fn edge_home_is_an_agent_scarf_under_the_id_the_unblock_ladder_hands_to() {
    let scarf = scarf_home::scarf();

    assert_eq!(scarf.id, HOME, "Home's ladders serve it, and T5's last rung's role binds to it, by this id");
    assert!(!scarf.code_only, "D11 launches a program for the Home Tendy; D24 never runs it as code");
    for tool in OVERSEER {
        assert!(scarf.tools.contains(&ToolId::from_static(tool)), "home picks {tool}: {:?}", scarf.tools);
    }
}

#[test]
fn edge_home_spawned_by_tend_with_its_brief_joins_the_roster_with_no_parent_and_is_told_that_brief_whole() {
    let garden = Garden::new(vec![tool_overseer::toolset()], vec![scarf_home::scarf(), fixture::scarf("root", &[], Vec::new())]);
    let tend = garden.wear_as(&ScarfId::from_static("root"), Hand::Tend).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let brief = scarf_home::brief();

    let answer = block_on(tend.start(&HOME, brief.clone()));

    let Answer::Done(done) = answer else { panic!("Home's brief names only tools home picks, so its start is not refused: {answer:?}") };
    let session: SessionId = done.fields()["started"].as_str().unwrap_or_default().parse().unwrap_or_else(|error| panic!("{error:?}"));
    let entry = tend.roster().get(&session).cloned().unwrap_or_else(|| panic!("{session} is on the roster at once"));
    assert_eq!((entry.scarf, entry.parent), (HOME, None), "Tend's start has no parent");
    let told = block_on(tend.told(&session)).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    assert_eq!(told.brief, Some(brief.clone()), "D11 keeps the brief Home was started with, whole");
    for tool in OVERSEER {
        assert!(brief.names(&ToolId::from_static(tool)), "the brief names {tool}, so the Home Tendy knows its tools: {}", brief.text);
    }
}
