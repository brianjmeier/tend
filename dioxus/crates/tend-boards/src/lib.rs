//! Boards as agents fill them: a session fills a region its board's template leaves to it with a
//! view or a page, whole (there are no shape ops), and the region is held in the session's record
//! (D11), so ending the session frees it. A board reads back as its fills and its pages' text, and
//! as an image through the page renderer, never an empty one. Who is looking at a board, and the one
//! filter each board keeps, are here too.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, PoisonError};

use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use tend_sdk::{ScarfBook, SessionLookup, SessionRef};
use tend_sessions::{Holding, SessionState, Sessions};
use tend_state::{Change, Doc, Key};
use tend_templates::Templates;
use tend_view::{Drawn, DrawnPage, PageBody};
use tend_wire::next::{Answer, Done, Hand, Page, PageId, Refusal, RefusalKind, RegionId, SessionId, Source, Subject, View};

/// Which board: the subject it is opened on.
pub type BoardRef = Subject;

const FILLS: &str = "boards";
const FILTERS: &str = "filters";

/// What fills a region: a catalog view, or a page the session wrote.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Fill {
    View(View),
    Html { page: PageId, html: String },
    Markdown { page: PageId, markdown: String },
}

/// A board as it is filled now.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct BoardView {
    pub drawn: Vec<Drawn>,
    pub pages: Vec<DrawnPage>,
}

impl BoardView {
    /// The board as an agent reads it in words: each region's view by its kind, each page's text.
    pub fn text(&self) -> String {
        let regions = self.drawn.iter().map(|drawn| {
            let shown = match &drawn.view {
                View::Page(page) => self.pages.iter().find(|p| p.page == page.page).map_or_else(String::new, |p| words(&p.body)),
                view => format!("({})", view.kind().unwrap_or("unknown")),
            };
            format!("{}: {shown}", drawn.region)
        });
        regions.collect::<Vec<_>>().join("\n")
    }
}

/// A page's text: markdown as written, HTML with its tags left out.
fn words(body: &PageBody) -> String {
    match body {
        PageBody::Markdown(markdown) => markdown.clone(),
        PageBody::Html(html) => {
            let mut inside = false;
            let text: String = html
                .chars()
                .filter(|c| {
                    let keep = !inside && *c != '<';
                    inside = (inside || *c == '<') && *c != '>';
                    keep
                })
                .collect();
            text.split_whitespace().collect::<Vec<_>>().join(" ")
        }
    }
}

/// A board drawn as a PNG image.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Png(pub Vec<u8>);

/// Draws a board as an image: the app's page capture in production, a fake in tests.
pub trait Renderer: Send + Sync {
    fn render<'a>(&'a self, board: &'a BoardView) -> BoxFuture<'a, Result<Png, String>>;
}

/// Someone looking at a board.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Viewer {
    pub hand: Hand,
}

/// The one filter a board keeps (KI-27): its search text and, per field, the values it keeps.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Filter {
    pub text: String,
    pub clauses: BTreeMap<String, Vec<String>>,
}

fn refused(kind: RefusalKind, why: impl Into<String>) -> Answer {
    Answer::Refused(Refusal { kind, why: why.into() })
}

fn fill_key(s: &SessionId, region: &RegionId) -> Option<Key> {
    Key::parse(&format!("{FILLS}/{s}/{region}")).ok()
}

fn filter_key(b: &BoardRef) -> Option<Key> {
    let board = match b {
        Subject::Home => "home".to_owned(),
        Subject::Garden(g) => format!("garden/{g}"),
        Subject::Agent(s) => format!("agent/{s}"),
        Subject::CodeTendy(t) => format!("tendy/{t}"),
        Subject::Settings => "settings".to_owned(),
    };
    Key::parse(&format!("{FILTERS}/{board}")).ok()
}

pub struct Boards {
    writer: Arc<tend_state::Writer>,
    sessions: Arc<Sessions>,
    templates: Arc<Templates>,
    book: Arc<dyn ScarfBook>,
    renderer: Arc<dyn Renderer>,
    looking: Mutex<Vec<(BoardRef, Viewer)>>,
}

impl Boards {
    pub fn new(
        writer: Arc<tend_state::Writer>,
        sessions: Arc<Sessions>,
        templates: Arc<Templates>,
        book: Arc<dyn ScarfBook>,
        renderer: Arc<dyn Renderer>,
    ) -> Boards {
        Boards { writer, sessions, templates, book, renderer, looking: Mutex::default() }
    }

    fn doc(&self) -> Arc<Doc> {
        self.writer.watch().borrow().clone()
    }

    /// Puts `value` under `key` after `also`, in one commit.
    async fn keep(&self, key: Key, value: &impl Serialize, also: impl FnOnce(&mut Doc)) -> Result<(), String> {
        let mut failed = None;
        let committed = self
            .writer
            .commit(|doc| {
                also(doc);
                match doc.put(key, value) {
                    Ok(()) => Change::Write,
                    Err(error) => {
                        failed = Some(error.to_string());
                        Change::Discard
                    }
                }
            })
            .await;
        failed.or_else(|| committed.err().map(|fault| fault.to_string())).map_or(Ok(()), Err)
    }

    /// The regions of `s`'s board its template leaves to it to fill.
    fn free(&self, s: &SessionId) -> Option<Vec<RegionId>> {
        let view = self.sessions.get(&SessionRef::from(s)).filter(|view| view.state != SessionState::Archived)?;
        let template = self.book.scarf(&view.scarf)?.template.clone();
        let template = self.templates.list().into_iter().find(|t| t.id == template)?;
        Some(template.regions.into_iter().filter(|region| region.source == Source::Drawn).map(|region| region.id).collect())
    }

