//! The real `Cx`'s host: the one call path, rule runs, stores and settings, and the verbs owned
//! elsewhere, each handed to its port as a step of the run that awaits it.

use std::collections::BTreeSet;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use futures::FutureExt;
use futures::future::{join_all, ready};
use serde_json::Value;
use tend_repo::RepoFault;
use tend_sdk::world::{Branch, Checkout, Push, World};
use tend_sdk::{
    Allowed, Answer, Ask, AskId, BoxFuture, Brief, Call, CallHash, Caller, CheckId, Condition, Cx, Done, Event, GardenId, GardensCall, Gated, GatedCall, Hand,
    Host, Judgment, LibraryCall, MadeBy, MemoryCall, MonitorId, MonitorSpec, Outcome, PageBody, PageId, Refusal, RefusalKind, RegionId, Repeat, RoleName,
    Roster, RosterEntry, RuleId, ScarfId, SessionCall, SessionId, SessionRef, SettingId, SettingValue, Settle, ThreadId, Told, ToolId, VERDICT_TOOL, Verb,
    Verdict, View, Waits, Work, run_tool,
};

use crate::automations::{Again, HeldWrites, Origin, Switch};
use crate::checker::Checks;
use crate::runs::{Live, Runs};
use crate::stores::{KeptStore, Stores};
use crate::{Ports, RUN_DEADLINE, RuleTable, ToolTable};

pub(crate) struct Inner {
    pub(crate) world: World,
    tools: ToolTable,
    pub(crate) rules: RuleTable,
    pub(crate) ports: Ports,
    pub(crate) runs: Runs,
    pub(crate) checks: Mutex<Checks>,
    stores: Stores,
    /// The person's settings as a garden sees them, once the daemon hands them over.
    pub(crate) chosen: OnceLock<Chosen>,
    /// Where each scarf keeps its store, once the daemon hands the gardens over.
    pub(crate) stores_in: OnceLock<StoresIn>,
    /// Whether Tend may act on its own, and the work it held while it may not.
    pub(crate) automations: Arc<Switch>,
    /// Late reads' outcomes waiting to be mailed.
    pub(crate) late: crate::late::Batches,
}

/// The person's settings (D13), as `garden` sees setting `id`.
pub type Chosen = Arc<dyn Fn(&GardenId, &SettingId) -> Option<SettingValue> + Send + Sync>;

/// The garden whose store a scarf keeps for a Tendy standing in a garden (D20's `stores_in`).
pub type StoresIn = Arc<dyn Fn(&GardenId, &ScarfId) -> GardenId + Send + Sync>;

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

/// What a run wrote lands before it answers; one the state document refused stays to be tried again
/// with the store's next write, the answer standing.
pub(crate) async fn kept_before_answering(store: &KeptStore) {
    if let Err(fault) = store.land().await {
        tracing::warn!(%fault, "a run's store writes were not kept");
    }
}

/// A hand as an agent reads it.
pub fn who(hand: &Hand) -> &str {
    match hand {
        Hand::Person => "the person",
        Hand::Session(session) => session.as_str(),
        Hand::Tendy(tendy) => tendy.as_str(),
        Hand::Tend => "Tend",
        Hand::Machine(machine) => machine,
    }
}

impl Inner {
    pub(crate) fn new(world: World, tools: ToolTable, rules: RuleTable, ports: Ports, writer: Arc<tend_state::Writer>) -> Inner {
        Inner {
            stores: Stores::new(writer, world.clone()),
            world,
            tools,
            rules,
            ports,
            runs: Runs::default(),
            checks: Mutex::default(),
            chosen: OnceLock::new(),
            stores_in: OnceLock::new(),
            automations: Arc::default(),
            late: crate::late::Batches::default(),
        }
    }

