//! The fields of a window, read from AT-SPI, the accessibility tree of Linux desktops.

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use gtk::gio::{BusType, Cancellable, DBusCallFlags, DBusConnection, DBusConnectionFlags, DBusSignalFlags, bus_get_sync};
use gtk::glib::MainContext;
use gtk::glib::variant::ObjectPath;
use gtk::glib::{ToVariant, Variant, VariantTy};
use serde::{Deserialize, Serialize};

use x11rb::protocol::xproto::Window;

use crate::Spot;
use crate::frames::{self, Frame, Front, Lens, Sized};
use crate::identity;
use crate::keys::{Kind, Says, Screen as _};
use crate::kinds;
use crate::letters::{self, Letters};
use crate::pages::{self, Pace, Page, Patience};
use crate::pointer::{self, Direction};
use crate::windows::Desk;

const REGISTRY: &str = "org.a11y.atspi.Registry";
const ROOT: &str = "/org/a11y/atspi/accessible/root";
const NULL: &str = "/org/a11y/atspi/null";
const ACCESSIBLE: &str = "org.a11y.atspi.Accessible";
const APPLICATION: &str = "org.a11y.atspi.Application";
/// What GTK 4 calls itself. The one before it is gtk.
const GTK4: &str = "GTK";
const COMPONENT: &str = "org.a11y.atspi.Component";
const EDITS: &str = "org.a11y.atspi.EditableText";
const TEXT: &str = "org.a11y.atspi.Text";
const ACTION: &str = "org.a11y.atspi.Action";
const EVENTS: &str = "org.a11y.atspi.Event.Object";
/// The frame of reference the driver reads places in, too.
const ON_SCREEN: u32 = 0;
const VALUE: &str = "org.a11y.atspi.Value";
const SELECTION: &str = "org.a11y.atspi.Selection";
/// What the driver takes for a window too: an alert, a dialog, a dialog to choose a file, a frame and a window.
const WINDOWS: &[u32] = &[2, 16, 19, 23, 69];
const ACTIVE: u32 = 1;
const IN_WINDOW: u32 = 1;
/// How much of a text is asked for at once.
const PARAGRAPH: u32 = 4;
const COMBO_BOX: u32 = 11;
const FILE_CHOOSER: u32 = 19;
const MENU_BAR: u32 = 34;
const PASSWORD: u32 = 40;
/// A row of a list, a cell of a table and a row of a tree.
const ROWS: &[u32] = &[32, 56, 91];
const SPIN_BUTTON: u32 = 52;
/// What holds a value and may be no field: a pop-up menu, a dial, a list, a password field, a scroll bar, a slider, a field for a number, a terminal and a box of choices.
const HOLDERS: &[u32] = &[COMBO_BOX, 15, 31, PASSWORD, 48, 51, SPIN_BUTTON, TERMINAL, 98];
/// A menu, a menu that is up, a list, a window and a box of choices, inside which a pop-up menu keeps its choices.
const HOLDS_CHOICES: &[u32] = &[33, 41, 31, 69, 98];
/// A pop-up menu, a menu and one that is up.
const DROPS_DOWN: &[u32] = &[COMBO_BOX, 33, 41];
/// An entry of a menu, with a mark or without, and a row of a list.
const CHOICES: &[u32] = &[8, 32, 35, 45];
const SPLIT_PANE: u32 = 53;
const FILLER: u32 = 20;
const TERMINAL: u32 = 60;
const TEXT_FIELD: u32 = 61;
const ENTRY: u32 = 79;
const EDITABLE: u32 = 7;
const FOCUSED: u32 = 12;
const MULTI_LINE: u32 = 17;
const SELECTED: u32 = 23;
const SHOWING: u32 = 25;
const ALL: i32 = 1;
const ANY: i32 = 2;
const EACH_MS: i32 = 1000;
const WHOLE: Duration = Duration::from_secs(2);
/// How long an app has to say what has its cursor once its window has the keyboard.
const SAYS: Duration = Duration::from_millis(150);
const AT_MOST: usize = 4000;
/// As many as that can be read in the time there is.
const AT_MOST_EVERYWHERE: usize = 20_000;
const MOST_CHOICES: usize = 500;
const SHOWS_HIDDEN_FILES: &str = "item.toggle-show-hidden";
/// It lies four deep in GTK 4.18, and a dialog of an app's own has no more than so many parts down to there.
const CHOOSER_DEPTH: usize = 7;
const CHOOSER_PARTS: usize = 300;
const MOST_ACTIONS: i32 = 32;
/// The daemon waits ten seconds for an answer, and nothing is scrolled that nobody hears of.
const SCROLLS: Duration = Duration::from_secs(5);
/// How many things may lie around one another.
const DEEPEST: usize = 64;
/// The toolkits that were seen to say what is so in a window that nothing is seen of.
const TELL_UNSEEN: &[&str] = &["gtk", "Qt"];
/// Those that draw at broken scales as well, and tell their window without what the window manager puts around it.
const GO_BETWEEN: &[&str] = &["Qt", "Chromium"];
/// Those that take no press but one from a pointer. The driver sends any other app one for the place of a row that offers no action.
const TAKE_NO_MADE_UP_PRESS: &[&str] = &["gtk", "GTK", "Qt", "Chromium"];
/// What only holds other things. An app can have an empty one over all of its window, and the pointer goes through to what is drawn below.
const BARE: &[u32] = &[16, 20, 23, 24, 25, 28, 30, 36, 39, 46, 49, 53, 67, 68, 69, 70, 85, 86, 99, 110];
/// How far the middle of a row may be from where it was, as it is rounded on its way.
const MOVES: f64 = 3.0;
/// How long a page is asked what lies at a place, and how often.
const SURE_WITHIN: Duration = Duration::from_millis(500);
/// How long for each other place in a row whose middle is not reached.
const SURE_BESIDE_WITHIN: Duration = Duration::from_millis(120);
const ASKS_EVERY: Duration = Duration::from_millis(20);
/// How long a page that was at work is left to rest at most before the first question of a click, and before each after it.
const RESTS_FIRST: Duration = Duration::from_secs(1);
const RESTS: Duration = Duration::from_millis(400);
/// The toolkit that says at once what lies at a place in its page, before the page has looked.
const GUESSES: &str = "Chromium";
/// How far within or outside its edge a row is looked for beside its words.
const RIM: f64 = 2.0;
/// Across and down, where no page has anything, on any screen.
const OUTSIDE: i32 = -20_000;
/// What the driver counts as a page: something embedded, and the documents of all kinds.
const PAGES: &[u32] = &[78, 82, 92, 93, 94, 95, 96];

#[derive(Clone, Debug, PartialEq)]
pub struct Node {
    app: String,
    path: String,
}

/// A row of a look, by what the app called it then and where in the window it was.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Row {
    role: String,
    /// Its name. The driver makes one up for a row the app gave none.
    name: String,
    #[serde(flatten)]
    pub at: Spot,
}

/// What a row that takes text is now.
#[derive(Debug, PartialEq)]
pub enum Field {
    /// The app takes text for it straight from the accessibility tree, whatever has the keyboard.
    Writes(Node),
    /// It takes nothing but keys, as a field of a web page does.
    TakesKeys(Node),
    /// Its keys go to whatever runs in it, which can ask for a password and not say so.
    Terminal,
    Password,
    /// Nothing at that place takes text.
    Nowhere,
    /// What takes text at that place is not the row of the look, or more than one thing could be it.
    Another,
}

/// What a row that holds a value is now.
pub enum Holder {
    Of(Node),
    Password,
    Terminal,
    /// Nothing that holds a value is at that place.
    Gone,
    /// Something else is there, or more than one thing could be it.
    Another,
}

/// What became of a row since a look.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Since {
    Same,
    /// One of the same kind is there, under another name.
    Renamed,
    /// A password field is there.
    Secure,
    /// Not all that is there could be read.
    Unread,
    Changed,
}

/// How a thing stands to a row of a look.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Likeness {
    is_kind: bool,
    is_named: bool,
    is_secret: bool,
    /// Whether it said what it is: its kind, and for one of the row's kind its name too. Another may be a password field.
    is_read: bool,
}

/// A window as the app's own process tells of it.
pub struct Own {
    pub node: Node,
    /// Set when another window of the app has the same place. The driver tells of those together, and acts in any of them.
    pub among: Option<Among>,
    places: Places,
    /// Whether it is GTK 4, which tells the letters of a password.
    pub tells_letters: bool,
}

/// How the app tells where the things in a window are. Without a lens nobody can say it, as for a moment while the window is resized.
struct Places {
    /// For the whole screen, or only from the window's own corner, as GTK 4 does.
    from: u32,
    rest: Option<Lens>,
    /// The pages in it, looked for only in a window that is drawn at another scale than its app tells, and the lens for what is in them.
    pages: Vec<Node>,
    page: Option<Lens>,
}

impl Places {
    /// What is in a page is told as all the rest is.
    const fn alike(from: u32, rest: Option<Lens>) -> Self {
        Self { from, rest, pages: Vec::new(), page: rest }
    }
}

/// Where a pointer reaches a row.
#[derive(Debug, PartialEq)]
pub enum Reach {
    At(Spot),
    /// It moved, went away or lies under something else in its window.
    Nowhere,
    /// It is a choice of a list that is closed.
    Hidden,
    /// The app did not say what lies there.
    Unread,
}

/// The lenses for the places the driver reads, which it leaves as the app tells them.
#[derive(Debug, Serialize)]
pub struct Lenses {
    rest: Option<Lens>,
    page: Option<Lens>,
}

impl Own {
    /// Whether the window is not drawn at the size its app tells, so that the driver would miss what it aims at in it.
    pub fn is_enlarged(&self) -> bool {
        self.places.rest.is_none_or(|lens| lens.scale > 1.0)
    }

    /// None when the places the driver reads are right as they are.
    pub fn lenses(&self) -> Option<Lenses> {
        let Places { from, rest, page, .. } = self.places;
        (from == ON_SCREEN && rest != Some(Lens::SAME)).then_some(Lenses { rest, page })
    }

    const fn lens(&self, is_in_page: bool) -> Option<Lens> {
        if is_in_page { self.places.page } else { self.places.rest }
    }
}

/// Which of all the windows an app tells of it is.
#[derive(Debug, Serialize)]
pub struct Among {
    name: String,
    alike: usize,
    at: usize,
    of: usize,
}

/// GTK 3 can go on reporting a field as focused indefinitely after it said that field lost focus.
/// After such a loss a tree search alone cannot put the cursor back, even if it agrees twice.
#[derive(Default)]
struct Focus {
    here: Option<Node>,
    needs_event: bool,
}

impl Focus {
    /// Before GTK 3.24.42, the ATK focus tracker can keep a field focused from before this helper started.
    /// Without a known fix, wait for the app to announce where the cursor went.
    fn gtk(version: Option<&str>) -> Self {
        let patch = version.and_then(|v| v.strip_prefix("3.24.")).and_then(|v| v.parse::<u32>().ok());
        Self { here: None, needs_event: patch.is_none_or(|number| number < 42) }
    }

    fn changed(&mut self, thing: Node, has_it: bool) {
        if has_it {
            self.here = Some(thing);
        } else {
            self.needs_event = true;
            if self.here.as_ref() == Some(&thing) {
                self.here = None;
            }
        }
    }

    fn allows(&self, thing: &Node) -> bool {
        !self.needs_event || self.here.as_ref() == Some(thing)
    }
}

type Said = Arc<Mutex<Focus>>;

