//! The person's own pointer, used in one window that is in front.
//!
//! The X server is held while it is read whose the window is, that it is in front and that nothing lies over the
//! point, and while the button is pressed there. So no other window can come between and get the press. A drag takes
//! longer than the server may be held: its press is made so, X itself keeps what follows for the window that got the
//! press, and before the button is let go the place is read once more. The person's Stop ends it at the next step.
//!
//! A window manager may have asked the server to stop at a press until it answers, which it cannot while the server is
//! held. What came after such a press would be worked through once others are served again, and go to whatever lies there
//! by then. So the pointer is taken first, and the server is told to work through the press again without those above the
//! window. That it did is read before the next press, and before the server is let go.

use std::sync::atomic::{AtomicU32, Ordering};
use std::thread::sleep;
use std::time::{Duration, Instant};

use serde::Deserialize;
use x11rb::connection::Connection;
use x11rb::protocol::xinput::{ConnectionExt as _, Device, DeviceClassData, DeviceId, DeviceType};
use x11rb::protocol::xproto::{Allow, BUTTON_PRESS_EVENT, BUTTON_RELEASE_EVENT, ConnectionExt as _, EventMask, GrabMode, GrabStatus, KeyButMask, MOTION_NOTIFY_EVENT, Window};
use x11rb::protocol::xtest::ConnectionExt as _;

use crate::windows::{Beside, Desk, Failed};
use crate::{Spot, bar};

const CORE_POINTER: DeviceId = 2;
const WAITS: Duration = Duration::from_secs(1);
/// A drag of twenty steps in half a second, which apps take for one made by hand.
const STEPS: u32 = 20;
const EACH: Duration = Duration::from_millis(25);

/// How often the person pressed Stop, and how often they had when the question came that is worked on now.
static STOPS: AtomicU32 = AtomicU32::new(0);
static CAME_AT: AtomicU32 = AtomicU32::new(0);

/// The person pressed Stop or Escape, which the thread that draws the bar hears.
pub fn stopped() {
    STOPS.fetch_add(1, Ordering::SeqCst);
}

/// How often they did until now, which is told with each question that comes.
pub fn stops() -> u32 {
    STOPS.load(Ordering::SeqCst)
}

/// A question is worked on that came after so many Stops.
pub fn begins(came_at: u32) {
    CAME_AT.store(came_at, Ordering::SeqCst);
}

/// Whether the person pressed Stop since the question came. It may have waited behind another one, and finding out where to act takes a
/// while, so every action asks this right before it does something.
pub fn is_stopped() -> bool {
    stops() != CAME_AT.load(Ordering::SeqCst)
}

#[derive(Debug, Deserialize)]
#[serde(tag = "does", rename_all = "lowercase")]
pub enum Gesture {
    Click { button: Button, count: u8 },
    Scroll { direction: Direction, notches: u8 },
    Drag,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Button {
    Left,
    Middle,
    Right,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Up,
    Down,
    Left,
    Right,
}

/// Why nothing was pressed, or what became of a drag that was begun.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Stopped {
    /// The person holds a mouse button or a key such as Shift, which would change what this does.
    Held,
    Behind,
    Covered,
    Unreachable,
    Gone,
    /// Another program keeps the pointer for itself, so a press would go there.
    Kept,
    /// Only some of several presses were made.
    Partly,
    /// The person pressed Stop.
    ByPerson,
    /// The place where a drag was to end was covered meanwhile, so it ended where it began.
    TakenBack,
}

pub const BY_PERSON: &str = "The person pressed Stop, so nothing was done, or a drag was let go where it began.";

fn words(why: Stopped) -> &'static str {
    match why {
        Stopped::Held => "The person is holding a mouse button or a key such as Shift, so nothing was done. Look again, then try once more.",
        Stopped::Behind => "That window is not in front any more, so nothing was sent. Work in it in the background, or try again.",
        Stopped::Covered => "Another window would catch the pointer there, so nothing was done. Look again, or choose another point.",
        Stopped::Unreachable => "The pointer cannot reach that place on the current screens, so nothing was pressed. Bring the window into view and look again.",
        Stopped::Gone => "That window is not there any more, or is another program's now, so nothing was done. List the windows again.",
        Stopped::Kept => "Another program keeps the pointer for itself now, as one with an open menu does, so nothing was done. Look again, then try once more.",
        Stopped::Partly => "Something on this desktop held the pointer up, so only a part of that was done. Look before you do the rest.",
        Stopped::ByPerson => BY_PERSON,
        Stopped::TakenBack => "Another window came over the place where the drag was to end, so it was let go where it began. Look before you try again.",
    }
}

