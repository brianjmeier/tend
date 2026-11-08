//! ⌘K: one search over the gardens, agents, code Tendies, asks and drawn presses the app already
//! streams, the app's verbs with their keys, and a verb that files a report. Enter opens the board a
//! result names, or runs the press as its button does. A filter (its words and the kinds it keeps) is saved per board by the daemon (D21), the one
//! filter every board uses; no page keeps its own.

use std::collections::BTreeMap;
use std::rc::Rc;

use dioxus::prelude::*;
use dioxus_primitives::combobox::{Combobox, ComboboxEmpty, ComboboxInput, ComboboxList, ComboboxOption};
use tend_view::{Asker, BoardPath, Data, SessionId, Subject, View, resolve};
use tend_wire::next::{Card, GardenId, List, Press, Row, ScarfId, Stack, TendyState};

use crate::catalog::conversation::composer::Call;
use crate::catalog::garden_card::Tile;
use crate::catalog::press::{Actions, Pressing, run};
use crate::kit::modal::{Closes, Modal};
use crate::kit::tip::{Shows, Tip};

const SHEET: &str = include_str!("palette.css");

/// What a result is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Kind {
    Garden,
    Agent,
    CodeTendy,
    Ask,
    /// A press a session drew on a board.
    Action,
    Verb,
}

impl Kind {
    pub const ALL: [Kind; 6] = [Kind::Garden, Kind::Agent, Kind::CodeTendy, Kind::Ask, Kind::Action, Kind::Verb];

    pub fn word(self) -> &'static str {
        match self {
            Kind::Garden => "Gardens",
            Kind::Agent => "Agents",
            Kind::CodeTendy => "Code Tendies",
            Kind::Ask => "Asks",
            Kind::Action => "Actions",
            Kind::Verb => "Verbs",
        }
    }
}

/// The daemon's `tendies.start`, on the machine this app's daemon runs.
pub trait TendyStarts {
    fn start_tendy<'a>(&'a self, scarf: &'a ScarfId, garden: &'a GardenId) -> Call<'a, ()>;
}

/// What choosing a result does.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Does {
    Open(Subject),
    /// Runs the press, as its button on the board it was drawn on does.
    Press(Subject, Press),
    /// Starts a code Tendy wearing the scarf in the garden.
    Start(ScarfId, GardenId),
    Run(Command),
    /// Files the words typed as a report.
    Report,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub kind: Kind,
    pub label: String,
    pub detail: String,
    pub does: Does,
    /// The keys that do the same, for a verb that has them.
    pub keys: Option<&'static str>,
    /// A garden's colour slot, for the tile beside its name.
    pub tile: Option<u16>,
}

/// Every result ⌘K can find, in the order the data holds them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PaletteIndex {
    entries: Vec<Entry>,
}

/// The words a search keeps, every one somewhere in a result's label or detail, and the kinds it
/// keeps (every kind when none).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Filter {
    pub words: String,
    pub kinds: Vec<Kind>,
}

