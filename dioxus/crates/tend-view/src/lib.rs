//! The app's view contract: which board is open, a board filled from its template, a state resolved
//! to what a face shows, and the data `fill` reads. `fixture` holds the five shipped templates and
//! the `Data` app modules render against until the daemon serves them.

pub mod fixture;
mod path;

pub use path::BoardPath;
pub use tend_wire::next::{Ask, At, CodeTendy, Garden, GardenId, RegionId, ScarfId, ScarfInfo, SessionId, Subject, Template, TendyId, View, WorkState};

/// A board ready to render: its template, and a view for each region filled. A region with no
/// view is empty and takes no space.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Filled {
    pub template: Template,
    pub views: Vec<(RegionId, View)>,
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
#[derive(Debug, Clone, PartialEq, Eq)]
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
}

/// An agent's session as boards show it: its callsign, its scarf, its garden, and what it is doing.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Agent {
    pub session: SessionId,
    pub callsign: String,
    pub scarf: ScarfId,
    pub garden: Option<GardenId>,
    pub state: WorkState,
}

/// What an agent drew into one region of its board.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Drawn {
    pub session: SessionId,
    pub region: RegionId,
    pub view: View,
}

/// The board `subject` opens: `template`, with a view for each region `data` fills at `now`, the
/// wall time its asks' `answer_by` and its outages' `since` are read against.
pub fn fill(subject: &Subject, template: &Template, data: &Data, now: At) -> Filled {
    let _waits_on_a2 = (subject, template, data, now);
    todo!("fill waits on A2 (view-model)")
}
