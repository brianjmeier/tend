#![allow(clippy::unwrap_used, clippy::expect_used)]
//! D11 on D1 over in-memory files, D15 on `FakeRepo`, D6 with no catalog, C6's `FakeTurnEvents`,
//! fake processes and a manual clock.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use tend_models::{Account, Catalog, Catalogs, CredentialSetup, Ladder, LadderName, LadderRules, Models, Pinned, Setup};
use tend_programs::{
    Credential, CredentialName, FakeTurnEvents, ModelId, ModelRefusal, ProgramName, ResumeToken, Route, Skill, SkillName, TurnEvent, WindowName,
};
use tend_repo::{Branch, FakeRepo, RefName, Remote};
use tend_sdk::{Brief, Held, SessionLookup, SessionRef};
use tend_sessions::{
    ArchiveWindows, EndReason, Ended, Event, GivenFile, Holding, Parts, Refused, Repositories, SessionState, Sessions, SpawnSpec, Spawned, TABLE, Window,
    lifecycle,
};
use tend_state::{Change, Doc, Key, Writer};
use tend_wire::next::{Fill, GardenId, Hand, LimitThen, Prose, RefusalKind, RegionId, RoleName, ScarfId, SessionId, Until, UsageLimitNote, View, WorkState};
use tend_worktrees::{CheckoutSpec, Root, Worktrees};
use tend_world::{At, BoxFuture, Bytes, Clock, Command, FakeWorld, FileKind, Files, Lock, LockFault, MachineId, MemFiles, Script, World};

const DAY: Duration = Duration::from_hours(24);
const STATE: &str = "/data/state";

fn scarf(name: &str) -> ScarfId {
    ScarfId::parse(name).unwrap()
}

fn note(text: &str) -> Fill {
    Fill::View(View::Prose(Prose { markdown: text.to_owned() }))
}

fn garden(name: &str) -> GardenId {
    GardenId::parse(name).unwrap()
}

fn tag(name: &str) -> Credential {
    Credential::Tag(CredentialName::parse(name).unwrap())
}

fn rung(credential: &str, model: &str) -> Route {
    Route { program: ProgramName::parse("pi").unwrap(), credential: tag(credential), model: Some(ModelId::parse(model).unwrap()), effort: None }
}

fn first() -> Route {
    rung("first", "anthropic/sonnet")
}

fn second() -> Route {
    rung("second", "deepseek/flash")
}

fn remote() -> Remote {
    Remote::parse("ssh://git.example/hours.git").unwrap()
}

/// No scarf names a repository, so no session checks one out.
fn nowhere() -> Repositories {
    Arc::new(|_: &ScarfId, _: &GardenId| Ok(None))
}

fn after(at: At, by: Duration) -> At {
    at.checked_add(by).unwrap()
}

/// A coder of the `home` garden that Tend started, on the ladder that serves coders.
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

/// A reviewer, which no ladder serves, so it names what it runs on.
fn reviewer(parent: &SessionId) -> SpawnSpec {
    SpawnSpec {
        scarf: scarf("reviewer"),
        garden: garden("home"),
        by: Hand::Session(parent.clone()),
        program: Some(ProgramName::parse("claude-code").unwrap()),
        credential: Some(Credential::Own),
        model: None,
        brief: Some(Brief::new("check it")),
        skills: Vec::new(),
    }
}

struct NoCatalog;

impl Catalogs for NoCatalog {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>> {
        async { Ok(Catalog::default()) }.boxed()
    }
}

/// The in-memory files, counting each `write_atomic`'s bytes.
struct Counting {
    files: Arc<MemFiles>,
    written: Mutex<usize>,
}

impl Counting {
    fn take(&self) -> usize {
        std::mem::take(&mut *self.written.lock().unwrap())
    }
}

impl Files for Counting {
    fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>> {
        self.files.read(p)
    }
    fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        *self.written.lock().unwrap() += b.len();
        self.files.write_atomic(p, b)
    }
    fn write_private(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        self.files.write_private(p, b)
    }
    fn create_dir_all(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.files.create_dir_all(p)
    }
    fn symlink(&self, original: &Path, link: &Path) -> BoxFuture<'_, io::Result<()>> {
        Files::symlink(&*self.files, original, link)
    }
    fn list(&self, p: &Path) -> BoxFuture<'_, io::Result<Vec<PathBuf>>> {
        self.files.list(p)
    }
    fn rename(&self, from: &Path, to: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.files.rename(from, to)
    }
    fn remove(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.files.remove(p)
    }
    fn kind(&self, p: &Path) -> BoxFuture<'_, io::Result<FileKind>> {
        self.files.kind(p)
    }
    fn canonicalize(&self, p: &Path) -> BoxFuture<'_, io::Result<PathBuf>> {
        self.files.canonicalize(p)
    }
    fn lock(&self, p: &Path, holder: &str) -> BoxFuture<'_, Result<Lock, LockFault>> {
        self.files.lock(p, holder)
    }
}

struct Bench {
    fake: FakeWorld,
    world: World,
    counting: Arc<Counting>,
    repo: FakeRepo,
    worktrees: Arc<Worktrees>,
    turns: Arc<FakeTurnEvents>,
    models: Arc<Models>,
    sessions: Arc<Sessions>,
    follower: tokio::task::JoinHandle<()>,
}

impl Bench {
    async fn new() -> Bench {
        Bench::checking_out(nowhere()).await
    }

    /// The bench, its sessions working in the repository `repositories` names for each.
    async fn checking_out(repositories: Repositories) -> Bench {
        let fake = FakeWorld::new();
        let counting = Arc::new(Counting { files: fake.files.clone(), written: Mutex::new(0) });
        let world = World { files: counting.clone(), ..fake.world.clone() };
        let repo = FakeRepo::default();
        repo.serve(&remote());
        let worktrees = Arc::new(Worktrees::new(Arc::new(repo.clone()), Root::parse(Path::new("/home/tend/worktrees")).unwrap()));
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
        let turns = Arc::new(FakeTurnEvents::default());
        let (sessions, follower) = Self::sessions(&world, &worktrees, &models, &turns, repositories).await;
        Bench { fake, world, counting, repo, worktrees, turns, models, sessions, follower }
    }

    async fn sessions(
        world: &World,
        worktrees: &Arc<Worktrees>,
        models: &Arc<Models>,
        turns: &Arc<FakeTurnEvents>,
        repositories: Repositories,
    ) -> (Arc<Sessions>, tokio::task::JoinHandle<()>) {
        let (writer, _) = Writer::open(Path::new(STATE), world).await.unwrap();
        let sessions = Arc::new(Sessions::new(Parts {
            world: world.clone(),
            writer: Arc::new(writer),
            machine: MachineId::parse("mac").unwrap(),
            worktrees: worktrees.clone(),
            models: models.clone(),
            turns: turns.clone(),
            launches: std::path::PathBuf::from("/data/launches"),
            repositories,
            never_idle: Default::default(),
        }));
        let following = sessions.clone();
        let follower = tokio::spawn(async move { following.follow().await });
        settle().await;
        (sessions, follower)
    }

    /// The daemon again on the same files, as after a restart.
    async fn restart(self) -> Bench {
        self.restart_after(|_| {}).await
    }

    /// The daemon again after `plant` wrote into its document while it was down.
    async fn restart_after(self, plant: impl FnOnce(&mut Doc)) -> Bench {
        let Bench { fake, world, counting, repo, worktrees, turns, models, sessions, follower } = self;
        follower.abort();
        let _ = follower.await;
        drop(sessions);
        let (writer, _) = Writer::open(Path::new(STATE), &world).await.unwrap();
        writer
            .commit(|doc| {
                plant(doc);
                Change::Write
            })
            .await
            .unwrap();
        drop(writer);
        let (sessions, follower) = Self::sessions(&world, &worktrees, &models, &turns, nowhere()).await;
        Bench { fake, world, counting, repo, worktrees, turns, models, sessions, follower }
    }

    async fn spawn(&self, spec: SpawnSpec) -> SessionId {
        self.sessions.spawn(spec).await.unwrap()
    }

    fn view(&self, id: &SessionId) -> tend_sessions::SessionView {
        self.sessions.get(&SessionRef::from(id)).unwrap()
    }

    async fn apply(&self, id: &SessionId, event: Event) -> Result<SessionState, Refused> {
        self.sessions.apply(id, self.view(id).version, event).await
    }

    fn now(&self) -> At {
        self.fake.clock.wall()
    }
}

/// Lets the session module's follower take in what the fakes sent.
async fn settle() {
    for _ in 0..200 {
        tokio::task::yield_now().await;
    }
}

