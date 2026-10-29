//! A fake garden: real tool crates and scarves running over a scripted world with a manual clock,
//! recording what its Tendies ask, draw, hand off, start, monitor, push and judge.

use std::collections::{BTreeMap, BTreeSet};
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::future::ready;
use serde_json::Value;
use tend_wire::next::{
    Answer, Ask, CheckId, Condition, Done, GardenId, Hand, IdError, Refusal, RefusalKind, RegionId, RoleName, ScarfId, SessionId, SettingId, View,
};
use tend_world::{FakeWorld, Push};

use super::{id, lock};
use crate::tool::refused;
use crate::{
    BoxFuture, Brief, Caller, Cx, Event, Host, MonitorId, MonitorSpec, Outcome, RuleId, Scarf, SettingValue, Store, StoreFault, Tool, ToolId, Toolset, Verdict,
    Work, run_tool,
};

/// A brief as its receiver reads it, and the scarf it went to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rendered {
    pub to: ScarfId,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Drawn {
    pub by: Hand,
    pub region: RegionId,
    pub view: View,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HandedOff {
    pub by: Hand,
    pub to: RoleName,
    pub work: Work,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Started {
    pub by: Hand,
    pub session: SessionId,
    pub scarf: ScarfId,
    pub brief: Brief,
}

/// What the garden's Tendies did, in order within each kind. `briefs` holds every brief sent,
/// refused ones included.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Record {
    pub briefs: Vec<Rendered>,
    pub asks: Vec<Ask>,
    pub draws: Vec<Drawn>,
    pub hand_offs: Vec<HandedOff>,
    pub starts: Vec<Started>,
    pub monitors: Vec<(MonitorId, MonitorSpec)>,
    pub pushes: Vec<(Hand, Push)>,
    /// Each verdict that settled a check, in order.
    pub verdicts: Vec<(CheckId, Verdict)>,
}

/// The fake garden every tool and scarf is tested in. Its library holds every tool of the toolsets
/// it is given; a session wears one of its scarves and calls only what that scarf picks. A start
/// or hand-off whose brief names a tool the receiving scarf does not pick is refused. Each rule run
/// and each tool call gets a store that closes when it ends or is dropped, so work it leaves behind
/// writes nothing (KI-7).
pub struct Garden {
    grounds: Arc<Grounds>,
}

struct Grounds {
    fake: FakeWorld,
    id: GardenId,
    tools: BTreeMap<ToolId, Arc<dyn Tool>>,
    scarves: BTreeMap<ScarfId, Scarf>,
    defaults: BTreeMap<SettingId, Value>,
    minted: AtomicU64,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    roles: BTreeMap<RoleName, ScarfId>,
    chosen: BTreeMap<SettingId, Value>,
    stores: BTreeMap<String, Arc<MemStore>>,
    /// The checks a judge event asked about and no verdict has settled.
    waiting: BTreeSet<CheckId>,
    record: Record,
}

impl Garden {
    pub fn new(toolsets: Vec<Toolset>, scarves: Vec<Scarf>) -> Garden {
        let settings = toolsets.iter().flat_map(|set| &set.settings).chain(scarves.iter().flat_map(|scarf| &scarf.settings));
        let secrets = toolsets.iter().flat_map(|set| &set.secrets).chain(scarves.iter().flat_map(|scarf| &scarf.secrets));
        let defaults = settings.map(|s| (s.id.clone(), s.default.clone())).chain(secrets.map(|s| (s.id.clone(), Value::Null))).collect();
        let tools = toolsets.into_iter().flat_map(|set| set.tools).map(|tool| (tool.id(), tool)).collect();
        let scarves = scarves.into_iter().map(|scarf| (scarf.id.clone(), scarf)).collect();
        let grounds = Grounds { fake: FakeWorld::new(), id: id("garden"), tools, scarves, defaults, minted: AtomicU64::new(0), state: Mutex::default() };
        Garden { grounds: Arc::new(grounds) }
    }

    /// The world every `Cx` of the garden sees: its manual clock, scripted processes and HTTP.
    pub fn world(&self) -> &FakeWorld {
        &self.grounds.fake
    }

    /// A new session wearing `scarf`, and the `Cx` it acts in.
    pub fn wear(&self, scarf: &ScarfId) -> Result<Cx, Refusal> {
        let grounds = &self.grounds;
        if !grounds.scarves.contains_key(scarf) {
            return Err(grounds.unknown_scarf(scarf));
        }
        let caller = Caller { who: Hand::Session(grounds.mint("session")), scarf: scarf.clone(), garden: grounds.id.clone() };
        Ok(Cx::new(self.grounds.clone(), caller, grounds.fake.world.clone(), grounds.store(&scarf_scope(scarf))))
    }

    /// Runs, in order, every rule of the wearer's scarf that wakes on `event`, and answers how each
    /// run ended. A judge event's check waits for a verdict from then on.
    pub async fn emit(&self, cx: &Cx, event: Event) -> Vec<(RuleId, Outcome)> {
        if let Event::Judge(call) = &event {
            lock(&self.grounds.state).waiting.insert(call.check.clone());
        }
        let scarf = &cx.caller().scarf;
        let rules = self.grounds.scarves.get(scarf).map(|worn| worn.rules.clone()).unwrap_or_default();
        let mut outcomes = Vec::new();
        for rule in rules.iter().filter(|rule| rule.wakes_on().contains(&event.kind())) {
            let (store, _open) = self.grounds.run_store(&scarf_scope(scarf));
            outcomes.push((rule.id(), rule.run(&cx.with_store(store), event.clone()).await));
        }
        outcomes
    }

    /// Lets `scarf` hold `role`, so a hand-off to the role reaches a Tendy wearing it.
    pub fn bind(&self, role: RoleName, scarf: ScarfId) {
        lock(&self.grounds.state).roles.insert(role, scarf);
    }

    /// The person's choice for a setting.
    pub fn choose(&self, id: SettingId, value: Value) {
        lock(&self.grounds.state).chosen.insert(id, value);
    }

    pub fn record(&self) -> Record {
        lock(&self.grounds.state).record.clone()
    }
}

fn scarf_scope(scarf: &ScarfId) -> String {
    format!("scarf:{scarf}")
}

fn invalid(why: String) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why }
}

