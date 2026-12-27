//! What the daemon asks while the bar is up, read afresh each time.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use x11rb::protocol::xproto::Window;

use crate::apps::{self, App};
use crate::cover::{self, Size};
use crate::focus::{self, Field, Holder, NO_VALUE, Node, Own, Reach, Row, Secret, Since, TextCursor, Tree};
use crate::frames::Frame;
use crate::keyboard::Keyboard;
use crate::keys::{self, Aim, Ended, Screen as _};
use crate::picture::{self, Taken};
use crate::pointer::{self, Direction, Gesture};
use crate::windows::{Desk, Keys, Panel};
use crate::{Spot, bar, desktop, identity};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase")]
enum Asked {
    /// Whose each of these windows is.
    Owners { windows: Vec<Window>, exclude: Vec<String> },
    /// One window, right before something is done there.
    Window {
        window: Window,
        exclude: Vec<String>,
        #[serde(default)]
        raise: bool,
        points: Option<Vec<Spot>>,
        /// The row of a look that something is about to be written into.
        field: Option<Row>,
        /// Whether a text has begun in that field already.
        #[serde(default)]
        begun: bool,
        /// Whether to read what the field holds.
        #[serde(default)]
        reads: bool,
        /// Whether a Tendy that has taken over is about to act there.
        #[serde(default, rename = "takesOver")]
        takes_over: bool,
    },
    /// An installed app, to open it.
    App {
        app: String,
        exclude: Vec<String>,
        #[serde(default, rename = "takesOver")]
        takes_over: bool,
    },
    Menus { pid: u32 },
    /// Something is about to be done from behind in that app, or an app opened. Until a while after it the person's keyboard stays theirs.
    Keeps {
        pid: Option<u32>,
        /// The Tendy that does it, since another can have its turn before this one asks what became of it.
        by: String,
    },
    /// It was done, so what became of the person's keyboard meanwhile.
    Kept {
        by: String,
    },
    /// The driver was ended while it may have held a mouse button.
    Release,
    /// Text for a field, which its app takes from the accessibility tree. No key is made for it.
    Write {
        window: Window,
        pid: u32,
        bundle: String,
        team: String,
        row: Row,
        text: String,
    },
    /// What Return does in a field, where its app offers that by itself.
    Submit {
        window: Window,
        pid: u32,
        bundle: String,
        team: String,
        row: Row,
    },
    /// Keys for the window in front.
    Keys {
        window: Window,
        pid: u32,
        bundle: String,
        team: String,
        /// The field they are for. None for whatever has the cursor.
        row: Option<Row>,
        #[serde(flatten)]
        what: Sends,
    },
    /// Whether this very process tells of this very window, so that the driver may read it.
    Tells { window: Window, pid: u32 },
    /// Everything of these kinds in a window, in the order the driver reads it, with its place in the window and whether it shows the letters
    /// it holds. For an app that tells the driver no place and every password.
    Things { window: Window, pid: u32, roles: Vec<String> },
    /// Whether the driver may act by a row or a menu, which it knows from a look.
    Act {
        window: Window,
        pid: u32,
        #[serde(flatten)]
        does: Does,
    },
    /// Scrolls what a row is or lies in. The driver would go by the number it had in a look, and sets a slider by that.
    Scroll {
        window: Window,
        pid: u32,
        bundle: String,
        team: String,
        row: Row,
        direction: Direction,
        notches: u8,
    },
    /// A picture of one window of one app, which is read again right before and after.
    Picture {
        window: Window,
        pid: u32,
        bundle: String,
        team: String,
        /// How large the window was when its rows were read, and how large its picture is to be.
        of: Size,
        to: Size,
    },
    /// The person's own pointer, for one window of one app that is in front.
    Pointer {
        window: Window,
        pid: u32,
        bundle: String,
        team: String,
        /// Where in the window: one point, or both ends of a drag.
        points: Vec<Spot>,
        /// The row it is for, if it is for one.
        row: Option<Row>,
        /// What the look showed at an explicit point. This click must stay at that point.
        was: Option<Row>,
        #[serde(flatten)]
        gesture: Gesture,
    },
    /// Where points inside a window are on the screen now.
    Places { window: Window, pid: u32, points: Vec<Spot> },
    /// What a field, a slider or a pop-up menu is to hold. The driver would go by the number a row had in a look, whatever has that by now.
    Set {
        window: Window,
        pid: u32,
        bundle: String,
        team: String,
        row: Row,
        value: String,
    },
}

#[derive(Deserialize)]
#[serde(tag = "does", rename_all = "lowercase")]
enum Does {
    /// The driver presses the very thing of the reading, or nothing once that is gone.
    Click,
    /// For this it looks through all windows of the app.
    Menu,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Sends {
    Text(String),
    Keys(Vec<String>),
}

/// The apps that had the keyboard since a Tendy took over, by their processes. Once one had it and it is elsewhere, the person went there.
#[derive(Debug, Default)]
struct Fronts(HashSet<u32>);

impl Fronts {
    /// Every line of rows says whether a Tendy has taken over now.
    fn hears(&mut self, is_taken: bool) {
        if !is_taken {
            self.0.clear();
        }
    }

    fn had(&mut self, pid: u32) {
        self.0.insert(pid);
    }

