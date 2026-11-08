//! Windows, tabs and splits, every window equal: a window holds tabs, a tab a split tree of panes,
//! each pane one board on its own path. A board opens in the pane, beside it, in a new tab or in a
//! new window; any tab, split or pane moves to another window, into a new one, or back. The layout
//! is kept in the app's own data folder and comes back at launch.

mod back;
mod bar;
pub mod seam;
mod view;

use std::io;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tend_view::{BoardPath, Data, SessionId, Subject};
use tend_world::{Files, Install};

pub use self::back::use_system_back;
pub use self::bar::{Facts, GATE, facts};
pub use self::view::{FramedWindow, FramedWindowProps, Mark, Seen, Window, WindowProps, mark_of};

/// Whether a tab let go at `at`, with no window taking it, was dropped outside its window `size`
/// large: it then opens in a window of its own.
pub fn torn_off(at: (f64, f64), size: (f64, f64)) -> bool {
    at.0 < 0.0 || at.1 < 0.0 || at.0 >= size.0 || at.1 >= size.1
}

/// A window, by an id that stays its own while others open and close.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct WindowId(pub u32);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Layout {
    pub windows: Vec<WindowLayout>,
    /// Where each board's seam between its drawn part and its chat was left, as the share before it;
    /// a board not here stands on its template's own split. Agent boards share `agent_board`.
    #[serde(default)]
    pub boards: Vec<(Subject, f32)>,
    /// The one split every agent board stands on once the person moved one (9l, "share one").
    #[serde(default)]
    pub agent_board: Option<f32>,
    /// The floating Tendy's chat as the person last sized it in each window, in points; a window not
    /// here shows it at its own size.
    #[serde(default)]
    pub tendy_chats: Vec<(WindowId, (f32, f32))>,
}

/// How many boards' seams the layout keeps, the latest moved last.
const KEPT_BOARDS: usize = 64;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WindowLayout {
    pub id: WindowId,
    pub tabs: Vec<Tab>,
    pub active: usize,
}

/// A tab: its split tree, and the pane in it that has the focus.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Tab {
    pub split: Split,
    pub focus: Vec<usize>,
}

/// A pane on its board path, or panes side by side (a row) or one over another (a column), each
/// with its share.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Split {
    Pane(#[serde(with = "path")] BoardPath),
    Row(Vec<(Split, f32)>),
    Column(Vec<(Split, f32)>),
}

/// What moves: a whole tab, or a pane or split inside one, by its place in the tree.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Piece {
    Tab { window: WindowId, tab: usize },
    Split { window: WindowId, tab: usize, at: Vec<usize> },
}

/// Where it goes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    NewWindow,
    /// A new tab at the end of the window's tabs.
    Tab(WindowId),
    /// Beside a pane or split, right of it or below it.
    Beside {
        window: WindowId,
        tab: usize,
        at: Vec<usize>,
        edge: Edge,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Edge {
    Right,
    Down,
}

/// How a board opens.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Opening {
    /// In the focused pane, over what it shows.
    Here,
    Beside(Edge),
    Tab,
    Window,
}

/// A split never holds no panes; one emptied by a move is this until the move tidies it away.
const HOLE: Split = Split::Row(Vec::new());

impl Split {
    fn open_boards(&self) -> Vec<&Subject> {
        match self {
            Split::Pane(path) => path.subjects().last().into_iter().collect(),
            Split::Row(parts) | Split::Column(parts) => parts.iter().flat_map(|(part, _)| part.open_boards()).collect(),
        }
    }

    fn at(&self, at: &[usize]) -> Option<&Split> {
        let Some((first, rest)) = at.split_first() else { return Some(self) };
        match self {
            Split::Pane(_) => None,
            Split::Row(parts) | Split::Column(parts) => parts.get(*first)?.0.at(rest),
        }
    }

    fn at_mut(&mut self, at: &[usize]) -> Option<&mut Split> {
        let Some((first, rest)) = at.split_first() else { return Some(self) };
        match self {
            Split::Pane(_) => None,
            Split::Row(parts) | Split::Column(parts) => parts.get_mut(*first)?.0.at_mut(rest),
        }
    }

    /// Where its first pane is.
    fn first_pane(&self) -> Vec<usize> {
        match self {
            Split::Pane(_) => Vec::new(),
            Split::Row(parts) | Split::Column(parts) => parts.first().map_or_else(Vec::new, |(part, _)| [vec![0], part.first_pane()].concat()),
        }
    }

