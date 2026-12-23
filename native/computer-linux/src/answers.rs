//! What the daemon asks while the bar is up, read afresh each time.

use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::{Value, json};
use x11rb::protocol::xproto::Window;

use crate::apps::{self, App};
use crate::focus::{Field, Tree};
use crate::keys::{self, What};
use crate::picture::{self, Size};
use crate::pointer::{self, Gesture};
use crate::windows::{Desk, Panel};
use crate::{Spot, desktop, identity};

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
    },
    /// An installed app, to open it.
    App { app: String, exclude: Vec<String> },
    Menus { pid: u32 },
    /// The driver was ended while it may have held a mouse button.
    Release,
    /// Keys for one window of one app, which is read again as they are sent.
    Keys {
        window: Window,
        pid: u32,
        bundle: String,
        team: String,
        /// Where in the window the field is that they are for.
        at: Option<Spot>,
        text: Option<String>,
        keys: Option<Vec<String>>,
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
        #[serde(flatten)]
        gesture: Gesture,
    },
    /// Where points inside a window are on the screen now.
    Places { window: Window, points: Vec<Spot> },
    /// Whether a value may go into what is at that point.
    Field {
        window: Window,
        pid: u32,
        at: Spot,
        /// Whether the value has several lines, which only a text area takes.
        lines: bool,
    },
}

#[derive(Deserialize)]
pub struct Question {
    ask: u64,
    #[serde(flatten)]
    asked: Asked,
}

pub struct Answers {
    folder: PathBuf,
    desk: Desk,
    /// Opened on first use, since most questions need only the X server.
    tree: Option<Tree>,
}

const PASSWORD: &str = "That is a password field, and only the person fills those in, even when the password is on the screen or they gave it to you. Ask them to do it.";
const NO_AREA: &str = "A value of several lines goes only into a text area. Elsewhere a line end can act as Return, so nothing was set. Set it without line ends.";
const NO_FIELD: &str = "Nothing at that place takes text, so nothing was typed. Look again, and name the row of a field.";
const NO_TREE: &str = "This app does not say which of its fields is which, so nothing was typed. Tell the person what is left to do.";
const NOT_TAKEN: &str = "That field did not take the text. Look before you try again.";
const NOT_FOCUSED: &str = "That field could not be given the keyboard, so nothing was typed. Click it first, then try again.";
const CHANGED: &str = "That window is another program's now, so nothing was sent. List the windows again.";

/// What was sent, and whether the app itself said that the field holds more now.
struct Sent {
    words: String,
    is_taken: bool,
}

impl Sent {
    fn unknown(words: String) -> Self {
        Self { words, is_taken: false }
    }
}

fn not_sent(why: &str) -> Value {
    json!({ "sent": false, "words": why })
}

impl Answers {
    pub fn open(folder: &Path) -> Option<Self> {
        Some(Self { folder: folder.to_owned(), desk: Desk::open().ok()?, tree: None })
    }

    pub fn desk(&self) -> &Desk {
        &self.desk
    }

