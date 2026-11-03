#![allow(clippy::unwrap_used, clippy::expect_used)]
//! What K2's modules need from D21 across D21 -> A14 (pages) and D21 -> A19 (palette): a page a
//! session fills reaches the app as a page entry whose session and id find exactly one page body,
//! as written, never an empty one; and each board keeps one filter the daemon saves for it.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_boards::{BoardView, Boards, Fill, Filter, Png, Renderer};
use tend_models::{Account, Catalog, Catalogs, CredentialSetup, Ladder, LadderName, LadderRules, Models, Setup};
use tend_programs::{Credential, CredentialName, FakeTurnEvents, ModelId, ProgramName, Route};
use tend_registry::Registry;
use tend_repo::FakeRepo;
use tend_sdk::{Brief, Scarf};
use tend_sessions::{Parts, Sessions, SpawnSpec};
use tend_state::Writer;
use tend_templates::Templates;
use tend_view::{DrawnPage, PageBody};
use tend_wire::next::{Answer, GardenId, Hand, Page, PageId, Prose, RefusalKind, RegionId, ScarfId, SessionId, Subject, TemplateId, TendyId, View};
use tend_worktrees::{Root, Worktrees};
use tend_world::{FakeWorld, MachineId, World};

fn coder() -> ScarfId {
    ScarfId::parse("coder").unwrap()
}

fn card() -> RegionId {
    RegionId::parse("card").unwrap()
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

struct TextImage;

impl Renderer for TextImage {
    fn render<'a>(&'a self, board: &'a BoardView) -> BoxFuture<'a, Result<Png, String>> {
        let png = Png(board.text().into_bytes());
        async move { Ok(png) }.boxed()
    }
}

struct Daemon {
    sessions: Arc<Sessions>,
    boards: Boards,
}

impl Daemon {
    async fn start() -> (FakeWorld, Daemon) {
        let fake = FakeWorld::new();
        let daemon = Daemon::on(&fake.world).await;
        (fake, daemon)
    }

    async fn on(world: &World) -> Daemon {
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
        let (writer, _) = Writer::open(Path::new("/data/state"), world).await.unwrap();
        let writer = Arc::new(writer);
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
        let boards = Boards::new(writer, sessions.clone(), templates, book, Arc::new(TextImage));
        Daemon { sessions, boards }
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
}

fn done(answer: &Answer) {
    assert!(matches!(answer, Answer::Done(_)), "not done: {answer:?}");
}

/// What A14's `ShowPage` does with a page entry: the one page whose session and id both match it.
fn page_of<'a>(board: &'a BoardView, entry: &Page) -> Vec<&'a DrawnPage> {
    board.pages.iter().filter(|p| p.session == entry.session && p.page == entry.page).collect()
}

fn page_entries(board: &BoardView) -> Vec<Page> {
    board
        .drawn
        .iter()
        .filter_map(|d| match &d.view {
            View::Page(p) => Some(p.clone()),
            _ => None,
        })
        .collect()
}

fn filter(text: &str) -> Filter {
    Filter { text: text.to_owned(), clauses: BTreeMap::from([("state".to_owned(), vec!["working".to_owned()])]), options: BTreeMap::new() }
}

// D21 -> A14

#[tokio::test]
async fn an_html_page_reaches_the_page_entry_with_one_body_whose_session_and_id_match_it_byte_for_byte() {
    let (_world, daemon) = Daemon::start().await;
    let s = daemon.agent().await;
    let html = "<main id=\"top\"><h1 data-board-session=\"a\">Plan</h1>\n<pre class=\"mermaid\">graph TD; A--&gt;B</pre></main>";

    done(&daemon.boards.fill(&s, &card(), Fill::Page { page: page("plan"), body: PageBody::Html(html.to_owned()) }).await);

    let board = daemon.boards.read(&Subject::Agent(s.clone()));
    let entries = page_entries(&board);
    assert_eq!(entries, vec![Page { session: s.clone(), page: page("plan") }]);
    let drawn = board.drawn.iter().find(|d| matches!(d.view, View::Page(_))).unwrap();
    assert_eq!((&drawn.session, &drawn.region), (&s, &card()));
    assert_eq!(page_of(&board, &entries[0]), vec![&DrawnPage { session: s, page: page("plan"), body: PageBody::Html(html.to_owned()) }]);
}

