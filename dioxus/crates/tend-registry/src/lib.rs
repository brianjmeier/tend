//! The compiled tools and scarves: every tool by its id, every scarf by its id with the tools it
//! picks and the settings, secrets, skills, template and rules it declares. Built once, from what
//! the daemon was compiled with; a scarf that picks a tool no toolset has, or two tools or two
//! scarves under one id, is a clash. Fills C5's `ScarfBook`.

use std::collections::BTreeMap;
use std::collections::btree_map::Entry;
use std::sync::Arc;

use tend_sdk::{Scarf, ScarfBook, ScarfId, Tool, ToolId, Toolset};

/// Why the compiled tools and scarves cannot make a registry.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum Clash {
    #[error("{scarf} picks {tool}, which no toolset has")]
    Unpicked { scarf: ScarfId, tool: ToolId },
    #[error("two toolsets each have a tool called {0}")]
    TwoTools(ToolId),
    #[error("two scarves are called {0}")]
    TwoScarves(ScarfId),
}

pub struct Registry {
    tools: BTreeMap<ToolId, Arc<dyn Tool>>,
    scarves: BTreeMap<ScarfId, Scarf>,
}

fn insert_once<K: Ord + Clone, V>(map: &mut BTreeMap<K, V>, key: K, value: V, clash: fn(K) -> Clash) -> Result<(), Clash> {
    match map.entry(key) {
        Entry::Vacant(free) => {
            free.insert(value);
            Ok(())
        }
        Entry::Occupied(taken) => Err(clash(taken.key().clone())),
    }
}

impl Registry {
    /// # Errors
    /// The first clash: a scarf that picks a tool no toolset has, or two tools or two scarves
    /// under one id.
    pub fn new(toolsets: Vec<Toolset>, scarves: Vec<Scarf>) -> Result<Registry, Clash> {
        let mut registry = Registry { tools: BTreeMap::new(), scarves: BTreeMap::new() };
        for tool in toolsets.into_iter().flat_map(|set| set.tools) {
            insert_once(&mut registry.tools, tool.id(), tool, Clash::TwoTools)?;
        }
        for scarf in scarves {
            if let Some(tool) = scarf.tools.iter().find(|tool| !registry.tools.contains_key(*tool)) {
                return Err(Clash::Unpicked { scarf: scarf.id.clone(), tool: tool.clone() });
            }
            insert_once(&mut registry.scarves, scarf.id.clone(), scarf, Clash::TwoScarves)?;
        }
        Ok(registry)
    }

    /// The tools `s` picks; none for a scarf the registry does not hold.
    pub fn tools_for(&self, s: &ScarfId) -> &[ToolId] {
        self.scarves.get(s).map(|scarf| scarf.tools.as_slice()).unwrap_or_default()
    }

    pub fn scarf(&self, s: &ScarfId) -> Option<&Scarf> {
        self.scarves.get(s)
    }

    pub fn tool(&self, t: &ToolId) -> Option<&Arc<dyn Tool>> {
        self.tools.get(t)
    }
}

impl ScarfBook for Registry {
    fn scarf(&self, s: &ScarfId) -> Option<&Scarf> {
        Registry::scarf(self, s)
    }
}
