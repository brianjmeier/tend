//! Whose a window is and what is over it, as the X server itself knows it.

use std::time::Duration;

use x11rb::connection::Connection;
use x11rb::protocol::composite::ConnectionExt as _;
use x11rb::protocol::res::{ClientIdMask, ClientIdSpec, ConnectionExt as _};
use x11rb::protocol::xproto::{AtomEnum, ClientMessageEvent, ConnectionExt as _, EventMask, GrabMode, GrabStatus, MapState, Window};
use x11rb::rust_connection::RustConnection;

use crate::frames::{Frame, Sized};
use crate::keyboard::Persons;
use crate::keys::Screen;
use crate::{Spot, cover};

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

#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Dialog,
    Menu,
    Tip,
}

/// What has the keyboard now.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Typed {
    /// A window of an app, by its process.
    App(u32),
    /// Something of a process that the window manager counts as no window, as a launcher that lies over them.
    Loose(u32),
    /// A program keeps every key for itself, whatever has the focus. Nobody tells which.
    Held,
    /// The desktop, or the window manager while no window has it.
    Desktop,
    Unknown,
}

/// Who has the keyboard, seen from an app.
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Keys {
    Here,
    /// Something that lies over the app in front, such as a launcher.
    Over,
    /// Another app, or the desktop, where the person went.
    Away,
    Unknown,
}

pub type Failed = Box<dyn std::error::Error>;

/// More than an app was seen to be late with what it says, which was 69 ms in Electron on a busy computer.
const LATE: Duration = Duration::from_millis(150);

impl Screen for Desk {
    fn owner(&self, window: Window) -> Option<u32> {
        Desk::owner(self, window).ok()
    }

    fn has_keyboard(&self, window: Window) -> bool {
        self.is_front(window) && Desk::owner(self, window).and_then(|pid| self.is_held_up(window, pid)).is_ok_and(|is_held_up| !is_held_up)
    }

    fn is_in_sight(&self, window: Window) -> bool {
        cover::shown(self, window).is_ok_and(|shown| shown.is_some())
    }

    fn waits(&self) {
        std::thread::sleep(LATE);
    }
}

