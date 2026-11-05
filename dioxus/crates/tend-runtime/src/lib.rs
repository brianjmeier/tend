//! The rule runtime: every call, from an agent over MCP or from a rule through `Cx::call`, is
//! admitted, then judged, then run, always in that order. Each call and each rule run is one run
//! the runtime lists and owns: a cancel or a shutdown drops it where it waits, a rule run has a
//! deadline and names the step it waits on, and a panic ends only its own run. The runtime also
//! fills C5's `Checker`: the gate's question goes to the scarf R2 names to answer judge events.
//! The verbs other modules own go to the ports R2 hands in: pushes to the repository from the
//! pusher's worktree, everything else to `Verbs`; what a session was told comes from `Words`.
//! While automations are off, what Tend would start, wake or write out on its own is held
//! (`automations`) until the person turns them on.

pub mod automations;
mod checker;
mod host;
mod late;
mod runs;
mod stores;
mod tables;

use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use serde_json::Value;
use tend_repo::Repo;
use tend_sdk::world::World;
use tend_sdk::{
    Admit, Answer, Caller, Checker, Cx, Event, Judge, MadeBy, Outcome, Refusal, RefusalKind, Repeat, RuleId, ScarfId, SessionLookup, ToolId, Verbs, Words,
};
use tokio::sync::watch;

use crate::automations::{Again, Origin};

pub use host::{Chosen, StoresIn, who};
pub use runs::RunId;
pub use tables::{RuleTable, ToolTable};

/// How long a rule run may take before it is cancelled.
pub const RUN_DEADLINE: Duration = Duration::from_secs(180);

/// A step a rule run waits on longer than this logs one line, and a run longer than this logs its
/// slowest steps when it ends.
pub const SLOW_STEP: Duration = Duration::from_secs(30);

/// What R2 hands the runtime.
pub struct Ports {
    pub admit: Arc<dyn Admit>,
    pub judge: Arc<dyn Judge>,
    pub sessions: Arc<dyn SessionLookup>,
    pub repo: Arc<dyn Repo>,
    pub verbs: Arc<dyn Verbs>,
    pub words: Arc<dyn Words>,
}

/// The rule runtime. Cloning it shares the one runtime.
#[derive(Clone)]
pub struct Runtime {
    inner: Arc<host::Inner>,
}

/// A runtime held without keeping it alive, for an owner the runtime itself holds.
#[derive(Clone)]
pub struct WeakRuntime {
    inner: std::sync::Weak<host::Inner>,
}

impl WeakRuntime {
    /// The runtime, while it runs.
    #[must_use]
    pub fn upgrade(&self) -> Option<Runtime> {
        self.inner.upgrade().map(|inner| Runtime { inner })
    }
}

impl Runtime {
    /// This runtime, held weakly.
    #[must_use]
    pub fn downgrade(&self) -> WeakRuntime {
        WeakRuntime { inner: Arc::downgrade(&self.inner) }
    }

    /// `writer` keeps every toolset's and scarf's store.
    pub fn new(w: World, tools: ToolTable, rules: RuleTable, ports: Ports, writer: Arc<tend_state::Writer>) -> Runtime {
        Runtime { inner: Arc::new(host::Inner::new(w, tools, rules, ports, writer)) }
    }

    /// Admits the call, has the gate judge it, then runs its tool as the caller owner state names
    /// now. A refusal at any step ends the call there. A code Tendy's or Tend's call acts on Tend's
    /// own, everyone else's for the person.
    pub async fn call(&self, caller: Caller, tool: &ToolId, input: Value) -> Answer {
        let origin = Origin::of(&caller.who);
        self.inner.call(caller, tool, input, origin, MadeBy::Caller).await
    }

    /// `call`, made by a monitor repeating its check for `caller`. The gate hears it as the
    /// monitor's only when it is the call the first check passed and its tool only reads; any other
    /// is judged as `caller`'s.
    pub async fn check(&self, caller: Caller, repeat: &Repeat, tool: &ToolId, input: Value) -> Answer {
        let origin = Origin::of(&caller.who);
        let made_by = self.inner.made_by(repeat, tool, &input);
        self.inner.call(caller, tool, input, origin, made_by).await
    }

    /// Has every tool let go of each session that leaves the roster from now on (`Tool::ended`),
    /// once each. It ends only with the roster.
    pub async fn follow_endings(&self) {
        let mut roster = self.inner.ports.sessions.watch();
        let mut held = roster.borrow_and_update().clone();
        while roster.changed().await.is_ok() {
            let now = roster.borrow_and_update().clone();
            let left: Vec<_> = held.entries.iter().filter(|entry| now.get(&entry.id).is_none()).cloned().collect();
            held = now;
            futures::future::join_all(left.iter().map(|entry| self.inner.ended(entry))).await;
        }
    }

