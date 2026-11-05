//! The catalog: every region shows one `View`, whether a code Tendy or agent drew it or `fill` built
//! it. Entries are generic, so no workflow concept enters the catalog. On the wire an entry is an
//! object tagged by `kind`; a kind this build does not know, or a known kind it cannot read, decodes
//! as `Unknown` and renders the "can't show this" box: one bad draw never blanks a board.

use serde::ser::Error as _;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;

use super::{ActionId, AskId, Asker, At, BoardId, GardenId, PageId, SessionId, SettingId, TendyId, WorkState};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum View {
    Stack(Stack),
    Row(Row),
    Card(Card),
    Heading(Heading),
    Prose(Prose),
    List(List),
    Chip(Chip),
    Face(Face),
    Grid(Grid),
    Ask(AskEntry),
    Note(Note),
    Progress(Progress),
    Board(Board),
    Conversation(Conversation),
    Desk(Desk),
    Setting(Setting),
    Press(Press),
    TimeLeft(TimeLeft),
    Opens(Opens),
    Page(Page),
    Word(Word),
    Placed(Placed),
    Unknown(Value),
}

/// How a word reads: plain, amber when it needs the person, red when it is broken.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Tone {
    Calm,
    Amber,
    Red,
}

/// A few words of state, as a code Tendy says how it stands: the first in what it draws on its
/// `state` region is its line on Home.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Word {
    pub words: String,
    pub tone: Tone,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Stack {
    pub items: Vec<View>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Row {
    pub items: Vec<View>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Card {
    pub items: Vec<View>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Heading {
    pub text: String,
    pub level: u8,
}

/// Markdown, never HTML: the app renders it with raw HTML shown as text, so no draw, an agent's
/// included, puts its own markup on a board.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Prose {
    pub markdown: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct List {
    pub items: Vec<View>,
}

/// A state chip; the renderer resolves the state's word and colour.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Chip {
    pub state: WorkState,
}

/// A Tendy's face, named by its session alone: whoever renders it reads the agent's state, scarf
/// and callsign from the data it holds then, so a face shows the live state and a draw cannot pick
/// its state, colour or name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Face {
    pub session: SessionId,
}

/// Rows of cells under labelled columns, each row's cells in its columns' order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Grid {
    pub columns: Vec<GridColumn>,
    pub rows: Vec<GridRow>,
}

/// A column's label, which never wraps, and what its drawer puts beside it (a switch, a name).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GridColumn {
    pub label: String,
    pub beside: Vec<View>,
}

/// A row: its header, which keeps its place and truncates last; what is drawn beside the header
/// (chips, tags, an author), each dropped whole before the header truncates; its cells; the press
/// the row runs, if any; and what its ⋯ menu offers, none when empty.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GridRow {
    pub header: String,
    pub beside: Vec<View>,
    pub cells: Vec<View>,
    pub press: Option<Press>,
    pub menu: Vec<Press>,
}

/// Embeds a live ask, by its asker and its id.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AskEntry {
    pub from: Asker,
    pub ask: AskId,
}

/// A note: who stepped in or refused, when, and what they said.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Note {
    pub by: String,
    pub at: At,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Progress {
    pub value: u32,
    pub max: u32,
}

/// A drawn board, fitted to its region.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Board {
    pub session: SessionId,
    pub board: BoardId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Conversation {
    pub session: SessionId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Desk {
    pub session: SessionId,
}

/// A field on a setting: on its whole value when `path` is empty, else on the place inside it
/// `path` names, each key a field of an object (a switch on one column of a setting kept per
/// column). `value` is what is there now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Setting {
    pub id: SettingId,
    pub path: Vec<String>,
    pub label: String,
    pub value: Value,
    pub control: Control,
}

impl Setting {
    /// The setting's value `now` with `value` at `path` and the rest as it was; `None` when `now`
    /// holds no place at `path`, so a write never makes one.
    pub fn write(mut now: Value, path: &[String], value: Value) -> Option<Value> {
        let place = path.iter().try_fold(&mut now, |at, key| at.get_mut(key.as_str()))?;
        *place = value;
        Some(now)
    }
}

/// The field Home's settings edit a setting with.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Control {
    Select {
        options: Vec<String>,
    },
    Toggle,
    Text,
    Secret,
    /// Any JSON value: a number, a list or an object.
    Json,
}

