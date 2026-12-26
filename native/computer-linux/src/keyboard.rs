//! Gives the person's keyboard straight back to them when what a Tendy did from behind opens a window that takes it.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use x11rb::connection::Connection;
use x11rb::protocol::Event;
use x11rb::protocol::res::{ClientIdMask, ClientIdSpec, ConnectionExt as _};
use x11rb::protocol::xinput::{ConnectionExt as _, Device, EventMask as XiMask, XIEventMask};
use x11rb::protocol::xproto::{Atom, AtomEnum, ChangeWindowAttributesAux, ClientMessageEvent, ConnectionExt as _, EventMask, InputFocus, MapState, NotifyMode, Window};
use x11rb::rust_connection::RustConnection;

use crate::hand;
use crate::windows::Failed;

/// An app can open its window a while after it was asked to.
const LATE: Duration = Duration::from_secs(2);
/// A Tendy waits no longer than this for any act.
const LONGEST: Duration = Duration::from_secs(20);
/// A window that takes it back each time gets it in the end.
const MOST: u32 = 20;
/// So soon after the person's mouse moved, the keyboard may have followed it.
const FOLLOWS: Duration = Duration::from_millis(300);

/// What the X server says of the keyboard, and does with it.
trait Seat {
    /// The very window that has it, which can lie inside the one the window manager looks after. None for no window at all.
    fn focus(&self) -> Option<Window>;
    fn owner(&self, window: Window) -> Option<u32>;
    fn is_there(&self, window: Window) -> bool;
    /// Sets it to that window at once.
    fn gives(&self, to: Window);
    /// Which window the window manager takes for the one in front.
    fn named(&self) -> Option<Window>;
    /// Tells the window manager that the person's window is that again.
    fn tells(&self, front: Window);
    fn hears_of(&self, window: Window);
    /// Whether the pointer is in that window, and it is one of these or in one of them.
    fn is_pointed_at(&self, window: Window, there: &[Window]) -> bool;
}

/// Whose keyboard it is while a Tendy does something from behind.
#[derive(Clone, Debug)]
pub struct Persons {
    /// The very window that had it, and the app's window around that.
    pub focus: Window,
    pub front: Window,
    pub pid: u32,
}

#[derive(Debug)]
struct Kept {
    persons: Persons,
    /// The app the Tendy does something in, or None for one that is only opened.
    target: Option<u32>,
    manager: Option<u32>,
    /// Every window of the person's app that has had it since.
    own: Vec<Window>,
    /// The windows that were open before.
    there: Vec<Window>,
    /// The person pressed a button, a pen or a finger, or a key that changes windows, so where the keyboard goes from then on is their own doing.
    is_by_hand: bool,
    /// When their mouse moved last.
    moved: Option<Instant>,
    given: u32,
    /// How often the window manager was told alone, as nothing took the keyboard.
    told: u32,
    until: Instant,
}

impl Kept {
    /// The person's window lost it just now.
    fn loses(&mut self, seat: &impl Seat, now: Instant) {
        if self.is_by_hand || now > self.until {
            return;
        }
        let to = seat.focus();
        let whose = to.and_then(|one| seat.owner(one));
        if let Some(to) = to.filter(|_| whose == Some(self.persons.pid)) {
            // An app may move it between windows of its own.
            if !self.own.contains(&to) {
                self.own.push(to);
                seat.hears_of(to);
            }
            self.persons.focus = to;
            return;
        }
        // On some desktops the keyboard follows the pointer. A new window can open under one that lies still, or that is just moved.
        let is_followed = self.moved.is_some_and(|at| now.saturating_duration_since(at) < FOLLOWS);
        if is_followed && to.is_some_and(|to| seat.is_pointed_at(to, &self.there)) {
            self.is_by_hand = true;
            return;
        }
        if self.is_third(whose) || self.given >= MOST || !seat.is_there(self.persons.focus) {
            return;
        }
        self.given += 1;
        seat.gives(self.persons.focus);
        // The person types there again by now. Without this the desktop would go on to take the other window for the one in front.
        seat.tells(self.persons.front);
    }

