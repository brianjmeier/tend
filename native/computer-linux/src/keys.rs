//! Presses keys in the window in front, and only with a proof of where they go.
//!
//! X gives a key no address. It goes to whatever has the cursor, and only the app knows what that is. So no key is made
//! without a `Cursor`, and nothing makes one but `Cursor::proven`, from what was said and never from what was not: the window
//! manager gave that window the keyboard, and after that its app named the one thing that has the cursor. Tend gives no
//! window the keyboard itself, and never takes the person's.

use std::thread::sleep;
use std::time::{Duration, Instant};

use gtk::gdk;
use x11rb::connection::Connection;
use x11rb::errors::ReplyError;
use x11rb::protocol::ErrorKind;
use x11rb::protocol::xinput::{ConnectionExt as _, DeviceId, GrabMode22, GrabOwner, GrabType};
use x11rb::protocol::xproto::{ConnectionExt as _, GrabMode, KEY_PRESS_EVENT, KEY_RELEASE_EVENT, ModMask, Window};
use x11rb::protocol::xtest::ConnectionExt as _;

use crate::windows::{Desk, Failed};

/// What the X server and its window manager say of a window, each time asked anew.
pub trait Screen {
    /// The process that opened it.
    fn owner(&self, window: Window) -> Option<u32>;
    /// Whether the window manager has it in front and the keyboard is in it, with no menu and no dialog of its app that gets the keys first.
    fn has_keyboard(&self, window: Window) -> bool;
    fn is_in_sight(&self, window: Window) -> bool;
    /// Lets more time pass than what an app says can be old.
    fn waits(&self);
}

/// What an app says of its own window, each time asked anew. None is an app that did not say, in time or at all.
pub trait Says {
    type Thing: PartialEq;
    /// The one thing in it that has the cursor. None as well when it names more than one.
    fn cursor(&self) -> Option<Self::Thing>;
    fn kind(&self, thing: &Self::Thing) -> Option<Kind>;
    /// What the app calls it, for a sentence about it.
    fn called(&self, thing: &Self::Thing) -> String;
    /// What a field holds, in a form that differs once a letter came. None for one that does not say.
    fn holds(&self, thing: &Self::Thing) -> Option<(i32, i32)>;
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Password,
    /// What runs in it can ask for a password, and it does not say so.
    Terminal,
    Other,
}

/// Why there is no proof of where a key would go.
#[derive(Clone, Debug, PartialEq)]
pub enum Unproven {
    /// The window is another program's now, or nobody's.
    Changed,
    NotInFront,
    OutOfSight,
    /// The app does not say what has the cursor, or what kind of thing that is.
    Unsaid,
    /// It said one thing and then another.
    Moving,
    Password,
    Terminal,
    /// The cursor is not in the field that was named, but in what the app calls so.
    Elsewhere(String),
}

/// The proof that keys go to one thing in one window, and that it is no password field.
#[derive(Debug, PartialEq)]
pub struct Cursor<Thing> {
    window: Window,
    pid: u32,
    thing: Thing,
}

impl<Thing: PartialEq> Cursor<Thing> {
    pub fn proven(screen: &impl Screen, says: &impl Says<Thing = Thing>, window: Window, pid: u32, named: Option<&Thing>) -> Result<Self, Unproven> {
        stands(screen, window, pid)?;
        // What an app says can be a moment old. Said twice with more than that between, it is so.
        let first = says.cursor().ok_or(Unproven::Unsaid)?;
        screen.waits();
        let thing = says.cursor().ok_or(Unproven::Unsaid)?;
        if thing != first {
            return Err(Unproven::Moving);
        }
        match says.kind(&thing) {
            None => return Err(Unproven::Unsaid),
            Some(Kind::Password) => return Err(Unproven::Password),
            Some(Kind::Terminal) => return Err(Unproven::Terminal),
            Some(Kind::Other) => {}
        }
        if named.is_some_and(|named| *named != thing) {
            return Err(Unproven::Elsewhere(says.called(&thing)));
        }
        // The window may have lost the keyboard while its app answered.
        stands(screen, window, pid)?;
        Ok(Self { window, pid, thing })
    }
}

