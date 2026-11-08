#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K6's edges into D11, written from the cards: what D11 reads from D5's `TurnEvents` and what it
//! answers D26 (mail), D27 (asks) and D23 (monitors) through C5's `SessionLookup` and `Words`.
//! D1 on in-memory files, D15 on `FakeRepo`, D6 with no catalog, manual clock.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::future::pending;
use futures::stream::BoxStream;
use tend_models::{Account, Catalog, Catalogs, CredentialSetup, Ladder, LadderName, LadderRules, Models, Setup};
use tend_programs::{Credential, CredentialName, FakeTurnEvents, ModelId, ModelRefusal, ProgramName, ResumeToken, Route, TurnEvent, TurnEvents, WindowName};
use tend_repo::{FakeRepo, Remote};
use tend_sdk::{Brief, SessionLookup, SessionRef};
use tend_sessions::{ArchiveWindows, EndReason, Ended, Parts, Sessions, SpawnSpec, Window};
use tend_state::Writer;
use tend_wire::next::{GardenId, Hand, Refusal, RefusalKind, ScarfId, SessionId, WorkState};
use tend_worktrees::{Root, Worktrees};
use tend_world::{At, BoxFuture, Clock, FakeWorld, MachineId, World};

const DAY: Duration = Duration::from_hours(24);

fn scarf(name: &str) -> ScarfId {
    ScarfId::parse(name).unwrap()
}

fn garden(name: &str) -> GardenId {
    GardenId::parse(name).unwrap()
}

fn mac() -> MachineId {
    MachineId::parse("mac").unwrap()
}

fn rung(credential: &str, model: &str) -> Route {
    Route {
        program: ProgramName::parse("pi").unwrap(),
        credential: Credential::Tag(CredentialName::parse(credential).unwrap()),
        model: Some(ModelId::parse(model).unwrap()),
        effort: None,
    }
}

fn first() -> Route {
    rung("first", "anthropic/sonnet")
}

fn second() -> Route {
    rung("second", "deepseek/flash")
}

/// A coder Tend starts in the `home` garden, on the ladder that serves coders.
fn coder(brief: &str) -> SpawnSpec {
    SpawnSpec {
        scarf: scarf("coder"),
        garden: garden("home"),
        by: Hand::Tend,
        program: None,
        credential: None,
        model: None,
        brief: Some(Brief::new(brief)),
        skills: Vec::new(),
    }
}

/// A coder the person starts: it has no brief.
fn by_the_person() -> SpawnSpec {
    SpawnSpec { brief: None, by: Hand::Person, ..coder("") }
}

/// A reviewer a session starts in another garden, as its child; no ladder serves reviewers.
fn child_of(parent: &SessionId) -> SpawnSpec {
    SpawnSpec {
        scarf: scarf("reviewer"),
        garden: garden("night"),
        by: Hand::Session(parent.clone()),
        program: Some(ProgramName::parse("claude-code").unwrap()),
        credential: Some(Credential::Own),
        model: None,
        brief: Some(Brief::new("read it over")),
        skills: Vec::new(),
    }
}

struct NoCatalog;

impl Catalogs for NoCatalog {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>> {
        async { Ok(Catalog::default()) }.boxed()
    }
}

/// D5 as `TurnEvents`, whose `switch` answers only once the switch settled or its deadline passed
/// on the world's clock (D5's `SWITCH_DEADLINE`). The manual clock never moves here, so a switch
/// asked of it stays unanswered; every event is the fake's.
struct UnsettledSwitch {
    events: Arc<FakeTurnEvents>,
    asked: Mutex<Vec<(SessionId, Route)>>,
}

