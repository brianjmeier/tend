#![allow(clippy::unwrap_used, clippy::expect_used)]
//! D21 on the real D11 over D1 in memory, D14's shipped templates, D4's registry and a page renderer
//! that draws a board as the bytes of its text.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_boards::{BoardView, Boards, Fill, Filter, Png, Renderer, Viewer};
use tend_models::{Account, Catalog, Catalogs, CredentialSetup, Ladder, LadderName, LadderRules, Models, Setup};
use tend_programs::{Credential, CredentialName, FakeTurnEvents, ModelId, ProgramName, Route};
use tend_registry::Registry;
use tend_repo::FakeRepo;
use tend_sdk::{Brief, Scarf, SessionRef};
use tend_sessions::{EndReason, Holding, Parts, Sessions, SpawnSpec};
use tend_state::Writer;
use tend_templates::Templates;
use tend_view::{DrawnPage, PageBody};
use tend_wire::next::{Answer, GardenId, Hand, Page, PageId, Prose, RefusalKind, RegionId, ScarfId, SessionId, Subject, TemplateId, View};
use tend_worktrees::{Root, Worktrees};
use tend_world::{FakeWorld, MachineId};

fn coder() -> ScarfId {
    ScarfId::parse("coder").unwrap()
}

fn region(name: &str) -> RegionId {
    RegionId::parse(name).unwrap()
}