/// Up to three of `names`, those sharing the longest start with `name` first.
fn nearest<'a>(name: &str, names: impl Iterator<Item = &'a str>) -> Vec<String> {
    let shared = |other: &str| name.chars().zip(other.chars()).take_while(|(a, b)| a == b).count();
    let mut ranked: Vec<&str> = names.collect();
    ranked.sort_by_key(|other| std::cmp::Reverse(shared(other)));
    ranked.into_iter().take(3).map(str::to_owned).collect()
}

/// Whether `text` names the tool `id`: in code style (`` `push` ``) or, for an id that is more than
/// one plain lowercase word (`hours.now`, `closeTunnel`), as any whole word.
fn names(text: &str, id: &str) -> bool {
    let is_plain_word = id.bytes().all(|b| b.is_ascii_lowercase());
    let mut words = text.split(|c: char| !(c.is_ascii_alphanumeric() || ".:_-".contains(c))).map(|word| word.trim_end_matches(['.', ':', '_', '-']));
    text.contains(&format!("`{id}`")) || (!is_plain_word && words.any(|word| word == id))
}

impl Grounds {
    fn mint<T: FromStr<Err = IdError>>(&self, kind: &str) -> T {
        id(&format!("{kind}-{}", self.minted.fetch_add(1, Ordering::Relaxed) + 1))
    }

    fn store(&self, scope: &str) -> Arc<MemStore> {
        lock(&self.state).stores.entry(scope.to_owned()).or_default().clone()
    }

