//! Smart draw: the one stroke the person may draw, read as the mark it looks like and kept on the
//! comment it starts. A stroke with a head is an arrow, a straight one a line, one that closes on
//! itself a ring around what it circles; anything else stays the path drawn. Ported from
//! `renderer/boards/pen.ts` (`recognizeSmartStroke`), without the shapes it drew on a canvas.

use super::place::{Point, Rect};

/// A mark, in CSS pixels from the top-left of the element its comment is on, so it moves with it.
#[derive(Debug, Clone, PartialEq)]
pub enum Mark {
    Arrow { from: Point, to: Point },
    Line { from: Point, to: Point },
    Ring(Rect),
    Path(Vec<Point>),
}

impl Mark {
    /// The box the mark covers.
    pub fn bounds(&self) -> Rect {
        match self {
            Mark::Arrow { from, to } | Mark::Line { from, to } => bounding(&[*from, *to]),
            Mark::Ring(ring) => *ring,
            Mark::Path(points) => bounding(points),
        }
    }

    /// The mark moved by `by`.
    pub fn moved(&self, by: Point) -> Mark {
        let shift = |at: &Point| Point { x: at.x + by.x, y: at.y + by.y };
        match self {
            Mark::Arrow { from, to } => Mark::Arrow { from: shift(from), to: shift(to) },
            Mark::Line { from, to } => Mark::Line { from: shift(from), to: shift(to) },
            Mark::Ring(ring) => Mark::Ring(Rect { x: ring.x + by.x, y: ring.y + by.y, ..*ring }),
            Mark::Path(points) => Mark::Path(points.iter().map(shift).collect()),
        }
    }
}

/// The mark `points` look like.
pub fn recognize(points: &[Point]) -> Mark {
    arrow(points).or_else(|| line(points)).or_else(|| ring(points)).unwrap_or_else(|| Mark::Path(points.to_vec()))
}

fn distance(a: Point, b: Point) -> f32 {
    (a.x - b.x).hypot(a.y - b.y)
}

fn travelled(points: &[Point]) -> f32 {
    points.windows(2).map(|pair| distance(pair[0], pair[1])).sum()
}

fn to_segment(p: Point, a: Point, b: Point) -> f32 {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let length = dx * dx + dy * dy;
    if length == 0.0 {
        return distance(p, a);
    }
    let t = (((p.x - a.x) * dx + (p.y - a.y) * dy) / length).clamp(0.0, 1.0);
    distance(p, Point { x: a.x + t * dx, y: a.y + t * dy })
}

fn bounding(points: &[Point]) -> Rect {
    let Some(first) = points.first() else { return Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 } };
    let (mut low, mut high) = (*first, *first);
    for at in points {
        low = Point { x: low.x.min(at.x), y: low.y.min(at.y) };
        high = Point { x: high.x.max(at.x), y: high.y.max(at.y) };
    }
    Rect { x: low.x, y: low.y, w: high.x - low.x, h: high.y - low.y }
}

/// A shaft to a tip, then a wing back from the tip on one side and another on the other.
fn arrow(points: &[Point]) -> Option<Mark> {
    let from = *points.first()?;
    for tip in 1..points.len().saturating_sub(3) {
        let to = points[tip];
        let shaft = &points[..=tip];
        let travelled = travelled(shaft);
        if travelled < 30.0 || distance(from, to) < 20.0 {
            continue;
        }
        let reach = (travelled * 0.06).clamp(4.0, 12.0);
        let span = (travelled * 0.2).clamp(12.0, 40.0);
        let tangent_from = shaft[..tip].iter().rev().copied().find(|at| distance(*at, to) >= span).unwrap_or(from);
        let tangent = distance(tangent_from, to);
        if tangent == 0.0 {
            continue;
        }
        let (ux, uy) = ((to.x - tangent_from.x) / tangent, (to.y - tangent_from.y) / tangent);
        let (min_wing, max_wing) = ((travelled * 0.08).clamp(8.0, 20.0), travelled * 0.45);
        let (mut first_side, mut returned) = (0.0_f32, false);
        for at in &points[tip + 1..] {
            let (dx, dy) = (at.x - to.x, at.y - to.y);
            let length = dx.hypot(dy);
            if length <= reach && first_side != 0.0 {
                returned = true;
                continue;
            }
            let (behind, across) = (-(dx * ux + dy * uy), ux * dy - uy * dx);
            if length < min_wing || length > max_wing || behind <= reach || across.abs() <= reach {
                continue;
            }
            if first_side == 0.0 {
                first_side = across.signum();
            } else if returned && across.signum() != first_side {
                return Some(Mark::Arrow { from, to });
            }
        }
    }
    None
}

/// A stroke that keeps close to the segment between its ends.
fn line(points: &[Point]) -> Option<Mark> {
    let (from, to) = (*points.first()?, *points.last()?);
    let direct = distance(from, to);
    if direct < 20.0 {
        return None;
    }
    let reach = (direct * 0.06).max(4.0);
    let straight = travelled(points) <= direct * 1.12 && points.iter().all(|at| to_segment(*at, from, to) <= reach);
    straight.then_some(Mark::Line { from, to })
}

/// A stroke that ends near where it began, around a box at least 20 px each way.
fn ring(points: &[Point]) -> Option<Mark> {
    let (from, to) = (*points.first()?, *points.last()?);
    let around = bounding(points);
    let closes = distance(from, to) <= (around.w.hypot(around.h) * 0.2).max(12.0);
    (points.len() >= 6 && around.w >= 20.0 && around.h >= 20.0 && closes).then_some(Mark::Ring(around))
}