    fn is_left(&self, pid: u32, keys: Keys) -> bool {
        keys == Keys::Away && self.0.contains(&pid)
    }
}

/// The field of a window that the daemon asked about last, right before it writes there.
struct Aimed {
    row: Row,
    node: Node,
    /// Whether a text has begun in it, so that the field itself counts and no longer its place.
    is_begun: bool,
}

#[derive(Deserialize)]
pub struct Question {
    ask: u64,
    #[serde(flatten)]
    asked: Asked,
}

impl Question {
    pub fn unanswered(&self) -> String {
        json!({ "kind": "answer", "ask": self.ask }).to_string()
    }
}

pub struct Answers {
    folder: PathBuf,
    desk: Desk,
    /// Opened on first use, since most questions need only the X server.
    tree: Option<Tree>,
    /// The field a text or a value went into last. Keys without a row are for that one, until a click puts the cursor somewhere or a look shows where it is.
    written: Option<(Window, Node)>,
    /// One for each window, since another Tendy can have its turn in another one between two pieces of a text.
    aimed: HashMap<Window, Aimed>,
    fronts: Fronts,
    keyboard: Keyboard,
    last_click: Option<(Window, Instant)>,
    /// Who does something from behind while the person's keyboard is kept, and in which app, or None for one that is opened.
    watched: Option<(String, Option<u32>)>,
}

const MOST_AIMED: usize = 50;

/// GTK treats an early release over an item as part of opening the menu and leaves it open.
const MENU_SHELL_TIMEOUT: Duration = Duration::from_millis(500);


const PASSWORD: &str = "That is a password field, and only the person fills those in, even when the password is on the screen or they gave it to you. Ask them to do it.";
const NO_AREA: &str = "A value of several lines goes only into a text area. Elsewhere a line end can act as Return, so nothing was set. Set it without line ends.";
const GONE: &str = "That row is gone from the window since your look, so nothing was done. Look again, and go by what it shows now.";
const NOT_THERE: &str = "That row moved, went away or lies under something else in its window since your look, so nothing was done. Look again, and aim by what it shows now.";
const HIDDEN: &str = "That row is out of sight in its window, so nothing was done. Open what it is in, then look again and use its new element.";
const UNREAD: &str = "Tend could not read what lies at that place, so nothing was done. Look again and try once more. If it stays so, leave it to the person.";
const NO_FIELD: &str = "Nothing at that place takes text now, so nothing was done. Look again, and name the row of a field.";
const ANOTHER: &str = "What is at that place now is not the row your look showed, or more than one thing there could be it, so nothing was done. Look again, and go by what it shows now.";
const NO_TREE: &str = "This app does not say which of its fields is which, so nothing was done. Tell the person what is left to do.";
const TERMINAL: &str = "A terminal does not say when it asks for a password, so Tend types nothing there. Tell the person what is to be typed.";
const TAKES_KEYS: &str = "That field takes text only from the keyboard, as one of a web page does, and from behind Tend sends no keys. So nothing was typed. Take over with computer.takeOver, click the field, look again and type then.";
const NO_ROW: &str = "Keys go to a row only when it is a field, so nothing was sent. Click that row with computer.click, then send the keys without an element.";
const NO_RETURN: &str = "That field does not say what Return does in it, so nothing was pressed. Click the button that does it with computer.click, or take over with computer.takeOver, click the field and press it there.";
const OUT_OF_SIGHT: &str = "Nothing of this window is on the screen, and what its app says of it then may be old, so nothing was done. Ask the person to bring a part of it into sight, or take over with computer.takeOver and click: that brings the window to the front, and nothing is pressed. Then look again.";
const UNTOLD: &str = "This app tells nothing of this window, or not which of its windows it is, so nothing was done. Take over with computer.takeOver, look again and click by a point of the picture.";
const UNSURE: &str = "The driver finds this in the app, but not which of its windows it is in, so nothing was done. Take over with computer.takeOver, look again and click there: for a menu its row first, and after another look the entry.";
const ENLARGED: &str = "This window is not as large on the screen as its app says, so from behind Tend aims at no point in it, and nothing was done. Scroll by the element of a row, or take over with computer.takeOver, look again and do it there.";
const CHANGED: &str = "That window is another program's now, so nothing was sent. List the windows again.";

/// How a text went in: by the app itself, or by keys.
struct Went {
    is_seen: bool,
    route: &'static str,
}

const BY_THE_APP: &str = "accessibility";
const BY_KEYS: &str = "keys";

/// Whether what the person types now is kept secret. The Mac has a third word, for when an app was only left so.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Secure {
    Off,
    On(Waits),
}

/// Why nothing may be written just now, so that a Tendy hears what to wait for.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Waits {
    /// The cursor is in a password field.
    Password,
    /// A menu, a prompt or a search has the keyboard over an app.
    Keyboard,
    /// The app does not tell where its cursor is.
    Untold,
}

impl Secure {
    const fn said(self) -> (&'static str, Option<Waits>) {
        match self {
            Self::Off => ("off", None),
            Self::On(waits) => ("on", Some(waits)),
        }
    }
}

/// While the person is in another app no key is made and what is written goes only into the field that was named, so there it goes on
/// where nobody can tell. That is so right after a takeover as well.
///
/// `is_over` says that something has the keyboard over the person's app. The app can still name a field below that, as Qt does while a
/// menu is open, and then the menu is what a Tendy waits for.
fn secure(secret: Secret, takes_over: bool, keys: Keys, is_over: bool) -> Secure {
    match secret {
        Secret::No => Secure::Off,
        Secret::Untold if !takes_over || keys == Keys::Away => Secure::Off,
        _ if is_over || keys == Keys::Over => Secure::On(Waits::Keyboard),
        Secret::Yes => Secure::On(Waits::Password),
        Secret::Silent | Secret::Untold => Secure::On(Waits::Untold),
    }
}

fn not_sent(why: &str) -> Value {
    json!({ "sent": false, "words": why })
}

impl Answers {
    pub fn open(folder: &Path) -> Option<Self> {
        Some(Self { folder: folder.to_owned(), desk: Desk::open().ok()?, tree: None, written: None, aimed: HashMap::new(), fronts: Fronts::default(), keyboard: Keyboard::open().ok()?, last_click: None, watched: None })
    }

    pub fn desk(&self) -> &Desk {
        &self.desk
    }

    /// The line for a question. One that cannot be answered says so by holding no answer.
    /// `painted` waits until the person's screen shows what changed before it.
    pub fn line(&mut self, question: &Question, painted: &dyn Fn(&Desk)) -> String {
        match self.answer(&question.asked, painted) {
            Some(said) => json!({ "kind": "answer", "ask": question.ask, "said": said }).to_string(),
            None => question.unanswered(),
        }
    }

    /// Hears whether a Tendy has taken over now.
    pub fn hears(&mut self, is_taken: bool) {
        self.fronts.hears(is_taken);
    }

    fn tree(&mut self) -> Option<&Tree> {
        if self.tree.is_none() {
            self.tree = Tree::open();
        }
        self.tree.as_ref()
    }