    /// Runs `call`, which the checker allowed after it stopped waiting, as its caller, once.
    pub(crate) async fn run_allowed(self: &Arc<Self>, caller: Caller, call: Call, allowed: Allowed, origin: Origin) -> Answer {
        let Some((set, tool)) = self.tools.get(&call.tool).cloned() else {
            return refused(RefusalKind::Unknown { closest: self.tools.closest(call.tool.as_str()) }, format!("no tool is called {}", call.tool));
        };
        let what = format!("late call of {} by {}", call.tool, who(&caller.who));
        let panicked = |why| refused(RefusalKind::Unreachable, why);
        let ran = self.runs.scoped(&self.world, what, None, panicked, |live| async move {
            let store = self.stores.of_toolset(&set);
            let (cx, _open) = self.cx(caller, Some(live), store.clone(), origin).for_call(store.clone(), allowed);
            let answer = run_tool(tool.as_ref(), &cx, call.input).await;
            kept_before_answering(&store).await;
            answer
        });
        ran.await.unwrap_or_else(Answer::Refused)
    }

    /// What `scarf` keeps for a Tendy standing in `garden`, found by looking in that garden and
    /// upwards (`StoresIn`): the nearest garden that picks it, else Home's. So the judging scarf,
    /// which no garden picks, keeps one store wherever a call it judges comes from. Before the
    /// gardens are handed over, each garden keeps its own.
    pub(crate) fn scarf_store(&self, garden: &GardenId, scarf: &ScarfId) -> Arc<KeptStore> {
        self.stores.of_scarf(&self.stores_in(garden, scarf), scarf)
    }

    /// The garden whose store `scarf` keeps for a Tendy standing in `garden`.
    pub(crate) fn stores_in(&self, garden: &GardenId, scarf: &ScarfId) -> GardenId {
        self.stores_in.get().map_or_else(|| garden.clone(), |found| found(garden, scarf))
    }

    pub(crate) fn toolset_store(&self, toolset: &tend_sdk::ToolsetId) -> Arc<KeptStore> {
        self.stores.of_toolset(toolset)
    }

    /// The context `caller` acts in over `store`, for `origin`; inside `run`, its verbs are that
    /// run's steps. One of Tend's own writes out through HTTP that holds its writes while
    /// automations are off.
    pub(crate) fn cx(self: &Arc<Self>, caller: Caller, run: Option<Arc<Live>>, store: Arc<KeptStore>, origin: Origin) -> Cx {
        let mut world = self.world.clone();
        if let Origin::Own(_) = origin {
            world.http = Arc::new(HeldWrites { http: world.http.clone(), switch: self.automations.clone(), origin: origin.clone() });
        }
        Cx::new(Arc::new(RunHost { inner: self.clone(), run, origin }), caller, world, store)
    }

    pub(crate) async fn call(self: &Arc<Self>, caller: Caller, tool: &ToolId, input: Value, origin: Origin, made_by: MadeBy) -> Answer {
        let what = format!("call of {tool} by {}", who(&caller.who));
        let panicked = |why| refused(RefusalKind::Unreachable, why);
        let ran =
            self.runs.scoped(&self.world, what, None, panicked, |live| self.call_in(live, Call { caller, tool: tool.clone(), input }, origin, made_by)).await;
        ran.unwrap_or_else(Answer::Refused)
    }

    /// Who the gate hears a monitor's repeat as: the monitor, for the read its first check passed,
    /// else the caller.
    pub(crate) fn made_by(&self, repeat: &Repeat, tool: &ToolId, input: &Value) -> MadeBy {
        match self.tools.get(tool) {
            Some((_, found)) if found.only_reads() && CallHash::of(tool, input) == repeat.allowed => MadeBy::Monitor(repeat.monitor.clone()),
            _ => MadeBy::Caller,
        }
    }

