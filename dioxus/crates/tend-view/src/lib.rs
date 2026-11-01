//! The app's view contract: which board is open, a board filled from its template, a state resolved
//! to what a face shows, and the data `fill` reads. `fixture` holds the five shipped templates and
//! the `Data` app modules render against until the daemon serves them.

mod fill;
pub mod fixture;
mod path;
mod state;
mod templates;

pub use fill::fill;
pub use path::BoardPath;
pub use state::{Attention, resolve, roll_up};
pub use templates::{MissingTemplate, Templates};
pub use tend_wire::next::{
    Ask, Asker, At, CodeTendy, Garden, GardenId, Hand, PageId, RegionId, ScarfId, ScarfInfo, SessionId, SettingsSection, Subject, Template, TendyId, ThreadId,
    View, WorkState,
};

/// A board ready to render: its template, and what each region filled shows. A region that shows
/// nothing is empty and takes no space.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Filled {
    pub template: Template,
    pub views: Vec<(RegionId, Shown)>,
}

/// What a region shows: a catalog entry, which a station, an agent or `fill` drew, or one of the
/// app's own regions.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Shown {
    View(View),
    Own(Own),
}

/// A region the app draws with its own component, from the data, for what `fill` resolved it to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Own {
    Standup,
    Gardens,
    CodeTendies,
    /// The asks of one asker, or of every asker when none is named (Home's).
    Asks(Option<Asker>),
    Roster(GardenId),
    Header(SessionId),
    Log(TendyId),
    Section(SettingsSection),
}

/// A state as a face shows it. `fill` resolves each state once; no component picks its own dot,
/// pose or word.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Resolved {
    pub dot: Dot,
    pub pose: Pose,
    pub word: String,
}

/// The dot at a face's top right: amber when the agent waits on you, red when it has stalled.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Dot {
    None,
    You,
    Stall,
}

/// Working while it works, attentive while it waits on you, presenting once when done, otherwise
/// quiet.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Pose {
    Working,
    Attentive,
    Presenting,
    Quiet,
}

/// What the app holds from the daemon, as `fill` reads it.
#[derive(Debug, Clone, PartialEq)]
pub struct Data {
    pub gardens: Vec<Garden>,
    pub scarves: Vec<ScarfInfo>,
    pub agents: Vec<Agent>,
    /// The Home Tendy, one of `agents`, whose conversation Home's chat region shows; none while Home
    /// has no Tendy.
    pub home_tendy: Option<SessionId>,
    pub code_tendies: Vec<CodeTendy>,
    pub asks: Vec<Ask>,
    pub drawn: Vec<Drawn>,
    /// Each page a session drew, whose body a page entry naming it shows.
    pub pages: Vec<DrawnPage>,
    /// The comment threads on the pages' elements, resolved ones among them.
    pub threads: Vec<Thread>,
}

/// An agent's session as boards show it: its callsign, its scarf, its garden, what it is doing, and
/// whether the gate judges its program's own commands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Agent {
    pub session: SessionId,
    pub callsign: String,
    pub scarf: ScarfId,
    pub garden: Option<GardenId>,
    pub state: WorkState,
    /// False when its program has no blocking hook (F8): its own commands run unjudged, and its
    /// roster row says it runs ungated.
    pub gated: bool,
}

/// What an agent drew into one region of its board.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Drawn {
    pub session: SessionId,
    pub region: RegionId,
    pub view: View,
}

/// A page a session drew, found by its session and id.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DrawnPage {
    pub session: SessionId,
    pub page: PageId,
    pub body: PageBody,
}

/// HTML, shown in a sandboxed frame, or markdown, shown as prose.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PageBody {
    Html(String),
    Markdown(String),
}

/// A comment on an element of a session's page, with its replies. A resolved thread no longer
/// shows, and neither does its mark.
#[derive(Debug, Clone, PartialEq)]
pub struct Thread {
    pub id: ThreadId,
    /// The session whose page it is, as `DrawnPage` names it.
    pub session: SessionId,
    pub page: PageId,
    /// `#<id>`, or the element's `data-board-*` attribute as a selector.
    pub element: String,
    /// The element's words when the comment was written.
    pub quote: String,
    pub body: String,
    pub replies: Vec<Reply>,
    pub resolved: bool,
    pub mark: Option<Mark>,
}

/// A reply on a thread, and whose hand wrote it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reply {
    pub from: Hand,
    pub body: String,
}

/// The Smart draw mark a comment points with, in CSS pixels from the top-left of its element, so
/// it moves with the element.
#[derive(Debug, Clone, PartialEq)]
pub enum Mark {
    Arrow { from: Point, to: Point },
    Line { from: Point, to: Point },
    Ring(Rect),
    Path(Vec<Point>),
}

/// A point, in CSS pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Point {
    pub x: f32,
    pub y: f32,
}

/// A box: its top-left corner and its size, in CSS pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}