    fn is_chooser(&self, pid: u32, title: &str) -> Option<bool> {
        self.tree.as_ref()?.is_chooser(pid, title, self.desk.count(pid))
    }

    fn panel(&self, window: Window, pid: u32) -> Panel {
        let is_service = |pid| identity::program_of(pid).is_none_or(|program| apps::is_service(&program));
        self.desk.panel(window, pid, is_service, |title| self.is_chooser(pid, title))
    }

    fn app(&self, window: Window, pid: u32, exclude: &[String]) -> App {
        apps::of_process(&self.folder, exclude, pid, &self.desk.class(window))
    }

    fn answer(&mut self, asked: &Asked, painted: &dyn Fn(&Desk)) -> Option<Value> {
        // The person may have changed desktop or window manager since the bar came up.
        if desktop::refused_by(&self.desk.x, self.desk.root).is_some() {
            return None;
        }
        self.written = self.written.take().filter(|(of, _)| !puts_cursor(asked, *of));
        match asked {
            Asked::Tells { window, pid } => {
                if let Some(own) = self.own(*window, *pid) {
                    return Some(json!({ "goes": true, "among": own.among, "guarded": own.tells_letters, "lenses": own.lenses() }));
                }
                let is_covered = self.tree.as_ref().is_some_and(|tree| tree.is_covered(&self.desk, *window, *pid));
                let Frame { x, y, w, h } = self.desk.frame(*window).ok()?;
                Some(json!({ "untold": { "window_title": self.desk.title(*window), "window_bounds": { "x": x, "y": y, "width": w, "height": h }, "is_covered": is_covered } }))
            }
            Asked::Set { window, pid, .. } | Asked::Scroll { window, pid, .. } | Asked::Act { window, pid, .. } | Asked::Places { window, pid, .. } if self.own(*window, *pid).is_none() => Some(not_sent(UNTOLD)),
            Asked::Act { window, pid, does: Does::Click } if !self.is_reached_behind(*window, *pid) => Some(not_sent(ENLARGED)),
            Asked::Places { window, pid, .. } if self.own(*window, *pid).is_some_and(|own| own.is_enlarged()) => Some(not_sent(ENLARGED)),
            // Of windows it cannot tell apart, the driver would do these in whichever one has that menu or lies there.
            Asked::Act { window, pid, does: Does::Menu } | Asked::Places { window, pid, .. } if self.own(*window, *pid).is_some_and(|own| own.among.is_some()) => Some(not_sent(UNSURE)),
            Asked::Things { window, pid, roles } => {
                let own = self.own(*window, *pid)?;
                let corner = self.desk.frame(*window).ok()?;
                Some(json!({ "things": self.tree.as_ref()?.things(&own, corner, roles)? }))
            }
            Asked::Owners { windows, exclude } => {
                self.tree();
                let owned = windows.iter().filter_map(|window| {
                    let pid = self.desk.owner(*window).ok()?;
                    let panel = self.desk.file_dialog(*window, |title| self.is_chooser(pid, title));
                    Some(json!({ "window": window, "pid": pid, "app": self.app(*window, pid, exclude), "panel": panel != Panel::None }))
                });
                Some(json!({ "owners": owned.collect::<Vec<_>>() }))
            }
            Asked::Window { window, exclude, raise, points, field, begun, reads, takes_over } => {
                if *raise {
                    self.keyboard.lets_go();
                }
                if *raise && !pointer::is_stopped() && !self.desk.is_front(*window) {
                    self.desk.raise(*window, || std::thread::sleep(std::time::Duration::from_millis(10))).ok()?;
                    // Mutter gives a press to the window it last painted there, whatever is on top by now.
                    painted(&self.desk);
                }
                if *raise && self.desk.is_front(*window) {
                    self.fronts.had(self.desk.owner(*window).ok()?);
                }
                let pointer = match points {
                    Some(points) => {
                        // What lies over it may be a menu or a list of its app that is open. Whether a row there is meant is judged as it is pressed.
                        let is_reached = |point: &Spot| self.desk.lands(*window, std::slice::from_ref(point)).ok().map(|lands| lands || self.desk.is_under_popup(*window, *point));
                        let lands = bar::aside(&self.desk, || points.iter().map(is_reached).collect::<Option<Vec<bool>>>())?;
                        Some(json!({ "front": self.desk.is_front(*window), "lands": !lands.contains(&false) }))
                    }
                    None => None,
                };
                let pid = self.desk.owner(*window).ok()?;
                self.tree();
                let panel = self.panel(*window, pid);
                let keys = self.keys_of(Some(pid), *takes_over)?;
                if *takes_over && keys == Keys::Here {
                    self.fronts.had(pid);
                }
                // One that the person left counts as theirs still, so that only a click brings its window back.
                let persons = self.desk.may_be_typed_in(pid) || *takes_over && self.fronts.is_left(pid, keys);
                // For what is not written nobody asks.
                let (secure, waits) = if field.is_some() || *takes_over { self.secure(keys, *takes_over) } else { Secure::Off }.said();
                let mut said = json!({ "pid": pid, "app": self.app(*window, pid, exclude), "secure": secure, "waits": waits, "persons": persons, "keys": keys, "panel": panel });
                if let Some(pointer) = pointer {
                    said["pointer"] = pointer;
                }
                if let Some(row) = field {
                    let (is, node) = self.stands((*window, pid), row, *begun);
                    said["field"] = json!(is);
                    // What a window that nothing is seen of says of its fields may be old.
                    let may_read = *reads && matches!(is, Since::Same | Since::Renamed) && self.is_told_now(*window, pid);
                    if let Some(node) = node.as_ref().filter(|_| may_read) {
                        said["holds"] = json!(self.tree.as_ref().and_then(|tree| tree.held(node)));
                    }
                    // A page moves its cursor once the last letter shows, so that is read first.
                    if *begun {
                        let tree = self.tree.as_ref();
                        said["cursor"] = json!(node.as_ref().zip(tree).map_or(TextCursor::Unknown, |(node, tree)| focus::App { tree, desk: &self.desk, window: *window, pid }.text_cursor(node)));
                    }
                }
                Some(said)
            }
            Asked::App { app, exclude, takes_over } => {
                let (command, app) = apps::installed(&self.folder, exclude, app)?;
                let is_persons = |pid: &u32| self.desk.may_be_typed_in(*pid) && identity::may_run(*pid, &app.bundle, &app.team);
                let own = self.desk.processes().into_iter().find(is_persons);
                Some(json!({ "command": command, "app": app, "persons": own.is_some(), "keys": self.keys_of(own, *takes_over)? }))
            }
            Asked::Menus { pid } => {
                let menus = self.tree()?.menus(*pid)?;
                // The first is the Apple menu's place, which nothing has here.
                Some(json!({ "titles": std::iter::once(String::new()).chain(menus).collect::<Vec<_>>() }))
            }
            Asked::Keeps { pid, by } => {
                let persons = self.desk.persons().filter(|one| Some(one.pid) != *pid && !self.fronts.0.contains(&one.pid));
                self.watched = persons.is_some().then(|| (by.clone(), *pid));
                match persons {
                    Some(persons) => self.keyboard.keeps(persons, *pid, self.desk.manager(), self.desk.clients()),
                    None => self.keyboard.lets_go(),
                }
                Some(json!({ "keeps": self.watched.is_some() }))
            }
            Asked::Kept { by } => {
                let Some((_, pid)) = self.watched.take_if(|(who, _)| who == by) else { return Some(json!({ "taken": false })) };
                let Some(front) = self.keyboard.is_done() else { return Some(json!({ "taken": false })) };
                let has = self.desk.typed_window().map(|(_, pid)| pid);
                let persons = self.desk.owner(front).ok();
                // Of an app that was only opened nobody knows the process before, so whatever is not the person's is that.
                let keys = match has {
                    Some(has) if Some(has) == persons => Keys::Away,
                    Some(has) if pid.is_none_or(|pid| pid == has) => Keys::Here,
                    _ => self.desk.keys(pid, false),
                };
                Some(json!({ "taken": true, "keys": keys, "covered": self.desk.is_covered(front) }))
            }
            Asked::Release => Some(json!({ "released": pointer::lets_go(&self.desk).ok()? })),
            Asked::Act { window, pid, .. } if !self.is_told_now(*window, *pid) => Some(not_sent(OUT_OF_SIGHT)),
            Asked::Act { .. } => Some(json!({ "goes": true })),
            Asked::Set { window, pid, .. } | Asked::Scroll { window, pid, .. } if !self.is_told_now(*window, *pid) => Some(not_sent(OUT_OF_SIGHT)),
            Asked::Scroll { window, pid, bundle, team, row, direction, notches } => Some(match self.scroll((*window, *pid), (bundle, team), row, (*direction, *notches)) {
                Ok(true) => json!({ "sent": true, "verified": true, "words": "Scrolled, and it moved." }),
                Ok(false) => json!({ "sent": true, "verified": false, "words": "Scrolled. Whether it moved is not known, or it was at its end already." }),
                Err(why) => not_sent(why),
            }),
            Asked::Set { window, pid, bundle, team, row, value } => Some(match self.set((*window, *pid), (bundle, team), row, value) {
                Ok(()) => json!({ "sent": true, "verified": false, "words": "Set." }),
                Err(why) => not_sent(&why),
            }),
            Asked::Picture { window, pid, bundle, team, of, to } => {
                self.tree();
                let may_be_seen = || {
                    let is_app = self.desk.owner(*window).ok() == Some(*pid) && identity::of_process(*pid).is_ok_and(|one| one.name == *bundle && one.list == team);
                    is_app && self.panel(*window, *pid) == Panel::None
                };
                if !may_be_seen() {
                    return None;
                }
                let taken = picture::take(&self.desk, *window, *pid, *of, *to).ok()?;
                let beside = self.desk.beside(*window, *pid).ok()?;
                let said = match taken {
                    Taken::Not => return None,
                    Taken::OutOfSight => json!({ "hidden": true, "old": !self.tree.as_ref().is_some_and(|tree| tree.tells_unseen(*pid)), "beside": beside }),
                    Taken::Picture(taken) => json!({ "kind": taken.kind, "data": taken.data, "plain": taken.is_partly_plain, "beside": beside, "cursor": self.cursor(*window, *pid) }),
                };
                // A file dialog may have come up while it was taken.
                if !may_be_seen() {
                    return None;
                }
                if said["cursor"].is_object() {
                    self.written = self.written.take().filter(|(of, _)| of != window);
                }
                Some(said)
            }
            Asked::Pointer { window, pid, bundle, team, points, row, was, gesture } => {
                let click = matches!(gesture, Gesture::Click { .. });
                let mut waited = false;
                if let Some((_, last)) = self.last_click.filter(|(at, _)| click && at == window)
                    && last.elapsed() < MENU_SHELL_TIMEOUT
                    && row.as_ref().is_some_and(|row| self.is_open_choice(*window, *pid, row))
                {
                    waited = true;
                    while let Some(left) = MENU_SHELL_TIMEOUT.checked_sub(last.elapsed()) {
                        if pointer::is_stopped() {
                            return Some(not_sent(pointer::BY_PERSON));
                        }
                        std::thread::sleep(left.min(Duration::from_millis(10)));
                    }
                }
                if let Some(was) = was {
                    let [at] = points.as_slice() else { return Some(not_sent(NOT_THERE)) };
                    if let Err(why) = self.reach(*window, *pid, was, Some(*at)) {
                        return Some(not_sent(if pointer::is_stopped() { pointer::BY_PERSON } else { why }));
                    }
                }
                let is_choice = click && row.as_ref().is_some_and(|row| self.is_open_choice(*window, *pid, row));
                // If the menu disappeared, never let the same point resolve to the window underneath.
                if waited && !is_choice {
                    return Some(not_sent(NOT_THERE));
                }
                // A choice in an open list was just told apart from what lies under it.
                let mut points = points.clone();
                if let Some(row) = row.as_ref().filter(|_| !is_choice) {
                    match (self.reach(*window, *pid, row, None), points.first_mut()) {
                        (Ok(there), Some(at)) => *at = there,
                        (Err(why), _) => return Some(not_sent(if pointer::is_stopped() { pointer::BY_PERSON } else { why })),
                        (Ok(_), None) => {}
                    }
                }
                let is_app = identity::of_process(*pid).is_ok_and(|one| one.name == *bundle && one.list == team);
                let done = if is_app { pointer::act(&self.desk, pointer::To { window: *window, pid: *pid, is_choice }, &points, gesture) } else { Err(CHANGED.to_owned()) };
                if click && done.is_ok() {
                    self.last_click = Some((*window, Instant::now()));
                }
                Some(match done {
                    Ok(()) => json!({ "sent": true, "verified": false, "words": "Done, with the person's own pointer. Whether it had an effect is not known." }),
                    Err(why) => not_sent(&why),
                })
            }
            Asked::Places { window, points, .. } => {
                let places = points.iter().map(|point| self.desk.on_screen(*window, *point).ok()).collect::<Option<Vec<Spot>>>()?;
                Some(json!({ "goes": true, "places": places }))
            }
            Asked::Write { window, pid, bundle, team, row, text } => Some(match self.write((*window, *pid), (bundle, team), row, text) {
                Ok(()) => json!({ "sent": true, "verified": true, "route": BY_THE_APP, "words": format!("Typed {} characters.", text.chars().count()) }),
                Err(why) => not_sent(why),
            }),
            Asked::Keys { window, pid, bundle, team, row, what } => Some(match self.keys((*window, *pid), (bundle, team), row.as_ref(), what) {
                Ok(Went { is_seen, route }) => json!({ "sent": true, "verified": is_seen, "route": route, "words": said(what) }),
                Err(Ended { made, why }) => json!({ "sent": false, "arrived": made, "words": why }),
            }),
            Asked::Submit { window, pid, bundle, team, row } => Some(match self.submit((*window, *pid), (bundle, team), row) {
                Ok(()) => json!({ "sent": true, "verified": false, "words": "Did what Return does in that field." }),
                Err(why) => not_sent(why),
            }),
        }
    }

