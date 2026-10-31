#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Hand, ScarfId};

/// A garden holding every PR-work toolset, so a brief that named a tool outside the ticket tools
/// would be refused.
fn garden() -> Garden {
    let toolsets = vec![tickets::toolset(), plan::toolset(), pr::toolset(), push::toolset(), unblock::toolset()];
    Garden::new(toolsets, vec![scarf_spec_writer::scarf(), fixture::scarf("plan", &[], Vec::new())])
}

#[test]
fn a_spec_writer_started_on_a_ticket_reads_a_brief_naming_that_ticket_and_only_ticket_tools() {
    let garden = garden();
    let starter = garden.wear_as(&"plan".parse().unwrap(), Hand::Person).unwrap();

    let answer = block_on(starter.start(&ScarfId::from_static("spec-writer"), scarf_spec_writer::brief("THE-4325")));

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    let rendered = &garden.record().briefs[0];
    assert!(rendered.text.contains("THE-4325"));
    let every_tool: Vec<_> = [tickets::toolset(), plan::toolset(), pr::toolset(), push::toolset(), unblock::toolset()]
        .into_iter()
        .flat_map(|set| set.tools)
        .map(|tool| tool.id())
        .filter(|tool| scarf_spec_writer::brief("THE-4325").names(tool))
        .map(|tool| tool.to_string())
        .collect();
    assert_eq!(every_tool, vec!["tickets.rows", "tickets.file"]);
}

#[test]
fn the_spec_writer_picks_the_ticket_tools_alone() {
    let picked: Vec<String> = scarf_spec_writer::scarf().tools.iter().map(ToString::to_string).collect();

    assert_eq!(picked, vec!["tickets.rows", "tickets.led", "tickets.file"]);
    assert!(!scarf_spec_writer::scarf().code_only);
}