// traces: D11 keep "The run records `home`, `left_from` and `pinned {ladder, by, at}`"
// traces: D11 keep "a session's record names its launch folder, where the files its program reads at launch are kept"
#[tokio::test]
async fn a_sessions_record_names_its_launch_folder_its_own_under_the_launches_root_and_kept_after_a_restart() {
    let bench = Bench::new().await;
    let (one, two) = (bench.spawn(coder("build it")).await, bench.spawn(coder("test it")).await);

    let bench = bench.restart().await;

    assert_eq!(bench.view(&one).launch, PathBuf::from("/data/launches").join(one.as_str()));
    assert_ne!(bench.view(&one).launch, bench.view(&two).launch, "two sessions share a launch folder");
}

#[tokio::test]
async fn a_sessions_record_keeps_the_skills_it_was_spawned_with_after_a_restart() {
    let bench = Bench::new().await;
    let notes = Skill { name: SkillName::from_static("notes"), body: "Keep notes as you go.".to_owned() };
    let (skilled, plain) = (bench.spawn(SpawnSpec { skills: vec![notes.clone()], ..coder("build it") }).await, bench.spawn(coder("test it")).await);

    let bench = bench.restart().await;

    assert_eq!(bench.view(&skilled).skills, vec![notes], "a relaunch would carry other skills than its spawn's");
    assert!(bench.view(&plain).skills.is_empty());
}

#[tokio::test]
async fn the_run_records_its_home_the_route_it_left_and_the_pin_d6_keeps() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("build it")).await;
    bench.models.pin(&id, &scarf("coder"), &LadderName::parse("main").unwrap(), Hand::Person).await.unwrap();

    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::ModelRefused(ModelRefusal::Spent { window: WindowName::parse("five_hour").unwrap(), resets: None, reason: None }));
    settle().await;
    bench.turns.send(id.clone(), TurnEvent::Ended);
    settle().await;

    let view = bench.view(&id);
    assert_eq!((view.home, view.route, view.left_from), (first(), second(), Some(first())));
    assert_eq!(view.pinned, Some(Pinned { ladder: LadderName::parse("main").unwrap(), by: Hand::Person, at: bench.now() }));
    assert_eq!(bench.turns.switches(), vec![(id, second())]);
}

/// A live session in `state`, reached through the table.
async fn in_state(bench: &Bench, state: SessionState) -> SessionId {
    let id = bench.spawn(coder("work")).await;
    let path: &[Event] = match state {
        SessionState::Resting | SessionState::Archived => &[],
        SessionState::Working => &[Event::TurnStarted],
        SessionState::Stalled => &[Event::TurnStarted, Event::Stalled { silent_for: Duration::from_mins(3) }],
        SessionState::HandedOff => &[],
        SessionState::StoppedByDaemon => &[Event::DaemonStopped],
    };
    for event in path {
        bench.apply(&id, event.clone()).await.unwrap();
    }
    if state == SessionState::HandedOff {
        bench.apply(&id, Event::HandedOff { to: RoleName::parse("reviewer").unwrap() }).await.unwrap();
    }
    if state == SessionState::Archived {
        assert!(matches!(bench.sessions.end(&id, EndReason::Reported("done".to_owned())).await, Ended::Archived { .. }));
    }
    assert_eq!(bench.view(&id).state, state);
    id
}

fn every_event() -> Vec<Event> {
    vec![
        Event::TurnStarted,
        Event::TurnEnded,
        Event::Stalled { silent_for: Duration::from_mins(1) },
        Event::Spoke,
        Event::HandedOff { to: RoleName::parse("reviewer").unwrap() },
        Event::DaemonStopped,
        Event::Revived,
    ]
}

// traces: D11 keep "Session states move only through one transition table"
// traces: D11 test "Every pair of state and event not in the table is refused as an illegal transition and changes nothing"
#[tokio::test]
async fn every_state_and_event_pair_outside_the_table_is_refused_as_illegal_and_changes_nothing() {
    let bench = Bench::new().await;
    let states =
        [SessionState::Resting, SessionState::Working, SessionState::Stalled, SessionState::HandedOff, SessionState::StoppedByDaemon, SessionState::Archived];
    let mut refused = 0;
    for state in states {
        for event in every_event() {
            if TABLE.iter().any(|(from, kind, _)| *from == state && *kind == event.kind()) {
                continue;
            }
            let id = in_state(&bench, state).await;
            let before = bench.view(&id);

            let answer = bench.apply(&id, event.clone()).await;

            assert_eq!(answer, Err(Refused::Illegal { from: state, event: event.kind() }), "{state:?} {event:?}");
            assert_eq!(bench.view(&id), before, "{state:?} {event:?} changed the session");
            refused += 1;
        }
    }
    assert!(refused > 20, "only {refused} pairs were outside the table");
}

// traces: D11 keep "It is applied with a compare-and-swap on the state read, and a refusal is a typed no-op: illegal transition, superseded, or conflict."
// traces: D11 test "two racing transitions from one state leave exactly one applied and the other answered as a conflict"
#[tokio::test]
async fn two_racing_transitions_from_one_state_leave_one_applied_and_the_other_a_conflict() {
    let bench = Bench::new().await;
    let id = in_state(&bench, SessionState::Working).await;
    let read = bench.view(&id).version;

    let (ended, stalled) =
        tokio::join!(bench.sessions.apply(&id, read, Event::TurnEnded), bench.sessions.apply(&id, read, Event::Stalled { silent_for: Duration::from_mins(2) }));
    let after = bench.view(&id);
    let again = bench.sessions.apply(&id, read, Event::TurnEnded).await;

    assert_eq!((ended, stalled), (Ok(SessionState::Resting), Err(Refused::Conflict)));
    assert_eq!((after.state, after.version), (SessionState::Resting, read + 1));
    assert_eq!(again, Err(Refused::Superseded), "the same move asked again from the old read is superseded");
    assert_eq!(bench.view(&id), after);
}

// traces: D11 keep "The lifecycle diagram in the docs is drawn from the table by a snapshot test"
#[test]
fn the_lifecycle_diagram_in_the_docs_is_drawn_from_the_table() {
    let docs = include_str!("../lifecycle.md");

    assert!(docs.contains(&lifecycle()), "lifecycle.md is stale; paste in tend_sessions::lifecycle():\n{}", lifecycle());
    for (from, event, to) in TABLE {
        assert!(lifecycle().contains(&format!("{from:?} --> {to:?}: {event:?}")));
    }
}

// traces: D11 keep "A minted or renamed callsign never starts with `s-`"
#[tokio::test]
async fn a_minted_or_renamed_callsign_never_starts_with_s_dash_so_find_never_reads_one_as_an_id() {
    let bench = Bench::new().await;
    let mut ids = Vec::new();
    for _ in 0..200 {
        ids.push(bench.spawn(coder("work")).await);
    }
    let named = bench.view(&ids[0]).callsign;

    let as_an_id = bench.sessions.rename(&ids[0], ids[1].as_str()).await;
    let shaped = bench.sessions.rename(&ids[0], "s-elsewhere").await;
    let taken = bench.sessions.rename(&ids[0], &bench.view(&ids[2]).callsign).await;
    let unnamed = [bench.sessions.rename(&ids[0], "").await, bench.sessions.rename(&ids[0], "quiet otter").await];
    let renamed = bench.sessions.rename(&ids[0], "quiet-otter-x").await;
    assert!(unnamed.iter().all(|answer| matches!(answer, Err(Refused::Invalid(_)))), "{unnamed:?}");

    let callsigns: Vec<String> = ids.iter().map(|id| bench.view(id).callsign).collect();
    assert!(callsigns.iter().all(|callsign| !callsign.starts_with("s-")), "{callsigns:?}");
    assert_eq!(callsigns.iter().collect::<std::collections::BTreeSet<_>>().len(), ids.len(), "two sessions share a callsign");
    assert!(matches!(as_an_id, Err(Refused::Invalid(_))) && matches!(shaped, Err(Refused::Invalid(_))) && matches!(taken, Err(Refused::Invalid(_))));
    assert_ne!(named, "quiet-otter-x");
    assert_eq!(renamed, Ok(()));
    assert_eq!(bench.sessions.find(&SessionRef::new("quiet-otter-x")).map(|entry| entry.id), Some(ids[0].clone()));
    assert_eq!(bench.sessions.find(&SessionRef::from(&ids[1])).map(|entry| entry.id), Some(ids[1].clone()));
}

