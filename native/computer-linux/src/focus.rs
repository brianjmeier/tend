//! The fields of a window, read from AT-SPI, the accessibility tree of Linux desktops.

use std::time::{Duration, Instant};

use gtk::gio::{BusType, Cancellable, DBusCallFlags, DBusConnection, DBusConnectionFlags, bus_get_sync};
use gtk::glib::variant::ObjectPath;
use gtk::glib::{ToVariant, Variant, VariantTy};

use crate::Spot;

const REGISTRY: &str = "org.a11y.atspi.Registry";
const ROOT: &str = "/org/a11y/atspi/accessible/root";
const NULL: &str = "/org/a11y/atspi/null";
const ACCESSIBLE: &str = "org.a11y.atspi.Accessible";
const COMPONENT: &str = "org.a11y.atspi.Component";
const EDITS: &str = "org.a11y.atspi.EditableText";
const TEXT: &str = "org.a11y.atspi.Text";
const ACTION: &str = "org.a11y.atspi.Action";
/// The frame of reference the driver reads places in, too.
const ON_SCREEN: u32 = 0;
const COMBO_BOX: u32 = 11;
const FILE_CHOOSER: u32 = 19;
const MENU_BAR: u32 = 34;
const PASSWORD: u32 = 40;
const SPLIT_PANE: u32 = 53;
const TERMINAL: u32 = 60;
const EDITABLE: u32 = 7;
const FOCUSED: u32 = 12;
const MULTI_LINE: u32 = 17;
const SHOWING: u32 = 25;
const ALL: i32 = 1;
const ANY: i32 = 2;
const EACH_MS: i32 = 1000;
const WHOLE: Duration = Duration::from_secs(2);
const FOCUSES: Duration = Duration::from_millis(500);
const AT_MOST: usize = 4000;

#[derive(Clone, Debug, PartialEq)]
pub struct Node {
    app: String,
    path: String,
}

/// A field that text can go into.
#[derive(Debug, PartialEq)]
pub enum Field {
    /// The app takes text for it straight from the accessibility tree, whatever has the keyboard.
    Writes(Node),
    /// It takes keys once it has the app's own focus.
    Focuses(Node),
    /// A terminal, whose keys all go to one place.
    Terminal,
    Password,
}

pub struct Tree(DBusConnection);

impl Tree {
    pub fn open() -> Option<Self> {
        let session = bus_get_sync(BusType::Session, Cancellable::NONE).ok()?;
        let told = session
            .call_sync(Some("org.a11y.Bus"), "/org/a11y/bus", "org.a11y.Bus", "GetAddress", None, None, DBusCallFlags::NONE, EACH_MS, Cancellable::NONE)
            .ok()?;
        let (address,): (String,) = told.get()?;
        let flags = DBusConnectionFlags::AUTHENTICATION_CLIENT | DBusConnectionFlags::MESSAGE_BUS_CONNECTION;
        DBusConnection::for_address_sync(&address, flags, None, Cancellable::NONE).ok().map(Self)
    }

    fn ask(&self, node: &Node, interface: &str, method: &str, input: Option<&Variant>, answers: &str) -> Option<Variant> {
        let answers = VariantTy::new(answers).ok()?;
        self.0
            .call_sync(Some(&node.app), &node.path, interface, method, input, Some(answers), DBusCallFlags::NONE, EACH_MS, Cancellable::NONE)
            .ok()
    }

    fn nodes(told: &Variant) -> Option<Vec<Node>> {
        let (listed,): (Vec<(String, ObjectPath)>,) = told.get()?;
        Some(listed.into_iter().map(|(app, path)| Node { app, path: path.as_str().to_owned() }).filter(|one| one.path != NULL).collect())
    }

    fn children(&self, node: &Node) -> Option<Vec<Node>> {
        self.ask(node, ACCESSIBLE, "GetChildren", None, "(a(so))").as_ref().and_then(Self::nodes)
    }

    fn role(&self, node: &Node) -> Option<u32> {
        self.ask(node, ACCESSIBLE, "GetRole", None, "(u)")?.get::<(u32,)>().map(|(role,)| role)
    }

    fn has(&self, node: &Node, state: u32) -> Option<bool> {
        let (states,): (Vec<u32>,) = self.ask(node, ACCESSIBLE, "GetState", None, "(au)")?.get()?;
        Some(states.get((state / 32) as usize)? & (1 << (state % 32)) != 0)
    }

    fn pid(&self, app: &str) -> Option<u32> {
        let bus = Node { app: "org.freedesktop.DBus".to_owned(), path: "/org/freedesktop/DBus".to_owned() };
        self.ask(&bus, "org.freedesktop.DBus", "GetConnectionUnixProcessID", Some(&(app,).to_variant()), "(u)")?.get::<(u32,)>().map(|(pid,)| pid)
    }