    /// The window manager named a window as the one in front just now. It can do so while the keyboard stays with the person: the X server
    /// passes over a request older than the last change, and i3 gives the time of the last event it saw. The person's next shortcut to
    /// close a window would then go to the wrong one.
    fn names(&mut self, seat: &impl Seat, now: Instant) {
        if self.is_by_hand || now > self.until || self.told >= MOST {
            return;
        }
        let persons = Some(self.persons.pid);
        let whose = seat.named().and_then(|one| seat.owner(one));
        // Where the keyboard did move, giving it back tells of it as well.
        let is_kept = seat.focus().and_then(|one| seat.owner(one)) == persons;
        if whose.is_none() || whose == persons || self.is_third(whose) || !is_kept {
            return;
        }
        self.told += 1;
        seat.tells(self.persons.front);
    }

    /// Whether that is an app which nobody asked a Tendy for.
    fn is_third(&self, whose: Option<u32>) -> bool {
        self.target.zip(whose).is_some_and(|(target, whose)| whose != target && Some(whose) != self.manager)
    }

    /// The person's window that lost the keyboard. None once they moved it themselves, since it is where they want it then.
    fn lost(&self) -> Option<Window> {
        (self.given > 0 && !self.is_by_hand).then_some(self.persons.front)
    }
}

struct Server {
    x: RustConnection,
    root: Window,
    /// _NET_ACTIVE_WINDOW, where every window manager says which window is in front, and by which it is asked for another.
    active: Atom,
}

impl Seat for Server {
    fn focus(&self) -> Option<Window> {
        // 0 and 1 stand for no window and for any.
        self.x.get_input_focus().ok()?.reply().ok().map(|told| told.focus).filter(|one| *one > 1)
    }

    fn owner(&self, window: Window) -> Option<u32> {
        let asked = [ClientIdSpec { client: window, mask: ClientIdMask::LOCAL_CLIENT_PID }];
        self.x.res_query_client_ids(&asked).ok()?.reply().ok()?.ids.iter().find_map(|one| one.value.first().copied())
    }

    fn is_there(&self, window: Window) -> bool {
        self.x.get_window_attributes(window).ok().and_then(|asked| asked.reply().ok()).is_some_and(|told| told.map_state == MapState::VIEWABLE)
    }

    fn gives(&self, to: Window) {
        if let Ok(asked) = self.x.set_input_focus(InputFocus::PARENT, to, x11rb::CURRENT_TIME) {
            asked.ignore_error();
        }
        let _ = self.x.flush();
    }

    fn named(&self) -> Option<Window> {
        self.x.get_property(false, self.root, self.active, AtomEnum::WINDOW, 0, 1).ok()?.reply().ok()?.value32()?.next().filter(|one| *one != x11rb::NONE)
    }

    fn tells(&self, front: Window) {
        // As a pager would, since that is a person's own choice to every window manager.
        let told = ClientMessageEvent::new(32, front, self.active, [2, x11rb::CURRENT_TIME, 0, 0, 0]);
        if let Ok(sent) = self.x.send_event(false, self.root, EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY, told) {
            sent.ignore_error();
        }
        let _ = self.x.flush();
    }

    fn hears_of(&self, window: Window) {
        if let Ok(asked) = self.x.change_window_attributes(window, &ChangeWindowAttributesAux::new().event_mask(EventMask::FOCUS_CHANGE)) {
            asked.ignore_error();
        }
        let _ = self.x.flush();
    }

    fn is_pointed_at(&self, window: Window, there: &[Window]) -> bool {
        let around = |one: &Window| self.x.query_tree(*one).ok()?.reply().ok().map(|told| told.parent).filter(|one| *one != x11rb::NONE);
        let read = || {
            let window = std::iter::successors(Some(window), around).find(|one| there.contains(one))?;
            let (at, size) = (self.x.query_pointer(window).ok()?.reply().ok()?, self.x.get_geometry(window).ok()?.reply().ok()?);
            Some(at.same_screen && (0..i32::from(size.width)).contains(&at.win_x.into()) && (0..i32::from(size.height)).contains(&at.win_y.into()))
        };
        read().unwrap_or(false)
    }
}

pub struct Keyboard {
    seat: Arc<Server>,
    kept: Arc<Mutex<Option<Kept>>>,
}

