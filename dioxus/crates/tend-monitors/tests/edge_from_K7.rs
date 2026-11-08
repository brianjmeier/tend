#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K7's edge D11 -> D23: what monitors read from D11 through C5's `SessionLookup`. D11 publishes a
//! new roster on every spawn, state change and end; its `end` frees only what the record holds
//! (worktree, group, pane, fills, files), so a monitor's owner leaving the roster is D23's to act on.
//! Sessions come from C5's `FakeLookup` (D11's stand-in), wakes go through the real D26 into the real
//! D5 driven by `FakeProgram`, on a manual clock.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use serde_json::{Value, json};
use tend_mail::Mail;
use tend_monitors::Monitors;
use tend_programs::{
    BoxFuture, Capabilities, Credential, FakeProgram, Guidance, LaunchPlan, LaunchRefusal, McpServer, Program, ProgramName, Route, Running, SessionId,
};
use tend_sdk::testing::{FakeLookup, FakeMcpTools, FakeRoster};
use tend_sdk::world::{FakeWorld, MachineId};
use tend_sdk::{McpTools, MonitorSpec, Repeat, RosterEntry, SessionLookup, Then, ToolId, ToolListing, When};
use tend_turns::{Conversations, Launcher, Turns};
use tend_wire::next::{Answer, Done, GardenId, Refusal, RefusalKind, ScarfId, WorkState};
use tokio::sync::watch;

/// A state writer of its own for each daemon that shares this world and keeps nothing across one.
async fn writer(w: &tend_sdk::World) -> Arc<tend_state::Writer> {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let dir = format!("/state-{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    Arc::new(tend_state::Writer::open(std::path::Path::new(&dir), w).await.unwrap().0)
}

const EVERY: Duration = Duration::from_secs(60);

fn id(text: &str) -> SessionId {
    SessionId::parse(text).unwrap()
}

async fn settle() {
    for _ in 0..1000 {
        tokio::task::yield_now().await;
    }
}

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async { Err(LaunchRefusal::Missing("no switch on this edge".to_owned())) }.boxed()
    }
}

fn plan() -> LaunchPlan {
    let route = Route { program: ProgramName::parse("claude-code").unwrap(), credential: Credential::Own, model: None, effort: None };
    LaunchPlan {
        declared: Default::default(),
        cwd: "/work".into(),
        folder: "/tend/conversations/session".into(),
        guidance: Guidance::tend(),
        skills: Vec::new(),
        route,
        mcp: McpServer { command: "/bundle/tend-helper".into(), args: vec!["mcp".to_owned()], env: BTreeMap::new() },
        hook: None,
        resume: None,
    }
}

fn entry(s: &str, parent: Option<&SessionId>, state: WorkState) -> RosterEntry {
    RosterEntry {
        id: id(s),
        callsign: format!("{}-wren", s.trim_start_matches("s-")),
        scarf: ScarfId::parse("builder").unwrap(),
        garden: GardenId::parse("home").unwrap(),
        host: MachineId::parse("home").unwrap(),
        worktree: None,
        state,
        parent: parent.cloned(),
    }
}

struct Daemon {
    fake: FakeWorld,
    program: FakeProgram,
    roster: FakeRoster,
    conversations: Conversations,
    turns: Mutex<Vec<Turns>>,
    monitors: Monitors,
}

/// The checks' tools while D11 ends the caller: the gate is still deciding a first check (up to
/// 45 s) when the session is ended, so the roster loses it before the check answers.
struct EndsTheCallerMidCheck(FakeRoster);

impl McpTools for EndsTheCallerMidCheck {
    fn list(&self, _caller: &SessionId) -> ToolListing {
        ToolListing::default()
    }

    fn call(&self, caller: &SessionId, _tool: &ToolId, _input: Value) -> BoxFuture<'_, Answer> {
        if self.0.roster().get(caller).is_some() {
            self.0.remove(caller);
        }
        async {
            settle().await;
            Answer::Done(Done::new("head", json!({ "sha": "abc" })))
        }
        .boxed()
    }

    fn check(&self, caller: &SessionId, _repeat: &Repeat, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        self.call(caller, tool, input)
    }
}

impl Daemon {
    async fn new() -> Daemon {
        Daemon::with_tools(|_| Arc::new(FakeMcpTools::new(ToolListing::default()))).await
    }

    async fn with_tools(tools: impl FnOnce(FakeRoster) -> Arc<dyn McpTools>) -> Daemon {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let roster = FakeRoster::new(Vec::new());
        let tools = tools(roster.clone());
        let conversations = Conversations::new(world.clone(), "/data/conversations", Arc::new(NoSwitch));
        let sessions: Arc<dyn SessionLookup> = Arc::new(FakeLookup::new(roster.clone()));
        let mail = Arc::new(Mail::new(sessions.clone(), conversations.clone(), watch::channel(BTreeMap::new()).1, writer(&world).await, world.clone()));
        let monitors = Monitors::new(sessions, tools, mail, writer(&world).await, watch::channel(true).1, world.clone());
        let program = FakeProgram::new(ProgramName::parse("claude-code").unwrap(), Capabilities::default(), world);
        Daemon { fake, program, roster, conversations, turns: Mutex::default(), monitors }
    }

    /// D11's spawn: the session is on the roster, under `parent` when a session started it, its
    /// program running and resting.
    async fn spawn(&self, s: &str, parent: Option<&SessionId>) -> SessionId {
        self.roster.put(entry(s, parent, WorkState::Idle));
        let running = self.program.launch(plan()).await.unwrap();
        let turns = self.conversations.start(id(s), running).await;
        self.turns.lock().unwrap().push(turns);
        settle().await;
        id(s)
    }

