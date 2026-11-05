//! K7's edge into S8 `builder`: what D11 `sessions` needs to spawn a Builder. D11 launches a
//! program for it (an agent scarf) by the id Home's ladders name; it writes the scarf's skills,
//! bodies whole, into the conversation's folder on every launch, so a skill names only tools the
//! Builder picks; and it keeps each brief the Builder is sent word for word, so every brief T3
//! renders for the Builder role passes C5's check against what the Builder picks and reaches the
//! holder unchanged.

use futures::executor::block_on;
use pr::PrRef;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Brief, GardenId, Hand, ScarfId, TendyId, ToolId, Work};

const BUILDER: ScarfId = ScarfId::from_static("builder");
const LANDER: ScarfId = ScarfId::from_static("lander");

/// Every brief T3 renders for the Builder role: a Reviewer's held findings. What a PR owes goes to
/// the Fixer role.
fn builder_briefs() -> Vec<(&'static str, Brief)> {
    let at = PrRef { repo: "o/r".to_owned(), number: 7 };
    vec![("findings", pr::brief::findings(&at))]
}

/// The toolsets of a garden that runs PR work: every tool it could offer the Builder.
fn toolsets() -> Vec<tend_sdk::Toolset> {
    vec![pr::toolset(), push::toolset(), tool_databases::toolset(), tool_tunnels::toolset()]
}

fn every_tool() -> Vec<ToolId> {
    toolsets().iter().flat_map(|set| set.tools.iter().map(|tool| tool.id())).collect()
}

#[test]
fn edge_builder_is_an_agent_scarf_d11_spawns_under_the_id_its_ladder_names() {
    let scarf = scarf_builder::scarf();

    assert_eq!(scarf.id, BUILDER, "D6's resolve_spawn finds the Builder's ladder by this id");
    assert!(!scarf.code_only, "D11 launches a program for a Builder; D24 runs no Builder rules");
}

#[test]
fn edge_builder_skills_d11_writes_into_the_conversation_carry_a_body_naming_only_tools_the_builder_picks() {
    let scarf = scarf_builder::scarf();
    let unpicked: Vec<ToolId> = every_tool().into_iter().filter(|tool| !scarf.tools.contains(tool)).collect();

    for skill in &scarf.skills {
        assert!(!skill.body.trim().is_empty(), "D11 writes {} into the conversation's folder; a skill with no body gives the agent nothing", skill.name);
        let body = Brief::new(skill.body.clone());
        let named: Vec<&ToolId> = unpicked.iter().filter(|tool| body.names(tool)).collect();
        assert!(named.is_empty(), "skill {} names {named:?}, which the Builder cannot call", skill.name);
    }
}

#[test]
fn edge_builder_every_brief_t3_renders_for_the_builder_role_reaches_its_holder_word_for_word() {
    for (shape, brief) in builder_briefs() {
        let garden = Garden::new(toolsets(), vec![scarf_builder::scarf(), fixture::scarf("lander", &[], Vec::new())]);
        let holder = garden.bind(GardenId::from_static("garden"), pr::brief::BUILDER, BUILDER);
        let lander = garden.wear_as(&LANDER, Hand::Tendy(TendyId::from_static("lander"))).unwrap_or_else(|refusal| panic!("{refusal:?}"));

        let work = Work { title: "o/r#7: Seven".to_owned(), brief: brief.clone(), report: None };
        let answer = block_on(lander.hand_off(GardenId::from_static("garden"), pr::brief::BUILDER, work));

        assert!(matches!(answer, Answer::Done(_)), "{shape}: C5 refuses a brief naming a tool the Builder does not pick: {answer:?}");
        let record = garden.record();
        assert_eq!(
            record.briefs.iter().map(|sent| (&sent.to, &sent.text)).collect::<Vec<_>>(),
            vec![(&BUILDER, &brief.text)],
            "{shape}: D11 keeps the text as sent"
        );
        assert_eq!(record.hand_offs.len(), 1, "{shape}: one hand-off, to the role, reaching {holder}");
    }
}

#[test]
fn edge_builder_a_brief_naming_a_tool_the_builder_does_not_pick_never_reaches_d11() {
    let garden = Garden::new(toolsets(), vec![scarf_builder::scarf(), fixture::scarf("lander", &[], Vec::new())]);
    garden.bind(GardenId::from_static("garden"), pr::brief::BUILDER, BUILDER);
    let lander = garden.wear_as(&LANDER, Hand::Tendy(TendyId::from_static("lander"))).unwrap_or_else(|refusal| panic!("{refusal:?}"));

    let work = Work { title: "o/r#7".to_owned(), brief: Brief::new("Merge it with `pr.merge`."), report: None };
    let answer = block_on(lander.hand_off(GardenId::from_static("garden"), pr::brief::BUILDER, work));

    assert!(matches!(answer, Answer::Refused(_)), "the Builder never merges; the Lander does: {answer:?}");
    assert!(garden.record().hand_offs.is_empty(), "a refused hand-off spawns nothing D11 would record");
}