fn stands(screen: &impl Screen, window: Window, pid: u32) -> Result<(), Unproven> {
    if screen.owner(window) != Some(pid) {
        return Err(Unproven::Changed);
    }
    if !screen.has_keyboard(window) {
        return Err(Unproven::NotInFront);
    }
    if screen.is_in_sight(window) { Ok(()) } else { Err(Unproven::OutOfSight) }
}

/// How long a field may take to say that a letter came.
const ARRIVES: Duration = Duration::from_millis(500);
/// The daemon waits ten seconds for an answer, and nothing is typed that nobody hears of.
const HEARD: Duration = Duration::from_secs(8);
const LEVEL3: u32 = 0xfe03;
const SHIFT: u32 = 0xffe1;
const RETURN: u32 = 0xff0d;
const TAB: u32 = 0xff09;
/// Keys of the number pad, whose meaning Num Lock changes.
const PAD: std::ops::RangeInclusive<u32> = 0xff80..=0xffbd;

/// One key, with those held for it.
#[derive(Clone, Debug, PartialEq)]
pub struct Press {
    code: u8,
    held: Vec<u8>,
    /// The same keys that are held, as a shortcut of the desktop would name them.
    mask: u16,
}

/// The keyboard as the person set it up.
struct Layout {
    first: u8,
    wide: usize,
    syms: Vec<u32>,
    group: usize,
    is_caps: bool,
}

fn unicode(sym: u32) -> Option<char> {
    let told: u32 = unsafe { gdk::ffi::gdk_keyval_to_unicode(sym) };
    char::from_u32(told).filter(|one| *one != '\0')
}

impl Layout {
    fn read(desk: &Desk) -> Result<Self, Failed> {
        let (first, last) = (desk.x.setup().min_keycode, desk.x.setup().max_keycode);
        let map = desk.x.get_keyboard_mapping(first, last - first + 1)?.reply()?;
        let state = u16::from(desk.x.query_pointer(desk.root)?.reply()?.mask);
        Ok(Self { first, wide: map.keysyms_per_keycode.into(), syms: map.keysyms, group: usize::from(state >> 13 & 3), is_caps: state & u16::from(ModMask::LOCK) != 0 })
    }

    fn at(&self, code: u8, column: usize) -> u32 {
        let row = usize::from(code - self.first) * self.wide;
        if column < self.wide { self.syms.get(row + column).copied().unwrap_or(0) } else { 0 }
    }

    fn codes(&self) -> impl Iterator<Item = u8> + '_ {
        (0..self.syms.len() / self.wide.max(1)).filter_map(|row| u8::try_from(row).ok()?.checked_add(self.first))
    }

    fn named(&self, sym: u32) -> Option<u8> {
        self.codes().find(|code| (0..self.wide).any(|column| self.at(*code, column) == sym))
    }

    /// The places of a key's letters: the first two of the layout in use, then those with AltGr.
    fn columns(&self) -> [(usize, bool, bool); 4] {
        let first = self.group * 2;
        [(first, false, false), (first + 1, true, false), (4, false, true), (5, true, true)]
    }

    fn letter(&self, letter: char) -> Option<Press> {
        let held = |sym: u32| self.named(sym);
        // Tab, Return and their like are keys of their own, and are pressed only when they are asked for.
        if letter.is_control() {
            return None;
        }
        for (column, is_shift, is_level3) in self.columns() {
            let found = self.codes().find(|code| Some(self.at(*code, column)).filter(|sym| !PAD.contains(sym)).and_then(unicode) == Some(letter));
            let Some(code) = found else { continue };
            // Caps Lock turns letters over, and nothing else.
            let is_turned = self.is_caps && !is_level3 && letter.is_alphabetic();
            let mut with = Vec::new();
            let mut mask = 0;
            if is_level3 {
                with.push(held(LEVEL3)?);
                mask |= u16::from(ModMask::M5);
            }
            if is_shift != is_turned {
                with.push(held(SHIFT)?);
                mask |= u16::from(ModMask::SHIFT);
            }
            return Some(Press { code, held: with, mask });
        }
        None
    }
}