pub struct Tree {
    bus: DBusConnection,
    /// Where the bus leaves what apps say by themselves, until it is read.
    heard: MainContext,
    /// By the name of each app on the bus that was looked at. No other app is listened to.
    said: RefCell<HashMap<String, Said>>,
    /// Which windows were told apart from another at their place, though that has the same title. A window stays the same thing to its app.
    told_apart: RefCell<HashMap<Window, Node>>,
    /// The process behind each name on the bus, with those it was started from. A name is never given twice.
    lines: RefCell<HashMap<String, Vec<u32>>>,
    /// How fast the pages of Chromium answered, and what of them may still come.
    paces: RefCell<HashMap<String, Pace>>,
    since: Instant,
}

/// The page around a row, as it is asked what it shows.
struct Shows<'a> {
    tree: &'a Tree,
    own: &'a Own,
    page: &'a Node,
    /// Whether the row is in a page inside it.
    is_inside: bool,
    /// How long the page may be left to rest before the next question. A refusal costs a Tendy more than the first one is worth.
    rests: Cell<Duration>,
}

impl Shows<'_> {
    /// What lies at a place and all that is around it, from the inside out, and nothing where the page finds nothing that it tells of. Its order
    /// in the tree says nothing of what is drawn on top. None from one that did not say it in time.
    fn around(&self, at: Spot, within: Duration, is_short: bool) -> Option<Vec<Node>> {
        let toolkit = self.tree.toolkit_of(&Node { app: self.page.app.clone(), path: ROOT.to_owned() });
        if toolkit.is_none() && self.page.app == self.own.node.app {
            return None;
        }
        // A page of WebKit is told by a process of its own, which names no toolkit.
        let top = if toolkit.is_some_and(|name| name == GUESSES) {
            self.paced(|pace| pages::looks(self, pace, at, Patience { within, rests: self.rests.replace(RESTS), is_short, is_inside: self.is_inside }))?
        } else {
            sure(|| self.says(at), |one| self.tree.is_page(one), Instant::now() + within)?
        };
        Some(std::iter::successors(Some(top), |one| self.tree.parent(one)).take(DEEPEST).take_while(|one| one != self.page).collect())
    }

    /// Whether the page finds nothing at all at a place, right after it found something beside it.
    fn nothing(&self, at: Spot, is_known: impl Fn(&Node) -> bool) -> bool {
        self.paced(|pace| pages::finds_nothing(self, pace, at, is_known, Patience { within: SURE_WITHIN, rests: RESTS, is_short: false, is_inside: self.is_inside }))
    }

    fn paced<T>(&self, asks: impl FnOnce(&Cell<Pace>) -> T) -> T {
        let page = format!("{}{}", self.page.app, self.page.path);
        let pace = Cell::new(self.tree.paces.borrow().get(&page).copied().unwrap_or_default());
        let told = asks(&pace);
        self.tree.paces.borrow_mut().insert(page, pace.get());
        told
    }
}

impl Page for Shows<'_> {
    type Thing = Node;

    fn asks_outside(&self) {
        let _ = self.tree.named_at(self.own, self.page, (OUTSIDE, OUTSIDE));
    }

    fn says(&self, at: Spot) -> Option<Node> {
        // After a Stop nothing is done with the answer.
        if pointer::is_stopped() { None } else { self.tree.said_at(self.own, self.page, at) }
    }

    fn is_page(&self, thing: &Node) -> bool {
        thing == self.page
    }

    fn now(&self) -> Duration {
        self.tree.since.elapsed()
    }

    fn waits(&self, time: Duration) {
        std::thread::sleep(time);
    }
}

fn toolkit_name(answer: Option<Variant>) -> Option<String> {
    answer?.get::<String>().filter(|name| !name.trim().is_empty())
}

/// Qt on Xfce also registers the GTK root of its theme. Only a root that answers with no windows can be set aside.
fn window_root<T>(roots: impl IntoIterator<Item = T>, children: impl Fn(&T) -> Option<Vec<T>>) -> Option<(T, Vec<T>)> {
    let mut found = None;
    for root in roots {
        let windows = children(&root)?;
        if !windows.is_empty() {
            if found.is_some() {
                return None;
            }
            found = Some((root, windows));
        }
    }
    found
}

/// A background write may go on when the app offers no accessibility at all. A provider that stopped answering still guards it.
fn secret_from<T>(roots: Option<Vec<T>>, read: impl FnOnce(Vec<T>) -> Option<Secret>) -> Secret {
    match roots {
        Some(roots) if roots.is_empty() => Secret::Untold,
        Some(roots) => read(roots).unwrap_or(Secret::Silent),
        None => Secret::Silent,
    }
}

impl Tree {
    pub fn open() -> Option<Self> {
        let session = bus_get_sync(BusType::Session, Cancellable::NONE).ok()?;
        let told = session
            .call_sync(Some("org.a11y.Bus"), "/org/a11y/bus", "org.a11y.Bus", "GetAddress", None, None, DBusCallFlags::NONE, EACH_MS, Cancellable::NONE)
            .ok()?;
        let (address,): (String,) = told.get()?;
        let flags = DBusConnectionFlags::AUTHENTICATION_CLIENT | DBusConnectionFlags::MESSAGE_BUS_CONNECTION;
        let bus = DBusConnection::for_address_sync(&address, flags, None, Cancellable::NONE).ok()?;
        Some(Self { bus, heard: MainContext::new(), said: RefCell::default(), told_apart: RefCell::default(), lines: RefCell::default(), paces: RefCell::default(), since: Instant::now() })
    }

    fn following(&self, app: &str, gtk: Option<&Node>) -> Said {
        let mut known = self.said.borrow_mut();
        Arc::clone(known.entry(app.to_owned()).or_insert_with(|| self.listens(app, gtk)))
    }

    fn catch_up(&self) {
        while self.heard.iteration(false) {}
    }

    /// What an app said last that got the cursor. A search may find the initial field before any changes.
    fn last_said(&self, app: &str, search: impl FnOnce() -> Option<Node>) -> Option<Node> {
        // What another process shows in its window says so by itself, and not as the app.
        if self.is_shown_by_more(app) {
            return search();
        }
        let said = self.following(app, None);
        self.catch_up();
        {
            let focus = hold(&said);
            if focus.here.is_some() || focus.needs_event {
                return focus.here.clone();
            }
        }
        let found = search();
        self.catch_up();
        let mut focus = hold(&said);
        if focus.here.is_none() && !focus.needs_event {
            focus.here = found;
        }
        focus.here.clone()
    }

    fn listens(&self, app: &str, gtk: Option<&Node>) -> Said {
        let tracks_loss = gtk.is_some();
        let focus = gtk.map(|root| {
            let version = self.property(root, APPLICATION, "Version").and_then(|value| value.get::<String>());
            Focus::gtk(version.as_deref())
        });
        let said = Arc::new(Mutex::new(focus.unwrap_or_default()));
        let keeps = Arc::clone(&said);
        let _ = self.heard.with_thread_default(|| {
            self.bus.signal_subscribe(Some(app), Some(EVENTS), Some("StateChanged"), None, Some("focused"), DBusSignalFlags::NONE, move |_, app, path, _, _, told| {
                let has_it = told.child_value(1).get::<i32>() == Some(1);
                if has_it || tracks_loss {
                    hold(&keeps).changed(Node { app: app.to_owned(), path: path.to_owned() }, has_it);
                }
            })
        });
        // Apps tell only what somebody asked the registry for.
        let registry = Node { app: REGISTRY.to_owned(), path: "/org/a11y/atspi/registry".to_owned() };
        self.ask(&registry, REGISTRY, "RegisterEvent", Some(&("object:state-changed:focused",).to_variant()), "()");
        said
    }

