//! Every `tools/*` toolset and `scarves/*` scarf the daemon is compiled with: the list R2 builds
//! the registry, the tool table and the rule table from. A new tool or scarf is listed here.

use tend_sdk::{Scarf, Toolset};

pub fn toolsets() -> Vec<Toolset> {
    vec![
        plan::toolset(),
        pr::toolset(),
        push::toolset(),
        tickets::toolset(),
        tool_databases::toolset(),
        tool_hours::toolset(),
        tool_overseer::toolset(),
        tool_safety_rules::toolset(),
        tool_tunnels::toolset(),
        tool_verdicts::toolset(),
        unblock::toolset(),
    ]
}

pub fn scarves() -> Vec<Scarf> {
    vec![scarf_plan::scarf(), scarf_spec_writer::scarf(), scarf_upkeep::scarf()]
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use tend_registry::Registry;
    use tend_sdk::{ScarfBook, ScarfId, ToolId};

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
            "overseer.stalls",
            "overseer.press",
            "overseer.cross_garden",
            "overseer.note",
            "overseer.raise_expired",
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
        for scarf in ["plan", "spec-writer", "upkeep"] {
            assert!(ScarfBook::scarf(&registry, &ScarfId::parse(scarf).unwrap()).is_some(), "the {scarf} scarf is not in the registry");
        }
    }
}