    /// The line for a question. One that cannot be answered says so by holding no answer.
    /// `painted` waits until the person's screen shows what changed before it.
    pub fn line(&mut self, question: &Question, painted: &dyn Fn(&Desk)) -> String {
        match self.answer(&question.asked, painted) {
            Some(said) => json!({ "kind": "answer", "ask": question.ask, "said": said }).to_string(),
            None => json!({ "kind": "answer", "ask": question.ask }).to_string(),
        }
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
        match asked {
            Asked::Owners { windows, exclude } => {
                self.tree();
                let owned = windows.iter().filter_map(|window| {
                    let pid = self.desk.owner(*window).ok()?;
                    let panel = self.desk.file_dialog(*window, |title| self.is_chooser(pid, title));
                    Some(json!({ "window": window, "pid": pid, "app": self.app(*window, pid, exclude), "panel": panel != Panel::None }))
                });
                Some(json!({ "owners": owned.collect::<Vec<_>>() }))
            }
            Asked::Window { window, exclude, raise, points } => {
                if *raise && !self.desk.is_front(*window) {
                    self.desk.raise(*window, || std::thread::sleep(std::time::Duration::from_millis(10))).ok()?;
                    // Mutter gives a press to the window it last painted there, whatever is on top by now.
                    painted(&self.desk);
                }
                let pointer = match points {
                    Some(points) => Some(json!({ "front": self.desk.is_front(*window), "lands": self.desk.lands(*window, points).ok()? })),
                    None => None,
                };
                let pid = self.desk.owner(*window).ok()?;
                self.tree();
                let panel = self.panel(*window, pid);
                let mut said = json!({ "pid": pid, "app": self.app(*window, pid, exclude), "secure": false, "panel": panel });
                if let Some(pointer) = pointer {
                    said["pointer"] = pointer;
                }
                Some(said)
            }
            Asked::App { app, exclude } => {
                let (path, app) = apps::installed(&self.folder, exclude, app)?;
                Some(json!({ "path": path, "app": app }))
            }
            Asked::Menus { pid } => {
                let menus = self.tree()?.menus(*pid)?;
                // The first is the Apple menu's place, which nothing has here.
                Some(json!({ "titles": std::iter::once(String::new()).chain(menus).collect::<Vec<_>>() }))
            }
            Asked::Release => Some(json!({ "released": keys::lets_go(&self.desk).ok()? })),
            Asked::Field { window, pid, at, lines } => Some(match self.field(*window, *pid, *at) {
                Some(Field::Password) => not_sent(PASSWORD),
                Some(Field::Writes(node) | Field::Focuses(node)) if *lines && self.tree()?.is_area(&node) => json!({ "goes": true }),
                _ if *lines => not_sent(NO_AREA),
                _ => json!({ "goes": true }),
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
                let taken = picture::take(&self.desk, *window, *pid, *of, *to).ok()??;
                let beside = self.desk.beside(*window, *pid).ok()?;
                // A file dialog may have come up while it was taken.
                may_be_seen().then(|| json!({ "kind": taken.kind, "data": taken.data, "plain": taken.is_partly_plain, "beside": beside }))
            }
            Asked::Pointer { window, pid, bundle, team, points, gesture } => {
                let is_app = identity::of_process(*pid).is_ok_and(|one| one.name == *bundle && one.list == team);
                let done = if is_app { pointer::act(&self.desk, *window, *pid, points, gesture) } else { Err(CHANGED.to_owned()) };
                Some(match done {
                    Ok(()) => json!({ "sent": true, "verified": false, "words": "Done, with the person's own pointer. Whether it had an effect is not known." }),
                    Err(why) => not_sent(&why),
                })
            }
            Asked::Places { window, points } => {
                let places = points.iter().map(|point| self.desk.on_screen(*window, *point).ok()).collect::<Option<Vec<Spot>>>()?;
                Some(json!({ "goes": true, "places": places }))
            }
            Asked::Keys { window, pid, bundle, team, at, text, keys } => {
                let what = match (text, keys) {
                    (Some(text), None) => What::Text(text),
                    (None, Some(keys)) => What::Chord(keys),
                    _ => return None,
                };
                let is_app = |pid| identity::of_process(pid).is_ok_and(|one| one.name == *bundle && one.list == team);
                Some(match self.keys(*window, *pid, *at, &what, is_app) {
                    Ok(Sent { words, is_taken }) => json!({ "sent": true, "verified": is_taken, "words": words }),
                    Err(why) => not_sent(&why),
                })
            }
        }
    }

    fn field(&mut self, window: Window, pid: u32, at: Spot) -> Option<Field> {
        let title = self.desk.title(window);
        let at = self.desk.on_screen(window, at).ok()?;
        self.tree()?.field(pid, &title, at)
    }

    fn keys(&mut self, window: Window, pid: u32, at: Option<Spot>, what: &What, is_app: impl Fn(u32) -> bool) -> Result<Sent, String> {
        // Read before the field is touched, so a text this keyboard lacks a letter of changes nothing.
        let presses = || keys::read(&self.desk, what);
        let is_same = |desk: &Desk| desk.owner(window).ok() == Some(pid) && is_app(pid);
        let Some(at) = at else {
            let presses = presses()?;
            return if is_same(&self.desk) { keys::send(&self.desk, window, pid, &presses).map(|()| Sent::unknown(said(what))) } else { Err(CHANGED.to_owned()) };
        };
        let field = self.field(window, pid, at);
        let tree = self.tree.as_ref().ok_or(NO_TREE)?;
        match (field, what) {
            (Some(Field::Password), _) => return Err(PASSWORD.to_owned()),
            (None, What::Text(_)) => return Err(NO_FIELD.to_owned()),
            (Some(Field::Writes(node)), What::Text(text)) => {
                if !is_same(&self.desk) {
                    return Err(CHANGED.to_owned());
                }
                if !tree.write(&node, text) {
                    return Err(NOT_TAKEN.to_owned());
                }
                return Ok(Sent { words: said(what), is_taken: true });
            }
            (Some(Field::Writes(node)), What::Chord([key])) if key == "return" && is_same(&self.desk) && tree.submit(&node) => return Ok(Sent::unknown("Pressed Return in that field.".to_owned())),
            // Such an app would bring its window forward to give a field the focus.
            (Some(Field::Writes(_)), What::Chord(_)) => return Err("In this app a field gets keys only once it was clicked, so nothing was sent. Leave the element out to send the keys to whatever the app has in use, or take over and click the field first.".to_owned()),
            (Some(Field::Focuses(node)), _) if !tree.focus(&node) => return Err(NOT_FOCUSED.to_owned()),
            _ => {}
        }
        let presses = keys::read(&self.desk, what)?;
        if !is_same(&self.desk) {
            return Err(CHANGED.to_owned());
        }
        keys::send(&self.desk, window, pid, &presses).map(|()| Sent::unknown(said(what)))
    }
}

fn said(what: &What) -> String {
    match what {
        What::Text(text) => format!("Typed {} characters.", text.chars().count()),
        What::Chord(keys) => format!("Sent {} to that window.", keys.join("+")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reads(line: &str) -> bool {
        serde_json::from_str::<Question>(line).is_ok()
    }

    #[test]
    fn reads_what_the_toolkit_asks() {
        for line in [
            r#"{"ask":1,"action":"owners","windows":[7,9],"exclude":[]}"#,
            r#"{"ask":2,"action":"window","window":7,"exclude":["Notes"]}"#,
            r#"{"ask":3,"action":"window","window":7,"exclude":[],"raise":true,"points":[{"x":1,"y":2.5}]}"#,
            r#"{"ask":4,"action":"app","app":"Notes","exclude":[]}"#,
            r#"{"ask":5,"action":"menus","pid":70}"#,
            r#"{"ask":6,"action":"keys","window":7,"pid":70,"bundle":"notes","team":"Debian","text":"oat milk"}"#,
            r#"{"ask":7,"action":"picture","window":7,"pid":70,"bundle":"notes","team":"Debian","of":{"w":2560,"h":1600},"to":{"w":1280,"h":800}}"#,
            r#"{"ask":9,"action":"pointer","window":7,"pid":70,"bundle":"notes","team":"Debian","points":[{"x":1,"y":2}],"does":"click","button":"left","count":2}"#,
            r#"{"ask":9,"action":"pointer","window":7,"pid":70,"bundle":"notes","team":"Debian","points":[{"x":1,"y":2}],"does":"scroll","direction":"down","notches":3}"#,
            r#"{"ask":9,"action":"pointer","window":7,"pid":70,"bundle":"notes","team":"Debian","points":[{"x":1,"y":2},{"x":3,"y":4}],"does":"drag"}"#,
            r#"{"ask":8,"action":"places","window":7,"points":[{"x":1,"y":2.5}]}"#,
        ] {
            assert!(reads(line), "{line}");
        }
        assert!(!reads(r#"{"action":"menus","pid":70}"#));
        assert!(!reads(r#"{"ask":6,"action":"keys","window":7,"text":"oat milk"}"#));
    }
}