impl TurnEvents for UnsettledSwitch {
    fn subscribe(&self) -> BoxStream<'static, (SessionId, TurnEvent)> {
        self.events.subscribe()
    }
    fn switch(&self, s: &SessionId, to: Route) -> BoxFuture<'_, Result<(), Refusal>> {
        self.asked.lock().unwrap().push((s.clone(), to));
        pending().boxed()
    }
    fn stop(&self, s: &SessionId, by: Hand) -> BoxFuture<'_, Result<(), Refusal>> {
        self.events.stop(s, by)
    }
    fn ask_again(&self, s: &SessionId) -> BoxFuture<'_, Result<(), Refusal>> {
        self.events.ask_again(s)
    }
    fn notify(&self, s: &SessionId, words: String) -> BoxFuture<'_, Result<(), Refusal>> {
        self.events.notify(s, words)
    }
    fn wake(&self, s: &SessionId, words: String) -> BoxFuture<'_, Result<(), Refusal>> {
        self.events.wake(s, words)
    }
    fn note(&self, s: &SessionId, text: String, detail: serde_json::Value) -> BoxFuture<'_, Result<(), Refusal>> {
        self.events.note(s, text, detail)
    }
}

struct Bench {
    fake: FakeWorld,
    world: World,
    worktrees: Arc<Worktrees>,
    models: Arc<Models>,
    events: Arc<FakeTurnEvents>,
    turns: Arc<dyn TurnEvents>,
    sessions: Arc<Sessions>,
    follower: tokio::task::JoinHandle<()>,
}

impl Bench {
    async fn new() -> Bench {
        let events = Arc::new(FakeTurnEvents::default());
        Bench::over(events.clone(), events).await
    }

    async fn over(events: Arc<FakeTurnEvents>, turns: Arc<dyn TurnEvents>) -> Bench {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let repo = FakeRepo::default();
        repo.serve(&Remote::parse("ssh://git.example/hours.git").unwrap());
        let worktrees = Arc::new(Worktrees::new(Arc::new(repo), Root::parse(Path::new("/home/tend/worktrees")).unwrap()));
        let main = Ladder {
            name: LadderName::parse("main").unwrap(),
            rungs: vec![first(), second()],
            rules: LadderRules { return_on_reset: true },
            on_refusal: None,
            serves: vec![scarf("coder")],
        };
        let credentials = [first(), second()].iter().map(|on| CredentialSetup { account: Account::of(on), resets: Vec::new() }).collect();
        let setup = Setup { credentials, ladders: vec![main], fences: BTreeMap::new() };
        let models = Arc::new(Models::open(world.clone(), PathBuf::from("/data/models.json"), setup, Arc::new(NoCatalog)).await.unwrap());
        let (sessions, follower) = Bench::sessions(&world, &worktrees, &models, &turns).await;
        Bench { fake, world, worktrees, models, events, turns, sessions, follower }
    }

    async fn sessions(
        world: &World,
        worktrees: &Arc<Worktrees>,
        models: &Arc<Models>,
        turns: &Arc<dyn TurnEvents>,
    ) -> (Arc<Sessions>, tokio::task::JoinHandle<()>) {
        let (writer, _) = Writer::open(Path::new("/data/state"), world).await.unwrap();
        let sessions = Arc::new(Sessions::new(Parts {
            world: world.clone(),
            writer: Arc::new(writer),
            machine: mac(),
            worktrees: worktrees.clone(),
            models: models.clone(),
            turns: turns.clone(),
            launches: std::path::PathBuf::from("/data/launches"),
            never_idle: Default::default(),
            repositories: std::sync::Arc::new(|_: &tend_wire::next::ScarfId, _: &tend_wire::next::GardenId| Ok(None)),
        }));
        let following = sessions.clone();
        let follower = tokio::spawn(async move { following.follow().await });
        settle().await;
        (sessions, follower)
    }

    /// The daemon again on the same files, as after a restart.
    async fn restart(self) -> Bench {
        let Bench { fake, world, worktrees, models, events, turns, sessions, follower } = self;
        follower.abort();
        let _ = follower.await;
        drop(sessions);
        let (sessions, follower) = Bench::sessions(&world, &worktrees, &models, &turns).await;
        Bench { fake, world, worktrees, models, events, turns, sessions, follower }
    }

    async fn spawn(&self, spec: SpawnSpec) -> SessionId {
        self.sessions.spawn(spec).await.unwrap()
    }