    /// Where each of its panes is, in reading order.
    fn panes(&self) -> Vec<Vec<usize>> {
        match self {
            Split::Pane(_) => vec![Vec::new()],
            Split::Row(parts) | Split::Column(parts) => {
                parts.iter().enumerate().flat_map(|(n, (part, _))| part.panes().into_iter().map(move |at| [vec![n], at].concat())).collect()
            }
        }
    }

    /// Without holes; a split left with one part is that part, and one left with none is a hole.
    fn tidied(self) -> Split {
        let tidy = |parts: Vec<(Split, f32)>| -> Vec<(Split, f32)> {
            parts.into_iter().map(|(part, share)| (part.tidied(), share)).filter(|(part, _)| *part != HOLE).collect()
        };
        let (parts, row) = match self {
            Split::Pane(path) => return Split::Pane(path),
            Split::Row(parts) => (tidy(parts), true),
            Split::Column(parts) => (tidy(parts), false),
        };
        match parts.len() {
            0 => HOLE,
            1 => parts.into_iter().next().map_or(HOLE, |(part, _)| part),
            _ => {
                let total: f32 = parts.iter().map(|(_, share)| share).sum();
                let parts = parts.into_iter().map(|(part, share)| (part, share / total)).collect();
                if row { Split::Row(parts) } else { Split::Column(parts) }
            }
        }
    }

    fn beside(self, other: Split, edge: Edge) -> Split {
        let parts = vec![(self, 0.5), (other, 0.5)];
        match edge {
            Edge::Right => Split::Row(parts),
            Edge::Down => Split::Column(parts),
        }
    }
}

impl Tab {
    /// A tab of one pane on `path`'s boards, with no history of its own yet.
    pub fn of(path: BoardPath) -> Tab {
        Tab { split: Split::Pane(path.without_history()), focus: Vec::new() }
    }

    /// What each of its panes has open, in reading order.
    pub fn open_boards(&self) -> Vec<&Subject> {
        self.split.open_boards()
    }

    /// The Tendy floating in the pane at `at`: the Tendy of what that pane shows, unless it is chatting
    /// on an agent's board in this tab, and only in the last pane that would show it.
    pub fn floating_at<'d>(&self, at: &[usize], data: &'d Data) -> Option<&'d SessionId> {
        let floating = |pane: &[usize]| match self.split.at(pane) {
            Some(Split::Pane(path)) => data.floating_tendy(&path.open_board()),
            _ => None,
        };
        let tendy = floating(at)?;
        let chatting = self.open_boards().iter().any(|board| matches!(board, Subject::Agent(session) if session == tendy));
        let last = self.split.panes().into_iter().rfind(|pane| floating(pane) == Some(tendy));
        (!chatting && last.as_deref() == Some(at)).then_some(tendy)
    }

    /// The focused pane's path.
    pub fn focused(&self) -> Option<&BoardPath> {
        match self.split.at(&self.focus) {
            Some(Split::Pane(path)) => Some(path),
            _ => None,
        }
    }

    fn focused_mut(&mut self) -> Option<&mut BoardPath> {
        match self.split.at_mut(&self.focus) {
            Some(Split::Pane(path)) => Some(path),
            _ => None,
        }
    }
}

impl Default for Layout {
    /// One window, one tab, Home.
    fn default() -> Layout {
        Layout {
            windows: vec![WindowLayout { id: WindowId(0), tabs: vec![Tab::of(BoardPath::home())], active: 0 }],
            boards: Vec::new(),
            agent_board: None,
            tendy_chats: Vec::new(),
        }
    }
}

impl Layout {
    pub fn window(&self, id: WindowId) -> Option<&WindowLayout> {
        self.windows.iter().find(|window| window.id == id)
    }

    fn window_mut(&mut self, id: WindowId) -> Option<&mut WindowLayout> {
        self.windows.iter_mut().find(|window| window.id == id)
    }

    fn active_mut(&mut self, id: WindowId) -> Option<&mut Tab> {
        let window = self.window_mut(id)?;
        window.tabs.get_mut(window.active)
    }

    /// The path of the pane at `at` in `tab` of `window`.
    pub fn pane(&self, window: WindowId, tab: usize, at: &[usize]) -> Option<&BoardPath> {
        match self.window(window)?.tabs.get(tab)?.split.at(at) {
            Some(Split::Pane(path)) => Some(path),
            _ => None,
        }
    }