fn hold(kept: &Mutex<Option<Kept>>) -> MutexGuard<'_, Option<Kept>> {
    kept.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Keyboard {
    /// Listens on a connection of its own, where a press of the person's always comes before what it moved.
    pub fn open() -> Result<Self, Failed> {
        let (x, root) = hand::tells_hands()?;
        let raw = XIEventMask::RAW_KEY_PRESS | XIEventMask::RAW_BUTTON_PRESS | XIEventMask::RAW_TOUCH_BEGIN | XIEventMask::RAW_MOTION;
        x.xinput_xi_select_events(root, &[XiMask { deviceid: Device::ALL_MASTER.into(), mask: vec![raw] }])?.check()?;
        x.change_window_attributes(root, &ChangeWindowAttributesAux::new().event_mask(EventMask::PROPERTY_CHANGE))?.check()?;
        let active = x.intern_atom(false, b"_NET_ACTIVE_WINDOW")?.reply()?.atom;
        let keyboard = Self { seat: Arc::new(Server { x, root, active }), kept: Arc::default() };
        let (seat, kept) = (Arc::clone(&keyboard.seat), Arc::clone(&keyboard.kept));
        std::thread::spawn(move || watch(&seat, &kept));
        Ok(keyboard)
    }

    /// Right before something is done from behind.
    pub fn keeps(&self, persons: Persons, target: Option<u32>, manager: Option<u32>, there: Vec<Window>) {
        self.seat.hears_of(persons.focus);
        self.seat.hears_of(persons.front);
        let own = vec![persons.focus, persons.front];
        *hold(&self.kept) = Some(Kept { persons, target, manager, own, there, is_by_hand: false, moved: None, given: 0, told: 0, until: Instant::now() + LONGEST });
    }

    /// It was done. What it opens late still counts for a while. Gives the person's window when something took their keyboard.
    pub fn is_done(&self) -> Option<Window> {
        hold(&self.kept).as_mut().and_then(|kept| {
            kept.until = Instant::now() + LATE;
            kept.lost()
        })
    }

    /// From now on the keyboard goes where it is brought, as when a Tendy that has taken over brings its window to the front.
    pub fn lets_go(&self) {
        *hold(&self.kept) = None;
    }
}

/// The keys by which a person changes windows: those they hold for it, and those that type nothing and that a desktop can listen to.
fn switches(x: &RustConnection) -> Result<Vec<u8>, Failed> {
    let map = x.get_modifier_mapping()?.reply()?;
    let each = usize::from(map.keycodes_per_modifier());
    // Alt is the fourth of the eight, and the key with the logo the seventh.
    let held = [3, 6].iter().flat_map(|row| map.keycodes[row * each..(row + 1) * each].to_vec()).filter(|code| *code != 0);
    let (first, last) = (x.setup().min_keycode, x.setup().max_keycode);
    let signs = x.get_keyboard_mapping(first, last - first + 1)?.reply()?;
    let alone = (first..=last).zip(signs.keysyms.chunks(signs.keysyms_per_keycode.max(1).into())).filter(|(_, signs)| signs.first().is_some_and(|sign| types_nothing(*sign))).map(|(code, _)| code);
    Ok(held.chain(alone).collect())
}

/// F1 to F35, Print, Menu, and the keys for the volume, programs and the like. Not Tab or an arrow, which belong to typing.
const fn types_nothing(sign: u32) -> bool {
    matches!(sign, 0xffbe..=0xffe0 | 0xff61 | 0xff67 | 0x1008_fe00..=0x1008_ffff)
}

fn watch(seat: &Server, kept: &Mutex<Option<Kept>>) {
    let run = || -> Result<(), Failed> {
        let xtest = seat.x.intern_atom(false, b"XTEST Device")?.reply()?.atom;
        let switches = switches(&seat.x)?;
        let mut hands: HashMap<u16, bool> = HashMap::new();
        loop {
            let event = seat.x.wait_for_event()?;
            let mut by_hand = |device: u16| *hands.entry(device).or_insert_with(|| hand::is_ones(&seat.x, xtest, device).unwrap_or(true));
            let has_moved = matches!(&event, Event::XinputRawMotion(moved) if by_hand(moved.sourceid));
            let is_switch = match &event {
                Event::XinputRawButtonPress(press) => by_hand(press.sourceid),
                Event::XinputRawTouchBegin(touch) => by_hand(touch.sourceid),
                Event::XinputRawKeyPress(key) => u8::try_from(key.detail).is_ok_and(|code| switches.contains(&code)) && by_hand(key.sourceid),
                _ => false,
            };
            let mut kept = hold(kept);
            let Some(kept) = kept.as_mut() else { continue };
            kept.is_by_hand |= is_switch;
            if has_moved {
                kept.moved = Some(Instant::now());
            }
            match event {
                Event::FocusOut(told) if kept.own.contains(&told.event) && ![NotifyMode::GRAB, NotifyMode::UNGRAB].contains(&told.mode) => kept.loses(seat, Instant::now()),
                Event::PropertyNotify(changed) if changed.atom == seat.active => kept.names(seat, Instant::now()),
                _ => {}
            }
        }
    };
    // The X server is gone, and the bar ends with it.
    let _ = run();
}