    /// The app of a process, by the process the accessibility bus itself saw connect.
    fn apps(&self, pid: u32) -> Vec<Node> {
        let desk = Node { app: REGISTRY.to_owned(), path: ROOT.to_owned() };
        self.children(&desk).unwrap_or_default().into_iter().filter(|one| self.pid(&one.app) == Some(pid)).collect()
    }

    /// Asks the app itself for what matches, in one call. Not every toolkit answers.
    fn matching(&self, under: &Node, states: &[u32], roles: &[u32]) -> Option<Vec<Node>> {
        let bits = |set: &[u32], words: usize| {
            let mut all = vec![0u32; words];
            for one in set {
                all[(one / 32) as usize] |= 1 << (one % 32);
            }
            all.into_iter().map(u32::cast_signed).collect::<Vec<i32>>()
        };
        let none: Vec<String> = Vec::new();
        let attributes = Variant::parse(Some(VariantTy::new("a{ss}").ok()?), "{}").ok()?;
        let rule = Variant::tuple_from_iter([
            bits(states, 2).to_variant(),
            ALL.to_variant(),
            attributes,
            ALL.to_variant(),
            bits(roles, 4).to_variant(),
            (if roles.is_empty() { ALL } else { ANY }).to_variant(),
            none.to_variant(),
            ALL.to_variant(),
            false.to_variant(),
        ]);
        let input = Variant::tuple_from_iter([rule, 1u32.to_variant(), 0i32.to_variant(), true.to_variant()]);
        self.ask(under, "org.a11y.atspi.Collection", "GetMatches", Some(&input), "(a(so))").as_ref().and_then(Self::nodes)
    }

    /// The app's windows. Qt goes on telling of a dialog that was closed.
    fn shown(&self, pid: u32) -> Vec<Node> {
        self.apps(pid).iter().flat_map(|app| self.children(app).unwrap_or_default()).filter(|one| self.has(one, SHOWING) != Some(false)).collect()
    }

    /// The same, or the one of this title when several are open.
    fn windows(&self, pid: u32, title: &str) -> Vec<Node> {
        let all = self.shown(pid);
        if all.len() < 2 {
            return all;
        }
        let named: Vec<Node> = all.iter().filter(|one| self.name(one).as_deref() == Some(title)).cloned().collect();
        if named.is_empty() { all } else { named }
    }

    fn property(&self, node: &Node, interface: &str, name: &str) -> Option<Variant> {
        let told = self.ask(node, "org.freedesktop.DBus.Properties", "Get", Some(&(interface, name).to_variant()), "(v)")?;
        told.child_value(0).as_variant()
    }

    fn name(&self, node: &Node) -> Option<String> {
        self.property(node, ACCESSIBLE, "Name")?.get()
    }

    /// Whether an app's dialog of that title is one to choose a file. None when the app does not say.
    /// Some dialogs go by another name here. Then it is any of the app's windows, once it tells of as many as are `open`.
    pub fn is_chooser(&self, pid: u32, title: &str, open: usize) -> Option<bool> {
        let all = self.shown(pid);
        let named: Vec<Node> = all.iter().filter(|one| self.name(one).as_deref() == Some(title)).cloned().collect();
        let (from, is_told) = if named.is_empty() { (&all, all.len() >= open) } else { (&named, true) };
        let each: Vec<bool> = from.iter().map(|one| self.is_file_dialog(one)).collect::<Option<_>>()?;
        if each.contains(&true) { Some(true) } else { is_told.then_some(false) }
    }

    fn is_file_dialog(&self, dialog: &Node) -> Option<bool> {
        if self.role(dialog)? == FILE_CHOOSER {
            return Some(true);
        }
        let parts = self.children(dialog)?;
        // Qt 6 names the parts of its dialog in every app and language.
        let is_named = |node: &Node| self.property(node, ACCESSIBLE, "AccessibleId").and_then(|told| told.get::<String>()).is_some_and(|id| id.ends_with("QFileDialog") || id.ends_with(".lookInCombo"));
        if is_named(dialog) || parts.iter().any(is_named) {
            return Some(true);
        }
        // Qt 5 names nothing. No other dialog of its own has a list of folders over two panes.
        let roles: Vec<u32> = parts.iter().map(|part| self.role(part)).collect::<Option<_>>()?;
        Some(roles.contains(&COMBO_BOX) && roles.contains(&SPLIT_PANE))
    }

    /// Every part of a window that is of a kind, asked in one call where the app can search itself and read one by one where not.
    fn all(&self, window: &Node, state: Option<u32>, roles: &[u32]) -> Vec<Node> {
        let states: Vec<u32> = state.into_iter().collect();
        if let Some(found) = self.matching(window, &states, roles) {
            return found;
        }
        let until = Instant::now() + WHOLE;
        let mut left = vec![window.clone()];
        let mut found = Vec::new();
        let mut read = 0;
        while let Some(node) = left.pop() {
            read += 1;
            if read > AT_MOST || Instant::now() > until {
                break;
            }
            let is_role = roles.is_empty() || self.role(&node).is_some_and(|role| roles.contains(&role));
            if is_role && state.is_none_or(|state| self.has(&node, state) == Some(true)) {
                found.push(node.clone());
            }
            left.extend(self.children(&node).unwrap_or_default());
        }
        found
    }

