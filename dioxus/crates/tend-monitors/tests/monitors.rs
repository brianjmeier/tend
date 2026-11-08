#![allow(clippy::unwrap_used, clippy::expect_used)]
//! Monitors on a manual clock, their checks answered by C5's `FakeMcpTools`, their wakes delivered
//! by the real D26 into the real D5 driven by `FakeProgram`, sessions from C5's `FakeLookup`.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use serde_json::json;
use tend_mail::Mail;
use tend_monitors::Monitors;
use tend_programs::{
    BoxFuture, Capabilities, Credential, FakeProgram, Guidance, LaunchPlan, LaunchRefusal, McpServer, Program, ProgramName, Route, Running, SessionId,
};
use tend_sdk::testing::{FakeLookup, FakeMcpTools, FakeRoster};
use tend_sdk::world::{Clock, FakeWorld};
use tend_sdk::{CallHash, MonitorSpec, Repeat, RosterEntry, SessionLookup, Then, ToolId, ToolListing, When};
use tend_turns::{Conversations, Launcher, Turns};
use tend_wire::next::{Answer, Condition, Done, GardenId, Hand, Refusal, RefusalKind, ScarfId, Waits, WorkState};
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

fn tool(text: &str) -> ToolId {
    ToolId::parse(text).unwrap()
}

async fn settle() {
    for _ in 0..1000 {
        tokio::task::yield_now().await;
    }
}

struct NoSwitch;

impl Launcher for NoSwitch {
    fn launch(&self, _s: &SessionId, _to: Route) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        async { Err(LaunchRefusal::Missing("no switch in these tests".to_owned())) }.boxed()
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

/// One daemon: its clock, its sessions' programs, the roster, the tools checks call, and monitors.
struct Daemon {
    fake: FakeWorld,
    program: FakeProgram,
    roster: FakeRoster,
    conversations: Conversations,
    turns: Mutex<BTreeMap<SessionId, Turns>>,
    tools: Arc<FakeMcpTools>,
    automations: watch::Sender<bool>,
    monitors: Monitors,
    state: Arc<tend_state::Writer>,
    sessions: Arc<dyn SessionLookup>,
    mail: Arc<Mail>,
}

impl Daemon {
    async fn new() -> Daemon {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let roster = FakeRoster::new(Vec::new());
        let conversations = Conversations::new(world.clone(), "/data/conversations", Arc::new(NoSwitch));
        let sessions: Arc<dyn SessionLookup> = Arc::new(FakeLookup::new(roster.clone()));
        let mail = Arc::new(Mail::new(sessions.clone(), conversations.clone(), watch::channel(BTreeMap::new()).1, writer(&world).await, world.clone()));
        let tools = Arc::new(FakeMcpTools::new(ToolListing::default()));
        let (automations, on) = watch::channel(true);
        let state = writer(&world).await;
        let monitors = Monitors::new(sessions.clone(), tools.clone(), mail.clone(), state.clone(), on, world.clone());
        let program = FakeProgram::new(ProgramName::parse("claude-code").unwrap(), Capabilities::default(), world);
        Daemon { fake, program, roster, conversations, turns: Mutex::default(), tools, automations, monitors, state, sessions, mail }
    }

    /// A session wearing `scarf` in `garden`, its program running and resting.
    async fn session(&self, s: &str, scarf: &str, garden: &str) -> SessionId {
        self.roster.put(RosterEntry {
            id: id(s),
            callsign: format!("{s}-sign"),
            scarf: ScarfId::parse(scarf).unwrap(),
            garden: GardenId::parse(garden).unwrap(),
            host: tend_sdk::world::MachineId::parse("home").unwrap(),
            worktree: None,
            state: WorkState::Idle,
            parent: None,
        });
        let running = self.program.launch(plan()).await.unwrap();
        let turns = self.conversations.start(id(s), running).await;
        self.turns.lock().unwrap().insert(id(s), turns);
        settle().await;
        id(s)
    }

    /// How many times a program was handed words that say `words`.
    fn handed(&self, words: &str) -> usize {
        self.program.deliveries().iter().filter(|d| d.text.contains(words)).count()
    }

    fn reads(&self, s: &str, value: serde_json::Value) {
        self.tools.answer(tool(s), Answer::Done(Done::new("head", value)));
    }