    async fn call_in(self: &Arc<Self>, live: Arc<Live>, call: Call, origin: Origin, made_by: MadeBy) -> Answer {
        let admitted = match self.ports.admit.admit(&call) {
            Ok(admitted) => admitted,
            Err(refusal) => return Answer::Refused(refusal),
        };
        let Some((set, tool)) = self.tools.get(&call.tool) else {
            return refused(RefusalKind::Unknown { closest: self.tools.closest(call.tool.as_str()) }, format!("no tool is called {}", call.tool));
        };
        let check = match CheckId::parse(self.world.ids.mint().as_str()) {
            Ok(check) => check,
            Err(error) => return refused(RefusalKind::Invalid, error.to_string()),
        };
        let gated = GatedCall {
            check: check.clone(),
            caller: admitted.caller.clone(),
            gated: Gated::Tool { tool: call.tool.clone(), input: call.input.clone() },
            at: self.world.clock.wall(),
            made_by,
        };
        let allowed = match self.ports.judge.judge(gated).await {
            Judgment::Verdict(Verdict::Allow { reason, by, words }) => Allowed { reason, by, words },
            Judgment::Verdict(Verdict::Refuse { reason, .. }) => return refused(RefusalKind::Denied, reason),
            Judgment::Verdict(Verdict::Unavailable { why }) => return refused(RefusalKind::Unreachable, why),
            Judgment::Pending { why } => {
                let waits_for = match (&admitted.caller.who, tool.only_reads()) {
                    (Hand::Session(session), true) => {
                        crate::late::run_when_allowed(self.clone(), session.clone(), check, admitted.caller.clone(), call, origin);
                        crate::late::WAITS_BY_MAIL.to_owned()
                    }
                    _ => why,
                };
                return Answer::Queued(Condition { waits_for, on: Waits::Gate });
            }
        };
        if !tool.only_reads() {
            let what = || format!("{}: calling {}", who(&admitted.caller.who), call.tool);
            if let Some(waits) = self.automations.hold(&origin, what, || None) {
                return Answer::Queued(waits);
            }
        }
        let store = self.stores.of_toolset(set);
        let (cx, _open) = self.cx(admitted.caller, Some(live), store.clone(), origin).for_call(store.clone(), allowed);
        let answer = run_tool(tool.as_ref(), &cx, call.input).await;
        kept_before_answering(&store).await;
        answer
    }

    /// Has every tool let go of `left`, which has left the roster, in Tend's hand where it stood.
    pub(crate) async fn ended(self: &Arc<Self>, left: &RosterEntry) {
        let tend = Caller { who: Hand::Tend, scarf: left.scarf.clone(), garden: left.garden.clone() };
        join_all(self.tools.all().map(|(set, tool)| {
            let what = format!("{} letting go of {}", tool.id(), left.id);
            let (store, tend) = (self.stores.of_toolset(set), tend.clone());
            self.runs.scoped(
                &self.world,
                what,
                Some(RUN_DEADLINE),
                |_| (),
                move |live| async move {
                    let cx = self.cx(tend, Some(live), store.clone(), Origin::Own(None));
                    tool.ended(&cx, &left.id).await;
                    kept_before_answering(&store).await;
                },
            )
        }))
        .await;
    }

    pub(crate) async fn emit(self: &Arc<Self>, to: &Caller, e: Event) -> Vec<(RuleId, Outcome)> {
        let rules = self.rules.waking(&to.scarf, e.kind());
        let origin = Origin::of_run(to, &e);
        let store = self.scarf_store(&to.garden, &to.scarf);
        join_all(rules.into_iter().map(|rule| {
            let what = format!("rule {} of {} on {:?}", rule.id(), to.scarf, e.kind());
            let (e, id, origin, store) = (e.clone(), rule.id(), origin.clone(), store.clone());
            async move {
                let ran = self.runs.scoped(&self.world, what, Some(RUN_DEADLINE), Outcome::Crashed, |live| async move {
                    let (cx, _open) = self.cx(to.clone(), Some(live), store.clone(), origin).for_run(store.clone());
                    let outcome = rule.run(&cx, e).await;
                    kept_before_answering(&store).await;
                    outcome
                });
                (id, ran.await.unwrap_or_else(Outcome::Failed))
            }
        }))
        .await
    }

    /// The tools `brief` names that `scarf` does not pick, by the rule `Garden` refuses them by.
    fn foreign_tools(&self, scarf: &ScarfId, brief: &Brief) -> Vec<String> {
        let picks = self.rules.picks(scarf);
        self.tools.ids().filter(|tool| brief.names(tool) && !picks.contains(tool)).map(|tool| format!("`{tool}`")).collect()
    }

    /// The setting as `garden` sees it: the person's choice when the daemon handed over their
    /// settings, else its declared default alone.
    fn setting(&self, garden: &GardenId, id: &SettingId) -> Option<SettingValue> {
        if let Some(chosen) = self.chosen.get() {
            return chosen(garden, id);
        }
        let default = self.tools.default(id).or_else(|| self.rules.default(id))?.clone();
        Some(SettingValue { chosen: None, default })
    }
}