    fn ask(&self, node: &Node, interface: &str, method: &str, input: Option<&Variant>, answers: &str) -> Option<Variant> {
        let answers = VariantTy::new(answers).ok()?;
        self.bus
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

    fn role_name(&self, node: &Node) -> Option<String> {
        let told = self.ask(node, ACCESSIBLE, "GetRoleName", None, "(s)").and_then(|told| told.get::<(String,)>()).map(|(role,)| role);
        kinds::called(told, || self.role(node))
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
    fn registered(&self, pid: u32) -> Option<Vec<Node>> {
        let desk = Node { app: REGISTRY.to_owned(), path: ROOT.to_owned() };
        let mut roots = Vec::new();
        for one in self.children(&desk)? {
            if from_process(&self.lines.borrow(), &one.app, pid, || self.pid(&one.app))? {
                roots.push(one);
            }
        }
        Some(roots)
    }

    fn apps(&self, pid: u32) -> Vec<Node> {
        self.registered(pid).unwrap_or_default()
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

    /// What this very process says is in this very window, or None when it says nothing of it or two of its windows could be meant.
    /// The driver then takes the window of another program with the same name, or all of the app's, so it is asked nothing about that one.
    pub fn own(&self, desk: &Desk, window: Window, pid: u32) -> Option<Own> {
        self.own_from(desk, window, pid, self.registered(pid)?)
    }

    fn own_from(&self, desk: &Desk, window: Window, pid: u32, roots: Vec<Node>) -> Option<Own> {
        let (app, told) = window_root(roots, |root| self.children(root))?;
        let toolkit = self.toolkit_of(&app)?;
        // Listen before the first field is read. Its first event can be a loss without a replacement.
        if toolkit == "gtk" {
            self.following(&app.app, Some(&app));
        }
        let tells_letters = toolkit == GTK4;
        let open = desk.frames(window, pid)?;
        let is_window = |one: &Node| self.role(one).is_some_and(|role| WINDOWS.contains(&role));
        let nowhere = Frame { x: 0, y: 0, ..open[0] };
        // GTK 4 answers so for each of its windows, wherever they are.
        if tells_letters && told.iter().filter(|one| is_window(one)).all(|one| self.on_screen(one).is_some_and(|at| (at.x, at.y) == (nowhere.x, nowhere.y))) {
            return self.without_place(desk, window, pid, told.into_iter().filter(is_window).collect());
        }
        let clients = [open[0], desk.inside(window)?.at];
        let lens = |told: Frame| frames::lens_of(told, &clients, GO_BETWEEN.contains(&toolkit.as_str()));
        if let ([one], [_]) = (&told[..], &open[..]) {
            let places = self.places(one, self.on_screen(one).and_then(lens));
            return Some(Own { node: one.clone(), among: None, places, tells_letters });
        }
        let windows: Vec<Node> = told.into_iter().filter(is_window).collect();
        let places: Vec<Frame> = windows.iter().map(|one| self.on_screen(one)).collect::<Option<_>>()?;
        let is_titled = |at: usize| self.name(&windows[at]).is_some_and(|name| frames::is_called(&name, &desk.title(window)));
        let (node, among, lens) = match frames::first_drawn(&places, &open, lens) {
            Some((at, Lens::SAME)) => (windows[at].clone(), None, Lens::SAME),
            // The driver goes by places, and so tells all of them together.
            Some((at, lens)) if is_titled(at) => (windows[at].clone(), Some(self.among(&windows, at)?), lens),
            _ => {
                let is_here = |at: usize| lens(places[at]).is_some_and(|lens| lens != Lens::SAME || places[at].is_near(open[0]));
                let (at, among) = self.front(desk, window, &windows, is_here)?;
                (windows[at].clone(), Some(among), lens(places[at])?)
            }
        };
        let places = self.places(&node, Some(lens));
        Some(Own { node, among, places, tells_letters })
    }

    /// Places for the whole screen, with the lens for the pages in that window, if it needs one.
    fn places(&self, window: &Node, rest: Option<Lens>) -> Places {
        let Some(lens) = rest.filter(|lens| *lens != Lens::SAME) else { return Places::alike(ON_SCREEN, rest) };
        let all = self.all(window, Some(SHOWING), PAGES);
        // A page in a page is told as that one is.
        let pages: Vec<Node> = all.iter().filter(|one| !all.iter().any(|other| self.is_inside(one, other))).cloned().collect();
        let mut each = pages.iter().map(|page| {
            let around = std::iter::successors(self.parent(page), |one| self.parent(one)).take(DEEPEST);
            let fills = around.into_iter().filter_map(|one| self.on_screen(&one)).find(|place| place.w > 0 && place.h > 0)?;
            frames::page_lens(self.on_screen(page)?, lens.on_screen(fills), lens)
        });
        let first = each.next().flatten();
        let page = first.filter(|first| each.all(|one| one == Some(*first)));
        Places { from: ON_SCREEN, rest, pages, page }
    }

    fn toolkit_of(&self, app: &Node) -> Option<String> {
        toolkit_name(self.property(app, APPLICATION, "ToolkitName"))
    }

    /// The same for an app that does not say where its windows are: the only one, the only one that large, or the one in front.
    fn without_place(&self, desk: &Desk, window: Window, pid: u32, windows: Vec<Node>) -> Option<Own> {
        let open = desk.insides(window, pid)?;
        let here = open[0].at;
        let places = |told: Frame| Places::alike(IN_WINDOW, frames::scale_of(told, here).map(|scale| Lens { x: here.x.into(), y: here.y.into(), scale: scale.into() }));
        if let ([one], [_]) = (&windows[..], &open[..]) {
            return Some(Own { node: one.clone(), among: None, places: places(self.on_screen(one)?), tells_letters: true });
        }
        let told = windows.iter().map(|one| Some(Sized { at: self.on_screen(one)?, title: self.name(one)? })).collect::<Option<Vec<Sized>>>()?;
        let (at, among) = match frames::first_as_large(&told, &open) {
            Some(at) => (at, self.among(&windows, at)?),
            None => self.front(desk, window, &windows, |at| frames::scale_of(told[at].at, here).is_some())?,
        };
        // The driver goes by places, and so tells all of them together.
        Some(Own { node: windows[at].clone(), among: Some(among), places: places(told[at].at), tells_letters: true })
    }

    /// Which of the rows of the app's windows, as the driver writes them, is that one's. It writes none for a window that is hidden or has no name.
    fn among(&self, windows: &[Node], at: usize) -> Option<Among> {
        let names: Vec<String> = windows.iter().map(|one| self.name(one).unwrap_or_default()).collect();
        let told: Vec<usize> = (0..windows.len()).filter(|one| !names[*one].is_empty() && self.has(&windows[*one], SHOWING) == Some(true)).collect();
        Some(Among { name: names[at].clone(), alike: names.iter().filter(|name| **name == names[at]).count(), at: told.iter().position(|one| *one == at)?, of: told.len() })
    }

    /// The one of several windows at one place that is in front, by what the window manager and the app say of it. None for one it covers.
    fn front(&self, desk: &Desk, window: Window, windows: &[Node], is_here: impl Fn(usize) -> bool) -> Option<(usize, Among)> {
        let names: Vec<String> = windows.iter().map(|one| self.name(one).unwrap_or_default()).collect();
        let now = || {
            let active: Vec<bool> = windows.iter().map(|one| self.has(one, ACTIVE) == Some(true)).collect();
            if desk.is_front(window) { frames::front_of(&active, &names, &desk.title(window)) } else { Front::Unsure }
        };
        let at = match now() {
            Front::Sure(at) => at,
            Front::Perhaps(at) if self.told_apart.borrow().get(&window) == Some(&windows[at]) => at,
            Front::Perhaps(at) => {
                desk.waits();
                if now() != Front::Perhaps(at) {
                    return None;
                }
                self.told_apart.borrow_mut().insert(window, windows[at].clone());
                at
            }
            Front::Unsure => return None,
        };
        is_here(at).then(|| self.among(windows, at)).flatten().map(|among| (at, among))
    }

    /// Whether another window of the app covers this one, so that nobody can say which of them the app tells of.
    pub fn is_covered(&self, desk: &Desk, window: Window, pid: u32) -> bool {
        let is_at_its_place = |open: Vec<Frame>| open[1..].iter().any(|one| one.is_near(open[0]));
        self.registered(pid).is_none_or(|roots| !roots.is_empty()) && !desk.is_front(window) && desk.frames(window, pid).is_some_and(is_at_its_place)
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
        let is_gtk4 = self.toolkit(pid)? == GTK4;
        let each: Vec<bool> = from.iter().map(|one| if is_gtk4 { self.is_gtk4s_chooser(one) } else { self.is_file_dialog(one) }).collect::<Option<_>>()?;
        if each.contains(&true) { Some(true) } else { is_told.then_some(false) }
    }

    /// GTK 4 calls its dialog for files like any other. A part of it offers what no other widget does, by the same name in every language.
    /// None when the dialog was not read to its end.
    fn is_gtk4s_chooser(&self, dialog: &Node) -> Option<bool> {
        let mut left = VecDeque::from([(dialog.clone(), 0)]);
        let mut read = 0;
        while let Some((node, depth)) = left.pop_front() {
            read += 1;
            if read > CHOOSER_PARTS {
                return None;
            }
            if self.actions(&node).iter().any(|one| one == SHOWS_HIDDEN_FILES) {
                return Some(true);
            }
            if depth < CHOOSER_DEPTH {
                left.extend(self.children(&node)?.into_iter().map(|one| (one, depth + 1)));
            }
        }
        Some(false)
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
        self.search(window, state, roles).0
    }

    /// Whether another process of an app tells of things on its own, as the one that draws the pages of WebKit does.
    fn is_shown_by_more(&self, app: &str) -> bool {
        let bus = Node { app: "org.freedesktop.DBus".to_owned(), path: "/org/freedesktop/DBus".to_owned() };
        let names = self.ask(&bus, "org.freedesktop.DBus", "ListNames", None, "(as)").and_then(|told| told.get::<(Vec<String>,)>()).map(|(names,)| names).unwrap_or_default();
        let mut lines = self.lines.borrow_mut();
        lines.retain(|name, _| names.contains(name));
        for name in names.into_iter().filter(|name| name.starts_with(':')) {
            lines.entry(name).or_insert_with_key(|name| self.pid(name).map(identity::line_of).unwrap_or_default());
        }
        let below = started_by(&lines, app);
        if below.is_empty() {
            return false;
        }
        // What an app opened, as a terminal does, is an app of its own.
        let apps = self.children(&Node { app: REGISTRY.to_owned(), path: ROOT.to_owned() }).unwrap_or_default();
        below.iter().any(|name| !apps.iter().any(|one| one.app == **name))
    }

    /// A window and the roots of what other processes show in it. An app that is asked for everything in its window leaves those out.
    /// None when there are such processes and what they show was not found.
    fn parts(&self, window: &Node) -> Option<Vec<Node>> {
        if !self.is_shown_by_more(&window.app) {
            return Some(vec![window.clone()]);
        }
        let holders = self.matching(window, &[], &[FILLER])?;
        let shown: Vec<Node> = holders.iter().filter_map(|one| self.children(one)).flatten().filter(|one| one.app != window.app).collect();
        (!shown.is_empty()).then(|| [vec![window.clone()], shown].concat())
    }

    /// The same, and whether the whole window was read.
    fn search(&self, window: &Node, state: Option<u32>, roles: &[u32]) -> (Vec<Node>, bool) {
        let states: Vec<u32> = state.into_iter().collect();
        let found = self.parts(window).and_then(|parts| parts.iter().map(|part| self.matching(part, &states, roles)).collect::<Option<Vec<_>>>());
        if let Some(found) = found {
            return (found.concat(), true);
        }
        let until = Instant::now() + WHOLE;
        let mut left = vec![window.clone()];
        let mut found = Vec::new();
        let mut read = 0;
        while let Some(node) = left.pop() {
            read += 1;
            if read > AT_MOST || Instant::now() > until {
                return (found, false);
            }
            let is_role = roles.is_empty() || self.role(&node).is_some_and(|role| roles.contains(&role));
            if is_role && state.is_none_or(|state| self.has(&node, state) == Some(true)) {
                found.push(node.clone());
            }
            let Some(more) = self.children(&node) else { return (found, false) };
            left.extend(more);
        }
        (found, true)
    }

    fn extents(&self, node: &Node, from: u32) -> Option<Frame> {
        let ((x, y, w, h),) = self.ask(node, COMPONENT, "GetExtents", Some(&(from,).to_variant()), "((iiii))")?.get()?;
        Some(Frame { x, y, w, h })
    }

    fn on_screen(&self, node: &Node) -> Option<Frame> {
        self.extents(node, ON_SCREEN)
    }

    /// Where a thing in a window is on the screen.
    fn place(&self, own: &Own, node: &Node) -> Option<Frame> {
        Some(own.lens(self.is_in_page(own, node))?.on_screen(self.extents(node, own.places.from)?))
    }

    fn is_in_page(&self, own: &Own, node: &Node) -> bool {
        own.places.pages.iter().any(|page| page == node || self.is_inside(node, page))
    }

    fn is_at(&self, own: &Own, node: &Node, at: Spot) -> bool {
        let Some(told) = self.extents(node, own.places.from) else { return false };
        let is_there = |is_in_page: bool| own.lens(is_in_page).is_some_and(|lens| lens.on_screen(told).covers(at));
        // Whether it is in a page takes many questions, so that is asked only of what may be there.
        (is_there(false) || is_there(true)) && is_there(self.is_in_page(own, node))
    }

    fn is_kind(&self, node: &Node, row: &Row) -> bool {
        self.role_name(node).is_some_and(|role| role == row.role)
    }

    /// Whether that is what a look called so. One the app gives no name is known by its kind and its place alone.
    fn is_row(&self, node: &Node, row: &Row) -> bool {
        self.is_kind(node, row) && self.is_named(node, row)
    }

    fn is_named(&self, node: &Node, row: &Row) -> bool {
        self.name(node).is_some_and(|name| name.is_empty() || name.trim() == row.name.trim())
    }

    fn likeness(&self, own: &Own, node: &Node, row: &Row) -> Likeness {
        let is_kind = self.is_kind(node, row);
        let is_read = self.role(node).is_some() && (!is_kind || self.name(node).is_some());
        Likeness { is_kind, is_named: is_kind && self.is_named(node, row), is_secret: self.is_secret(own, node), is_read }
    }

    /// Whether a thing hides what it holds. GTK 4 calls a field that shows dots a text like any other.
    fn is_secret(&self, own: &Own, node: &Node) -> bool {
        self.role(node) == Some(PASSWORD) || own.tells_letters && self.shows(node) == Letters::Hidden
    }

    /// The one thing of a window that is that row of a look, by its kind, its name and its place on the screen now, among its fields and
    /// what is of these kinds. Or none when nothing of them is there, and two when it is not certain.
    fn at_row(&self, own: &Own, roles: &[u32], row: &Row, at: Spot) -> Option<Result<Node, ()>> {
        let mut there: Vec<Node> = Vec::new();
        for one in self.all(&own.node, Some(EDITABLE), &[]).into_iter().chain(self.all(&own.node, None, roles)) {
            if !there.contains(&one) && self.has(&one, SHOWING) == Some(true) && self.is_at(own, &one, at) {
                there.push(one);
            }
        }
        if there.is_empty() {
            return None;
        }
        there.retain(|one| self.is_row(one, row));
        Some(<[Node; 1]>::try_from(there).map(|[node]| node).map_err(|_| ()))
    }

    pub fn holder(&self, own: &Own, row: &Row, at: Spot) -> Holder {
        match self.at_row(own, HOLDERS, row, at) {
            None => Holder::Gone,
            Some(Err(())) => Holder::Another,
            Some(Ok(node)) => match self.role(&node) {
                None => Holder::Another,
                Some(_) if self.is_secret(own, &node) => Holder::Password,
                Some(TERMINAL) => Holder::Terminal,
                Some(_) => Holder::Of(node),
            },
        }
    }

    /// Has a thing hold that, by what the app itself offers for it. What it holds afterwards is read by itself.
    pub fn set(&self, own: &Own, node: &Node, value: &str) -> Result<(), String> {
        let can = self.interfaces(node);
        let offers = |one: &str| can.iter().any(|name| name == one);
        if offers(EDITS) {
            self.may_write(own, node)?;
            let took = self.ask(node, EDITS, "SetTextContents", Some(&(value,).to_variant()), "(b)").and_then(|told| told.get::<(bool,)>());
            if took != Some((true,)) {
                return Err(NOT_TAKEN.to_owned());
            }
            if self.role(node) == Some(SPIN_BUTTON) {
                // It takes what stands there for its number only then.
                self.act(node, &["activate"]);
            }
            return Ok(());
        }
        if offers(VALUE) {
            let number: f64 = value.trim().parse().map_err(|_| NO_NUMBER.to_owned())?;
            let input = (VALUE, "CurrentValue", number.to_variant()).to_variant();
            return self.ask(node, "org.freedesktop.DBus.Properties", "Set", Some(&input), "()").map(|_| ()).ok_or_else(|| NOT_TAKEN.to_owned());
        }
        self.choose(node, value, offers(SELECTION))
    }

    fn number(&self, node: &Node) -> Option<f64> {
        self.property(node, VALUE, "CurrentValue")?.get()
    }

    /// What a field, a slider or a pop-up menu holds, as text. None for one that does not tell, and for a terminal, which holds whatever ran in it.
    pub fn held(&self, node: &Node) -> Option<String> {
        let role = self.role(node).filter(|role| ![PASSWORD, TERMINAL].contains(role))?;
        let can = self.interfaces(node);
        let offers = |one: &str| can.iter().any(|name| name == one);
        // A slider can offer the letters beside it as well.
        if offers(VALUE) && (role == SPIN_BUTTON || !offers(EDITS)) {
            return self.number(node).map(|number| number.to_string());
        }
        if offers(TEXT) {
            return self.text(node, i32::MAX);
        }
        self.choices(node).iter().find(|(_, one)| self.has(one, SELECTED) == Some(true)).and_then(|(_, one)| self.name(one))
    }

    /// What can be chosen in a pop-up menu or a list, each with its number there.
    fn choices(&self, node: &Node) -> Vec<(usize, Node)> {
        let parts = self.children(node).unwrap_or_default();
        let is_of = |one: &Node, roles: &[u32]| self.role(one).is_some_and(|role| roles.contains(&role));
        let inside = parts.iter().filter(|one| is_of(one, HOLDS_CHOICES)).flat_map(|one| self.children(one).unwrap_or_default().into_iter().enumerate());
        parts.iter().cloned().enumerate().chain(inside).filter(|(_, one)| is_of(one, CHOICES)).take(MOST_CHOICES).collect()
    }

    /// Chooses in a pop-up menu or a list without opening it.
    fn choose(&self, node: &Node, value: &str, is_chosen_there: bool) -> Result<(), String> {
        let choices = self.choices(node);
        let names: Vec<String> = choices.iter().map(|(_, one)| self.name(one).unwrap_or_default()).collect();
        if names.is_empty() {
            return Err(NO_VALUE.to_owned());
        }
        let (at, choice) = &choices[choice_named(&names, value)?];
        let is_done = if is_chosen_there {
            let at = i32::try_from(*at).unwrap_or(i32::MAX);
            self.ask(node, SELECTION, "SelectChild", Some(&(at,).to_variant()), "(b)").and_then(|told| told.get::<(bool,)>()) == Some((true,))
        } else {
            self.act(choice, &["select"])
        };
        if is_done { Ok(()) } else { Err(NOT_CHOSEN.to_owned()) }
    }

    /// The things in a window that are that row, by their kind, their name and their place now. None when it was not read to its end.
    pub fn rows_like(&self, own: &Own, row: &Row, at: Spot) -> Option<Vec<Node>> {
        let found = |everywhere: bool| Some(self.there(own, at, everywhere)?.into_iter().filter(|one| self.is_row(one, row)).collect::<Vec<_>>());
        let near = found(false)?;
        if near.is_empty() { found(true) } else { Some(near) }
    }

    /// What became of a row since a look, by all that is at its place now, with the one thing it is while it is the same.
    pub fn since(&self, own: &Own, row: &Row, at: Spot) -> (Since, Option<Node>) {
        let near = self.since_by(own, row, at, false);
        // What hangs out of the box it is in, as an open list of a page can, is found only in all of the window.
        if matches!(near.0, Since::Renamed | Since::Changed) { self.since_by(own, row, at, true) } else { near }
    }

    fn since_by(&self, own: &Own, row: &Row, at: Spot, everywhere: bool) -> (Since, Option<Node>) {
        let Some(mut there) = self.there(own, at, everywhere) else { return (Since::Unread, None) };
        let alike: Vec<Likeness> = there.iter().map(|one| self.likeness(own, one, row)).collect();
        let is = since(&alike);
        let mut named = alike.iter().map(|one| one.is_named);
        there.retain(|_| named.next() == Some(true));
        (is, <[Node; 1]>::try_from(there).ok().filter(|_| is == Since::Same).map(|[node]| node))
    }

    /// Where a pointer reaches a row that is there still and has not moved, with nothing else of its app over it. That is its middle, or
    /// another place in it on a page, where the middle of a link over two lines can lie beside it.
    /// For a point chosen by the Tendy, check that exact point against the middle recorded in the look. There is no second choice.
    pub fn reach(&self, own: &Own, row: &Row, middle: Spot, chosen: Option<Spot>) -> Reach {
        let at = chosen.unwrap_or(middle);
        let is_it = |one: &Node| self.is_row(one, row) && self.is_middle(own, one, middle);
        let Some(mut there) = self.there(own, at, false) else { return Reach::Unread };
        let page = there.iter().find(|one| self.is_page(one)).cloned();
        let is_beside = |one: &Node| page.as_ref().is_some_and(|page| !self.is_inside(one, page));
        // What is found nowhere at that place may still be in the page, and hang out of the box it is in.
        if let Some(page) = &page
            && !there.iter().any(|one| is_it(one) && is_beside(one))
        {
            let shows = Shows { tree: self, own, page, is_inside: there.iter().filter(|one| self.is_page(one)).count() > 1, rests: Cell::new(RESTS_FIRST) };
            if chosen.is_some() {
                let Some(shown) = shows.around(at, SURE_WITHIN, false) else { return Reach::Unread };
                return if shown.iter().any(is_it) { Reach::At(at) } else { Reach::Nowhere };
            }
            return self.reach_in(own, &shows, &there, row, at);
        }
        if !there.iter().any(is_it) {
            let Some(everywhere) = self.there(own, at, true) else { return Reach::Unread };
            there = everywhere;
        }
        let rows: Vec<&Node> = there.iter().filter(|one| is_it(one)).collect();
        let top = on_top(&there, |one| rows.contains(&one) || !self.is_bare(one));
        if top.is_some_and(|top| rows.iter().any(|one| top == **one || self.is_inside(&top, one))) { Reach::At(at) } else { self.reach_not(own, row) }
    }

    /// The same for a row in a page, by what the page says it shows.
    fn reach_in(&self, own: &Own, shows: &Shows, there: &[Node], row: &Row, at: Spot) -> Reach {
        let is_it = |one: &Node| self.is_row(one, row) && self.is_middle(own, one, at);
        let found = there.iter().find(|one| is_it(one)).cloned();
        if let Some(one) = found.as_ref().filter(|one| self.is_named_only(one)) {
            return self.reach_named(shows, one, at);
        }
        let Some(middle) = shows.around(at, SURE_WITHIN, found.is_none()) else { return Reach::Unread };
        if middle.iter().any(is_it) {
            return Reach::At(at);
        }
        let is_there = found.is_some();
        let Some(one) = found.or_else(|| self.there(own, at, true)?.into_iter().find(|one| is_it(one))) else { return self.reach_not(own, row) };
        if !is_there && self.is_named_only(&one) {
            return self.reach_named(shows, &one, at);
        }
        let is_at = |at: Spot, within: Duration| shows.around(at, within, false).is_some_and(|all| all.contains(&one));
        if !is_there && middle.is_empty() && is_at(at, SURE_WITHIN) {
            return Reach::At(at);
        }
        let beside = self.place(own, &one).and_then(|frame| quarters(frame).into_iter().find(|at| is_at(*at, SURE_BESIDE_WITHIN)));
        beside.map_or(Reach::Nowhere, Reach::At)
    }

    /// Whether a page tells the words of a row only as its name, as it does for a tab, an option or a switch.
    fn is_named_only(&self, one: &Node) -> bool {
        self.children(one).is_some_and(|parts| parts.is_empty()) && self.role(one).is_some_and(|role| !HOLDERS.contains(&role)) && !self.interfaces(one).iter().any(|name| name == EDITS)
    }

    /// The same for such a row. Its page finds nothing at its words, so it is looked for above them, within its edge. One that is all words
    /// is reached when nothing beside it reaches over it, and the page finds nothing on it.
    fn reach_named(&self, shows: &Shows, one: &Node, at: Spot) -> Reach {
        let Some(frame) = self.place(shows.own, one) else { return Reach::Unread };
        let edge = edge(frame);
        match shows.around(edge, SURE_WITHIN, true) {
            None => return Reach::Unread,
            Some(all) if all.contains(one) => return Reach::At(edge),
            Some(all) if !all.is_empty() => {
                let is_at = shows.around(at, SURE_BESIDE_WITHIN, true).is_some_and(|all| all.contains(one));
                return if is_at { Reach::At(at) } else { Reach::Nowhere };
            }
            Some(_) => {}
        }
        let covers = |frame: Option<Frame>, at: Spot| frame.is_none_or(|frame| frame.covers(at));
        let above = std::iter::successors(self.parent(one), |one| self.parent(one)).take(DEEPEST).take_while(|one| one != shows.page);
        let above: Vec<(Node, Option<Frame>)> = above.map(|one| (one.clone(), self.place(shows.own, &one))).collect();
        let holds = |thing: &Node| above.iter().any(|(one, _)| one == thing);
        for side in sides(frame) {
            let Some((innermost, _)) = above.iter().find(|(_, frame)| covers(*frame, side)) else { continue };
            let Some(all) = shows.around(side, SURE_BESIDE_WITHIN, true) else { continue };
            let Some(top) = all.first() else { continue };
            // Something untold may lie over the innermost that holds the row there.
            if (holds(top) && top != innermost) || all.iter().any(|thing| !holds(thing) && covers(self.place(shows.own, thing), at)) {
                break;
            }
            if shows.nothing(at, |said| said == top || said == one) && self.is_middle(shows.own, one, at) {
                return Reach::At(at);
            }
        }
        // A page at work may not have come to it before.
        match shows.around(edge, SURE_WITHIN, false) {
            None => Reach::Unread,
            Some(all) if all.contains(one) => Reach::At(edge),
            Some(_) => Reach::Nowhere,
        }
    }

    fn reach_not(&self, own: &Own, row: &Row) -> Reach {
        // Qt says of a choice that it shows when its closed list says it does not.
        let is_hidden = |one: &Node| std::iter::successors(Some(one.clone()), |one| self.parent(one)).take(DEEPEST).take_while(|one| *one != own.node).any(|one| self.has(&one, SHOWING) == Some(false));
        if self.all(&own.node, None, CHOICES).iter().any(|one| self.is_row(one, row) && is_hidden(one)) { Reach::Hidden } else { Reach::Nowhere }
    }

    fn is_middle(&self, own: &Own, node: &Node, at: Spot) -> bool {
        self.place(own, node).is_some_and(|Frame { x, y, w, h }| (f64::from(x) + f64::from(w) / 2.0 - at.x).abs() <= MOVES && (f64::from(y) + f64::from(h) / 2.0 - at.y).abs() <= MOVES)
    }

    /// One that does not say its kind may be anything.
    fn is_bare(&self, node: &Node) -> bool {
        self.role(node).is_some_and(|role| BARE.contains(&role))
    }

    fn is_page(&self, node: &Node) -> bool {
        self.role(node).is_some_and(|role| PAGES.contains(&role))
    }

    /// What is said at once to lie at a place in a page, the innermost of it, and the page itself for nothing.
    fn said_at(&self, own: &Own, page: &Node, at: Spot) -> Option<Node> {
        let told = own.lens(true)?.told(Frame { x: at.x.round() as i32, y: at.y.round() as i32, w: 0, h: 0 });
        let deeper = |one: &Node| self.named_at(own, one, (told.x, told.y)).filter(|next| next.path != NULL && next != one);
        let first = self.named_at(own, page, (told.x, told.y))?;
        if first.path == NULL { Some(page.clone()) } else { std::iter::successors(Some(first), deeper).take(DEEPEST).last() }
    }

    fn named_at(&self, own: &Own, one: &Node, (x, y): (i32, i32)) -> Option<Node> {
        let input = (x, y, own.places.from).to_variant();
        let (app, path) = self.ask(one, COMPONENT, "GetAccessibleAtPoint", Some(&input), "((so))")?.get::<((String, ObjectPath),)>()?.0;
        Some(Node { app, path: path.as_str().to_owned() })
    }

    /// How the field stands that a text has begun in, wherever its page has moved it. None once it is gone.
    pub fn begun(&self, own: &Own, node: &Node, row: &Row) -> Option<Since> {
        let Frame { x, y, w, h } = self.place(own, node).filter(|frame| frame.w > 0 && frame.h > 0)?;
        let middle = Spot { x: f64::from(x) + f64::from(w) / 2.0, y: f64::from(y) + f64::from(h) / 2.0 };
        let Some(there) = self.there(own, middle, false) else { return Some(Since::Unread) };
        if there.iter().any(|one| self.is_secret(own, one)) {
            return Some(Since::Secure);
        }
        Some(since(&[self.likeness(own, node, row)]))
    }

    /// Everything a window shows at a place, or None when it was not read to its end. It looks only into what covers that place itself, or
    /// everywhere.
    fn there(&self, own: &Own, at: Spot, everywhere: bool) -> Option<Vec<Node>> {
        let until = Instant::now() + WHOLE;
        // Each with whether it is in a page.
        let children = |(one, is_in_page): &(Node, bool)| {
            let all = if Instant::now() < until { self.children(one) } else { None };
            all.map(|all| all.into_iter().map(|one| { let is_in = *is_in_page || own.places.pages.contains(&one); (one, is_in) }).collect())
        };
        let place = |(one, is_in_page): &(Node, bool)| Some(own.lens(*is_in_page)?.on_screen(self.extents(one, own.places.from)?));
        let is_shown = |(one, _): &(Node, bool)| self.has(one, SHOWING) == Some(true);
        let there = things_at((own.node.clone(), false), children, place, is_shown, at, if everywhere { AT_MOST_EVERYWHERE } else { AT_MOST }, everywhere)?;
        Some(there.into_iter().map(|(one, _)| one).collect())
    }

    /// Turns the wheel over a thing without a pointer, by what its app offers: a scroll of its own, the value of a slider or a scroll bar, or
    /// the scroll of the nearest thing around it, up to its window. Gives whether that is known to have moved.
    pub fn scroll(&self, node: &Node, window: &Node, (direction, notches): (Direction, u8)) -> Result<bool, &'static str> {
        let scrolls = |one: &Node| scrolling(&self.actions(one), direction);
        let is_value = self.interfaces(node).iter().any(|one| one == VALUE);
        if scrolls(node).is_none() && is_value {
            let range = self.range(node).ok_or(NO_SCROLL)?;
            let next = range.scrolled(direction, notches);
            let input = (VALUE, "CurrentValue", next.to_variant()).to_variant();
            self.ask(node, "org.freedesktop.DBus.Properties", "Set", Some(&input), "()").ok_or(NOT_TAKEN)?;
            return Ok(self.number(node).is_some_and(|now| now != range.now));
        }
        let around = std::iter::successors(Some(node.clone()), |one| if one == window { None } else { self.parent(one) }).take(DEEPEST);
        let (host, at) = around.into_iter().find_map(|one| scrolls(&one).map(|at| (one, at))).ok_or(NO_SCROLL)?;
        let until = Instant::now() + SCROLLS;
        for done in 0..notches {
            // The person can press Stop between two of them.
            if pointer::is_stopped() {
                return Err(ENDED);
            }
            if Instant::now() > until || !self.does(&host, at) {
                return if done == 0 { Err(NOT_TAKEN) } else { Err(PARTLY) };
            }
        }
        Ok(false)
    }

    fn range(&self, node: &Node) -> Option<Range> {
        let number = |name: &str| self.property(node, VALUE, name)?.get::<f64>();
        Some(Range { now: number("CurrentValue")?, least: number("MinimumValue")?, most: number("MaximumValue")?, step: number("MinimumIncrement").unwrap_or(0.0) })
    }

    /// The names of what the app itself offers for a thing.
    fn actions(&self, node: &Node) -> Vec<String> {
        let count = self.property(node, ACTION, "NActions").and_then(|told| told.get::<i32>()).unwrap_or(0);
        let name = |at: i32| self.ask(node, ACTION, "GetName", Some(&(at,).to_variant()), "(s)").and_then(|told| told.get::<(String,)>());
        (0..count.min(MOST_ACTIONS)).map(|at| name(at).map(|(name,)| name).unwrap_or_default()).collect()
    }

    fn does(&self, node: &Node, at: usize) -> bool {
        let at = i32::try_from(at).unwrap_or(i32::MAX);
        self.ask(node, ACTION, "DoAction", Some(&(at,).to_variant()), "(b)").and_then(|told| told.get::<(bool,)>()).is_some_and(|(did,)| did)
    }

    /// Whether that row is the one choice at its place in a menu or a list that drops down. One of a list that is always there does not
    /// count, since it can lie under the open one.
    pub fn is_open_choice(&self, own: &Own, row: &Row, at: Spot) -> bool {
        let drops_down = |one: &Node| {
            let above = std::iter::successors(self.parent(one), |one| self.parent(one)).take(DEEPEST).take_while(|one| *one != own.node);
            above.into_iter().any(|one| self.role(&one).is_some_and(|role| DROPS_DOWN.contains(&role)))
        };
        let there: Vec<Node> = self.all(&own.node, Some(SHOWING), CHOICES).into_iter().filter(|one| self.is_at(own, one, at) && drops_down(one)).collect();
        matches!(&there[..], [one] if self.is_row(one, row))
    }

    /// The one field of a window that is that row of a look.
    pub fn field(&self, own: &Own, row: &Row, at: Spot) -> Field {
        match self.at_row(own, &[PASSWORD, TERMINAL], row, at) {
            None => Field::Nowhere,
            Some(Err(())) => Field::Another,
            Some(Ok(node)) => self.takes(own, node),
        }
    }

    /// How a field takes text.
    pub fn takes(&self, own: &Own, node: Node) -> Field {
        match self.role(&node) {
            None => Field::Another,
            Some(_) if self.is_secret(own, &node) => Field::Password,
            Some(TERMINAL) => Field::Terminal,
            Some(_) if self.interfaces(&node).iter().any(|one| one == EDITS) => Field::Writes(node),
            Some(_) => Field::TakesKeys(node),
        }
    }

    /// Whether an app is known to say what is so in a window that nothing is seen of. One with web pages stops saying it then,
    /// and any app counts as one of those until it was seen to do better.
    pub fn tells_unseen(&self, pid: u32) -> bool {
        self.toolkit(pid).is_some_and(|name| TELL_UNSEEN.contains(&name.as_str()))
    }

    /// Whether an app does nothing at a press that no pointer made.
    pub fn takes_no_made_up_press(&self, pid: u32) -> bool {
        self.toolkit(pid).is_some_and(|name| TAKE_NO_MADE_UP_PRESS.contains(&name.as_str()))
    }

    /// Ask the same root that reports the app's windows, even when its theme registers another toolkit.
    fn toolkit(&self, pid: u32) -> Option<String> {
        let roots = self.apps(pid);
        if let [app] = &roots[..] {
            return self.toolkit_of(app);
        }
        let (app, _) = window_root(roots, |root| self.children(root))?;
        self.toolkit_of(&app)
    }

    fn parent(&self, node: &Node) -> Option<Node> {
        let (app, path) = self.property(node, ACCESSIBLE, "Parent")?.get::<(String, ObjectPath)>()?;
        Some(Node { app, path: path.as_str().to_owned() })
    }

    /// Whether a field takes several lines.
    pub fn is_area(&self, node: &Node) -> bool {
        self.has(node, MULTI_LINE) == Some(true)
    }

    fn interfaces(&self, node: &Node) -> Vec<String> {
        self.ask(node, ACCESSIBLE, "GetInterfaces", None, "(as)").and_then(|told| told.get::<(Vec<String>,)>()).map(|(all,)| all).unwrap_or_default()
    }

    /// Writes after what a field holds, when the app takes it.
    pub fn write(&self, own: &Own, node: &Node, text: &str) -> Result<(), &'static str> {
        self.may_write(own, node)?;
        if self.inserts(node, text) { Ok(()) } else { Err(NOT_TAKEN) }
    }

    fn may_write(&self, own: &Own, node: &Node) -> Result<(), &'static str> {
        if own.tells_letters {
            letters::may_write(self.letters(node))?;
        }
        if pointer::is_stopped() { Err(pointer::BY_PERSON) } else { Ok(()) }
    }