    fn refuses(&self, s: &str, why: &str) {
        self.tools.answer(tool(s), Answer::Refused(Refusal { kind: RefusalKind::Denied, why: why.to_owned() }));
    }

    /// The next daemon's monitors over the state this one kept, this one's gone, none run yet.
    fn next_daemon(&mut self) {
        let on = self.automations.subscribe();
        self.monitors = Monitors::new(self.sessions.clone(), self.tools.clone(), self.mail.clone(), self.state.clone(), on, self.fake.world.clone());
    }

    async fn pass(&self, by: Duration) {
        self.fake.clock.advance(by);
        settle().await;
    }
}

fn wake(to: &SessionId, body: &str) -> Then {
    Then::Wake { to: to.clone(), body: body.to_owned() }
}

fn check(t: &str, to: &SessionId, body: &str) -> MonitorSpec {
    MonitorSpec { when: When::Check { every: EVERY, tool: tool(t), input: json!({ "item": 7 }) }, then: wake(to, body) }
}

fn kind(refusal: &Result<impl std::fmt::Debug, Refusal>) -> Option<&RefusalKind> {
    refusal.as_ref().err().map(|refusal| &refusal.kind)
}

// traces: D23 test "Every Tendy, whatever scarf it wears or garden node it stands in, can add, list and remove monitors"
// traces: D23 not "monitors only for Workers"
#[tokio::test]
async fn every_tendy_whatever_scarf_it_wears_or_garden_it_stands_in_adds_lists_and_removes_its_monitors() {
    let d = Daemon::new().await;
    let tendies =
        [d.session("s-builder", "builder", "home").await, d.session("s-reader", "reader", "refunds").await, d.session("s-larder", "larder", "upkeep").await];

    for tendy in &tendies {
        let spec = MonitorSpec { when: When::Every(EVERY), then: wake(tendy, "look again") };
        let monitor = d.monitors.add(tendy, spec.clone()).await.unwrap();

        assert_eq!(d.monitors.list(tendy), vec![(monitor.clone(), spec)], "{tendy} lists its own monitor");
        d.monitors.remove(&Hand::Session(tendy.clone()), &monitor).await.unwrap();
        assert_eq!(d.monitors.list(tendy), Vec::new(), "{tendy}'s removed monitor is gone");
    }
}

#[tokio::test]
async fn a_tendy_lists_only_its_own_monitors() {
    let d = Daemon::new().await;
    let one = d.session("s-one", "builder", "home").await;
    let other = d.session("s-other", "builder", "home").await;

    d.monitors.add(&one, MonitorSpec { when: When::Every(EVERY), then: wake(&one, "mine") }).await.unwrap();

    assert_eq!(d.monitors.list(&other), Vec::new());
}

// traces: D23 keep "A check monitor's action may wake another Tendy"
#[tokio::test]
async fn a_check_monitor_wakes_another_tendy_through_mail_when_its_answer_changes() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    let other = d.session("s-other", "reader", "home").await;
    d.reads("tracker.head", json!("abc"));

    d.monitors.add(&owner, check("tracker.head", &other, "the item moved; read it over")).await.unwrap();
    d.pass(EVERY).await;
    assert_eq!(d.handed("the item moved; read it over"), 0, "the same answer wakes no one");

    d.reads("tracker.head", json!("def"));
    d.pass(EVERY).await;
    assert_eq!(d.handed("the item moved; read it over"), 1, "a changed answer wakes the other Tendy once");
    let rows = d.turns.lock().unwrap()[&other].page(tend_turns::Cursor::Recent).rows;
    assert!(format!("{rows:?}").contains("s-owner-sign"), "the wake is mail from the owner: {rows:?}");

    d.pass(EVERY).await;
    assert_eq!(d.handed("the item moved; read it over"), 1, "an answer that stays changed wakes no one again");

    d.reads("tracker.head", json!("ghi"));
    d.pass(EVERY).await;
    assert_eq!(d.handed("the item moved; read it over"), 2, "each change wakes it again");
}