#[tokio::test]
async fn a_markdown_page_reaches_the_page_entry_as_markdown_as_written() {
    let (_world, daemon) = Daemon::start().await;
    let s = daemon.agent().await;
    let markdown = "# Plan\n\n<b>raw</b> stays text for the app\n\n```mermaid\ngraph TD; A-->B\n```\n";

    done(&daemon.boards.fill(&s, &card(), Fill::Page { page: page("plan"), body: PageBody::Markdown(markdown.to_owned()) }).await);

    let board = daemon.boards.read(&Subject::Agent(s.clone()));
    let entry = Page { session: s.clone(), page: page("plan") };
    assert_eq!(page_entries(&board), vec![entry.clone()]);
    assert_eq!(page_of(&board, &entry), vec![&DrawnPage { session: s, page: page("plan"), body: PageBody::Markdown(markdown.to_owned()) }]);
}

#[tokio::test]
async fn a_page_entry_reaches_a_board_only_with_its_page_so_the_app_never_shows_a_page_that_is_not_there() {
    let (_world, daemon) = Daemon::start().await;
    let s = daemon.agent().await;
    let other = daemon.agent().await;
    done(&daemon.boards.fill(&other, &card(), Fill::Page { page: page("theirs"), body: PageBody::Markdown("# Theirs".to_owned()) }).await);

    let ghost = Fill::View(View::Page(Page { session: s.clone(), page: page("never-written") }));
    let borrowed = Fill::View(View::Page(Page { session: other.clone(), page: page("theirs") }));

    for forged in [ghost, borrowed] {
        let answer = daemon.boards.fill(&s, &card(), forged.clone()).await;
        let board = daemon.boards.read(&Subject::Agent(s.clone()));
        let orphans: Vec<Page> = page_entries(&board).into_iter().filter(|entry| page_of(&board, entry).len() != 1).collect();
        assert!(orphans.is_empty(), "{forged:?} answered {answer:?} and left page entries the app cannot find a page for: {orphans:?}");
    }
}

#[tokio::test]
async fn a_page_replaced_in_its_region_leaves_no_page_behind() {
    let (_world, daemon) = Daemon::start().await;
    let s = daemon.agent().await;
    let board = Subject::Agent(s.clone());

    done(&daemon.boards.fill(&s, &card(), Fill::Page { page: page("first"), body: PageBody::Html("<p>first</p>".to_owned()) }).await);
    done(&daemon.boards.fill(&s, &card(), Fill::Page { page: page("second"), body: PageBody::Markdown("second".to_owned()) }).await);
    let read = daemon.boards.read(&board);
    assert_eq!(page_entries(&read), vec![Page { session: s.clone(), page: page("second") }]);
    assert_eq!(read.pages, vec![DrawnPage { session: s.clone(), page: page("second"), body: PageBody::Markdown("second".to_owned()) }]);

    done(&daemon.boards.fill(&s, &card(), Fill::View(View::Prose(Prose { markdown: "no page now".to_owned() }))).await);
    let read = daemon.boards.read(&board);
    assert!(page_entries(&read).is_empty());
    assert!(read.pages.is_empty(), "{:?}", read.pages);
}