    /// Sets that pane's path; writes nothing when it is already that.
    pub fn set_pane(&mut self, window: WindowId, tab: usize, at: &[usize], path: BoardPath) {
        if self.pane(window, tab, at).is_some_and(|held| *held != path)
            && let Some(Split::Pane(held)) = self.window_mut(window).and_then(|held| held.tabs.get_mut(tab)).and_then(|held| held.split.at_mut(at))
        {
            *held = path;
        }
    }

    /// Gives the focus to the pane at `at` of the window's active tab.
    pub fn focus(&mut self, window: WindowId, at: Vec<usize>) {
        if let Some(tab) = self.active_mut(window)
            && matches!(tab.split.at(&at), Some(Split::Pane(_)))
        {
            tab.focus = at;
        }
    }

    /// The focused pane of the window's active tab.
    pub fn focused(&self, window: WindowId) -> Option<&BoardPath> {
        let window = self.window(window)?;
        window.tabs.get(window.active)?.focused()
    }

    /// How many boards below Home the focused path stands.
    pub fn depth(&self, window: WindowId) -> usize {
        self.focused(window).map_or(0, |path| path.subjects().len() - 1)
    }

    /// Rises the focused path until it stands `depth` boards below Home, as the system's back does.
    pub fn rise_to(&mut self, window: WindowId, depth: usize) {
        if let Some(path) = self.focused_mut(window) {
            while path.subjects().len() > depth + 1 {
                path.rise();
            }
        }
    }

    pub fn focused_mut(&mut self, window: WindowId) -> Option<&mut BoardPath> {
        self.active_mut(window)?.focused_mut()
    }

    /// Opens `subject` from the window's focused pane: in it, beside it, in a new tab of the window or
    /// in a new window. A new pane's path starts where the focused one is, so it can rise back, with
    /// no history of its own yet.
    pub fn open(&mut self, window: WindowId, subject: Subject, how: Opening) {
        let Some(mut path) = self.focused(window).cloned() else { return };
        path.open(subject);
        match how {
            Opening::Here => {
                if let Some(focused) = self.focused_mut(window) {
                    *focused = path;
                }
            }
            Opening::Beside(edge) => self.split(window, path, edge),
            Opening::Tab => self.add_tab(window, Tab::of(path)),
            Opening::Window => {
                self.add_window(Tab::of(path));
            }
        }
    }

    /// A new pane on `path` beside the focused one, focused.
    pub fn split(&mut self, window: WindowId, path: BoardPath, edge: Edge) {
        let Some(tab) = self.active_mut(window) else { return };
        let focus = tab.focus.clone();
        if let Some(node) = tab.split.at_mut(&focus) {
            let held = std::mem::replace(node, HOLE);
            *node = held.beside(Split::Pane(path.without_history()), edge);
            tab.focus = [focus, vec![1]].concat();
        }
    }

    fn add_tab(&mut self, window: WindowId, tab: Tab) {
        if let Some(window) = self.window_mut(window) {
            window.tabs.push(tab);
            window.active = window.tabs.len() - 1;
        }
    }

    fn add_window(&mut self, tab: Tab) -> WindowId {
        let id = WindowId(self.windows.iter().map(|window| window.id.0 + 1).max().unwrap_or(0));
        self.windows.push(WindowLayout { id, tabs: vec![tab], active: 0 });
        id
    }

    /// Shows the window's tab `tab`.
    pub fn show_tab(&mut self, window: WindowId, tab: usize) {
        if let Some(window) = self.window_mut(window)
            && tab < window.tabs.len()
        {
            window.active = tab;
        }
    }

    /// The next tab (or the one before, `by` -1), round the end.
    pub fn step_tab(&mut self, window: WindowId, by: isize) {
        if let Some(window) = self.window_mut(window)
            && let Some(count) = isize::try_from(window.tabs.len()).ok().filter(|count| *count > 0)
        {
            let at = isize::try_from(window.active).unwrap_or(0);
            window.active = usize::try_from((at + by).rem_euclid(count)).unwrap_or(0);
        }
    }

    /// Closes the window's focused pane; its tab with its last pane, and the window with its last tab.
    pub fn close(&mut self, window: WindowId) {
        let Some(held) = self.window(window) else { return };
        let (tab, focus) = (held.active, held.tabs.get(held.active).map(|tab| tab.focus.clone()).unwrap_or_default());
        self.close_pane(window, tab, &focus);
    }