/// The host of one context: the runtime, the run the context acts in, whose steps its verbs
/// name, and whom it acts for.
struct RunHost {
    inner: Arc<Inner>,
    run: Option<Arc<Live>>,
    origin: Origin,
}

impl RunHost {
    /// Awaits `work` as the step `name` of this context's run; outside a run, just awaits it.
    fn stepped<'a, T: Send + 'a>(&'a self, name: String, work: impl Future<Output = T> + Send + 'a) -> BoxFuture<'a, T> {
        match &self.run {
            Some(live) => live.step(&self.inner.world, name, work).boxed(),
            None => work.boxed(),
        }
    }

    /// Hands `verb` on as the step `name`. A start, hand-off or mail, which starts or wakes an
    /// agent, is held while automations are off when this context acts on Tend's own.
    fn hand_on<'a>(&'a self, cx: &'a Cx, name: String, verb: Verb) -> BoxFuture<'a, Answer> {
        if matches!(verb, Verb::Start { .. } | Verb::HandOff { .. } | Verb::Mail { .. }) {
            let what = || format!("{}: {name}", who(&cx.caller().who));
            if let Some(waits) = self.inner.automations.hold(&self.origin, what, || Some(Again::Act(cx.caller().clone(), verb.clone()))) {
                return ready(Answer::Queued(waits)).boxed();
            }
        }
        self.stepped(name, self.inner.ports.verbs.act(cx.caller(), verb))
    }

    /// Starts `scarf` standing in `garden`; a brief naming tools `scarf` does not pick is refused here.
    fn start_standing<'a>(&'a self, cx: &'a Cx, garden: GardenId, scarf: &'a ScarfId, brief: Brief, once: Option<&'a str>) -> BoxFuture<'a, Answer> {
        let foreign = self.inner.foreign_tools(scarf, &brief);
        if !foreign.is_empty() {
            return ready(refused(RefusalKind::Invalid, format!("the brief names {}, which {scarf} does not pick", foreign.join(", ")))).boxed();
        }
        self.hand_on(cx, format!("starting {scarf}"), Verb::Start { garden, scarf: scarf.clone(), brief, once: once.map(str::to_owned) })
    }

    /// The worktree of the session `cx` acts as, as the roster has it under that session's id.
    fn worktree(&self, cx: &Cx) -> Result<PathBuf, Answer> {
        let Hand::Session(session) = &cx.caller().who else {
            return Err(refused(RefusalKind::Invalid, format!("{} holds no worktree: only a session does", who(&cx.caller().who))));
        };
        let worktree = self.inner.ports.sessions.get(session).and_then(|entry| entry.worktree);
        worktree.ok_or_else(|| refused(RefusalKind::Invalid, format!("{session} holds no worktree")))
    }

    /// The branch the repository port lists for the worktree at `at`.
    async fn branch_of(&self, at: &Path) -> Result<Branch, RepoFault> {
        let repo = &self.inner.ports.repo;
        for (_, dir) in repo.clones().await? {
            if let Some((_, branch)) = repo.worktrees(&dir).await?.into_iter().find(|(tree, _)| tree == at) {
                return Ok(branch);
            }
        }
        Err(RepoFault::Missing(at.to_path_buf()))
    }

    async fn push_from_worktree(&self, cx: &Cx, p: Push) -> Answer {
        let worktree = match self.worktree(cx) {
            Ok(worktree) => worktree,
            Err(refusal) => return refusal,
        };
        let own = match self.branch_of(&worktree).await {
            Ok(branch) => branch.refname(),
            Err(fault) => return refused_by_repo(fault),
        };
        if p.to != own {
            return refused(RefusalKind::Denied, format!("{} may push only {}, never {}", who(&cx.caller().who), own.as_str(), p.to.as_str()));
        }
        if let Some(waits) = self.inner.automations.hold(&self.origin, || format!("{}: pushing to {}", who(&cx.caller().who), p.to.as_str()), || None) {
            return Answer::Queued(waits);
        }
        match self.inner.ports.repo.push(&worktree, &p).await {
            Ok(()) => Answer::Done(Done::new("pushed", p.to.as_str())),
            Err(fault) => refused_by_repo(fault),
        }
    }

    async fn squash_in_worktree(&self, cx: &Cx, base: Branch, message: String) -> Answer {
        let worktree = match self.worktree(cx) {
            Ok(worktree) => worktree,
            Err(refusal) => return refusal,
        };
        match self.inner.ports.repo.squash(&worktree, &base, &message).await {
            Ok(commit) => Answer::Done(Done::new("squashed", commit.as_str())),
            Err(fault) => refused_by_repo(fault),
        }
    }
}