/// The keys of a text, or why this keyboard cannot type it.
fn typed(layout: &Layout, words: &str) -> Result<Vec<Press>, String> {
    words
        .chars()
        .map(|letter| {
            layout.letter(letter).ok_or_else(|| {
                format!("The keyboard of this computer has no key for \"{letter}\", so nothing was typed. Try computer.set with the field's element, or words without it.")
            })
        })
        .collect()
}

fn sym_of(key: &str) -> Option<u32> {
    let named = match key {
        "return" => RETURN,
        "tab" => TAB,
        "escape" => 0xff1b,
        "space" => 0x20,
        // On a Mac's keyboard this key removes what is before the cursor.
        "delete" => 0xff08,
        "up" => 0xff52,
        "down" => 0xff54,
        "left" => 0xff51,
        "right" => 0xff53,
        "home" => 0xff50,
        "end" => 0xff57,
        "pageup" => 0xff55,
        "pagedown" => 0xff56,
        _ => {
            if let Some(number) = key.strip_prefix('f').and_then(|rest| rest.parse::<u32>().ok()) {
                return (1..=12).contains(&number).then_some(0xffbd + number);
            }
            let mut letters = key.chars();
            return letters.next().filter(|one| letters.next().is_none() && one.is_ascii_graphic()).map(u32::from);
        }
    };
    Some(named)
}

const DESKTOPS: &str = "Those keys belong to the desktop or to the computer itself, not to a window, so nothing was sent.";
const NO_COMMAND: &str = "This is a Linux computer, where shortcuts are held with control and the command key belongs to the desktop, so nothing was sent. Try the same with control.";

fn held_with(layout: &Layout, keys: &[String]) -> Result<Press, String> {
    let unknown = || "Tend does not know those keys, so nothing was sent.".to_owned();
    let (key, held) = keys.split_last().ok_or_else(unknown)?;
    let mut mask = ModMask::from(0u16);
    let mut with = Vec::new();
    for one in held {
        let (sym, bit) = match one.as_str() {
            "ctrl" => (0xffe3, ModMask::CONTROL),
            "option" | "alt" => (0xffe9, ModMask::M1),
            "shift" => (SHIFT, ModMask::SHIFT),
            "cmd" | "super" => return Err(NO_COMMAND.to_owned()),
            _ => return Err(unknown()),
        };
        with.push(layout.named(sym).ok_or_else(unknown)?);
        mask |= bit;
    }
    let sym = sym_of(key).ok_or_else(unknown)?;
    let is_servers = u16::from(mask) & u16::from(ModMask::CONTROL | ModMask::M1) == u16::from(ModMask::CONTROL | ModMask::M1) && (key.len() > 1 && key.starts_with('f') || key == "delete");
    // A letter goes by the layout in use. Another key is where its own name is.
    let code = match key.chars().next().filter(|_| key.len() == 1).and_then(|letter| layout.letter(letter)) {
        Some(press) if held.is_empty() => return Ok(press),
        Some(press) => press.code,
        None => layout.named(sym).ok_or_else(unknown)?,
    };
    if is_servers { Err(DESKTOPS.to_owned()) } else { Ok(Press { code, held: with, mask: mask.into() }) }
}

/// The keyboard every person's own keys arrive through.
const CORE_KEYBOARD: DeviceId = 3;

/// Whether the desktop or another program takes that key before the window sees it. The X server refuses the same shortcut to a second program.
/// It keeps those asked for in the old way and in the new way apart, and a desktop may ask on the window or its frame, so each is tried.
fn is_taken(desk: &Desk, window: Window, press: &Press) -> Result<bool, Failed> {
    let each: Vec<(Window, u8, u16)> = desk.around(window)?.into_iter().map(|on| (on, press.code, press.mask)).collect();
    let core = each.iter().map(|(on, code, mask)| desk.x.grab_key(false, *on, (*mask).into(), *code, GrabMode::ASYNC, GrabMode::ASYNC)).collect::<Result<Vec<_>, _>>()?;
    let new = each
        .iter()
        .map(|(on, code, mask)| {
            let (mode, paired) = (GrabMode22::ASYNC, GrabMode::ASYNC);
            desk.x.xinput_xi_passive_grab_device(x11rb::CURRENT_TIME, *on, x11rb::NONE, (*code).into(), CORE_KEYBOARD, GrabType::KEYCODE, mode, paired, GrabOwner::NO_OWNER, &[], &[u32::from(*mask)])
        })
        .collect::<Result<Vec<_>, _>>()?;
    let mut is_any = false;
    for asked in core {
        match asked.check() {
            Ok(()) => {}
            Err(ReplyError::X11Error(error)) if error.error_kind == ErrorKind::Access => is_any = true,
            Err(error) => return Err(error.into()),
        }
    }
    for asked in new {
        is_any |= !asked.reply()?.modifiers.is_empty();
    }
    for (on, code, mask) in &each {
        desk.x.ungrab_key(*code, *on, (*mask).into())?.ignore_error();
        desk.x.xinput_xi_passive_ungrab_device(*on, (*code).into(), CORE_KEYBOARD, GrabType::KEYCODE, &[u32::from(*mask)])?.ignore_error();
    }
    Ok(is_any)
}