// traces: D23 keep "A firing's mail opens with one line naming the monitor and why it fired"
#[tokio::test]
async fn a_firings_mail_opens_with_one_line_naming_the_monitor_and_why_it_fired() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    d.reads("tracker.head", json!("abc"));
    let checked = d.monitors.add(&owner, check("tracker.head", &owner, "read it over")).await.unwrap();
    d.reads("tracker.head", json!("def"));
    d.pass(EVERY).await;
    assert_eq!(d.handed(&format!("Monitor {checked} fired: the answer of tracker.head changed.\n\nread it over")), 1);

    let at = d.fake.clock.wall().checked_add(Duration::from_secs(60)).unwrap();
    let timed = d.monitors.add(&owner, MonitorSpec { when: When::At(at), then: wake(&owner, "the minute is up") }).await.unwrap();
    d.pass(Duration::from_secs(60)).await;
    assert_eq!(d.handed(&format!("Monitor {timed} fired: its moment came.\n\nthe minute is up")), 1);
}

// traces: D23 keep "`to` is checked at add against whom the owner may mail"
#[tokio::test]
async fn a_wake_for_a_session_the_owner_cannot_mail_is_refused_when_the_monitor_is_added() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    let ended = d.session("s-ended", "builder", "home").await;
    d.roster.remove(&ended);
    d.reads("tracker.head", json!("abc"));

    let unknown = d.monitors.add(&owner, check("tracker.head", &id("s-ownr"), "wake")).await;
    let gone = d.monitors.add(&owner, check("tracker.head", &ended, "wake")).await;

    let Some(RefusalKind::Unknown { closest }) = kind(&unknown) else { panic!("{unknown:?}") };
    assert_eq!(closest.first().map(String::as_str), Some("s-owner"));
    assert_eq!(kind(&gone), Some(&RefusalKind::Gone), "{gone:?}");
    assert_eq!(d.monitors.list(&owner), Vec::new(), "a refused monitor is never kept");
}

// traces: D23 not "KI-E: an absent previous value"
#[tokio::test]
async fn the_first_check_runs_when_the_monitor_is_added_with_no_answer_before_it_and_wakes_no_one() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    d.reads("tracker.head", json!("abc"));

    d.monitors.add(&owner, check("tracker.head", &owner, "it moved")).await.unwrap();

    assert_eq!(d.tools.called().len(), 1, "the first check ran when the monitor was added, before any period passed");
    assert_eq!(d.handed("it moved"), 0, "with no answer before it, the first answer is no change");
}

#[tokio::test]
async fn a_check_refused_when_it_is_added_refuses_the_monitor_to_its_author_with_the_reason() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    d.refuses("tracker.head", "tracker.head is not a tool this session may call");

    let added = d.monitors.add(&owner, check("tracker.head", &owner, "it moved")).await;

    let refusal = added.unwrap_err();
    assert_eq!(refusal.kind, RefusalKind::Denied);
    assert!(refusal.why.contains("tracker.head is not a tool this session may call"), "{refusal:?}");
    assert_eq!(d.monitors.list(&owner), Vec::new());
}

#[tokio::test]
async fn checks_run_as_their_owner() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    d.reads("tracker.head", json!("abc"));

    d.monitors.add(&owner, check("tracker.head", &owner, "it moved")).await.unwrap();
    d.pass(EVERY).await;

    let called = d.tools.called();
    assert_eq!(called.len(), 2);
    assert!(called.iter().all(|call| call.caller == owner && call.tool == tool("tracker.head") && call.input == json!({ "item": 7 })), "{called:?}");
}

// traces: D23 keep "only a repeat check is made as the monitor's; the first is its author's call"
#[tokio::test]
async fn a_checks_repeats_are_made_as_the_monitors_and_its_first_as_its_authors() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    d.reads("tracker.head", json!("abc"));

    let monitor = d.monitors.add(&owner, check("tracker.head", &owner, "it moved")).await.unwrap();
    d.pass(EVERY).await;
    d.pass(EVERY).await;

    assert_eq!(d.tools.called().len(), 3);
    let allowed = CallHash::of(&tool("tracker.head"), &json!({ "item": 7 }));
    let repeat = Repeat { monitor, allowed };
    assert_eq!(
        d.tools.repeated(),
        vec![repeat.clone(), repeat],
        "the two repeats, not the first check, were the monitor's, each naming the call its first check passed"
    );
}

