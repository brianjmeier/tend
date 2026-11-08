//! A Tendy's face: its scarf's edition of the sprite in its pose, and a dot at its top right when the
//! person is needed. The state arrives resolved (`tend_view::resolve`); the face picks no pose or word
//! of its own.
//!
//! `build-editions.py` (backlog/tendy-companion/animation-sprites) writes `assets/tendy-*.png`, each
//! the bundle's atlas scaled uniformly to a quarter (60x64 frames, 30x32 on the page), and the sheet's
//! route serves them. `sprite.css` is generated from the manifest; `tests/face.rs` holds the generator
//! and fails when either drifts.

use dioxus::prelude::*;
use tend_view::{Dot, Pose, Resolved};
use tend_wire::next::ScarfInfo;

use crate::kit::tip::{Shows, Tip};

/// The face's layout and dot, then the generated pose keyframes.
pub(crate) const SHEETS: [&str; 2] = [include_str!("face.css"), include_str!("sprite.css")];

/// Which atlas a face wears. Slots 1 to 7 are the palette's, Blue is Home's alone, and Grey is a scarf
/// with no edition.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Edition {
    Sage,
    Lavender,
    Ochre,
    Rose,
    Teal,
    Indigo,
    Berry,
    Blue,
    Grey,
}

impl Edition {
    /// The edition of a palette slot; any other slot has none.
    #[must_use]
    pub fn of_slot(slot: u8) -> Edition {
        match slot {
            1 => Edition::Sage,
            2 => Edition::Lavender,
            3 => Edition::Ochre,
            4 => Edition::Rose,
            5 => Edition::Teal,
            6 => Edition::Indigo,
            7 => Edition::Berry,
            _ => Edition::Grey,
        }
    }

    /// What a scarf wears: Home's is blue, a code-only scarf has none, and the rest wear their slot.
    #[must_use]
    pub fn of(scarf: &ScarfInfo) -> Edition {
        match (scarf.id.as_str(), scarf.code_only) {
            ("home", _) => Edition::Blue,
            (_, true) => Edition::Grey,
            _ => Edition::of_slot(scarf.slot),
        }
    }

    fn name(self) -> &'static str {
        match self {
            Edition::Sage => "sage",
            Edition::Lavender => "lavender",
            Edition::Ochre => "ochre",
            Edition::Rose => "rose",
            Edition::Teal => "teal",
            Edition::Indigo => "indigo",
            Edition::Berry => "berry",
            Edition::Blue => "blue",
            Edition::Grey => "grey",
        }
    }
}

const ATLASES: [(&str, &[u8]); 8] = [
    ("/tendy-sage.png", include_bytes!("../../assets/tendy-sage.png")),
    ("/tendy-lavender.png", include_bytes!("../../assets/tendy-lavender.png")),
    ("/tendy-ochre.png", include_bytes!("../../assets/tendy-ochre.png")),
    ("/tendy-rose.png", include_bytes!("../../assets/tendy-rose.png")),
    ("/tendy-teal.png", include_bytes!("../../assets/tendy-teal.png")),
    ("/tendy-indigo.png", include_bytes!("../../assets/tendy-indigo.png")),
    ("/tendy-berry.png", include_bytes!("../../assets/tendy-berry.png")),
    ("/tendy-blue.png", include_bytes!("../../assets/tendy-blue.png")),
];

/// The atlas the sheet's route serves at `path`.
#[must_use]
pub fn atlas(path: &str) -> Option<&'static [u8]> {
    ATLASES.iter().find(|(served, _)| *served == path).map(|(_, bytes)| *bytes)
}

/// A build dx bundles, the web's or the phone's, has no sheet route: dx serves the atlases, and this
/// points each edition at them over the sheet's rule. Any other build draws nothing here.
#[component]
pub fn BundledAtlases() -> Element {
    #[cfg(any(feature = "web", feature = "phone"))]
    {
        let served = [
            ("sage", asset!("/assets/tendy-sage.png")),
            ("lavender", asset!("/assets/tendy-lavender.png")),
            ("ochre", asset!("/assets/tendy-ochre.png")),
            ("rose", asset!("/assets/tendy-rose.png")),
            ("teal", asset!("/assets/tendy-teal.png")),
            ("indigo", asset!("/assets/tendy-indigo.png")),
            ("berry", asset!("/assets/tendy-berry.png")),
            ("blue", asset!("/assets/tendy-blue.png")),
            ("grey", asset!("/assets/tendy-indigo.png")),
        ];
        let rules: String =
            served.iter().map(|(edition, atlas)| format!("[data-edition=\"{edition}\"] > [data-sprite] {{ background-image: url(\"{atlas}\"); }}\n")).collect();
        rsx! { style { {rules} } }
    }
    #[cfg(not(any(feature = "web", feature = "phone")))]
    {
        rsx! {}
    }
}

/// Named "<callsign>, <scarf>, <word>" for screen readers, so colour is never the only signal.
#[component]
pub fn Face(callsign: String, scarf: String, edition: Edition, resolved: Resolved) -> Element {
    let label = [callsign.as_str(), scarf.as_str(), resolved.word.as_str()].into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join(", ");
    rsx! {
        Tip { words: label.clone(), keys: None, shows: Shows::Always,
            press: move |tipped: Vec<Attribute>| rsx! {
                span { "data-face": "", role: "img", aria_label: "{label}", "data-pose": pose_name(resolved.pose), "data-edition": edition.name(), ..tipped,
                    span { "data-sprite": "" }
                    if resolved.dot != Dot::None {
                        span { "data-state-dot": dot_name(resolved.dot) }
                    }
                }
            },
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