impl Desk {
    pub fn open() -> Result<Self, Failed> {
        let (x, screen) = x11rb::connect(None)?;
        let root = x.setup().roots[screen].root;
        // The server names no window's own picture to a program that did not say this first.
        if let Ok(asked) = x.composite_query_version(0, 4) {
            let _ = asked.reply();
        }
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

    /// The process that manages the windows of this desktop.
    pub fn manager(&self) -> Option<u32> {
        self.numbers(self.root, "_NET_SUPPORTING_WM_CHECK").first().and_then(|window| self.owner(*window).ok())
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

    pub fn frame(&self, window: Window) -> Result<Frame, Failed> {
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

    /// The window on top at a place on the screen, among all but these.
    pub fn top_at(&self, at: (i32, i32), but: &[Window]) -> Option<Window> {
        let all = self.x.query_tree(self.root).ok()?.reply().ok()?.children;
        all.into_iter().rev().find(|one| !but.contains(one) && self.is_shown(*one) && self.frame(*one).is_ok_and(|frame| frame.holds(at)))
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

    /// Whether an open menu or list of the same app is on top at a point, counted from that window's top left.
    pub fn is_under_popup(&self, window: Window, point: Spot) -> bool {
        let read = || -> Result<bool, Failed> {
            let at = self.on_screen(window, point)?;
            let top = self.x.translate_coordinates(self.root, self.root, at.x.round() as i16, at.y.round() as i16)?.reply()?.child;
            Ok(top != x11rb::NONE && self.x.get_window_attributes(top)?.reply()?.override_redirect && self.owner(top)? == self.owner(window)?)
        };
        read().unwrap_or(false)
    }

    fn text(&self, window: Window, property: &str) -> String {
        let read = || -> Result<String, Failed> {
            let told = self.x.get_property(false, window, self.atom(property)?, AtomEnum::ANY, 0, 1024)?.reply()?;
            Ok(String::from_utf8_lossy(&told.value).into_owned())
        };
        read().unwrap_or_default()
    }

    /// Every window the window manager looks after. Empty when it does not say, since the one that is asked about is always among them.
    pub fn clients(&self) -> Vec<Window> {
        // Xfwm4 names no order while only one window is open.
        ["_NET_CLIENT_LIST_STACKING", "_NET_CLIENT_LIST"].iter().map(|list| self.numbers(self.root, list)).find(|all| !all.is_empty()).unwrap_or_default()
    }

    /// Where a window is, and after it the others its process has open. None when it is not that process's own.
    pub fn frames(&self, window: Window, pid: u32) -> Option<Vec<Frame>> {
        let is_apps = |one: Window| self.owner(one).is_ok_and(|owner| owner == pid);
        let own = self.frame(window).ok().filter(|_| is_apps(window))?;
        let others = self.clients().into_iter().filter(|one| *one != window && is_apps(*one)).filter_map(|one| self.frame(one).ok());
        Some(std::iter::once(own).chain(others).collect())
    }

    /// A window with its title, and without the shadow that GTK draws around its own.
    pub fn inside(&self, window: Window) -> Option<Sized> {
        let Frame { x, y, w, h } = self.frame(window).ok()?;
        let at = match self.numbers(window, "_GTK_FRAME_EXTENTS")[..] {
            [left, right, top, bottom] => {
                let [left, right, top, bottom] = [left, right, top, bottom].map(u32::cast_signed);
                Frame { x: x + left, y: y + top, w: w - left - right, h: h - top - bottom }
            }
            _ => Frame { x, y, w, h },
        };
        Some(Sized { at, title: self.title(window) })
    }

    /// The same of all its process has open, that window first.
    pub fn insides(&self, window: Window, pid: u32) -> Option<Vec<Sized>> {
        let is_apps = |one: Window| self.owner(one).is_ok_and(|owner| owner == pid);
        let own = self.inside(window).filter(|_| is_apps(window))?;
        Some(std::iter::once(own).chain(self.clients().into_iter().filter(|one| *one != window && is_apps(*one)).filter_map(|one| self.inside(one))).collect())
    }

    /// How many windows a process has open.
    pub fn count(&self, pid: u32) -> usize {
        self.clients().into_iter().filter(|one| self.owner(*one).is_ok_and(|owner| owner == pid)).count()
    }

    /// Whether something else of the same app gets the keys that come to a window: a menu that is open, or a dialog that holds up
    /// the app's other windows. The app says all the same that a field in the window has the cursor.
    fn is_held_up(&self, window: Window, pid: u32) -> Result<bool, Failed> {
        let menus = [self.atom("_NET_WM_WINDOW_TYPE_MENU")?, self.atom("_NET_WM_WINDOW_TYPE_POPUP_MENU")?, self.atom("_NET_WM_WINDOW_TYPE_DROPDOWN_MENU")?];
        let modal = self.atom("_NET_WM_STATE_MODAL")?;
        let is_apps = |one: Window| one != window && self.owner(one).is_ok_and(|owner| owner == pid);
        let is_menu = |one: Window| self.is_shown(one) && self.numbers(one, "_NET_WM_WINDOW_TYPE").iter().any(|kind| menus.contains(kind));
        // It holds them up on another workspace as well, where it is not shown.
        let is_modal = |one: Window| self.numbers(one, "_NET_WM_STATE").contains(&modal);
        Ok(self.clients().into_iter().any(|one| is_modal(one) && is_apps(one)) || self.x.query_tree(self.root)?.reply()?.children.into_iter().any(|one| is_menu(one) && is_apps(one)))
    }

    /// The window of an app that has the keyboard, with its process.
    pub fn typed_window(&self) -> Option<(Window, u32)> {
        let focus = self.x.get_input_focus().ok()?.reply().ok()?.focus;
        let around = if focus > 1 { self.around(focus).ok()? } else { return None };
        let clients = self.clients();
        let window = around.into_iter().find(|one| clients.contains(one))?;
        Some((window, Desk::owner(self, window).ok()?))
    }

    /// Whose keyboard it is now, when a window of an app has it.
    pub fn persons(&self) -> Option<Persons> {
        let (front, pid) = self.typed_window()?;
        let focus = self.x.get_input_focus().ok()?.reply().ok()?.focus;
        Some(Persons { focus, front, pid })
    }

    /// Whether another window of an app lies over that one.
    pub fn is_covered(&self, window: Window) -> bool {
        let all = self.clients();
        let Some(at) = all.iter().position(|one| *one == window) else { return false };
        let Ok(place) = self.frame(window) else { return false };
        all[at + 1..].iter().any(|one| self.is_shown(*one) && self.frame(*one).is_ok_and(|over| over.meets(place)))
    }

    /// Whether what the person types goes to nobody, as on the bare desktop.
    pub fn is_nobodys(&self) -> bool {
        self.typed() == Typed::Desktop
    }

    /// What the person's keys go to.
    fn typed(&self) -> Typed {
        let read = || -> Result<Typed, Failed> {
            let focus = self.x.get_input_focus()?.reply()?.focus;
            // 0 and 1 stand for no window and for any.
            if focus <= 1 {
                return Ok(Typed::Unknown);
            }
            if focus == self.root {
                return Ok(Typed::Desktop);
            }
            if let Some((_, pid)) = self.typed_window() {
                return Ok(Typed::App(pid));
            }
            let owner = Desk::owner(self, focus)?;
            Ok(if self.manager() == Some(owner) { Typed::Desktop } else { Typed::Loose(owner) })
        };
        read().unwrap_or(Typed::Unknown)
    }

    /// The process of the window that the window manager says is in front.
    fn active(&self) -> Option<u32> {
        self.numbers(self.root, "_NET_ACTIVE_WINDOW").first().and_then(|one| Desk::owner(self, *one).ok())
    }

    /// Whether a program keeps every key for itself, whatever window is in front. The server says so only by refusing the keyboard to a
    /// second one. It is asked for frozen and given back in the same breath: a key of the person's that comes in between stays in the
    /// server, is told to nobody, and then goes where it would have gone. Only while the server serves nobody else.
    pub fn is_keyboard_held(&self) -> Result<bool, Failed> {
        // Asked for the window that has it already, nobody hears of it. For another one the server tells both, and i3 takes a word to the
        // root window as a call to give the keyboard to the app again, also from a launcher.
        let focus = self.x.get_input_focus()?.reply()?.focus;
        let asked = self.x.grab_keyboard(true, if focus > 1 { focus } else { self.root }, x11rb::CURRENT_TIME, GrabMode::ASYNC, GrabMode::SYNC)?;
        self.x.ungrab_keyboard(x11rb::CURRENT_TIME)?;
        Ok(asked.reply()?.status != GrabStatus::SUCCESS)
    }

    /// Who has the keyboard, seen from an app, or from one that does not run. `is_held` says that a program keeps every key.
    pub fn keys(&self, pid: Option<u32>, is_held: bool) -> Keys {
        // Mutter says it of a launcher as well, which is no window it looks after.
        let is_window = self.numbers(self.root, "_NET_ACTIVE_WINDOW").first().is_some_and(|one| self.clients().contains(one));
        // An open menu of the app's own keeps them as well.
        let has_menu = || pid.is_some_and(|pid| self.has_menu(pid).unwrap_or(false));
        let typed = if is_held && !has_menu() { Typed::Held } else { self.typed() };
        keys(pid, typed, self.active().filter(|_| is_window))
    }

    /// The processes that have a window.
    pub fn processes(&self) -> Vec<u32> {
        let mut all: Vec<u32> = self.clients().into_iter().filter_map(|one| Desk::owner(self, one).ok()).collect();
        all.sort_unstable();
        all.dedup();
        all
    }

    /// Whether what the person types now may go to an app. It goes by app, since what is done in one of its windows can move the
    /// keyboard to another.
    pub fn may_be_typed_in(&self, pid: u32) -> bool {
        let typed_in = if let Typed::App(one) = self.typed() { Some(one) } else { None };
        may_type(pid, typed_in, self.active(), self.has_menu(pid).unwrap_or(true))
    }

    /// Whether a menu or a list of an app is open.
    pub fn has_menu(&self, pid: u32) -> Result<bool, Failed> {
        // Some apps keep a window of one pixel that nobody sees.
        let is_seen = |one: Window| self.is_shown(one) && self.frame(one).is_ok_and(|frame| frame.w > 1 && frame.h > 1);
        let is_open = |(one, kind): &(Window, Kind)| *kind == Kind::Menu && Desk::owner(self, *one).is_ok_and(|owner| owner == pid) && is_seen(*one);
        Ok(self.loose()?.iter().any(is_open))
    }

    /// What the window manager is not asked about, and so names neither: menus and tips.
    fn loose(&self) -> Result<Vec<(Window, Kind)>, Failed> {
        let is_loose = |one: Window| self.x.get_window_attributes(one).ok().and_then(|asked| asked.reply().ok()).is_some_and(|told| told.override_redirect);
        let tip = self.atom("_NET_WM_WINDOW_TYPE_TOOLTIP")?;
        let kind = |one: Window| if self.numbers(one, "_NET_WM_WINDOW_TYPE").contains(&tip) { Kind::Tip } else { Kind::Menu };
        Ok(self.x.query_tree(self.root)?.reply()?.children.into_iter().filter(|one| is_loose(*one)).map(|one| (one, kind(one))).collect())
    }

    /// The app's other windows that lie over this one: its dialogs, its menus and its tips.
    pub fn beside(&self, window: Window, pid: u32) -> Result<Vec<Beside>, Failed> {
        let place = self.frame(window)?;
        let is_apps = |one: Window| one != window && self.owner(one).is_ok_and(|owner| owner == pid) && self.is_shown(one);
        let lies_over = |one: Window| self.frame(one).is_ok_and(|over| over.w > 1 && over.h > 1 && over.meets(place));
        let dialogs = self.clients().into_iter().filter(|one| !self.numbers(*one, "WM_TRANSIENT_FOR").is_empty()).map(|one| (one, Kind::Dialog));
        let all = dialogs.chain(self.loose()?).filter(|(one, _)| is_apps(*one) && lies_over(*one));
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

/// `typed_in` is the process of the window that has the keyboard, `active` that of the one the window manager says is in front, and an open
/// menu takes the keyboard without either. What is not known counts as the person's.
fn may_type(pid: u32, typed_in: Option<u32>, active: Option<u32>, has_menu: bool) -> bool {
    has_menu || active == Some(pid) || typed_in.is_none_or(|one| one == pid)
}

/// `active` is the process of the app window in front, or None when none is.
fn keys(pid: Option<u32>, typed: Typed, active: Option<u32>) -> Keys {
    match typed {
        Typed::App(one) | Typed::Loose(one) if Some(one) == pid => Keys::Here,
        Typed::App(_) => Keys::Away,
        // A menu or a list of the app in front.
        Typed::Loose(one) if active == Some(one) => Keys::Away,
        Typed::Loose(_) | Typed::Held => Keys::Over,
        Typed::Desktop if active.is_none() => Keys::Away,
        // The window manager keeps it for a moment while a window comes to the front.
        Typed::Desktop | Typed::Unknown => Keys::Unknown,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn who_has_the_keyboard_is_told_as_on_the_mac() {
        let (notes, mail, launcher) = (70, 80, 90);
        let seen = |typed, active| keys(Some(notes), typed, active);
        assert_eq!(seen(Typed::App(notes), Some(notes)), Keys::Here);
        // An open list of its own can have it.
        assert_eq!(seen(Typed::Loose(notes), Some(mail)), Keys::Here);
        assert_eq!(seen(Typed::Loose(launcher), Some(notes)), Keys::Over);
        assert_eq!(seen(Typed::Loose(launcher), Some(mail)), Keys::Over);
        assert_eq!(seen(Typed::Loose(launcher), None), Keys::Over);
        for active in [None, Some(notes), Some(mail)] {
            assert_eq!(seen(Typed::Held, active), Keys::Over, "a program keeps every key while the app has the focus");
        }
        // The person went to another app, to a list of it, or to the desktop.
        assert_eq!(seen(Typed::App(mail), Some(mail)), Keys::Away);
        assert_eq!(seen(Typed::Loose(mail), Some(mail)), Keys::Away);
        assert_eq!(seen(Typed::Desktop, None), Keys::Away);
        for active in [None, Some(notes), Some(mail)] {
            assert_eq!(seen(Typed::Unknown, active), Keys::Unknown);
        }
        assert_eq!(seen(Typed::Desktop, Some(notes)), Keys::Unknown);
        // Seen from an app that does not run, somebody else always has it.
        assert_eq!(keys(None, Typed::App(mail), Some(mail)), Keys::Away);
        assert_eq!(keys(None, Typed::Loose(launcher), Some(mail)), Keys::Over);
    }

    #[test]
    fn an_app_is_left_to_the_person_unless_another_one_is_known_to_have_the_keyboard() {
        let (notes, mail) = (70, 80);
        assert!(!may_type(notes, Some(mail), Some(mail), false));
        assert!(!may_type(notes, Some(mail), None, false));
        assert!(may_type(notes, Some(notes), Some(notes), false));
        // The keyboard follows a window that comes to the front a moment later, and the other way round.
        assert!(may_type(notes, Some(mail), Some(notes), false));
        assert!(may_type(notes, Some(notes), Some(mail), false));
        // Nothing has it, or what has it is no app's window.
        assert!(may_type(notes, None, Some(mail), false));
        assert!(may_type(notes, None, None, false));
        // A menu of its own is open while another window has it.
        assert!(may_type(notes, Some(mail), Some(mail), true));
    }
}
