//! Every `tools/*` toolset and `scarves/*` scarf the daemon is compiled with: the list R2 builds
//! the registry, the tool table and the rule table from. A new tool or scarf is listed here.

use tend_runtime::Runtime;
use tend_sdk::wire::{Garden, GardenId, GardenPlan};
use tend_sdk::{Caller, Hand, Refusal, Scarf, ScarfId, Toolset, ToolsetId};

pub fn toolsets() -> Vec<Toolset> {
    vec![
        plan::toolset(),
        pr::toolset(),
        push::toolset(),
        tickets::toolset(),
        tool_board::toolset(),
        tool_databases::toolset(),
        tool_hours::toolset(),
        tool_messages::toolset(),
        tool_overseer::toolset(),
        tool_safety_rules::toolset(),
        tool_session::toolset(),
        tool_tunnels::toolset(),
        tool_verdicts::toolset(),
        unblock::toolset(),
    ]
}

/// The Safety gate (S17) is not listed: one scarf answers judge events, so `tracer::safety` puts it
/// in place of the tracer's allow-all for the binary, while C9's harness keeps its own judge.
pub fn scarves() -> Vec<Scarf> {
    vec![
        scarf_builder::scarf(),
        scarf_github::scarf(),
        scarf_home::scarf(),
        scarf_lander::scarf(),
        scarf_pantry::scarf(),
        scarf_plan::scarf(),
        scarf_reviewer::scarf(),
        scarf_safety_reviewer::scarf(),
        scarf_scout::scarf(),
        scarf_spec_writer::scarf(),
        scarf_tunnels::scarf(),
    ]
    .into_iter()
    .chain(scarf_upkeep::scarves())
    .collect()
}

/// What the Errands garden picks: the scarves one-off work wears.
pub fn errands() -> Vec<ScarfId> {
    ["builder", "reviewer", "scout", "spec-writer"].map(ScarfId::from_static).to_vec()
}

/// The caller a read of `garden`'s plan acts for.
fn plan_reader(garden: &GardenId) -> Caller {
    Caller { who: Hand::Tend, scarf: ScarfId::from_static("plan"), garden: garden.clone() }
}

/// What is kept of `garden`'s plan, when it `picks` the plan's rules.
pub(crate) fn plan_of(runtime: &Runtime, garden: &GardenId, picks: &[ScarfId]) -> Option<GardenPlan> {
    let picks_it = picks.iter().any(|scarf| scarf.as_str() == "plan");
    picks_it.then(|| plan::view(&runtime.reading(plan_reader(garden), &ToolsetId::from_static("plan"))).ok()).flatten()
}

/// `gardens`, each that picks the plan's rules with what is kept of its plan.
pub(crate) fn with_plans(runtime: &Runtime, gardens: Vec<Garden>) -> Vec<Garden> {
    gardens.into_iter().map(|garden| Garden { plan: plan_of(runtime, &garden.id, &garden.scarves), ..garden }).collect()
}

/// `garden`'s plan goes with it.
pub(crate) async fn forget_plan(runtime: &Runtime, garden: &GardenId) -> Result<(), Refusal> {
    let toolset = ToolsetId::from_static("plan");
    plan::forget(&runtime.reading(plan_reader(garden), &toolset))?;
    runtime.keep(&toolset).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use tend_registry::Registry;
    use tend_sdk::{ScarfBook, ToolId};

    use super::*;

    #[test]
    fn every_compiled_tool_and_scarf_is_in_the_registry_without_a_clash() {
        let registry = Registry::new(toolsets(), scarves()).unwrap();

        for tool in [
            "pool.status",
            "pool.reclaim",
            "database",
            "releaseDatabase",
            "hours.now",
            "board.page",
            "board.reply",
            "board.resolve",
            "board.read",
            "monitors.add",
            "monitors.list",
            "monitors.remove",
            "files.give",
            "files.reveal",
            "workflows.run",
            "peers.list",
            "peers.transcript",
            "messages.mail",
            "messages.ask",
            "overseer.stalls",
            "overseer.press",
            "overseer.cross_garden",
            "overseer.note",
            "overseer.raise_expired",
            "overseer.suggest_garden",
            "overseer.end_met",
            "safety.classify",
            "tunnel",
            "closeTunnel",
            "tunnels.list",
            "safety.verdict",
            "safety.askBrianSaid",
            "safety.brianSaid",
            "github.pulls",
            "plan.start",
            "plan.rail",
            "plan.claim",
            "plan.settle",
            "plan.board",
            "plan.rows",
            "plan.draft",
            "push",
            "squash",
            "tickets.rows",
            "tickets.led",
            "tickets.file",
            "unblock.step",
            "unblock.clear",
        ]
        .into_iter()
        .chain(pr::VERBS)
        {
            assert!(registry.input(&ToolId::parse(tool).unwrap()).is_some(), "{tool} is not in the registry");
        }
        for scarf in ["builder", "github", "home", "lander", "pantry", "plan", "reviewer", "safety-reviewer", "scout", "spec-writer", "tunnels", "upkeep"] {
            assert!(ScarfBook::scarf(&registry, &ScarfId::parse(scarf).unwrap()).is_some(), "the {scarf} scarf is not in the registry");
        }
    }

    #[test]
    fn errands_picks_only_scarves_an_agent_can_wear_and_never_homes_or_the_safety_reviewers() {
        let compiled = scarves();

        for pick in errands() {
            let scarf = compiled.iter().find(|scarf| scarf.id == pick);
            assert!(scarf.is_some_and(|scarf| !scarf.code_only), "{pick} is no agent scarf");
            assert!(pick.as_str() != "home" && pick.as_str() != "safety-reviewer", "{pick} is not one-off work");
        }
    }

    #[test]
    fn every_agent_scarf_picks_an_agents_mail_and_ask_and_no_code_only_scarf_does() {
        let messages = [ToolId::from_static("messages.mail"), ToolId::from_static("messages.ask")];

        for scarf in scarves() {
            let picks = messages.iter().filter(|tool| scarf.tools.contains(tool)).count();
            let expected = if scarf.code_only { 0 } else { messages.len() };
            assert_eq!(picks, expected, "the {} scarf picks {picks} of the messages tools", scarf.id);
        }
    }

    #[test]
    fn every_compiled_setting_and_secret_is_declared_once_inside_its_owners_namespace() {
        let declared = tend_settings::Declarations::of(&toolsets(), &scarves());

        assert!(declared.is_ok(), "{:?}", declared.err());
    }
}
