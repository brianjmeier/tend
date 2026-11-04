//! Boards as agents fill them: a session fills a region its board's template leaves to it with a
//! view or a page, whole (there are no shape ops), and the fill is held in the session's record
//! (D11), so ending the session frees it. A board reads back as its fills and its pages' text, and
//! as an image through the page renderer, never an empty one. A code Tendy holds no record, so what
//! it draws on its own board is kept in the state document until its garden ends it. Who is looking at a board, and the one
//! filter each board keeps, are here too.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, PoisonError};

use futures::future::BoxFuture;
use serde::Serialize;
use tend_sdk::{ScarfBook, ScarfId, SessionRef, TendyId};
use tend_sessions::{Holding, Refused, SessionState, Sessions};
use tend_state::{Change, Doc, Key};
use tend_templates::Templates;
use tend_view::{Drawn, DrawnPage, PageBody};
use tend_wire::next::{Answer, At, Done, Hand, Page, Refusal, RefusalKind, RegionId, SessionId, Source, Subject, View};
pub use tend_wire::next::{Fill, Filter};

/// Which board: the subject it is opened on.
pub type BoardRef = Subject;

const FILTERS: &str = "filters";
const TENDY_FILLS: &str = "tendy-fills";

/// What a code Tendy drew, region by region.
pub type TendyFills = BTreeMap<RegionId, View>;

fn tendy_key(t: &TendyId) -> Option<Key> {
    Key::parse(&format!("{TENDY_FILLS}/{t}")).ok()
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

/// Whether `body` would draw nothing: no words, and for HTML no image either (KI-25).
fn is_blank(body: &PageBody) -> bool {
    let pictured = |html: &str| {
        let html = html.to_ascii_lowercase();
        html.contains("<img") || html.contains("<svg")
    };
    words(body).trim().is_empty() && !matches!(body, PageBody::Html(html) if pictured(html))
}

/// A board drawn as a PNG image.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Png(pub Vec<u8>);

/// Draws a board as an image: the app's page capture in production, a fake in tests.
pub trait Renderer: Send + Sync {
    fn render<'a>(&'a self, board: &'a BoardView) -> BoxFuture<'a, Result<Png, String>>;
}

/// How long a look lasts unless it is renewed: an app renews it while the board stays open.
pub const LOOKING_FOR: std::time::Duration = std::time::Duration::from_secs(30);

/// Someone looking at a board.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Viewer {
    pub hand: Hand,
}