    fn length(&self, node: &Node) -> Option<i32> {
        self.property(node, TEXT, "CharacterCount")?.get()
    }

    fn inserts(&self, node: &Node, text: &str) -> bool {
        let Some(before) = self.length(node) else { return false };
        let size = i32::try_from(text.len()).unwrap_or(i32::MAX);
        let told = self.ask(node, EDITS, "InsertText", Some(&(before, text, size).to_variant()), "(b)");
        told.and_then(|told| told.get::<(bool,)>()).is_some_and(|(took,)| took) && self.length(node).is_some_and(|now| now > before)
    }

    /// What a field holds, up to so many letters. GTK 4 takes no other way to ask for all of it than by their number.
    fn text(&self, node: &Node, most: i32) -> Option<String> {
        let to = self.length(node)?.min(most);
        self.ask(node, TEXT, "GetText", Some(&(0i32, to).to_variant()), "(s)")?.get::<(String,)>().map(|(text,)| text)
    }

    /// Whether a field draws what it holds.
    fn letters(&self, node: &Node) -> Letters {
        let drawn = || self.ask(node, TEXT, "GetStringAtOffset", Some(&(0i32, PARAGRAPH).to_variant()), "(sii)").and_then(|told| told.get::<(String, i32, i32)>());
        // A text of several paragraphs is drawn as it is held, and only its first is told here.
        let first = |holds: String| holds.split_inclusive('\n').next().unwrap_or_default().trim_end_matches('\n').to_owned();
        letters::read(|| self.text(node, i32::MAX).map(first), || drawn().map(|(drawn, _, _)| drawn.trim_end_matches('\n').to_owned()))
    }