    /// Who has the keyboard, seen from an app. Whether a program keeps every key is tried only for a Tendy that has taken over, since
    /// that takes the keyboard for a moment. None when that cannot be told.
    fn keys_of(&self, pid: Option<u32>, takes_over: bool) -> Option<Keys> {
        let is_held = takes_over && pointer::holding(&self.desk, || self.desk.is_keyboard_held()).ok()?;
        Some(self.desk.keys(pid, is_held))
    }

    /// Whether what the person types now may be secret, as macOS says it with secure entry.
    fn secure(&mut self, keys: Keys, takes_over: bool) -> Secure {
        self.tree();
        let by_app = |(window, pid)| self.tree.as_ref().map_or(Secret::Silent, |tree| focus::App { tree, desk: &self.desk, window, pid }.secret());
        let secret = match self.desk.typed_window() {
            // Something keeps every key or lies over the app, and does not say what for.
            _ if takes_over && keys == Keys::Over => Secret::Untold,
            Some(typed) => by_app(typed),
            None if self.desk.is_nobodys() => Secret::No,
            None => Secret::Untold,
        };
        // A menu in the window a Tendy works in is its own to close.
        let is_menu = !(takes_over && keys == Keys::Here) && self.desk.typed_window().is_some_and(|(_, pid)| self.desk.has_menu(pid).unwrap_or(false));
        secure(secret, takes_over, keys, is_menu)
    }