fn refused(kind: RefusalKind, why: impl Into<String>) -> Answer {
    Answer::Refused(Refusal { kind, why: why.into() })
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

fn left_to_template(who: &str, region: &RegionId, free: &[RegionId]) -> Answer {
    let names: Vec<&str> = free.iter().map(RegionId::as_str).collect();
    refused(RefusalKind::Invalid, format!("{who}'s board leaves {region} to its template; it may fill {}", names.join(", ")))
}

pub struct Boards {
    writer: Arc<tend_state::Writer>,
    sessions: Arc<Sessions>,
    templates: Arc<Templates>,
    book: Arc<dyn ScarfBook>,
    renderer: Arc<dyn Renderer>,
    looking: Mutex<Vec<(BoardRef, Viewer, At)>>,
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

    /// Puts `value` under `key`, in one commit.
    async fn keep(&self, key: Key, value: &impl Serialize) -> Result<(), String> {
        let mut failed = None;
        let committed = self
            .writer
            .commit(|doc| match doc.put(key, value) {
                Ok(()) => Change::Write,
                Err(error) => {
                    failed = Some(error.to_string());
                    Change::Discard
                }
            })
            .await;
        failed.or_else(|| committed.err().map(|fault| fault.to_string())).map_or(Ok(()), Err)
    }

    /// The regions of `s`'s board its template leaves to it to fill.
    fn free(&self, s: &SessionId) -> Option<Vec<RegionId>> {
        let view = self.sessions.get(&SessionRef::from(s)).filter(|view| view.state != SessionState::Archived)?;
        self.regions_of(&view.scarf, &[Source::Drawn, Source::Standup])
    }

    /// The regions the template `scarf` opens on fills from `sources`.
    fn regions_of(&self, scarf: &ScarfId, sources: &[Source]) -> Option<Vec<RegionId>> {
        let template = self.book.scarf(scarf)?.template.clone();
        let template = self.templates.list().into_iter().find(|t| t.id == template)?;
        Some(template.regions.into_iter().filter(|region| sources.contains(&region.source)).map(|region| region.id).collect())
    }

    /// Fills `region` of `s`'s own board with `f`, in place of what filled it. A region its
    /// template does not leave to it is refused naming the ones it may fill, and a page with nothing
    /// in it is refused: it would render empty (KI-25). A page reaches a board only with its body,
    /// so a page entry in a view is refused: it would name a page this board does not hold.
    pub async fn fill(&self, s: &SessionId, region: &RegionId, f: Fill) -> Answer {
        let Some(free) = self.free(s) else {
            return refused(RefusalKind::Gone, format!("{s} is not live, so it fills no board"));
        };
        if !free.contains(region) {
            return left_to_template(s.as_str(), region, &free);
        }
        match &f {
            Fill::View(View::Page(_)) => return refused(RefusalKind::Invalid, "a page is filled with its body, never as a view naming it"),
            Fill::Page { body, .. } if is_blank(body) => return refused(RefusalKind::Invalid, "the page has nothing in it, so it would render empty"),
            _ => {}
        }
        if let Err(why) = self.sessions.hold(s, Holding::Fill(region.clone(), f)).await {
            let kind = if matches!(why, Refused::Ended(_)) { RefusalKind::Gone } else { RefusalKind::Unreachable };
            return refused(kind, format!("{s} could not hold {region}: {why:?}"));
        }
        Answer::Done(Done::new("filled", region.as_str()).with("board", s.as_str()))
    }

    /// Fills `region` of code Tendy `t`'s own board with `view`, in place of what filled it: a region
    /// its template leaves to be drawn, its buttons, or its state. Any other is refused naming the ones it may fill.
    pub async fn fill_tendy(&self, t: &TendyId, scarf: &ScarfId, region: &RegionId, view: View) -> Answer {
        let free = self.regions_of(scarf, &[Source::Drawn, Source::Buttons, Source::State]).unwrap_or_default();
        if !free.contains(region) {
            return left_to_template(t.as_str(), region, &free);
        }
        if matches!(view, View::Page(_)) {
            return refused(RefusalKind::Invalid, "a page is filled with its body, never as a view naming it");
        }
        let Some(key) = tendy_key(t) else { return refused(RefusalKind::Invalid, format!("{t} names no place to keep what it draws")) };
        let mut fills = self.tendy_fills(t);
        fills.insert(region.clone(), view);
        match self.keep(key, &fills).await {
            Ok(()) => Answer::Done(Done::new("filled", region.as_str()).with("board", t.as_str())),
            Err(why) => refused(RefusalKind::Unreachable, format!("{t} could not keep {region}: {why}")),
        }
    }

    /// What code Tendy `t` drew on its own board.
    pub fn tendy_fills(&self, t: &TendyId) -> TendyFills {
        tendy_key(t).and_then(|key| self.doc().get::<TendyFills>(&key).ok().flatten()).map(|fills| (*fills).clone()).unwrap_or_default()
    }

    /// Lets go of what code Tendy `t` drew, once it has ended for good.
    pub async fn forget_tendy(&self, t: &TendyId) {
        let Some(key) = tendy_key(t) else { return };
        let committed = self
            .writer
            .commit(|doc| {
                doc.remove(&key);
                Change::Write
            })
            .await;
        if let Err(fault) = committed {
            tracing::warn!(tendy = %t, %fault, "what an ended code Tendy drew could not be let go");
        }
    }

    /// What fills `b` now: on an agent's board, each region its session holds.
    pub fn read(&self, b: &BoardRef) -> BoardView {
        let Subject::Agent(s) = b else { return BoardView::default() };
        let Some(view) = self.sessions.get(&SessionRef::from(s)).filter(|view| view.state != SessionState::Archived) else {
            return BoardView::default();
        };
        let mut board = BoardView::default();
        for holding in view.holdings {
            let Holding::Fill(region, fill) = holding else { continue };
            let shown = match fill {
                Fill::View(view) => view,
                Fill::Page { page, body } => {
                    board.pages.push(DrawnPage { session: s.clone(), page: page.clone(), body });
                    View::Page(Page { session: s.clone(), page })
                }
            };
            board.drawn.push(Drawn { session: s.clone(), region, view: shown });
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

    fn looking(&self) -> std::sync::MutexGuard<'_, Vec<(BoardRef, Viewer, At)>> {
        self.looking.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// `viewer` has `b` open at `at`; a look not renewed within [`LOOKING_FOR`] has left.
    pub fn look(&self, b: &BoardRef, viewer: Viewer, at: At) {
        let mut looking = self.looking();
        looking.retain(|(_, _, seen)| seen.checked_add(LOOKING_FOR).is_ok_and(|until| until > at));
        match looking.iter_mut().find(|(board, v, _)| board == b && *v == viewer) {
            Some(seen) => seen.2 = seen.2.max(at),
            None => looking.push((b.clone(), viewer, at)),
        }
    }

    /// `viewer` left `b`.
    pub fn leave(&self, b: &BoardRef, viewer: &Viewer) {
        self.looking().retain(|(board, v, _)| !(board == b && v == viewer));
    }

    /// Who is looking at `b` at `now`, in the order they opened it.
    pub fn presence(&self, b: &BoardRef, now: At) -> Vec<Viewer> {
        let mut looking = self.looking();
        looking.retain(|(_, _, at)| at.checked_add(LOOKING_FOR).is_ok_and(|until| until > now));
        looking.iter().filter(|(board, _, _)| board == b).map(|(_, viewer, _)| viewer.clone()).collect()
    }

    /// Keeps `f` as `b`'s one filter, in place of the one before.
    pub async fn save_filter(&self, b: &BoardRef, f: Filter) -> Answer {
        let Some(key) = filter_key(b) else { return refused(RefusalKind::Invalid, "that board cannot keep a filter") };
        match self.keep(key, &f).await {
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
