//! Where pins go: each beside the element it points at, pushed clear of every other pin and every
//! box it is given (the elements pinned and the marks drawn), so none covers another.

use tend_view::{Point, Rect};

/// Whether boxes `a` and `b` share any area.
pub fn overlaps(a: &Rect, b: &Rect) -> bool {
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/// Whether `at` lies in `on`, its edges included.
pub fn contains(on: &Rect, at: Point) -> bool {
    at.x >= on.x && at.x <= on.x + on.w && at.y >= on.y && at.y <= on.y + on.h
}

/// The middle of `on`.
pub fn centre(on: &Rect) -> Point {
    Point { x: on.x + on.w / 2.0, y: on.y + on.h / 2.0 }
}

/// A pin's side, in CSS pixels; a pin is a square.
pub const PIN: f32 = 24.0;
/// The space kept between a pin and whatever it steps clear of.
pub const GAP: f32 = 4.0;

/// A thread's pin and where it would sit: its top-left corner.
#[derive(Debug, Clone, PartialEq)]
pub struct Pin {
    pub thread: String,
    pub at: Point,
}

/// A pin and where it sits.
#[derive(Debug, Clone, PartialEq)]
pub struct Placed {
    pub thread: String,
    pub at: Point,
}

/// Each pin where it asked to sit, or stepped right, in order, past whatever it would cover: a pin
/// placed before it or one of `bounds`. Every box is finite, so each pin comes to rest.
pub fn place(pins: &[Pin], bounds: &[Rect]) -> Vec<Placed> {
    let mut placed: Vec<Placed> = Vec::with_capacity(pins.len());
    for pin in pins {
        let mut at = pin.at;
        while let Some(right) = covered(at, &placed, bounds) {
            at.x = right + GAP;
        }
        placed.push(Placed { thread: pin.thread.clone(), at });
    }
    placed
}

/// The right edge of the furthest box a pin at `at` would cover, if it covers any.
fn covered(at: Point, placed: &[Placed], bounds: &[Rect]) -> Option<f32> {
    let pin = square(at);
    placed
        .iter()
        .map(|other| square(other.at))
        .chain(bounds.iter().copied())
        .filter(|other| overlaps(&pin, other))
        .map(|other| other.x + other.w)
        .reduce(f32::max)
}

fn square(at: Point) -> Rect {
    Rect { x: at.x, y: at.y, w: PIN, h: PIN }
}