    /// Whether what an app says of its window is so now. One that shows web pages stops saying it while nothing of the window is seen.
    fn is_told_now(&mut self, window: Window, pid: u32) -> bool {
        cover::shown(&self.desk, window).is_ok_and(|shown| shown.is_some()) || self.tree().is_some_and(|tree| tree.tells_unseen(pid))
    }

    /// Whether the driver clicks a row of that window or nothing. In an enlarged one it would aim beside a row that offers no action.
    fn is_reached_behind(&mut self, window: Window, pid: u32) -> bool {
        self.own(window, pid).is_some_and(|own| !own.is_enlarged()) || self.tree().is_some_and(|tree| tree.takes_no_made_up_press(pid))
    }

    /// What the app's own process tells of a window.
    fn own(&mut self, window: Window, pid: u32) -> Option<Own> {
        self.tree();
        self.tree.as_ref()?.own(&self.desk, window, pid)
    }

    /// What became of a row since the look that showed it, with the field it is. Once a text has begun in it, the field itself counts,
    /// wherever it is now, and when it is gone only one of the same name takes its place.
    fn stands(&mut self, (window, pid): (Window, u32), row: &Row, is_begun: bool) -> (Since, Option<Node>) {
        let (Some(own), Ok(at)) = (self.own(window, pid), self.desk.on_screen(window, row.at)) else { return (Since::Unread, None) };
        let Some(tree) = self.tree.as_ref() else { return (Since::Unread, None) };
        let aimed = self.aimed.remove(&window).filter(|one| is_begun && one.row == *row);
        let begun = aimed.and_then(|one| tree.begun(&own, &one.node, row).map(|is| (is, Some(one.node))));
        let is_there = begun.is_some();
        let (is, node) = begun.unwrap_or_else(|| tree.since(&own, row, at));
        // A window that is gone leaves its field here.
        if self.aimed.len() >= MOST_AIMED {
            self.aimed.clear();
        }
        if let Some(node) = node.clone() {
            self.aimed.insert(window, Aimed { row: row.clone(), node, is_begun: is_there });
        }
        if is_begun && !is_there && is == Since::Renamed { (Since::Changed, None) } else { (is, node) }
    }

