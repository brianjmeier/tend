//! The context a tool or rule runs in, the host behind it, and the store it keeps state in.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use futures::FutureExt;
use serde::de::DeserializeOwned;
use serde_json::Value;
use tend_wire::next::{
    Answer, Ask, AskId, Asker, CheckId, GardenId, Hand, PageBody, PageId, Refusal, RefusalKind, RegionId, RoleName, ScarfId, SessionId, SettingId, ThreadId,
    View,
};
use tend_world::{Branch, Checkout, Push, World};

use crate::tool::refused;
use crate::{Allowed, BoxFuture, Brief, GardensCall, LibraryCall, MemoryCall, MonitorId, MonitorSpec, Roster, SessionCall, Settle, Told, ToolId, Work};

/// Who a call or a run is for: whose hand, wearing which scarf, in which garden.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Caller {
    pub who: Hand,
    pub scarf: ScarfId,
    pub garden: GardenId,
}

impl Caller {
    /// The garden what this caller starts stands in: a session's own, where its helpers stand, so
    /// the sessions it starts make one tree with the gardens they stand in; any other hand's starts
    /// stand where it does.
    #[must_use]
    pub fn starts_in(&self) -> GardenId {
        match &self.who {
            Hand::Session(session) => GardenId::of_session(session),
            Hand::Person | Hand::Tendy(_) | Hand::Tend | Hand::Machine(_) => self.garden.clone(),
        }
    }
}

/// Why a store refused a write.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StoreFault {
    /// The run the store was handed to was cancelled, or the daemon is shutting down: nothing more
    /// is written for it.
    Closed,
}

/// A toolset's state, or a scarf's. A toolset's store is shared by its tools and by every scarf that
/// picks one of them, so a shared budget or pool needs no primitive of its own; no store reaches
/// another's (KI-B).
pub trait Store: Send + Sync {
    fn get(&self, key: &str) -> Option<Value>;
    fn put(&self, key: &str, value: Value) -> Result<(), StoreFault>;
    fn remove(&self, key: &str) -> Result<(), StoreFault>;
    fn keys(&self) -> Vec<String>;
    /// Hands `f` the key's value (`None` when unset) and keeps what `f` leaves (`None` removes the
    /// key), with no other write to the key between: two calls changing one value at once both
    /// land, where a `get` then a `put` loses one. `f` runs while the store is held, so it never
    /// calls the store.
    fn update(&self, key: &str, f: &mut dyn FnMut(&mut Option<Value>)) -> Result<(), StoreFault>;
}

/// A setting's values: the person's choice, if any, and the declared default.
#[derive(Debug, Clone, PartialEq)]
pub struct SettingValue {
    pub chosen: Option<Value>,
    pub default: Value,
}