/// What a press is for.
#[derive(Clone, Copy)]
pub struct To {
    pub window: Window,
    pub pid: u32,
    /// Whether it is for a choice in a menu or a list of the app that is open over the window.
    pub is_choice: bool,
}

/// X will move the pointer to the nearest edge if a window extends past the desktop. Never press there by accident.
fn reachable(at: Spot, width: u16, height: u16) -> Option<(i16, i16)> {
    let coordinate = |value: f64, size: u16| {
        let pixel = value.round();
        (pixel >= 0.0 && pixel < f64::from(size) && pixel <= f64::from(i16::MAX)).then_some(pixel as i16)
    };
    Some((coordinate(at.x, width)?, coordinate(at.y, height)?))
}

fn reaches(desk: &Desk, To { window, pid, is_choice }: To, point: Spot) -> Result<bool, Failed> {
    // The menu may have closed since the row was checked. Its parent is never a substitute.
    if is_choice {
        return Ok(desk.is_under_popup(window, point));
    }
    if desk.is_inside(window, point)? {
        return desk.lands(window, &[point]);
    }
    Ok(desk.owner_at(window, point)? == Some(pid))
}

/// Where a point of the window is on the screen, when a press there would reach that window. Read while the server is held.
/// A point beyond the window's edge is one of a menu of the app that hangs over it, and must reach a window of the app.
/// One inside it may reach an open menu or list of the app when it is for a choice there.
fn aimed(desk: &Desk, aim: To, point: Spot) -> Result<Result<(i16, i16), Stopped>, Failed> {
    let To { window, pid, .. } = aim;
    if !desk.is_shown(window) || desk.owner(window).ok() != Some(pid) {
        return Ok(Err(Stopped::Gone));
    }
    if !desk.is_front(window) {
        return Ok(Err(Stopped::Behind));
    }
    if !reaches(desk, aim, point)? {
        return Ok(Err(Stopped::Covered));
    }
    let at = desk.on_screen(window, point)?;
    let size = desk.x.get_geometry(desk.root)?.reply()?;
    Ok(reachable(at, size.width, size.height).ok_or(Stopped::Unreachable))
}

fn is_free(desk: &Desk) -> Result<bool, Failed> {
    let held = KeyButMask::BUTTON1 | KeyButMask::BUTTON2 | KeyButMask::BUTTON3 | KeyButMask::SHIFT | KeyButMask::CONTROL | KeyButMask::MOD1 | KeyButMask::MOD4;
    Ok(u16::from(desk.x.query_pointer(desk.root)?.reply()?.mask) & u16::from(held) == 0)
}

fn moves(desk: &Desk, (x, y): (i16, i16)) -> Result<(), Failed> {
    desk.x.xtest_fake_input(MOTION_NOTIFY_EVENT, 0, x11rb::CURRENT_TIME, desk.root, x, y, 0)?;
    Ok(())
}

fn button(desk: &Desk, number: u8, is_down: bool) -> Result<(), Failed> {
    let kind = if is_down { BUTTON_PRESS_EVENT } else { BUTTON_RELEASE_EVENT };
    desk.x.xtest_fake_input(kind, number, x11rb::CURRENT_TIME, desk.root, 0, 0, 0)?;
    Ok(())
}

/// Whether the server still has that button down, or keeps what became of it until later.
fn is_down(desk: &Desk, number: u8) -> Result<bool, Failed> {
    let mask = u16::from(desk.x.query_pointer(desk.root)?.reply()?.mask);
    // It counts five buttons there, and a wheel that turns sideways is none of them.
    Ok((1..=5).contains(&number) && mask & (u16::from(KeyButMask::BUTTON1) << (number - 1)) != 0)
}

