//! A Tendy's face: the canonical sprite in its pose, a ring in its scarf's colour, and a dot at its
//! top right when the person is needed. The state arrives resolved (`tend_view::resolve`); the face
//! picks no colour, pose or word of its own. Until the scarf-mask atlas exists (design D3), the
//! scarf is a ring under the canonical Tendy.
//!
//! `assets/tendy.png` is the bundle's canonical atlas scaled uniformly to a quarter (60×64 frames),
//! as the manifest's `rendering` rule allows:
//! `magick backlog/tendy-companion/animation-sprites/bundle/tendy-canonical.png -scale 25% -strip assets/tendy.png`.
//! `sprite.css` is generated from the manifest; `tests/face.rs` holds the generator and fails when
//! either drifts.

use dioxus::prelude::*;
use tend_view::{Dot, Pose, Resolved};

const TENDY: Asset = asset!("/assets/tendy.png");

/// The face's layout, ring and dot, then the generated pose keyframes.
pub(crate) const SHEETS: [&str; 2] = [include_str!("face.css"), include_str!("sprite.css")];

/// Named "<callsign>, <scarf>, <word>" for screen readers, so colour is never the only signal.
/// `scarf_slot` is the kit's station palette slot (1–6); any other slot draws a grey ring.
#[component]
pub fn Face(callsign: String, scarf: String, scarf_slot: u8, resolved: Resolved) -> Element {
    let label = [callsign.as_str(), scarf.as_str(), resolved.word.as_str()].into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join(", ");
    let ring = match scarf_slot {
        1..=6 => format!("var(--color-station-{scarf_slot}-mark)"),
        _ => "var(--color-line-strong)".to_owned(),
    };
    rsx! {
        span { "data-face": "", role: "img", aria_label: "{label}", "data-pose": pose_name(resolved.pose), style: "--scarf: {ring}",
            span { "data-sprite": "", style: "background-image: url({TENDY})" }
            if resolved.dot != Dot::None {
                span { "data-state-dot": dot_name(resolved.dot) }
            }
        }
    }
}

fn pose_name(pose: Pose) -> &'static str {
    match pose {
        Pose::Working => "working",
        Pose::Attentive => "attentive",
        Pose::Presenting => "presenting",
        Pose::Quiet => "quiet",
    }
}

/// A dot as the sheets select it.
pub(crate) fn dot_name(dot: Dot) -> &'static str {
    match dot {
        Dot::None => "none",
        Dot::You => "you",
        Dot::Stall => "stall",
    }
}