    /// D5 sends `event` for `id`, and the follower takes it in.
    async fn said(&self, id: &SessionId, event: TurnEvent) {
        self.events.send(id.clone(), event);
        settle().await;
    }

    /// The session as mail, asks and monitors read it: through `SessionLookup` alone.
    fn lookup(&self) -> &dyn SessionLookup {
        &*self.sessions
    }

    fn state(&self, id: &SessionId) -> WorkState {
        self.lookup().get(id).expect("on the roster").state
    }

    fn callsign(&self, id: &SessionId) -> String {
        self.lookup().get(id).expect("on the roster").callsign
    }

    fn now(&self) -> At {
        self.fake.clock.wall()
    }
}

/// Lets the follower take in what the fakes sent.
async fn settle() {
    for _ in 0..200 {
        tokio::task::yield_now().await;
    }
}

fn working(state: &WorkState) -> bool {
    matches!(state, WorkState::Working { .. })
}

// D5 -> D11: the states D5's turn events give a session, as the roster shows them to mail.

#[tokio::test]
async fn a_turn_d5_starts_reads_working_and_reads_resting_once_d5_ends_it() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("build it")).await;

    bench.said(&id, TurnEvent::Started).await;
    assert!(working(&bench.state(&id)), "{:?}", bench.state(&id));

    bench.said(&id, TurnEvent::Ended).await;
    assert_eq!(bench.state(&id), WorkState::Idle);
}

#[tokio::test]
async fn a_stall_d5_reports_reads_stalled_for_its_silence_until_the_program_speaks_again() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("build it")).await;
    bench.said(&id, TurnEvent::Started).await;

    bench.said(&id, TurnEvent::Stalled { silent_for: Duration::from_mins(15) }).await;
    assert_eq!(bench.state(&id), WorkState::Stalled { silent_for: Duration::from_mins(15) });

    bench.said(&id, TurnEvent::Working).await;
    assert!(working(&bench.state(&id)), "{:?}", bench.state(&id));
}

#[tokio::test]
async fn a_stall_lasts_until_the_turn_ends_when_the_program_never_speaks_again() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("build it")).await;
    bench.said(&id, TurnEvent::Started).await;
    bench.said(&id, TurnEvent::Stalled { silent_for: Duration::from_mins(15) }).await;

    bench.said(&id, TurnEvent::Ended).await;

    assert_eq!(bench.state(&id), WorkState::Idle);
}

#[tokio::test]
async fn of_every_resume_token_d5_passes_on_the_latest_is_the_one_kept() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("build it")).await;

    bench.said(&id, TurnEvent::Resumable(ResumeToken("first-conversation".to_owned()))).await;
    bench.said(&id, TurnEvent::Resumable(ResumeToken("after-compaction".to_owned()))).await;

    let view = bench.sessions.get(&SessionRef::from(&id)).unwrap();
    assert_eq!(view.resume, Some(ResumeToken("after-compaction".to_owned())));
}

#[tokio::test]
async fn a_stop_by_the_person_or_the_gate_is_never_read_as_stopped_by_the_daemon() {
    let bench = Bench::new().await;
    for by in [Hand::Person, Hand::Tend] {
        let id = bench.spawn(coder("build it")).await;
        bench.said(&id, TurnEvent::Started).await;

        bench.said(&id, TurnEvent::Stopped(by.clone())).await;
        assert_ne!(bench.state(&id), WorkState::StoppedByDaemon, "stopped by {by:?}");

        bench.said(&id, TurnEvent::Ended).await;
        assert_eq!(bench.state(&id), WorkState::Idle, "stopped by {by:?}");
    }
}

#[tokio::test]
async fn what_d5_says_that_moves_no_state_leaves_the_session_working_and_the_next_end_still_lands() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("build it")).await;
    bench.said(&id, TurnEvent::Started).await;

    bench.said(&id, TurnEvent::PersonSaid).await;
    bench.said(&id, TurnEvent::Compacting).await;
    assert!(working(&bench.state(&id)), "{:?}", bench.state(&id));

    bench.said(&id, TurnEvent::Ended).await;
    assert_eq!(bench.state(&id), WorkState::Idle);
}