/// The index of `data`: gardens, agents, code Tendies, asks (each opening its asker's board), every
/// press a session drew (beside its callsign), then the verbs.
pub fn index(data: &Data) -> PaletteIndex {
    let open = |kind, label: &str, detail: String, subject| Entry { kind, label: label.to_owned(), detail, does: Does::Open(subject), keys: None, tile: None };
    let callsign =
        |session: &SessionId| data.agents.iter().find(|agent| agent.session == *session).map_or_else(|| session.to_string(), |agent| agent.callsign.clone());
    let gardens = data.listed_gardens().map(|garden| Entry {
        tile: Some(garden.slot),
        ..open(Kind::Garden, &garden.name, garden.goal.clone().unwrap_or_default(), Subject::Garden(garden.id.clone()))
    });
    let agents = data.agents.iter().map(|agent| {
        let scarf = data.scarves.iter().find(|scarf| scarf.id == agent.scarf).map_or_else(|| agent.scarf.to_string(), |scarf| scarf.name.clone());
        open(Kind::Agent, &agent.callsign, format!("{scarf} · {}", resolve(&agent.state).word), Subject::Agent(agent.session.clone()))
    });
    let tendies = data.code_tendies.iter().map(|tendy| open(Kind::CodeTendy, &tendy.name, "Code Tendy".to_owned(), Subject::CodeTendy(tendy.id.clone())));
    let asks = data.asks.iter().map(|ask| {
        let (who, board) = match &ask.from {
            Asker::Session(session) => (callsign(session), Subject::Agent(session.clone())),
            Asker::Tendy(tendy) => (
                data.code_tendies.iter().find(|code| code.id == *tendy).map_or_else(|| tendy.to_string(), |code| code.name.clone()),
                Subject::CodeTendy(tendy.clone()),
            ),
        };
        open(Kind::Ask, &ask.context, format!("Ask from {who}"), board)
    });
    let actions = data.drawn.iter().flat_map(|drawn| {
        let mut found = Vec::new();
        presses(&drawn.view, &mut found);
        let by = callsign(&drawn.session);
        let on = Subject::Agent(drawn.session.clone());
        found.into_iter().map(move |press| Entry {
            kind: Kind::Action,
            label: press.label.clone(),
            detail: by.clone(),
            does: Does::Press(on.clone(), press),
            keys: None,
            tile: None,
        })
    });
    let tendy_actions = data.tendy_drawn.iter().flat_map(|drawn| {
        let mut found = Vec::new();
        presses(&drawn.view, &mut found);
        let by = data.code_tendies.iter().find(|tendy| tendy.id == drawn.tendy).map_or_else(|| drawn.tendy.to_string(), |tendy| tendy.name.clone());
        let on = Subject::CodeTendy(drawn.tendy.clone());
        found.into_iter().map(move |press| Entry {
            kind: Kind::Action,
            label: press.label.clone(),
            detail: by.clone(),
            does: Does::Press(on.clone(), press),
            keys: None,
            tile: None,
        })
    });
    let verbs = VERBS.iter().map(|(label, does)| Entry {
        kind: Kind::Verb,
        label: (*label).to_owned(),
        detail: String::new(),
        tile: None,
        keys: match does {
            Does::Run(command) => keys_of(*command),
            Does::Open(_) | Does::Press(..) | Does::Start(..) | Does::Report => None,
        },
        does: does.clone(),
    });
    let runs = |scarf: &ScarfId, garden: &GardenId| {
        data.code_tendies.iter().any(|tendy| tendy.scarf == *scarf && tendy.garden == *garden && !matches!(tendy.state, TendyState::Stopped { .. }))
    };
    let starts = data.gardens.iter().flat_map(|garden| {
        let code = data.scarves.iter().filter(|scarf| scarf.code_only && garden.scarves.contains(&scarf.id) && !runs(&scarf.id, &garden.id));
        code.map(|scarf| Entry {
            tile: None,
            kind: Kind::Verb,
            label: format!("Start {}", scarf.name),
            detail: format!("Code Tendy in {}", garden.name),
            does: Does::Start(scarf.id.clone(), garden.id.clone()),
            keys: None,
        })
    });
    PaletteIndex { entries: gardens.chain(agents).chain(tendies).chain(asks).chain(actions).chain(tendy_actions).chain(starts).chain(verbs).collect() }
}

/// Every press in `view`, in the order it draws them: a grid row's own press before its menu.
fn presses(view: &View, found: &mut Vec<Press>) {
    match view {
        View::Press(press) => found.push(press.clone()),
        View::Stack(Stack { items }) | View::Row(Row { items }) | View::Card(Card { items }) | View::List(List { items }) => {
            items.iter().for_each(|item| presses(item, found));
        }
        View::Grid(grid) => {
            grid.columns.iter().flat_map(|column| &column.beside).for_each(|item| presses(item, found));
            for row in &grid.rows {
                row.beside.iter().chain(&row.cells).for_each(|item| presses(item, found));
                found.extend(row.press.iter().chain(&row.menu).cloned());
            }
        }
        View::Heading(_)
        | View::Prose(_)
        | View::Chip(_)
        | View::Face(_)
        | View::Ask(_)
        | View::Note(_)
        | View::Progress(_)
        | View::Board(_)
        | View::Conversation(_)
        | View::Desk(_)
        | View::Setting(_)
        | View::TimeLeft(_)
        | View::Opens(_)
        | View::Page(_)
        | View::Word(_)
        | View::Placed(_)
        | View::Unknown(_) => {}
    }
}

const VERBS: [(&str, Does); 7] = [
    ("Open Home", Does::Open(Subject::Home)),
    ("New window", Does::Run(Command::NewWindow)),
    ("Open Settings", Does::Run(Command::Settings)),
    ("Split right", Does::Run(Command::SplitRight)),
    ("Split down", Does::Run(Command::SplitDown)),
    ("Close", Does::Run(Command::Close)),
    ("Report a problem", Does::Report),
];