    /// Scrolls by the one thing that is that row still, and gives whether that is known to have moved.
    fn scroll(&mut self, of: (Window, u32), app: (&str, &str), row: &Row, by: (Direction, u8)) -> Result<bool, &'static str> {
        let (Some(own), Ok(at)) = (self.own(of.0, of.1), self.desk.on_screen(of.0, row.at)) else { return Err(UNTOLD) };
        let tree = self.tree.as_ref().ok_or(NO_TREE)?;
        let there = tree.rows_like(&own, row, at).ok_or(ANOTHER)?;
        let node = match &there[..] {
            [] => return Err(GONE),
            [node] => node,
            _ => return Err(ANOTHER),
        };
        self.may(of, app)?;
        tree.scroll(node, &own.node, by)
    }

    /// Where in the window a pointer reaches that row, or why it is not sent.
    fn reach(&mut self, window: Window, pid: u32, row: &Row, point: Option<Spot>) -> Result<Spot, &'static str> {
        let (Some(own), Ok(at)) = (self.own(window, pid), self.desk.on_screen(window, row.at)) else { return Err(UNTOLD) };
        let chosen = point.map(|spot| self.desk.on_screen(window, spot)).transpose().map_err(|_| UNTOLD)?;
        match self.tree.as_ref().map_or(Reach::Unread, |tree| tree.reach(&own, row, at, chosen)) {
            Reach::At(there) => Ok(Spot { x: row.at.x + there.x - at.x, y: row.at.y + there.y - at.y }),
            Reach::Nowhere => Err(NOT_THERE),
            Reach::Hidden => Err(HIDDEN),
            Reach::Unread => Err(UNREAD),
        }
    }

    /// Whether that row is a choice in a menu or a list of its app that is open over the window.
    fn is_open_choice(&mut self, window: Window, pid: u32, row: &Row) -> bool {
        if !self.desk.is_under_popup(window, row.at) {
            return false;
        }
        let (Some(own), Ok(at)) = (self.own(window, pid), self.desk.on_screen(window, row.at)) else { return false };
        self.tree.as_ref().is_some_and(|tree| tree.is_open_choice(&own, row, at))
    }

    /// What has the cursor in the window that gets the keys now. None of any other window.
    fn cursor(&self, window: Window, pid: u32) -> Option<focus::Shown> {
        let app = focus::App { tree: self.tree.as_ref()?, desk: &self.desk, window, pid };
        self.desk.has_keyboard(window).then(|| app.shown_cursor()).flatten()
    }

    fn field(&mut self, window: Window, pid: u32, row: &Row) -> Field {
        let (Some(own), Ok(at)) = (self.own(window, pid), self.desk.on_screen(window, row.at)) else { return Field::Nowhere };
        let Some(tree) = self.tree.as_ref() else { return Field::Nowhere };
        // What it is now was just told to the daemon, and is read once more as it is written into.
        match self.aimed.get(&window).filter(|one| one.is_begun && one.row == *row) {
            Some(one) => match tree.begun(&own, &one.node, row) {
                Some(Since::Same | Since::Renamed) => tree.takes(&own, one.node.clone()),
                Some(Since::Secure) => Field::Password,
                Some(Since::Unread | Since::Changed) => Field::Another,
                None => tree.field(&own, row, at),
            },
            None => tree.field(&own, row, at),
        }
    }

    /// The field of a row that takes text or Return from the tree, in a window that is still that app's. Or why nothing is done.
    fn writes(&mut self, (window, pid): (Window, u32), (bundle, team): (&str, &str), row: &Row) -> Result<(&Tree, Node), &'static str> {
        if self.tree().is_none() {
            return Err(NO_TREE);
        }
        let node = match self.field(window, pid, row) {
            Field::Writes(node) => node,
            Field::TakesKeys(_) => return Err(TAKES_KEYS),
            Field::Terminal => return Err(TERMINAL),
            Field::Password => return Err(PASSWORD),
            Field::Nowhere => return Err(NO_FIELD),
            Field::Another => return Err(ANOTHER),
        };
        self.may((window, pid), (bundle, team))?;
        self.tree.as_ref().map(|tree| (tree, node)).ok_or(NO_TREE)
    }

    /// Whether something may be done in a window now: the person pressed no Stop, and it is that app's still.
    fn may(&self, (window, pid): (Window, u32), (bundle, team): (&str, &str)) -> Result<(), &'static str> {
        if pointer::is_stopped() {
            return Err(pointer::BY_PERSON);
        }
        let is_still = identity::of_process(pid).is_ok_and(|one| one.name == bundle && one.list == team) && self.desk.owner(window).ok() == Some(pid);
        if is_still { Ok(()) } else { Err(CHANGED) }
    }

    /// Sets what the one thing holds that is that row still, by what its app offers.
    fn set(&mut self, of: (Window, u32), app: (&str, &str), row: &Row, value: &str) -> Result<(), String> {
        let (Some(own), Ok(at)) = (self.own(of.0, of.1), self.desk.on_screen(of.0, row.at)) else { return Err(UNTOLD.to_owned()) };
        let tree = self.tree.as_ref().ok_or(NO_TREE)?;
        let node = match tree.holder(&own, row, at) {
            Holder::Of(node) => node,
            Holder::Password => return Err(PASSWORD.to_owned()),
            Holder::Terminal => return Err(TERMINAL.to_owned()),
            // It may be there and be nothing that holds a value, as the drop-down lists of GTK 4 are buttons.
            Holder::Gone | Holder::Another if tree.rows_like(&own, row, at).is_some_and(|there| there.len() == 1) => return Err(NO_VALUE.to_owned()),
            Holder::Gone => return Err(GONE.to_owned()),
            Holder::Another => return Err(ANOTHER.to_owned()),
        };
        if value.contains(['\r', '\n', '\u{2028}', '\u{2029}']) && !tree.is_area(&node) {
            return Err(NO_AREA.to_owned());
        }
        self.may(of, app)?;
        tree.set(&own, &node, value)?;
        self.written = Some((of.0, node));
        Ok(())
    }

    fn write(&mut self, of: (Window, u32), app: (&str, &str), row: &Row, text: &str) -> Result<(), &'static str> {
        let own = self.own(of.0, of.1).ok_or(UNTOLD)?;
        let (tree, node) = self.writes(of, app, row)?;
        let done = tree.write(&own, &node, text);
        self.written = Some((of.0, node));
        done
    }

    /// Keys in the window in front. A field that takes text or Return from the tree gets it there, with no key made.
    /// Gives whether they were seen to arrive.
    fn keys(&mut self, (window, pid): (Window, u32), app: (&str, &str), row: Option<&Row>, what: &Sends) -> Result<Went, Ended> {
        let none = |why: &str| Ended { made: 0, why: why.to_owned() };
        let named = match (row, what) {
            (None, Sends::Text(_)) => return Err(none(NO_FIELD)),
            (None, Sends::Keys(_)) => self.written.clone().filter(|(of, _)| *of == window).map(|(_, node)| node),
            (Some(row), _) => Some(match (self.field(window, pid, row), what) {
                (Field::Writes(_), Sends::Text(text)) => return self.write((window, pid), app, row, text).map(|()| Went { is_seen: true, route: BY_THE_APP }).map_err(none),
                (Field::Writes(_), Sends::Keys(keys)) if keys[..] == ["return"] && self.submit((window, pid), app, row).is_ok() => return Ok(Went { is_seen: false, route: BY_THE_APP }),
                (Field::Writes(node) | Field::TakesKeys(node), _) => node,
                (Field::Terminal, _) => return Err(none(TERMINAL)),
                (Field::Password, _) => return Err(none(PASSWORD)),
                (Field::Another, _) => return Err(none(ANOTHER)),
                (Field::Nowhere, Sends::Text(_)) => return Err(none(NO_FIELD)),
                (Field::Nowhere, Sends::Keys(_)) => return Err(none(NO_ROW)),
            }),
        };
        if !identity::of_process(pid).is_ok_and(|one| (one.name.as_str(), one.list) == app) {
            return Err(none(CHANGED));
        }
        self.tree();
        let tree = self.tree.as_ref().ok_or_else(|| none(NO_TREE))?;
        let desk = &self.desk;
        let says = focus::App { tree, desk, window, pid };
        let aim = Aim { window, pid, named: named.as_ref() };
        match what {
            Sends::Text(text) => {
                keys::types(desk, &says, &aim, &keys::text(desk, text).map_err(|why| none(&why))?)?;
                self.written = named.map(|node| (window, node));
                Ok(Went { is_seen: true, route: BY_KEYS })
            }
            Sends::Keys(chord) => {
                keys::chord(desk, chord).and_then(|one| keys::send(desk, &says, &aim, &one)).map_err(|why| none(&why))?;
                // A key can move on to another field. One that was refused moved nothing, and may be tried again.
                self.written = None;
                Ok(Went { is_seen: false, route: BY_KEYS })
            }
        }
    }

    fn submit(&mut self, of: (Window, u32), app: (&str, &str), row: &Row) -> Result<(), &'static str> {
        let own = self.own(of.0, of.1).ok_or(UNTOLD)?;
        let (tree, node) = self.writes(of, app, row)?;
        tree.submit(&own, &node)?.then_some(()).ok_or(NO_RETURN)
    }
}

