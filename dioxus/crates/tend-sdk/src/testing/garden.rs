//! A fake garden: real tool crates and scarves running over a scripted world with a manual clock,
//! recording what its Tendies ask, withdraw, mail, draw, hand off, start, end, monitor, push, squash
//! and judge.

use std::collections::{BTreeMap, BTreeSet};
use std::str::FromStr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::future::{join_all, ready};
use serde_json::Value;
use tend_wire::next::{
    Answer, Ask, AskId, CheckId, Condition, Control, Done, GardenId, Hand, IdError, PageBody, PageId, Refusal, RefusalKind, RegionId, RoleName, ScarfId,
    SessionId, Setting, SettingId, ThreadId, View, Waits, WorkState, closest,
};
use tend_world::{Branch, Checkout, FakeWorld, MachineId, Push};

use super::contract::Bench;
use super::{FakeRoster, FakeWords, id, lock};
use crate::tool::refused;
use crate::{
    Allowed, BoxFuture, Brief, Caller, Cx, Event, GardensCall, Host, LibraryCall, MemoryCall, MonitorId, MonitorSpec, Outcome, Quoted, Roster, RosterEntry,
    RuleId, Scarf, ScarfBook, Schema, SessionCall, SettingValue, Settle, Store, StoreFault, Told, Tool, ToolId, Toolset, VERDICT_TOOL, Verdict, Words, Work,
    run_tool,
};

