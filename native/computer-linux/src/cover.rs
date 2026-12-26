//! What lies over a window, and whether anything of it is on the screen.

use serde::Deserialize;
use x11rb::connection::Connection;
use x11rb::protocol::composite::ConnectionExt as _;
use x11rb::protocol::xproto::{ConnectionExt as _, MapState, Window, WindowClass};

use crate::windows::{Desk, Failed};

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
pub struct Size {
    pub w: u16,
    pub h: u16,
}

/// A place inside a window, in its pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Patch {
    pub left: usize,
    pub top: usize,
    pub right: usize,
    pub bottom: usize,
}

impl Patch {
    /// The part of a window of that size that lies under something at x and y, which count from the window's own top left.
    pub fn under(x: i32, y: i32, (w, h): (i32, i32), size: Size) -> Option<Self> {
        let within = |at: i32, most: u16| at.clamp(0, i32::from(most)).unsigned_abs() as usize;
        let patch = Self { left: within(x, size.w), top: within(y, size.h), right: within(x.saturating_add(w), size.w), bottom: within(y.saturating_add(h), size.h) };
        patch.or_none()
    }

    fn or_none(self) -> Option<Self> {
        (self.left < self.right && self.top < self.bottom).then_some(self)
    }

    fn within(self, other: Self) -> Option<Self> {
        Self { left: self.left.max(other.left), top: self.top.max(other.top), right: self.right.min(other.right), bottom: self.bottom.min(other.bottom) }.or_none()
    }
}

/// Whether a window is drawn apart from the screen, as a compositor has it done, so that it is whole whatever lies over it.
fn is_apart(desk: &Desk, frame: Window) -> Result<bool, Failed> {
    // Only such a window has a picture of its own to name.
    let named = desk.x.generate_id()?;
    // A server without this extension draws every window on the screen.
    let is_apart = desk.x.composite_name_window_pixmap(frame, named).is_ok_and(|asked| asked.check().is_ok());
    if is_apart {
        desk.x.free_pixmap(named)?.ignore_error();
    }
    Ok(is_apart)
}

/// What lies over a window that has no picture of its own. Each is taken as a full rectangle, whatever its shape.
fn covering(desk: &Desk, frame: Window, (left, top): (i32, i32), size: Size) -> Result<Vec<Patch>, Failed> {
    let above = desk.x.query_tree(desk.root)?.reply()?.children.into_iter().skip_while(|one| *one != frame).skip(1);
    let mut patches = Vec::new();
    for one in above {
        // One that went meanwhile covers nothing. No other can go while the server is held.
        let (Ok(shown), Ok(place)) = (desk.x.get_window_attributes(one)?.reply(), desk.x.get_geometry(one)?.reply()) else { continue };
        if shown.map_state != MapState::VIEWABLE || shown.class == WindowClass::INPUT_ONLY {
            continue;
        }
        let edge = 2 * i32::from(place.border_width);
        let big = (i32::from(place.width) + edge, i32::from(place.height) + edge);
        patches.extend(Patch::under(i32::from(place.x) - left, i32::from(place.y) - top, big, size));
    }
    Ok(patches)
}

/// Whether something of that part is under none of these, which may hide it together where no one of them does.
fn is_any_left(part: Patch, covered: &[Patch]) -> bool {
    // Nothing changes between two edges, so one place after each edge stands for all of them.
    let after = |edges: Vec<usize>, first: usize, end: usize| edges.into_iter().filter(move |edge| *edge > first && *edge < end).chain([first]).collect::<Vec<_>>();
    let across = after(covered.iter().map(|one| one.right).collect(), part.left, part.right);
    let down = after(covered.iter().map(|one| one.bottom).collect(), part.top, part.bottom);
    let is_free = |x: usize, y: usize| !covered.iter().any(|one| one.left <= x && x < one.right && one.top <= y && y < one.bottom);
    across.iter().any(|x| down.iter().any(|y| is_free(*x, *y)))
}

