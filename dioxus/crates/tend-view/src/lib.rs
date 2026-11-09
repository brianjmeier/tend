//! The app's view contract: which board is open, a board filled from its template, a state resolved
//! to what a face shows, and the data `fill` reads. `fixture` holds the five shipped templates and
//! the `Data` app modules render against until the daemon serves them.

mod fill;
pub mod fixture;
mod path;
mod state;
mod templates;

pub use fill::{GATE, fill, shows_on_a_garden, shows_on_an_agent};
pub use path::BoardPath;
pub use state::{Attention, resolve, roll_up};
pub use templates::{MissingTemplate, Templates};
pub use tend_wire::next::{
    Ask, Asker, At, CodeTendy, Garden, GardenId, GardenSuggestion, Hand, Mark, PageBody, PageId, Point, Rect, RegionId, Reply, ScarfId, ScarfInfo, SessionId,
    SettingsSection, Subject, Template, TendyId, Thread, ThreadId, Tone, View, Word, WorkState,
};
use tend_wire::next::{HOME, SafetySetting};

/// A board ready to render: its template, and what each region filled shows. A region that shows
/// nothing is empty and takes no space.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Filled {
    pub template: Template,
    pub views: Vec<(RegionId, Shown)>,
}

/// What a region shows: a catalog entry, which a code Tendy, an agent or `fill` drew, or one of the
/// app's own regions.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Shown {
    View(View),
    Own(Own),
}

/// A region the app draws with its own component, from the data, for what `fill` resolved it to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Own {
    /// A garden's Goal region.
    Goal(GardenId),
    Standup,
    /// The gardens made just inside one garden, Home's for Home's board.
    Gardens(GardenId),
    CodeTendies,
    /// The asks of one asker, or of every asker when none is named (Home's).
    Asks(Option<Asker>),
    /// The scarves a garden picks and who wears them.
    Roster(GardenId),
    /// The helpers an agent started, standing in its own garden.
    Helpers(SessionId),
    /// What a garden's plan shows, its settings written to that garden.
    Plan(GardenId),
    /// A garden's notes.
    Notes(GardenId),
    Header(SessionId),
    /// What an agent drew into a region of its board, and that it was the one who drew it.
    Drawn(SessionId, Box<View>),
    Log(TendyId),
    /// A code Tendy's face, name, word and what it drew of how it stands.
    TendyState(TendyId),
    /// What a code Tendy drew to press, and the press that pauses it.
    TendyButtons(TendyId),
    /// What a code Tendy's scarf lets it do.
    Scarf(TendyId),
    Section(SettingsSection),
    Health,
    /// Each call the safety gate refused, newest first.
    Refusals,
    /// The log groups of this machine and those it links to.
    Logs,
    /// The reports this machine and those it links to keep.
    Reports,
    /// Every garden's Safety setting.
    Safety,
    /// Home's foot: one line of health and the way into Settings.
    Foot,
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
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Data {
    pub gardens: Vec<Garden>,
    /// The gardens Tendy suggests, waiting for the person's "Create it" or "Not now".
    pub suggestions: Vec<GardenSuggestion>,
    pub scarves: Vec<ScarfInfo>,
    pub agents: Vec<Agent>,
    /// The Home Tendy, one of `agents`, floating on any board with no Tendy of its own; none while
    /// Home has no Tendy.
    pub home_tendy: Option<SessionId>,
    pub code_tendies: Vec<CodeTendy>,
    pub asks: Vec<Ask>,
    pub drawn: Vec<Drawn>,
    /// What each code Tendy drew on its own board.
    pub tendy_drawn: Vec<TendyDrawn>,
    /// Each page a session drew, whose body a page entry naming it shows.
    pub pages: Vec<DrawnPage>,
    /// The comment threads on the pages' elements, resolved ones among them.
    pub threads: Vec<Thread>,
}