/// The daemon side of every `Cx`: the runtime in production, `testing::Garden` in tests. Each verb
/// is handed the `Cx` it was called from.
pub trait Host: Send + Sync {
    fn call<'a>(&'a self, cx: &'a Cx, tool: &'a ToolId, input: Value) -> BoxFuture<'a, Answer>;
    fn hand_off<'a>(&'a self, cx: &'a Cx, garden: GardenId, to: RoleName, work: Work) -> BoxFuture<'a, Answer>;
    /// Reads every machine; a host that reaches none refuses it.
    fn machines<'a>(&'a self, cx: &'a Cx) -> BoxFuture<'a, Answer> {
        let _ = cx;
        futures::future::ready(refused(RefusalKind::Unreachable, "this host reaches no machines".to_owned())).boxed()
    }
    /// Says something of gardens for the person; a host that keeps no gardens refuses it.
    fn gardens<'a>(&'a self, cx: &'a Cx, call: GardensCall) -> BoxFuture<'a, Answer> {
        let _ = (cx, call);
        futures::future::ready(refused(RefusalKind::Unreachable, "this host keeps no gardens".to_owned())).boxed()
    }
    /// Starts `scarf` on `brief`, under the caller's key `once` when given (`Cx::start_once`).
    fn start<'a>(&'a self, cx: &'a Cx, scarf: &'a ScarfId, brief: Brief, once: Option<&'a str>) -> BoxFuture<'a, Answer>;
    /// Starts `scarf` on `brief` standing in `garden` (`Cx::start_in`); a host that keeps no
    /// gardens starts only where the caller's own starts stand.
    fn start_in<'a>(&'a self, cx: &'a Cx, garden: GardenId, scarf: &'a ScarfId, brief: Brief) -> BoxFuture<'a, Answer> {
        match garden == cx.caller().starts_in() {
            true => self.start(cx, scarf, brief, None),
            false => futures::future::ready(refused(RefusalKind::Unreachable, format!("this host starts nothing in {garden}"))).boxed(),
        }
    }
    fn end<'a>(&'a self, cx: &'a Cx, session: &'a SessionId, why: String) -> BoxFuture<'a, Answer>;
    fn ask<'a>(&'a self, cx: &'a Cx, ask: Ask) -> BoxFuture<'a, Answer>;
    fn withdraw<'a>(&'a self, cx: &'a Cx, ask: &'a AskId, why: String) -> BoxFuture<'a, Answer>;
    /// Closes `ask` as `Cx::close` says; a host that closes no other's ask withdraws the caller's own.
    fn close<'a>(&'a self, cx: &'a Cx, ask: &'a AskId, why: String, answered_elsewhere: Option<String>) -> BoxFuture<'a, Answer> {
        let _ = answered_elsewhere;
        self.withdraw(cx, ask, why)
    }
    fn mail<'a>(&'a self, cx: &'a Cx, to: SessionId, body: String) -> BoxFuture<'a, Answer>;
    fn draw<'a>(&'a self, cx: &'a Cx, region: RegionId, view: View) -> BoxFuture<'a, Answer>;
    /// Fills `region` of the caller's own board with the page `page` it wrote; a host that draws
    /// no page refuses it.
    fn page<'a>(&'a self, cx: &'a Cx, region: RegionId, page: PageId, body: PageBody) -> BoxFuture<'a, Answer> {
        let _ = (cx, page, body);
        futures::future::ready(refused(RefusalKind::Unreachable, format!("this host draws no page on {region}"))).boxed()
    }
    /// Replies on `thread` as the caller, or resolves it with no reply; a host that keeps no
    /// comments refuses it.
    fn comment<'a>(&'a self, cx: &'a Cx, thread: ThreadId, reply: Option<String>) -> BoxFuture<'a, Answer> {
        let _ = (cx, reply);
        futures::future::ready(refused(RefusalKind::Unreachable, format!("this host keeps no comment thread {thread}"))).boxed()
    }
    /// Saves to or reads the person's library from the caller's own board; a host that keeps no
    /// library refuses it.
    fn library<'a>(&'a self, cx: &'a Cx, call: LibraryCall) -> BoxFuture<'a, Answer> {
        let _ = (cx, call);
        futures::future::ready(refused(RefusalKind::Unreachable, "this host keeps no library".to_owned())).boxed()
    }
    /// Asks the machine's memory floor about a start the caller keys (D16); a host that keeps no
    /// memory line refuses it.
    fn memory<'a>(&'a self, cx: &'a Cx, call: MemoryCall) -> BoxFuture<'a, Answer> {
        let _ = (cx, call);
        futures::future::ready(refused(RefusalKind::Unreachable, "this host keeps no memory line".to_owned())).boxed()
    }
    /// Asks for the session `cx` acts as; a host that keeps no sessions' work refuses it.
    fn session<'a>(&'a self, cx: &'a Cx, call: SessionCall) -> BoxFuture<'a, Answer> {
        let _ = (cx, call);
        futures::future::ready(refused(RefusalKind::Unreachable, "this host keeps no session's work".to_owned())).boxed()
    }
    fn monitor<'a>(&'a self, cx: &'a Cx, m: MonitorSpec) -> BoxFuture<'a, Answer>;
    fn unmonitor<'a>(&'a self, cx: &'a Cx, monitor: &'a MonitorId) -> BoxFuture<'a, Answer>;
    /// The monitors the hand `cx` acts as added that still run.
    fn monitors(&self, cx: &Cx) -> Vec<(MonitorId, MonitorSpec)>;
    fn push<'a>(&'a self, cx: &'a Cx, p: Push) -> BoxFuture<'a, Answer>;
    fn squash<'a>(&'a self, cx: &'a Cx, base: Branch, message: String) -> BoxFuture<'a, Answer>;
    /// Settles `check` with `s`, by the hand `cx` acts as (`Settle::by`).
    fn verdict<'a>(&'a self, cx: &'a Cx, check: &'a CheckId, s: Settle) -> BoxFuture<'a, Answer>;
    /// Runs `work` to its end as the step `name` of the run `cx` acts in.
    fn step<'a>(&'a self, cx: &'a Cx, name: &'a str, work: BoxFuture<'a, ()>) -> BoxFuture<'a, ()>;
    /// The setting as this caller sees it; `None` when nothing declares it.
    fn setting(&self, cx: &Cx, id: &SettingId) -> Option<SettingValue>;
    /// The setting as `garden` sees it; `None` when nothing declares it, as for a host that keeps no gardens.
    fn setting_in(&self, _garden: &GardenId, _id: &SettingId) -> Option<SettingValue> {
        None
    }
    /// The garden a hand standing in `garden` works in: `garden` itself, or past each session's own
    /// garden the one that session stands in; `garden` itself, for a host that keeps no sessions.
    fn worked_in(&self, garden: &GardenId) -> GardenId {
        garden.clone()
    }
    /// Whether `scarf` runs with no model, so no agent can wear it; never, for a host that holds no scarves.
    fn code_only(&self, _scarf: &ScarfId) -> bool {
        false
    }
    /// Every session, as the roster has it now.
    fn roster(&self) -> Arc<Roster>;
    /// What `session` was told, as the daemon's `Words` port has it.
    fn told<'a>(&'a self, session: &'a SessionId) -> BoxFuture<'a, Result<Told, Refusal>>;
    /// What `session`'s worktree holds outside its remote, read through the repository port; a host
    /// that keeps no worktrees refuses it.
    fn checkout<'a>(&'a self, session: &'a SessionId) -> BoxFuture<'a, Result<Checkout, Refusal>> {
        let why = format!("this host keeps no worktree of {session}");
        futures::future::ready(Err(Refusal { kind: RefusalKind::Unreachable, why })).boxed()
    }
}

