//! The real `Cx`'s host: the one call path, rule runs, stores and settings, and the verbs owned
//! elsewhere that the runtime does not reach yet.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::future::{join_all, ready};
use serde_json::Value;
use tend_sdk::world::{Push, World};
use tend_sdk::{
    Admit, Answer, Ask, BoxFuture, Brief, Call, Caller, CheckId, Cx, Event, Gated, GatedCall, Hand, Host, Judge, MonitorSpec, Outcome, Refusal, RefusalKind,
    RegionId, RoleName, RuleId, ScarfId, SettingId, SettingValue, Store, StoreFault, ToolId, Verdict, View, Work, run_tool,
};

use crate::checker::Checks;
use crate::runs::{Live, Runs, lock};
use crate::{RUN_DEADLINE, RuleTable, ToolTable};

pub(crate) struct Inner {
    world: World,
    tools: ToolTable,
    pub(crate) rules: RuleTable,
    admit: Arc<dyn Admit>,
    judge: Arc<dyn Judge>,
    pub(crate) runs: Runs,
    pub(crate) checks: Mutex<Checks>,
    // shortcut: stores live in memory and die with the daemon; they move onto the state document (D1).
    stores: Mutex<BTreeMap<String, Arc<MemStore>>>,
}

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

fn who(hand: &Hand) -> &str {
    match hand {
        Hand::Person => "the person",
        Hand::Session(session) => session.as_str(),
        Hand::Tendy(tendy) => tendy.as_str(),
        Hand::Tend => "Tend",
    }
}

impl Inner {
    pub(crate) fn new(world: World, tools: ToolTable, rules: RuleTable, admit: Arc<dyn Admit>, judge: Arc<dyn Judge>) -> Inner {
        Inner { world, tools, rules, admit, judge, runs: Runs::default(), checks: Mutex::default(), stores: Mutex::default() }
    }

    fn store(&self, scope: String) -> Arc<MemStore> {
        lock(&self.stores).entry(scope).or_default().clone()
    }

    pub(crate) fn scarf_store(&self, scarf: &ScarfId) -> Arc<MemStore> {
        self.store(format!("scarf:{scarf}"))
    }

    /// The context `caller` acts in over `store`; inside `run`, its verbs are that run's steps.
    pub(crate) fn cx(self: &Arc<Self>, caller: Caller, run: Option<Arc<Live>>, store: Arc<MemStore>) -> Cx {
        Cx::new(Arc::new(RunHost { inner: self.clone(), run }), caller, self.world.clone(), store)
    }

    pub(crate) async fn call(self: &Arc<Self>, caller: Caller, tool: &ToolId, input: Value) -> Answer {
        let what = format!("call of {tool} by {}", who(&caller.who));
        let ran = self.runs.scoped(&self.world, what, None, |live| self.call_in(live, Call { caller, tool: tool.clone(), input })).await;
        ran.unwrap_or_else(Answer::Refused)
    }

    async fn call_in(self: &Arc<Self>, live: Arc<Live>, call: Call) -> Answer {
        let admitted = match self.admit.admit(&call) {
            Ok(admitted) => admitted,
            Err(refusal) => return Answer::Refused(refusal),
        };
        let Some(tool) = self.tools.get(&call.tool) else {
            return refused(RefusalKind::Unknown { closest: self.tools.closest(call.tool.as_str()) }, format!("no tool is called {}", call.tool));
        };
        let check = match CheckId::parse(self.world.ids.mint().as_str()) {
            Ok(check) => check,
            Err(error) => return refused(RefusalKind::Invalid, error.to_string()),
        };
        let gated = GatedCall {
            check,
            caller: admitted.caller.clone(),
            gated: Gated::Tool { tool: call.tool.clone(), input: call.input.clone() },
            at: self.world.clock.wall(),
        };
        match self.judge.judge(gated).await {
            Verdict::Allow { .. } => {}
            Verdict::Refuse { reason, .. } => return refused(RefusalKind::Denied, reason),
            Verdict::Unavailable { why } => return refused(RefusalKind::Unreachable, why),
        }
        let store = self.store(format!("tool:{}", call.tool));
        let (cx, _open) = self.cx(admitted.caller, Some(live), store.clone()).for_run(store);
        run_tool(tool.as_ref(), &cx, call.input).await
    }