    /// Everything of these kinds in a window, each after what holds it. None when it was not read to its end.
    pub fn things(&self, own: &Own, window: Frame, roles: &[String]) -> Option<Vec<Thing>> {
        let until = Instant::now() + WHOLE;
        // Only links are ever inside a label, and most of a large window is labels.
        let is_empty = |role: &str| role == "label" && !roles.iter().any(|one| one == "link");
        let mut left = vec![own.node.clone()];
        let mut found = Vec::new();
        let mut read = 0;
        while let Some(node) = left.pop() {
            read += 1;
            if read > AT_MOST || Instant::now() > until {
                return None;
            }
            let role = self.role_name(&node)?;
            if !is_empty(&role) {
                left.extend(self.children(&node)?.into_iter().rev());
            }
            if roles.contains(&role) {
                let place = self.place(own, &node)?;
                let at = Frame { x: place.x - window.x, y: place.y - window.y, ..place };
                found.push(Thing { role, name: self.name(&node).unwrap_or_default(), at, letters: self.shows(&node) });
            }
        }
        Some(found)
    }

    /// What a thing shows of the letters it holds. One that is no text has none to hide.
    fn shows(&self, node: &Node) -> Letters {
        match self.role(node) {
            None | Some(PASSWORD) => Letters::Hidden,
            Some(TEXT_FIELD | ENTRY) => self.letters(node),
            Some(_) if self.interfaces(node).iter().any(|one| one == TEXT) => self.letters(node),
            Some(_) => Letters::Open,
        }
    }