#[tokio::test]
async fn d5_events_for_an_ended_or_unknown_session_change_nothing_and_the_follower_keeps_going() {
    let bench = Bench::new().await;
    let (gone, live) = (bench.spawn(coder("done soon")).await, bench.spawn(coder("still here")).await);
    bench.said(&gone, TurnEvent::Started).await;
    assert!(matches!(bench.sessions.end(&gone, EndReason::Reported("done".to_owned())).await, Ended::Archived { .. }));

    // Its group was killed: D5's conversation ends the turn and the program after it.
    bench.said(&gone, TurnEvent::Ended).await;
    bench.said(&gone, TurnEvent::Started).await;
    bench.said(&SessionId::parse("s-elsewhere").unwrap(), TurnEvent::Started).await;
    bench.said(&live, TurnEvent::Started).await;

    assert_eq!(bench.lookup().get(&gone), None);
    assert!(bench.lookup().ended(&SessionRef::from(&gone)));
    assert!(working(&bench.state(&live)), "{:?}", bench.state(&live));
}

#[tokio::test]
async fn a_switch_d5_has_not_settled_yet_holds_back_no_other_sessions_turns() {
    let events = Arc::new(FakeTurnEvents::default());
    let d5 = Arc::new(UnsettledSwitch { events: events.clone(), asked: Mutex::new(Vec::new()) });
    let bench = Bench::over(events, d5.clone()).await;
    let (moving, other) = (bench.spawn(coder("build it")).await, bench.spawn(coder("and this")).await);

    bench.said(&moving, TurnEvent::Started).await;
    bench.said(&moving, TurnEvent::ModelRefused(ModelRefusal::Spent { window: WindowName::parse("five_hour").unwrap(), resets: None, reason: None })).await;
    bench.said(&moving, TurnEvent::Ended).await;
    assert_eq!(*d5.asked.lock().unwrap(), vec![(moving.clone(), second())], "D6 moved it, so D11 asked D5 to switch");

    bench.said(&other, TurnEvent::Started).await;
    bench.said(&moving, TurnEvent::Started).await;

    assert!(working(&bench.state(&other)), "{:?}", bench.state(&other));
    assert!(working(&bench.state(&moving)), "{:?}", bench.state(&moving));
}

// D11 -> D26, D27, D23: who a session is, where it lives and whether it has ended.

#[tokio::test]
async fn a_spawned_session_is_found_by_its_id_or_its_callsign_and_got_by_its_id_with_its_host() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("build it")).await;

    let entry = bench.lookup().get(&id).unwrap();
    assert_eq!((&entry.id, &entry.host, &entry.scarf, &entry.garden), (&id, &mac(), &scarf("coder"), &garden("home")));
    assert!(!entry.callsign.starts_with("s-"), "{}", entry.callsign);
    assert_eq!(bench.lookup().find(&SessionRef::from(&id)), Some(entry.clone()));
    assert_eq!(bench.lookup().find(&SessionRef::new(entry.callsign.clone())), Some(entry));
    assert_eq!(bench.sessions.host_of(&SessionRef::new(bench.callsign(&id))), Some(mac()));
}

#[tokio::test]
async fn a_child_is_on_the_roster_under_its_parent_the_moment_spawn_answers() {
    let bench = Bench::new().await;
    let parent = bench.spawn(coder("start a reviewer")).await;
    let mut roster = bench.lookup().watch();
    roster.mark_unchanged();

    let child = bench.sessions.spawn(child_of(&parent)).await.unwrap();

    assert!(roster.has_changed().unwrap());
    let now = roster.borrow_and_update().clone();
    let below: Vec<&SessionId> = now.tree(&parent).into_iter().map(|entry| &entry.id).collect();
    assert_eq!(below, vec![&child]);
    let entry = now.get(&child).unwrap();
    assert_eq!((&entry.scarf, &entry.garden, &entry.parent), (&scarf("reviewer"), &garden("night"), &Some(parent)));
}

