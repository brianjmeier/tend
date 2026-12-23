//! Types into one window and no other, from behind the person's own.
//!
//! The X server is held for a few milliseconds, in which no other program can take the keyboard. In that
//! time the window's owner is read, the window is lent the keyboard, the keys are sent, and the keyboard goes
//! back. What the person types meanwhile is kept and handed to the window they were in.

use std::thread::sleep;
use std::time::{Duration, Instant};

use gtk::gdk;
use x11rb::connection::Connection;
use x11rb::errors::ReplyError;
use x11rb::protocol::xinput::{ConnectionExt as _, Device, DeviceClassData, DeviceId, DeviceType, GrabMode22, GrabOwner, GrabType, XIEventMask};
use x11rb::protocol::xproto::{BUTTON_RELEASE_EVENT, ConnectionExt as _, GrabMode, GrabStatus, InputFocus, KEY_PRESS_EVENT, KEY_RELEASE_EVENT, ModMask, Window};
use x11rb::protocol::xtest::ConnectionExt as _;
use x11rb::protocol::{ErrorKind, Event};

use crate::windows::{Desk, Failed};

const AT_ONCE: usize = 64;
const WAITS: Duration = Duration::from_secs(1);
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
fn text(layout: &Layout, words: &str) -> Result<Vec<Press>, String> {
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

fn chord(layout: &Layout, keys: &[String]) -> Result<Press, String> {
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
const CORE_POINTER: DeviceId = 2;

/// Whether the desktop or another program takes any of these before the window sees it. The X server refuses the same shortcut to a second program.
/// It keeps those asked for in the old way and in the new way apart, and a desktop may ask on the window or its frame, so each is tried.
fn are_taken(desk: &Desk, window: Window, presses: &[Press]) -> Result<bool, Failed> {
    let mut each: Vec<(Window, u8, u16)> = Vec::new();
    for on in desk.around(window)? {
        each.extend(presses.iter().map(|press| (on, press.code, press.mask)));
    }
    each.sort_unstable();
    each.dedup();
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

pub enum What<'a> {
    Text(&'a str),
    Chord(&'a [String]),
}

/// The keys, as this keyboard has them now.
pub fn read(desk: &Desk, what: &What) -> Result<Vec<Press>, String> {
    let layout = Layout::read(desk).map_err(|error| format!("Tend could not read the keyboard of this computer, so nothing was sent: {error}"))?;
    match what {
        What::Text(words) => text(&layout, words),
        What::Chord(keys) => chord(&layout, keys).map(|press| vec![press]),
    }
}

/// What stopped a turn at the keyboard before anything was sent in it.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Stopped {
    /// The person holds a key such as Shift, which would change what is sent.
    Held,
    /// Another program keeps every key for itself, as a password dialog does.
    Kept,
    /// The window is not the app's any more, or takes no keys now.
    Gone,
    /// The desktop or another program takes one of these keys wherever they are typed.
    Taken,
}

fn words(why: Stopped, sent: usize) -> String {
    let what = match why {
        Stopped::Taken if sent == 0 => return DESKTOPS.to_owned(),
        Stopped::Taken => "One of those keys belongs to the desktop, not to a window",
        Stopped::Held => "The person is holding a key such as Shift or Control, which would change what is typed",
        Stopped::Kept => "Another program keeps the whole keyboard for itself now, as a password dialog or an open menu does",
        Stopped::Gone => "That window takes no keys now. It may be minimized, on another workspace or closed",
    };
    match sent {
        0 => format!("{what}, so nothing was sent. Look again, then try once more."),
        _ => format!("{what}, so only the first {sent} keys were sent. Look before you send the rest."),
    }
}

/// Sends the keys to that window as long as it is that process's. Says why not, and how much was sent before.
pub fn send(desk: &Desk, window: Window, pid: u32, presses: &[Press]) -> Result<(), String> {
    let until = Instant::now() + WAITS;
    let mut sent = 0;
    for some in presses.chunks(AT_ONCE) {
        loop {
            match turn(desk, window, pid, some) {
                Ok(Ok(())) => break,
                Ok(Err(why @ (Stopped::Gone | Stopped::Taken))) => return Err(words(why, sent)),
                Ok(Err(why)) if Instant::now() > until => return Err(words(why, sent)),
                Ok(Err(_)) => sleep(Duration::from_millis(10)),
                Err(error) => return Err(format!("The X server did not answer, so the keys may or may not have been sent. Look before you send them again. It said: {error}")),
            }
        }
        sent += some.len();
    }
    Ok(())
}

/// One turn at the keyboard, in which the X server serves nobody else.
fn turn(desk: &Desk, window: Window, pid: u32, presses: &[Press]) -> Result<Result<(), Stopped>, Failed> {
    let hands = crate::hand::keyboards(&desk.x)?;
    desk.x.grab_server()?;
    let done = held(desk, window, pid, presses, &hands);
    desk.x.ungrab_server()?;
    desk.x.get_input_focus()?.reply()?;
    done
}

fn held(desk: &Desk, window: Window, pid: u32, presses: &[Press], hands: &[DeviceId]) -> Result<Result<(), Stopped>, Failed> {
    if !desk.is_shown(window) || desk.owner(window).ok() != Some(pid) {
        return Ok(Err(Stopped::Gone));
    }
    let state = u16::from(desk.x.query_pointer(desk.root)?.reply()?.mask);
    let changing = ModMask::SHIFT | ModMask::CONTROL | ModMask::M1 | ModMask::M4 | ModMask::M5;
    if state & u16::from(changing) != 0 {
        return Ok(Err(Stopped::Held));
    }
    // From here on a key of the person's would go astray, even while Tend only asks who has the keyboard.
    let kept: Vec<DeviceId> = hands.iter().copied().filter(|hand| keeps(desk, *hand).unwrap_or(false)).collect();
    let done = lent(desk, window, presses);
    gives_back(desk, &kept)?;
    done
}

fn lent(desk: &Desk, window: Window, presses: &[Press]) -> Result<Result<(), Stopped>, Failed> {
    let asked = desk.x.grab_keyboard(false, desk.root, x11rb::CURRENT_TIME, GrabMode::ASYNC, GrabMode::ASYNC)?.reply()?;
    if asked.status != GrabStatus::SUCCESS {
        return Ok(Err(Stopped::Kept));
    }
    desk.x.ungrab_keyboard(x11rb::CURRENT_TIME)?;
    if are_taken(desk, window, presses)? {
        return Ok(Err(Stopped::Taken));
    }
    let was = desk.x.get_input_focus()?.reply()?;
    let is_lent = desk.x.set_input_focus(InputFocus::PARENT, window, x11rb::CURRENT_TIME)?.check().is_ok() && desk.x.get_input_focus()?.reply()?.focus == window;
    if is_lent {
        for press in presses {
            for code in &press.held {
                key(desk, *code, true)?;
            }
            key(desk, press.code, true)?;
            key(desk, press.code, false)?;
            for code in press.held.iter().rev() {
                key(desk, *code, false)?;
            }
        }
        // The server has worked through the keys once it answers this.
        desk.x.get_input_focus()?.reply()?;
    }
    desk.x.set_input_focus(was.revert_to, was.focus, x11rb::CURRENT_TIME)?.ignore_error();
    Ok(if is_lent { Ok(()) } else { Err(Stopped::Gone) })
}

fn key(desk: &Desk, code: u8, is_down: bool) -> Result<(), Failed> {
    let kind = if is_down { KEY_PRESS_EVENT } else { KEY_RELEASE_EVENT };
    desk.x.xtest_fake_input(kind, code, x11rb::CURRENT_TIME, desk.root, 0, 0, 0)?;
    Ok(())
}

/// Lets go of each mouse button that a program holds, and says how many those were. The server keeps the buttons of each
/// device apart, so one that the person's own mouse holds stays down.
pub fn lets_go(desk: &Desk) -> Result<usize, Failed> {
    let listed = desk.x.xinput_xi_query_device(CORE_POINTER)?.reply()?;
    let own = listed.infos.first().map(|one| one.name.clone()).unwrap_or_default();
    let posted = [own.strip_suffix(b" pointer").unwrap_or(&own), b" XTEST pointer"].concat();
    let all = desk.x.xinput_xi_query_device(Device::ALL)?.reply()?;
    let held = all.infos.iter().filter(|one| one.type_ == DeviceType::SLAVE_POINTER && one.name == posted).flat_map(|one| &one.classes).find_map(|class| match &class.data {
        DeviceClassData::Button(button) => button.state.first().copied(),
        _ => None,
    });
    let down: Vec<u8> = [1u8, 3].into_iter().filter(|button| held.unwrap_or(0) & (1 << button) != 0).collect();
    for button in &down {
        desk.x.xtest_fake_input(BUTTON_RELEASE_EVENT, *button, x11rb::CURRENT_TIME, desk.root, 0, 0, 0)?.check()?;
    }
    Ok(down.len())
}

/// Keeps what the person types on that keyboard, for the few milliseconds the window has the keyboard.
fn keeps(desk: &Desk, hand: DeviceId) -> Result<bool, Failed> {
    let mask = [u32::from(XIEventMask::KEY_PRESS)];
    let asked = desk.x.xinput_xi_grab_device(desk.root, x11rb::CURRENT_TIME, x11rb::NONE, hand, GrabMode::ASYNC, GrabMode::ASYNC, GrabOwner::NO_OWNER, &mask)?;
    Ok(asked.reply()?.status == GrabStatus::SUCCESS)
}

fn gives_back(desk: &Desk, kept: &[DeviceId]) -> Result<(), Failed> {
    for hand in kept {
        desk.x.xinput_xi_ungrab_device(x11rb::CURRENT_TIME, *hand)?;
    }
    desk.x.get_input_focus()?.reply()?;
    while let Some(event) = desk.x.poll_for_event()? {
        if let Event::XinputKeyPress(pressed) = event
            && let Ok(code) = u8::try_from(pressed.detail)
        {
            key(desk, code, true)?;
            key(desk, code, false)?;
        }
    }
    desk.x.get_input_focus()?.reply()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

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
        assert!(text(&german(false), "q水").is_err_and(|why| why.contains("水") && why.contains("nothing was typed")));
    }

    #[test]
    fn names_the_keys_the_toolkit_sends() {
        assert_eq!(sym_of("s"), Some(0x73));
        assert_eq!(sym_of("f4"), Some(0xffc1));
        assert_eq!(sym_of("f13"), None);
        assert_eq!(sym_of("nothing"), None);
    }

    #[test]
    fn says_how_much_was_sent() {
        assert!(words(Stopped::Kept, 0).contains("nothing was sent"));
        assert!(words(Stopped::Held, 64).contains("only the first 64 keys"));
    }
}