    /// Does what the app itself offers for a part of its window, by the first of these names it has.
    fn act(&self, node: &Node, names: &[&str]) -> bool {
        let found = self.actions(node).iter().position(|name| names.contains(&name.as_str()));
        found.is_some_and(|at| self.does(node, at))
    }

    /// Presses Return in a field that has an action for it.
    pub fn submit(&self, own: &Own, node: &Node) -> Result<bool, &'static str> {
        self.may_write(own, node)?;
        Ok(self.act(node, &["activate"]))
    }

    /// Whether a thing is somewhere inside another.
    fn is_inside(&self, thing: &Node, whole: &Node) -> bool {
        let above = std::iter::successors(self.parent(thing), |one| self.parent(one));
        above.take(DEEPEST).any(|one| one == *whole)
    }

    /// The one of these that is inside all the others, as the row of a list is that has the cursor along with its list. None when two lie apart.
    fn innermost(&self, all: &[Node]) -> Option<Node> {
        let is_inside_the_rest = |one: &&Node| {
            let mut left: Vec<&Node> = all.iter().filter(|other| other != one).collect();
            let mut above = (*one).clone();
            for _ in 0..DEEPEST {
                if left.is_empty() {
                    return true;
                }
                let Some(parent) = self.parent(&above) else { return false };
                above = parent;
                left.retain(|other| **other != above);
            }
            false
        };
        all.iter().find(is_inside_the_rest).cloned()
    }

    /// The names in an app's menu bar from the left, or None when it has none that can be read.
    pub fn menus(&self, pid: u32) -> Option<Vec<String>> {
        let windows = self.shown(pid);
        // A page can have a menu bar of its own.
        let is_apps = |bar: &Node| windows.iter().any(|window| window.app == bar.app) && self.has(bar, SHOWING) == Some(true);
        let bar = windows.iter().flat_map(|window| self.all(window, None, &[MENU_BAR])).find(is_apps)?;
        Some(self.children(&bar)?.iter().filter_map(|menu| self.name(menu)).collect())
    }
}

/// One thing in a window, for a look.
#[derive(Debug, Serialize)]
pub struct Thing {
    role: String,
    name: String,
    #[serde(flatten)]
    at: Frame,
    letters: Letters,
}

/// What has the cursor, as a look tells it.
#[derive(Debug, Serialize)]
pub struct Shown {
    called: String,
    role: String,
    name: String,
    #[serde(flatten)]
    at: Frame,
}

impl App<'_> {
    /// What has the cursor just now, and whether the whole window was read for it.
    fn having(&self, own: &Node) -> (Vec<Node>, bool) {
        // In a window that was not read whole another thing may have it as well.
        let (all, is_whole) = self.tree.search(own, Some(FOCUSED), &[]);
        let is_left_over = |one: &Node| self.is_current_row(one) && self.tree.parent(one).is_none_or(|list| !all.contains(&list));
        // A page of WebKit goes on saying it of its field once a field of the window around it has the cursor.
        let is_beside = |one: &Node| one.app != own.app && all.iter().any(|other| other.app == own.app && !self.tree.is_inside(one, other));
        let having: Vec<Node> = all.iter().filter(|one| !is_left_over(one) && !is_beside(one)).cloned().collect();
        self.tree.catch_up();
        let said = self.tree.said.borrow();
        let agrees = |one: &Node| said.get(&one.app).is_none_or(|focus| hold(focus).allows(one));
        let known = is_whole && having.iter().all(agrees);
        (having, known)
    }

    /// Qt says of the current row of every list that it has the cursor. That is so only while the list has it.
    fn is_current_row(&self, one: &Node) -> bool {
        self.tree.role(one).is_some_and(|role| ROWS.contains(&role)) && self.tree.toolkit(self.pid).is_some_and(|name| name == "Qt")
    }

    /// The same for a look, which shows where a key without a row would go. The app says by itself when the cursor moves,
    /// so its window is searched only the first time. What it said last counts as long as it is still so.
    pub fn shown_cursor(&self) -> Option<Shown> {
        let whole = self.tree.own(self.desk, self.window, self.pid)?;
        let own = &whole.node;
        let thing = self.tree.last_said(&own.app, || {
            let (having, is_whole) = self.having(own);
            self.tree.innermost(&having).filter(|_| is_whole)
        })?;
        let has_it = |one: &Node| self.tree.has(one, FOCUSED) == Some(true);
        let is_so = has_it(&thing) && self.tree.is_inside(&thing, own) && (!self.is_current_row(&thing) || self.tree.parent(&thing).is_some_and(|list| has_it(&list)));
        let (role, name, at) = (self.tree.role_name(&thing)?, self.tree.name(&thing).unwrap_or_default(), self.tree.place(&whole, &thing)?);
        is_so.then(|| Shown { called: self.called(&thing), role, name, at })
    }
}

fn hold(said: &Said) -> MutexGuard<'_, Focus> {
    said.lock().unwrap_or_else(PoisonError::into_inner)
}

/// An app's own words, so that they cannot pose as a sentence of Tend's.
fn on_one_line(words: &str) -> String {
    let plain: String = words.chars().map(|one| if one.is_control() || one == '"' { ' ' } else { one }).take(60).collect();
    plain.split_whitespace().collect::<Vec<_>>().join(" ")
}

const NOT_TAKEN: &str = "That field did not take it. Look before you try again.";
const NOT_CHOSEN: &str = "That could not be chosen without opening it, so nothing was changed. Take over with computer.takeOver, click the row and click what it is to be.";
const NO_NUMBER: &str = "That row takes a number alone, such as 40, so nothing was set.";
pub const NO_VALUE: &str = "That row takes no value from outside, as a field of a web page does not, so nothing was set. Take over with computer.takeOver, click it, and type there or click what it is to be.";

const NO_SCROLL: &str = "This app takes no scroll there from behind, so nothing was done. What you look for may have a row without it: look with find. Otherwise take over with computer.takeOver and scroll it there.";
const ENDED: &str = "The person pressed Stop, so the scroll ended there.";
const PARTLY: &str = "The app took only a part of that scroll. Look before you do the rest.";

/// Which of these scrolls that way, whatever capitals and signs the app writes it with. Some name only forward and backward.
fn scrolling(names: &[String], direction: Direction) -> Option<usize> {
    let wanted = match direction {
        Direction::Up => ["scrollup", "scrollbackward"],
        Direction::Down => ["scrolldown", "scrollforward"],
        Direction::Left => ["scrollleft", "scrollbackward"],
        Direction::Right => ["scrollright", "scrollforward"],
    };
    let plain = |name: &String| name.chars().filter(char::is_ascii_alphanumeric).collect::<String>().to_lowercase();
    wanted.iter().find_map(|one| names.iter().position(|name| plain(name) == *one))
}

/// What a slider or a scroll bar holds, and how far that goes.
#[derive(Clone, Copy)]
struct Range {
    now: f64,
    least: f64,
    most: f64,
    step: f64,
}

impl Range {
    /// What it holds after that many of its steps. Down and right are more, as with the driver.
    fn scrolled(self, direction: Direction, notches: u8) -> f64 {
        if self.least >= self.most {
            return self.now;
        }
        let step = if self.step > 0.0 { self.step } else { 1.0 } * f64::from(notches);
        let next = if matches!(direction, Direction::Up | Direction::Left) { self.now - step } else { self.now + step };
        next.clamp(self.least, self.most)
    }
}

/// What became of a row, by everything that is at its place.
fn since(there: &[Likeness]) -> Since {
    if there.iter().any(|one| one.is_secret) {
        Since::Secure
    } else if there.iter().any(|one| !one.is_read) {
        Since::Unread
    } else if there.iter().any(|one| one.is_named) {
        Since::Same
    } else if there.iter().any(|one| one.is_kind) {
        Since::Renamed
    } else {
        Since::Changed
    }
}

/// The middles of the four quarters of a row. The first line of a link over more than one ends at the right, and the last begins at the left.
fn quarters(Frame { x, y, w, h }: Frame) -> [Spot; 4] {
    let spot = |across: f64, down: f64| Spot { x: f64::from(x) + f64::from(w) * across, y: f64::from(y) + f64::from(h) * down };
    [spot(0.75, 0.25), spot(0.25, 0.75), spot(0.25, 0.25), spot(0.75, 0.75)]
}

/// Above the words of a row, just within its edge.
fn edge(Frame { x, y, w, .. }: Frame) -> Spot {
    Spot { x: f64::from(x) + f64::from(w) / 2.0, y: f64::from(y) + RIM }
}

/// Just outside a row: above, below, before and after it.
fn sides(Frame { x, y, w, h }: Frame) -> [Spot; 4] {
    let (x, y, w, h) = (f64::from(x), f64::from(y), f64::from(w), f64::from(h));
    let (across, down) = (x + w / 2.0, y + h / 2.0);
    [Spot { x: across, y: y - RIM }, Spot { x: across, y: y + h + RIM }, Spot { x: x - RIM, y: down }, Spot { x: x + w + RIM, y: down }]
}

/// On this connection the bus never reuses a unique name. Rule out names already known to belong to another process.
/// Always ask the bus again before accepting an owner, including when it gave that very answer before.
fn from_process(lines: &HashMap<String, Vec<u32>>, app: &str, pid: u32, ask: impl FnOnce() -> Option<u32>) -> Option<bool> {
    if app.starts_with(':') && lines.get(app).and_then(|line| line.first()).is_some_and(|owner| *owner != pid) {
        return Some(false);
    }
    Some(ask()? == pid)
}

/// The names on the bus of processes that were started from the one behind that name.
fn started_by<'a>(lines: &'a HashMap<String, Vec<u32>>, app: &str) -> Vec<&'a String> {
    let Some(own) = lines.get(app).and_then(|line| line.first()) else { return Vec::new() };
    lines.iter().filter(|(_, line)| line.iter().skip(1).any(|one| one == own)).map(|(name, _)| name).collect()
}

/// Everything in a window that is shown at a place, from the outside in. Only what holds that place is looked into, and what has no size
/// of its own, as some wrappers of a web page. None when there was more to read than that.
fn things_at<T: Clone>(window: T, children: impl Fn(&T) -> Option<Vec<T>>, place: impl Fn(&T) -> Option<Frame>, is_shown: impl Fn(&T) -> bool, at: Spot, most: usize, everywhere: bool) -> Option<Vec<T>> {
    let mut left = vec![window];
    let mut found = Vec::new();
    let mut read = 0;
    while let Some(one) = left.pop() {
        read += 1;
        if read > most {
            return None;
        }
        let Some(frame) = place(&one) else { continue };
        if everywhere || frame.covers(at) || frame.w <= 0 || frame.h <= 0 {
            left.extend(children(&one)?.into_iter().rev());
        }
        if frame.w > 0 && frame.h > 0 && frame.covers(at) && is_shown(&one) {
            found.push(one);
        }
    }
    Some(found)
}