/// The context a tool or rule runs in. It has no cancellation signal to opt into: a cancelled run
/// is dropped where it waits, and once a run has ended its context refuses every verb `Gone` and its
/// store every write, so what the run left behind does nothing (KI-7).
#[derive(Clone)]
pub struct Cx {
    host: Arc<dyn Host>,
    caller: Caller,
    world: World,
    store: Arc<dyn Store>,
    open: Arc<AtomicBool>,
    checked: Option<Allowed>,
}

/// Keeps one run's context and store open; dropping it ends the run for both.
pub struct Open(Arc<AtomicBool>);

impl Drop for Open {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

/// A store as one run sees it: closed to writes once the run has ended.
struct RunStore {
    store: Arc<dyn Store>,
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
        self.store.get(key)
    }

    fn put(&self, key: &str, value: Value) -> Result<(), StoreFault> {
        self.writable().and_then(|()| self.store.put(key, value))
    }

    fn remove(&self, key: &str) -> Result<(), StoreFault> {
        self.writable().and_then(|()| self.store.remove(key))
    }

    fn keys(&self) -> Vec<String> {
        self.store.keys()
    }

    fn update(&self, key: &str, f: &mut dyn FnMut(&mut Option<Value>)) -> Result<(), StoreFault> {
        self.writable().and_then(|()| self.store.update(key, f))
    }
}

impl Cx {
    /// A session's context, open for as long as the session holds it.
    pub fn new(host: Arc<dyn Host>, caller: Caller, world: World, store: Arc<dyn Store>) -> Cx {
        Cx { host, caller, world, store, open: Arc::new(AtomicBool::new(true)), checked: None }
    }

    /// The same caller and host for one run over `store`, the scarf's for a rule run and the toolset's
    /// for a call no gate judged, open until the `Open` drops. Every host starts its runs here or in
    /// `for_call`.
    pub fn for_run(&self, store: Arc<dyn Store>) -> (Cx, Open) {
        self.run(store, None)
    }

    /// `for_run` for a call the gate let through on `allowed`, which its tool reads with `checked`.
    pub fn for_call(&self, store: Arc<dyn Store>, allowed: Allowed) -> (Cx, Open) {
        self.run(store, Some(allowed))
    }

    fn run(&self, store: Arc<dyn Store>, checked: Option<Allowed>) -> (Cx, Open) {
        let open = Arc::new(AtomicBool::new(true));
        let store = Arc::new(RunStore { store, open: open.clone() });
        (Cx { store, open: open.clone(), checked, ..self.clone() }, Open(open))
    }

    /// The gate's allow of the call this context runs: why, as its checker or the person said it,
    /// whose hand gave it, and the person's own words it rests on; none outside a call the gate
    /// judged.
    pub fn checked(&self) -> Option<&Allowed> {
        self.checked.as_ref()
    }