    fn area(&self, node: &Node, at: Spot) -> Option<i64> {
        let told = self.ask(node, COMPONENT, "GetExtents", Some(&(ON_SCREEN,).to_variant()), "((iiii))")?;
        let ((x, y, w, h),) = told.get::<((i32, i32, i32, i32),)>()?;
        let is_in = at.x >= x.into() && at.y >= y.into() && at.x <= (x + w).into() && at.y <= (y + h).into();
        is_in.then_some(i64::from(w) * i64::from(h))
    }

    /// The field at a point of the screen, the smallest where one holds another.
    pub fn field(&self, pid: u32, title: &str, at: Spot) -> Option<Field> {
        let mut found: Vec<(i64, Node)> = Vec::new();
        for window in self.windows(pid, title) {
            let fields = self.all(&window, Some(EDITABLE), &[]).into_iter().chain(self.all(&window, None, &[PASSWORD, TERMINAL]));
            found.extend(fields.filter(|one| self.has(one, SHOWING) == Some(true)).filter_map(|one| Some((self.area(&one, at)?, one))));
        }
        let (_, node) = found.into_iter().min_by_key(|(area, _)| *area)?;
        match self.role(&node)? {
            PASSWORD => Some(Field::Password),
            TERMINAL => Some(Field::Terminal),
            _ if self.interfaces(&node).iter().any(|one| one == EDITS) => Some(Field::Writes(node)),
            _ => Some(Field::Focuses(node)),
        }
    }

    /// Whether a field takes several lines.
    pub fn is_area(&self, node: &Node) -> bool {
        self.has(node, MULTI_LINE) == Some(true)
    }

    fn interfaces(&self, node: &Node) -> Vec<String> {
        self.ask(node, ACCESSIBLE, "GetInterfaces", None, "(as)").and_then(|told| told.get::<(Vec<String>,)>()).map(|(all,)| all).unwrap_or_default()
    }

    /// Writes after what a field holds, and says whether the app took it.
    pub fn write(&self, node: &Node, text: &str) -> bool {
        let length = || self.property(node, TEXT, "CharacterCount").and_then(|told| told.get::<i32>());
        let Some(before) = length() else { return false };
        let size = i32::try_from(text.len()).unwrap_or(i32::MAX);
        let told = self.ask(node, EDITS, "InsertText", Some(&(before, text, size).to_variant()), "(b)");
        told.and_then(|told| told.get::<(bool,)>()).is_some_and(|(took,)| took) && length().is_some_and(|now| now > before)
    }

    /// Does what the app itself offers for a part of its window, by the first of these names it has.
    fn act(&self, node: &Node, names: &[&str]) -> bool {
        let count = self.property(node, ACTION, "NActions").and_then(|told| told.get::<i32>()).unwrap_or(0);
        let named = |at: i32| self.ask(node, ACTION, "GetName", Some(&(at,).to_variant()), "(s)").and_then(|told| told.get::<(String,)>());
        let Some(at) = (0..count.min(16)).find(|at| named(*at).is_some_and(|(name,)| names.contains(&name.as_str()))) else { return false };
        self.ask(node, ACTION, "DoAction", Some(&(at,).to_variant()), "(b)").and_then(|told| told.get::<(bool,)>()).is_some_and(|(did,)| did)
    }

    /// Presses Return in a field that has an action for it.
    pub fn submit(&self, node: &Node) -> bool {
        self.act(node, &["activate"])
    }

    /// Puts the app's own cursor in a field, as a click there does, and says whether it is there.
    /// Asking the app for the focus instead would bring its window to the front on some desktops.
    pub fn focus(&self, node: &Node) -> bool {
        if self.has(node, FOCUSED) == Some(true) {
            return true;
        }
        if !self.act(node, &["activate", "doDefault", "click", "press"]) {
            return false;
        }
        let until = Instant::now() + FOCUSES;
        while Instant::now() < until {
            if self.has(node, FOCUSED) == Some(true) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        false
    }

    /// The names in an app's menu bar from the left, or None when it has none that can be read.
    pub fn menus(&self, pid: u32) -> Option<Vec<String>> {
        let windows = self.shown(pid);
        let bar = windows.iter().flat_map(|window| self.all(window, None, &[MENU_BAR])).find(|bar| self.has(bar, SHOWING) == Some(true))?;
        Some(self.children(&bar)?.iter().filter_map(|menu| self.name(menu)).collect())
    }
}