/// The machine the sessions a garden starts run on.
const HOST: &str = "mac";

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
    pub garden: GardenId,
    pub to: RoleName,
    pub work: Work,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mailed {
    pub by: Hand,
    pub to: SessionId,
    pub body: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Started {
    pub by: Hand,
    pub session: SessionId,
    pub scarf: ScarfId,
    pub brief: Brief,
    /// The starter's key it was started under (`Cx::start_once`), if any.
    pub once: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Squashed {
    pub by: Hand,
    pub base: Branch,
    pub message: String,
}

/// What the garden's Tendies did, in order within each kind. `briefs` holds every brief sent,
/// refused ones included.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Record {
    pub briefs: Vec<Rendered>,
    pub asks: Vec<Ask>,
    /// Each ask its raiser withdrew, with why.
    pub withdrawals: Vec<(AskId, String)>,
    /// Each session's ask another session closed, with why and the answer given elsewhere.
    pub closes: Vec<(AskId, String, Option<String>)>,
    pub mails: Vec<Mailed>,
    pub draws: Vec<Drawn>,
    /// Each page drawn, by whom, on which region, by its id with its body.
    pub pages: Vec<(Hand, RegionId, PageId, PageBody)>,
    /// Each comment thread replied on (with the reply) or resolved (with none), by whom.
    pub comments: Vec<(Hand, ThreadId, Option<String>)>,
    pub hand_offs: Vec<HandedOff>,
    pub starts: Vec<Started>,
    /// Each session its starter ended, with why.
    pub ends: Vec<(SessionId, String)>,
    /// Each monitor added, those removed since among them.
    pub monitors: Vec<(MonitorId, MonitorSpec)>,
    pub pushes: Vec<(Hand, Push)>,
    pub squashes: Vec<Squashed>,
    /// Each verdict that settled a check, in order.
    pub verdicts: Vec<(CheckId, Verdict)>,
    /// Each call on the machine's memory floor, by whom, in order.
    pub memory: Vec<(Hand, MemoryCall)>,
    /// What each hand said of gardens, in order.
    pub gardens: Vec<(Hand, GardensCall)>,
    /// What each hand saved to or read of the person's library, in order.
    pub library: Vec<(Hand, LibraryCall)>,
    /// What each hand asked for itself, in order.
    pub sessions: Vec<(Hand, SessionCall)>,
}

/// The fake garden every tool and scarf is tested in. Its library holds every tool of the toolsets
/// it is given; a session wears one of its scarves and calls only what that scarf picks. A start
/// or hand-off whose brief names a tool the receiving scarf does not pick is refused. Each rule run
/// and each tool call gets its own `Cx::for_run`, which ends when the run ends or is dropped (KI-7).
pub struct Garden {
    grounds: Arc<Grounds>,
}

struct Grounds {
    fake: FakeWorld,
    id: GardenId,
    /// Each tool, with the index of the toolset it came in, whose store its calls share.
    tools: BTreeMap<ToolId, (usize, Arc<dyn Tool>)>,
    scarves: BTreeMap<ScarfId, Scarf>,
    /// Each declared setting's default and the field Home edits it with; a secret's are null and
    /// `Control::Secret`.
    settings: BTreeMap<SettingId, (Value, Control)>,
    roster: FakeRoster,
    words: FakeWords,
    minted: AtomicU64,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    /// The Tendy that holds each role, by the garden that binds it: the scarf it wears and its
    /// session.
    roles: BTreeMap<GardenId, BTreeMap<RoleName, (ScarfId, SessionId)>>,
    chosen: BTreeMap<SettingId, Value>,
    chosen_in: BTreeMap<(GardenId, SettingId), Value>,
    stores: BTreeMap<String, Arc<MemStore>>,
    /// The checks a judge event asked about and no verdict has settled.
    waiting: BTreeSet<CheckId>,
    /// The asks no answer or withdrawal has settled, with the hand that raised each.
    open_asks: BTreeMap<AskId, Hand>,
    /// The monitors no removal has ended, with the hand that added each.
    monitored: BTreeMap<MonitorId, Hand>,
    /// The allow every call runs under, once the test says.
    allowed: Option<Allowed>,
    /// Why every start is refused, while the test says so.
    starts_refused: Option<String>,
    /// Every memory ask waits, as on a machine with no memory to spare, while the test says so.
    memory_full: bool,
    /// What each session's worktree holds, once the test says.
    checkouts: BTreeMap<SessionId, Checkout>,
    /// Each code Tendy that handed a session work in the garden it stands in, as D11 keeps it.
    handed: Vec<(Hand, SessionId)>,
    record: Record,
}

impl Garden {
    pub fn new(toolsets: Vec<Toolset>, scarves: Vec<Scarf>) -> Garden {
        let settings = toolsets.iter().flat_map(|set| &set.settings).chain(scarves.iter().flat_map(|scarf| &scarf.settings));
        let secrets = toolsets.iter().flat_map(|set| &set.secrets).chain(scarves.iter().flat_map(|scarf| &scarf.secrets));
        let settings = settings
            .map(|s| (s.id.clone(), (s.default.clone(), s.control.clone())))
            .chain(secrets.map(|s| (s.id.clone(), (Value::Null, Control::Secret))))
            .collect();
        let tools = toolsets.into_iter().enumerate().flat_map(|(set, toolset)| toolset.tools.into_iter().map(move |tool| (tool.id(), (set, tool)))).collect();
        let scarves = scarves.into_iter().map(|scarf| (scarf.id.clone(), scarf)).collect();
        let roster = FakeRoster::new(Vec::new());
        let words = FakeWords::new(roster.clone());
        let grounds =
            Grounds { fake: FakeWorld::new(), id: id("garden"), tools, scarves, settings, roster, words, minted: AtomicU64::new(0), state: Mutex::default() };
        Garden { grounds: Arc::new(grounds) }
    }

    /// The world every `Cx` of the garden sees: its manual clock, scripted processes and HTTP.
    pub fn world(&self) -> &FakeWorld {
        &self.grounds.fake
    }

    /// The roster every `Cx` of the garden reads: the sessions a test puts and those its Tendies
    /// start, each in its starter's garden under the session that started it, if one did.
    pub fn roster(&self) -> &FakeRoster {
        &self.grounds.roster
    }

    /// What each session on the roster was told, as every `Cx` of the garden reads it: the brief a
    /// session its Tendies started was started with, and each line a test says the person typed.
    pub fn words(&self) -> &FakeWords {
        &self.grounds.words
    }

    /// Takes `session` off the roster, as D11 ends or archives it, and has every tool let go of it
    /// (`Tool::ended`) in Tend's hand where it stood, over its toolset's store, as D3 does.
    pub async fn leave(&self, session: &SessionId) {
        let grounds = &self.grounds;
        let Some(left) = grounds.roster.roster().get(session).cloned() else { return };
        grounds.roster.remove(session);
        let tend = Caller { who: Hand::Tend, scarf: left.scarf, garden: left.garden };
        let ending = grounds.tools.values().map(|(set, tool)| {
            let cx = Cx::new(grounds.clone(), tend.clone(), grounds.fake.world.clone(), grounds.store(&format!("toolset:{set}")));
            async move { tool.ended(&cx, session).await }
        });
        join_all(ending).await;
    }

    /// A new session wearing `scarf`, and the `Cx` it acts in.
    pub fn wear(&self, scarf: &ScarfId) -> Result<Cx, Refusal> {
        self.wear_as(scarf, Hand::Session(self.grounds.mint("session")))
    }

    /// The `Cx` `who` acts in wearing `scarf`: a session the test names, whose roster entry it can
    /// put first, or the person or Tend.
    pub fn wear_as(&self, scarf: &ScarfId, who: Hand) -> Result<Cx, Refusal> {
        let grounds = &self.grounds;
        if !grounds.scarves.contains_key(scarf) {
            return Err(grounds.unknown_scarf(scarf));
        }
        let caller = Caller { who, scarf: scarf.clone(), garden: grounds.id.clone() };
        Ok(Cx::new(self.grounds.clone(), caller, grounds.fake.world.clone(), grounds.store(&scarf_scope(scarf))))
    }

    /// The `Cx` of a new session wearing `scarf` standing in `planter`'s own garden, as its helper:
    /// that garden sits in this one, so what the helper keeps is found here.
    pub fn wear_helper(&self, scarf: &ScarfId, planter: &SessionId) -> Result<Cx, Refusal> {
        let cx = self.wear(scarf)?;
        let caller = Caller { garden: GardenId::of_session(planter), ..cx.caller().clone() };
        Ok(Cx::new(self.grounds.clone(), caller, self.grounds.fake.world.clone(), self.grounds.store(&scarf_scope(scarf))))
    }

    /// Runs every rule of the wearer's scarf that wakes on `event` side by side, each in its own
    /// run, as D3 does, and answers how each ended, in the order the scarf declares its rules. The
    /// last declared starts first, so a rule counting on another's work from the same event sees
    /// none of it. A judge event's check waits for a verdict from then on, and an answered ask
    /// stays answered.
    pub async fn emit(&self, cx: &Cx, event: Event) -> Vec<(RuleId, Outcome)> {
        match &event {
            Event::Judge(call) => {
                lock(&self.grounds.state).waiting.insert(call.check.clone());
            }
            Event::Answered(answered) => {
                lock(&self.grounds.state).open_asks.remove(&answered.ask);
            }
            _ => {}
        }
        let scarf = &cx.caller().scarf;
        let rules = self.grounds.scarves.get(scarf).map(|worn| worn.rules.as_slice()).unwrap_or_default();
        let runs = rules.iter().rev().filter(|rule| rule.wakes_on().contains(&event.kind())).map(|rule| {
            let event = event.clone();
            async move {
                let (run, _open) = cx.for_run(self.grounds.store(&scarf_scope(scarf)));
                (rule.id(), rule.run(&run, event).await)
            }
        });
        let mut outcomes = join_all(runs).await;
        outcomes.reverse();
        outcomes
    }

    /// Lets a Tendy wearing `scarf` hold `role` in `garden`, and answers its session, which every
    /// hand-off to the role there reaches.
    ///
    /// # Panics
    ///
    /// When `scarf` is code-only: D20 resolves a role only to a session, so no code Tendy holds
    /// one, and a test that binds one has a bug.
    pub fn bind(&self, garden: GardenId, role: RoleName, scarf: ScarfId) -> SessionId {
        let code_only = self.grounds.scarves.get(&scarf).is_some_and(|worn| worn.code_only);
        assert!(!code_only, "{scarf} is code-only, and a role is held only by a session: D20 never resolves one to a code Tendy");
        let session: SessionId = self.grounds.mint("session");
        lock(&self.grounds.state).roles.entry(garden).or_default().insert(role, (scarf, session.clone()));
        session
    }

    /// The person's choice for a setting in `garden` alone.
    ///
    /// # Panics
    ///
    /// As [`Garden::choose`].
    pub fn choose_in(&self, garden: GardenId, id: SettingId, value: Value) {
        let Some((_, control)) = self.grounds.settings.get(&id) else { panic!("nothing declares the setting {id}") };
        assert!(control.can_write(&value), "the setting {id} is edited with {control:?}, which cannot write {value}");
        lock(&self.grounds.state).chosen_in.insert((garden, id), value);
    }

    /// The person's choice for a setting, as Home's settings write it: null clears it, so the
    /// setting reads its default again.
    ///
    /// # Panics
    ///
    /// When nothing declares `id`, or its field cannot write `value` (`Control::can_write`): Home
    /// never stores such a choice, so a test that makes one has a bug.
    pub fn choose(&self, id: SettingId, value: Value) {
        let Some((_, control)) = self.grounds.settings.get(&id) else { panic!("nothing declares the setting {id}") };
        assert!(value.is_null() || control.can_write(&value), "the setting {id} is edited with {control:?}, which cannot write {value}");
        let mut state = lock(&self.grounds.state);
        match value {
            Value::Null => state.chosen.remove(&id),
            value => state.chosen.insert(id, value),
        };
    }

    /// Refuses every start `Unreachable` for `why` until called with `None`, as a garden whose
    /// models are all out refuses them.
    pub fn refuse_starts(&self, why: Option<&str>) {
        lock(&self.grounds.state).starts_refused = why.map(str::to_owned);
    }

    /// While `full`, every memory ask waits in the line, as on a machine with no memory to spare;
    /// otherwise each is admitted.
    pub fn memory_full(&self, full: bool) {
        lock(&self.grounds.state).memory_full = full;
    }

    /// What `session`'s worktree holds from now on, as the repository port reads it, until called
    /// again; a session given none holds no worktree.
    pub fn checkout(&self, session: &SessionId, checkout: Checkout) {
        lock(&self.grounds.state).checkouts.insert(session.clone(), checkout);
    }

    /// The person writes `value` with a field a Tendy drew (`View::Setting`), as Home's settings
    /// write it: `value` at the field's place inside the setting's value now, the person's choice
    /// else its default, and the rest as it was.
    ///
    /// # Panics
    ///
    /// When the field cannot write `value`, the setting holds no place at its path, or as `choose`
    /// does: the app never sends such a write, so a test or a draw that makes one has a bug.
    pub fn write(&self, field: &Setting, value: Value) {
        let Some((default, _)) = self.grounds.settings.get(&field.id) else { panic!("nothing declares the setting {}", field.id) };
        assert!(field.control.can_write(&value), "the field on {} at {:?} is a {:?}, which cannot write {value}", field.id, field.path, field.control);
        let now = lock(&self.grounds.state).chosen.get(&field.id).cloned().unwrap_or_else(|| default.clone());
        let Some(written) = Setting::write(now, &field.path, value) else { panic!("the setting {} holds no place {:?}", field.id, field.path) };
        self.choose(field.id.clone(), written);
    }

    pub fn record(&self) -> Record {
        lock(&self.grounds.state).record.clone()
    }

    /// Every later call runs as if `by` allowed it at the gate for `reason`, on the person's `words`
    /// when given; its tool reads the allow with `Cx::checked`. The garden has no gate, so until a
    /// test says, its calls run under none.
    pub fn allow(&self, reason: impl Into<String>, by: Hand, words: Option<Quoted>) {
        lock(&self.grounds.state).allowed = Some(Allowed { reason: reason.into(), by, words });
    }
}

/// The garden's scarves and the tools of its toolsets, as the registry would compile them.
impl ScarfBook for Garden {
    fn scarf(&self, s: &ScarfId) -> Option<&Scarf> {
        self.grounds.scarves.get(s)
    }

    fn scarves(&self) -> Vec<&ScarfId> {
        self.grounds.scarves.keys().collect()
    }

    fn input(&self, tool: &ToolId) -> Option<Schema> {
        self.grounds.tools.get(tool).map(|(_, found)| found.input())
    }
}

impl Bench for Garden {
    fn wear(&self, scarf: &ScarfId) -> Result<Cx, Refusal> {
        Garden::wear(self, scarf)
    }

    fn emit<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Vec<(RuleId, Outcome)>> {
        Garden::emit(self, cx, event).boxed()
    }
}

fn scarf_scope(scarf: &ScarfId) -> String {
    format!("scarf:{scarf}")
}

fn invalid(why: String) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why }
}

