//! K7's edge into S8 `builder`: what D11 `sessions` needs to spawn a Builder. D11 launches a
//! program for it (an agent scarf) by the id Home's ladders name; it writes the scarf's skills,
//! bodies whole, into the conversation's folder on every launch, so a skill names only tools the
//! Builder picks; and it keeps each brief the Builder is sent word for word, so every brief T3
//! renders for the Builder role passes C5's check against what the Builder picks and reaches the
//! holder unchanged.

use futures::executor::block_on;
use github::{Author, Ci, Mergeable, PrFacts};
use pr::{Obligation, Owed, PrRef};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Brief, GardenId, Hand, ScarfId, TendyId, ToolId, Work};

const BUILDER: ScarfId = ScarfId::from_static("builder");
const LANDER: ScarfId = ScarfId::from_static("lander");

fn facts(draft: bool, labels: &[&str]) -> PrFacts {
    PrFacts {
        id: "PR_7".to_owned(),
        number: 7,
        title: "Seven".to_owned(),
        url: "https://github.com/o/r/pull/7".to_owned(),
        author: Author { login: "brian".to_owned(), bot: false },
        association: github::Association::Member,
        fork: false,
        labels: labels.iter().map(|label| (*label).to_owned()).collect(),
        head: "head0000000000000000000000000000000000007".to_owned(),
        head_ref: "brian/seven".to_owned(),
        base_ref: "main".to_owned(),
        base_head: "base0000000000000000000000000000000000001".to_owned(),
        draft,
        mergeable: if draft { Mergeable::Conflicting } else { Mergeable::Mergeable },
        queue_position: None,
        auto_merge: false,
        ci: Some(Ci::Red),
        passed_checks: Vec::new(),
        requested_reviewers: Vec::new(),
        reviews: Vec::new(),
        dismissals: Vec::new(),
        tend: Some("tend-agent".to_owned()),
        whole: true,
        comments: Vec::new(),
        threads: Vec::new(),
    }
}

fn owes(ids: &[&str]) -> Owed {
    Owed { fix: ids.iter().map(|id| Obligation { id: (*id).to_owned(), reason: format!("{id} is open"), bot: false }).collect(), followups: Vec::new() }
}

/// Every brief T3 renders for the Builder role: a fix with CI and a thread owed, a draft's
/// rebase-only pass, the same two on an adr-labelled PR, and a Reviewer's held findings.
fn builder_briefs() -> Vec<(&'static str, Brief)> {
    let at = PrRef { repo: "o/r".to_owned(), number: 7 };
    vec![
        ("fix", pr::brief::fix(&at, &facts(false, &[]), &owes(&["ci:build", "thread:T1"]))),
        ("rebase-only", pr::brief::fix(&at, &facts(true, &[]), &owes(&["conflict:main"]))),
        ("adr fix", pr::brief::fix(&at, &facts(false, &[pr::ADR_LABEL]), &owes(&["ci:build", "conflict:main"]))),
        ("adr rebase-only", pr::brief::fix(&at, &facts(true, &[pr::ADR_LABEL]), &owes(&["conflict:main"]))),
        ("findings", pr::brief::findings(&at)),
    ]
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

    assert!(!scarf.skills.is_empty(), "the card names the fixing skill");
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

/// Contract pin: the words an agent reads are the contract, and no test runs the agent. The Lander
/// mails the session fixing a stacked PR "rebase … onto it" when the PR below moves; D11 runs that
/// session with the fixing skill and the fix brief. Each of those lists when a rebase is allowed,
/// so each must count that restack among them, or the Builder holds a rule refusing the mail.
#[test]
fn edge_builder_the_rebase_rules_d11_hands_the_builder_allow_the_restack_the_lander_mails_it() {
    let scarf = scarf_builder::scarf();
    let skills = scarf.skills.iter().map(|skill| (skill.name.to_string(), skill.body.clone()));
    let briefs = builder_briefs().into_iter().filter(|(shape, _)| *shape != "findings").map(|(shape, brief)| (shape.to_owned(), brief.text));

    let silent: Vec<String> = skills.chain(briefs).filter(|(_, text)| !text.to_lowercase().contains("restack")).map(|(name, _)| name).collect();

    assert_eq!(silent, Vec::<String>::new(), "these forbid a rebase while the branch is only behind its base, and never allow the Lander's restack");
}