    /// Runs every rule of `to`'s scarf that wakes on `e`, side by side, and answers how each ended.
    pub async fn emit(&self, to: &Caller, e: Event) -> Vec<(RuleId, Outcome)> {
        self.inner.emit(to, e).await
    }

    /// The context `caller` acts in outside any run, over its scarf's store.
    pub fn cx(&self, caller: Caller) -> Cx {
        let store = self.inner.scarf_store(&caller.garden, &caller.scarf);
        let origin = Origin::of(&caller.who);
        self.inner.cx(caller, None, store, origin)
    }

    /// The context a read of `toolset`'s kept state acts in, for `caller`: no call, no gate and no
    /// run behind it, so a board shows what is kept with nothing running.
    pub fn reading(&self, caller: Caller, toolset: &tend_sdk::ToolsetId) -> Cx {
        let store = self.inner.toolset_store(toolset);
        let origin = Origin::of(&caller.who);
        self.inner.cx(caller, None, store, origin)
    }

    /// What a `reading` context wrote to `toolset`'s store lands now, as a call's does before it answers.
    pub async fn keep(&self, toolset: &tend_sdk::ToolsetId) {
        host::kept_before_answering(&self.inner.toolset_store(toolset)).await;
    }

    /// The context `caller` acts in, as `cx` gives it, wearing a scarf compiled in; one wearing a
    /// scarf this runtime does not hold is refused `Unknown`, naming the closest.
    ///
    /// # Errors
    /// The refusal, with no context made.
    pub fn wear(&self, caller: &Caller) -> Result<Cx, Refusal> {
        if !self.inner.rules.holds(&caller.scarf) {
            let closest = tend_sdk::wire::closest(caller.scarf.as_str(), self.inner.rules.scarves().map(ScarfId::as_str));
            return Err(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no scarf {} is compiled in", caller.scarf) });
        }
        Ok(self.cx(caller.clone()))
    }

    /// Runs `work` as one listed run named `what`, as a call is: a cancel or the shutdown drops it
    /// where it waits, with every call it waits on, and it answers `Gone`; a panic answers
    /// `Unreachable`, logged once.
    pub async fn run(&self, what: String, work: impl Future<Output = Answer>) -> Answer {
        let panicked = |why| Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why });
        self.inner.runs.scoped(&self.inner.world, what, None, panicked, |_| work).await.unwrap_or_else(Answer::Refused)
    }

    /// Ends the run where it waits; it answers `Gone`. Says whether the run was still going.
    pub fn cancel(&self, run: &RunId) -> bool {
        self.inner.runs.cancel(run)
    }

    /// Every live run, by id, with what it is and the step it waits on.
    pub fn runs(&self) -> Vec<(RunId, String)> {
        self.inner.runs.live()
    }

    /// Lets go of every run, each with one warning, and refuses every new call and run `Gone`.
    pub fn shut_down(&self) {
        self.inner.runs.shut_down();
    }

    pub fn is_shutting_down(&self) -> bool {
        self.inner.runs.is_shutting_down()
    }

    pub fn checker(&self) -> Arc<dyn Checker> {
        Arc::new(checker::RuntimeChecker(self.inner.clone()))
    }

    /// Reads every setting through `chosen`, the person's settings (D13), from now on; before it,
    /// each reads its declared default. Handed over once: a second hand-over is ignored.
    pub fn read_settings(&self, chosen: Chosen) {
        let _ = self.inner.chosen.set(chosen);
    }

    /// Finds each scarf's store through `stores_in` from now on, looking in its Tendy's garden and
    /// upwards; before it, each garden keeps its own. Handed over once: a second is ignored.
    pub fn keep_stores(&self, stores_in: StoresIn) {
        let _ = self.inner.stores_in.set(stores_in);
    }

    /// Whether Tend may act on its own from now on, as R2 resolves Home's `automations.run`;
    /// before it, automations are off. Handed over once: a second hand-over is ignored.
    pub fn automate(&self, on: watch::Receiver<bool>) {
        self.inner.automations.hand_over(on);
    }

    /// What is held while automations are off, each in words ("builder: start reviewer"),
    /// in the order it was held; nothing once they are on and it went.
    pub fn held(&self) -> Vec<String> {
        self.inner.automations.held()
    }

    /// Lets go of the work held while automations were off, once they are on: each rule that held
    /// work runs again on the event that woke it, and each verb held outside a run acts as it was
    /// asked. Answers how many went.
    pub async fn let_go(&self) -> usize {
        let again = self.inner.automations.let_go();
        let count = again.len();
        for again in again {
            match again {
                Again::Rerun(to, e) => drop(self.inner.emit(&to, e).await),
                Again::Act(caller, verb) => drop(self.inner.ports.verbs.act(&caller, verb).await),
            }
        }
        count
    }
}
