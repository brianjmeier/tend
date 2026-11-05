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
use tend_view::{Drawn, DrawnPage, PageBody, shows_on_a_garden};
use tend_wire::next::{
    Answer, AskScope, At, CodeTendy, Component, ComponentId, Done, GardenId, Hand, Page, Refusal, RefusalKind, Region, RegionId, SessionId, Source, Subject,
    Template, TemplateId, View, closest,
};
pub use tend_wire::next::{Fill, Filter};

/// Which board: the subject it is opened on.
pub type BoardRef = Subject;

const FILTERS: &str = "filters";
const TENDY_FILLS: &str = "tendy-fills";
/// The sources of a code Tendy's template it draws itself: what is left to be drawn, its buttons
/// and its state.
const TENDY_DRAWS: [Source; 3] = [Source::Drawn, Source::Buttons, Source::State];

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

/// The id a saved part called `name` takes: its letters and digits in lowercase, each run of
/// anything else one `-`.
fn slug(name: &str) -> String {
    let lowered = name.to_ascii_lowercase();
    let words: Vec<&str> = lowered.split(|c: char| !c.is_ascii_alphanumeric()).filter(|word| !word.is_empty()).collect();
    words.join("-").chars().take(64).collect::<String>().trim_end_matches('-').to_owned()
}

/// A code Tendy standing in a garden and the regions of its own board it draws: what a region a
/// Tendy of that garden saves may show as `Source::Tendy`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Standing {
    pub tendy: TendyId,
    pub name: String,
    pub regions: Vec<RegionId>,
}

/// Whether a saving agent's own garden may name `source`: what that garden shows, what the agent's
/// own `board` shows (Home's Tendy's board is Home's garden), or a region a code Tendy standing in
/// it (`here`) draws. What Home, Settings and the Safety gate show of every garden stays theirs.
fn in_scope(source: &Source, here: &[Standing], board: &Template) -> bool {
    if board.regions.iter().any(|region| region.source == *source) {
        return true;
    }
    match source {
        Source::Goal
        | Source::PlanGrid
        | Source::Roster
        | Source::Helpers
        | Source::Notes
        | Source::Asks(AskScope::ThisAgent)
        | Source::Chat
        | Source::Header
        | Source::Desk
        | Source::State
        | Source::Log
        | Source::Buttons
        | Source::Scarf => true,
        Source::Tendy(at) => here.iter().any(|standing| standing.tendy == at.tendy && standing.regions.contains(&at.region)),
        Source::Drawn
        | Source::Standup
        | Source::Gardens
        | Source::CodeTendies
        | Source::Asks(AskScope::Everyone)
        | Source::SettingsBand
        | Source::Health
        | Source::Section(_)
        | Source::Refusals
        | Source::Logs
        | Source::Safety => false,
    }
}