    /// Closes the pane at `at` of `tab`.
    pub fn close_pane(&mut self, window: WindowId, tab: usize, at: &[usize]) {
        if let Some(node) = self.window_mut(window).and_then(|held| held.tabs.get_mut(tab)).and_then(|held| held.split.at_mut(at)) {
            *node = HOLE;
        }
        self.tidy();
    }

    /// Closes the window `id` with every tab in it, as its close button does.
    pub fn close_window(&mut self, id: WindowId) {
        self.windows.retain(|window| window.id != id);
        self.tidy();
    }

    /// Closes the window's tab `tab`.
    pub fn close_tab(&mut self, window: WindowId, tab: usize) {
        if let Some(held) = self.window_mut(window).and_then(|held| held.tabs.get_mut(tab)) {
            held.split = HOLE;
        }
        self.tidy();
    }

    /// The shares of the parts either side of seam `seam` (after part `seam`) of the split at `at`.
    pub fn seam(&self, window: WindowId, tab: usize, at: &[usize], seam: usize) -> Option<(f32, f32)> {
        match self.window(window)?.tabs.get(tab)?.split.at(at)? {
            Split::Row(parts) | Split::Column(parts) => Some((parts.get(seam)?.1, parts.get(seam + 1)?.1)),
            Split::Pane(_) => None,
        }
    }

    /// Gives the parts either side of that seam these shares; the other parts keep theirs.
    pub fn set_seam(&mut self, window: WindowId, tab: usize, at: &[usize], seam: usize, (before, after): (f32, f32)) {
        if let Some(Split::Row(parts) | Split::Column(parts)) = self.split_mut(window, tab, at)
            && seam + 1 < parts.len()
        {
            parts[seam].1 = before;
            parts[seam + 1].1 = after;
        }
    }

    /// Gives every part of the split at `at` the same share.
    pub fn even(&mut self, window: WindowId, tab: usize, at: &[usize]) {
        if let Some(Split::Row(parts) | Split::Column(parts)) = self.split_mut(window, tab, at) {
            #[expect(clippy::cast_precision_loss, reason = "a split holds a handful of parts")]
            let share = 1.0 / parts.len() as f32;
            for part in parts.iter_mut() {
                part.1 = share;
            }
        }
    }

    fn split_mut(&mut self, window: WindowId, tab: usize, at: &[usize]) -> Option<&mut Split> {
        self.window_mut(window)?.tabs.get_mut(tab)?.split.at_mut(at)
    }

    /// The floating Tendy's chat size in `window`, where the person left it.
    pub fn tendy_chat(&self, window: WindowId) -> Option<(f32, f32)> {
        self.tendy_chats.iter().find(|(held, _)| *held == window).map(|(_, size)| *size)
    }

    pub fn set_tendy_chat(&mut self, window: WindowId, size: (f32, f32)) {
        self.tendy_chats.retain(|(held, _)| *held != window);
        self.tendy_chats.push((window, size));
    }

    /// The share before the seam between `board`'s drawn part and its chat, where it was left.
    pub fn board_share(&self, board: &Subject) -> Option<f32> {
        match board {
            Subject::Agent(_) => self.agent_board,
            _ => self.boards.iter().find(|(kept, _)| kept == board).map(|(_, share)| *share),
        }
    }

    pub fn set_board_share(&mut self, board: Subject, share: f32) {
        self.even_board(&board);
        if let Subject::Agent(_) = board {
            self.agent_board = Some(share);
            return;
        }
        self.boards.push((board, share));
        let over = self.boards.len().saturating_sub(KEPT_BOARDS);
        self.boards.drain(..over);
    }

    /// Puts `board`'s seam back on its template's own split.
    pub fn even_board(&mut self, board: &Subject) {
        match board {
            Subject::Agent(_) => self.agent_board = None,
            _ => self.boards.retain(|(kept, _)| kept != board),
        }
    }

    /// Moves `what` to `to`. A piece dropped into itself, or naming nothing, stays where it was.
    pub fn move_to(&mut self, what: Piece, to: Target) {
        let before = self.clone();
        let Some(piece) = self.take(&what) else { return };
        let placed = match to {
            Target::NewWindow => {
                self.add_window(piece);
                true
            }
            Target::Tab(window) => {
                let found = self.window(window).is_some();
                self.add_tab(window, piece);
                found
            }
            Target::Beside { window, tab, at, edge } => {
                let node =
                    self.window_mut(window).and_then(|held| held.tabs.get_mut(tab)).and_then(|held| held.split.at_mut(&at)).filter(|node| **node != HOLE);
                match node {
                    Some(node) => {
                        let held = std::mem::replace(node, HOLE);
                        *node = held.beside(piece.split, edge);
                        true
                    }
                    None => false,
                }
            }
        };
        if placed {
            self.tidy();
        } else {
            *self = before;
        }
    }

