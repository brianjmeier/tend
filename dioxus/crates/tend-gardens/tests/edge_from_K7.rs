#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K7's edge D11 -> D20, written from D20's card and K11's ledger: what D11 needs of gardens. A
//! session D20 starts wears the scarf and garden it was started for, carries the work as its brief
//! and is the starting hand's to end; ending a garden ends its sessions through D11's `end` and no
//! other, leaves nothing of it a start can land in, and revives a holder only through D11's table.
//! Built on the real D11 over D1 in memory, D15 on `FakeRepo`, D6 with one ladder, C6's fakes.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use tend_gardens::{ERRANDS, Gardens, NewGarden, Resolved};
use tend_models::{Account, Catalog, Catalogs, CredentialSetup, Ladder, LadderName, LadderRules, Models, Setup};
use tend_programs::{Credential, CredentialName, FakeTurnEvents, ModelId, ProgramName, Route};
use tend_registry::Registry;
use tend_repo::FakeRepo;
use tend_sdk::{Brief, Scarf, SessionLookup, SessionRef};
use tend_sessions::{EndReason, Event, Parts, SessionState, Sessions};
use tend_state::Writer;
use tend_terminal::FakeTerminal;
use tend_wire::next::{Answer, GardenId, Hand, RefusalKind, RoleName, ScarfId, SessionId, TemplateId};
use tend_worktrees::{Root, Worktrees};
use tend_world::{BoxFuture, Bytes, FakeWorld, FileKind, Files, Lock, LockFault, MachineId, MemFiles};

const SCARVES: [&str; 3] = ["coder", "mender", "steward"];

fn scarf(name: &str) -> ScarfId {
    ScarfId::parse(name).unwrap()
}

fn garden(name: &str) -> GardenId {
    GardenId::parse(name).unwrap()
}

fn role(name: &str) -> RoleName {
    RoleName::parse(name).unwrap()
}

fn worn(name: &str) -> Scarf {
    Scarf {
        id: scarf(name),
        code_only: false,
        tools: Vec::new(),
        rules: Vec::new(),
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("agent"),
    }
}

fn route() -> Route {
    Route {
        program: ProgramName::parse("pi").unwrap(),
        credential: Credential::Tag(CredentialName::parse("first").unwrap()),
        model: Some(ModelId::parse("anthropic/sonnet").unwrap()),
        effort: None,
    }
}

struct NoCatalog;

impl Catalogs for NoCatalog {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>> {
        async { Ok(Catalog::default()) }.boxed()
    }
}

/// In-memory files that refuse every write whose bytes hold `refusing`, as a disk refusing one
/// commit and taking the next would.
struct Disk {
    inner: Arc<MemFiles>,
    refusing: Mutex<Option<Vec<u8>>>,
}

impl Disk {
    fn refuses(&self, b: &[u8]) -> bool {
        let refusing = self.refusing.lock().unwrap();
        refusing.as_ref().is_some_and(|marker| b.windows(marker.len()).any(|w| w == marker.as_slice()))
    }

    fn refused<'a>() -> BoxFuture<'a, io::Result<()>> {
        futures::future::ready(Err(io::Error::new(io::ErrorKind::StorageFull, "the disk refused it"))).boxed()
    }
}

impl Files for Disk {
    fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>> {
        self.inner.read(p)
    }

    fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        if self.refuses(&b) { Disk::refused() } else { self.inner.write_atomic(p, b) }
    }

    fn write_private(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        if self.refuses(&b) { Disk::refused() } else { self.inner.write_private(p, b) }
    }

    fn create_dir_all(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.inner.create_dir_all(p)
    }

    fn symlink(&self, original: &Path, link: &Path) -> BoxFuture<'_, io::Result<()>> {
        Files::symlink(&*self.inner, original, link)
    }

    fn list(&self, p: &Path) -> BoxFuture<'_, io::Result<Vec<PathBuf>>> {
        self.inner.list(p)
    }

    fn rename(&self, from: &Path, to: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.inner.rename(from, to)
    }

    fn remove(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.inner.remove(p)
    }

    fn kind(&self, p: &Path) -> BoxFuture<'_, io::Result<FileKind>> {
        self.inner.kind(p)
    }

    fn canonicalize(&self, p: &Path) -> BoxFuture<'_, io::Result<PathBuf>> {
        self.inner.canonicalize(p)
    }

    fn lock(&self, p: &Path, holder: &str) -> BoxFuture<'_, Result<Lock, LockFault>> {
        self.inner.lock(p, holder)
    }
}

