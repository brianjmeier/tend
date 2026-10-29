//! The tools a call can reach and the scarves whose rules events wake, with the defaults of the
//! settings and secrets they declare. Both are compiled in, so each is indexed once, when built:
//! an event reads only its own scarf's rules (UPK-212).

use std::collections::{BTreeMap, BTreeSet};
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

    pub(crate) fn ids(&self) -> impl Iterator<Item = &ToolId> {
        self.tools.keys()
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
    picks: BTreeMap<ScarfId, Vec<ToolId>>,
    waking: BTreeMap<(ScarfId, EventKind), Vec<Arc<dyn Rule>>>,
    judging: Option<ScarfId>,
    defaults: BTreeMap<SettingId, Value>,
}

impl RuleTable {
    pub fn new(scarves: Vec<Scarf>) -> RuleTable {
        let defaults = defaults(scarves.iter().flat_map(|s| &s.settings), scarves.iter().flat_map(|s| &s.secrets));
        let mut waking: BTreeMap<(ScarfId, EventKind), Vec<Arc<dyn Rule>>> = BTreeMap::new();
        for scarf in &scarves {
            for rule in &scarf.rules {
                for kind in rule.wakes_on().iter().collect::<BTreeSet<_>>() {
                    waking.entry((scarf.id.clone(), *kind)).or_default().push(rule.clone());
                }
            }
        }
        let judging = waking.keys().find(|(_, kind)| *kind == EventKind::Judge).map(|(scarf, _)| scarf.clone());
        let picks = scarves.into_iter().map(|scarf| (scarf.id, scarf.tools)).collect();
        RuleTable { picks, waking, judging, defaults }
    }

    /// The rules of `scarf` that wake on `kind`, in the scarf's order.
    pub(crate) fn waking(&self, scarf: &ScarfId, kind: EventKind) -> Vec<Arc<dyn Rule>> {
        self.waking.get(&(scarf.clone(), kind)).cloned().unwrap_or_default()
    }

    /// The scarf whose rule answers judge events: the first by id.
    pub(crate) fn judging(&self) -> Option<&ScarfId> {
        self.judging.as_ref()
    }

    /// The tools `scarf` picks; none for a scarf the table does not hold.
    pub(crate) fn picks(&self, scarf: &ScarfId) -> &[ToolId] {
        self.picks.get(scarf).map(Vec::as_slice).unwrap_or_default()
    }

    pub(crate) fn default(&self, id: &SettingId) -> Option<&Value> {
        self.defaults.get(id)
    }
}
