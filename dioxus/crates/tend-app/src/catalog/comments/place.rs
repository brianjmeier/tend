//! Where pins go: each beside the element it points at, pushed clear of every other pin and every
//! box it is given (the elements pinned and the marks drawn), so none covers another.

/// A point on the page, in CSS pixels from its top-left.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Point {
    pub x: f32,
    pub y: f32,
}

/// A box on the page, in CSS pixels from its top-left.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

impl Rect {
    pub fn overlaps(&self, other: &Rect) -> bool {
        self.x < other.x + other.w && other.x < self.x + self.w && self.y < other.y + other.h && other.y < self.y + self.h
    }

    pub fn contains(&self, at: Point) -> bool {
        at.x >= self.x && at.x <= self.x + self.w && at.y >= self.y && at.y <= self.y + self.h
    }

    pub fn centre(&self) -> Point {
        Point { x: self.x + self.w / 2.0, y: self.y + self.h / 2.0 }
    }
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
        .filter(|other| pin.overlaps(other))
        .map(|other| other.x + other.w)
        .reduce(f32::max)
}

fn square(at: Point) -> Rect {
    Rect { x: at.x, y: at.y, w: PIN, h: PIN }
}