// traces: D23 keep "a monitor whose first check the gate has not allowed is never added"
#[tokio::test]
async fn a_check_the_gate_is_still_deciding_when_it_is_added_refuses_the_monitor_and_it_never_runs() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    let deciding = Condition { waits_for: "the checker has not answered yet".to_owned(), on: Waits::Gate };
    d.tools.answer(tool("tracker.head"), Answer::Queued(deciding));

    let added = d.monitors.add(&owner, check("tracker.head", &owner, "it moved")).await;
    d.pass(EVERY).await;
    d.pass(EVERY).await;

    let refusal = added.unwrap_err();
    assert!(refusal.why.contains("the checker has not answered yet"), "{refusal:?}");
    assert_eq!(d.monitors.list(&owner), Vec::new());
    assert_eq!(d.tools.called().len(), 1, "a monitor the gate never allowed ran its check again");
    assert!(d.tools.repeated().is_empty());
}

#[tokio::test]
async fn a_check_refused_later_tells_its_owner_once_until_it_answers_again() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    let other = d.session("s-other", "builder", "home").await;
    d.reads("tracker.head", json!("abc"));
    d.monitors.add(&owner, check("tracker.head", &other, "it moved")).await.unwrap();

    d.refuses("tracker.head", "the tracker is signed out");
    d.pass(EVERY).await;
    d.pass(EVERY).await;
    assert_eq!(d.handed("the tracker is signed out"), 1, "the owner hears of a refused check once");
    assert_eq!(d.handed("it moved"), 0, "a refusal is not a changed answer");

    d.reads("tracker.head", json!("abc"));
    d.pass(EVERY).await;
    d.refuses("tracker.head", "the tracker is signed out");
    d.pass(EVERY).await;
    assert_eq!(d.handed("the tracker is signed out"), 2, "once it answered again, a new refusal is told again");
    assert_eq!(d.handed("it moved"), 0);
}

#[tokio::test]
async fn a_monitor_at_a_moment_wakes_once_then_is_gone() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    let at = d.fake.clock.wall().checked_add(Duration::from_secs(3600)).unwrap();

    d.monitors.add(&owner, MonitorSpec { when: When::At(at), then: wake(&owner, "the hour is up") }).await.unwrap();
    d.pass(Duration::from_secs(3599)).await;
    assert_eq!(d.handed("the hour is up"), 0);

    d.pass(Duration::from_secs(1)).await;
    assert_eq!(d.handed("the hour is up"), 1);
    assert_eq!(d.monitors.list(&owner), Vec::new(), "a monitor at a moment ends once it fired");
    d.pass(Duration::from_secs(3600 * 24)).await;
    assert_eq!(d.handed("the hour is up"), 1);
}

// traces: D23 keep "While automations are off, a monitor's wake waits"
#[tokio::test]
async fn a_wake_while_automations_are_off_waits_and_goes_once_when_they_are_on() {
    let d = Daemon::new().await;
    d.automations.send_replace(false);
    let owner = d.session("s-owner", "builder", "home").await;
    let at = d.fake.clock.wall().checked_add(Duration::from_secs(60)).unwrap();

    d.monitors.add(&owner, MonitorSpec { when: When::At(at), then: wake(&owner, "the hour is up") }).await.unwrap();
    d.pass(Duration::from_secs(3600)).await;
    assert_eq!(d.handed("the hour is up"), 0, "nothing wakes while automations are off");

    d.automations.send_replace(true);
    settle().await;
    assert_eq!(d.handed("the hour is up"), 1, "the held wake goes once they are on");
}

#[tokio::test]
async fn a_schedule_held_while_automations_are_off_wakes_once_when_they_are_on_then_each_period() {
    let d = Daemon::new().await;
    d.automations.send_replace(false);
    let owner = d.session("s-owner", "builder", "home").await;

    d.monitors.add(&owner, MonitorSpec { when: When::Every(EVERY), then: wake(&owner, "time to look") }).await.unwrap();
    for _ in 0..5 {
        d.pass(EVERY).await;
    }
    assert_eq!(d.handed("time to look"), 0);

    d.automations.send_replace(true);
    settle().await;
    assert_eq!(d.handed("time to look"), 1, "the periods that went by are one wake, not five");
    d.pass(EVERY).await;
    assert_eq!(d.handed("time to look"), 2);
}

#[tokio::test]
async fn a_monitor_on_a_schedule_wakes_each_period() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;

    d.monitors.add(&owner, MonitorSpec { when: When::Every(EVERY), then: wake(&owner, "time to look") }).await.unwrap();
    for _ in 0..3 {
        d.pass(EVERY).await;
    }

    assert_eq!(d.handed("time to look"), 3);
}