struct Bench {
    _fake: FakeWorld,
    disk: Arc<Disk>,
    sessions: Arc<Sessions>,
    gardens: Gardens,
}

impl Bench {
    async fn new() -> Bench {
        let fake = FakeWorld::new();
        let disk = Arc::new(Disk { inner: fake.files.clone(), refusing: Mutex::default() });
        let mut world = fake.world.clone();
        world.files = disk.clone();
        let worktrees = Arc::new(Worktrees::new(Arc::new(FakeRepo::default()), Root::parse(Path::new("/home/tend/worktrees")).unwrap()));
        let ladder = Ladder {
            name: LadderName::parse("main").unwrap(),
            rungs: vec![route()],
            rules: LadderRules { return_on_reset: true },
            on_refusal: None,
            serves: SCARVES.map(scarf).to_vec(),
        };
        let setup =
            Setup { credentials: vec![CredentialSetup { account: Account::of(&route()), resets: Vec::new() }], ladders: vec![ladder], fences: BTreeMap::new() };
        let models = Arc::new(Models::open(world.clone(), PathBuf::from("/data/models.json"), setup, Arc::new(NoCatalog)).await.unwrap());
        let (writer, _) = Writer::open(Path::new("/data/state"), &world).await.unwrap();
        let writer = Arc::new(writer);
        let sessions = Arc::new(Sessions::new(Parts {
            world,
            writer: writer.clone(),
            machine: MachineId::parse("mac").unwrap(),
            worktrees,
            models,
            terminal: Arc::new(FakeTerminal::default()),
            turns: Arc::new(FakeTurnEvents::default()),
            launches: std::path::PathBuf::from("/data/launches"),
            never_idle: Default::default(),
            repositories: std::sync::Arc::new(|_: &tend_wire::next::ScarfId, _: &tend_wire::next::GardenId| Ok(None)),
        }));
        let book = Arc::new(Registry::new(Vec::new(), SCARVES.map(worn).to_vec()).unwrap());
        let gardens = Gardens::open(writer, sessions.clone(), book, vec![scarf("steward")], vec![scarf("steward")], BTreeMap::new()).await.unwrap();
        Bench { _fake: fake, disk, sessions, gardens }
    }

    /// `billing`, picking the coder and the mender, its `mender` role held in the mender scarf.
    async fn billing(&self) -> GardenId {
        let roles = BTreeMap::from([(role("mender"), scarf("mender"))]);
        let made = self
            .gardens
            .create(NewGarden {
                name: "billing".to_owned(),
                goal: "billing works".to_owned(),
                end_condition: Some("it ships".to_owned()),
                scarves: vec![scarf("coder"), scarf("mender")],
                roles,
            })
            .await;
        assert!(matches!(made, Answer::Done(_)), "{made:?}");
        garden("billing")
    }

    /// A coder started in `billing` from a draft, by `by`, with `first` as its first message.
    async fn started(&self, by: Hand, first: &str) -> SessionId {
        self.started_in(&garden("billing"), &scarf("coder"), by, first).await
    }

    async fn started_in(&self, g: &GardenId, worn: &ScarfId, by: Hand, first: &str) -> SessionId {
        let answer = self.gardens.start(g, worn, Brief::new(first), by).await;
        match &answer {
            Answer::Done(done) => SessionId::parse(done.fields()["started"].as_str().unwrap()).unwrap(),
            other => panic!("not started: {other:?}"),
        }
    }