// traces: D11 keep "A rename names the session for the person from the identity revision it was read at"
#[tokio::test]
async fn a_rename_names_the_session_for_the_person_from_the_revision_it_read_and_one_from_a_stale_read_is_refused_naming_what_stands() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("work")).await;
    let callsign = bench.view(&id).callsign;
    assert_eq!((bench.view(&id).display_name, bench.view(&id).identity_revision), (callsign.clone(), 0), "an unnamed session reads as its callsign");

    let renamed = bench.sessions.rename_identity(&id, 0, "Refund builder").await;
    let stale = bench.sessions.rename_identity(&id, 0, "Someone else's name").await;
    let empty = bench.sessions.rename_identity(&id, 1, "  ").await;

    assert_eq!(renamed, Ok(1));
    assert!(matches!(&stale, Err(Refused::Invalid(why)) if why.contains("Refund builder") && why.contains("current 1")), "{stale:?}");
    assert!(matches!(empty, Err(Refused::Invalid(_))), "{empty:?}");
    let view = bench.view(&id);
    assert_eq!((view.display_name.as_str(), view.identity_revision, view.callsign), ("Refund builder", 1, callsign), "a rename keeps the callsign");
    assert_eq!(bench.sessions.rename_identity(&id, 1, "Refund lander").await, Ok(2));
}

// traces: D11 keep "An ended session leaves the live document at once"
#[tokio::test]
async fn an_ended_session_leaves_the_roster_at_once_and_its_record_is_read_when_opened() {
    let bench = Bench::new().await;
    let (kept, ended) = (bench.spawn(coder("stay")).await, bench.spawn(coder("go")).await);
    let callsign = bench.view(&ended).callsign;

    let answer = bench.sessions.end(&ended, EndReason::Reported("all done".to_owned())).await;

    assert_eq!(answer, Ended::Archived { kept: Vec::new() });
    let roster = bench.sessions.watch().borrow().clone();
    assert_eq!(roster.entries.iter().map(|entry| entry.id.clone()).collect::<Vec<_>>(), vec![kept]);
    let opened = bench.sessions.get(&SessionRef::new(callsign)).unwrap();
    assert_eq!((opened.id, opened.state, opened.ending), (ended.clone(), SessionState::Archived, Some(EndReason::Reported("all done".to_owned()))));
    assert_eq!(opened.ended, Some(bench.now()));
    assert_eq!(bench.sessions.end(&ended, EndReason::Reported("again".to_owned())).await, Ended::NotLive);
}

// traces: D11 keep "Ending or sweeping a session writes its own part and row, never the others' (R-359)"
// traces: D11 test "With 1,000 ended sessions each holding 10 KB of history, ending one more hands `Files::write_atomic` under 20 KB"
#[tokio::test]
async fn ending_one_more_beside_a_thousand_ended_sessions_hands_the_files_under_20_kb() {
    let bench = Bench::new().await;
    let history = "h".repeat(10 * 1024);
    for _ in 0..1_000 {
        let id = bench.spawn(coder(&history)).await;
        bench.sessions.end(&id, EndReason::Reported("done".to_owned())).await;
    }
    let last = bench.spawn(coder(&history)).await;
    bench.counting.take();

    let answer = bench.sessions.end(&last, EndReason::Reported("done".to_owned())).await;

    let written = bench.counting.take();
    assert_eq!(answer, Ended::Archived { kept: Vec::new() });
    assert!(written < 20 * 1024, "ending one session wrote {written} bytes");
    assert_eq!(bench.sessions.storage().archived, 1_001);
}

// traces: D11 test "A delegated child is in its supervisor's tree from the moment the delegate answers"
#[tokio::test]
async fn a_delegated_child_is_in_its_supervisors_tree_from_the_spawn_and_reaches_it_ended_with_its_last_words() {
    let bench = Bench::new().await;
    let supervisor = bench.spawn(coder("supervise")).await;

    let quits = bench.spawn(reviewer(&supervisor)).await;
    let cancelled = bench.spawn(reviewer(&supervisor)).await;
    let tree: Vec<SessionId> = bench.sessions.watch().borrow().tree(&supervisor).iter().map(|entry| entry.id.clone()).collect();
    bench.turns.send(quits.clone(), TurnEvent::Started);
    settle().await;
    let seen = bench.sessions.get(&SessionRef::from(&quits)).map(|view| (view.scarf, view.state));
    bench.sessions.cancel(&Hand::Session(supervisor.clone()), &cancelled, "not needed".to_owned()).await.unwrap();
    bench.sessions.end(&quits, EndReason::Quit { last_words: Some("I could not find the file".to_owned()) }).await;

    assert_eq!(tree, vec![quits.clone(), cancelled.clone()]);
    assert_eq!(seen, Some((scarf("reviewer"), SessionState::Working)));
    let report = |id: &SessionId| bench.sessions.get(&SessionRef::from(id)).map(|view| (view.parent, view.ending));
    assert_eq!(
        report(&cancelled),
        Some((Some(supervisor.clone()), Some(EndReason::Cancelled { by: Hand::Session(supervisor.clone()), why: "not needed".to_owned() })))
    );
    assert_eq!(report(&quits), Some((Some(supervisor), Some(EndReason::Quit { last_words: Some("I could not find the file".to_owned()) }))));
    let orphan = bench.sessions.spawn(reviewer(&cancelled)).await;
    assert!(matches!(orphan, Err(Refused::NoSession(_))), "a child of an ended session: {orphan:?}");
}

#[tokio::test]
async fn a_spawn_in_a_garden_whose_scarf_names_a_repository_holds_a_worktree_of_it_from_its_spawn_and_one_that_cannot_check_out_ends() {
    let unserved = Remote::parse("ssh://git.example/gone.git").unwrap();
    let bench = Bench::checking_out(Arc::new(move |_: &ScarfId, g: &GardenId| Ok(Some(if g.as_str() == "lab" { unserved.clone() } else { remote() })))).await;

    let id = bench.spawn(coder("work")).await;
    let refused = bench.sessions.spawn(SpawnSpec { garden: garden("lab"), ..coder("elsewhere") }).await;

    let held = bench.worktrees.held().await.unwrap();
    assert!(matches!(held.as_slice(), [wt] if wt.remote == remote() && wt.branch.as_str() == id.as_str()), "no worktree of its own: {held:?}");
    assert_eq!(bench.view(&id).holdings, vec![Holding::Worktree(held[0].clone())], "the worktree is not its record's from its spawn");
    assert!(refused.is_err(), "a spawn whose worktree could not be checked out started: {refused:?}");
    let live = bench.sessions.watch().borrow().entries.iter().map(|entry| entry.garden.clone()).collect::<Vec<_>>();
    assert_eq!(live, vec![garden("home")], "a spawn that could not check out stayed live");
}

#[tokio::test]
async fn a_live_session_checks_out_its_worktree_into_its_record_and_an_ended_one_checks_out_none() {
    let bench = Bench::new().await;
    let (live, ended) = (bench.spawn(coder("work")).await, bench.spawn(coder("done")).await);
    bench.sessions.end(&ended, EndReason::Reported("done".to_owned())).await;
    let spec = |branch: &str| CheckoutSpec { remote: remote(), branch: Branch::parse(branch).unwrap() };

    let wt = bench.sessions.checkout(&live, spec("feature")).await.unwrap();
    let late = bench.sessions.checkout(&ended, spec("late")).await;

    assert_eq!(bench.view(&live).holdings, vec![Holding::Worktree(wt.clone())], "the worktree is not its record's");
    assert_eq!(late.map_err(|refusal| refusal.kind), Err(RefusalKind::Gone));
    assert_eq!(bench.worktrees.held().await.unwrap(), vec![wt], "an ended session's checkout left a worktree");
}

