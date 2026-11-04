//! A22 pairing. The Mac shows an invitation as a QR in its "Pair another phone" dialog; the phone
//! scans it, opens N2's sealed line to the home it names and offers the code over that line
//! (`POST /v1/pair`, D17), and keeps the device credential the home mints for every later request.

#[cfg(not(target_arch = "wasm32"))]
mod camera;
#[cfg(not(target_arch = "wasm32"))]
mod line;

use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use dioxus::prelude::*;
use serde::Deserialize;
use tend_wire::r#gen::types::GatewayStatus;
use tend_world::{Clock, Timers};

use crate::catalog::conversation::composer::Call;
use crate::catalog::garden_card::Glyph;

#[cfg(not(target_arch = "wasm32"))]
pub use camera::{CameraScanner, Viewfinder, read_frame, use_camera_scanner};
#[cfg(not(target_arch = "wasm32"))]
pub use line::{FakeScanner, PairRefusal, Paired, Scanner, pair, pair_with};

/// How often an open dialog asks whether a phone has paired.
const PAIRED_YET_EVERY: Duration = Duration::from_secs(2);

/// What the QR carries: the doors to the home, nearest first, the home's seal fingerprint, and the
/// one-use code the home showed.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Invitation {
    pub doors: Vec<String>,
    pub fingerprint: String,
    pub code: String,
}

impl Invitation {
    /// The invitation a home's gateway status offers: none while access is off, no code shows, or
    /// the home has no door a phone can reach.
    pub fn of(status: &GatewayStatus) -> Option<Invitation> {
        let code = status.code.as_ref().filter(|_| status.enabled)?;
        let fingerprint = status.fingerprint.clone()?;
        let doors: Vec<String> = status.lines.iter().map(|line| line.url.clone()).collect();
        (!doors.is_empty()).then(|| Invitation { doors, fingerprint, code: code.code.clone() })
    }

    /// The QR's text.
    pub fn text(&self) -> String {
        serde_json::json!({ "tend": "pair", "doors": self.doors, "fingerprint": self.fingerprint, "code": self.code }).to_string()
    }

    /// Reads a QR's text; `None` for anything that is not a Tend invitation.
    pub fn read(text: &str) -> Option<Invitation> {
        let mut value: serde_json::Value = serde_json::from_str(text).ok()?;
        (value.as_object_mut()?.remove("tend")? == "pair").then_some(())?;
        let invitation: Invitation = serde_json::from_value(value).ok()?;
        (!invitation.doors.is_empty() && !invitation.fingerprint.is_empty() && !invitation.code.is_empty()).then_some(invitation)
    }
}

/// The invitation as a QR, an SVG image's `src`.
fn qr_src(invitation: &Invitation) -> Option<String> {
    let code = qrcode::QrCode::new(invitation.text()).ok()?;
    let svg = code.render::<qrcode::render::svg::Color<'_>>().min_dimensions(240, 240).build();
    Some(format!("data:image/svg+xml;base64,{}", STANDARD.encode(svg)))
}

/// The home's side of pairing, as the Mac's Settings presses it.
pub trait PhoneDoor {
    /// A fresh one-use code, with phone access turned on if it was off, and the gateway as it is then.
    fn invite(&self) -> Call<'_, GatewayStatus>;
    /// The gateway as it is now.
    fn status(&self) -> Call<'_, GatewayStatus>;
}

/// The "Pair another phone" dialog: the home's invitation as a QR, or why there is none.
#[component]
pub fn PairPhone(status: GatewayStatus, children: Element) -> Element {
    let invitation = Invitation::of(&status);
    let qr = invitation.as_ref().and_then(qr_src);
    let why = match (&invitation, &qr) {
        (Some(_), Some(_)) => None,
        (Some(_), None) => Some("This invitation is too long to draw as a code."),
        (None, _) if !status.enabled => Some("Phone access is off. Turn it on to pair a phone."),
        (None, _) if status.code.is_none() => Some("No pairing code is showing."),
        (None, _) => Some("Tend at home has no door a phone can reach yet."),
    };
    rsx! {
        div { role: "dialog", aria_modal: "true", "aria-labelledby": "pair-phone-title", "data-dialog": "", "data-pair-phone": "",
            h3 { id: "pair-phone-title", "Pair another phone" }
            if let (Some(invitation), Some(src)) = (&invitation, &qr) {
                div { "data-pair-plate": "",
                    img { "data-pair-qr": "", src: "{src}", alt: "Pairing code {invitation.code}" }
                }
                p { "Scan with the Tend app. It expires after one use." }
            }
            if let Some(why) = why {
                p { role: "status", "{why}" }
            }
            {children}
        }
    }
}

/// Settings' dialog over the home: a code on opening and on New code, closing itself once the
/// phone it invited has paired.
#[component]
pub fn PairDialog(on_close: EventHandler<()>) -> Element {
    let door = use_context::<Rc<dyn PhoneDoor>>();
    let clock = try_use_context::<Arc<dyn Clock>>();
    let timers = try_use_context::<Arc<dyn Timers>>();
    let mut shown = use_signal(|| None::<GatewayStatus>);
    let mut refused = use_signal(|| None::<String>);
    let mut asking = use_signal(|| false);
    let inviting = door.clone();
    let invite = use_callback(move |()| {
        let door = inviting.clone();
        asking.set(true);
        spawn(async move {
            match door.invite().await {
                Ok(status) => {
                    refused.set(None);
                    shown.set(Some(status));
                }
                Err(why) => refused.set(Some(why)),
            }
            asking.set(false);
        });
    });
    use_hook(|| invite.call(()));
    use_future(move || {
        let (door, clock, timers) = (door.clone(), clock.clone(), timers.clone());
        async move {
            let (Some(clock), Some(timers)) = (clock, timers) else { return };
            loop {
                timers.sleep_until(clock.now() + PAIRED_YET_EVERY).await;
                let before = shown.peek().as_ref().map(|status| status.devices.len());
                if let (Some(before), Ok(now)) = (before, door.status().await)
                    && now.devices.len() > before
                {
                    return on_close.call(());
                }
            }
        }
    });
    let refusal = rsx! {
        if let Some(why) = refused() {
            p { role: "alert", "data-refused": "", "{why}" }
        }
    };
    let close = rsx! {
        button { r#type: "button", "data-btn": "quiet", autofocus: true, onclick: move |_| on_close.call(()),
            Glyph { d: "M6 6l12 12M18 6L6 18" }
            "Close"
        }
    };
    rsx! {
        div { "data-scrim": "",
            onkeydown: move |event| {
                if event.key() == Key::Escape {
                    event.stop_propagation();
                    on_close.call(());
                }
            },
            match shown() {
                Some(status) => rsx! {
                    PairPhone { status,
                        {refusal}
                        div { "data-dialog-acts": "",
                            {close}
                            button { r#type: "button", "data-btn": "", "data-new-code": "", disabled: asking(), onclick: move |_| invite.call(()),
                                Glyph { d: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" }
                                "New code"
                            }
                        }
                    }
                },
                None => rsx! {
                    div { role: "dialog", aria_modal: "true", aria_label: "Pair another phone", "data-dialog": "",
                        h3 { "Pair another phone" }
                        {refusal}
                        div { "data-dialog-acts": "", {close} }
                    }
                },
            }
        }
    }
}