    /// Fills `region` of `s`'s own board with `f`, in place of what filled it. A region its
    /// template does not leave to it is refused naming the ones it may fill, and a page with nothing
    /// in it is refused: it would render empty (KI-25).
    pub async fn fill(&self, s: &SessionId, region: &RegionId, f: Fill) -> Answer {
        let Some(free) = self.free(s) else {
            return refused(RefusalKind::Gone, format!("{s} is not live, so it fills no board"));
        };
        if !free.contains(region) {
            let names: Vec<&str> = free.iter().map(RegionId::as_str).collect();
            return refused(RefusalKind::Invalid, format!("{s}'s board leaves {region} to its template; it may fill {}", names.join(", ")));
        }
        if let Fill::Html { html: body, .. } | Fill::Markdown { markdown: body, .. } = &f
            && body.trim().is_empty()
        {
            return refused(RefusalKind::Invalid, "the page has nothing in it, so it would render empty");
        }
        let Some(key) = fill_key(s, region) else {
            return refused(RefusalKind::Invalid, format!("{region} cannot be kept for {s}"));
        };
        let live = self.sessions.watch().borrow().clone();
        let is_live = |key: &Key| key.as_str().split('/').nth(1).is_some_and(|owner| live.entries.iter().any(|entry| entry.id.as_str() == owner));
        let kept = self.keep(key, &f, |doc| {
            // What ended sessions filled goes with the next fill, since D11's record keeps only the region.
            let stale: Vec<Key> = doc.keys(FILLS).filter(|key| !is_live(key)).cloned().collect();
            stale.iter().for_each(|key| doc.remove(key));
        });
        if let Err(why) = kept.await {
            return refused(RefusalKind::Unreachable, why);
        }
        let held = self.sessions.get(&SessionRef::from(s)).is_some_and(|view| view.holdings.contains(&Holding::Fill(region.clone())));
        if !held && let Err(why) = self.sessions.hold(s, Holding::Fill(region.clone())).await {
            return refused(RefusalKind::Gone, format!("{s} could not hold {region}: {why:?}"));
        }
        Answer::Done(Done::new("filled", region.as_str()).with("board", s.as_str()))
    }

    /// What fills `b` now: on an agent's board, each region its session holds.
    pub fn read(&self, b: &BoardRef) -> BoardView {
        let Subject::Agent(s) = b else { return BoardView::default() };
        let Some(view) = self.sessions.get(&SessionRef::from(s)).filter(|view| view.state != SessionState::Archived) else {
            return BoardView::default();
        };
        let doc = self.doc();
        let mut board = BoardView::default();
        for holding in view.holdings {
            let Holding::Fill(region) = holding else { continue };
            let Some(fill) = fill_key(s, &region).and_then(|key| doc.get::<Fill>(&key).ok().flatten()) else { continue };
            let (shown, page) = match (*fill).clone() {
                Fill::View(view) => (view, None),
                Fill::Html { page, html } => (View::Page(Page { session: s.clone(), page: page.clone() }), Some((page, PageBody::Html(html)))),
                Fill::Markdown { page, markdown } => (View::Page(Page { session: s.clone(), page: page.clone() }), Some((page, PageBody::Markdown(markdown)))),
            };
            board.drawn.push(Drawn { session: s.clone(), region, view: shown });
            board.pages.extend(page.map(|(page, body)| DrawnPage { session: s.clone(), page, body }));
        }
        board
    }

    /// `b` drawn as an image by the renderer; one that comes back empty is refused, never handed on.
    ///
    /// # Errors
    /// `Unreachable` when the renderer fails or draws nothing.
    pub async fn image(&self, b: &BoardRef) -> Result<Png, Refusal> {
        let unreachable = |why: String| Refusal { kind: RefusalKind::Unreachable, why };
        match self.renderer.render(&self.read(b)).await {
            Ok(png) if png.0.is_empty() => Err(unreachable("the board rendered empty".to_owned())),
            Ok(png) => Ok(png),
            Err(why) => Err(unreachable(format!("the board could not be drawn: {why}"))),
        }
    }

    fn looking(&self) -> std::sync::MutexGuard<'_, Vec<(BoardRef, Viewer)>> {
        self.looking.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// `viewer` opened `b`.
    pub fn look(&self, b: &BoardRef, viewer: Viewer) {
        let mut looking = self.looking();
        if !looking.iter().any(|(board, v)| board == b && *v == viewer) {
            looking.push((b.clone(), viewer));
        }
    }

    /// `viewer` left `b`.
    pub fn leave(&self, b: &BoardRef, viewer: &Viewer) {
        self.looking().retain(|(board, v)| !(board == b && v == viewer));
    }

    /// Who is looking at `b`, in the order they opened it.
    pub fn presence(&self, b: &BoardRef) -> Vec<Viewer> {
        self.looking().iter().filter(|(board, _)| board == b).map(|(_, viewer)| viewer.clone()).collect()
    }

    /// Keeps `f` as `b`'s one filter, in place of the one before.
    pub async fn save_filter(&self, b: &BoardRef, f: Filter) -> Answer {
        let Some(key) = filter_key(b) else { return refused(RefusalKind::Invalid, "that board cannot keep a filter") };
        match self.keep(key, &f, |_| {}).await {
            Err(why) => refused(RefusalKind::Unreachable, why),
            Ok(()) => Answer::Done(Done::new("filter", f.text)),
        }
    }

    /// The filter `b` keeps, if it keeps one.
    pub fn filter(&self, b: &BoardRef) -> Option<Filter> {
        let key = filter_key(b)?;
        self.doc().get::<Filter>(&key).ok().flatten().map(|f| (*f).clone())
    }
}