/// Presses a button so that the window gets it now, whatever a window manager asked for on the frames around it.
fn presses(desk: &Desk, window: Window, number: u8) -> Result<Result<(), Stopped>, Failed> {
    let taken = desk.x.grab_pointer(false, window, EventMask::BUTTON_PRESS, GrabMode::SYNC, GrabMode::ASYNC, x11rb::NONE, x11rb::NONE, x11rb::CURRENT_TIME)?.reply()?;
    if taken.status == GrabStatus::SUCCESS {
        desk.x.allow_events(Allow::SYNC_POINTER, x11rb::CURRENT_TIME)?;
        button(desk, number, true)?;
        desk.x.allow_events(Allow::REPLAY_POINTER, x11rb::CURRENT_TIME)?;
        return Ok(Ok(()));
    }
    // The app's own open menu keeps the pointer, and then no window manager stops at a press. Nobody tells whose it is otherwise.
    let pid = desk.owner(window)?;
    if !desk.beside(window, pid)?.iter().any(Beside::is_menu) {
        return Ok(Err(Stopped::Kept));
    }
    button(desk, number, true)?;
    Ok(Ok(()))
}

/// Does something while the X server serves nobody else.
pub fn holding<T>(desk: &Desk, what: impl FnOnce() -> Result<T, Failed>) -> Result<T, Failed> {
    desk.x.grab_server()?;
    let done = what();
    desk.x.ungrab_server()?;
    // The server has worked through all of it once it answers this. What it told of the presses is of no use.
    desk.x.get_input_focus()?.reply()?;
    while desk.x.poll_for_event()?.is_some() {}
    done
}

/// Presses that button so often at a point that is aimed at in the same moment, and lets go of it each time. A drag's stays down.
fn pressed(desk: &Desk, aim: To, point: Spot, (number, count): (u8, u8), lets_go: bool) -> Result<Result<(i16, i16), Stopped>, Failed> {
    holding(desk, || {
        if !is_free(desk)? {
            return Ok(Err(Stopped::Held));
        }
        let at = match aimed(desk, aim, point)? {
            Ok(at) => at,
            Err(why) => return Ok(Err(why)),
        };
        for done in 0..count {
            // A gap between displays or a confined pointer can stop even a move within the desktop's bounds.
            moves(desk, at)?;
            let there = desk.x.query_pointer(desk.root)?.reply()?;
            if !there.same_screen || (there.root_x, there.root_y) != at {
                return Ok(Err(if done == 0 { Stopped::Unreachable } else { Stopped::Partly }));
            }
            if let Err(why) = presses(desk, aim.window, number)? {
                return Ok(Err(if done == 0 { why } else { Stopped::Partly }));
            }
            if lets_go {
                button(desk, number, false)?;
                // What the server keeps for later would go to whatever lies there then, so nothing more follows it.
                if is_down(desk, number)? {
                    return Ok(Err(Stopped::Partly));
                }
            }
        }
        Ok(Ok(at))
    })
}

