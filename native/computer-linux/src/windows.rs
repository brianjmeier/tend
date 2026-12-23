//! Whose a window is and what is over it, as the X server itself knows it.

use x11rb::connection::Connection;
use x11rb::protocol::res::{ClientIdMask, ClientIdSpec, ConnectionExt as _};
use x11rb::protocol::xproto::{AtomEnum, ClientMessageEvent, ConnectionExt as _, EventMask, MapState, Window};
use x11rb::rust_connection::RustConnection;

use crate::Spot;

pub struct Desk {
    pub x: RustConnection,
    pub root: Window,
}

/// What GTK calls its dialog to open or save a file, in every language.
const GTKS_CHOOSER: &str = "GtkFileChooserDialog";

/// Whether a dialog that shows files is up. The later ones say more.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Panel {
    None,
    Unsure,
    Up,
}

/// A window of the app that lies over the one that is asked about.
#[derive(Debug, serde::Serialize)]
pub struct Beside {
    window: Window,
    title: String,
    kind: Kind,
}

impl Beside {
    pub fn is_menu(&self) -> bool {
        matches!(self.kind, Kind::Menu)
    }
}

#[derive(Clone, Copy, Debug, serde::Serialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Dialog,
    Menu,
    Tip,
}

pub type Failed = Box<dyn std::error::Error>;

#[derive(Clone, Copy, Debug, PartialEq)]
struct Frame {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

impl Frame {
    fn meets(self, other: Self) -> bool {
        self.x < other.x + other.w && other.x < self.x + self.w && self.y < other.y + other.h && other.y < self.y + self.h
    }
}

impl Desk {
    pub fn open() -> Result<Self, Failed> {
        let (x, screen) = x11rb::connect(None)?;
        let root = x.setup().roots[screen].root;
        Ok(Self { x, root })
    }

    pub fn atom(&self, name: &str) -> Result<u32, Failed> {
        Ok(self.x.intern_atom(false, name.as_bytes())?.reply()?.atom)
    }

    fn numbers(&self, window: Window, property: &str) -> Vec<u32> {
        let read = || -> Result<Vec<u32>, Failed> {
            let told = self.x.get_property(false, window, self.atom(property)?, AtomEnum::ANY, 0, 1024)?.reply()?;
            Ok(told.value32().map(Iterator::collect).unwrap_or_default())
        };
        read().unwrap_or_default()
    }

    /// The process that opened the window, from the X server's own socket. What the window says of itself can be made up.
    pub fn owner(&self, window: Window) -> Result<u32, Failed> {
        let asked = [ClientIdSpec { client: window, mask: ClientIdMask::LOCAL_CLIENT_PID }];
        let told = self.x.res_query_client_ids(&asked)?.reply()?;
        let pid = told.ids.iter().filter(|one| u32::from(one.spec.mask) & u32::from(ClientIdMask::LOCAL_CLIENT_PID) != 0).find_map(|one| one.value.first().copied());
        pid.filter(|pid| *pid > 0).ok_or_else(|| "the X server knows no process for that window".into())
    }

    /// What the window says its app is called.
    pub fn class(&self, window: Window) -> String {
        let read = || -> Result<String, Failed> {
            let told = self.x.get_property(false, window, AtomEnum::WM_CLASS, AtomEnum::ANY, 0, 256)?.reply()?;
            let text = String::from_utf8_lossy(&told.value).into_owned();
            Ok(text.trim_end_matches('\0').rsplit('\0').next().unwrap_or_default().to_owned())
        };
        read().unwrap_or_default()
    }

    fn frame(&self, window: Window) -> Result<Frame, Failed> {
        let size = self.x.get_geometry(window)?.reply()?;
        let at = self.x.translate_coordinates(window, self.root, 0, 0)?.reply()?;
        Ok(Frame { x: at.dst_x.into(), y: at.dst_y.into(), w: size.width.into(), h: size.height.into() })
    }

    /// The window, the frames its window manager put around it, and the whole screen.
    pub fn around(&self, window: Window) -> Result<Vec<Window>, Failed> {
        let mut all = vec![window];
        let mut one = window;
        while one != self.root {
            one = self.x.query_tree(one)?.reply()?.parent;
            if one == x11rb::NONE {
                break;
            }
            all.push(one);
        }
        Ok(all)
    }