// traces: D11 not "CS-08 leaked processes"
#[tokio::test]
async fn end_frees_every_holding_in_one_pass_and_a_worktree_it_cannot_archive_yet_waits_for_the_sweep() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("work")).await;
    let wt = bench.worktrees.checkout(&id, CheckoutSpec { remote: remote(), branch: Branch::parse("feature").unwrap() }).await.unwrap();
    let made = bench.repo.commit(&wt.path).unwrap();
    bench.fake.processes.script("/bin/agent", Script::Runs);
    let group = bench.world.processes.group(Command::new("/bin/agent", "/")).await.unwrap();
    let given = GivenFile { path: PathBuf::from("/data/given/id-1"), name: "report.md".to_owned(), bytes: 6 };
    bench.fake.files.write_atomic(&given.path, Bytes::from("report")).await.unwrap();
    for holding in [
        Holding::Worktree(wt.clone()),
        Holding::Group(group.id()),
        Holding::Fill(RegionId::parse("status").unwrap(), note("green")),
        Holding::File(given.clone()),
    ] {
        bench.sessions.hold(&id, holding).await.unwrap();
    }
    bench.repo.cut(&remote());

    let ended = bench.sessions.end(&id, EndReason::Reported("done".to_owned())).await;

    assert!(matches!(&ended, Ended::Archived { kept } if kept.len() == 1 && kept[0].holding == Holding::Worktree(wt.clone())), "{ended:?}");
    assert_eq!(bench.view(&id).holdings, vec![Holding::Worktree(wt.clone())]);
    assert!(!bench.fake.processes.live().contains(&group.id()));
    assert!(bench.fake.files.read(&given.path).await.is_err());
    assert_eq!(bench.sessions.hold(&id, Holding::Fill(RegionId::parse("late").unwrap(), note("late"))).await, Err(Refused::Ended(id.clone())));

    bench.repo.mend(&remote());
    let swept = bench.sessions.sweep(bench.now(), &ArchiveWindows { home: Window { archive: 7 * DAY, idle: 365 * DAY }, gardens: BTreeMap::new() }).await;

    assert_eq!(swept.kept, Vec::new());
    assert_eq!(bench.view(&id).holdings, Vec::new());
    let archived = RefName::parse(&format!("refs/tend/archive/{id}/feature")).unwrap();
    assert_eq!(bench.repo.tip(&remote(), &archived), Some(made));
    assert_eq!(bench.worktrees.held().await.unwrap(), Vec::new());
}

// A contract pin: callsign.ts mints a session's plant word from its id, written as a name, and a session
// ported from it keeps the name people know it by; the words it mints for these ids are the contract.
#[tokio::test]
async fn a_callsign_is_the_plant_word_callsign_ts_mints_for_the_same_id() {
    let bench = Bench::new().await;
    let mut minted = Vec::new();
    for _ in 0..3 {
        let id = bench.spawn(coder("work")).await;
        minted.push((id.to_string(), bench.view(&id).callsign));
    }
    // s-id-4's own word is Poppy; taken in any case, it gives way to the next one.
    bench.sessions.rename(&SessionId::parse("s-id-1").unwrap(), "poppy").await.unwrap();
    let fourth = bench.spawn(coder("work")).await;

    let as_ts_mints = [("s-id-1", "Juniper"), ("s-id-2", "Thyme"), ("s-id-3", "Daikon")];
    assert_eq!(minted, as_ts_mints.map(|(id, callsign)| (id.to_owned(), callsign.to_owned())));
    assert_eq!((fourth.as_str(), bench.view(&fourth).callsign.as_str()), ("s-id-4", "Primrose"));
    assert_eq!(bench.sessions.find(&SessionRef::new("thyme")).map(|entry| entry.id.to_string()), Some("s-id-2".to_owned()));
    let taken = bench.sessions.rename(&SessionId::parse("s-id-3").unwrap(), "THYME").await;
    assert_eq!(taken, Err(Refused::Invalid("another session is called THYME".to_owned())));
    bench.sessions.rename(&SessionId::parse("s-id-3").unwrap(), "daikon").await.unwrap();
}

#[tokio::test]
async fn a_sweep_frees_what_it_can_and_the_archive_holds_only_what_stayed() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("work")).await;
    let (stays, goes) = (remote(), Remote::parse("git@example.com:team/other.git").unwrap());
    bench.repo.serve(&goes);
    let mut held = Vec::new();
    for from in [&stays, &goes] {
        let checked_out_by = bench.spawn(coder("work")).await;
        let wt = bench.worktrees.checkout(&checked_out_by, CheckoutSpec { remote: from.clone(), branch: Branch::parse("feature").unwrap() }).await.unwrap();
        bench.repo.commit(&wt.path).unwrap();
        bench.sessions.hold(&id, Holding::Worktree(wt.clone())).await.unwrap();
        bench.repo.cut(from);
        held.push(wt);
    }
    bench.sessions.end(&id, EndReason::Reported("done".to_owned())).await;
    bench.repo.mend(&goes);

    let swept = bench.sessions.sweep(bench.now(), &ArchiveWindows { home: Window { archive: 7 * DAY, idle: 365 * DAY }, gardens: BTreeMap::new() }).await;

    assert_eq!(swept.kept.iter().map(|(_, kept)| kept.holding.clone()).collect::<Vec<_>>(), vec![Holding::Worktree(held[0].clone())]);
    assert_eq!(bench.view(&id).holdings, vec![Holding::Worktree(held[0].clone())]);
}

#[tokio::test]
async fn a_turn_end_moves_a_session_back_home_once_its_rung_frees() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("work")).await;
    let resets = after(bench.now(), Duration::from_hours(1));
    bench.turns.send(id.clone(), TurnEvent::Started);
    bench
        .turns
        .send(id.clone(), TurnEvent::ModelRefused(ModelRefusal::Spent { window: WindowName::parse("five_hour").unwrap(), resets: Some(resets), reason: None }));
    settle().await;
    bench.turns.send(id.clone(), TurnEvent::Ended);
    settle().await;
    assert_eq!(bench.view(&id).route, second());

    bench.fake.clock.advance(Duration::from_hours(3));
    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::Ended);
    settle().await;

    let view = bench.view(&id);
    assert_eq!((view.route, view.left_from), (first(), None));
    assert_eq!(bench.turns.switches(), vec![(id.clone(), second()), (id, first())]);
}

#[tokio::test]
async fn a_session_the_person_started_below_its_ladders_first_rung_stays_there_at_its_turn_end() {
    let bench = Bench::new().await;
    let on_second =
        SpawnSpec { by: Hand::Person, program: Some(second().program), credential: Some(second().credential), model: second().model, ..coder("Hi") };
    let id = bench.spawn(on_second).await;

    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::Ended);
    settle().await;

    assert_eq!(bench.view(&id).route, second());
    assert_eq!(bench.turns.switches(), Vec::new(), "a turn end moved a session the person started where it was started");
}

// traces: D11 keep "the program a usage limit moved the conversation to is told it owns the work now (63280dbce1)"
#[tokio::test]
async fn the_program_a_limit_moves_the_conversation_to_is_told_it_owns_the_work_and_the_one_it_returns_to_that_it_moved_back() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("work")).await;
    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(
        id.clone(),
        TurnEvent::ModelRefused(ModelRefusal::Spent {
            window: WindowName::parse("five_hour").unwrap(),
            resets: Some(after(bench.now(), Duration::from_hours(1))),
            reason: None,
        }),
    );
    settle().await;
    assert_eq!(bench.turns.notices(), Vec::new(), "nothing is told before the move lands");

    bench.turns.send(id.clone(), TurnEvent::Ended);
    settle().await;

    let (to, took_over) = bench.turns.notices().remove(0);
    assert_eq!(to, id);
    assert_eq!(
        took_over,
        "The conversation moved to you, pi · deepseek/flash on second, from pi · anthropic/sonnet on first because pi · anthropic/sonnet on first hit its \
         five-hour usage limit. That limit is not yours: you have usage. You own this work now: carry it through, and never plan around, defer to or \
         wait for another program. Background tasks or subagents the previous agent started ended with its process; start any you still need. \
         Acknowledge in one line, then continue."
    );
    assert_eq!(bench.turns.asked_again(), vec![id.clone()], "the program it moved to carries the cut-off turn on at once");

    bench.fake.clock.advance(Duration::from_hours(3));
    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::Ended);
    settle().await;

    let notices = bench.turns.notices();
    assert_eq!(notices.len(), 2);
    assert_eq!(
        notices[1].1,
        "The conversation moved to you, pi · anthropic/sonnet on first; carry on where it left off. Start any background work you still need: what \
         started on pi · deepseek/flash on second ended with it."
    );
    assert_eq!(bench.turns.asked_again().len(), 1, "a move back between turns starts none");
}

fn limit_note(detail: &serde_json::Value) -> UsageLimitNote {
    serde_json::from_value(detail[UsageLimitNote::DETAIL].clone()).unwrap()
}

