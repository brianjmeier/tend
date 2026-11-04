//! The phone's screens before a board, drawn as `11-platform`'s Pairing: Scan, the camera, and the
//! one line a phone of another build reads.

use dioxus::prelude::*;
use tend_view::{Dot, Pose, Resolved};

use crate::catalog::garden_card::{CROSS, Glyph, QR};
use crate::face::{Edition, Face};

/// A door has no board around it, so it brings the press's and the face's rules itself.
const SHEETS: [&str; 4] = [include_str!("../catalog/regions.css"), crate::face::SHEETS[0], crate::face::SHEETS[1], include_str!("door.css")];

/// A phone with no home: the one thing to do, why the last try did not take, and while a scan runs
/// the camera in `camera`'s place.
#[component]
pub fn PairingDoor(
    refusal: Option<String>,
    busy: Option<String>,
    scanning: bool,
    on_scan: EventHandler<()>,
    on_cancel: EventHandler<()>,
    camera: Element,
) -> Element {
    let waving = Resolved { dot: Dot::None, pose: Pose::Quiet, word: String::new() };
    let scan_words = busy.clone().unwrap_or_else(|| "Scan".to_owned());
    rsx! {
        for sheet in SHEETS {
            style { {sheet} }
        }
        main { "data-phone-door": "",
            if scanning {
                {camera}
                p { "Point the camera at the QR on your Mac." }
                button { r#type: "button", "data-btn": "quiet", onclick: move |_| on_cancel.call(()),
                    Glyph { d: CROSS }
                    "Cancel"
                }
            } else {
                Face { callsign: String::new(), scarf: "Tendy".to_owned(), edition: Edition::Blue, resolved: waving }
                span { "data-wordmark": "", "Tend" }
                p { "Scan the QR Tend shows on your Mac." }
                button { r#type: "button", "data-btn": "", "data-scan-press": "", disabled: busy.is_some(), aria_busy: busy.is_some(), onclick: move |_| on_scan.call(()),
                    Glyph { d: QR }
                    "{scan_words}"
                }
                if let Some(why) = refusal {
                    p { role: "alert", "data-refused": "", "{why}" }
                } else {
                    span { "data-hint": "", "Settings › Phone on your Mac" }
                }
            }
        }
    }
}

/// A phone whose build is not its home's: nothing else works until they match.
#[component]
pub fn PhoneOutdated(sentence: String) -> Element {
    rsx! {
        for sheet in SHEETS {
            style { {sheet} }
        }
        main { "data-phone-door": "", "data-phone-outdated": "",
            span { "data-wordmark": "", "Tend" }
            p { role: "alert", "{sentence}" }
        }
    }
}