fn page(name: &str) -> PageId {
    PageId::parse(name).unwrap()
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

/// Draws a board as the bytes of its text, or as nothing at all.
struct Drawing {
    blank: bool,
}

impl Renderer for Drawing {
    fn render<'a>(&'a self, board: &'a BoardView) -> BoxFuture<'a, Result<Png, String>> {
        let png = if self.blank { Png(Vec::new()) } else { Png(board.text().into_bytes()) };
        async move { Ok(png) }.boxed()
    }
}

struct Bench {
    sessions: Arc<Sessions>,
    boards: Boards,
}

impl Bench {
    async fn new() -> Bench {
        Bench::drawing(false).await
    }

    async fn drawing(blank: bool) -> Bench {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let worktrees = Arc::new(Worktrees::new(Arc::new(FakeRepo::default()), Root::parse(Path::new("/home/tend/worktrees")).unwrap()));
        let ladder = Ladder {
            name: LadderName::parse("main").unwrap(),
            rungs: vec![route()],
            rules: LadderRules { return_on_reset: true },
            on_refusal: None,
            serves: vec![coder(), ScarfId::from_static("home")],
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
        let larder = Scarf { id: ScarfId::from_static("larder"), code_only: true, template: TemplateId::from_static("code-tendy"), ..scarf.clone() };
        let home = Scarf { id: ScarfId::from_static("home"), template: TemplateId::from_static("home"), ..scarf.clone() };
        let book = Arc::new(Registry::new(Vec::new(), vec![scarf, larder, home]).unwrap());
        let templates = Arc::new(Templates::new(writer.clone()));
        let boards = Boards::new(writer, sessions.clone(), templates, book, Arc::new(Drawing { blank }));
        drop(fake);
        Bench { sessions, boards }
    }

    async fn agent(&self) -> SessionId {
        self.wearing(coder()).await
    }

    async fn wearing(&self, scarf: ScarfId) -> SessionId {
        let spec = SpawnSpec {
            scarf,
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
}

fn note(text: &str) -> Fill {
    Fill::View(View::Prose(Prose { markdown: text.to_owned() }))
}

fn kind(answer: &Answer) -> RefusalKind {
    match answer {
        Answer::Refused(refusal) => refusal.kind.clone(),
        other => panic!("not refused: {other:?}"),
    }
}

// traces: D21 keep "A code Tendy draws on its own board"
#[tokio::test]
async fn a_code_tendy_fills_its_buttons_whole_keeps_them_and_lets_them_go_and_its_template_keeps_the_rest() {
    let bench = Bench::new().await;
    let t = tend_sdk::TendyId::from_static("t-larder");
    let larder = ScarfId::from_static("larder");
    let drawn = |text: &str| View::Prose(Prose { markdown: text.to_owned() });

    let first = bench.boards.fill_tendy(&t, &larder, &region("buttons"), drawn("first")).await;
    let second = bench.boards.fill_tendy(&t, &larder, &region("buttons"), drawn("second")).await;
    let kept = bench.boards.fill_tendy(&t, &larder, &region("log"), drawn("mine")).await;
    let filled = bench.boards.tendy_fills(&t);
    bench.boards.forget_tendy(&t).await;

    assert!(matches!((&first, &second), (Answer::Done(_), Answer::Done(_))), "{first:?} {second:?}");
    assert_eq!(kind(&kept), RefusalKind::Invalid, "a region its template keeps was filled: {kept:?}");
    assert_eq!(filled.into_iter().collect::<Vec<_>>(), [(region("buttons"), drawn("second"))]);
    assert!(bench.boards.tendy_fills(&t).is_empty(), "an ended Tendy's fills stayed");
}

// traces: D21 not "shape ops and the arrow router"
#[tokio::test]
async fn a_fill_takes_its_region_whole_so_a_second_fill_replaces_the_first() {
    let bench = Bench::new().await;
    let s = bench.agent().await;

    assert!(matches!(bench.boards.fill(&s, &region("card"), note("first draft")).await, Answer::Done(_)));
    assert!(matches!(bench.boards.fill(&s, &region("card"), note("second draft")).await, Answer::Done(_)));

    let board = bench.boards.read(&Subject::Agent(s.clone()));
    assert_eq!(board.drawn.len(), 1);
    assert_eq!(board.drawn[0].view, View::Prose(Prose { markdown: "second draft".to_owned() }));
    let holdings = bench.sessions.get(&SessionRef::from(&s)).unwrap().holdings;
    assert_eq!(holdings, [Holding::Fill(region("card"), note("second draft"))], "the region is held once, in the session's record");
}

#[tokio::test]
async fn a_region_the_template_does_not_leave_to_the_agent_is_refused_naming_the_ones_it_may_fill() {
    let bench = Bench::new().await;
    let s = bench.agent().await;

    let refused = bench.boards.fill(&s, &region("chat"), note("hello")).await;

    let Answer::Refused(refusal) = refused else { panic!("{refused:?}") };
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.ends_with("it may fill card"), "{}", refusal.why);
    assert!(bench.boards.read(&Subject::Agent(s)).drawn.is_empty());
}

#[tokio::test]
async fn the_home_tendy_fills_homes_standup_and_nothing_else_there() {
    let bench = Bench::new().await;
    let s = bench.wearing(ScarfId::from_static("home")).await;

    assert!(matches!(bench.boards.fill(&s, &region("standup"), note("Two landed.")).await, Answer::Done(_)));
    assert!(matches!(bench.boards.fill(&s, &region("asks"), note("hello")).await, Answer::Refused(_)));

    let drawn = bench.boards.read(&Subject::Agent(s)).drawn;
    assert_eq!(drawn.iter().map(|drawn| drawn.region.as_str()).collect::<Vec<_>>(), ["standup"]);
}

#[tokio::test]
async fn a_page_fills_its_region_and_reads_back_as_its_text() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    let html = "<main><h1>Totals</h1> <p>Invoices are <b>up</b> 4%</p></main>".to_owned();

    bench.boards.fill(&s, &region("card"), Fill::Page { page: page("totals"), body: PageBody::Html(html.clone()) }).await;

    let board = bench.boards.read(&Subject::Agent(s.clone()));
    assert_eq!(board.drawn[0].view, View::Page(Page { session: s.clone(), page: page("totals") }));
    assert_eq!(board.pages, [DrawnPage { session: s, page: page("totals"), body: PageBody::Html(html) }]);
    assert_eq!(board.text(), "card: Totals Invoices are up 4%");
}

#[tokio::test]
async fn ending_the_session_frees_its_fills() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    bench.boards.fill(&s, &region("card"), Fill::Page { page: page("plan"), body: PageBody::Markdown("# Plan".to_owned()) }).await;

    bench.sessions.end(&s, EndReason::Reported("done".to_owned())).await;

    assert_eq!(bench.boards.read(&Subject::Agent(s.clone())), BoardView::default());
    assert!(bench.sessions.get(&SessionRef::from(&s)).unwrap().holdings.is_empty());
    assert_eq!(kind(&bench.boards.fill(&s, &region("card"), note("late")).await), RefusalKind::Gone);
}

// traces: D21 not "KI-25: a page that renders empty"
#[tokio::test]
async fn a_page_with_nothing_in_it_is_refused_and_a_board_never_comes_back_as_an_empty_image() {
    let bench = Bench::new().await;
    let s = bench.agent().await;

    for blank in [PageBody::Markdown("  \n".to_owned()), PageBody::Html("<html><body><div class=\"card\"></div></body></html>".to_owned())] {
        let empty = bench.boards.fill(&s, &region("card"), Fill::Page { page: page("plan"), body: blank }).await;
        assert_eq!(kind(&empty), RefusalKind::Invalid);
    }
    let picture = Fill::Page { page: page("chart"), body: PageBody::Html("<svg viewBox=\"0 0 4 4\"><rect/></svg>".to_owned()) };
    assert!(matches!(bench.boards.fill(&s, &region("card"), picture).await, Answer::Done(_)), "a page that holds only a picture draws it");

    bench.boards.fill(&s, &region("card"), Fill::Page { page: page("plan"), body: PageBody::Markdown("# Plan".to_owned()) }).await;
    assert_eq!(bench.boards.image(&Subject::Agent(s.clone())).await.unwrap(), Png(b"card: # Plan".to_vec()));

    let blank = Bench::drawing(true).await;
    let t = blank.agent().await;
    blank.boards.fill(&t, &region("card"), note("drawn")).await;
    let refusal = blank.boards.image(&Subject::Agent(t)).await.unwrap_err();
    assert_eq!(refusal.kind, RefusalKind::Unreachable);
    assert!(refusal.why.contains("rendered empty"), "{}", refusal.why);
}

// traces: D21 not "KI-27: a filter per page"
#[tokio::test]
async fn each_board_keeps_one_filter_saved_by_the_daemon_whatever_its_pages() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    let board = Subject::Agent(s.clone());
    let filter =
        |text: &str| Filter { text: text.to_owned(), clauses: BTreeMap::from([("state".to_owned(), vec!["open".to_owned()])]), options: BTreeMap::new() };

    bench.boards.save_filter(&board, filter("invoices")).await;
    bench.boards.fill(&s, &region("card"), Fill::Page { page: page("a"), body: PageBody::Markdown("a".to_owned()) }).await;
    bench.boards.save_filter(&board, filter("refunds")).await;
    bench.boards.save_filter(&Subject::Home, filter("home")).await;

    assert_eq!(bench.boards.filter(&board), Some(filter("refunds")));
    assert_eq!(bench.boards.filter(&Subject::Home), Some(filter("home")));
    assert_eq!(bench.boards.filter(&Subject::Settings), None);
}