fn layout(desk: &Desk) -> Result<Layout, String> {
    Layout::read(desk).map_err(|error| format!("Tend could not read the keyboard of this computer, so nothing was sent: {error}"))
}

/// The keys of a text on this keyboard as it is now, or why it cannot type that.
pub fn text(desk: &Desk, words: &str) -> Result<Vec<Press>, String> {
    typed(&layout(desk)?, words)
}

pub fn chord(desk: &Desk, keys: &[String]) -> Result<Press, String> {
    held_with(&layout(desk)?, keys)
}

/// Why keys that were proven were not made after all.
#[derive(Clone, Debug, PartialEq)]
enum Stopped {
    Unproven(Unproven),
    /// The person holds a key such as Shift, which would change what is sent.
    Held,
    /// Another program keeps every key for itself, as a password dialog does.
    Kept,
    /// The desktop or another program takes one of these keys wherever they are pressed.
    Taken,
    /// The person pressed Stop, or a key of their own.
    ByPerson,
}

/// Makes the keys while the X server serves nobody else, so that what is read of the window here still holds as they are made.
/// Nothing else makes a key. The person's own keys wait in the server for those milliseconds and then go where they always do.
fn press<Thing>(desk: &Desk, cursor: &Cursor<Thing>, one: &Press) -> Result<Result<(), Stopped>, Failed> {
    desk.x.grab_server()?;
    let held = || -> Result<Result<(), Stopped>, Failed> {
        if crate::pointer::is_stopped() {
            return Ok(Err(Stopped::ByPerson));
        }
        if let Err(why) = stands(desk, cursor.window, cursor.pid) {
            return Ok(Err(Stopped::Unproven(why)));
        }
        let state = u16::from(desk.x.query_pointer(desk.root)?.reply()?.mask);
        if state & u16::from(ModMask::SHIFT | ModMask::CONTROL | ModMask::M1 | ModMask::M4 | ModMask::M5) != 0 {
            return Ok(Err(Stopped::Held));
        }
        if desk.is_keyboard_held()? {
            return Ok(Err(Stopped::Kept));
        }
        if is_taken(desk, cursor.window, one)? {
            return Ok(Err(Stopped::Taken));
        }
        for code in &one.held {
            key(desk, *code, KEY_PRESS_EVENT)?;
        }
        key(desk, one.code, KEY_PRESS_EVENT)?;
        key(desk, one.code, KEY_RELEASE_EVENT)?;
        for code in one.held.iter().rev() {
            key(desk, *code, KEY_RELEASE_EVENT)?;
        }
        Ok(Ok(()))
    };
    let done = held();
    desk.x.ungrab_server()?;
    // The server has worked through the keys once it answers this.
    desk.x.get_input_focus()?.reply()?;
    done
}

fn key(desk: &Desk, code: u8, kind: u8) -> Result<(), Failed> {
    desk.x.xtest_fake_input(kind, code, x11rb::CURRENT_TIME, desk.root, 0, 0, 0)?;
    Ok(())
}

/// How many letters of a text came, and why it ended there. None of a key that was refused.
pub struct Ended {
    pub made: usize,
    pub why: String,
}

/// Where keys are to go.
pub struct Aim<'a, Thing> {
    pub window: Window,
    pub pid: u32,
    /// The field they are for. None for whatever has the cursor, as long as that is known.
    pub named: Option<&'a Thing>,
}