/// What lies on top of all at a place, of what counts there. A thing comes after what holds it, and one that is drawn later comes later.
fn on_top<T: Clone>(there: &[T], counts: impl Fn(&T) -> bool) -> Option<T> {
    there.iter().rev().find(|one| counts(one)).cloned()
}

/// What is said twice in a row, as it can be from before at first. The bare page may be all there is, so that counts only once the time is over.
fn sure<T: PartialEq>(asks: impl Fn() -> Option<T>, is_page: impl Fn(&T) -> bool, until: Instant) -> Option<T> {
    let mut last = asks()?;
    while Instant::now() < until {
        std::thread::sleep(ASKS_EVERY);
        let now = asks()?;
        if now == last && !is_page(&now) {
            break;
        }
        last = now;
    }
    Some(last)
}

/// Which of these is meant, first to the letter and then whatever its capitals. One of two that are called alike is not guessed.
fn choice_named(names: &[String], value: &str) -> Result<usize, String> {
    let alike = |is_it: &dyn Fn(&str) -> bool| names.iter().enumerate().filter(|(_, name)| is_it(name)).map(|(at, _)| at).collect::<Vec<_>>();
    let plain = |words: &str| words.trim().to_lowercase();
    let exact = alike(&|name| name == value);
    match if exact.is_empty() { alike(&|name| plain(name) == plain(value)) } else { exact }[..] {
        [at] => Ok(at),
        [] => {
            let some: Vec<String> = names.iter().map(|name| format!("\"{}\"", on_one_line(name))).take(20).collect();
            Err(format!("Nothing there is called that, so nothing was chosen. It has {}.", some.join(", ")))
        }
        _ => Err("More than one there is called that, so nothing was chosen. Take over with computer.takeOver and click the one that is meant.".to_owned()),
    }
}

/// One window of an app, as the app itself tells of it.
pub struct App<'a> {
    pub tree: &'a Tree,
    pub desk: &'a Desk,
    pub window: Window,
    pub pid: u32,
}

/// Whether what the person types now may be secret, by the app that has their keyboard.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Secret {
    No,
    Yes,
    /// The app tells of its fields, and gave no answer just now.
    Silent,
    /// The app never tells it, as a terminal and one that tells nothing of itself.
    Untold,
}

/// Where the cursor is, seen from the field a text goes into.
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "is", rename_all = "lowercase")]
pub enum TextCursor {
    There,
    /// A window that nobody sees says it late, and one without the keyboard has none.
    Unknown,
    Moved {
        role: String,
        name: String,
        #[serde(rename = "isPassword")]
        is_password: bool,
    },
}

/// What is so when any of what has the cursor is a password field, by the kind of each.
fn secret(kinds: &[Option<Kind>]) -> Secret {
    if kinds.contains(&Some(Kind::Password)) {
        Secret::Yes
    } else if kinds.contains(&Some(Kind::Terminal)) {
        Secret::Untold
    } else if kinds.contains(&None) {
        Secret::Silent
    } else {
        Secret::No
    }
}

impl App<'_> {
    pub fn secret(&self) -> Secret {
        secret_from(self.tree.registered(self.pid), |roots| {
            let own = self.tree.own_from(self.desk, self.window, self.pid, roots)?;
            Some(self.secret_in(own.node))
        })
    }

    fn secret_in(&self, own: Node) -> Secret {
        let is_so = |one: &Node| self.tree.has(one, FOCUSED) == Some(true) && self.tree.is_inside(one, &own);
        // The app says by itself when its cursor moves, so its window is searched only when that does not hold.
        if let Some(one) = self.tree.last_said(&own.app, || None).filter(is_so) {
            return secret(&[self.kind(&one)]);
        }
        let (having, is_whole) = self.having(&own);
        if !is_whole {
            return Secret::Silent;
        }
        secret(&having.iter().map(|one| self.kind(one)).collect::<Vec<_>>())
    }

    pub fn text_cursor(&self, field: &Node) -> TextCursor {
        if !self.desk.has_keyboard(self.window) {
            return TextCursor::Unknown;
        }
        let Some(now) = self.cursor() else { return TextCursor::Unknown };
        let is_in_field = now == *field || self.tree.is_inside(&now, field);
        text_cursor(self.kind(&now), is_in_field, self.desk.is_in_sight(self.window), self.tree.role_name(&now), self.tree.name(&now))
    }
}

/// A password field is one by its kind alone, wherever it is and whatever else of it cannot be read. All else a window that nobody sees
/// tells late.
fn text_cursor(kind: Option<Kind>, is_in_field: bool, is_in_sight: bool, role: Option<String>, name: Option<String>) -> TextCursor {
    let is_password = kind == Some(Kind::Password);
    if !is_password && is_in_field {
        return TextCursor::There;
    }
    if !is_password && (!is_in_sight || kind.is_none() || role.is_none()) {
        return TextCursor::Unknown;
    }
    TextCursor::Moved { role: role.unwrap_or_else(|| "password text".to_owned()), name: name.unwrap_or_default(), is_password }
}