#[tokio::test]
async fn presence_lists_who_has_a_board_open_until_they_leave() {
    let bench = Bench::new().await;
    let s = bench.agent().await;
    let board = Subject::Agent(s.clone());
    let person = Viewer { hand: Hand::Person };
    let tendy = Viewer { hand: Hand::Session(s) };
    let at = FakeWorld::START;

    bench.boards.look(&board, person.clone(), at);
    bench.boards.look(&board, tendy.clone(), at);
    bench.boards.look(&board, person.clone(), at);
    bench.boards.look(&Subject::Home, person.clone(), at);
    assert_eq!(bench.boards.presence(&board, at), [person.clone(), tendy.clone()]);

    bench.boards.leave(&board, &person);
    assert_eq!(bench.boards.presence(&board, at), [tendy]);
    assert_eq!(bench.boards.presence(&Subject::Home, at), [person]);
}

#[tokio::test]
async fn a_look_not_renewed_within_its_time_has_left_the_board() {
    let bench = Bench::new().await;
    let person = Viewer { hand: Hand::Person };
    let at = FakeWorld::START;
    let later = |secs: u64| at.checked_add(std::time::Duration::from_secs(secs)).unwrap();

    bench.boards.look(&Subject::Home, person.clone(), at);
    bench.boards.look(&Subject::Home, person.clone(), later(20));

    assert_eq!(bench.boards.presence(&Subject::Home, later(49)), [person], "renewed at 20 s, it lasts to 50 s");
    assert_eq!(bench.boards.presence(&Subject::Home, later(50)), [], "not renewed, it has left");
}
