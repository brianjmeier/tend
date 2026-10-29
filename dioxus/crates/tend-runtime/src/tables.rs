//! The tools a call can reach and the scarves whose rules events wake, with the defaults of the
//! settings and secrets they declare.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde_json::Value;
use tend_sdk::{EventKind, Rule, Scarf, ScarfId, SecretDecl, SettingDecl, SettingId, Tool, ToolId, Toolset};

fn defaults<'a>(settings: impl Iterator<Item = &'a SettingDecl>, secrets: impl Iterator<Item = &'a SecretDecl>) -> BTreeMap<SettingId, Value> {
    settings.map(|s| (s.id.clone(), s.default.clone())).chain(secrets.map(|s| (s.id.clone(), Value::Null))).collect()
}

pub struct ToolTable {
    tools: BTreeMap<ToolId, Arc<dyn Tool>>,
    defaults: BTreeMap<SettingId, Value>,
}

impl ToolTable {
    pub fn new(toolsets: Vec<Toolset>) -> ToolTable {
        let defaults = defaults(toolsets.iter().flat_map(|set| &set.settings), toolsets.iter().flat_map(|set| &set.secrets));
        let tools = toolsets.into_iter().flat_map(|set| set.tools).map(|tool| (tool.id(), tool)).collect();
        ToolTable { tools, defaults }
    }

    pub(crate) fn get(&self, id: &ToolId) -> Option<&Arc<dyn Tool>> {
        self.tools.get(id)
    }

    /// Up to three tool ids, those sharing the longest start with `name` first.
    pub(crate) fn closest(&self, name: &str) -> Vec<String> {
        let shared = |other: &str| name.chars().zip(other.chars()).take_while(|(a, b)| a == b).count();
        let mut ranked: Vec<&str> = self.tools.keys().map(ToolId::as_str).collect();
        ranked.sort_by_key(|other| std::cmp::Reverse(shared(other)));
        ranked.into_iter().take(3).map(str::to_owned).collect()
    }

    pub(crate) fn default(&self, id: &SettingId) -> Option<&Value> {
        self.defaults.get(id)
    }
}

pub struct RuleTable {
    scarves: BTreeMap<ScarfId, Scarf>,
    defaults: BTreeMap<SettingId, Value>,
}

impl RuleTable {
    pub fn new(scarves: Vec<Scarf>) -> RuleTable {
        let defaults = defaults(scarves.iter().flat_map(|s| &s.settings), scarves.iter().flat_map(|s| &s.secrets));
        RuleTable { scarves: scarves.into_iter().map(|scarf| (scarf.id.clone(), scarf)).collect(), defaults }
    }

    /// The rules of `scarf` that wake on `kind`, in the scarf's order.
    pub(crate) fn waking(&self, scarf: &ScarfId, kind: EventKind) -> Vec<Arc<dyn Rule>> {
        let rules = self.scarves.get(scarf).map(|worn| worn.rules.as_slice()).unwrap_or_default();
        rules.iter().filter(|rule| rule.wakes_on().contains(&kind)).cloned().collect()
    }

    /// The scarf whose rule answers judge events.
    pub(crate) fn judging(&self) -> Option<&ScarfId> {
        self.scarves.values().find(|scarf| scarf.rules.iter().any(|rule| rule.wakes_on().contains(&EventKind::Judge))).map(|scarf| &scarf.id)
    }

    pub(crate) fn default(&self, id: &SettingId) -> Option<&Value> {
        self.defaults.get(id)
    }
}
