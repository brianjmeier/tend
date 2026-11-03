#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K7's edge D11 -> D21, written from D21's and D11's cards and K11's ledger: a fill is held in the
//! filling session's record (D11's `Holding::Fill`), once; a session that ended fills nothing; ending
//! a session frees its fills, so its board reads empty and nothing of it stays in the live document
//! but D11's own row (R-359); a fill and its holding outlive a restart. Built on the real D11 over D1
//! in memory, D14's shipped templates (the agent template leaves `card` to the agent) and D4's
//! registry.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_boards::{BoardView, Boards, Fill, Png, Renderer};
use tend_models::{Account, Catalog, Catalogs, CredentialSetup, Ladder, LadderName, LadderRules, Models, Setup};
use tend_programs::{Credential, CredentialName, FakeTurnEvents, ModelId, ProgramName, Route};
use tend_registry::Registry;
use tend_repo::FakeRepo;
use tend_sdk::{Brief, Scarf, SessionRef};
use tend_sessions::{EndReason, Holding, Parts, Sessions, SpawnSpec};
use tend_state::Writer;
use tend_templates::Templates;
use tend_wire::next::{Answer, GardenId, Hand, Prose, RefusalKind, RegionId, ScarfId, SessionId, Subject, TemplateId, View};
use tend_worktrees::{Root, Worktrees};
use tend_world::{FakeWorld, MachineId, World};

fn coder() -> ScarfId {
    ScarfId::parse("coder").unwrap()
}

fn card() -> RegionId {
    RegionId::parse("card").unwrap()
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
    fn read(&self) -> tend_world::BoxFuture<'_, Result<Catalog, String>> {
        async { Ok(Catalog::default()) }.boxed()
    }
}

struct Text;

impl Renderer for Text {
    fn render<'a>(&'a self, board: &'a BoardView) -> BoxFuture<'a, Result<Png, String>> {
        let png = Png(board.text().into_bytes());
        async move { Ok(png) }.boxed()
    }
}

struct Bench {
    _fake: FakeWorld,
    world: World,
    writer: Arc<Writer>,
    sessions: Arc<Sessions>,
    boards: Boards,
}

impl Bench {
    async fn new() -> Bench {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let (writer, _) = Writer::open(Path::new("/data/state"), &world).await.unwrap();
        let writer = Arc::new(writer);
        let (sessions, boards) = Bench::parts(&world, &writer).await;
        Bench { _fake: fake, world, writer, sessions, boards }
    }

    /// D11 and D21 made again over the same document, as after a restart.
    async fn parts(world: &World, writer: &Arc<Writer>) -> (Arc<Sessions>, Boards) {
        let worktrees = Arc::new(Worktrees::new(Arc::new(FakeRepo::default()), Root::parse(Path::new("/home/tend/worktrees")).unwrap()));
        let ladder = Ladder {
            name: LadderName::parse("main").unwrap(),
            rungs: vec![route()],
            rules: LadderRules { return_on_reset: true },
            on_refusal: None,
            serves: vec![coder()],
        };
        let setup =
            Setup { credentials: vec![CredentialSetup { account: Account::of(&route()), resets: Vec::new() }], ladders: vec![ladder], fences: BTreeMap::new() };
        let models = Arc::new(Models::open(world.clone(), PathBuf::from("/data/models.json"), setup, Arc::new(NoCatalog)).await.unwrap());
        let sessions = Arc::new(Sessions::new(Parts {
            world: world.clone(),
            writer: writer.clone(),
            machine: MachineId::parse("mac").unwrap(),
            worktrees,
            models,
            terminal: Arc::new(tend_terminal::FakeTerminal::default()),
            turns: Arc::new(FakeTurnEvents::default()),
            launches: std::path::PathBuf::from("/data/launches"),
            never_idle: Default::default(),
            repositories: std::sync::Arc::new(|_: &tend_wire::next::ScarfId, _: &tend_wire::next::GardenId| Ok(None)),
        }));
        let scarf = Scarf {
            id: coder(),
            code_only: false,
            tools: Vec::new(),
            rules: Vec::new(),
            skills: Vec::new(),
            settings: Vec::new(),
            secrets: Vec::new(),
            template: TemplateId::from_static("agent"),
        };
        let book = Arc::new(Registry::new(Vec::new(), vec![scarf]).unwrap());
        let templates = Arc::new(Templates::new(writer.clone()));
        let boards = Boards::new(writer.clone(), sessions.clone(), templates, book, Arc::new(Text));
        (sessions, boards)
    }

    async fn agent(&self) -> SessionId {
        let spec = SpawnSpec {
            scarf: coder(),
            garden: GardenId::parse("billing").unwrap(),
            by: Hand::Tend,
            program: None,
            credential: None,
            model: None,
            brief: Some(Brief::new("draw")),
            skills: Vec::new(),
        };
        self.sessions.spawn(spec).await.unwrap()
    }