/// Whether that puts the cursor somewhere in a window, as the person's own click would.
fn puts_cursor(asked: &Asked, of: Window) -> bool {
    matches!(asked, Asked::Pointer { window, gesture: Gesture::Click { .. } | Gesture::Drag, .. } if *window == of)
}

fn said(what: &Sends) -> String {
    match what {
        Sends::Text(text) => format!("Typed {} characters.", text.chars().count()),
        Sends::Keys(keys) => format!("Pressed {} in that window.", keys.join("+")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reads(line: &str) -> bool {
        serde_json::from_str::<Question>(line).is_ok()
    }

    #[test]
    fn an_app_counts_as_left_only_once_it_was_in_front_since_the_takeover() {
        let mut fronts = Fronts::default();
        fronts.hears(true);
        assert!(!fronts.is_left(70, Keys::Away), "a Tendy that just took over may write from behind, as on the Mac");
        fronts.had(70);
        assert!(fronts.is_left(70, Keys::Away) && !fronts.is_left(80, Keys::Away));
        for keys in [Keys::Here, Keys::Over, Keys::Unknown] {
            assert!(!fronts.is_left(70, keys));
        }
        // Another row was drawn, and the same Tendy still has it.
        fronts.hears(true);
        assert!(fronts.is_left(70, Keys::Away));
        fronts.hears(false);
        assert!(!fronts.is_left(70, Keys::Away), "the next takeover starts anew");
    }

    #[test]
    fn what_may_be_secret_stops_what_is_written_and_from_behind_only_where_that_is_known() {
        for (takes_over, keys) in [(false, Keys::Away), (true, Keys::Away), (true, Keys::Here), (true, Keys::Over)] {
            assert_ne!(secure(Secret::Yes, takes_over, keys, false), Secure::Off);
            assert_ne!(secure(Secret::Silent, takes_over, keys, false), Secure::Off);
            assert_eq!(secure(Secret::No, takes_over, keys, false), Secure::Off);
        }
        for keys in [Keys::Here, Keys::Over, Keys::Unknown] {
            assert_ne!(secure(Secret::Untold, true, keys, false), Secure::Off);
        }
        assert_eq!(secure(Secret::Untold, false, Keys::Away, false), Secure::Off, "a terminal never says when it asks for a password");
        assert_eq!(secure(Secret::Untold, true, Keys::Away, false), Secure::Off, "a value right after a takeover goes as from behind");
    }

    #[test]
    fn a_password_is_named_only_where_it_has_the_cursor_and_nothing_lies_over_it() {
        let waits = |secret: Secret, takes_over: bool, keys: Keys, is_over: bool| json!(secure(secret, takes_over, keys, is_over).said());
        assert_eq!(waits(Secret::Yes, false, Keys::Away, false), json!(["on", "password"]));
        assert_eq!(waits(Secret::Yes, true, Keys::Here, false), json!(["on", "password"]));
        assert_eq!(waits(Secret::Yes, false, Keys::Here, true), json!(["on", "keyboard"]), "Qt names the field under its open menu");
        assert_eq!(waits(Secret::Untold, true, Keys::Over, false), json!(["on", "keyboard"]), "a prompt that keeps every key");
        assert_eq!(waits(Secret::Silent, false, Keys::Away, false), json!(["on", "untold"]));
        assert_eq!(waits(Secret::Untold, true, Keys::Here, false), json!(["on", "untold"]));
        assert_eq!(waits(Secret::No, false, Keys::Away, true), json!(["off", null]), "a menu alone holds back nothing that is written elsewhere");
    }

    #[test]
    fn only_a_click_or_a_drag_puts_the_cursor_somewhere() {
        let of = r#""window":7,"pid":70,"bundle":"notes","team":"Debian""#;
        let pointer = |more: &str| format!(r#"{{"ask":1,"action":"pointer",{of},"points":[],"row":null,{more}}}"#);
        let puts = |line: &str, window: Window| serde_json::from_str::<Question>(line).ok().map(|one| puts_cursor(&one.asked, window));
        for (line, expected) in [
            (pointer(r#""does":"click","button":"left","count":1"#), true),
            (pointer(r#""does":"drag""#), true),
            (pointer(r#""does":"scroll","direction":"down","notches":3"#), false),
            (format!(r#"{{"ask":1,"action":"picture",{of},"of":{{"w":9,"h":9}},"to":{{"w":9,"h":9}}}}"#), false),
            (format!(r#"{{"ask":1,"action":"keys",{of},"row":null,"keys":["tab"]}}"#), false),
            (r#"{"ask":1,"action":"tells","window":7,"pid":70}"#.to_owned(), false),
            (r#"{"ask":1,"action":"act","window":7,"pid":70,"does":"click"}"#.to_owned(), false),
            (r#"{"ask":1,"action":"window","window":7,"exclude":[],"raise":true}"#.to_owned(), false),
        ] {
            assert_eq!(puts(&line, 7), Some(expected), "{line}");
            assert_eq!(puts(&line, 8), Some(false), "{line}");
        }
    }

    #[test]
    fn reads_what_the_toolkit_asks() {
        for line in [
            r#"{"ask":1,"action":"owners","windows":[7,9],"exclude":[]}"#,
            r#"{"ask":2,"action":"window","window":7,"exclude":["Notes"]}"#,
            r#"{"ask":3,"action":"window","window":7,"exclude":[],"raise":true,"points":[{"x":1,"y":2.5}]}"#,
            r#"{"ask":3,"action":"window","window":7,"exclude":[],"field":{"role":"text","name":"Notes","x":1,"y":2.5}}"#,
            r#"{"ask":3,"action":"window","window":7,"exclude":[],"field":{"role":"text","name":"Notes","x":1,"y":2.5},"begun":true,"reads":true,"takesOver":true}"#,
            r#"{"ask":4,"action":"app","app":"Notes","exclude":[]}"#,
            r#"{"ask":4,"action":"app","app":"Notes","exclude":[],"takesOver":true}"#,
            r#"{"ask":5,"action":"menus","pid":70}"#,
            r#"{"ask":5,"action":"keeps","pid":70,"by":"fern"}"#,
            r#"{"ask":5,"action":"keeps","pid":null,"by":"fern"}"#,
            r#"{"ask":5,"action":"kept","by":"fern"}"#,
            r#"{"ask":6,"action":"write","window":7,"pid":70,"bundle":"notes","team":"Debian","row":{"role":"text","name":"Notes","x":1,"y":2},"text":"oat milk"}"#,
            r#"{"ask":6,"action":"submit","window":7,"pid":70,"bundle":"notes","team":"Debian","row":{"role":"text","name":"Notes","x":1,"y":2}}"#,
            r#"{"ask":6,"action":"set","window":7,"pid":70,"bundle":"notes","team":"Debian","row":{"role":"slider","name":"Volume","x":1,"y":2},"value":"40"}"#,
            r#"{"ask":6,"action":"act","window":7,"pid":70,"does":"click"}"#,
            r#"{"ask":6,"action":"act","window":7,"pid":70,"does":"menu"}"#,
            r#"{"ask":6,"action":"scroll","window":7,"pid":70,"bundle":"notes","team":"Debian","row":{"role":"slider","name":"Volume","x":1,"y":2},"direction":"down","notches":3}"#,
            r#"{"ask":6,"action":"keys","window":7,"pid":70,"bundle":"notes","team":"Debian","row":null,"keys":["ctrl","s"]}"#,
            r#"{"ask":6,"action":"keys","window":7,"pid":70,"bundle":"notes","team":"Debian","row":{"role":"entry","name":"Notes","x":1,"y":2},"text":"oat milk"}"#,
            r#"{"ask":7,"action":"picture","window":7,"pid":70,"bundle":"notes","team":"Debian","of":{"w":2560,"h":1600},"to":{"w":1280,"h":800}}"#,
            r#"{"ask":9,"action":"pointer","window":7,"pid":70,"bundle":"notes","team":"Debian","points":[{"x":1,"y":2}],"row":null,"does":"click","button":"left","count":2}"#,
            r#"{"ask":9,"action":"pointer","window":7,"pid":70,"bundle":"notes","team":"Debian","points":[{"x":1,"y":2}],"row":null,"does":"scroll","direction":"down","notches":3}"#,
            r#"{"ask":9,"action":"pointer","window":7,"pid":70,"bundle":"notes","team":"Debian","points":[{"x":1,"y":2},{"x":3,"y":4}],"row":null,"does":"drag"}"#,
            r#"{"ask":8,"action":"places","window":7,"pid":70,"points":[{"x":1,"y":2.5}]}"#,
            r#"{"ask":8,"action":"tells","window":7,"pid":70}"#,
            r#"{"ask":8,"action":"things","window":7,"pid":70,"roles":["text box"]}"#,
        ] {
            assert!(reads(line), "{line}");
        }
        assert!(!reads(r#"{"action":"menus","pid":70}"#));
        // A scroll by a row and a text always have the row they are for, by all that tells it from another.
        assert!(!reads(r#"{"ask":6,"action":"scroll","window":7,"pid":70,"bundle":"notes","team":"Debian","direction":"down","notches":3}"#));
        assert!(!reads(r#"{"ask":6,"action":"write","window":7,"pid":70,"bundle":"notes","team":"Debian","text":"oat milk"}"#));
        assert!(!reads(r#"{"ask":6,"action":"write","window":7,"pid":70,"bundle":"notes","team":"Debian","row":{"x":1,"y":2},"text":"oat milk"}"#));
    }
}