#[cfg(test)]
mod tests {
    use std::cell::{Cell, RefCell};

    use super::*;

    const TERMINAL: u32 = 10;
    const NOTES: u32 = 70;
    const MAIL: u32 = 80;
    const MANAGER: u32 = 5;
    /// A window is ten times its process and a number of its own.
    const TYPED: Window = 100;
    const OPENED: Window = 701;
    const THERE: Window = 700;

    struct Desk {
        focus: Cell<Option<Window>>,
        is_there: bool,
        pointed_at: Window,
        given: RefCell<Vec<Window>>,
        named: Cell<Option<Window>>,
        told: RefCell<Vec<Window>>,
    }

    impl Seat for Desk {
        fn focus(&self) -> Option<Window> {
            self.focus.get()
        }
        fn owner(&self, window: Window) -> Option<u32> {
            Some(window / 10)
        }
        fn is_there(&self, _: Window) -> bool {
            self.is_there
        }
        fn gives(&self, to: Window) {
            self.given.borrow_mut().push(to);
            self.focus.set(Some(to));
        }
        fn named(&self) -> Option<Window> {
            self.named.get()
        }
        fn tells(&self, front: Window) {
            self.told.borrow_mut().push(front);
            self.named.set(Some(front));
        }
        fn hears_of(&self, _: Window) {}
        fn is_pointed_at(&self, window: Window, there: &[Window]) -> bool {
            self.pointed_at == window && there.contains(&window)
        }
    }

    fn desk(focus: Option<Window>) -> Desk {
        Desk { focus: Cell::new(focus), is_there: true, pointed_at: 0, given: RefCell::default(), named: Cell::new(focus), told: RefCell::default() }
    }

    fn kept(target: Option<u32>) -> Kept {
        let persons = Persons { focus: TYPED, front: TYPED, pid: TERMINAL };
        Kept { persons, target, manager: Some(MANAGER), own: vec![TYPED], there: vec![TYPED, THERE], is_by_hand: false, moved: None, given: 0, told: 0, until: Instant::now() + LONGEST }
    }

    #[test]
    fn a_new_window_that_takes_the_keyboard_loses_it_at_once_to_the_window_that_had_it() {
        for target in [Some(NOTES), None] {
            let (desk, mut kept) = (desk(Some(OPENED)), kept(target));
            kept.loses(&desk, Instant::now());
            assert_eq!(desk.focus.get(), Some(TYPED));
            // The window manager may give it to the new one once more.
            desk.focus.set(Some(OPENED));
            kept.loses(&desk, Instant::now());
            assert_eq!((desk.focus.get(), kept.given), (Some(TYPED), 2));
            assert_eq!((desk.named.get(), desk.told.borrow().len()), (Some(TYPED), 2), "and hears each time which one is in front");
        }
        // On its way it can be with the window manager, or with nobody.
        for on_its_way in [Some(MANAGER * 10), None] {
            let (desk, mut kept) = (desk(on_its_way), kept(Some(NOTES)));
            kept.loses(&desk, Instant::now());
            assert_eq!(desk.focus.get(), Some(TYPED));
        }
    }

