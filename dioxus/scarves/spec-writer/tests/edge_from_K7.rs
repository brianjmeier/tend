//! K7's edge on S11: what D11 takes from the Spec writer when it spawns one. D11's `SpawnSpec`
//! carries the scarf's id (which D6 resolves a ladder for) and the brief's text, written once into
//! the session's own part. So the scarf must be an agent scarf under its own id, picking only
//! ticket tools, and the brief it renders must name the ticket it specs and only tools it picks,
//! or C5 refuses the start before D11 ever records it.

use futures::executor::block_on;
use scarf_spec_writer::{brief, scarf};
use tend_sdk::testing::Garden;
use tend_sdk::{Answer, ScarfId, ToolId, Toolset};

fn pr_work() -> Vec<Toolset> {
    vec![tickets::toolset(), pr::toolset(), push::toolset(), unblock::toolset(), plan::toolset()]
}

fn every_tool() -> Vec<ToolId> {
    pr_work().iter().flat_map(|set| set.tools.iter().map(|tool| tool.id())).collect()
}

#[test]
fn the_spec_writer_is_an_agent_scarf_d11_spawns_under_the_id_ladders_name() {
    let worn = scarf();

    assert_eq!(worn.id, "spec-writer".parse::<ScarfId>().unwrap());
    assert!(!worn.code_only, "D11 spawns a program for the Spec writer; a code-only scarf runs none");
}

#[test]
fn the_spec_writer_picks_ticket_tools_and_nothing_else() {
    let worn = scarf();

    assert!(!worn.tools.is_empty());
    for tool in &worn.tools {
        assert!(tool.as_str().starts_with("tickets."), "{tool} is not a tickets tool");
    }
}

#[test]
fn every_tool_the_spec_writer_picks_is_one_a_pr_work_garden_offers() {
    let offered = every_tool();

    for tool in &scarf().tools {
        assert!(offered.contains(tool), "{tool} is picked but no toolset offers it");
    }
}

#[test]
fn the_brief_names_the_ticket_it_specs_and_not_another() {
    let forty_two = brief("THE-42");
    let forty_three = brief("THE-43");

    assert!(forty_two.text.contains("THE-42"));
    assert!(!forty_two.text.contains("THE-43"));
    assert!(forty_three.text.contains("THE-43"));
}

#[test]
fn the_brief_names_a_tool_the_spec_writer_picks_and_no_tool_it_does_not() {
    let picks = scarf().tools;
    let rendered = brief("THE-42");

    let named: Vec<ToolId> = every_tool().into_iter().filter(|tool| rendered.names(tool)).collect();

    assert!(!named.is_empty(), "the brief names no tool, so the agent cannot file the spec");
    for tool in &named {
        assert!(picks.contains(tool), "the brief names {tool}, which the Spec writer does not pick");
    }
}

#[test]
fn a_start_of_the_spec_writer_on_its_brief_is_accepted_and_carries_that_text_to_the_session() {
    let worn = scarf();
    let garden = Garden::new(pr_work(), vec![worn.clone()]);
    let cx = garden.wear(&worn.id).unwrap();

    let answer = block_on(cx.start(&worn.id, brief("THE-42")));

    assert!(matches!(answer, Answer::Done(_)), "the start was not accepted: {answer:?}");
    let starts = garden.record().starts;
    assert_eq!(starts.len(), 1);
    assert_eq!(starts[0].scarf, worn.id);
    assert_eq!(starts[0].brief.text, brief("THE-42").text);
    assert!(!starts[0].brief.text.trim().is_empty());
}