    /// What `verb` answers, or `Gone` once the run this context was handed to has ended.
    async fn act<'a>(&'a self, verb: impl FnOnce(&'a dyn Host) -> BoxFuture<'a, Answer>) -> Answer {
        match self.open.load(Ordering::Acquire) {
            true => verb(self.host.as_ref()).await,
            false => refused(RefusalKind::Gone, "the run this context was handed to has ended".to_owned()),
        }
    }

    pub fn caller(&self) -> &Caller {
        &self.caller
    }

    pub async fn call(&self, tool: &ToolId, input: Value) -> Answer {
        self.act(|host| host.call(self, tool, input)).await
    }

    /// Hands `work` to whoever holds the role `to` in `garden`, as that garden binds it: the
    /// caller's own, or another one a Home code Tendy hands work across to. Its `Done` names the role
    /// (`handedTo`) and the session the work reached (`reached`).
    pub async fn hand_off(&self, garden: GardenId, to: RoleName, work: Work) -> Answer {
        self.act(|host| host.hand_off(self, garden, to, work)).await
    }

    /// Says something of gardens for the person to act on; only the person makes or closes one.
    pub async fn gardens(&self, call: GardensCall) -> Answer {
        self.act(|host| host.gardens(self, call)).await
    }

    /// Saves part or all of the caller's own board to the person's library, or reads what it holds.
    pub async fn library(&self, call: LibraryCall) -> Answer {
        self.act(|host| host.library(self, call)).await
    }

    /// Reads every machine's code Tendies and log groups: `Done` with `machines`, a list of
    /// `MachineRead`.
    pub async fn machines(&self) -> Answer {
        self.act(|host| host.machines(self)).await
    }

    pub async fn start(&self, scarf: &ScarfId, brief: Brief) -> Answer {
        self.act(|host| host.start(self, scarf, brief, None)).await
    }

    /// Starts `scarf` on `brief` standing in `garden`, the one the caller works in
    /// (`garden_worked`), as that garden's own work rather than the caller's helper: what a plan's
    /// step starts stands in the plan's garden, whoever presses it. Refused `Denied` for any other
    /// garden, and for Home unless the caller stands in Home, and as `start` is for a scarf `garden`
    /// does not pick.
    pub async fn start_in(&self, garden: GardenId, scarf: &ScarfId, brief: Brief) -> Answer {
        self.act(|host| host.start_in(self, garden, scarf, brief)).await
    }

    /// `start`, once under this caller's `key`: made again under a key this caller started a
    /// session under, it answers that session, live or ended, and starts none, so a caller that may
    /// have started already (a run resumed after its daemon died) starts again under the same key
    /// and never doubles a Tendy. Another scarf or brief under the key is refused `Invalid`; a start
    /// that started nothing leaves its key free.
    pub async fn start_once(&self, key: &str, scarf: &ScarfId, brief: Brief) -> Answer {
        self.act(|host| host.start(self, scarf, brief, Some(key))).await
    }

    /// Ends `session`, saying why: only the hand that started it ends it, and any other is refused
    /// `Denied`; one that has ended already is `Gone`.
    pub async fn end(&self, session: &SessionId, why: String) -> Answer {
        self.act(|host| host.end(self, session, why)).await
    }

    /// Asks the person `ask`, which is its asker's own: `ask.from` is this caller, a session or a
    /// code Tendy. Refused `Denied` otherwise: no hand asks for another, and the person, Tend and
    /// another machine ask nothing.
    pub async fn ask(&self, ask: Ask) -> Answer {
        if Asker::of(&self.caller.who).as_ref() != Some(&ask.from) {
            return refused(RefusalKind::Denied, "an ask is its asker's own: `from` names the session or code Tendy raising it".to_owned());
        }
        self.act(|host| host.ask(self, ask)).await
    }

    /// Withdraws an ask this caller raised and no longer needs, saying why (UPK-194). An ask
    /// another raised is refused `Denied`; one already answered or withdrawn, `Gone`.
    pub async fn withdraw(&self, ask: &AskId, why: String) -> Answer {
        self.act(|host| host.withdraw(self, ask, why)).await
    }

    /// Closes an open ask, saying why: this caller's own, as `withdraw` does, or another session's
    /// that went stale or was answered elsewhere, its asker then told by this caller who closed it, why
    /// and `answered_elsewhere`, what it says the person answered (4ecaf956b). A code Tendy's ask
    /// closes only through it or the person.
    pub async fn close(&self, ask: &AskId, why: String, answered_elsewhere: Option<String>) -> Answer {
        self.act(|host| host.close(self, ask, why, answered_elsewhere)).await
    }