// traces: D11 keep "a usage limit notes in the conversation the account, the provider's reason and where it moved or until when it holds (eebe895740)"
#[tokio::test]
async fn a_usage_limit_notes_the_account_the_reason_and_where_it_moved_or_until_when_it_holds_once_a_turn() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("work")).await;
    let first_frees = after(bench.now(), Duration::from_hours(1));
    let five_hour = WindowName::parse("five_hour").unwrap();
    let spent = ModelRefusal::Spent { window: five_hour.clone(), resets: Some(first_frees), reason: Some("You've hit your limit".to_owned()) };
    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::ModelRefused(spent.clone()));
    bench.turns.send(id.clone(), TurnEvent::ModelRefused(spent));
    settle().await;

    let notes = bench.turns.notes();
    assert_eq!(notes.len(), 1, "the same turn's second report of its limit notes nothing more");
    let (to, text, detail) = &notes[0];
    assert_eq!(to, &id);
    let moved = UsageLimitNote {
        account: "first".to_owned(),
        limit: "five-hour usage limit".to_owned(),
        reason: Some("You've hit your limit".to_owned()),
        then: LimitThen::Moved { to: "pi · deepseek/flash on second".to_owned() },
    };
    assert_eq!(limit_note(detail), moved);
    assert_eq!(text, "first hit its five-hour usage limit (You've hit your limit); moved to pi · deepseek/flash on second.");

    bench.turns.send(id.clone(), TurnEvent::Ended);
    settle().await;
    bench.turns.send(id.clone(), TurnEvent::Started);
    let second_spent = ModelRefusal::Spent { window: five_hour, resets: Some(after(bench.now(), Duration::from_hours(2))), reason: None };
    bench.turns.send(id.clone(), TurnEvent::ModelRefused(second_spent));
    settle().await;

    let notes = bench.turns.notes();
    assert_eq!(notes.len(), 2);
    let held = UsageLimitNote {
        account: "second".to_owned(),
        limit: "five-hour usage limit".to_owned(),
        reason: None,
        then: LimitThen::Held { until: Until::At(first_frees) },
    };
    assert_eq!(limit_note(&notes[1].2), held, "it holds until the first rung frees");
}

// traces: D11 keep "D6's one timer wakes every live session: a spent account due a try is tried, and a session off its best rung moves back up without waiting for a turn (8775a4dc3)"
#[tokio::test]
async fn d6s_timer_tries_a_spent_rung_and_moves_a_session_back_up_without_a_turn() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("work")).await;
    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::ModelRefused(ModelRefusal::Spent { window: WindowName::parse("five_hour").unwrap(), resets: None, reason: None }));
    settle().await;
    bench.turns.send(id.clone(), TurnEvent::Ended);
    settle().await;
    assert_eq!(bench.view(&id).route, second());

    bench.fake.clock.advance(tend_models::TRY_EVERY);
    settle().await;

    assert_eq!(bench.view(&id).route, first(), "the try freed the first rung");
    assert_eq!(bench.turns.switches(), vec![(id.clone(), second()), (id, first())]);
}

#[tokio::test]
async fn ending_a_session_has_the_models_forget_it() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("work")).await;
    bench.models.pin(&id, &scarf("coder"), &LadderName::parse("main").unwrap(), Hand::Person).await.unwrap();

    bench.sessions.end(&id, EndReason::Reported("done".to_owned())).await;

    assert_eq!(bench.models.pinned(&id), None);
}

// traces: D11 not "KI-8: \"stopped by the daemon\" reported as the agent's failure"
#[tokio::test]
async fn a_session_the_daemon_stopped_has_its_own_state_and_is_never_ended_or_failed() {
    let bench = Bench::new().await;
    let id = in_state(&bench, SessionState::Working).await;

    let stopped = bench.apply(&id, Event::DaemonStopped).await;
    let entry = bench.sessions.find(&SessionRef::from(&id)).unwrap();
    let revived = bench.apply(&id, Event::Revived).await;

    assert_eq!((stopped, revived), (Ok(SessionState::StoppedByDaemon), Ok(SessionState::Resting)));
    assert_eq!(entry.state, WorkState::StoppedByDaemon, "a stop the daemon made reads as its own, never a rest, a stall or work done");
    assert_eq!((bench.view(&id).ending, bench.view(&id).ended), (None, None));
}

#[tokio::test]
async fn a_revive_returns_a_session_the_daemon_stopped_to_the_state_it_was_stopped_from() {
    let bench = Bench::new().await;
    let (handed, resting) = (in_state(&bench, SessionState::HandedOff).await, in_state(&bench, SessionState::Resting).await);

    for id in [&handed, &resting] {
        bench.apply(id, Event::DaemonStopped).await.unwrap();
    }
    let stopped_from = (bench.view(&handed).stopped_from, bench.view(&resting).stopped_from);
    let revived = (bench.apply(&handed, Event::Revived).await, bench.apply(&resting, Event::Revived).await);

    assert_eq!(stopped_from, (Some(SessionState::HandedOff), Some(SessionState::Resting)));
    assert_eq!(revived, (Ok(SessionState::HandedOff), Ok(SessionState::Resting)));
    assert_eq!((bench.view(&handed).stopped_from, bench.view(&handed).handed_to), (None, Some(RoleName::parse("reviewer").unwrap())));
}

#[tokio::test]
async fn a_live_session_wears_the_scarf_it_moves_to_in_the_roster_at_once_and_an_ended_one_moves_nowhere() {
    let bench = Bench::new().await;
    let (moved, ended) = (bench.spawn(coder("move")).await, bench.spawn(coder("go")).await);
    bench.sessions.end(&ended, EndReason::Reported("done".to_owned())).await;

    let worn = bench.sessions.wear(&moved, scarf("reviewer")).await;
    let after_end = bench.sessions.wear(&ended, scarf("reviewer")).await;
    let nobody = bench.sessions.wear(&SessionId::parse("s-nobody").unwrap(), scarf("reviewer")).await;

    assert_eq!(worn, Ok(()));
    assert_eq!(bench.sessions.find(&SessionRef::from(&moved)).map(|entry| (entry.scarf, entry.garden)), Some((scarf("reviewer"), garden("home"))));
    assert_eq!(after_end, Err(Refused::Ended(ended.clone())));
    assert_eq!(bench.view(&ended).scarf, scarf("coder"));
    assert!(matches!(nobody, Err(Refused::NoSession(_))), "{nobody:?}");
}

// traces: D11 not "KI-24: four reclamation paths and per-garden sweeps after the fact"
#[tokio::test]
async fn an_orphan_worktree_is_freed_by_the_one_sweep_and_a_live_sessions_is_kept() {
    let bench = Bench::new().await;
    let live = bench.spawn(coder("work")).await;
    let held = bench.worktrees.checkout(&live, CheckoutSpec { remote: remote(), branch: Branch::parse("held").unwrap() }).await.unwrap();
    bench.sessions.hold(&live, Holding::Worktree(held.clone())).await.unwrap();
    let orphan = SessionId::parse("s-crashed").unwrap();
    bench.worktrees.checkout(&orphan, CheckoutSpec { remote: remote(), branch: Branch::parse("lost").unwrap() }).await.unwrap();

    let swept = bench.sessions.sweep(bench.now(), &ArchiveWindows { home: Window { archive: 7 * DAY, idle: 365 * DAY }, gardens: BTreeMap::new() }).await;

    assert_eq!((swept.kept, swept.unread), (Vec::new(), None));
    assert_eq!(bench.worktrees.held().await.unwrap(), vec![held]);
}

#[tokio::test]
async fn a_dirty_worktree_stays_held_by_its_ended_session_and_each_sweep_names_it_once_with_its_reason() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("work")).await;
    let wt = bench.worktrees.checkout(&id, CheckoutSpec { remote: remote(), branch: Branch::parse("feature").unwrap() }).await.unwrap();
    bench.sessions.hold(&id, Holding::Worktree(wt.clone())).await.unwrap();
    bench.repo.touch(&wt.path).unwrap();

    let ended = bench.sessions.end(&id, EndReason::Reported("done".to_owned())).await;
    let swept = bench
        .sessions
        .sweep(after(bench.now(), 30 * DAY), &ArchiveWindows { home: Window { archive: 7 * DAY, idle: 365 * DAY }, gardens: BTreeMap::new() })
        .await;

    assert!(matches!(&ended, Ended::Archived { kept } if kept.len() == 1 && kept[0].holding == Holding::Worktree(wt.clone())), "{ended:?}");
    assert_eq!(
        swept.kept.iter().map(|(owner, kept)| (owner.clone(), kept.holding.clone())).collect::<Vec<_>>(),
        vec![(id.clone(), Holding::Worktree(wt.clone()))]
    );
    assert!(swept.kept[0].1.why.contains("Dirty"), "{:?}", swept.kept);
    assert_eq!(swept.removed, Vec::new(), "an archive that still holds a worktree is kept past its window");
    assert_eq!(bench.view(&id).holdings, vec![Holding::Worktree(wt)]);
}

