//! A seam: the handle between two parts, panes of a split or an agent's drawn board and its chat.
//! A drag or a key moves share from one part to the other, neither left under its least; Home or a
//! double-click evens them.

use std::rc::Rc;

use dioxus::prelude::{Key, MountedData};

/// The narrowest a drag or a key leaves either part.
pub const LEAST_PX: f32 = 240.0;

/// What a key does to the focused seam.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Nudge {
    /// Moves it this share of the whole, towards the end of a row or the foot of a column.
    By(f32),
    Even,
}

/// What `key` does to a focused seam between parts side by side (`across`) or one over another.
pub fn nudge_of(key: &Key, shift: bool, across: bool) -> Option<Nudge> {
    let step = if shift { 0.1 } else { 0.02 };
    match (key, across) {
        (Key::Home, _) => Some(Nudge::Even),
        (Key::ArrowRight, true) | (Key::ArrowDown, false) => Some(Nudge::By(step)),
        (Key::ArrowLeft, true) | (Key::ArrowUp, false) => Some(Nudge::By(-step)),
        _ => None,
    }
}

/// The two shares either side of a seam once it moves `by` (shares of the whole), neither left under
/// `least`; two parts too narrow for that share what they hold evenly.
pub fn moved((before, after): (f32, f32), by: f32, least: f32) -> (f32, f32) {
    let held = before + after;
    let least = least.min(held / 2.0);
    let before = (before + by).clamp(least, held - least);
    (before, held - before)
}

/// A seam's drag under way: the seam, where along the split the pointer pressed, and the shares
/// either side of it then.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Drag {
    pub seam: usize,
    pub from: f32,
    pub pair: (f32, f32),
    /// How long the parts it moves between are, in px.
    pub size: f32,
}

/// Where `point` stands along parts side by side (`across`) or one over another.
pub fn along(point: dioxus::html::geometry::ClientPoint, across: bool) -> f32 {
    #[expect(clippy::cast_possible_truncation, reason = "a pointer's place in a window fits an f32")]
    let at = if across { point.x } else { point.y } as f32;
    at
}

/// How long `mounted` is along parts side by side (`across`) or one over another, in px; none while
/// it is not on the page.
pub async fn length_of(mounted: Option<Rc<MountedData>>, across: bool) -> f32 {
    let Some(mounted) = mounted else { return 0.0 };
    let Ok(rect) = mounted.get_client_rect().await else { return 0.0 };
    #[expect(clippy::cast_possible_truncation, reason = "a pane's size fits an f32")]
    let long = if across { rect.width() } else { rect.height() } as f32;
    long
}

/// The share of a split `size` px long that `LEAST_PX` takes, none while it is not measured yet.
pub fn least_of(size: f32) -> f32 {
    if size > 0.0 { LEAST_PX / size } else { 0.0 }
}