    pub fn outermost(&self, window: Window) -> Result<Window, Failed> {
        Ok(self.around(window)?.iter().rev().nth(1).copied().unwrap_or(window))
    }

    pub fn is_shown(&self, window: Window) -> bool {
        self.x.get_window_attributes(window).ok().and_then(|asked| asked.reply().ok()).is_some_and(|told| told.map_state == MapState::VIEWABLE)
    }

    /// Whether the window manager says that window is in front, and it has the keyboard as well. The second can come later.
    pub fn is_front(&self, window: Window) -> bool {
        let has_keyboard = || -> Result<bool, Failed> {
            let focus = self.x.get_input_focus()?.reply()?.focus;
            // 0 and 1 stand for no window and for any.
            Ok(focus > 1 && self.around(focus)?.contains(&window))
        };
        self.numbers(self.root, "_NET_ACTIVE_WINDOW").first() == Some(&window) && has_keyboard().unwrap_or(false)
    }

    /// Asks the window manager to bring a window to the front, and waits for it. Whether it did is read afterwards.
    pub fn raise(&self, window: Window, wait: impl Fn()) -> Result<(), Failed> {
        let active = self.atom("_NET_ACTIVE_WINDOW")?;
        // 2 says that a tool of the person's asks, as a taskbar does.
        let asked = ClientMessageEvent::new(32, window, active, [2, x11rb::CURRENT_TIME, 0, 0, 0]);
        self.x.send_event(false, self.root, EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY, asked)?.check()?;
        for _ in 0..50 {
            if self.is_front(window) {
                break;
            }
            wait();
        }
        Ok(())
    }