    fn live(&self) -> Vec<SessionId> {
        self.sessions.watch().borrow().entries.iter().map(|entry| entry.id.clone()).collect()
    }

    fn state(&self, s: &SessionId) -> SessionState {
        self.sessions.get(&SessionRef::from(s)).unwrap().state
    }

    async fn stop(&self, s: &SessionId) {
        let read = self.sessions.get(&SessionRef::from(s)).unwrap().version;
        self.sessions.apply(s, read, Event::DaemonStopped).await.unwrap();
    }
}

fn refused(answer: &Answer) -> RefusalKind {
    match answer {
        Answer::Refused(refusal) => refusal.kind.clone(),
        other => panic!("not refused: {other:?}"),
    }
}

#[tokio::test]
async fn a_holder_a_hand_off_starts_wears_the_roles_scarf_in_the_named_garden_with_the_work_as_its_brief_and_no_parent() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;

    let resolved = bench.gardens.resolve(&billing, &role("mender"), &Brief::new("mend the invoice totals")).await.unwrap();

    let Resolved::Started(holder) = resolved else { panic!("not started: {resolved:?}") };
    let view = bench.sessions.get(&SessionRef::from(&holder)).unwrap();
    assert_eq!((view.garden, view.scarf, view.parent), (billing, scarf("mender"), None));
    assert_eq!(bench.sessions.brief(&holder).unwrap(), Some(Brief::new("mend the invoice totals")));
}

#[tokio::test]
async fn a_draft_started_in_a_garden_carries_its_first_message_as_the_brief_and_is_the_starting_hands_to_end() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;

    let s = bench.started(Hand::Person, "draw the billing plan").await;

    let view = bench.sessions.get(&SessionRef::from(&s)).unwrap();
    assert_eq!((view.garden, view.scarf), (billing, scarf("coder")));
    assert_eq!(bench.sessions.brief(&s).unwrap(), Some(Brief::new("draw the billing plan")));
    let other = bench.sessions.cancel(&Hand::Tend, &s, "not mine".to_owned()).await;
    assert_eq!(other.map(|_| ()).map_err(|refusal| refusal.kind), Err(RefusalKind::Denied));
    assert!(bench.sessions.cancel(&Hand::Person, &s, "done with it".to_owned()).await.is_ok());
    assert!(bench.sessions.ended(&SessionRef::from(&s)));
}

#[tokio::test]
async fn ending_a_garden_ends_each_of_its_sessions_through_d11_with_the_reason_given_a_stopped_one_too_and_no_other() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let working = bench.started(Hand::Person, "one").await;
    let stopped = bench.started(Hand::Person, "two").await;
    bench.stop(&stopped).await;
    let errand = bench.started_in(&ERRANDS, &scarf("steward"), Hand::Person, "elsewhere").await;
    let why = EndReason::Reported("billing shipped".to_owned());

    let answer = bench.gardens.end(&billing, why.clone()).await;

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    for s in [&working, &stopped] {
        assert!(bench.sessions.ended(&SessionRef::from(s)), "{s} still live");
        let view = bench.sessions.get(&SessionRef::from(s)).unwrap();
        assert_eq!((view.state, view.ending), (SessionState::Archived, Some(why.clone())));
    }
    assert_eq!(bench.live(), vec![errand]);
}

#[tokio::test]
async fn once_a_garden_ended_nothing_starts_in_it_by_draft_or_hand_off() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    bench.started(Hand::Person, "one").await;
    let ended = bench.gardens.end(&billing, EndReason::Reported("done".to_owned())).await;
    assert!(matches!(ended, Answer::Done(_)), "{ended:?}");

    let draft = bench.gardens.start(&billing, &scarf("coder"), Brief::new("again"), Hand::Person).await;
    let handed = bench.gardens.resolve(&billing, &role("mender"), &Brief::new("mend it")).await;

    assert!(matches!(refused(&draft), RefusalKind::Unknown { .. }), "{draft:?}");
    assert!(matches!(&handed, Err(refusal) if matches!(refusal.kind, RefusalKind::Unknown { .. })), "{handed:?}");
    assert_eq!(bench.live(), Vec::<SessionId>::new());
}