/// Presses one key or shortcut.
pub fn send<Thing: PartialEq>(desk: &Desk, says: &impl Says<Thing = Thing>, aim: &Aim<Thing>, one: &Press) -> Result<(), String> {
    let done = Cursor::proven(desk, says, aim.window, aim.pid, aim.named).map_err(|why| words(why.into())).and_then(|cursor| pressed(desk, &cursor, one));
    done.map_err(|why| format!("Nothing was sent. {why}"))
}

/// Types a text into one field. Each letter is seen in that field before the proof for the next one begins, so a form that
/// moves on by itself after a letter is caught.
pub fn types<Thing: PartialEq>(desk: &Desk, says: &impl Says<Thing = Thing>, aim: &Aim<Thing>, presses: &[Press]) -> Result<(), Ended> {
    let until = Instant::now() + HEARD;
    for (made, one) in presses.iter().enumerate() {
        let ends = |made: usize, why: String| Ended { made, why: so_far(made, presses.len(), &why) };
        if Instant::now() > until {
            return Err(ends(made, TOO_SLOW.to_owned()));
        }
        let cursor = Cursor::proven(desk, says, aim.window, aim.pid, aim.named).map_err(|why| ends(made, words(why.into())))?;
        let Some(was) = says.holds(&cursor.thing) else { return Err(ends(made, UNSEEN.to_owned())) };
        pressed(desk, &cursor, one).map_err(|why| ends(made, why))?;
        let late = Instant::now() + ARRIVES;
        while says.holds(&cursor.thing).is_none_or(|now| now == was) {
            if Instant::now() > late {
                return Err(ends(made + 1, NOT_SEEN.to_owned()));
            }
            sleep(Duration::from_millis(1));
        }
    }
    Ok(())
}

/// Makes one key at once, since a proof does not keep. Or says why not.
fn pressed<Thing>(desk: &Desk, cursor: &Cursor<Thing>, one: &Press) -> Result<(), String> {
    match press(desk, cursor, one) {
        Ok(done) => done.map_err(words),
        Err(error) => Err(format!("The X server did not answer, so one more key may have been made. Look before you go on. It said: {error}")),
    }
}

impl From<Unproven> for Stopped {
    fn from(why: Unproven) -> Self {
        Self::Unproven(why)
    }
}

const UNSEEN: &str = "That field does not say what it holds, so nobody could tell whether letters arrive in it. Tell the person what is to be typed there.";
const TOO_SLOW: &str = "This app takes long to show each letter. Look, then type the rest with another call.";
const NOT_SEEN: &str = "The field did not show the last of them. Look before you type the rest.";

fn so_far(made: usize, all: usize, why: &str) -> String {
    if made == 0 { format!("Nothing was sent. {why}") } else { format!("The first {made} of {all} characters were sent. {why}") }
}

/// Each says what helps instead.
fn words(why: Stopped) -> String {
    let words = match why {
        Stopped::Unproven(Unproven::Elsewhere(called)) => {
            return format!(
                "The cursor is in {called}, and these keys are for another field: the one you named, or the one your last text or value went into. If they are for {called}, give computer.key its element. For any other field, click it first with computer.click."
            );
        }
        Stopped::Unproven(Unproven::Changed) => "That window is another program's now. List the windows again with computer.windows.",
        Stopped::Unproven(Unproven::NotInFront) => "That window is not in front with the keyboard in it, or a menu or a dialog of its app is open and gets the keys first. Look at what is open with computer.windows, then click where the keys are to go with computer.click.",
        Stopped::Unproven(Unproven::OutOfSight) => "Nothing of that window is on the screen. Click in it with computer.click, which brings it to the front, then look again.",
        Stopped::Unproven(Unproven::Unsaid) => "This app does not say what has its cursor, so nobody could tell where keys go. Click the field with computer.click, then try again. If it stays so, tell the person what is left to do.",
        Stopped::Unproven(Unproven::Moving) => "The app was still moving its cursor. Click the field with computer.click, then try again.",
        Stopped::Unproven(Unproven::Password) => "The cursor is in a password field, and only the person fills those in, even when the password is on the screen or they gave it to you. Ask them to do it. For another field, click it first with computer.click.",
        Stopped::Unproven(Unproven::Terminal) => "The cursor is in a terminal, which does not say when it asks for a password, so Tend types nothing there. Tell the person what is to be typed.",
        Stopped::Held => "The person is holding a key such as Shift or Control, which would change what is typed. Try once more in a moment.",
        Stopped::Kept => "Another program keeps the whole keyboard for itself now, as a password dialog or an open menu does. Look again, then try once more.",
        Stopped::Taken => DESKTOPS,
        Stopped::ByPerson => "The person pressed Stop or a key of their own, so the computer is theirs again.",
    };
    words.to_owned()
}