    /// The store of `scope` as one run sees it, open until the returned guard drops.
    fn run_store(&self, scope: &str) -> (Arc<dyn Store>, Open) {
        let open = Arc::new(AtomicBool::new(true));
        (Arc::new(RunStore { values: self.store(scope), open: open.clone() }), Open(open))
    }

    fn unknown_scarf(&self, scarf: &ScarfId) -> Refusal {
        let closest = nearest(scarf.as_str(), self.scarves.keys().map(ScarfId::as_str));
        Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no scarf is called {scarf}") }
    }

    /// Keeps the brief as `to` reads it, and refuses it when it names a tool `to` does not pick.
    fn brief(&self, to: &ScarfId, brief: &Brief) -> Result<(), Refusal> {
        lock(&self.state).record.briefs.push(Rendered { to: to.clone(), text: brief.text.clone() });
        let picks = self.scarves.get(to).map(|scarf| scarf.tools.as_slice()).unwrap_or_default();
        let foreign: Vec<String> =
            self.tools.keys().filter(|tool| names(&brief.text, tool.as_str()) && !picks.contains(tool)).map(|tool| format!("`{tool}`")).collect();
        match foreign.is_empty() {
            true => Ok(()),
            false => Err(invalid(format!("the brief names {}, which {to} does not pick", foreign.join(", ")))),
        }
    }

    fn hand_off_now(&self, cx: &Cx, to: RoleName, work: Work) -> Answer {
        let Some(holder) = lock(&self.state).roles.get(&to).cloned() else {
            return Answer::Queued(Condition { waits_for: format!("someone to hold the {to} role") });
        };
        if let Err(refusal) = self.brief(&holder, &work.brief) {
            return Answer::Refused(refusal);
        }
        let done = Done::new("handedTo", to.as_str());
        lock(&self.state).record.hand_offs.push(HandedOff { by: cx.caller().who.clone(), to, work });
        Answer::Done(done)
    }

    fn start_now(&self, cx: &Cx, scarf: &ScarfId, brief: Brief) -> Answer {
        let briefed = match self.scarves.contains_key(scarf) {
            true => self.brief(scarf, &brief),
            false => Err(self.unknown_scarf(scarf)),
        };
        if let Err(refusal) = briefed {
            return Answer::Refused(refusal);
        }
        let session: SessionId = self.mint("session");
        let done = Done::new("started", session.as_str());
        lock(&self.state).record.starts.push(Started { by: cx.caller().who.clone(), session, scarf: scarf.clone(), brief });
        Answer::Done(done)
    }
}