fn refused_by_repo(fault: RepoFault) -> Answer {
    Answer::Refused(refusal_by_repo(fault))
}

fn refusal_by_repo(fault: RepoFault) -> Refusal {
    let (kind, why) = match fault {
        RepoFault::Unreachable(why) => (RefusalKind::Unreachable, why),
        RepoFault::Missing(at) => (RefusalKind::Gone, format!("no worktree at {}", at.display())),
        RepoFault::Taken { branch, at } => (RefusalKind::Invalid, format!("{} is checked out at {}", branch.as_str(), at.display())),
        RepoFault::Rejected { to, why } => (RefusalKind::Denied, format!("the remote refused the push to {}: {why}", to.as_str())),
        RepoFault::Dirty(at) => (RefusalKind::Invalid, format!("{} has changes no commit holds", at.display())),
        RepoFault::Refused(why) => (RefusalKind::Denied, why),
    };
    Refusal { kind, why }
}

impl Host for RunHost {
    fn call<'a>(&'a self, cx: &'a Cx, tool: &'a ToolId, input: Value) -> BoxFuture<'a, Answer> {
        self.stepped(format!("calling {tool}"), self.inner.call(cx.caller().clone(), tool, input, self.origin.clone(), MadeBy::Caller))
    }

    fn hand_off<'a>(&'a self, cx: &'a Cx, garden: GardenId, to: RoleName, work: Work) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, format!("handing work to {to} in {garden}"), Verb::HandOff { garden, to, work })
    }

    fn start<'a>(&'a self, cx: &'a Cx, scarf: &'a ScarfId, brief: Brief, once: Option<&'a str>) -> BoxFuture<'a, Answer> {
        self.start_standing(cx, cx.caller().starts_in(), scarf, brief, once)
    }

    fn start_in<'a>(&'a self, cx: &'a Cx, garden: GardenId, scarf: &'a ScarfId, brief: Brief) -> BoxFuture<'a, Answer> {
        self.start_standing(cx, garden, scarf, brief, None)
    }

    fn end<'a>(&'a self, cx: &'a Cx, session: &'a SessionId, why: String) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, format!("ending {session}"), Verb::End { session: session.clone(), why })
    }

    fn ask<'a>(&'a self, cx: &'a Cx, ask: Ask) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, "asking the person".to_owned(), Verb::Ask(ask))
    }

    fn withdraw<'a>(&'a self, cx: &'a Cx, ask: &'a AskId, why: String) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, format!("withdrawing {ask}"), Verb::Withdraw { ask: ask.clone(), why })
    }

    fn close<'a>(&'a self, cx: &'a Cx, ask: &'a AskId, why: String, answered_elsewhere: Option<String>) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, format!("closing {ask}"), Verb::Close { ask: ask.clone(), why, answered_elsewhere })
    }

    fn mail<'a>(&'a self, cx: &'a Cx, to: SessionId, body: String) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, format!("mailing {to}"), Verb::Mail { to, body })
    }

    fn draw<'a>(&'a self, cx: &'a Cx, region: RegionId, view: View) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, format!("drawing {region}"), Verb::Draw { region, view })
    }

    fn page<'a>(&'a self, cx: &'a Cx, region: RegionId, page: PageId, body: PageBody) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, format!("drawing page {page} on {region}"), Verb::Page { region, page, body })
    }

    fn comment<'a>(&'a self, cx: &'a Cx, thread: ThreadId, reply: Option<String>) -> BoxFuture<'a, Answer> {
        match reply {
            Some(body) => self.hand_on(cx, format!("replying on {thread}"), Verb::Reply { thread, body }),
            None => self.hand_on(cx, format!("resolving {thread}"), Verb::Resolve { thread }),
        }
    }

    fn machines<'a>(&'a self, cx: &'a Cx) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, "reading every machine".to_owned(), Verb::Machines)
    }

    fn gardens<'a>(&'a self, cx: &'a Cx, call: GardensCall) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, "saying something of a garden".to_owned(), Verb::Gardens(call))
    }

    fn library<'a>(&'a self, cx: &'a Cx, call: LibraryCall) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, "using the person's library".to_owned(), Verb::Library(call))
    }

    fn memory<'a>(&'a self, cx: &'a Cx, call: MemoryCall) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, "asking the memory floor".to_owned(), Verb::Memory(call))
    }

    fn session<'a>(&'a self, cx: &'a Cx, call: SessionCall) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, "acting as its own session".to_owned(), Verb::Session(call))
    }

    fn monitor<'a>(&'a self, cx: &'a Cx, m: MonitorSpec) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, "adding a monitor".to_owned(), Verb::Monitor(m))
    }

    fn unmonitor<'a>(&'a self, cx: &'a Cx, monitor: &'a MonitorId) -> BoxFuture<'a, Answer> {
        self.hand_on(cx, format!("removing {monitor}"), Verb::Unmonitor { monitor: monitor.clone() })
    }

    fn monitors(&self, cx: &Cx) -> Vec<(MonitorId, MonitorSpec)> {
        self.inner.ports.verbs.monitors(cx.caller())
    }

    fn push<'a>(&'a self, cx: &'a Cx, p: Push) -> BoxFuture<'a, Answer> {
        self.stepped(format!("pushing to {}", p.to.as_str()), self.push_from_worktree(cx, p))
    }

    fn squash<'a>(&'a self, cx: &'a Cx, base: Branch, message: String) -> BoxFuture<'a, Answer> {
        self.stepped(format!("squashing onto {base}"), self.squash_in_worktree(cx, base, message))
    }

    fn verdict<'a>(&'a self, cx: &'a Cx, check: &'a CheckId, s: Settle) -> BoxFuture<'a, Answer> {
        let scarf = &cx.caller().scarf;
        if !self.inner.rules.picks(scarf).contains(&VERDICT_TOOL) {
            return ready(refused(RefusalKind::Denied, format!("{scarf} settles no check: it does not pick {VERDICT_TOOL}"))).boxed();
        }
        ready(self.inner.settle(check, s.by(cx.caller().who.clone()))).boxed()
    }

    fn step<'a>(&'a self, _cx: &'a Cx, name: &'a str, work: BoxFuture<'a, ()>) -> BoxFuture<'a, ()> {
        self.stepped(name.to_owned(), work)
    }

    fn setting(&self, cx: &Cx, id: &SettingId) -> Option<SettingValue> {
        self.inner.setting(&cx.caller().garden, id)
    }

    fn setting_in(&self, garden: &GardenId, id: &SettingId) -> Option<SettingValue> {
        self.inner.setting(garden, id)
    }

    fn worked_in(&self, garden: &GardenId) -> GardenId {
        let mut at = garden.clone();
        let mut climbed = BTreeSet::new();
        while let Some(session) = at.session() {
            let Some(entry) = self.inner.ports.sessions.find(&SessionRef::from(&session)) else { break };
            if !climbed.insert(session) {
                break;
            }
            at = entry.garden;
        }
        at
    }

    fn code_only(&self, scarf: &ScarfId) -> bool {
        self.inner.rules.code_only(scarf)
    }

    fn roster(&self) -> Arc<Roster> {
        self.inner.ports.sessions.watch().borrow().clone()
    }

    fn told<'a>(&'a self, session: &'a SessionId) -> BoxFuture<'a, Result<Told, Refusal>> {
        self.stepped(format!("reading what {session} was told"), self.inner.ports.words.told(session))
    }

    fn checkout<'a>(&'a self, session: &'a SessionId) -> BoxFuture<'a, Result<Checkout, Refusal>> {
        let read = async move {
            let worktree = self.inner.ports.sessions.get(session).and_then(|entry| entry.worktree);
            let worktree = worktree.ok_or_else(|| Refusal { kind: RefusalKind::Invalid, why: format!("{session} holds no worktree") })?;
            self.inner.ports.repo.checkout(&worktree).await.map_err(refusal_by_repo)
        };
        self.stepped(format!("reading {session}'s checkout"), read)
    }
}
