//! The phone's screens before a board, drawn as `11-platform`'s Pairing: Scan, the camera, and the
//! one line a phone of another build reads.

use dioxus::prelude::*;
use tend_view::{Dot, Pose, Resolved};

use crate::catalog::garden_card::Glyph;
use crate::face::{Edition, Face};

const QR: &str = "M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM19 19h2v2h-2zM15 19h1M21 15v1";
const CROSS: &str = "M6 6l12 12M18 6L6 18";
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
                    {busy.clone().unwrap_or_else(|| "Scan".to_owned())}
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