impl Host for Grounds {
    fn call<'a>(&'a self, cx: &'a Cx, tool: &'a ToolId, input: Value) -> BoxFuture<'a, Answer> {
        async move {
            let scarf = &cx.caller().scarf;
            let picks = self.scarves.get(scarf).is_some_and(|worn| worn.tools.contains(tool));
            match (picks, self.tools.get(tool)) {
                (false, _) => refused(RefusalKind::Denied, format!("{scarf} does not pick {tool}")),
                (true, None) => {
                    let closest = nearest(tool.as_str(), self.tools.keys().map(ToolId::as_str));
                    refused(RefusalKind::Unknown { closest }, format!("no tool is called {tool}"))
                }
                (true, Some(found)) => {
                    let (store, _open) = self.run_store(&format!("tool:{tool}"));
                    run_tool(found.as_ref(), &cx.with_store(store), input).await
                }
            }
        }
        .boxed()
    }

    fn hand_off<'a>(&'a self, cx: &'a Cx, to: RoleName, work: Work) -> BoxFuture<'a, Answer> {
        ready(self.hand_off_now(cx, to, work)).boxed()
    }

    fn start<'a>(&'a self, cx: &'a Cx, scarf: &'a ScarfId, brief: Brief) -> BoxFuture<'a, Answer> {
        ready(self.start_now(cx, scarf, brief)).boxed()
    }

    fn ask<'a>(&'a self, _cx: &'a Cx, ask: Ask) -> BoxFuture<'a, Answer> {
        lock(&self.state).record.asks.push(ask);
        ready(Answer::Queued(Condition { waits_for: "the person to answer".to_owned() })).boxed()
    }

    fn draw<'a>(&'a self, cx: &'a Cx, region: RegionId, view: View) -> BoxFuture<'a, Answer> {
        let done = Done::new("drawn", region.as_str());
        lock(&self.state).record.draws.push(Drawn { by: cx.caller().who.clone(), region, view });
        ready(Answer::Done(done)).boxed()
    }

    fn monitor<'a>(&'a self, _cx: &'a Cx, m: MonitorSpec) -> BoxFuture<'a, Answer> {
        let monitor: MonitorId = self.mint("monitor");
        let done = Done::new("monitor", monitor.as_str());
        lock(&self.state).record.monitors.push((monitor, m));
        ready(Answer::Done(done)).boxed()
    }

    fn push<'a>(&'a self, cx: &'a Cx, p: Push) -> BoxFuture<'a, Answer> {
        let done = Done::new("pushed", p.to.as_str());
        lock(&self.state).record.pushes.push((cx.caller().who.clone(), p));
        ready(Answer::Done(done)).boxed()
    }

    fn verdict<'a>(&'a self, _cx: &'a Cx, check: &'a CheckId, v: Verdict) -> BoxFuture<'a, Answer> {
        let mut state = lock(&self.state);
        let answer = if state.waiting.remove(check) {
            state.record.verdicts.push((check.clone(), v));
            Answer::Done(Done::new("settled", check.as_str()))
        } else if state.record.verdicts.iter().any(|(settled, _)| settled == check) {
            refused(RefusalKind::Gone, format!("check {check} is already settled"))
        } else {
            let closest = nearest(check.as_str(), state.waiting.iter().map(CheckId::as_str));
            refused(RefusalKind::Unknown { closest }, format!("no check {check} waits for a verdict"))
        };
        ready(answer).boxed()
    }

    fn setting(&self, _cx: &Cx, id: &SettingId) -> Option<SettingValue> {
        let default = self.defaults.get(id)?.clone();
        Some(SettingValue { chosen: lock(&self.state).chosen.get(id).cloned(), default })
    }
}

#[derive(Default)]
struct MemStore {
    values: Mutex<BTreeMap<String, Value>>,
}

impl Store for MemStore {
    fn get(&self, key: &str) -> Option<Value> {
        lock(&self.values).get(key).cloned()
    }

    fn put(&self, key: &str, value: Value) -> Result<(), StoreFault> {
        lock(&self.values).insert(key.to_owned(), value);
        Ok(())
    }

    fn remove(&self, key: &str) -> Result<(), StoreFault> {
        lock(&self.values).remove(key);
        Ok(())
    }

    fn keys(&self) -> Vec<String> {
        lock(&self.values).keys().cloned().collect()
    }
}

/// Keeps a run's store open; dropping it closes the store to writes.
struct Open(Arc<AtomicBool>);

impl Drop for Open {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

struct RunStore {
    values: Arc<MemStore>,
    open: Arc<AtomicBool>,
}

impl RunStore {
    fn writable(&self) -> Result<(), StoreFault> {
        match self.open.load(Ordering::Acquire) {
            true => Ok(()),
            false => Err(StoreFault::Closed),
        }
    }
}

impl Store for RunStore {
    fn get(&self, key: &str) -> Option<Value> {
        self.values.get(key)
    }

    fn put(&self, key: &str, value: Value) -> Result<(), StoreFault> {
        self.writable().and_then(|()| self.values.put(key, value))
    }

    fn remove(&self, key: &str) -> Result<(), StoreFault> {
        self.writable().and_then(|()| self.values.remove(key))
    }

    fn keys(&self) -> Vec<String> {
        self.values.keys()
    }
}