    pub(crate) async fn emit(self: &Arc<Self>, to: &Caller, e: Event) -> Vec<(RuleId, Outcome)> {
        let rules = self.rules.waking(&to.scarf, e.kind());
        join_all(rules.into_iter().map(|rule| {
            let what = format!("rule {} of {} on {:?}", rule.id(), to.scarf, e.kind());
            let (e, id) = (e.clone(), rule.id());
            async move {
                let ran = self.runs.scoped(&self.world, what, Some(RUN_DEADLINE), |live| async move {
                    let store = self.scarf_store(&to.scarf);
                    let (cx, _open) = self.cx(to.clone(), Some(live), store.clone()).for_run(store);
                    rule.run(&cx, e).await
                });
                (id, ran.await.unwrap_or_else(Outcome::Failed))
            }
        }))
        .await
    }

    fn setting(&self, id: &SettingId) -> Option<SettingValue> {
        let default = self.tools.default(id).or_else(|| self.rules.default(id))?.clone();
        // shortcut: the person's choices are not read until settings (D13) exist; every setting reads its default.
        Some(SettingValue { chosen: None, default })
    }
}

/// The host of one context: the runtime, and the run the context acts in, whose steps its verbs
/// name.
struct RunHost {
    inner: Arc<Inner>,
    run: Option<Arc<Live>>,
}

fn unwired<'a>(verb: &str) -> BoxFuture<'a, Answer> {
    // shortcut: these verbs belong to sessions, asks, boards, monitors and the repository; the runtime reaches them once their ports exist.
    ready(refused(RefusalKind::Unreachable, format!("the runtime cannot {verb} yet"))).boxed()
}

impl Host for RunHost {
    fn call<'a>(&'a self, cx: &'a Cx, tool: &'a ToolId, input: Value) -> BoxFuture<'a, Answer> {
        let call = self.inner.call(cx.caller().clone(), tool, input);
        match &self.run {
            Some(live) => live.step(&self.inner.world, format!("calling {tool}"), call).boxed(),
            None => call.boxed(),
        }
    }

    fn hand_off<'a>(&'a self, _cx: &'a Cx, _to: RoleName, _work: Work) -> BoxFuture<'a, Answer> {
        unwired("hand work off")
    }

    fn start<'a>(&'a self, _cx: &'a Cx, _scarf: &'a ScarfId, _brief: Brief) -> BoxFuture<'a, Answer> {
        unwired("start a session")
    }

    fn ask<'a>(&'a self, _cx: &'a Cx, _ask: Ask) -> BoxFuture<'a, Answer> {
        unwired("ask the person")
    }

    fn draw<'a>(&'a self, _cx: &'a Cx, _region: RegionId, _view: View) -> BoxFuture<'a, Answer> {
        unwired("draw")
    }

    fn monitor<'a>(&'a self, _cx: &'a Cx, _m: MonitorSpec) -> BoxFuture<'a, Answer> {
        unwired("add a monitor")
    }

    fn push<'a>(&'a self, _cx: &'a Cx, _p: Push) -> BoxFuture<'a, Answer> {
        unwired("push")
    }

    fn verdict<'a>(&'a self, _cx: &'a Cx, check: &'a CheckId, v: Verdict) -> BoxFuture<'a, Answer> {
        ready(self.inner.settle(check, v)).boxed()
    }

    fn setting(&self, _cx: &Cx, id: &SettingId) -> Option<SettingValue> {
        self.inner.setting(id)
    }
}

#[derive(Default)]
pub(crate) struct MemStore {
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