// traces: D23 keep "A Tendy holds at most five monitors"
#[tokio::test]
async fn a_tendy_holds_at_most_five_monitors_and_may_add_again_once_it_removes_one() {
    let d = Daemon::new().await;
    let owner = d.session("owner", "builder", "billing").await;
    let every = |n: u64| MonitorSpec { when: When::Every(EVERY), then: Then::Wake { to: owner.clone(), body: format!("wake {n}") } };
    let mut added = Vec::new();
    for n in 0..5 {
        added.push(d.monitors.add(&owner, every(n)).await.unwrap());
    }

    let sixth = d.monitors.add(&owner, every(5)).await;
    d.monitors.remove(&Hand::Session(owner.clone()), &added[0]).await.unwrap();
    let again = d.monitors.add(&owner, every(6)).await;

    assert!(matches!(&sixth, Err(Refusal { kind: RefusalKind::Invalid, why }) if why.contains('5')), "a sixth monitor: {sixth:?}");
    assert!(again.is_ok(), "a monitor removed still counts: {again:?}");
}

#[tokio::test]
async fn a_schedule_of_no_time_is_refused() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;

    let added = d.monitors.add(&owner, MonitorSpec { when: When::Every(Duration::ZERO), then: wake(&owner, "now") }).await;

    assert_eq!(kind(&added), Some(&RefusalKind::Invalid), "{added:?}");
}

#[tokio::test]
async fn a_removed_monitor_never_fires() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    let monitor = d.monitors.add(&owner, MonitorSpec { when: When::Every(EVERY), then: wake(&owner, "time to look") }).await.unwrap();

    d.monitors.remove(&Hand::Session(owner.clone()), &monitor).await.unwrap();
    d.pass(EVERY * 3).await;

    assert_eq!(d.handed("time to look"), 0);
}

#[tokio::test]
async fn a_monitor_whose_owner_ends_ends_with_it() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    let other = d.session("s-other", "builder", "home").await;
    d.monitors.add(&owner, MonitorSpec { when: When::Every(EVERY), then: wake(&other, "time to look") }).await.unwrap();

    d.roster.remove(&owner);
    settle().await;
    d.pass(EVERY * 3).await;

    assert_eq!(d.monitors.list(&owner), Vec::new());
    assert_eq!(d.handed("time to look"), 0);
}

#[tokio::test]
async fn a_monitor_from_a_session_the_roster_does_not_list_is_refused() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;

    let added = d.monitors.add(&id("s-nobody"), MonitorSpec { when: When::Every(EVERY), then: wake(&owner, "time to look") }).await;

    assert!(matches!(kind(&added), Some(RefusalKind::Unknown { .. })), "{added:?}");
}

#[tokio::test]
async fn a_wake_whose_tendy_has_since_ended_tells_the_owner_and_ends_the_monitor() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    let other = d.session("s-other", "builder", "home").await;
    d.monitors.add(&owner, MonitorSpec { when: When::Every(EVERY), then: wake(&other, "time to look") }).await.unwrap();

    d.roster.remove(&other);
    d.pass(EVERY).await;
    d.pass(EVERY * 3).await;

    assert_eq!(d.handed("could not wake s-other"), 1, "the owner hears once why its monitor woke no one");
    assert_eq!(d.monitors.list(&owner), Vec::new(), "a monitor that can wake no one ends");
}

// traces: D23 keep "A monitor is removed only by the session that owns it or by the person"
#[tokio::test]
async fn a_monitor_is_removed_only_by_its_owner_or_the_person_and_anyone_else_is_told_whose_it_is() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    let other = d.session("s-other", "builder", "home").await;
    let spec = MonitorSpec { when: When::Every(EVERY), then: wake(&owner, "look again") };
    let first = d.monitors.add(&owner, spec.clone()).await.unwrap();
    let second = d.monitors.add(&owner, spec).await.unwrap();

    let by_other = d.monitors.remove(&Hand::Session(other), &first).await;
    let by_tend = d.monitors.remove(&Hand::Tend, &first).await;
    let still = d.monitors.list(&owner).len();
    let by_owner = d.monitors.remove(&Hand::Session(owner.clone()), &first).await;
    let by_person = d.monitors.remove(&Hand::Person, &second).await;

    for refused in [&by_other, &by_tend] {
        assert!(matches!(refused, Err(refusal) if refusal.kind == RefusalKind::Denied && refusal.why.contains(owner.as_str())), "{refused:?}");
    }
    assert_eq!(still, 2, "a refused removal ended the monitor");
    assert_eq!((by_owner, by_person), (Ok(()), Ok(())));
    assert_eq!(d.monitors.list(&owner), Vec::new());
}