fn dragged(desk: &Desk, aim: To, from: Spot, to: Spot) -> Result<Result<(), Stopped>, Failed> {
    // Nothing is begun that could not end where it is meant to.
    if let Err(why) = holding(desk, || aimed(desk, aim, to))? {
        return Ok(Err(why));
    }
    let start = match pressed(desk, aim, from, (1, 1), false)? {
        Ok(at) => at,
        Err(why) => return Ok(Err(why)),
    };
    let goes = || -> Result<Result<(), Stopped>, Failed> {
        let end = desk.on_screen(aim.window, to)?;
        for step in 1..=STEPS {
            if is_stopped() {
                break;
            }
            let share = f64::from(step) / f64::from(STEPS);
            let between = |from: i16, to: f64| (f64::from(from) + (to - f64::from(from)) * share).round() as i16;
            moves(desk, (between(start.0, end.x), between(start.1, end.y)))?;
            desk.x.flush()?;
            sleep(EACH);
        }
        holding(desk, || {
            let ends = if is_stopped() { Err(Stopped::ByPerson) } else { aimed(desk, aim, to)? };
            moves(desk, ends.unwrap_or(start))?;
            button(desk, 1, false)?;
            Ok(match ends {
                Ok(_) => Ok(()),
                Err(Stopped::Covered | Stopped::Unreachable) => Err(Stopped::TakenBack),
                Err(why) => Err(why),
            })
        })
    };
    let done = goes();
    if done.is_err() {
        // However it failed, the person's button does not stay down.
        button(desk, 1, false)?;
        desk.x.flush()?;
    }
    done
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

fn number(button: Button) -> u8 {
    match button {
        Button::Left => 1,
        Button::Middle => 2,
        Button::Right => 3,
    }
}

/// A wheel is a button to X, pressed once for each notch.
fn wheel(direction: Direction) -> u8 {
    match direction {
        Direction::Up => 4,
        Direction::Down => 5,
        Direction::Left => 6,
        Direction::Right => 7,
    }
}

/// Does that at those points of a window, which must be in front. Says why not.
pub fn act(desk: &Desk, aim: To, points: &[Spot], gesture: &Gesture) -> Result<(), String> {
    let once = |point: &Spot, presses: (u8, u8)| bar::aside(desk, || pressed(desk, aim, *point, presses, true)).map(|done| done.map(|_| ()));
    let until = Instant::now() + WAITS;
    loop {
        // The person's hand may have been waited for, and it may have pressed Stop.
        if is_stopped() {
            return Err(words(Stopped::ByPerson).to_owned());
        }
        let done = match (gesture, points) {
            (Gesture::Click { button, count }, [at]) => once(at, (number(*button), (*count).clamp(1, 3))),
            (Gesture::Scroll { direction, notches }, [at]) => once(at, (wheel(*direction), *notches)),
            (Gesture::Drag, [from, to]) => bar::aside(desk, || dragged(desk, aim, *from, *to)),
            _ => return Err("That place is not in the window, so nothing was done. Look again, and aim by what it shows now.".to_owned()),
        };
        match done {
            Ok(Ok(())) => return Ok(()),
            Ok(Err(Stopped::Held)) if Instant::now() < until => sleep(Duration::from_millis(10)),
            Ok(Err(why)) => return Err(words(why).to_owned()),
            Err(error) => return Err(format!("The X server did not answer, so it may or may not have been done. Look before you do it again. It said: {error}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_menu_choice_cannot_fall_through_to_the_uncovered_window() -> Result<(), Failed> {
        use x11rb::protocol::xproto::{CreateWindowAux, WindowClass};

        let desk = Desk::open()?;
        let window = desk.x.generate_id()?;
        desk.x.create_window(0, window, desk.root, 30, 150, 120, 120, 0, WindowClass::INPUT_OUTPUT, 0, &CreateWindowAux::new())?.check()?;
        desk.x.map_window(window)?.check()?;
        let at = Spot { x: 60.0, y: 60.0 };
        let aim = To { window, pid: std::process::id(), is_choice: false };
        assert!(reaches(&desk, aim, at)?);
        assert!(!reaches(&desk, To { is_choice: true, ..aim }, at)?);
        Ok(())
    }

    #[test]
    fn a_partly_visible_window_cannot_turn_an_offscreen_press_into_one_at_the_screen_edge() {
        let at = |x, y| reachable(Spot { x, y }, 1280, 800);
        assert_eq!(at(-260.0 + 150.0, 490.0), None);
        assert_eq!(at(1170.0 + 150.0, 490.0), None);
        assert_eq!(at(1279.5, 5.0), None);
        assert_eq!(at(1.0, 799.5), None);
        assert_eq!(at(1.0, -1.0), None);
        assert_eq!(at(0.0, 0.0), Some((0, 0)));
        assert_eq!(at(1279.0, 799.0), Some((1279, 799)));
        assert_eq!(reachable(Spot { x: 32768.0, y: 1.0 }, 40000, 800), None);
    }

    #[test]
    fn a_stop_ends_what_came_before_it_also_while_that_waits_and_nothing_that_comes_after() {
        let (looks, clicks) = (stops(), stops());
        begins(looks);
        assert!(!is_stopped());
        stopped();
        assert!(is_stopped(), "it is worked on");
        begins(clicks);
        assert!(is_stopped(), "it waited behind the other one");
        begins(stops());
        assert!(!is_stopped(), "it came after the Stop");
    }
}