    #[test]
    fn a_window_manager_that_names_the_new_window_though_the_keyboard_never_moved_is_told_whose_is_in_front() {
        let told = |change: &dyn Fn(&mut Kept), named: Option<Window>, focus: Window| {
            let (desk, mut kept) = (desk(Some(focus)), kept(Some(NOTES)));
            desk.named.set(named);
            change(&mut kept);
            kept.names(&desk, Instant::now());
            assert_eq!((desk.given.borrow().len(), kept.lost()), (0, None), "nothing took the keyboard, so nobody hears of it");
            desk.told.borrow().clone()
        };
        assert_eq!(told(&|_| {}, Some(OPENED), TYPED), [TYPED]);
        let nothing: [Window; 0] = [];
        assert_eq!(told(&|_| {}, Some(TYPED), TYPED), nothing);
        assert_eq!(told(&|_| {}, None, TYPED), nothing, "no window is in front, as on a bare desktop");
        assert_eq!(told(&|_| {}, Some(MAIL * 10), TYPED), nothing, "a third app");
        assert_eq!(told(&|_| {}, Some(OPENED), OPENED), nothing, "the keyboard went along, and is given back by that");
        assert_eq!(told(&|kept| kept.is_by_hand = true, Some(OPENED), TYPED), nothing, "they chose it themselves");
        assert_eq!(told(&|kept| kept.told = MOST, Some(OPENED), TYPED), nothing, "one that insists has it in the end");
    }

    #[test]
    fn what_the_person_does_themselves_is_never_undone() {
        let gives = |change: &dyn Fn(&mut Kept), focus: Window, now: Instant| {
            let (desk, mut kept) = (desk(Some(focus)), kept(Some(NOTES)));
            change(&mut kept);
            kept.loses(&desk, now);
            desk.given.borrow().len()
        };
        let now = Instant::now();
        assert_eq!(gives(&|_| {}, OPENED, now), 1);
        assert_eq!(gives(&|kept| kept.is_by_hand = true, OPENED, now), 0, "they pressed a button, or a key that changes windows");
        assert_eq!(gives(&|_| {}, MAIL * 10, now), 0, "a third app, which no Tendy was asked for");
        assert_eq!(gives(&|_| {}, OPENED, now + LONGEST + LATE), 0, "long after it was done");
        assert_eq!(gives(&|kept| kept.given = MOST, OPENED, now), 0);
    }

    #[test]
    fn where_the_keyboard_follows_the_mouse_the_person_moves_it_only_into_a_window_that_was_there() {
        let now = Instant::now();
        let given = |to: Window, moved: Option<Instant>, pointed_at: Window| {
            let (desk, mut kept) = (Desk { pointed_at, ..desk(Some(to)) }, kept(Some(NOTES)));
            kept.moved = moved;
            kept.loses(&desk, now);
            (desk.given.borrow().len(), kept.is_by_hand)
        };
        assert_eq!(given(THERE, Some(now), THERE), (0, true));
        assert_eq!(given(THERE, None, THERE), (1, false), "what a Tendy did brought it up under a mouse that lies still");
        assert_eq!(given(OPENED, Some(now), OPENED), (1, false), "a new window opened under a mouse that moved");
        assert_eq!(given(THERE, Some(now), TYPED), (1, false), "the mouse moved elsewhere");
    }

    #[test]
    fn only_keys_that_type_nothing_change_windows_alone() {
        // F1, Print, Menu, louder.
        assert!([0xffbe, 0xff61, 0xff67, 0x1008_ff13].into_iter().all(types_nothing));
        // a, Return, Tab, left, Shift, Control.
        assert!(![0x61, 0xff0d, 0xff09, 0xff51, 0xffe1, 0xffe3].into_iter().any(types_nothing));
    }

    #[test]
    fn it_is_told_that_the_keyboard_was_taken_unless_the_person_moved_it_themselves_since() {
        let (desk, mut kept) = (desk(Some(OPENED)), kept(Some(NOTES)));
        assert_eq!(kept.lost(), None);
        kept.loses(&desk, Instant::now());
        assert_eq!(kept.lost(), Some(TYPED));
        kept.is_by_hand = true;
        assert_eq!(kept.lost(), None);
    }

    #[test]
    fn it_follows_the_persons_app_and_never_goes_to_a_window_that_is_gone() {
        let (desk, mut kept) = (desk(Some(TYPED + 1)), kept(Some(NOTES)));
        kept.loses(&desk, Instant::now());
        assert!(desk.given.borrow().is_empty());
        desk.focus.set(Some(OPENED));
        kept.loses(&desk, Instant::now());
        assert_eq!((desk.given.borrow().as_slice(), desk.told.borrow().as_slice()), (&[TYPED + 1][..], &[TYPED][..]), "to the very window inside the app that had it last");
        let gone = Desk { is_there: false, ..self::desk(Some(OPENED)) };
        kept.loses(&gone, Instant::now());
        assert!(gone.given.borrow().is_empty());
    }
}