impl Data {
    /// The scarves an agent in `garden` can wear: those it picks itself, and at Home every agent scarf.
    pub fn wearable_in<'a>(&'a self, garden: &GardenId) -> impl Iterator<Item = &'a ScarfInfo> + use<'a> {
        let picks = (*garden != HOME).then(|| self.gardens.iter().find(|shown| shown.id == *garden).map_or(&[][..], |shown| &shown.scarves[..]));
        self.scarves.iter().filter(move |scarf| !scarf.code_only && picks.is_none_or(|picks| picks.contains(&scarf.id)))
    }

    /// The garden called `id`.
    pub fn garden(&self, id: &GardenId) -> Option<&Garden> {
        self.gardens.iter().find(|garden| garden.id == *id)
    }

    /// A step per row of `garden`'s plan; none with no plan, or a plan with no rows yet.
    pub fn plan_track(&self, garden: &GardenId) -> Option<Vec<Step>> {
        let plan = self.garden(garden)?.plan.as_ref()?;
        let View::Grid(grid) = &plan.view else { return None };
        let track: Vec<Step> = grid.rows.iter().zip(&plan.finished).map(|(row, finished)| if *finished { Step::Shipped } else { self.step_of(row) }).collect();
        (!track.is_empty()).then_some(track)
    }

    fn step_of(&self, row: &tend_wire::next::GridRow) -> Step {
        let states: Vec<WorkState> = row
            .cells
            .iter()
            .filter_map(|cell| match cell {
                View::Face(face) => self.agents.iter().find(|agent| agent.session == face.session).map(|agent| agent.state.clone()),
                _ => None,
            })
            .collect();
        let attention = roll_up(&states);
        match (attention.stalled, attention.waiting, attention.working) {
            (1.., _, _) => Step::Stalled,
            (_, 1.., _) => Step::Asked,
            (_, _, 1..) => Step::Working,
            _ => Step::NotYet,
        }
    }

    /// The agents standing in `garden`: the faces its card shows and the wearers its Scarves
    /// region names.
    pub fn agents_in<'a>(&'a self, garden: &'a GardenId) -> impl Iterator<Item = &'a Agent> {
        self.agents.iter().filter(move |agent| agent.garden.as_ref() == Some(garden))
    }

    /// The scarves on `garden`'s Scarves region: those it picks, then any a Tendy in it wears.
    pub fn roster_of(&self, garden: &Garden) -> Vec<ScarfId> {
        let worn = self.agents_in(&garden.id).map(|agent| &agent.scarf);
        let coded = self.code_tendies.iter().filter(|tendy| tendy.garden == garden.id).map(|tendy| &tendy.scarf);
        let mut scarves = garden.scarves.clone();
        for scarf in worn.chain(coded) {
            if !scarves.contains(scarf) {
                scarves.push(scarf.clone());
            }
        }
        scarves
    }

    /// The helpers `session` started: the agents standing in its own garden.
    pub fn helpers_of(&self, session: &SessionId) -> impl Iterator<Item = &Agent> {
        let own = GardenId::of_session(session);
        self.agents.iter().filter(move |agent| agent.garden.as_ref() == Some(&own))
    }

    /// The code Tendies that stand in Home.
    pub fn home_code_tendies(&self) -> impl Iterator<Item = &CodeTendy> {
        self.code_tendies.iter().filter(|tendy| tendy.garden == HOME)
    }

    /// The scarves every garden can pick for its agents.
    pub fn base_scarves(&self) -> impl Iterator<Item = &ScarfInfo> {
        self.pickable_scarves().filter(|scarf| !scarf.code_only)
    }

    /// What New garden lists: agent scarves and the code scarves that do something once picked.
    pub fn pickable_scarves(&self) -> impl Iterator<Item = &ScarfInfo> {
        self.scarves.iter().filter(|scarf| scarf.pickable)
    }

    /// The word for the Safety gate while any garden is on Yolo: it always stands, so a garden on
    /// Yolo reads here and nowhere else.
    pub fn safety_word(&self) -> Option<Word> {
        let mut yolo = self.gardens.iter().filter(|garden| garden.safety == SafetySetting::Yolo);
        let first = yolo.next()?;
        let words = match yolo.count() {
            0 => format!("Yolo in {}", first.name),
            rest => format!("Yolo in {} gardens", rest + 1),
        };
        Some(Word { words, tone: Tone::Calm })
    }

    /// Whether `subject` is still there to be shown.
    pub fn holds(&self, subject: &Subject) -> bool {
        match subject {
            Subject::Home | Subject::Settings => true,
            Subject::Garden(id) => self.gardens.iter().any(|garden| garden.id == *id),
            Subject::Agent(id) => self.agents.iter().any(|agent| agent.session == *id),
            Subject::CodeTendy(id) => self.code_tendies.iter().any(|tendy| tendy.id == *id),
        }
    }

    /// The Tendy that floats over `subject`'s board. An agent's board is that Tendy's garden, chatting
    /// in its own region, so none floats there. No garden holds a Tendy of its own yet, so the rest
    /// show Home's.
    pub fn floating_tendy(&self, subject: &Subject) -> Option<&SessionId> {
        let tendy = self.home_tendy.as_ref().filter(|tendy| self.agents.iter().any(|agent| agent.session == **tendy));
        tendy.filter(|_| !matches!(subject, Subject::Agent(_)))
    }

    /// Every garden but Home itself, which the palette opens.
    pub fn listed_gardens(&self) -> impl Iterator<Item = &Garden> {
        self.gardens.iter().filter(|garden| garden.id != HOME)
    }

    /// The gardens `garden`'s Gardens region shows: those made just inside it, and on Home's the
    /// Errands garden too, which sits inside none.
    pub fn gardens_in<'a>(&'a self, garden: &'a GardenId) -> impl Iterator<Item = &'a Garden> {
        self.listed_gardens().filter(move |shown| shown.within.as_ref().map_or(*garden == HOME, |within| within == garden))
    }

    /// What code Tendy `tendy` drew in `region` of its own board.
    pub fn drawn_by_tendy(&self, tendy: &TendyId, region: &str) -> Option<&View> {
        self.tendy_drawn.iter().find(|drawn| drawn.tendy == *tendy && drawn.region.as_str() == region).map(|drawn| &drawn.view)
    }

    /// The first word code Tendy `tendy` drew of how it stands.
    pub fn tendy_word(&self, tendy: &TendyId) -> Option<&Word> {
        self.drawn_by_tendy(tendy, "state").and_then(|view| match view {
            View::Word(word) => Some(word),
            View::Stack(stack) => stack.items.iter().find_map(|item| if let View::Word(word) = item { Some(word) } else { None }),
            _ => None,
        })
    }

    /// What `tendy` says of how it stands: the Safety gate says Yolo where it would say its state,
    /// any Tendy otherwise what it drew.
    pub fn tendy_says(&self, tendy: &CodeTendy) -> Option<Word> {
        let yolo = (tendy.scarf.as_str() == GATE).then(|| self.safety_word()).flatten();
        yolo.or_else(|| self.tendy_word(&tendy.id).cloned())
    }

    /// What the Home Tendy drew as this morning's stand-up; none until it has.
    pub fn standup(&self) -> Option<&View> {
        let tendy = self.home_tendy.as_ref()?;
        self.drawn.iter().find(|drawn| drawn.session == *tendy && drawn.region.as_str() == "standup").map(|drawn| &drawn.view)
    }
}

/// One row of a plan, as a track's segment shows it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    Shipped,
    Working,
    Asked,
    Stalled,
    NotYet,
}

/// A region a code Tendy drew on its own board.
#[derive(Debug, Clone, PartialEq)]
pub struct TendyDrawn {
    pub tendy: TendyId,
    pub region: RegionId,
    pub view: View,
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
    /// What it works on, where and on what, as its State line says them.
    pub facts: Vec<String>,
    /// The program it runs, the composer's chip.
    pub runs: Option<String>,
    /// Whether it holds a worktree: with none, its board has no desk.
    pub worktree: bool,
    /// False when its program has no blocking hook (F8): its own commands run unjudged, and its
    /// roster row says it runs ungated.
    pub gated: bool,
    /// Its machine's link is down or signed out: which machine, how, and when it was last heard.
    pub away: Option<Away>,
    /// What its conversation said last, as one line.
    pub last_line: Option<String>,
}

/// A machine away, as a row on it says so: which, when it last answered, if it ever did, and how
/// it is away.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Away {
    pub machine: String,
    pub seen: Option<At>,
    pub how: AwayHow,
}

/// How a machine is away: its link down since a time, or signed out until the person signs in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AwayHow {
    Down { since: At },
    SignedOut,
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