    /// Whether a pointer at each of these points inside the window reaches it. A window that lets the pointer through does not count, as Tend's bar does then.
    pub fn lands(&self, window: Window, points: &[Spot]) -> Result<bool, Failed> {
        let outer = self.outermost(window)?;
        for point in points {
            let (x, y) = (point.x.round() as i16, point.y.round() as i16);
            let on_root = self.x.translate_coordinates(window, self.root, x, y)?.reply()?;
            let top = self.x.translate_coordinates(self.root, self.root, on_root.dst_x, on_root.dst_y)?.reply()?.child;
            if top != outer {
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// Whether a point that counts from the window's top left is inside it.
    pub fn is_inside(&self, window: Window, point: Spot) -> Result<bool, Failed> {
        let size = self.x.get_geometry(window)?.reply()?;
        Ok(point.x >= 0.0 && point.y >= 0.0 && point.x < size.width.into() && point.y < size.height.into())
    }

    /// Whose the topmost window at a point is, counted from that window's top left.
    pub fn owner_at(&self, window: Window, point: Spot) -> Result<Option<u32>, Failed> {
        let at = self.on_screen(window, point)?;
        let mut top = self.root;
        // The window manager's frame is on top, and the app's own window is in it.
        loop {
            let below = self.x.translate_coordinates(self.root, top, at.x.round() as i16, at.y.round() as i16)?.reply()?.child;
            if below == x11rb::NONE {
                break;
            }
            top = below;
        }
        Ok(if top == self.root { None } else { self.owner(top).ok() })
    }

    fn text(&self, window: Window, property: &str) -> String {
        let read = || -> Result<String, Failed> {
            let told = self.x.get_property(false, window, self.atom(property)?, AtomEnum::ANY, 0, 1024)?.reply()?;
            Ok(String::from_utf8_lossy(&told.value).into_owned())
        };
        read().unwrap_or_default()
    }

    /// Every window the window manager looks after. Empty when it does not say, since the one that is asked about is always among them.
    fn clients(&self) -> Vec<Window> {
        // Xfwm4 names no order while only one window is open.
        ["_NET_CLIENT_LIST_STACKING", "_NET_CLIENT_LIST"].iter().map(|list| self.numbers(self.root, list)).find(|all| !all.is_empty()).unwrap_or_default()
    }

    /// How many windows a process has open.
    pub fn count(&self, pid: u32) -> usize {
        self.clients().into_iter().filter(|one| self.owner(*one).is_ok_and(|owner| owner == pid)).count()
    }

    /// The app's other windows that lie over this one: its dialogs, its menus and its tips.
    pub fn beside(&self, window: Window, pid: u32) -> Result<Vec<Beside>, Failed> {
        let place = self.frame(window)?;
        let is_apps = |one: Window| one != window && self.owner(one).is_ok_and(|owner| owner == pid) && self.is_shown(one);
        let lies_over = |one: Window| self.frame(one).is_ok_and(|over| over.w > 1 && over.h > 1 && over.meets(place));
        let dialogs = self.clients().into_iter().filter(|one| !self.numbers(*one, "WM_TRANSIENT_FOR").is_empty()).map(|one| (one, Kind::Dialog));
        // The window manager is not asked about a menu or a tip, and so names neither.
        let is_loose = |one: Window| self.x.get_window_attributes(one).ok().and_then(|asked| asked.reply().ok()).is_some_and(|told| told.override_redirect);
        let tip = self.atom("_NET_WM_WINDOW_TYPE_TOOLTIP")?;
        let kind = |one: Window| if self.numbers(one, "_NET_WM_WINDOW_TYPE").contains(&tip) { Kind::Tip } else { Kind::Menu };
        let loose = self.x.query_tree(self.root)?.reply()?.children.into_iter().filter(|one| is_loose(*one)).map(|one| (one, kind(one)));
        let all = dialogs.chain(loose).filter(|(one, _)| is_apps(*one) && lies_over(*one));
        Ok(all.map(|(one, kind)| Beside { window: one, title: self.title(one), kind }).collect())
    }

    /// Whether a window of an app is its dialog to choose a file, in which any file can be seen.
    /// GTK names its own on the window. Of any other dialog, `is_chooser` says what the app itself tells, or None when it does not.
    pub fn file_dialog(&self, window: Window, is_chooser: impl Fn(&str) -> Option<bool>) -> Panel {
        if self.text(window, "WM_WINDOW_ROLE") == GTKS_CHOOSER {
            return Panel::Up;
        }
        let is_dialog = !self.numbers(window, "WM_TRANSIENT_FOR").is_empty()
            || self.atom("_NET_WM_WINDOW_TYPE_DIALOG").is_ok_and(|dialog| self.numbers(window, "_NET_WM_WINDOW_TYPE").contains(&dialog));
        if !is_dialog {
            return Panel::None;
        }
        match is_chooser(&self.title(window)) {
            Some(true) => Panel::Up,
            Some(false) => Panel::None,
            None => Panel::Unsure,
        }
    }

    /// Whether the app of a window has a dialog to choose a file open, on any workspace, or another program's dialog lies over the window or belongs to the app.
    pub fn panel(&self, window: Window, pid: u32, is_service: impl Fn(u32) -> bool, is_chooser: impl Fn(&str) -> Option<bool>) -> Panel {
        let Ok(place) = self.frame(window) else { return Panel::Unsure };
        let is_apps = |one: Window| self.owner(one).is_ok_and(|owner| owner == pid);
        let each = self.clients().into_iter().map(|one| match self.owner(one) {
            Ok(owner) if owner == pid => self.file_dialog(one, &is_chooser),
            // One whose program nobody can tell counts, too.
            Ok(owner) if !is_service(owner) => Panel::None,
            _ if self.numbers(one, "WM_TRANSIENT_FOR").into_iter().any(&is_apps) => Panel::Up,
            _ if self.is_shown(one) && self.frame(one).map_or(true, |over| over.meets(place)) => Panel::Up,
            _ => Panel::None,
        });
        each.max().unwrap_or(Panel::Unsure)
    }

    pub fn title(&self, window: Window) -> String {
        self.text(window, "_NET_WM_NAME")
    }

    /// Where a point inside a window is on the screen.
    pub fn on_screen(&self, window: Window, at: Spot) -> Result<Spot, Failed> {
        let place = self.frame(window)?;
        Ok(Spot { x: f64::from(place.x) + at.x, y: f64::from(place.y) + at.y })
    }
}