/// What can be read of a window: one part of it, without what lies over that.
pub struct Shown {
    pub part: Patch,
    pub covered: Vec<Patch>,
}

/// None when nothing of the window is on the screen. One that is drawn apart from it has all of itself that its frame lets through.
pub fn shown(desk: &Desk, window: Window) -> Result<Option<Shown>, Failed> {
    if !desk.is_shown(window) {
        return Ok(None);
    }
    let now = desk.x.get_geometry(window)?.reply()?;
    let size = Size { w: now.width, h: now.height };
    let around = desk.around(window)?;
    let frame = around.iter().rev().nth(1).copied().unwrap_or(window);
    let is_apart = is_apart(desk, frame)?;
    let mut part = Patch::under(0, 0, (size.w.into(), size.h.into()), size);
    // A frame that was rolled up to its title shows nothing of the window in it, which the server calls viewable all the same.
    for outer in around.into_iter().skip(1).filter(|outer| !is_apart || *outer != desk.root) {
        let at = desk.x.translate_coordinates(window, outer, 0, 0)?.reply()?;
        let place = desk.x.get_geometry(outer)?.reply()?;
        let seen = Patch::under(-i32::from(at.dst_x), -i32::from(at.dst_y), (place.width.into(), place.height.into()), size);
        part = part.zip(seen).and_then(|(part, seen)| part.within(seen));
    }
    let Some(part) = part else { return Ok(None) };
    if is_apart {
        return Ok(Some(Shown { part, covered: Vec::new() }));
    }
    let at = desk.x.translate_coordinates(window, desk.root, 0, 0)?.reply()?;
    let covered = covering(desk, frame, (at.dst_x.into(), at.dst_y.into()), size)?;
    Ok(is_any_left(part, &covered).then_some(Shown { part, covered }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SMALL: Size = Size { w: 4, h: 3 };

    #[test]
    fn one_that_lies_beside_the_window_covers_nothing() {
        for (x, y) in [(4, 0), (0, 3), (-10, 0), (0, -10)] {
            assert_eq!(Patch::under(x, y, (10, 10), SMALL), None, "{x} {y}");
        }
        assert_eq!(Patch::under(-3, -3, (10, 10), SMALL), Some(Patch { left: 0, top: 0, right: 4, bottom: 3 }));
    }

    #[test]
    fn a_frame_shows_only_what_is_inside_it() {
        let whole = Patch { left: 0, top: 0, right: 4, bottom: 3 };
        let below = Patch { top: 2, ..whole };
        assert_eq!(whole.within(below), Some(below));
        assert_eq!(Patch { bottom: 2, ..whole }.within(below), None);
    }

    #[test]
    fn several_windows_can_hide_one_together() {
        let whole = Patch { left: 0, top: 0, right: 100, bottom: 100 };
        let left = Patch { right: 50, ..whole };
        let right = Patch { left: 50, ..whole };
        assert!(is_any_left(whole, &[]));
        assert!(is_any_left(whole, &[left]));
        assert!(is_any_left(whole, &[right]));
        assert!(!is_any_left(whole, &[left, right]));
        assert!(!is_any_left(whole, &[whole]));
        assert!(!is_any_left(right, &[right]));
        for free in [Patch { bottom: 99, ..whole }, Patch { top: 1, ..whole }, Patch { left: 1, ..whole }, Patch { right: 99, ..whole }] {
            assert!(is_any_left(whole, &[free]), "{free:?}");
        }
        // A hole in the middle, which each of the four leaves.
        let around = [Patch { bottom: 40, ..whole }, Patch { top: 41, ..whole }, Patch { right: 60, ..whole }, Patch { left: 61, ..whole }];
        assert!(is_any_left(whole, &around));
        assert!(!is_any_left(whole, &[around[0], around[1], Patch { right: 61, ..whole }, around[3]]));
    }
}
