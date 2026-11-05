#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use pr::PrRef;
use pr::brief::{self, BUILDER};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Brief, GardenId, Hand, ScarfId, Work};

fn at() -> PrRef {
    PrRef { repo: "o/r".to_owned(), number: 7 }
}

/// Hands `brief` to the Builder role as the Lander would, and answers what the hand-off answered.
fn hand_to_builder(brief: Brief) -> Answer {
    let toolsets = vec![pr::toolset(), push::toolset(), tool_databases::toolset(), tool_tunnels::toolset()];
    let garden = Garden::new(toolsets, vec![scarf_builder::scarf(), fixture::scarf("lander", &[], Vec::new())]);
    let here = GardenId::from_static("garden");
    garden.bind(here.clone(), BUILDER, ScarfId::from_static("builder"));
    let lander = garden.wear_as(&ScarfId::from_static("lander"), Hand::Tend).unwrap();
    block_on(lander.hand_off(here, BUILDER, Work { title: "Fix o/r#7".to_owned(), brief, report: None }))
}

// traces: S8 keep "Self-review findings come to the Builder"
#[test]
fn the_reviewers_held_findings_reach_the_builder_and_hold_an_adr_push_for_the_person() {
    let findings = brief::findings(&at());

    assert!(findings.text.contains("`Push it.`"), "{}", findings.text);
    assert!(matches!(hand_to_builder(findings), Answer::Done(_)));
}

// traces: S8 keep "The PR workers' own writes in TS"
// traces: S8 not "Workers' pantry/tunnels switches"
#[test]
fn the_builder_picks_databases_and_tunnels_whatever_any_setting_says_and_declares_no_switch() {
    let scarf = scarf_builder::scarf();
    let picked: Vec<&str> = scarf.tools.iter().map(|tool| tool.as_str()).collect();

    let declared: Vec<&str> = scarf.settings.iter().map(|setting| setting.id.as_str()).collect();
    assert_eq!(declared, ["builder.repository"], "the Builder declares a setting besides the repository its worktrees check out");
    assert!(scarf.secrets.is_empty());
    for tool in [
        "database",
        "releaseDatabase",
        "tunnel",
        "closeTunnel",
        "push",
        "pr.report_fix",
        "messages.mail",
        "messages.ask",
        "messages.withdraw",
        "pr.edit",
        "pr.attach",
        "pr.merge_rules",
        "pr.rule_met",
        "pr.set_gate",
        "squash",
    ] {
        assert!(picked.contains(&tool), "{tool}");
    }
    assert!(!scarf.code_only);
    assert!(scarf.skills.is_empty(), "the fixing skill is the Fixer's");
}

// traces: S8 not "revise requests"
#[test]
fn nothing_the_builder_picks_or_is_told_asks_for_a_revise() {
    let scarf = scarf_builder::scarf();
    let told = [brief::findings(&at()).text];

    assert!(scarf.rules.is_empty());
    assert!(scarf.tools.iter().all(|tool| !tool.as_str().contains("revise")));
    assert!(told.iter().all(|text| !text.to_lowercase().contains("revise")), "{told:?}");
}