    /// `what` as a tab of its own, keeping the focus it held inside it; its place left a hole.
    fn take(&mut self, what: &Piece) -> Option<Tab> {
        let (window, tab, at): (WindowId, usize, &[usize]) = match what {
            Piece::Tab { window, tab } => (*window, *tab, &[]),
            Piece::Split { window, tab, at } => (*window, *tab, at),
        };
        let held = self.window_mut(window)?.tabs.get_mut(tab)?;
        let focus = held.focus.strip_prefix(at).map(<[usize]>::to_vec);
        let split = std::mem::replace(held.split.at_mut(at)?, HOLE);
        (split != HOLE).then(|| {
            let focus = focus.unwrap_or_else(|| split.first_pane());
            Tab { split, focus }
        })
    }

    /// No holes, no empty tab, no window without a tab; each window's active tab on something that is
    /// there. A tab's focus stays on its pane; a pane gone hands it to the one that follows it in
    /// reading order, or the one before when none does. A layout left with no window at all is one
    /// window on Home.
    fn tidy(&mut self) {
        for window in &mut self.windows {
            let active = window.active;
            let mut kept = Vec::with_capacity(window.tabs.len());
            for (at, tab) in std::mem::take(&mut window.tabs).into_iter().enumerate() {
                let before_focus = tab.split.panes().iter().filter(|pane| **pane < tab.focus).count();
                let split = tab.split.tidied();
                if split == HOLE {
                    if at < active {
                        window.active = window.active.saturating_sub(1);
                    }
                    continue;
                }
                let panes = split.panes();
                let focus = panes.get(before_focus.min(panes.len().saturating_sub(1))).cloned().unwrap_or_default();
                kept.push(Tab { split, focus });
            }
            window.tabs = kept;
            window.active = window.active.min(window.tabs.len().saturating_sub(1));
        }
        self.windows.retain(|window| !window.tabs.is_empty());
        let open: Vec<WindowId> = self.windows.iter().map(|window| window.id).collect();
        self.tendy_chats.retain(|(window, _)| open.contains(window));
        if self.windows.is_empty() {
            self.windows = Layout::default().windows;
        }
    }
}

fn layout_file(install: &Install) -> PathBuf {
    install.data_dir.join("layout.json")
}

/// The windows, tabs and splits the app last saved for `install`; a first launch, or a file it
/// cannot read, is one window on Home.
pub async fn saved_layout(install: &Install, files: &dyn Files) -> Layout {
    let saved = files.read(&layout_file(install)).await.ok().and_then(|bytes| serde_json::from_slice::<Layout>(&bytes).ok());
    let mut layout = saved.unwrap_or_default();
    layout.tidy();
    layout
}

/// Keeps `layout` for the next launch, in the install's own data folder.
///
/// # Errors
/// The file cannot be written.
pub async fn save_layout(install: &Install, files: &dyn Files, layout: &Layout) -> io::Result<()> {
    files.write_atomic(&layout_file(install), serde_json::to_vec(layout)?.into()).await
}

/// A board path saved with its history and read back through `BoardPath::restored`, so it starts at
/// Home and holds no board twice whatever the file says.
mod path {
    use serde::{Deserialize, Deserializer, Serialize, Serializer};
    use tend_view::{BoardPath, Subject};

    #[derive(Serialize, Deserialize)]
    struct Saved {
        open: Vec<Subject>,
        behind: Vec<Vec<Subject>>,
        ahead: Vec<Vec<Subject>>,
    }

    pub fn serialize<S: Serializer>(path: &BoardPath, to: S) -> Result<S::Ok, S::Error> {
        Saved { open: path.subjects().to_vec(), behind: path.behind().to_vec(), ahead: path.ahead().to_vec() }.serialize(to)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(from: D) -> Result<BoardPath, D::Error> {
        let Saved { open, behind, ahead } = Saved::deserialize(from)?;
        Ok(BoardPath::restored(open, behind, ahead))
    }
}