#[tokio::test]
async fn a_page_that_would_draw_an_empty_frame_is_refused_and_the_page_before_it_stays() {
    let (_world, daemon) = Daemon::start().await;
    let s = daemon.agent().await;
    let kept = DrawnPage { session: s.clone(), page: page("kept"), body: PageBody::Markdown("# Kept".to_owned()) };
    done(&daemon.boards.fill(&s, &card(), Fill::Page { page: page("kept"), body: PageBody::Markdown("# Kept".to_owned()) }).await);

    let empties = [
        Fill::Page { page: page("blank"), body: PageBody::Html(String::new()) },
        Fill::Page { page: page("blank"), body: PageBody::Html(" \n\t".to_owned()) },
        Fill::Page { page: page("blank"), body: PageBody::Html("<html><body></body></html>".to_owned()) },
        Fill::Page { page: page("blank"), body: PageBody::Html("<div class=\"card\"></div>".to_owned()) },
        Fill::Page { page: page("blank"), body: PageBody::Markdown(String::new()) },
        Fill::Page { page: page("blank"), body: PageBody::Markdown("  \n ".to_owned()) },
    ];
    let mut taken = Vec::new();
    for empty in empties {
        let shown = format!("{empty:?}");
        let answer = daemon.boards.fill(&s, &card(), empty).await;
        if !matches!(&answer, Answer::Refused(r) if r.kind == RefusalKind::Invalid) {
            taken.push(shown);
        }
    }

    assert!(taken.is_empty(), "these would draw an empty frame and were not refused: {taken:?}");
    assert_eq!(daemon.boards.read(&Subject::Agent(s)).pages, vec![kept]);
}

#[tokio::test]
async fn two_sessions_pages_of_one_id_each_reach_only_their_own_board() {
    let (_world, daemon) = Daemon::start().await;
    let a = daemon.agent().await;
    let b = daemon.agent().await;
    done(&daemon.boards.fill(&a, &card(), Fill::Page { page: page("plan"), body: PageBody::Markdown("from a".to_owned()) }).await);
    done(&daemon.boards.fill(&b, &card(), Fill::Page { page: page("plan"), body: PageBody::Markdown("from b".to_owned()) }).await);

    let on_a = daemon.boards.read(&Subject::Agent(a.clone()));
    let on_b = daemon.boards.read(&Subject::Agent(b.clone()));

    assert_eq!(on_a.pages, vec![DrawnPage { session: a, page: page("plan"), body: PageBody::Markdown("from a".to_owned()) }]);
    assert_eq!(on_b.pages, vec![DrawnPage { session: b, page: page("plan"), body: PageBody::Markdown("from b".to_owned()) }]);
}

// D21 -> A19

#[tokio::test]
async fn every_kind_of_board_keeps_its_own_filter_and_none_until_one_is_saved() {
    let (_world, daemon) = Daemon::start().await;
    let s = daemon.agent().await;
    let boards = [
        Subject::Home,
        Subject::Settings,
        Subject::Garden(GardenId::parse("billing").unwrap()),
        Subject::Garden(GardenId::parse("search").unwrap()),
        Subject::Agent(s),
        Subject::CodeTendy(TendyId::parse("nightly").unwrap()),
    ];
    for board in &boards {
        assert_eq!(daemon.boards.filter(board), None, "{board:?}");
    }

    for (n, board) in boards.iter().enumerate() {
        done(&daemon.boards.save_filter(board, filter(&format!("board {n}"))).await);
    }

    for (n, board) in boards.iter().enumerate() {
        assert_eq!(daemon.boards.filter(board), Some(filter(&format!("board {n}"))), "{board:?}");
    }
}

#[tokio::test]
async fn saving_a_board_s_filter_again_replaces_its_one_filter() {
    let (_world, daemon) = Daemon::start().await;
    let garden = Subject::Garden(GardenId::parse("billing").unwrap());

    done(&daemon.boards.save_filter(&garden, filter("first")).await);
    let second = Filter { text: "second".to_owned(), clauses: BTreeMap::new(), options: BTreeMap::new() };
    done(&daemon.boards.save_filter(&garden, second.clone()).await);

    assert_eq!(daemon.boards.filter(&garden), Some(second));
}

#[tokio::test]
async fn a_board_s_filter_is_saved_by_the_daemon_so_it_outlives_a_restart() {
    let (world, daemon) = Daemon::start().await;
    let home = Subject::Home;
    let garden = Subject::Garden(GardenId::parse("billing").unwrap());
    done(&daemon.boards.save_filter(&home, filter("asks")).await);
    done(&daemon.boards.save_filter(&garden, filter("plan")).await);
    drop(daemon);

    let again = Daemon::on(&world.world).await;

    assert_eq!(again.boards.filter(&home), Some(filter("asks")));
    assert_eq!(again.boards.filter(&garden), Some(filter("plan")));
}