#[tokio::test]
async fn a_hand_off_to_a_holder_the_daemon_stopped_moves_it_back_to_resting_through_d11s_table_once() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let first = bench.gardens.resolve(&billing, &role("mender"), &Brief::new("mend it")).await.unwrap();
    let holder = first.holder().clone();
    bench.stop(&holder).await;

    let revived = bench.gardens.resolve(&billing, &role("mender"), &Brief::new("mend it again")).await.unwrap();
    let reached = bench.gardens.resolve(&billing, &role("mender"), &Brief::new("and again")).await.unwrap();

    assert_eq!(revived, Resolved::Revived(holder.clone()));
    assert_eq!(reached, Resolved::Reached(holder.clone()));
    assert_eq!(bench.state(&holder), SessionState::Resting);
    assert_eq!(bench.live(), vec![holder]);
}

#[tokio::test]
async fn a_hand_off_whose_holder_ended_leaves_the_ended_record_as_it_was_and_starts_one_new_holder() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let holder = bench.gardens.resolve(&billing, &role("mender"), &Brief::new("mend it")).await.unwrap().holder().clone();
    bench.sessions.end(&holder, EndReason::Reported("mended".to_owned())).await;
    let before = bench.sessions.get(&SessionRef::from(&holder)).unwrap();

    let resolved = bench.gardens.resolve(&billing, &role("mender"), &Brief::new("mend more")).await.unwrap();

    let Resolved::Replaced { holder: new, gone } = resolved else { panic!("not replaced: {resolved:?}") };
    assert_eq!(gone, holder);
    assert_eq!(bench.sessions.get(&SessionRef::from(&holder)), Some(before));
    assert_eq!(bench.live(), vec![new]);
}

#[tokio::test]
async fn binding_a_session_that_ended_is_refused_gone_and_one_nobody_has_is_unknown() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let s = bench.started(Hand::Person, "one").await;
    bench.sessions.end(&s, EndReason::Reported("done".to_owned())).await;

    let ended = bench.gardens.bind(&billing, &role("mender"), &s).await;
    let nobody = bench.gardens.bind(&billing, &role("mender"), &SessionId::parse("s-nobody").unwrap()).await;

    assert_eq!(refused(&ended), RefusalKind::Gone);
    assert!(matches!(refused(&nobody), RefusalKind::Unknown { .. }), "{nobody:?}");
}

#[tokio::test]
async fn a_garden_whose_session_d11_could_not_end_stands_beside_it_and_is_not_answered_as_ended() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let s = bench.started(Hand::Person, "one").await;
    *bench.disk.refusing.lock().unwrap() = Some(b"billing shipped".to_vec());

    let answer = bench.gardens.end(&billing, EndReason::Reported("billing shipped".to_owned())).await;

    assert_eq!(bench.live(), vec![s.clone()], "D11 kept it live: its archive was not written");
    let standing: Vec<GardenId> = bench.gardens.list().into_iter().map(|g| g.id).collect();
    assert!(standing.contains(&billing), "{s} is live in billing, yet billing is gone: {answer:?}");
    assert!(!matches!(answer, Answer::Done(_)), "{answer:?}");
}

#[tokio::test]
async fn two_hand_offs_at_once_to_a_holder_the_daemon_stopped_both_reach_it_and_neither_is_refused() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let holder = bench.gardens.resolve(&billing, &role("mender"), &Brief::new("mend it")).await.unwrap().holder().clone();
    bench.stop(&holder).await;

    let (mender, first, second) = (role("mender"), Brief::new("first"), Brief::new("second"));
    let (one, two) = futures::join!(bench.gardens.resolve(&billing, &mender, &first), bench.gardens.resolve(&billing, &mender, &second));

    for resolved in [one, two] {
        assert_eq!(resolved.map(|r| r.holder().clone()), Ok(holder.clone()));
    }
    assert_eq!(bench.state(&holder), SessionState::Resting);
}