/// The live source `region` keeps once saved: the one `named` for it, or its own when the caller
/// drew nothing on it. A drawing is no source, and what the caller drew with no source named is
/// refused: a saved part never keeps values a model must keep rewriting.
fn kept_source(region: &Region, held: bool, named: Option<Source>, here: &[Standing], board: &Template) -> Result<Source, Refusal> {
    let source = match named {
        Some(Source::Drawn | Source::Standup) => {
            return Err(Refusal {
                kind: RefusalKind::Invalid,
                why: format!("a drawing is no source: name what {} shows, such as the plan, the notes or a code Tendy's region", region.id),
            });
        }
        Some(source) => source,
        None if held => {
            return Err(Refusal {
                kind: RefusalKind::Invalid,
                why: format!(
                    "{} shows what you drew, which no source keeps up: name its source, such as the plan, the notes, the scarves or a region a code Tendy draws",
                    region.id
                ),
            });
        }
        None => region.source.clone(),
    };
    let left_to_draw = matches!(source, Source::Drawn | Source::Standup);
    if !left_to_draw && !in_scope(&source, here, board) {
        return Err(Refusal {
            kind: RefusalKind::Denied,
            why: format!(
                "{} may only show what your own garden shows (its goal, plan, notes, scarves or your asks) or a region a code Tendy standing in it draws, which board.library lists",
                region.id
            ),
        });
    }
    Ok(source)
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

    /// `s`'s board as its template lays it out, and the regions it fills now.
    fn board_of(&self, s: &SessionId) -> Result<(Template, Vec<RegionId>), Refusal> {
        let gone = || Refusal { kind: RefusalKind::Gone, why: format!("{s} is not live, so it has no board to save") };
        let view = self.sessions.get(&SessionRef::from(s)).filter(|view| view.state != SessionState::Archived).ok_or_else(gone)?;
        let id = self.book.scarf(&view.scarf).map(|scarf| scarf.template.clone()).ok_or_else(gone)?;
        let template = self.templates.list().into_iter().find(|t| t.id == id).ok_or_else(gone)?;
        let held = view.holdings.into_iter().filter_map(|holding| if let Holding::Fill(region, _) = holding { Some(region) } else { None }).collect();
        Ok((template, held))
    }

    /// Saves `s`'s whole board into the person's library as a template called `name`, from the
    /// garden `from`: each region keeps its live source, the one `sources` names for it, and a region
    /// `s` drew on with none named is refused, as is a source named for a region the board lacks. A
    /// region whose source fills nothing on a garden's board (the agent's chat, header or desk) is
    /// left out, and the answer names it under `left`; a board with nothing left is refused.
    pub async fn save_template(&self, s: &SessionId, from: &GardenId, name: &str, mut sources: BTreeMap<RegionId, Source>, here: &[Standing]) -> Answer {
        let (board, held) = match self.board_of(s) {
            Ok(board) => board,
            Err(refusal) => return Answer::Refused(refusal),
        };
        if let Some(unknown) = sources.keys().find(|named| !board.regions.iter().any(|region| region.id == **named)) {
            let closest = closest(unknown.as_str(), board.regions.iter().map(|region| region.id.as_str()));
            return refused(RefusalKind::Unknown { closest }, format!("your board has no region {unknown}"));
        }
        let Ok(id) = TemplateId::parse(slug(name)) else {
            return refused(RefusalKind::Invalid, format!("{name:?} makes no template id: name it with a letter or digit"));
        };
        let (mut regions, mut left) = (Vec::with_capacity(board.regions.len()), Vec::new());
        for region in &board.regions {
            match kept_source(region, held.contains(&region.id), sources.remove(&region.id), here, &board) {
                Ok(source) if shows_on_a_garden(&source) => regions.push(Region { source, ..region.clone() }),
                Ok(_) => left.push(region.id.as_str()),
                Err(refusal) => return Answer::Refused(refusal),
            }
        }
        if regions.is_empty() {
            return refused(
                RefusalKind::Invalid,
                format!(
                    "nothing on your board would show on a garden's ({} show only on yours): name a source for one, such as the plan or a code Tendy's region",
                    left.join(", ")
                ),
            );
        }
        match self.templates.save(Template { id, locked: false, regions, from: Some(from.clone()) }, Hand::Session(s.clone())).await {
            Answer::Done(done) => Answer::Done(done.with("left", left)),
            other => other,
        }
    }

    /// Saves one region of `s`'s board into the person's library as a component called `name`, from
    /// the garden `from`, keeping the live source `source` names, or its own when `s` drew nothing
    /// on it. A region left to be drawn and not drawn on holds nothing to save.
    pub async fn save_component(&self, s: &SessionId, from: &GardenId, region: &RegionId, name: &str, source: Option<Source>, here: &[Standing]) -> Answer {
        let (board, held) = match self.board_of(s) {
            Ok(board) => board,
            Err(refusal) => return Answer::Refused(refusal),
        };
        let Some(shown) = board.regions.iter().find(|shown| shown.id == *region) else {
            let closest = closest(region.as_str(), board.regions.iter().map(|shown| shown.id.as_str()));
            return refused(RefusalKind::Unknown { closest }, format!("your board has no region {region}"));
        };
        let source = match kept_source(shown, held.contains(region), source, here, &board) {
            Ok(Source::Drawn | Source::Standup) => {
                return refused(RefusalKind::Invalid, format!("{region} is left to be drawn and shows nothing yet, so there is nothing to save"));
            }
            Ok(source) => source,
            Err(refusal) => return Answer::Refused(refusal),
        };
        let Ok(id) = ComponentId::parse(slug(name)) else {
            return refused(RefusalKind::Invalid, format!("{name:?} makes no component id: name it with a letter or digit"));
        };
        let (columns, rows) = (shown.area.columns.1.saturating_sub(shown.area.columns.0), shown.area.rows.1.saturating_sub(shown.area.rows.0));
        self.templates.save_component(Component { id, source, columns, rows, from: from.clone() }).await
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
        let free = self.regions_of(scarf, &TENDY_DRAWS).unwrap_or_default();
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

    /// Each of `tendies` with the regions of its own board it draws.
    pub fn standing(&self, tendies: impl IntoIterator<Item = CodeTendy>) -> Vec<Standing> {
        let standing =
            |tendy: CodeTendy| Standing { regions: self.regions_of(&tendy.scarf, &TENDY_DRAWS).unwrap_or_default(), tendy: tendy.id, name: tendy.name };
        tendies.into_iter().map(standing).collect()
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