    /// D11's `end`: the roster lists the session no more and `ended` answers true for it.
    async fn end(&self, s: &SessionId) {
        self.roster.remove(s);
        settle().await;
    }

    fn handed(&self, words: &str) -> usize {
        self.program.deliveries().iter().filter(|d| d.text.contains(words)).count()
    }

    async fn pass(&self, by: Duration) {
        self.fake.clock.advance(by);
        settle().await;
    }
}

fn every(to: &SessionId, body: &str) -> MonitorSpec {
    MonitorSpec { when: When::Every(EVERY), then: Then::Wake { to: to.clone(), body: body.to_owned() } }
}

fn kind<T: std::fmt::Debug>(added: &Result<T, Refusal>) -> Option<&RefusalKind> {
    added.as_ref().err().map(|refusal| &refusal.kind)
}

#[tokio::test]
async fn a_session_d11_ends_takes_its_monitors_with_it_and_they_never_fire_again() {
    let d = Daemon::new().await;
    let owner = d.spawn("s-owner", None).await;
    let woken = d.spawn("s-woken", None).await;
    d.monitors.add(&owner, every(&woken, "owner-tick")).await.unwrap();
    d.pass(EVERY).await;
    assert_eq!(d.handed("owner-tick"), 1);

    d.end(&owner).await;
    d.pass(EVERY * 3).await;

    assert!(d.monitors.list(&owner).is_empty());
    assert_eq!(d.handed("owner-tick"), 1);
}

#[tokio::test]
async fn roster_changes_that_keep_the_owner_listed_leave_its_monitors_running() {
    let d = Daemon::new().await;
    let owner = d.spawn("s-owner", None).await;
    let other = d.spawn("s-other", None).await;
    d.monitors.add(&owner, every(&owner, "still-here")).await.unwrap();

    d.roster.put(entry("s-owner", None, WorkState::Working { verb: "thinking".to_owned() }));
    d.spawn("s-newer", None).await;
    d.end(&other).await;
    d.roster.put(entry("s-owner", None, WorkState::Idle));
    settle().await;
    d.pass(EVERY).await;

    assert_eq!(d.monitors.list(&owner).len(), 1);
    assert_eq!(d.handed("still-here"), 1);
}

#[tokio::test]
async fn a_session_d11_has_already_ended_is_refused_gone_when_it_adds_a_monitor_and_holds_none() {
    let d = Daemon::new().await;
    let owner = d.spawn("s-owner", None).await;
    d.end(&owner).await;

    let added = d.monitors.add(&owner, every(&owner, "too-late")).await;
    d.pass(EVERY * 2).await;

    assert_eq!(kind(&added), Some(&RefusalKind::Gone));
    assert!(d.monitors.list(&owner).is_empty());
    assert_eq!(d.handed("too-late"), 0);
}

#[tokio::test]
async fn a_wake_for_a_session_d11_has_ended_is_refused_gone_and_one_it_never_held_unknown_naming_the_closest() {
    let d = Daemon::new().await;
    let owner = d.spawn("s-owner", None).await;
    let woken = d.spawn("s-woken", None).await;
    d.end(&woken).await;

    let ended = d.monitors.add(&owner, every(&woken, "wake")).await;
    let never = d.monitors.add(&owner, every(&id("s-ownex"), "wake")).await;

    assert_eq!(kind(&ended), Some(&RefusalKind::Gone));
    match kind(&never) {
        Some(RefusalKind::Unknown { closest }) => assert!(closest.contains(&owner.as_str().to_owned()), "{closest:?}"),
        other => panic!("expected Unknown, got {other:?}"),
    }
    assert!(d.monitors.list(&owner).is_empty());
}

#[tokio::test]
async fn a_wake_whose_session_d11_ends_after_the_add_ends_the_monitor() {
    let d = Daemon::new().await;
    let owner = d.spawn("s-owner", None).await;
    let woken = d.spawn("s-woken", None).await;
    d.monitors.add(&owner, every(&woken, "for-woken")).await.unwrap();

    d.end(&woken).await;
    d.pass(EVERY).await;
    d.pass(EVERY * 2).await;

    assert!(d.monitors.list(&owner).is_empty());
    assert_eq!(d.handed("for-woken"), 0);
}

#[tokio::test]
async fn a_delegated_child_adds_a_monitor_that_wakes_the_session_that_started_it() {
    let d = Daemon::new().await;
    let parent = d.spawn("s-parent", None).await;
    let child = d.spawn("s-child", Some(&parent)).await;

    d.monitors.add(&child, every(&parent, "child-says-look")).await.unwrap();
    d.pass(EVERY).await;

    assert_eq!(d.monitors.list(&child).len(), 1);
    assert!(d.monitors.list(&parent).is_empty());
    assert_eq!(d.handed("child-says-look"), 1);
}

#[tokio::test]
async fn a_session_d11_ends_while_its_first_check_is_still_running_is_refused_gone_and_holds_no_monitor() {
    let d = Daemon::with_tools(|roster| Arc::new(EndsTheCallerMidCheck(roster))).await;
    let owner = d.spawn("s-owner", None).await;
    let woken = d.spawn("s-woken", None).await;
    let spec = MonitorSpec {
        when: When::Check { every: EVERY, tool: ToolId::parse("tracker.head").unwrap(), input: json!({}) },
        then: Then::Wake { to: woken, body: "from-a-gone-owner".to_owned() },
    };

    let added = d.monitors.add(&owner, spec).await;
    settle().await;
    d.pass(EVERY * 3).await;

    let listed = d.monitors.list(&owner);
    assert!(listed.is_empty(), "added {added:?}, still listed for an owner D11 ended: {listed:?}");
    assert_eq!(kind(&added), Some(&RefusalKind::Gone));
}
