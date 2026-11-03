//! K7's edge on S11: what D11 takes from the Spec writer when it spawns one. D11's `SpawnSpec`
//! carries the scarf's id (which D6 resolves a ladder for) and the brief's text, written once into
//! the session's own part. So the scarf must be an agent scarf under its own id, picking only
//! ticket tools and an agent's messages. Its brief is its sender's (C5: a scarf writes no brief), and one naming a tool
//! it does not pick is refused before D11 ever records it.

use futures::executor::block_on;
use scarf_spec_writer::scarf;
use tend_sdk::testing::Garden;
use tend_sdk::{Answer, Brief, RefusalKind, ScarfId, ToolId, Toolset};

/// A sender's brief for the Spec writer, naming its ticket and a tool it picks.
fn sent(ticket: &str) -> Brief {
    Brief::new(format!("Write the spec for ticket {ticket} with `tickets.rows`."))
}

fn pr_work() -> Vec<Toolset> {
    vec![tickets::toolset(), tool_messages::toolset(), pr::toolset(), push::toolset(), unblock::toolset(), plan::toolset()]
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
fn the_spec_writer_picks_ticket_tools_and_an_agents_messages_and_nothing_else() {
    let worn = scarf();

    assert!(!worn.tools.is_empty());
    for tool in &worn.tools {
        assert!(
            ["tickets.", "messages.", "plan.rows"].iter().any(|set| tool.as_str().starts_with(set)),
            "{tool} is not a tickets tool, a messages one or the plan's rows"
        );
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
fn a_start_whose_brief_names_a_tool_the_spec_writer_does_not_pick_is_refused_before_d11_records_it() {
    let worn = scarf();
    let garden = Garden::new(pr_work(), vec![worn.clone()]);
    let cx = garden.wear(&worn.id).unwrap();

    for tool in every_tool().into_iter().filter(|tool| !worn.tools.contains(tool)) {
        let answer = block_on(cx.start(&worn.id, Brief::new(format!("Spec THE-42, then call `{tool}`."))));
        assert!(matches!(&answer, Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid), "{tool}: {answer:?}");
    }
    assert!(garden.record().starts.is_empty());
}

#[test]
fn a_start_of_the_spec_writer_on_its_brief_is_accepted_and_carries_that_text_to_the_session() {
    let worn = scarf();
    let garden = Garden::new(pr_work(), vec![worn.clone()]);
    let cx = garden.wear(&worn.id).unwrap();

    let answer = block_on(cx.start(&worn.id, sent("THE-42")));

    assert!(matches!(answer, Answer::Done(_)), "the start was not accepted: {answer:?}");
    let starts = garden.record().starts;
    assert_eq!(starts.len(), 1);
    assert_eq!(starts[0].scarf, worn.id);
    assert_eq!(starts[0].brief.text, sent("THE-42").text);
    assert!(!starts[0].brief.text.trim().is_empty());
}

#[test]
fn a_code_starters_step_brief_naming_no_tool_starts_the_spec_writer_and_reaches_d11_word_for_word() {
    let worn = scarf();
    let garden = Garden::new(pr_work(), vec![worn.clone()]);
    let cx = garden.wear(&worn.id).unwrap();
    let step = Brief::new("Ticket THE-42 is through Triage. Take it through Spec.");

    let answer = block_on(cx.start(&worn.id, step.clone()));

    assert!(matches!(answer, Answer::Done(_)), "a brief naming no tool was not accepted: {answer:?}");
    let starts = garden.record().starts;
    assert_eq!(starts.len(), 1);
    assert_eq!(starts[0].scarf, worn.id);
    assert_eq!(starts[0].brief, step);
}