#[tokio::test]
async fn an_ended_session_leaves_the_roster_at_once_and_reads_ended_by_id_and_by_callsign() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("build it")).await;
    let callsign = bench.callsign(&id);
    let mut roster = bench.lookup().watch();
    roster.mark_unchanged();

    assert!(matches!(bench.sessions.end(&id, EndReason::Quit { last_words: None }).await, Ended::Archived { .. }));

    assert!(roster.has_changed().unwrap(), "a monitor owner's end reaches whoever watches the roster");
    assert_eq!(roster.borrow().get(&id), None);
    assert_eq!(bench.lookup().get(&id), None);
    assert_eq!(bench.lookup().find(&SessionRef::new(callsign.clone())), None);
    assert!(bench.lookup().ended(&SessionRef::from(&id)));
    assert!(bench.lookup().ended(&SessionRef::new(callsign)));
}

#[tokio::test]
async fn a_name_no_session_ever_held_has_not_ended() {
    let bench = Bench::new().await;
    bench.spawn(coder("build it")).await;

    assert!(!bench.lookup().ended(&SessionRef::new("s-nobody")));
    assert!(!bench.lookup().ended(&SessionRef::new("quiet-otter")));
    assert_eq!(bench.lookup().find(&SessionRef::new("s-nobody")), None);
    assert_eq!(bench.sessions.host_of(&SessionRef::new("s-nobody")), None);
}

#[tokio::test]
async fn after_a_restart_a_live_session_is_still_found_and_one_that_ended_before_it_still_reads_ended() {
    let bench = Bench::new().await;
    let (live, gone) = (bench.spawn(coder("still here")).await, bench.spawn(coder("done")).await);
    let callsign = bench.callsign(&gone);
    bench.sessions.end(&gone, EndReason::Reported("done".to_owned())).await;

    let bench = bench.restart().await;

    assert_eq!(bench.lookup().get(&live).map(|entry| entry.id), Some(live.clone()));
    assert_eq!(bench.lookup().get(&gone), None);
    assert!(bench.lookup().ended(&SessionRef::from(&gone)));
    assert!(bench.lookup().ended(&SessionRef::new(callsign)));
}

#[tokio::test]
async fn once_its_archive_is_swept_an_ended_session_no_longer_reads_ended() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("build it")).await;
    bench.sessions.end(&id, EndReason::Reported("done".to_owned())).await;
    let windows = ArchiveWindows { home: Window { archive: 7 * DAY, idle: 365 * DAY }, gardens: BTreeMap::new() };

    bench.sessions.sweep(bench.now().checked_add(6 * DAY).unwrap(), &windows).await;
    assert!(bench.lookup().ended(&SessionRef::from(&id)), "inside the window");

    bench.sessions.sweep(bench.now().checked_add(8 * DAY).unwrap(), &windows).await;
    assert!(!bench.lookup().ended(&SessionRef::from(&id)), "past the window");
}

// D11's briefs for C5's `Words`, which R2 composes with D5's person lines.

#[tokio::test]
async fn the_brief_a_session_was_started_with_is_kept_and_the_person_started_one_has_none() {
    let bench = Bench::new().await;
    let briefed = bench.spawn(coder("build the hours page")).await;
    let typed = bench.spawn(by_the_person()).await;

    assert_eq!(bench.sessions.brief(&briefed), Ok(Some(Brief::new("build the hours page"))));
    assert_eq!(bench.sessions.brief(&typed), Ok(None));
}

#[tokio::test]
async fn a_brief_is_refused_gone_once_its_session_ended_and_unknown_for_a_session_no_one_holds() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("build it")).await;
    bench.sessions.end(&id, EndReason::Quit { last_words: Some("bye".to_owned()) }).await;

    assert!(matches!(bench.sessions.brief(&id), Err(Refusal { kind: RefusalKind::Gone, .. })));
    assert!(matches!(bench.sessions.brief(&SessionId::parse("s-nobody").unwrap()), Err(Refusal { kind: RefusalKind::Unknown { .. }, .. })));
}
