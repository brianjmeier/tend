//! The tools a call can reach and the scarves whose rules events wake, with the defaults of the
//! settings and secrets they declare. Both are compiled in, so each is indexed once, when built:
//! an event reads only its own scarf's rules (UPK-212).

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use serde_json::Value;
use tend_sdk::{EventKind, Refusal, RefusalKind, Rule, Scarf, ScarfId, SecretDecl, SettingDecl, SettingId, Tool, ToolId, Toolset, ToolsetId};

fn defaults<'a>(settings: impl Iterator<Item = &'a SettingDecl>, secrets: impl Iterator<Item = &'a SecretDecl>) -> BTreeMap<SettingId, Value> {
    settings.map(|s| (s.id.clone(), s.default.clone())).chain(secrets.map(|s| (s.id.clone(), Value::Null))).collect()
}

pub struct ToolTable {
    /// Each tool, with the toolset it came in, whose store its calls share.
    tools: BTreeMap<ToolId, (ToolsetId, Arc<dyn Tool>)>,
    defaults: BTreeMap<SettingId, Value>,
}

impl ToolTable {
    pub fn new(toolsets: Vec<Toolset>) -> ToolTable {
        let defaults = defaults(toolsets.iter().flat_map(|set| &set.settings), toolsets.iter().flat_map(|set| &set.secrets));
        let tools = toolsets
            .into_iter()
            .flat_map(|toolset| {
                let set = toolset.id;
                toolset.tools.into_iter().map(move |tool| (tool.id(), (set.clone(), tool)))
            })
            .collect();
        ToolTable { tools, defaults }
    }

    pub(crate) fn ids(&self) -> impl Iterator<Item = &ToolId> {
        self.tools.keys()
    }

    /// Every tool, with its toolset.
    pub(crate) fn all(&self) -> impl Iterator<Item = &(ToolsetId, Arc<dyn Tool>)> {
        self.tools.values()
    }

    /// The tool `id` names, with its toolset.
    pub(crate) fn get(&self, id: &ToolId) -> Option<&(ToolsetId, Arc<dyn Tool>)> {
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
    code_only: BTreeSet<ScarfId>,
    waking: BTreeMap<(ScarfId, EventKind), Vec<Arc<dyn Rule>>>,
    judging: Option<ScarfId>,
    defaults: BTreeMap<SettingId, Value>,
}

impl RuleTable {
    /// Indexes `scarves`, with `judging` as the one scarf whose rules answer judge events.
    ///
    /// # Errors
    /// `Invalid` when the scarves that wake on `Judge` are not exactly `judging`: two of them, one
    /// R2 did not name, or a named one with no judge rule.
    pub fn new(scarves: Vec<Scarf>, judging: Option<ScarfId>) -> Result<RuleTable, Refusal> {
        let defaults = defaults(scarves.iter().flat_map(|s| &s.settings), scarves.iter().flat_map(|s| &s.secrets));
        let mut waking: BTreeMap<(ScarfId, EventKind), Vec<Arc<dyn Rule>>> = BTreeMap::new();
        for scarf in &scarves {
            for rule in &scarf.rules {
                for kind in rule.wakes_on().iter().collect::<BTreeSet<_>>() {
                    waking.entry((scarf.id.clone(), *kind)).or_default().push(rule.clone());
                }
            }
        }
        let judges: Vec<&ScarfId> = waking.keys().filter(|(_, kind)| *kind == EventKind::Judge).map(|(scarf, _)| scarf).collect();
        if !judges.iter().copied().eq(judging.as_ref()) {
            let named = judging.as_ref().map_or_else(|| "none".to_owned(), ToString::to_string);
            let woken = if judges.is_empty() { "none".to_owned() } else { judges.iter().map(ToString::to_string).collect::<Vec<_>>().join(", ") };
            let why = format!("R2 names {named} to answer judge events, but the scarves that wake on Judge are {woken}");
            return Err(Refusal { kind: RefusalKind::Invalid, why });
        }
        let code_only = scarves.iter().filter(|scarf| scarf.code_only).map(|scarf| scarf.id.clone()).collect();
        let picks = scarves.into_iter().map(|scarf| (scarf.id, scarf.tools)).collect();
        Ok(RuleTable { picks, code_only, waking, judging, defaults })
    }

    /// Whether `scarf` runs with no model.
    pub(crate) fn code_only(&self, scarf: &ScarfId) -> bool {
        self.code_only.contains(scarf)
    }

    /// Every scarf the table holds, in order.
    pub(crate) fn scarves(&self) -> impl Iterator<Item = &ScarfId> {
        self.picks.keys()
    }

    pub(crate) fn holds(&self, scarf: &ScarfId) -> bool {
        self.picks.contains_key(scarf)
    }

    /// The rules of `scarf` that wake on `kind`, in the scarf's order.
    pub(crate) fn waking(&self, scarf: &ScarfId, kind: EventKind) -> Vec<Arc<dyn Rule>> {
        self.waking.get(&(scarf.clone(), kind)).cloned().unwrap_or_default()
    }

    /// The scarf whose rules answer judge events, as R2 named it.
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