impl PaletteIndex {
    /// The results `filter` keeps: those whose label starts with its first word first, then the
    /// rest, each group in index order. Case and accents are ignored. Report a problem matches any
    /// words, since they are the report.
    pub fn search(&self, filter: &Filter) -> Vec<&Entry> {
        let words: Vec<String> = fold(&filter.words).split_whitespace().map(str::to_owned).collect();
        let (mut first, rest): (Vec<&Entry>, Vec<&Entry>) = self
            .entries
            .iter()
            .filter(|entry| filter.kinds.is_empty() || filter.kinds.contains(&entry.kind))
            .filter(|entry| {
                let text = fold(&format!("{} {}", entry.label, entry.detail));
                entry.does == Does::Report || words.iter().all(|word| text.contains(word.as_str()))
            })
            .partition(|entry| words.first().is_some_and(|word| fold(&entry.label).starts_with(word.as_str())));
        first.extend(rest);
        first
    }
}

fn fold(text: &str) -> String {
    text.chars().filter_map(|c| unaccent(c.to_lowercase().next().unwrap_or(c))).collect()
}

/// The letter under its accent, for the Latin letters names use; `@` and `#` drop.
fn unaccent(c: char) -> Option<char> {
    let plain = match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => 'a',
        'ç' => 'c',
        'è' | 'é' | 'ê' | 'ë' => 'e',
        'ì' | 'í' | 'î' | 'ï' => 'i',
        'ñ' => 'n',
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' => 'o',
        'ù' | 'ú' | 'û' | 'ü' => 'u',
        'ý' | 'ÿ' => 'y',
        '@' | '#' => return None,
        other => other,
    };
    Some(plain)
}

/// What a key does across the app.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Command {
    Palette,
    Settings,
    /// Closes the focused pane, and its tab with its last pane.
    Close,
    SplitRight,
    SplitDown,
    NextTab,
    PreviousTab,
    /// To the board the focused pane showed before.
    Back,
    /// Undoes a `Back`.
    Forward,
    /// A tab of its own on Home.
    NewTab,
    /// A window of its own on Home.
    NewWindow,
}

/// A key with ⌘ (Ctrl off a Mac), and Shift when `shift`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Binding {
    pub chord: &'static str,
    pub key: &'static str,
    pub shift: bool,
    pub command: Command,
}

const KEYMAP: [Binding; 11] = [
    Binding { chord: "⌘K", key: "k", shift: false, command: Command::Palette },
    Binding { chord: "⌘,", key: ",", shift: false, command: Command::Settings },
    Binding { chord: "⌘W", key: "w", shift: false, command: Command::Close },
    Binding { chord: "⌘\\", key: "\\", shift: false, command: Command::SplitRight },
    Binding { chord: "⌘⇧\\", key: "\\", shift: true, command: Command::SplitDown },
    Binding { chord: "⌘⇧]", key: "]", shift: true, command: Command::NextTab },
    Binding { chord: "⌘⇧[", key: "[", shift: true, command: Command::PreviousTab },
    Binding { chord: "⌘[", key: "[", shift: false, command: Command::Back },
    Binding { chord: "⌘]", key: "]", shift: false, command: Command::Forward },
    Binding { chord: "⌘T", key: "t", shift: false, command: Command::NewTab },
    Binding { chord: "⌘N", key: "n", shift: false, command: Command::NewWindow },
];

/// The app's keys.
pub fn keymap() -> &'static [Binding] {
    &KEYMAP
}

/// The keys that run `command`, as they are written.
pub fn keys_of(command: Command) -> Option<&'static str> {
    keymap().iter().find(|binding| binding.command == command).map(|binding| binding.chord)
}

/// What a key pressed with ⌘ (or Ctrl) and maybe Shift does. Shifted brackets and the backslash
/// arrive as `}`, `{` and `|` on most layouts, and count as their unshifted keys.
pub fn command_of(key: &str, shift: bool) -> Option<Command> {
    let key = match key {
        "}" => "]",
        "{" => "[",
        "|" => "\\",
        other => other,
    };
    keymap().iter().find(|binding| binding.shift == shift && binding.key.eq_ignore_ascii_case(key)).map(|binding| binding.command)
}

/// The daemon's filter store (D21's `save_filter` and `filter`), keyed by board.
pub trait FilterStore {
    fn save<'a>(&'a self, board: &'a Subject, filter: &'a Filter) -> Call<'a, ()>;
    /// The filter the daemon keeps for `board`, none until one is saved.
    fn read<'a>(&'a self, board: &'a Subject) -> Call<'a, Option<Filter>>;
}