    /// Mails `body` to the session `to`, in any garden, waking it if it rests. Mail names only a
    /// session: a role is reached through `hand_off`, the person through `ask`. A session that has
    /// ended is refused `Gone`, one no session holds `Unknown`, naming the closest (KI-A).
    pub async fn mail(&self, to: SessionId, body: String) -> Answer {
        self.act(|host| host.mail(self, to, body)).await
    }

    pub async fn draw(&self, region: RegionId, view: View) -> Answer {
        self.act(|host| host.draw(self, region, view)).await
    }

    /// Fills `region` of the caller's own board with a page it wrote: HTML shown in a sandboxed
    /// frame, or markdown as prose, which the person comments on by its elements (D31).
    pub async fn page(&self, region: RegionId, page: PageId, body: PageBody) -> Answer {
        self.act(|host| host.page(self, region, page, body)).await
    }

    /// Replies on a comment thread on one of the caller's own pages, as the caller (D31).
    pub async fn reply(&self, thread: ThreadId, body: String) -> Answer {
        self.act(|host| host.comment(self, thread, Some(body))).await
    }

    /// Resolves a comment thread on one of the caller's own pages; it and its mark no longer show.
    pub async fn resolve(&self, thread: ThreadId) -> Answer {
        self.act(|host| host.comment(self, thread, None)).await
    }

    /// Asks the machine's memory floor (D16) whether the start the caller keys `key`, which holds
    /// `bytes` once it runs, may go ahead now: done with `admitted`, and `ahead` while it waits in
    /// the line. Ask again while it waits; settle it once its work runs, or withdraw it.
    pub async fn memory_ask(&self, key: &str, bytes: u64) -> Answer {
        self.act(|host| host.memory(self, MemoryCall::Ask { key: key.to_owned(), bytes })).await
    }

    /// The admitted start `key`'s work runs, so the machine counts what it holds from now on.
    pub async fn memory_settle(&self, key: &str) -> Answer {
        self.act(|host| host.memory(self, MemoryCall::Settle { key: key.to_owned() })).await
    }

    /// The start `key` no longer wants to run: it leaves the line.
    pub async fn memory_withdraw(&self, key: &str) -> Answer {
        self.act(|host| host.memory(self, MemoryCall::Withdraw { key: key.to_owned() })).await
    }

    /// Something waits on the agent start `key`, so it goes before every other.
    pub async fn memory_ahead(&self, key: &str) -> Answer {
        self.act(|host| host.memory(self, MemoryCall::Ahead { key: key.to_owned() })).await
    }

    /// Asks as the calling session: its desk, its workflows, what those beside it did. Anything
    /// but a session is refused `Denied`.
    pub async fn session(&self, call: SessionCall) -> Answer {
        self.act(|host| host.session(self, call)).await
    }

    /// The setting's value: the person's choice, or the declared default until they make one.
    ///
    /// # Errors
    ///
    /// `Invalid`, naming the setting, when the person's choice does not decode as `T`, so the tool
    /// answers with it instead of running on a value nobody chose. It never repeats a text choice,
    /// which may be a secret.
    ///
    /// # Panics
    ///
    /// When nothing declares `id`, or its declared default does not decode as `T`: a tool that reads
    /// a setting it never declared, or as another type, has a bug its `testing::Garden` tests catch.
    pub fn setting<T: DeserializeOwned>(&self, id: &SettingId) -> Result<T, Refusal> {
        let Some(value) = self.host.setting(self, id) else { panic!("nothing declares the setting {id}") };
        decoded(id, value)
    }

    /// The setting `id` as `garden` reads it, for a rule that keeps a session of another garden.
    ///
    /// # Errors
    ///
    /// `Unknown` when nothing declares it; otherwise as [`Cx::setting`].
    pub fn setting_in<T: DeserializeOwned>(&self, garden: &GardenId, id: &SettingId) -> Result<T, Refusal> {
        let Some(value) = self.host.setting_in(garden, id) else {
            return Err(Refusal { kind: RefusalKind::Unknown { closest: Vec::new() }, why: format!("nothing declares the setting {id}") });
        };
        decoded(id, value)
    }

    /// The garden this caller works in: the one it stands in, or for a helper, standing in its
    /// planter's own garden, the garden its planter works in, climbing past sessions' own gardens
    /// alone. Never one above a kept garden, so never Home for a hand standing elsewhere.
    pub fn garden_worked(&self) -> GardenId {
        self.host.worked_in(&self.caller.garden)
    }