impl Grounds {
    fn mint<T: FromStr<Err = IdError>>(&self, kind: &str) -> T {
        id(&format!("{kind}-{}", self.minted.fetch_add(1, Ordering::Relaxed) + 1))
    }

    fn store(&self, scope: &str) -> Arc<MemStore> {
        lock(&self.state).stores.entry(scope.to_owned()).or_default().clone()
    }

    fn unknown_scarf(&self, scarf: &ScarfId) -> Refusal {
        let closest = closest(scarf.as_str(), self.scarves.keys().map(ScarfId::as_str));
        Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no scarf is called {scarf}") }
    }

    /// Keeps the brief as `to` reads it, and refuses it when it names a tool `to` does not pick.
    fn brief(&self, state: &mut State, to: &ScarfId, brief: &Brief) -> Result<(), Refusal> {
        state.record.briefs.push(Rendered { to: to.clone(), text: brief.text.clone() });
        let picks = self.scarves.get(to).map(|scarf| scarf.tools.as_slice()).unwrap_or_default();
        let foreign: Vec<String> = self.tools.keys().filter(|tool| brief.names(tool) && !picks.contains(tool)).map(|tool| format!("`{tool}`")).collect();
        match foreign.is_empty() {
            true => Ok(()),
            false => Err(invalid(format!("the brief names {}, which {to} does not pick", foreign.join(", ")))),
        }
    }