#[cfg(test)]
mod tests {
    use std::cell::{Cell, RefCell};

    use super::*;

    const WINDOW: Window = 7;
    const PID: u32 = 70;

    /// A thing in the app's window.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Thing {
        Named,
        Other,
        Secret,
    }

    /// What the app says of its cursor.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Told {
        Nothing,
        /// The named field at first, which is old, and then another one.
        Late,
        Secret,
        Other,
        Named,
    }

    #[derive(Clone, Copy, Debug, PartialEq)]
    struct Case {
        owner: Option<u32>,
        is_front: bool,
        is_in_sight: bool,
        told: Told,
        is_kind_known: bool,
    }

    /// Both ports, and in which order they were asked.
    struct Fake {
        case: Case,
        has_waited: Cell<bool>,
        asked: RefCell<Vec<&'static str>>,
        /// The window loses the keyboard once the app was asked.
        loses: bool,
    }

    fn fake(case: Case) -> Fake {
        Fake { case, has_waited: Cell::new(false), asked: RefCell::new(Vec::new()), loses: false }
    }

    impl Screen for Fake {
        fn owner(&self, window: Window) -> Option<u32> {
            self.case.owner.filter(|_| window == WINDOW)
        }
        fn has_keyboard(&self, _: Window) -> bool {
            let was_asked = self.asked.borrow().contains(&"app");
            self.asked.borrow_mut().push("screen");
            self.case.is_front && !(self.loses && was_asked)
        }
        fn is_in_sight(&self, _: Window) -> bool {
            self.case.is_in_sight
        }
        fn waits(&self) {
            self.asked.borrow_mut().push("waits");
            self.has_waited.set(true);
        }
    }

    impl Says for Fake {
        type Thing = Thing;
        fn cursor(&self) -> Option<Thing> {
            self.asked.borrow_mut().push("app");
            match self.case.told {
                Told::Nothing => None,
                Told::Late if self.has_waited.get() => Some(Thing::Other),
                Told::Late | Told::Named => Some(Thing::Named),
                Told::Secret => Some(Thing::Secret),
                Told::Other => Some(Thing::Other),
            }
        }
        fn kind(&self, thing: &Thing) -> Option<Kind> {
            self.case.is_kind_known.then_some(if *thing == Thing::Secret { Kind::Password } else { Kind::Other })
        }
        fn called(&self, thing: &Thing) -> String {
            format!("{thing:?}")
        }
        fn holds(&self, _: &Thing) -> Option<(i32, i32)> {
            None
        }
    }

    fn every_case() -> Vec<Case> {
        let mut all = Vec::new();
        for owner in [None, Some(PID), Some(PID + 1)] {
            for is_front in [false, true] {
                for is_in_sight in [false, true] {
                    for told in [Told::Nothing, Told::Late, Told::Secret, Told::Other, Told::Named] {
                        for is_kind_known in [false, true] {
                            all.push(Case { owner, is_front, is_in_sight, told, is_kind_known });
                        }
                    }
                }
            }
        }
        all
    }

    const PROOF: Case = Case { owner: Some(PID), is_front: true, is_in_sight: true, told: Told::Named, is_kind_known: true };

    fn proven(named: Option<&Thing>) -> Vec<Case> {
        every_case().into_iter().filter(|case| { let both = fake(*case); Cursor::proven(&both, &both, WINDOW, PID, named).is_ok() }).collect()
    }

    #[test]
    fn a_named_field_gets_keys_in_one_case_of_all() {
        assert_eq!(every_case().len(), 120);
        assert_eq!(proven(Some(&Thing::Named)), [PROOF]);
    }

    #[test]
    fn without_a_name_keys_go_to_whatever_is_known_to_have_the_cursor_and_is_no_password_field() {
        assert_eq!(proven(None), [Told::Other, Told::Named].map(|told| Case { told, ..PROOF }));
    }

    #[test]
    fn the_app_is_asked_twice_with_time_between_and_the_screen_before_and_after() {
        let both = fake(PROOF);
        assert!(Cursor::proven(&both, &both, WINDOW, PID, None).is_ok());
        assert_eq!(*both.asked.borrow(), ["screen", "app", "waits", "app", "screen"]);
        let both = Fake { loses: true, ..fake(PROOF) };
        assert_eq!(Cursor::proven(&both, &both, WINDOW, PID, None), Err(Unproven::NotInFront));
    }

    #[test]
    fn keys_for_a_field_the_cursor_is_not_in_are_refused_with_where_it_is() {
        let both = fake(Case { told: Told::Other, ..PROOF });
        let why = Unproven::Elsewhere("Other".to_owned());
        assert_eq!(Cursor::proven(&both, &both, WINDOW, PID, Some(&Thing::Named)), Err(why.clone()));
        let said = words(why.into());
        assert!(said.starts_with("The cursor is in Other,") && said.contains("computer.click"), "{said}");
    }

    #[test]
    fn says_how_much_of_a_text_came() {
        assert_eq!(so_far(0, 8, "Look."), "Nothing was sent. Look.");
        assert_eq!(so_far(3, 8, "Look."), "The first 3 of 8 characters were sent. Look.");
    }

    /// A German keyboard: q has @ behind AltGr, and 1 stands on the number pad as well.
    fn german(is_caps: bool) -> Layout {
        let row = |syms: [u32; 6]| syms;
        let syms = [
            row([0xffb1, 0, 0, 0, 0, 0]),
            row([0x71, 0x51, 0x71, 0x51, 0x40, 0]),
            row([0x31, 0x21, 0x31, 0x21, 0xb9, 0]),
            row([0xe4, 0xc4, 0xe4, 0xc4, 0, 0]),
            row([0xffe1, 0, 0, 0, 0, 0]),
            row([0xfe03, 0, 0, 0, 0, 0]),
            row([0xff0d, 0, 0, 0, 0, 0]),
        ];
        Layout { first: 8, wide: 6, syms: syms.concat(), group: 0, is_caps }
    }

    fn pressed(layout: &Layout, letter: char) -> Option<(u8, Vec<u8>)> {
        layout.letter(letter).map(|press| (press.code, press.held))
    }

    #[test]
    fn types_a_letter_where_the_persons_own_keyboard_has_it() {
        let layout = german(false);
        assert_eq!(pressed(&layout, 'q'), Some((9, vec![])));
        assert_eq!(pressed(&layout, 'Q'), Some((9, vec![12])));
        assert_eq!(pressed(&layout, '@'), Some((9, vec![13])));
        assert_eq!(pressed(&layout, 'Ä'), Some((11, vec![12])));
        assert_eq!(pressed(&layout, '1'), Some((10, vec![])));
        assert_eq!(pressed(&layout, '\n'), None);
        assert_eq!(pressed(&layout, '\t'), None);
    }

    #[test]
    fn caps_lock_turns_letters_over_and_nothing_else() {
        let layout = german(true);
        assert_eq!(pressed(&layout, 'q'), Some((9, vec![12])));
        assert_eq!(pressed(&layout, 'Q'), Some((9, vec![])));
        assert_eq!(pressed(&layout, '!'), Some((10, vec![12])));
    }

    #[test]
    fn a_letter_the_keyboard_lacks_stops_the_whole_text() {
        assert!(typed(&german(false), "q水").is_err_and(|why| why.contains("水") && why.contains("nothing was typed")));
    }

    #[test]
    fn names_the_keys_the_toolkit_sends() {
        assert_eq!(sym_of("s"), Some(0x73));
        assert_eq!(sym_of("f4"), Some(0xffc1));
        assert_eq!(sym_of("f13"), None);
        assert_eq!(sym_of("nothing"), None);
    }
}