    /// Whether `scarf` runs with no model, so a press that starts an agent in it could never run.
    pub fn is_code_only(&self, scarf: &ScarfId) -> bool {
        self.host.code_only(scarf)
    }

    pub fn store(&self) -> &dyn Store {
        self.store.as_ref()
    }

    pub async fn monitor(&self, m: MonitorSpec) -> Answer {
        self.act(|host| host.monitor(self, m)).await
    }

    /// Removes one of this caller's own monitors, which never fires again. An id that names none of
    /// them, another Tendy's among them, is refused `Unknown`, naming the closest of them.
    pub async fn unmonitor(&self, monitor: &MonitorId) -> Answer {
        self.act(|host| host.unmonitor(self, monitor)).await
    }

    /// The monitors this caller added that still run, each with its id, whatever scarf it wears or
    /// garden it stands in.
    pub fn monitors(&self) -> Vec<(MonitorId, MonitorSpec)> {
        self.host.monitors(self)
    }

    pub fn world(&self) -> &World {
        &self.world
    }

    /// Every session as the roster has it now (KI-4), whatever garden it is in, since Home's code
    /// Tendies serve them all: what each wears, its garden, where it runs and works, its state and
    /// its parent.
    pub fn roster(&self) -> Arc<Roster> {
        self.host.roster()
    }

    /// What `session` was told by those it works for: the brief it was started with, none when the
    /// person started it, and each line the person typed in it, whole, with the agent message it
    /// answered, oldest first; never mail, agent text or a task notice.
    ///
    /// # Errors
    ///
    /// `Gone` for a session that has ended, `Unknown`, naming the closest, for one no session holds.
    pub async fn told(&self, session: &SessionId) -> Result<Told, Refusal> {
        self.host.told(session).await
    }

    /// What `session`'s worktree holds outside its remote: changes no commit holds, commits on no
    /// remote, commits its remote's default branch lacks, its branch and its remote. Read through
    /// the repository port from what the clone last fetched, so nothing the worktree's own config
    /// names runs and the remote is never reached; the only way a tool or rule reads a checkout.
    ///
    /// # Errors
    ///
    /// `Invalid` for a session that holds no worktree, `Gone` for one whose worktree is gone, and
    /// what the repository refused.
    pub async fn checkout(&self, session: &SessionId) -> Result<Checkout, Refusal> {
        self.host.checkout(session).await
    }

    /// Pushes the caller's worktree through the repository port: the only way a tool pushes. `p.to`
    /// is the branch that worktree holds; the runtime refuses any other ref `Denied`.
    pub async fn push(&self, p: Push) -> Answer {
        self.act(|host| host.push(self, p)).await
    }

    /// Squashes the branch of the caller's worktree into one commit on where it left `base`, under
    /// `message`, through the repository port: the only way a tool squashes. Answers the commit.
    pub async fn squash(&self, base: Branch, message: String) -> Answer {
        self.act(|host| host.squash(self, base, message)).await
    }

    /// Settles the check the gate waits on with a reviewer's verdict, given by this caller's hand.
    /// A check nothing waits on is refused `Unknown`; one already settled, or given up on, `Gone`.
    pub async fn verdict(&self, check: &CheckId, s: Settle) -> Answer {
        self.act(|host| host.verdict(self, check, s)).await
    }

    /// Awaits `work` as the step `name` of this run, so the host can say what the run waits on.
    ///
    /// # Panics
    ///
    /// When the host ends the step without running `work` to its end: a bug in the host.
    pub async fn step<T: Send>(&self, name: &str, work: impl Future<Output = T> + Send) -> T {
        let mut answer = None;
        self.host.step(self, name, async { answer = Some(work.await) }.boxed()).await;
        let Some(answer) = answer else { panic!("the host ended the step {name} without running it") };
        answer
    }
}

/// The setting `id` as `T`: the person's choice, else its declared default.
fn decoded<T: DeserializeOwned>(id: &SettingId, value: SettingValue) -> Result<T, Refusal> {
    let Some(chosen) = value.chosen else {
        return Ok(serde_json::from_value(value.default).unwrap_or_else(|error| panic!("the setting {id} is declared as another type: {error}")));
    };
    let shown = !chosen.is_string();
    serde_json::from_value(chosen).map_err(|error| {
        let error = if shown { format!(" ({error})") } else { String::new() };
        Refusal { kind: RefusalKind::Invalid, why: format!("the value chosen for {id} does not read as that setting{error}; choose it again in settings") }
    })
}