// traces: D23 keep "Each monitor is kept with when it was added and its check's last answer"
#[tokio::test]
async fn a_schedule_runs_on_after_a_restart_on_the_moments_it_was_added_with() {
    let mut d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    let every = MonitorSpec { when: When::Every(EVERY), then: wake(&owner, "time to look") };
    let monitor = d.monitors.add(&owner, every.clone()).await.unwrap();
    d.pass(EVERY / 2).await;

    d.next_daemon();
    d.pass(EVERY / 4).await;
    assert_eq!(d.handed("time to look"), 0, "no daemon ran it, so nothing is due until it is revived");
    assert_eq!(d.monitors.revive().await, 1);

    assert_eq!(d.monitors.list(&owner), vec![(monitor, every)]);
    d.pass(EVERY / 4).await;
    assert_eq!(d.handed("time to look"), 1, "it fired off the moments it was added with");
    d.pass(EVERY).await;
    assert_eq!(d.handed("time to look"), 2);
}

// traces: D23 keep "Each monitor is kept with when it was added and its check's last answer"
#[tokio::test]
async fn a_check_compares_with_its_last_answer_across_a_restart() {
    let mut d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    d.reads("tracker.head", json!("abc"));
    d.monitors.add(&owner, check("tracker.head", &owner, "the item moved")).await.unwrap();

    d.next_daemon();
    d.monitors.revive().await;
    d.pass(EVERY).await;
    assert_eq!(d.handed("the item moved"), 0, "the same answer is no news to the next daemon");

    d.reads("tracker.head", json!("def"));
    d.next_daemon();
    d.monitors.revive().await;
    d.pass(EVERY).await;
    assert_eq!(d.handed("the item moved"), 1, "an answer that changed while no daemon ran is news");

    d.next_daemon();
    d.monitors.revive().await;
    d.pass(EVERY).await;
    assert_eq!(d.handed("the item moved"), 1, "the answer it woke on was not kept");
}

// traces: D23 keep "Each monitor is kept with when it was added and its check's last answer"
#[tokio::test]
async fn a_moment_that_passed_while_no_daemon_ran_fires_once_at_the_revive() {
    let mut d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    let at = d.fake.world.clock.wall().checked_add(EVERY).unwrap();
    d.monitors.add(&owner, MonitorSpec { when: When::At(at), then: wake(&owner, "it is time") }).await.unwrap();

    d.next_daemon();
    d.pass(EVERY * 2).await;
    d.monitors.revive().await;
    settle().await;
    assert_eq!(d.handed("it is time"), 1);

    d.next_daemon();
    assert_eq!(d.monitors.revive().await, 0, "a monitor that fired for good ran again");
}

// traces: D23 keep "Each monitor is kept with when it was added and its check's last answer"
#[tokio::test]
async fn a_monitor_removed_or_whose_owner_ended_stays_gone_after_a_restart() {
    let mut d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    let other = d.session("s-other", "builder", "home").await;
    let every = |to: &SessionId| MonitorSpec { when: When::Every(EVERY), then: wake(to, "time to look") };
    let removed = d.monitors.add(&other, every(&other)).await.unwrap();
    d.monitors.remove(&Hand::Person, &removed).await.unwrap();
    d.monitors.add(&owner, every(&owner)).await.unwrap();

    d.next_daemon();
    d.roster.remove(&owner);
    settle().await;

    assert_eq!(d.monitors.revive().await, 0);
    d.next_daemon();
    let left = d.state.watch().borrow().keys("monitors").count();
    assert_eq!(left, 0, "ended monitors stay in the document");
}

#[tokio::test]
async fn a_monitor_the_state_document_refused_is_refused_to_its_author_and_runs_not() {
    let d = Daemon::new().await;
    let owner = d.session("s-owner", "builder", "home").await;
    d.state.let_go();

    let added = d.monitors.add(&owner, MonitorSpec { when: When::Every(EVERY), then: wake(&owner, "time to look") }).await;

    assert_eq!(kind(&added), Some(&RefusalKind::Unreachable), "{added:?}");
    assert_eq!(d.monitors.list(&owner), Vec::new());
}
