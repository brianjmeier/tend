#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Brief, Hand, RefusalKind, ScarfId};

/// A garden holding every PR-work toolset, so a brief naming a tool outside the ticket tools names
/// one some toolset holds.
fn garden() -> Garden {
    let toolsets = vec![tickets::toolset(), plan::toolset(), pr::toolset(), push::toolset(), unblock::toolset()];
    Garden::new(toolsets, vec![scarf_spec_writer::scarf(), fixture::scarf("plan", &[], Vec::new())])
}

fn start(garden: &Garden, brief: &str) -> Answer {
    let starter = garden.wear_as(&"plan".parse().unwrap(), Hand::Person).unwrap();
    block_on(starter.start(&ScarfId::from_static("spec-writer"), Brief::new(brief)))
}

#[test]
fn a_spec_writer_started_on_a_brief_naming_its_ticket_and_ticket_tools_reads_that_brief() {
    let garden = garden();
    let brief = "Write the spec for ticket THE-4325. Read it with `tickets.rows`; file follow-ups with `tickets.file`.";

    let answer = start(&garden, brief);

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_eq!(garden.record().briefs[0].text, brief);
}

#[test]
fn a_spec_writer_start_whose_brief_names_a_tool_beyond_the_ticket_tools_is_refused() {
    let garden = garden();

    let answer = start(&garden, "Write the spec for ticket THE-4325, then land it with `pr.merge`.");

    let Answer::Refused(refusal) = answer else { panic!("{answer:?}") };
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("pr.merge"), "{}", refusal.why);
    assert!(garden.record().starts.is_empty());
}

#[test]
fn the_spec_writer_picks_the_ticket_tools_and_an_agents_messages_alone() {
    let picked: Vec<String> = scarf_spec_writer::scarf().tools.iter().map(ToString::to_string).collect();

    assert_eq!(picked, vec!["tickets.rows", "tickets.file", "plan.rows", "messages.mail", "messages.ask", "messages.withdraw"]);
    assert!(!scarf_spec_writer::scarf().code_only);
}