    fn hand_off_now(&self, cx: &Cx, garden: GardenId, to: RoleName, work: Work) -> Answer {
        let mut state = lock(&self.state);
        let Some((scarf, reached)) = state.roles.get(&garden).and_then(|bound| bound.get(&to)).cloned() else {
            return Answer::Queued(Condition { waits_for: format!("someone to hold the {to} role in {garden}"), on: Waits::Role });
        };
        if let Err(refusal) = self.brief(&mut state, &scarf, &work.brief) {
            return Answer::Refused(refusal);
        }
        let done = Done::new("handedTo", to.as_str()).with("reached", reached.as_str());
        if matches!(cx.caller().who, Hand::Tendy(_)) && garden == cx.caller().garden {
            state.handed.push((cx.caller().who.clone(), reached));
        }
        state.record.hand_offs.push(HandedOff { by: cx.caller().who.clone(), garden, to, work });
        Answer::Done(done)
    }

    /// Starts `scarf` on `brief`, in one hold of the garden's state, so a start made again under a
    /// key its starter started a session under finds that session, answers it and starts none.
    fn start_now(&self, cx: &Cx, garden: GardenId, scarf: &ScarfId, brief: Brief, once: Option<&str>) -> Answer {
        let by = &cx.caller().who;
        let mut state = lock(&self.state);
        if let Some(why) = &state.starts_refused {
            return refused(RefusalKind::Unreachable, why.clone());
        }
        if let Some(key) = once
            && let Some(first) = state.record.starts.iter().find(|start| &start.by == by && start.once.as_deref() == Some(key))
        {
            return match &first.scarf == scarf && first.brief == brief {
                true => Answer::Done(Done::new("started", first.session.as_str())),
                false => refused(
                    RefusalKind::Invalid,
                    format!("{key} already started {} wearing {}; another scarf or brief takes another key", first.session, first.scarf),
                ),
            };
        }
        let briefed = match self.scarves.contains_key(scarf) {
            true => self.brief(&mut state, scarf, &brief),
            false => Err(self.unknown_scarf(scarf)),
        };
        if let Err(refusal) = briefed {
            return Answer::Refused(refusal);
        }
        let session: SessionId = self.mint("session");
        let parent = match by {
            Hand::Session(starter) => Some(starter.clone()),
            _ => None,
        };
        self.roster.put(RosterEntry {
            id: session.clone(),
            callsign: format!("{session}-callsign"),
            scarf: scarf.clone(),
            garden,
            host: MachineId::parse(HOST).unwrap_or_else(|error| panic!("{error}")),
            worktree: None,
            state: WorkState::Idle,
            parent,
        });
        self.words.brief(&session, brief.clone());
        let done = Done::new("started", session.as_str());
        state.record.starts.push(Started { by: by.clone(), session, scarf: scarf.clone(), brief, once: once.map(str::to_owned) });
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
                    let closest = closest(tool.as_str(), self.tools.keys().map(ToolId::as_str));
                    refused(RefusalKind::Unknown { closest }, format!("no tool is called {tool}"))
                }
                (true, Some((set, found))) => {
                    let store = self.store(&format!("toolset:{set}"));
                    let allowed = lock(&self.state).allowed.clone();
                    let (run, _open) = match allowed {
                        Some(allowed) => cx.for_call(store, allowed),
                        None => cx.for_run(store),
                    };
                    run_tool(found.as_ref(), &run, input).await
                }
            }
        }
        .boxed()
    }

    fn hand_off<'a>(&'a self, cx: &'a Cx, garden: GardenId, to: RoleName, work: Work) -> BoxFuture<'a, Answer> {
        ready(self.hand_off_now(cx, garden, to, work)).boxed()
    }

    fn start<'a>(&'a self, cx: &'a Cx, scarf: &'a ScarfId, brief: Brief, once: Option<&'a str>) -> BoxFuture<'a, Answer> {
        ready(self.start_now(cx, cx.caller().starts_in(), scarf, brief, once)).boxed()
    }

    fn start_in<'a>(&'a self, cx: &'a Cx, garden: GardenId, scarf: &'a ScarfId, brief: Brief) -> BoxFuture<'a, Answer> {
        ready(self.start_now(cx, garden, scarf, brief, None)).boxed()
    }

    /// Ends a session the caller started, or one resting that a code Tendy caller handed work in its
    /// own garden, as D11 does; the roster then lists it no more.
    fn end<'a>(&'a self, cx: &'a Cx, session: &'a SessionId, why: String) -> BoxFuture<'a, Answer> {
        let mut state = lock(&self.state);
        let who = &cx.caller().who;
        let resting = self.roster.roster().get(session).is_some_and(|entry| entry.state == WorkState::Idle);
        let handed = resting && state.handed.contains(&(who.clone(), session.clone()));
        let started = handed || state.record.starts.iter().any(|start| &start.session == session && start.by == *who);
        let answer = match (started, self.roster.roster().get(session).is_some()) {
            (false, _) => refused(RefusalKind::Denied, format!("{session} is its starter's to end, or a code Tendy's that handed it work while it rests")),
            (true, false) => refused(RefusalKind::Gone, format!("{session} has ended already")),
            (true, true) => {
                self.roster.remove(session);
                state.record.ends.push((session.clone(), why));
                Answer::Done(Done::new("ended", session.as_str()))
            }
        };
        ready(answer).boxed()
    }

    fn ask<'a>(&'a self, cx: &'a Cx, ask: Ask) -> BoxFuture<'a, Answer> {
        let mut state = lock(&self.state);
        state.open_asks.insert(ask.id.clone(), cx.caller().who.clone());
        let on = Waits::Ask(ask.id.clone());
        state.record.asks.push(ask);
        ready(Answer::Queued(Condition { waits_for: "the person to answer".to_owned(), on })).boxed()
    }

    fn withdraw<'a>(&'a self, cx: &'a Cx, ask: &'a AskId, why: String) -> BoxFuture<'a, Answer> {
        let mut state = lock(&self.state);
        let answer = match state.open_asks.get(ask).cloned() {
            Some(raiser) if raiser == cx.caller().who => {
                state.open_asks.remove(ask);
                state.record.withdrawals.push((ask.clone(), why));
                Answer::Done(Done::new("withdrawn", ask.as_str()))
            }
            Some(_) => refused(RefusalKind::Denied, format!("{ask} is its raiser's to withdraw")),
            None if state.record.asks.iter().any(|raised| &raised.id == ask) => refused(RefusalKind::Gone, format!("{ask} is already answered or withdrawn")),
            None => {
                let closest = closest(ask.as_str(), state.open_asks.keys().map(AskId::as_str));
                refused(RefusalKind::Unknown { closest }, format!("no ask {ask} is open"))
            }
        };
        ready(answer).boxed()
    }

    /// As D27 closes: the raiser's own is a withdrawal; another session closes a session's ask.
    fn close<'a>(&'a self, cx: &'a Cx, ask: &'a AskId, why: String, answered_elsewhere: Option<String>) -> BoxFuture<'a, Answer> {
        let mut state = lock(&self.state);
        let another = matches!((state.open_asks.get(ask), &cx.caller().who), (Some(Hand::Session(raiser)), Hand::Session(caller)) if raiser != caller);
        if !another {
            drop(state);
            return self.withdraw(cx, ask, why);
        }
        state.open_asks.remove(ask);
        state.record.closes.push((ask.clone(), why, answered_elsewhere));
        ready(Answer::Done(Done::new("closed", ask.as_str()))).boxed()
    }

    /// Mail to a session the roster holds, in any garden; one that ended is refused `Gone`, and one
    /// it never held `Unknown`, naming the closest it holds.
    fn mail<'a>(&'a self, cx: &'a Cx, to: SessionId, body: String) -> BoxFuture<'a, Answer> {
        let answer = match self.roster.live(&to) {
            Ok(()) => {
                let done = Done::new("mailed", to.as_str());
                lock(&self.state).record.mails.push(Mailed { by: cx.caller().who.clone(), to, body });
                Answer::Done(done)
            }
            Err(refusal) => Answer::Refused(refusal),
        };
        ready(answer).boxed()
    }

    fn draw<'a>(&'a self, cx: &'a Cx, region: RegionId, view: View) -> BoxFuture<'a, Answer> {
        let done = Done::new("drawn", region.as_str());
        lock(&self.state).record.draws.push(Drawn { by: cx.caller().who.clone(), region, view });
        ready(Answer::Done(done)).boxed()
    }

    fn page<'a>(&'a self, cx: &'a Cx, region: RegionId, page: PageId, body: PageBody) -> BoxFuture<'a, Answer> {
        let done = Done::new("drawn", page.as_str()).with("region", region.as_str());
        lock(&self.state).record.pages.push((cx.caller().who.clone(), region, page, body));
        ready(Answer::Done(done)).boxed()
    }

    fn comment<'a>(&'a self, cx: &'a Cx, thread: ThreadId, reply: Option<String>) -> BoxFuture<'a, Answer> {
        let done = Done::new(if reply.is_some() { "replied" } else { "resolved" }, thread.as_str());
        lock(&self.state).record.comments.push((cx.caller().who.clone(), thread, reply));
        ready(Answer::Done(done)).boxed()
    }

    fn gardens<'a>(&'a self, cx: &'a Cx, call: GardensCall) -> BoxFuture<'a, Answer> {
        lock(&self.state).record.gardens.push((cx.caller().who.clone(), call));
        ready(Answer::Done(Done::new("said", Value::Null))).boxed()
    }

    fn library<'a>(&'a self, cx: &'a Cx, call: LibraryCall) -> BoxFuture<'a, Answer> {
        lock(&self.state).record.library.push((cx.caller().who.clone(), call));
        ready(Answer::Done(Done::new("library", Value::Null))).boxed()
    }

    fn memory<'a>(&'a self, cx: &'a Cx, call: MemoryCall) -> BoxFuture<'a, Answer> {
        let mut state = lock(&self.state);
        let done = match &call {
            MemoryCall::Ask { key, .. } => Done::new("admitted", !state.memory_full).with("key", key.as_str()).with("ahead", 0),
            MemoryCall::Settle { key } => Done::new("settled", key.as_str()),
            MemoryCall::Withdraw { key } => Done::new("withdrawn", key.as_str()),
            MemoryCall::Ahead { key } => Done::new("ahead", key.as_str()),
        };
        state.record.memory.push((cx.caller().who.clone(), call));
        ready(Answer::Done(done)).boxed()
    }

    fn session<'a>(&'a self, cx: &'a Cx, call: SessionCall) -> BoxFuture<'a, Answer> {
        lock(&self.state).record.sessions.push((cx.caller().who.clone(), call));
        ready(Answer::Done(Done::new("asked", Value::Null))).boxed()
    }

    fn monitor<'a>(&'a self, cx: &'a Cx, m: MonitorSpec) -> BoxFuture<'a, Answer> {
        let monitor: MonitorId = self.mint("monitor");
        let done = Done::new("monitor", monitor.as_str());
        let mut state = lock(&self.state);
        state.monitored.insert(monitor.clone(), cx.caller().who.clone());
        state.record.monitors.push((monitor, m));
        ready(Answer::Done(done)).boxed()
    }

    fn unmonitor<'a>(&'a self, cx: &'a Cx, monitor: &'a MonitorId) -> BoxFuture<'a, Answer> {
        let mut state = lock(&self.state);
        let who = &cx.caller().who;
        let answer = match state.monitored.get(monitor) == Some(who) {
            true => {
                state.monitored.remove(monitor);
                Answer::Done(Done::new("removed", monitor.as_str()))
            }
            false => {
                let own = state.monitored.iter().filter(|(_, by)| *by == who).map(|(id, _)| id.as_str());
                refused(RefusalKind::Unknown { closest: closest(monitor.as_str(), own) }, format!("no monitor of yours is called {monitor}"))
            }
        };
        ready(answer).boxed()
    }

    fn monitors(&self, cx: &Cx) -> Vec<(MonitorId, MonitorSpec)> {
        let state = lock(&self.state);
        state.record.monitors.iter().filter(|(monitor, _)| state.monitored.get(monitor) == Some(&cx.caller().who)).cloned().collect()
    }

    fn push<'a>(&'a self, cx: &'a Cx, p: Push) -> BoxFuture<'a, Answer> {
        let done = Done::new("pushed", p.to.as_str());
        lock(&self.state).record.pushes.push((cx.caller().who.clone(), p));
        ready(Answer::Done(done)).boxed()
    }

    /// Answers a commit the garden mints, where a repository answers the one it squashed into.
    fn squash<'a>(&'a self, cx: &'a Cx, base: Branch, message: String) -> BoxFuture<'a, Answer> {
        let done = Done::new("squashed", format!("{:040x}", self.minted.fetch_add(1, Ordering::Relaxed) + 1));
        lock(&self.state).record.squashes.push(Squashed { by: cx.caller().who.clone(), base, message });
        ready(Answer::Done(done)).boxed()
    }

    fn verdict<'a>(&'a self, cx: &'a Cx, check: &'a CheckId, s: Settle) -> BoxFuture<'a, Answer> {
        let scarf = &cx.caller().scarf;
        if !self.scarves.get(scarf).is_some_and(|worn| worn.tools.contains(&VERDICT_TOOL)) {
            return ready(refused(RefusalKind::Denied, format!("{scarf} settles no check: it does not pick {VERDICT_TOOL}"))).boxed();
        }
        let mut state = lock(&self.state);
        let answer = if state.waiting.remove(check) {
            state.record.verdicts.push((check.clone(), s.by(cx.caller().who.clone())));
            Answer::Done(Done::new("settled", check.as_str()))
        } else if state.record.verdicts.iter().any(|(settled, _)| settled == check) {
            refused(RefusalKind::Gone, format!("check {check} is already settled"))
        } else {
            let closest = closest(check.as_str(), state.waiting.iter().map(CheckId::as_str));
            refused(RefusalKind::Unknown { closest }, format!("no check {check} waits for a verdict"))
        };
        ready(answer).boxed()
    }

    fn step<'a>(&'a self, _cx: &'a Cx, _name: &'a str, work: BoxFuture<'a, ()>) -> BoxFuture<'a, ()> {
        work
    }

    fn setting(&self, _cx: &Cx, id: &SettingId) -> Option<SettingValue> {
        let (default, _) = self.settings.get(id)?;
        Some(SettingValue { chosen: lock(&self.state).chosen.get(id).cloned(), default: default.clone() })
    }

    fn setting_in(&self, garden: &GardenId, id: &SettingId) -> Option<SettingValue> {
        let (default, _) = self.settings.get(id)?;
        let state = lock(&self.state);
        let chosen = state.chosen_in.get(&(garden.clone(), id.clone())).or_else(|| state.chosen.get(id)).cloned();
        Some(SettingValue { chosen, default: default.clone() })
    }

    /// A session's own garden sits in this one, so its helpers work here.
    fn worked_in(&self, garden: &GardenId) -> GardenId {
        match garden.session() {
            Some(_) => self.id.clone(),
            None => garden.clone(),
        }
    }

    fn code_only(&self, scarf: &ScarfId) -> bool {
        self.scarves.get(scarf).is_some_and(|worn| worn.code_only)
    }

    fn roster(&self) -> Arc<Roster> {
        self.roster.roster()
    }

    fn told<'a>(&'a self, session: &'a SessionId) -> BoxFuture<'a, Result<Told, Refusal>> {
        self.words.told(session)
    }

    fn checkout<'a>(&'a self, session: &'a SessionId) -> BoxFuture<'a, Result<Checkout, Refusal>> {
        let read = lock(&self.state).checkouts.get(session).cloned();
        ready(read.ok_or_else(|| Refusal { kind: RefusalKind::Invalid, why: format!("{session} holds no worktree") })).boxed()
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

    fn update(&self, key: &str, f: &mut dyn FnMut(&mut Option<Value>)) -> Result<(), StoreFault> {
        let mut values = lock(&self.values);
        let mut slot = values.get(key).cloned();
        f(&mut slot);
        match slot {
            Some(value) => values.insert(key.to_owned(), value),
            None => values.remove(key),
        };
        Ok(())
    }
}