/// The wire's clause a filter's kinds are kept under.
const KINDS: &str = "kind";

impl Filter {
    /// This filter as the daemon keeps it: its words, and its kinds under one clause.
    pub fn to_wire(&self) -> tend_wire::next::Filter {
        let kinds = self.kinds.iter().map(|kind| kind.word().to_owned()).collect();
        tend_wire::next::Filter { text: self.words.clone(), clauses: [(KINDS.to_owned(), kinds)].into(), options: BTreeMap::new() }
    }

    /// A filter the daemon kept; a kind this app does not know is left out.
    pub fn of_wire(kept: &tend_wire::next::Filter) -> Filter {
        let named = kept.clauses.get(KINDS).into_iter().flatten();
        Filter { words: kept.text.clone(), kinds: named.filter_map(|word| Kind::ALL.into_iter().find(|kind| kind.word() == word)).collect() }
    }
}

/// Files a report in the person's words (`reports.file`).
pub trait Reports {
    fn file<'a>(&'a self, words: &'a str) -> Call<'a, ()>;
}

/// The filters the daemon holds, one per board.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SavedFilters(pub Vec<(Subject, Filter)>);

impl SavedFilters {
    pub fn of(&self, board: &Subject) -> Filter {
        self.0.iter().find(|(held, _)| held == board).map(|(_, filter)| filter.clone()).unwrap_or_default()
    }

    pub fn set(&mut self, board: Subject, filter: Filter) {
        self.0.retain(|(held, _)| *held != board);
        self.0.push((board, filter));
    }
}

/// The ports the palette files and saves through.
#[derive(Clone)]
pub struct PalettePorts {
    pub filters: Rc<dyn FilterStore>,
    pub reports: Rc<dyn Reports>,
}

/// ⌘K over `index` while `open`, a dialog that holds the focus and gives it back to what had it when
/// Esc, a click outside or a choice closes it.
#[component]
pub fn Palette(open: bool, index: PaletteIndex, on_close: EventHandler<()>, on_command: EventHandler<Command>) -> Element {
    rsx! {
        style { {SHEET} }
        Modal { open, title: "Search", says: None, look: "palette", closes: Closes::Anywhere, on_close,
            Search { index, on_close, on_command }
        }
    }
}