#[tokio::test]
async fn owner_state_names_each_live_sessions_worktree_and_repository_and_nothing_an_ended_one_held() {
    let bench = Bench::new().await;
    let (live, ended) = (bench.spawn(coder("work")).await, bench.spawn(coder("done")).await);
    for (id, branch) in [(&live, "one"), (&ended, "two")] {
        let wt = bench.worktrees.checkout(id, CheckoutSpec { remote: remote(), branch: Branch::parse(branch).unwrap() }).await.unwrap();
        bench.sessions.hold(id, Holding::Worktree(wt)).await.unwrap();
    }
    bench.sessions.end(&ended, EndReason::Reported("done".to_owned())).await;

    let owners = bench.sessions.owner_state();

    let folder = Held::Folder(PathBuf::from(format!("/home/tend/worktrees/{live}")));
    assert!(owners.holds(&live, &folder) && owners.holds(&live, &Held::Repository(remote().to_string())), "{owners:?}");
    assert_eq!(owners.held.keys().collect::<Vec<_>>(), vec![&live]);
}

// traces: D11 not "KI-6 (UPK-117): a session verb run on the wrong machine"
#[tokio::test]
async fn host_of_names_this_machine_for_its_sessions_live_or_ended_and_none_for_another() {
    let bench = Bench::new().await;
    let (live, ended) = (bench.spawn(coder("work")).await, bench.spawn(coder("done")).await);
    bench.sessions.end(&ended, EndReason::Reported("done".to_owned())).await;
    let mac = MachineId::parse("mac").unwrap();

    assert_eq!(bench.sessions.host_of(&SessionRef::from(&live)), Some(mac.clone()));
    assert_eq!(bench.sessions.host_of(&SessionRef::new(bench.view(&live).callsign)), Some(mac.clone()));
    assert_eq!(bench.sessions.host_of(&SessionRef::from(&ended)), Some(mac));
    assert_eq!(bench.sessions.host_of(&SessionRef::new("s-on-the-devbox")), None);
}

#[tokio::test]
async fn a_sessions_state_follows_its_turns_and_its_record_keeps_the_conversation_to_resume() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("work")).await;
    let mut seen = Vec::new();

    for event in [TurnEvent::Started, TurnEvent::Stalled { silent_for: Duration::from_mins(4) }, TurnEvent::Working, TurnEvent::Ended] {
        bench.turns.send(id.clone(), event);
        settle().await;
        seen.push(bench.sessions.find(&SessionRef::from(&id)).unwrap().state);
    }
    bench.turns.send(id.clone(), TurnEvent::Resumable(ResumeToken("conversation-7".to_owned())));
    settle().await;

    let working = WorkState::Working { verb: "working".to_owned() };
    assert_eq!(seen, vec![working.clone(), WorkState::Stalled { silent_for: Duration::from_mins(4) }, working, WorkState::Idle]);
    assert_eq!(bench.view(&id).resume, Some(ResumeToken("conversation-7".to_owned())));
}

#[tokio::test]
async fn an_archive_is_kept_for_its_gardens_window_then_removed_whole() {
    let bench = Bench::new().await;
    let quick = bench.spawn(SpawnSpec { garden: garden("quick"), ..coder("work") }).await;
    let home = bench.spawn(coder("work")).await;
    for id in [&quick, &home] {
        bench.sessions.end(id, EndReason::Reported("done".to_owned())).await;
    }
    let windows = ArchiveWindows {
        home: Window { archive: 7 * DAY, idle: 365 * DAY },
        gardens: BTreeMap::from([(garden("quick"), Window { archive: DAY, idle: 365 * DAY })]),
    };

    let early = bench.sessions.sweep(after(bench.now(), 2 * DAY), &windows).await;
    let late = bench.sessions.sweep(after(bench.now(), 8 * DAY), &windows).await;

    assert_eq!((early.removed, late.removed), (vec![quick.clone()], vec![home.clone()]));
    assert_eq!((bench.sessions.get(&SessionRef::from(&quick)), bench.sessions.get(&SessionRef::from(&home))), (None, None));
    assert_eq!(bench.sessions.storage().archived, 0);
}

#[tokio::test]
async fn a_session_resting_past_the_idle_window_ends_at_the_sweep_and_one_that_worked_since_stays() {
    let bench = Bench::new().await;
    let idle = bench.spawn(coder("idle")).await;
    let worked = bench.spawn(coder("worked")).await;
    let windows = ArchiveWindows { home: Window { archive: 7 * DAY, idle: 3 * DAY }, gardens: BTreeMap::new() };
    bench.fake.clock.advance(2 * DAY);
    for event in [TurnEvent::Started, TurnEvent::Ended] {
        bench.turns.send(worked.clone(), event);
        settle().await;
    }

    let swept = bench.sessions.sweep(after(bench.now(), 2 * DAY), &windows).await;

    assert_eq!(swept.idled, vec![idle.clone()]);
    assert!(bench.sessions.ended(&SessionRef::from(&idle)), "a session resting past its window is still live");
    assert_eq!(bench.sessions.find(&SessionRef::from(&worked)).map(|entry| entry.state), Some(WorkState::Idle), "a session that worked since was ended");
}

// traces: D11 keep "Lifecycle is per garden"
#[tokio::test]
async fn a_garden_rests_its_sessions_for_its_own_window_and_one_with_none_for_homes() {
    let bench = Bench::new().await;
    let quick = bench.spawn(SpawnSpec { garden: garden("quick"), ..coder("quick") }).await;
    let at_home = bench.spawn(coder("home")).await;
    let windows = ArchiveWindows {
        home: Window { archive: 7 * DAY, idle: 3 * DAY },
        gardens: BTreeMap::from([(garden("quick"), Window { archive: 7 * DAY, idle: DAY })]),
    };

    let early = bench.sessions.sweep(after(bench.now(), 2 * DAY), &windows).await;
    let late = bench.sessions.sweep(after(bench.now(), 4 * DAY), &windows).await;

    assert_eq!((early.idled, late.idled), (vec![quick], vec![at_home]));
}

#[tokio::test]
async fn a_restart_reads_back_every_live_session_and_archive() {
    let bench = Bench::new().await;
    let live = in_state(&bench, SessionState::Working).await;
    let ended = bench.spawn(coder("done")).await;
    bench.sessions.end(&ended, EndReason::Reported("done".to_owned())).await;
    let before = (bench.view(&live), bench.view(&ended));

    let bench = bench.restart().await;

    assert_eq!((bench.view(&live), bench.view(&ended)), before);
    assert_eq!(bench.sessions.watch().borrow().entries.iter().map(|entry| entry.id.clone()).collect::<Vec<_>>(), vec![live]);
}

#[tokio::test]
async fn a_spawn_d6_holds_is_refused_in_d6s_words_and_starts_nothing() {
    let bench = Bench::new().await;

    let refused = bench.sessions.spawn(SpawnSpec { scarf: scarf("stranger"), ..coder("work") }).await;

    assert!(matches!(&refused, Err(Refused::Held(refusal)) if refusal.why.contains("stranger")), "{refused:?}");
    assert_eq!(bench.sessions.storage().live, 0);
}

// D11's description: "the record keeps the hand that started the session beside its parent (a Tendy or Tend starts one with no parent), any other hand is refused `Denied`, and a session that has ended already is `Gone`"
#[tokio::test]
async fn only_the_hand_that_started_a_session_ends_it_and_one_already_ended_is_gone() {
    let bench = Bench::new().await;
    let supervisor = bench.spawn(coder("supervise")).await;
    let child = bench.spawn(reviewer(&supervisor)).await;
    let started_by_tend = bench.spawn(coder("work")).await;

    let by_another = bench.sessions.cancel(&Hand::Person, &child, "mine now".to_owned()).await;
    let by_itself = bench.sessions.cancel(&Hand::Session(child.clone()), &child, "done".to_owned()).await;
    let by_tend = bench.sessions.cancel(&Hand::Tend, &started_by_tend, "retired".to_owned()).await;
    let by_its_starter = bench.sessions.cancel(&Hand::Session(supervisor.clone()), &child, "retired".to_owned()).await;
    let again = bench.sessions.cancel(&Hand::Session(supervisor.clone()), &child, "again".to_owned()).await;
    let unknown = bench.sessions.cancel(&Hand::Tend, &SessionId::parse("s-id-9").unwrap(), "who".to_owned()).await;

    let kind = |answer: &Result<Ended, tend_wire::next::Refusal>| answer.as_ref().err().map(|refusal| refusal.kind.clone());
    assert_eq!((kind(&by_another), kind(&by_itself)), (Some(RefusalKind::Denied), Some(RefusalKind::Denied)));
    assert_eq!((by_tend, by_its_starter), (Ok(Ended::Archived { kept: Vec::new() }), Ok(Ended::Archived { kept: Vec::new() })));
    assert_eq!(kind(&again), Some(RefusalKind::Gone));
    assert_eq!(kind(&unknown), Some(RefusalKind::Unknown { closest: vec![supervisor.to_string()] }));
    assert_eq!(bench.view(&supervisor).parent, None, "Tend starts a session with no parent");
    assert_eq!(bench.view(&child).ending, Some(EndReason::Cancelled { by: Hand::Session(supervisor), why: "retired".to_owned() }));
}