impl Control {
    /// Whether this field can write `value`: a select one of its options, a toggle a boolean, a
    /// text or secret field a string, and a JSON field any value.
    pub fn can_write(&self, value: &Value) -> bool {
        match self {
            Control::Select { options } => value.as_str().is_some_and(|chosen| options.iter().any(|option| option == chosen)),
            Control::Toggle => value.is_boolean(),
            Control::Text | Control::Secret => value.is_string(),
            Control::Json => true,
        }
    }
}

/// A press that calls `actions.invoke`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Press {
    pub label: String,
    pub action: ActionId,
    pub input: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub glyph: Option<PressGlyph>,
}

/// The mark a drawn press wears.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PressGlyph {
    Trash,
    Play,
    On,
    Off,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimeLeft {
    pub started_at: At,
    pub ms: u64,
}

/// A press that opens another board.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Opens {
    pub label: String,
    pub subject: Subject,
}

/// A component from the person's library placed on an agent's own board: the region shows the
/// component's live source, never a value an agent keeps rewriting. Only the daemon's `place` makes
/// one; a view an agent draws that holds one is refused.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Placed {
    pub component: super::ComponentId,
    pub source: super::Source,
}

/// A page a session drew, shown sandboxed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Page {
    pub session: SessionId,
    pub page: PageId,
}

/// What a session fills a region of its board with: a catalog entry, or a page it wrote, by its id
/// with its body. A fill names no session: the record of the session that filled it keeps it
/// (D11), so ending that session drops it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Fill {
    View(View),
    Page { page: PageId, body: PageBody },
}

/// A page's body: HTML, shown in a sandboxed frame, or markdown, shown as prose.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum PageBody {
    Html(String),
    Markdown(String),
}

/// Which board is open.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Subject {
    Home,
    Garden(GardenId),
    Agent(SessionId),
    CodeTendy(TendyId),
    Settings,
}

impl Subject {
    /// The board `garden` opens on: Home's, an agent's when it is that agent's own garden, else the
    /// garden's own.
    #[must_use]
    pub fn of_garden(garden: &super::GardenId) -> Subject {
        match garden.session() {
            Some(session) => Subject::Agent(session),
            None if *garden == super::HOME => Subject::Home,
            None => Subject::Garden(garden.clone()),
        }
    }
}

macro_rules! kinds {
    ($($variant:ident => $kind:literal),* $(,)?) => {
        impl View {
            /// The entry's `kind` on the wire; `None` for `Unknown`.
            pub fn kind(&self) -> Option<&'static str> {
                match self {
                    $(View::$variant(_) => Some($kind),)*
                    View::Unknown(_) => None,
                }
            }

            /// Reads a drawn value. Never fails: what it cannot read is `Unknown`.
            pub fn from_value(value: Value) -> View {
                let Some(kind) = value.get("kind").and_then(Value::as_str).map(str::to_owned) else { return View::Unknown(value) };
                let mut fields = value.clone();
                if let Value::Object(map) = &mut fields {
                    map.remove("kind");
                }
                match kind.as_str() {
                    $($kind => serde_json::from_value(fields).map(View::$variant).unwrap_or(View::Unknown(value)),)*
                    _ => View::Unknown(value),
                }
            }
        }

        impl Serialize for View {
            fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
                match self {
                    $(View::$variant(entry) => tagged(entry, $kind).map_err(S::Error::custom)?.serialize(s),)*
                    View::Unknown(value) => value.serialize(s),
                }
            }
        }
    };
}

kinds! {
    Stack => "stack", Row => "row", Card => "card", Heading => "heading", Prose => "prose", List => "list", Chip => "chip",
    Face => "face", Grid => "grid", Ask => "ask", Note => "note", Progress => "progress", Board => "board",
    Conversation => "conversation", Desk => "desk", Setting => "setting", Press => "press",
    TimeLeft => "timeLeft", Opens => "opens", Page => "page", Word => "word", Placed => "placed",
}

fn tagged(entry: &impl Serialize, kind: &str) -> Result<Value, serde_json::Error> {
    let mut value = serde_json::to_value(entry)?;
    if let Value::Object(map) = &mut value {
        map.insert("kind".to_owned(), Value::from(kind));
    }
    Ok(value)
}

impl<'de> Deserialize<'de> for View {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Value::deserialize(d).map(View::from_value)
    }
}