    fn fills(&self, s: &SessionId) -> usize {
        let view = self.sessions.get(&SessionRef::from(s)).unwrap();
        view.holdings.iter().filter(|h| matches!(h, Holding::Fill(region, _) if *region == card())).count()
    }

    /// The views `s`'s own board shows, region by region.
    fn drawn(boards: &Boards, s: &SessionId) -> Vec<(RegionId, View)> {
        boards.read(&Subject::Agent(s.clone())).drawn.into_iter().map(|drawn| (drawn.region, drawn.view)).collect()
    }

    /// The live document's keys that name `s`, other than D11's own parts under `sessions/`.
    fn keys_naming(&self, s: &SessionId) -> Vec<String> {
        let doc = self.writer.watch().borrow().clone();
        doc.keys("").map(|key| key.as_str().to_owned()).filter(|key| key.contains(s.as_str()) && !key.starts_with("sessions/")).collect()
    }
}

fn prose(text: &str) -> View {
    View::Prose(Prose { markdown: text.to_owned() })
}

fn note(text: &str) -> Fill {
    Fill::View(prose(text))
}

fn refused(answer: &Answer) -> RefusalKind {
    match answer {
        Answer::Refused(refusal) => refusal.kind.clone(),
        other => panic!("not refused: {other:?}"),
    }
}

#[tokio::test]
async fn a_region_filled_again_and_again_is_held_once_on_the_filling_sessions_record() {
    let bench = Bench::new().await;
    let s = bench.agent().await;

    for text in ["first", "second", "third"] {
        let answer = bench.boards.fill(&s, &card(), note(text)).await;
        assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    }

    assert_eq!(bench.fills(&s), 1);
    assert_eq!(Bench::drawn(&bench.boards, &s), vec![(card(), prose("third"))]);
}

#[tokio::test]
async fn a_session_that_ended_fills_nothing_and_its_record_holds_no_new_region() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    bench.sessions.end(&s, EndReason::Reported("drawn".to_owned())).await;

    let answer = bench.boards.fill(&s, &card(), note("too late")).await;

    assert_eq!(refused(&answer), RefusalKind::Gone);
    assert_eq!(bench.fills(&s), 0);
    assert_eq!(bench.keys_naming(&s), Vec::<String>::new());
}

#[tokio::test]
async fn ending_a_session_frees_its_fills_so_its_board_reads_empty_and_nothing_of_it_stays_in_the_live_document() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    let filled = bench.boards.fill(&s, &card(), note("the plan")).await;
    assert!(matches!(filled, Answer::Done(_)), "{filled:?}");

    bench.sessions.end(&s, EndReason::Reported("drawn".to_owned())).await;

    assert_eq!(bench.boards.read(&Subject::Agent(s.clone())), BoardView::default());
    assert_eq!(bench.keys_naming(&s), Vec::<String>::new());
}

#[tokio::test]
async fn two_sessions_filling_the_same_region_each_see_only_their_own_fill_and_ending_one_leaves_the_other() {
    let bench = Bench::new().await;
    let a = bench.agent().await;
    let b = bench.agent().await;
    bench.boards.fill(&a, &card(), note("alpha's plan")).await;
    bench.boards.fill(&b, &card(), note("beta's plan")).await;

    bench.sessions.end(&a, EndReason::Reported("drawn".to_owned())).await;

    assert_eq!(Bench::drawn(&bench.boards, &b), vec![(card(), prose("beta's plan"))]);
    assert_eq!(bench.fills(&b), 1);
}

#[tokio::test]
async fn a_fill_and_its_holding_outlive_a_restart() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    bench.boards.fill(&s, &card(), note("kept across")).await;

    let (sessions, boards) = Bench::parts(&bench.world, &bench.writer).await;

    assert_eq!(Bench::drawn(&boards, &s), vec![(card(), prose("kept across"))]);
    let view = sessions.get(&SessionRef::from(&s)).unwrap();
    assert!(view.holdings.contains(&Holding::Fill(card(), note("kept across"))), "{:?}", view.holdings);
}

#[tokio::test]
async fn two_fills_of_one_region_at_once_leave_it_held_once() {
    let bench = Bench::new().await;
    let s = bench.agent().await;

    let region = card();
    let (one, two) = futures::join!(bench.boards.fill(&s, &region, note("one")), bench.boards.fill(&s, &region, note("two")));

    assert!(matches!((&one, &two), (Answer::Done(_), Answer::Done(_))), "{one:?} {two:?}");
    assert_eq!(bench.fills(&s), 1);
}

#[tokio::test]
async fn a_fill_writes_no_part_another_session_left() {
    let bench = Bench::new().await;
    let a = bench.agent().await;
    let b = bench.agent().await;
    bench.boards.fill(&a, &card(), note("alpha's plan")).await;
    bench.sessions.end(&a, EndReason::Reported("drawn".to_owned())).await;
    let left_by_a = bench.keys_naming(&a);

    bench.boards.fill(&b, &card(), note("beta's plan")).await;

    assert_eq!(bench.keys_naming(&a), left_by_a, "the fill by {b} changed what {a} left");
}