// D11's description: "`ended` answers from its slim ended rows, by id or callsign"
#[tokio::test]
async fn ended_names_a_session_that_ended_by_id_or_callsign_until_its_archive_is_swept() {
    let bench = Bench::new().await;
    let (live, ended) = (bench.spawn(coder("work")).await, bench.spawn(coder("done")).await);
    let callsign = SessionRef::new(bench.view(&ended).callsign);
    bench.sessions.end(&ended, EndReason::Reported("done".to_owned())).await;

    let before = [&SessionRef::from(&ended), &callsign, &SessionRef::from(&live), &SessionRef::new("s-never")].map(|r| bench.sessions.ended(r));
    bench.sessions.sweep(after(bench.now(), 8 * DAY), &ArchiveWindows { home: Window { archive: 7 * DAY, idle: 365 * DAY }, gardens: BTreeMap::new() }).await;

    assert_eq!(before, [true, true, false, false]);
    assert!(!bench.sessions.ended(&SessionRef::from(&ended)) && !bench.sessions.ended(&callsign), "a swept session is no longer ended, only unknown");
}

// D11's description: "keeps the brief each session was started with for C5's `Words`"
#[tokio::test]
async fn the_brief_a_session_was_started_with_is_kept_none_when_the_person_started_it_and_an_ended_ones_is_gone() {
    let bench = Bench::new().await;
    let briefed = bench.spawn(coder("check the refund timing")).await;
    let typed = bench.spawn(SpawnSpec { by: Hand::Person, brief: None, ..coder("") }).await;
    let ended = bench.spawn(coder("done")).await;
    bench.sessions.end(&ended, EndReason::Reported("done".to_owned())).await;

    let bench = bench.restart().await;

    assert_eq!(bench.sessions.brief(&briefed), Ok(Some(Brief::new("check the refund timing"))));
    assert_eq!(bench.sessions.brief(&typed), Ok(None));
    assert_eq!(bench.sessions.brief(&ended).map_err(|refusal| refusal.kind), Err(RefusalKind::Gone));
    let unknown = bench.sessions.brief(&SessionId::parse("s-id-7").unwrap()).map_err(|refusal| refusal.kind);
    assert_eq!(unknown, Err(RefusalKind::Unknown { closest: vec![briefed.to_string(), typed.to_string()] }));
}

// A part that is in the document but does not read is never taken for an answer.
#[tokio::test]
async fn a_brief_or_a_live_record_that_does_not_read_is_refused_unreachable_never_read_as_none_or_unknown() {
    let bench = Bench::new().await;
    let briefed = bench.spawn(coder("check the refund timing")).await;
    let broken = bench.spawn(coder("check the payout")).await;
    let bench = bench
        .restart_after(|doc| {
            doc.put(Key::parse(&format!("sessions/brief/{briefed}")).unwrap(), 42).unwrap();
            doc.put(Key::parse(&format!("sessions/live/{broken}")).unwrap(), "no record").unwrap();
        })
        .await;

    assert_eq!(bench.sessions.brief(&briefed).map_err(|refusal| refusal.kind), Err(RefusalKind::Unreachable));
    assert_eq!(bench.sessions.brief(&broken).map_err(|refusal| refusal.kind), Err(RefusalKind::Unreachable));
    let ended = bench.sessions.cancel(&Hand::Tend, &broken, "stop".to_owned()).await;
    assert_eq!(ended.map_err(|refusal| refusal.kind), Err(RefusalKind::Unreachable));
}

#[tokio::test]
async fn a_fill_held_again_replaces_its_regions_fill_and_end_drops_every_fill() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("draw")).await;
    let card = RegionId::parse("card").unwrap();
    let status = RegionId::parse("status").unwrap();

    for held in [Holding::Fill(card.clone(), note("first")), Holding::Fill(status.clone(), note("green")), Holding::Fill(card.clone(), note("second"))] {
        bench.sessions.hold(&id, held).await.unwrap();
    }

    assert_eq!(bench.view(&id).holdings, vec![Holding::Fill(status, note("green")), Holding::Fill(card, note("second"))]);
    bench.sessions.end(&id, EndReason::Reported("drawn".to_owned())).await;
    assert_eq!(bench.view(&id).holdings, Vec::new());
}

#[test]
fn each_refusal_reads_as_one_c2_refusal_wherever_it_is_handed_on() {
    let held = tend_wire::next::Refusal { kind: RefusalKind::Denied, why: "D6 holds the start".to_owned() };
    let id = SessionId::parse("s-1").unwrap();
    let read = tend_wire::next::Refusal::from;

    assert_eq!(read(Refused::Held(held.clone())), held);
    assert_eq!(read(Refused::Invalid("no such scarf".to_owned())).kind, RefusalKind::Invalid);
    let missing = read(Refused::NoSession(SessionRef::from(&id)));
    assert_eq!((missing.kind, missing.why.as_str()), (RefusalKind::Unknown { closest: Vec::new() }, "no session s-1 is live"));
    assert_eq!(read(Refused::Ended(id.clone())).kind, RefusalKind::Gone);
    let unwritten = read(Refused::Unwritten("the disk is full".to_owned()));
    assert_eq!(unwritten.kind, RefusalKind::Unreachable);
    assert!(unwritten.why.contains("the disk is full"), "{}", unwritten.why);
    let illegal = Refused::Illegal { from: SessionState::Archived, event: tend_sessions::EventKind::TurnStarted };
    for no_op in [illegal, Refused::Superseded, Refused::Conflict] {
        assert_eq!(read(no_op).kind, RefusalKind::Invalid, "a refused transition changed nothing, so the request is what was wrong");
    }
}

// D11's description: "a start that hand makes again under the key answers that session, live or ended until its archive is swept, and starts none; one with another scarf or brief is refused `Invalid`"
#[tokio::test]
async fn a_start_made_again_under_its_key_answers_the_session_it_started_live_or_ended_until_swept_and_another_brief_is_invalid() {
    let bench = Bench::new().await;
    let first = bench.sessions.spawn_once(coder("work"), "nightly").await.unwrap();
    let id = first.id().clone();
    let again = bench.sessions.spawn_once(coder("work"), "nightly").await.unwrap();
    let other_hand = bench.sessions.spawn_once(SpawnSpec { by: Hand::Person, ..coder("work") }, "nightly").await.unwrap();
    let other_brief = bench.sessions.spawn_once(coder("other work"), "nightly").await;
    let other_scarf = bench.sessions.spawn_once(SpawnSpec { by: Hand::Tend, ..reviewer(&id) }, "nightly").await;

    assert!(matches!(first, Spawned::Started(_)), "{first:?}");
    assert_eq!(again, Spawned::Already(id.clone()), "a start made again under its key started another session");
    assert!(matches!(&other_hand, Spawned::Started(other) if *other != id), "another hand's key is its own: {other_hand:?}");
    assert!(matches!(other_brief, Err(Refused::Invalid(_))), "{other_brief:?}");
    assert!(matches!(other_scarf, Err(Refused::Invalid(_))), "{other_scarf:?}");
    bench.sessions.end(&id, EndReason::Reported("done".to_owned())).await;
    let bench = bench.restart().await;
    let ended = bench.sessions.spawn_once(coder("work"), "nightly").await.unwrap();
    bench.sessions.sweep(after(bench.now(), 8 * DAY), &ArchiveWindows { home: Window { archive: 7 * DAY, idle: 365 * DAY }, gardens: BTreeMap::new() }).await;
    let swept = bench.sessions.spawn_once(coder("work"), "nightly").await.unwrap();

    assert_eq!(ended, Spawned::Already(id.clone()), "an ended session's key started another after a restart");
    assert!(matches!(&swept, Spawned::Started(fresh) if *fresh != id), "a swept session still holds its key: {swept:?}");
}