/// The search, starting from the open board's saved filter. Enter (or a press) does the result
/// highlighted, the first when none is. Reads the open board from `Signal<BoardPath>`, the saved
/// filters from `Signal<SavedFilters>` and the daemon's calls from `PalettePorts`, the last two given
/// by the root.
#[component]
fn Search(index: PaletteIndex, on_close: EventHandler<()>, on_command: EventHandler<Command>) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    // shortcut: as the asks region, a palette without the root's saved filters or ports starts empty
    // and offers no save or report.
    let saved = try_use_context::<Signal<SavedFilters>>();
    let ports = try_use_context::<PalettePorts>();
    let actions = try_use_context::<Rc<dyn Actions>>();
    let tendy_starts = try_use_context::<Rc<dyn TendyStarts>>();
    let board = path.peek().open_board();
    let mut filter = use_signal(|| saved.map(|saved| saved.peek().of(&board)).unwrap_or_default());
    use_future({
        let (ports, board) = (ports.clone(), board.clone());
        move || {
            let (ports, board) = (ports.clone(), board.clone());
            async move {
                let (Some(ports), Some(mut saved)) = (ports, saved) else { return };
                if let Ok(Some(kept)) = ports.filters.read(&board).await {
                    let was = saved.peek().of(&board);
                    saved.write().set(board, kept.clone());
                    if *filter.peek() == was {
                        filter.set(kept);
                    }
                }
            }
        }
    });
    let mut refused = use_signal(|| None::<String>);
    let mut picked = use_signal(|| false);
    let unpicked = use_signal(|| None::<Entry>);

    let results: Vec<Entry> = index.search(&filter.read()).into_iter().cloned().collect();
    let mut settled = move |now| match now {
        Pressing::Ready => on_close.call(()),
        Pressing::Refused(why) => refused.set(Some(why)),
        Pressing::Busy => refused.set(None),
    };
    let choose = {
        let ports = ports.clone();
        move |entry: Entry| match entry.does {
            Does::Open(subject) => {
                path.write().open(subject);
                on_close.call(());
            }
            Does::Press(on, press) => {
                let Some(actions) = actions.clone() else { return };
                spawn(async move { run(actions.invoke(&on, &press.action, &press.input), &mut settled).await });
            }
            Does::Start(scarf, garden) => {
                let Some(starts) = tendy_starts.clone() else { return };
                spawn(async move { run(starts.start_tendy(&scarf, &garden), &mut settled).await });
            }
            Does::Run(command) => {
                on_close.call(());
                on_command.call(command);
            }
            Does::Report => {
                let Some(ports) = ports.clone() else { return };
                let words = filter.peek().words.trim().to_owned();
                if words.is_empty() {
                    refused.set(Some("Type what went wrong, then choose Report a problem.".to_owned()));
                    return;
                }
                spawn(async move {
                    match ports.reports.file(&words).await {
                        Ok(()) => on_close.call(()),
                        Err(why) => refused.set(Some(why)),
                    }
                });
            }
        }
    };
    let save = {
        let (ports, board) = (ports.clone(), board.clone());
        move |_| {
            let (Some(ports), Some(mut saved)) = (ports.clone(), saved) else { return };
            let (board, kept) = (board.clone(), filter.peek().clone());
            let before = saved.peek().of(&board);
            saved.write().set(board.clone(), kept.clone());
            spawn(async move {
                if let Err(why) = ports.filters.save(&board, &kept).await {
                    saved.write().set(board, before);
                    refused.set(Some(why));
                }
            });
        }
    };

    let first = results.first().cloned();
    let chosen = use_callback({
        let choose = choose.clone();
        move |entry: Option<Entry>| {
            picked.set(true);
            if let Some(entry) = entry {
                choose.clone()(entry);
            }
        }
    });

    rsx! {
        Combobox::<Entry> {
            "data-search": "",
            open: Some(true),
            value: Some(unpicked.into()),
            query: Some(filter.read().words.clone()),
            on_query_change: move |words: String| {
                picked.set(false);
                filter.write().words = words;
            },
            filter: |_: (String, String)| true,
            on_value_change: chosen,
            div {
                onkeyup: {
                    let choose = choose.clone();
                    move |event: KeyboardEvent| {
                        if event.key() == Key::Enter && !picked.replace(false) && let Some(entry) = first.clone() {
                            choose.clone()(entry);
                        }
                    }
                },
                ComboboxInput { aria_label: "Search gardens, agents, code Tendies, asks, actions and verbs" }
            }
            div { "data-kinds": "", role: "group", aria_label: "Kinds",
                for kind in Kind::ALL {
                    button {
                        r#type: "button",
                        "data-kind": kind.word(),
                        aria_pressed: filter.read().kinds.contains(&kind),
                        onclick: move |_| {
                            let mut held = filter.write();
                            match held.kinds.iter().position(|kept| *kept == kind) {
                                Some(found) => {
                                    held.kinds.remove(found);
                                }
                                None => held.kinds.push(kind),
                            }
                        },
                        "{kind.word()}"
                    }
                }
                if ports.is_some() && saved.is_some() {
                    button { r#type: "button", "data-save-filter": "", onclick: save, "★ Start here on this board" }
                }
            }
            if let Some(why) = refused() {
                p { role: "alert", "{why}" }
            }
            ComboboxList { aria_label: "Results",
                ComboboxEmpty { "data-no-results": "", "Nothing matches" }
                for (n, entry) in results.into_iter().enumerate() {
                    ComboboxOption::<Entry> {
                        key: "{entry.kind.word()} {entry.label} {entry.detail} {entry.does:?}",
                        index: n,
                        value: entry.clone(),
                        text_value: entry.label.clone(),
                        "data-result": entry.kind.word(),
                        if entry.does == Does::Report && !filter.read().words.trim().is_empty() {
                            span { "data-label": "", "{entry.label}: “{filter.read().words.trim()}”" }
                        } else {
                            span { "data-label": "",
                                if let Some(slot) = entry.tile {
                                    Tile { slot }
                                }
                                "{entry.label}"
                            }
                        }
                        if !entry.detail.is_empty() {
                            Tip { words: entry.detail.clone(), keys: None, shows: Shows::WhenCut,
                                press: {
                                    let detail = entry.detail.clone();
                                    move |tipped: Vec<Attribute>| rsx! { span { "data-detail": "", ..tipped, "{detail}" } }
                                },
                            }
                        }
                        if let Some(keys) = entry.keys {
                            kbd { "{keys}" }
                        }
                    }
                }
            }
        }
    }
}