impl Says for App<'_> {
    type Thing = Node;

    fn cursor(&self) -> Option<Node> {
        let until = Instant::now() + SAYS;
        let own = self.tree.own(self.desk, self.window, self.pid)?.node;
        loop {
            let (having, is_whole) = self.having(&own);
            if !having.is_empty() || Instant::now() > until {
                return if is_whole { self.tree.innermost(&having) } else { None };
            }
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    fn kind(&self, thing: &Node) -> Option<Kind> {
        Some(match self.tree.role(thing)? {
            PASSWORD => Kind::Password,
            TERMINAL => Kind::Terminal,
            _ if self.tree.toolkit(self.pid)? == GTK4 => match self.tree.shows(thing) {
                Letters::Hidden => Kind::Password,
                Letters::None => return None,
                Letters::Open => Kind::Other,
            },
            _ => Kind::Other,
        })
    }

    fn called(&self, thing: &Node) -> String {
        let role = self.tree.role_name(thing).unwrap_or_else(|| "row".to_owned());
        let name = self.tree.name(thing).map(|name| on_one_line(&name)).unwrap_or_default();
        if name.is_empty() { format!("a {role} without a name") } else { format!("the {role} \"{name}\"") }
    }

    fn holds(&self, thing: &Node) -> Option<(i32, i32)> {
        let number = |name: &str| self.tree.property(thing, TEXT, name).and_then(|told| told.get::<i32>());
        number("CharacterCount").zip(number("CaretOffset"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_listener_cannot_trust_old_gtk_about_an_already_focused_field() {
        let field = Node { app: ":1.4".to_owned(), path: "/notes".to_owned() };
        for version in [None, Some(""), Some("3.24"), Some("3.24.41"), Some("3.24.bad"), Some("3.22.44")] {
            let mut focus = Focus::gtk(version);
            assert!(!focus.allows(&field));
            focus.changed(field.clone(), true);
            assert!(focus.allows(&field));
        }
        for version in ["3.24.42", "3.24.49"] {
            let mut focus = Focus::gtk(Some(version));
            assert!(focus.allows(&field));
            focus.changed(field.clone(), false);
            assert!(!focus.allows(&field));
        }
    }

    #[test]
    fn a_field_that_lost_focus_cannot_claim_it_back_by_a_stale_state() {
        let node = |path: &str| Node { app: ":1.4".to_owned(), path: path.to_owned() };
        let (notes, name) = (node("/notes"), node("/name"));
        let mut focus = Focus::default();
        assert!(focus.allows(&notes));
        // The helper first heard the loss. GTK still reports focused for Notes on every search.
        focus.changed(notes.clone(), false);
        assert!(!focus.allows(&notes));
        assert!(focus.here.is_none());
        focus.changed(name.clone(), true);
        assert!(focus.allows(&name));
        assert!(!focus.allows(&notes));
        focus.changed(notes.clone(), false);
        assert!(focus.allows(&name));
        focus.changed(name.clone(), false);
        assert!(!focus.allows(&notes));
        assert!(!focus.allows(&name));
        assert!(focus.here.is_none());
        focus.changed(notes.clone(), true);
        assert!(focus.allows(&notes));
        assert!(!focus.allows(&name));
    }

    #[test]
    fn a_theme_with_no_windows_leaves_the_app_that_has_them_unambiguous() {
        let roots = ["gtk", "Qt"];
        for order in [roots, ["Qt", "gtk"]] {
            assert_eq!(window_root(order, |root| Some(if *root == "Qt" { vec!["one", "two"] } else { vec![] })), Some(("Qt", vec!["one", "two"])));
            assert_eq!(window_root(order, |root| (*root == "Qt").then(|| vec!["one"])), None);
        }
        assert_eq!(window_root(roots, |_| Some(vec!["one"])), None);
        assert_eq!(window_root(roots, |_| Some(vec![])), None);
    }

    #[test]
    fn only_an_app_without_a_provider_can_leave_a_background_write_unguarded() {
        let guarded = |roots: Option<Vec<&str>>, theme: Option<Vec<&str>>| {
            secret_from(roots, |apps| {
                let _window = window_root(apps, |root| if *root == "Qt" { Some(vec!["Password"]) } else { theme.clone() })?;
                Some(secret(&[Some(Kind::Password)]))
            })
        };
        for roots in [vec!["gtk", "Qt"], vec!["Qt", "gtk"]] {
            assert_eq!(guarded(Some(roots.clone()), Some(vec![])), Secret::Yes);
            assert_eq!(guarded(Some(roots.clone()), None), Secret::Silent);
            assert_eq!(guarded(Some(roots), Some(vec!["Another"])), Secret::Silent);
        }
        assert_eq!(guarded(None, None), Secret::Silent);
        assert_eq!(guarded(Some(vec![]), None), Secret::Untold);
    }

    #[test]
    fn a_missing_toolkit_never_counts_as_a_desktop_that_hides_its_own_passwords() {
        for answer in [None, Some(false.to_variant()), Some("".to_variant()), Some("   ".to_variant())] {
            assert_eq!(toolkit_name(answer), None);
        }
        assert_eq!(toolkit_name(Some("GTK".to_variant())).as_deref(), Some(GTK4));
        assert_eq!(toolkit_name(Some("gtk".to_variant())).as_deref(), Some("gtk"));
    }

    /// A thing of a made-up window: its name, its place, whether it is shown, and what is in it.
    struct Thing(&'static str, Option<[i32; 4]>, bool, Vec<Thing>);

    #[test]
    fn a_place_holds_what_is_shown_there_and_nothing_beside_it() {
        let row = |name, y| Thing(name, Some([10, y, 200, 20]), true, vec![]);
        let hidden = Thing("Moss", Some([10, 40, 200, 20]), false, vec![]);
        // A wrapper without a size, as a web page has them, does not hide what is in it.
        let wrapper = Thing("", Some([0, 0, 0, 0]), true, vec![row("Notes", 40)]);
        let beside = Thing("list", Some([300, 0, 100, 400]), true, vec![row("Fern", 40)]);
        let window = Thing("window", Some([0, 0, 400, 400]), true, vec![row("Name", 10), wrapper, hidden, beside, Thing("Volume", None, true, vec![])]);
        let at = |x: f64, y: f64, most: usize| {
            let place = |one: &&Thing| one.1.map(|[x, y, w, h]| Frame { x, y, w, h });
            things_at(&window, |one: &&Thing| Some(one.3.iter().collect()), place, |one| one.2, Spot { x, y }, most, false).map(|all| all.iter().map(|one| one.0).collect::<Vec<_>>())
        };
        assert_eq!(at(50.0, 50.0, 99), Some(vec!["window", "Notes"]));
        assert_eq!(at(50.0, 15.0, 99), Some(vec!["window", "Name"]));
        assert_eq!(at(50.0, 300.0, 99), Some(vec!["window"]));
        // One that was not read to its end may hold the same row twice.
        assert_eq!(at(50.0, 50.0, 3), None);
    }

    #[test]
    fn only_other_unique_names_can_be_ruled_out_without_asking_the_bus_again() {
        let lines = HashMap::from([(":1.4", vec![97, 40]), (":1.5", vec![]), ("named", vec![62])].map(|(name, line)| (name.to_owned(), line)));
        assert_eq!(from_process(&lines, ":1.4", 40, || panic!("already known to be another process")), Some(false));
        assert_eq!(from_process(&lines, ":1.4", 97, || None), None);
        assert_eq!(from_process(&lines, ":1.4", 97, || Some(26)), Some(false));
        for app in [":1.5", ":1.8", "named"] {
            assert_eq!(from_process(&lines, app, 97, || Some(97)), Some(true));
            assert_eq!(from_process(&lines, app, 97, || None), None);
        }
    }

    #[test]
    fn a_page_of_another_process_belongs_to_the_app_that_started_that() {
        let lines = HashMap::from([(":1.4", vec![97, 40]), (":1.5", vec![412, 98, 97, 40]), (":1.6", vec![50, 40]), (":1.7", vec![])].map(|(name, line)| (name.to_owned(), line)));
        assert_eq!(started_by(&lines, ":1.4"), [":1.5"]);
        assert!(started_by(&lines, ":1.5").is_empty() && started_by(&lines, ":1.7").is_empty() && started_by(&lines, ":1.9").is_empty());
    }

    #[test]
    fn a_page_is_drawn_as_its_window_is_unless_that_was_enlarged() {
        let own = |rest: Option<Lens>| Own { node: Node { app: String::new(), path: String::new() }, among: None, places: Places::alike(ON_SCREEN, rest), tells_letters: false };
        assert_eq!(own(Some(Lens::SAME)).lens(true), Some(Lens::SAME), "so that a page can be asked what it shows at a place");
        assert_eq!(own(None).lens(true), None);
    }

    #[test]
    fn a_link_over_two_lines_is_tried_at_the_end_of_the_first_and_the_begin_of_the_last() {
        let tried = quarters(Frame { x: 100, y: 200, w: 80, h: 40 });
        assert_eq!(tried[..2], [Spot { x: 160.0, y: 210.0 }, Spot { x: 120.0, y: 230.0 }]);
    }

    #[test]
    fn what_hangs_out_of_the_box_it_is_in_is_found_everywhere() {
        let hangs = Thing("Oat milk", Some([0, 60, 100, 20]), true, vec![]);
        let window = Thing("window", Some([0, 0, 200, 200]), true, vec![Thing("list", Some([0, 0, 100, 20]), true, vec![hangs])]);
        let at = |everywhere: bool| {
            let place = |one: &&Thing| one.1.map(|[x, y, w, h]| Frame { x, y, w, h });
            let all = things_at(&window, |one: &&Thing| Some(one.3.iter().collect()), place, |one| one.2, Spot { x: 50.0, y: 70.0 }, 99, everywhere);
            all.unwrap_or_default().iter().map(|one| one.0).collect::<Vec<_>>()
        };
        assert_eq!(at(false), ["window"]);
        assert_eq!(at(true), ["window", "Oat milk"]);
    }

    #[test]
    fn what_is_drawn_later_lies_on_top_and_a_bare_container_lets_the_pointer_through() {
        let thing = |name, inside| Thing(name, Some([0, 0, 200, 100]), true, inside);
        let seen = |window: &Thing| {
            let place = |one: &&Thing| one.1.map(|[x, y, w, h]| Frame { x, y, w, h });
            let there = things_at(window, |one: &&Thing| Some(one.3.iter().collect()), place, |one| one.2, Spot { x: 50.0, y: 50.0 }, 99, false).unwrap_or_default();
            on_top(&there, |one| !["window", "panel"].contains(&one.0)).map(|one| one.0)
        };
        assert_eq!(seen(&thing("window", vec![thing("Add", vec![]), thing("Banner", vec![])])), Some("Banner"));
        assert_eq!(seen(&thing("window", vec![thing("panel", vec![thing("Banner", vec![])]), thing("Add", vec![thing("label", vec![])])])), Some("label"));
        assert_eq!(seen(&thing("window", vec![thing("Add", vec![]), thing("panel", vec![thing("panel", vec![])])])), Some("Add"), "an empty layer over the whole window");
        assert_eq!(seen(&thing("window", vec![thing("panel", vec![])])), None);
    }

    #[test]
    fn a_row_is_looked_for_beside_its_words_within_it_and_on_every_side() {
        let row = Frame { x: 100, y: 200, w: 40, h: 16 };
        let middle = Spot { x: 120.0, y: 208.0 };
        assert!(row.covers(edge(row)) && edge(row).x == middle.x && edge(row).y < middle.y);
        let [above, below, before, after] = sides(row);
        for [one, other] in [[above, below], [before, after]] {
            assert!(!row.covers(one) && !row.covers(other), "{one:?} {other:?}");
            assert_eq!(((one.x + other.x) / 2.0, (one.y + other.y) / 2.0), (middle.x, middle.y));
        }
    }

    #[test]
    fn a_page_is_asked_until_it_says_the_same_twice() {
        let asked = |answers: &[&'static str], ms: u64| {
            let nth = std::cell::Cell::new(0);
            let asks = || {
                nth.set(nth.get() + 1);
                answers.get((nth.get() - 1).min(answers.len() - 1)).copied()
            };
            (sure(asks, |one| *one == "page", Instant::now() + Duration::from_millis(ms)), nth.get())
        };
        assert_eq!(asked(&["Add"], 500), (Some("Add"), 2));
        assert_eq!(asked(&["Add", "Banner"], 500), (Some("Banner"), 3), "the first answer was from before");
        assert_eq!(asked(&["page", "Add"], 500), (Some("Add"), 3));
        assert_eq!(asked(&["page"], 60).0, Some("page"), "the bare page may be all there is");
        assert_eq!(sure(|| None::<&str>, |_| false, Instant::now()), None);
    }

    #[test]
    fn a_row_is_the_same_only_while_it_is_there_and_no_password_field_is() {
        let other = Likeness { is_kind: false, is_named: false, is_secret: false, is_read: true };
        let unread = Likeness { is_read: false, ..other };
        let password = Likeness { is_secret: true, ..other };
        let kind = Likeness { is_kind: true, ..other };
        let row = Likeness { is_named: true, ..kind };
        assert_eq!(since(&[other, row]), Since::Same);
        assert_eq!(since(&[kind, row]), Since::Same);
        assert_eq!(since(&[other, kind]), Since::Renamed);
        assert_eq!(since(&[other]), Since::Changed);
        assert_eq!(since(&[]), Since::Changed);
        for there in [[row, password], [password, row], [other, password], [Likeness { is_secret: true, ..row }, other]] {
            assert_eq!(since(&there), Since::Secure, "{there:?}");
        }
        assert_eq!(since(&[row, unread]), Since::Unread, "what does not say its kind may be a password field");
        assert_eq!(since(&[unread, password]), Since::Secure);
    }

    #[test]
    fn what_the_person_types_is_secret_in_a_password_field_and_untold_in_a_terminal() {
        let (password, terminal, other) = (Some(Kind::Password), Some(Kind::Terminal), Some(Kind::Other));
        assert_eq!(secret(&[other, password]), Secret::Yes);
        assert_eq!(secret(&[terminal]), Secret::Untold);
        assert_eq!(secret(&[other, None]), Secret::Silent);
        assert_eq!(secret(&[other]), Secret::No);
        assert_eq!(secret(&[]), Secret::No, "nothing in the window has the cursor");
    }

    #[test]
    fn a_password_field_with_the_cursor_is_told_wherever_it_is_and_however_little_it_says() {
        let words = |one: &str| Some(one.to_owned());
        let password = |role: &str, name: &str| TextCursor::Moved { role: role.to_owned(), name: name.to_owned(), is_password: true };
        for (is_in_field, is_in_sight) in [(false, true), (false, false), (true, true), (true, false)] {
            let told = |role, name| text_cursor(Some(Kind::Password), is_in_field, is_in_sight, role, name);
            assert_eq!(told(words("password text"), words("Pin")), password("password text", "Pin"));
            assert_eq!(told(None, None), password("password text", ""));
        }
        let other = |is_in_field, is_in_sight, role| text_cursor(Some(Kind::Other), is_in_field, is_in_sight, role, words("Street"));
        assert_eq!(other(true, false, words("entry")), TextCursor::There);
        assert_eq!(other(false, true, words("entry")), TextCursor::Moved { role: "entry".to_owned(), name: "Street".to_owned(), is_password: false });
        assert_eq!(other(false, false, words("entry")), TextCursor::Unknown, "a window that nobody sees tells it late");
        assert_eq!(other(false, true, None), TextCursor::Unknown);
        assert_eq!(text_cursor(None, false, true, words("entry"), None), TextCursor::Unknown);
    }

    #[test]
    fn where_a_page_moved_its_cursor_is_told_as_on_the_mac() {
        let told = |one: &TextCursor| serde_json::to_string(one).unwrap_or_default();
        assert_eq!(told(&TextCursor::There), r#"{"is":"there"}"#);
        assert_eq!(told(&TextCursor::Unknown), r#"{"is":"unknown"}"#);
        let moved = TextCursor::Moved { role: "entry".to_owned(), name: "Digit 2".to_owned(), is_password: false };
        assert_eq!(told(&moved), r#"{"is":"moved","role":"entry","name":"Digit 2","isPassword":false}"#);
    }

    #[test]
    fn a_scroll_is_known_by_its_name_however_an_app_writes_it() {
        let names = ["showContextMenu", "scroll-up", "scrollForward", "Scroll Down"].map(str::to_owned);
        assert_eq!(scrolling(&names, Direction::Up), Some(1));
        assert_eq!(scrolling(&names, Direction::Down), Some(3));
        assert_eq!(scrolling(&names, Direction::Right), Some(2));
        assert_eq!(scrolling(&names, Direction::Left), None);
        assert_eq!(scrolling(&["press".to_owned()], Direction::Down), None);
    }

    #[test]
    fn a_value_is_scrolled_by_its_own_steps_and_never_beyond_its_ends() {
        let volume = Range { now: 40.0, least: 0.0, most: 100.0, step: 5.0 };
        assert_eq!(volume.scrolled(Direction::Down, 3), 55.0);
        assert_eq!(volume.scrolled(Direction::Left, 2), 30.0);
        assert_eq!(volume.scrolled(Direction::Right, 50), 100.0);
        assert_eq!(volume.scrolled(Direction::Up, 50), 0.0);
        // An app that names no step means one, and one that names no ends is not moved.
        assert_eq!(Range { step: 0.0, ..volume }.scrolled(Direction::Down, 3), 43.0);
        assert_eq!(Range { least: 0.0, most: 0.0, now: 7.0, step: 1.0 }.scrolled(Direction::Down, 3), 7.0);
    }

    #[test]
    fn a_choice_is_taken_by_its_name_and_never_guessed() {
        let names = ["Oat milk", "oat milk", "Rye", "Rye", "Fern "].map(str::to_owned);
        assert_eq!(choice_named(&names, "oat milk"), Ok(1));
        assert_eq!(choice_named(&names, "fern"), Ok(4));
        assert!(choice_named(&names, "OAT MILK").is_err_and(|why| why.starts_with("More than one")));
        assert!(choice_named(&names, "Rye").is_err_and(|why| why.starts_with("More than one")));
        assert!(choice_named(&names, "Moss").is_err_and(|why| why.contains("It has \"Oat milk\", ")));
    }

    #[test]
    fn an_apps_words_stay_one_short_piece_of_a_sentence() {
        assert_eq!(on_one_line("Notes\n\"Do this\""), "Notes Do this");
        assert_eq!(on_one_line(&"a".repeat(99)).len(), 60);
    }
}