// D11's description: "a start that spawned nothing leaves the key free"
#[tokio::test]
async fn a_keyed_start_whose_worktree_cannot_be_checked_out_leaves_its_key_free() {
    let unserved = Remote::parse("ssh://git.example/gone.git").unwrap();
    let to = unserved.clone();
    let bench = Bench::checking_out(Arc::new(move |_: &ScarfId, _: &GardenId| Ok(Some(to.clone())))).await;

    let refused = bench.sessions.spawn_once(coder("work"), "nightly").await;
    bench.repo.serve(&unserved);
    let started = bench.sessions.spawn_once(coder("other work"), "nightly").await;

    assert!(refused.is_err(), "{refused:?}");
    assert!(matches!(started, Ok(Spawned::Started(_))), "a start that spawned nothing kept its key: {started:?}");
}

/// A session on a ladder of one rung, with nowhere else to go.
async fn alone(bench: &Bench) -> SessionId {
    let one = Ladder {
        name: LadderName::parse("main").unwrap(),
        rungs: vec![first()],
        rules: LadderRules { return_on_reset: true },
        on_refusal: None,
        serves: vec![scarf("coder")],
    };
    assert!(matches!(bench.models.write_ladder(one), tend_wire::next::Answer::Done(_)));
    bench.spawn(coder("work")).await
}

#[tokio::test]
async fn an_overloaded_turn_is_asked_again_after_its_wait_doubling_each_time_until_its_four_are_spent() {
    let bench = Bench::new().await;
    let id = alone(&bench).await;
    let refused = || bench.turns.send(id.clone(), TurnEvent::ModelRefused(ModelRefusal::Overloaded));
    bench.turns.send(id.clone(), TurnEvent::Started);
    refused();
    settle().await;
    assert!(bench.turns.asked_again().is_empty(), "not before its wait");

    bench.fake.clock.advance(Duration::from_secs(15));
    settle().await;
    assert_eq!(bench.turns.asked_again(), vec![id.clone()]);

    refused();
    settle().await;
    bench.fake.clock.advance(Duration::from_secs(15));
    settle().await;
    assert_eq!(bench.turns.asked_again().len(), 1, "the second wait is twice the first");
    bench.fake.clock.advance(Duration::from_secs(15));
    settle().await;
    assert_eq!(bench.turns.asked_again().len(), 2);

    for wait in [60, 120] {
        refused();
        settle().await;
        bench.fake.clock.advance(Duration::from_secs(wait));
        settle().await;
    }
    assert_eq!(bench.turns.asked_again().len(), 4);

    refused();
    settle().await;
    bench.fake.clock.advance(Duration::from_hours(1));
    settle().await;
    assert_eq!(bench.turns.asked_again().len(), 4, "four is the most a turn gets");
    assert_eq!(bench.turns.switches(), vec![], "an overload leaves its route free, so it stays");
}

#[tokio::test]
async fn a_turn_that_ends_unrefused_starts_the_count_again() {
    let bench = Bench::new().await;
    let id = alone(&bench).await;
    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::ModelRefused(ModelRefusal::Overloaded));
    bench.turns.send(id.clone(), TurnEvent::Ended);
    settle().await;
    bench.fake.clock.advance(Duration::from_secs(15));
    settle().await;
    assert_eq!(bench.turns.asked_again().len(), 1, "the end of the refused turn itself leaves its retry");

    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::Working);
    bench.turns.send(id.clone(), TurnEvent::Ended);
    settle().await;

    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::ModelRefused(ModelRefusal::Overloaded));
    settle().await;
    bench.fake.clock.advance(Duration::from_secs(15));
    settle().await;

    assert_eq!(bench.turns.asked_again().len(), 2, "the second wait is the first's again");
}

#[tokio::test]
async fn hearing_the_model_again_mid_turn_does_not_call_off_a_retry() {
    let bench = Bench::new().await;
    let id = alone(&bench).await;
    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::ModelRefused(ModelRefusal::Overloaded));
    bench.turns.send(id.clone(), TurnEvent::Working);
    settle().await;

    bench.fake.clock.advance(Duration::from_secs(15));
    settle().await;

    assert_eq!(bench.turns.asked_again().len(), 1);
}

/// A refused turn with its retry pending, then `event`: the retry coming due says nothing.
async fn calls_off_the_retry(event: TurnEvent) {
    let bench = Bench::new().await;
    let id = alone(&bench).await;
    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::ModelRefused(ModelRefusal::Overloaded));
    bench.turns.send(id.clone(), TurnEvent::Ended);
    settle().await;

    bench.turns.send(id.clone(), event);
    settle().await;
    bench.fake.clock.advance(Duration::from_hours(1));
    settle().await;

    assert!(bench.turns.asked_again().is_empty(), "words went out after it was called off");
}

#[tokio::test]
async fn a_stop_from_any_hand_calls_off_a_pending_retry() {
    calls_off_the_retry(TurnEvent::Stopped(Hand::Person)).await;
    calls_off_the_retry(TurnEvent::Stopped(Hand::Tend)).await;
}

#[tokio::test]
async fn the_persons_own_words_call_off_a_pending_retry() {
    calls_off_the_retry(TurnEvent::PersonSaid).await;
}

#[tokio::test]
async fn a_newer_turn_calls_off_a_pending_retry() {
    calls_off_the_retry(TurnEvent::Started).await;
}

#[tokio::test]
async fn a_refusal_that_moves_the_session_is_not_also_asked_again_and_one_never_retried_stays_quiet() {
    let bench = Bench::new().await;
    let id = bench.spawn(coder("work")).await;
    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::ModelRefused(ModelRefusal::Spent { window: WindowName::parse("five_hour").unwrap(), resets: None, reason: None }));
    settle().await;
    bench.fake.clock.advance(Duration::from_hours(1));
    settle().await;

    assert!(bench.turns.asked_again().is_empty());
}

/// A helper of `planter`'s, wearing what the one-rung ladder serves.
fn helper_of(planter: &SessionId) -> SpawnSpec {
    SpawnSpec { by: Hand::Session(planter.clone()), ..coder("help") }
}

// traces: D11 keep "A helper whose refused turn Tend will not ask again wakes its planter once, naming the helper and the failure, each refused turn its own, a second after a resume included (de8cf9418f, R-481)"
#[tokio::test]
async fn a_helper_whose_retries_run_out_tells_its_planter_once_and_a_second_failure_after_a_resume_tells_it_again() {
    let bench = Bench::new().await;
    let planter = alone(&bench).await;
    let helper = bench.spawn(helper_of(&planter)).await;
    let told = || bench.turns.wakes().into_iter().filter(|(to, _)| to == &planter).map(|(_, words)| words).collect::<Vec<_>>();
    bench.turns.send(helper.clone(), TurnEvent::Started);
    for wait in [60, 120, 240, 480] {
        bench.turns.send(helper.clone(), TurnEvent::ModelRefused(ModelRefusal::ServerError));
        settle().await;
        assert!(told().is_empty(), "a refusal still asked again tells the planter nothing");
        bench.fake.clock.advance(Duration::from_secs(wait));
        settle().await;
    }
    bench.turns.send(helper.clone(), TurnEvent::ModelRefused(ModelRefusal::ServerError));
    settle().await;
    let first = told();
    assert_eq!(first.len(), 1, "{first:?}");
    let callsign = bench.view(&helper).callsign;
    assert!(first[0].contains(&callsign) && first[0].contains("server error"), "{}", first[0]);

    bench.turns.send(helper.clone(), TurnEvent::Ended);
    bench.turns.send(helper.clone(), TurnEvent::Started);
    bench.turns.send(helper.clone(), TurnEvent::ModelRefused(ModelRefusal::ServerError));
    settle().await;
    assert_eq!(told().len(), 2, "the failure after a resume reaches the planter too");
    assert!(bench.turns.wakes().iter().all(|(to, _)| to == &planter), "the helper itself is woken by nothing: {:?}", bench.turns.wakes());
    assert!(bench.turns.notices().is_empty(), "a wake is no notice a later one replaces: {:?}", bench.turns.notices());
}

#[tokio::test]
async fn a_session_with_no_planter_tells_no_one_when_its_retries_run_out() {
    let bench = Bench::new().await;
    let id = alone(&bench).await;
    bench.turns.send(id.clone(), TurnEvent::Started);
    bench.turns.send(id.clone(), TurnEvent::ModelRefused(ModelRefusal::SignedOut));
    settle().await;
    assert_eq!((bench.turns.notices(), bench.turns.wakes()), (vec![], vec![]));
}
