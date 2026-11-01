//! A22 pairing. The Mac shows an invitation as a QR in its "Pair another phone" dialog; the phone
//! scans it, opens N2's sealed line to the home it names and offers the code over that line
//! (`POST /v1/pair`, D17), and keeps the device credential the home mints for every later request.

mod camera;

use std::fmt;
use std::sync::Arc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use dioxus::prelude::*;
use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use tend_line::{Deadlines, Dial, Heartbeat, Line, LineConfig, LineFault, Request};
use tend_wire::r#gen::types::GatewayStatus;
use tend_world::{Bytes, World};

pub use camera::{CameraScanner, Viewfinder, read_frame, use_camera_scanner};

/// What the QR carries: the doors to the home, nearest first, the home's seal fingerprint, and the
/// one-use code the home showed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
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

/// The phone's camera reading one QR.
pub trait Scanner: Send + Sync {
    /// The text the camera read, or why it read none (closed, no camera permission), in words.
    fn scan(&self) -> BoxFuture<'_, Result<String, String>>;
}

/// A scanner that reads what it was given.
pub struct FakeScanner(pub Result<String, String>);

impl Scanner for FakeScanner {
    fn scan(&self) -> BoxFuture<'_, Result<String, String>> {
        Box::pin(std::future::ready(self.0.clone()))
    }
}

/// A phone paired with its home: the open line, where the home is, and the device the home minted.
pub struct Paired {
    pub line: Line,
    pub doors: Vec<String>,
    pub fingerprint: String,
    pub device: String,
    /// Sent as `authorization: Bearer <credential>` on every request after the pairing.
    pub credential: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PairRefusal {
    /// The camera read nothing.
    NotScanned(String),
    /// The camera read something that is not a Tend invitation.
    NotAnInvitation,
    /// No door led to the home the invitation names.
    Unreachable(LineFault),
    /// The home refused the code, in its words.
    Refused(String),
    /// The home's answer could not be read.
    Unreadable(String),
}

impl fmt::Display for PairRefusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotScanned(why) => write!(f, "No code was scanned: {why}"),
            Self::NotAnInvitation => f.write_str("That code is not a Tend pairing code. Scan the code Tend shows under Pair another phone."),
            Self::Unreachable(fault) => write!(f, "This phone could not reach Tend at home: {fault}"),
            Self::Refused(why) => f.write_str(why),
            Self::Unreadable(why) => write!(f, "Tend at home answered in a way this app cannot read: {why}"),
        }
    }
}

impl std::error::Error for PairRefusal {}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Minted {
    device_id: String,
    credential: String,
}

/// Scans an invitation, opens the line to the home it names and pairs this phone as `name`.
///
/// # Errors
/// What [`PairRefusal`] names.
pub async fn pair(w: &World, dial: Arc<dyn Dial>, scan: Arc<dyn Scanner>, name: &str) -> Result<Paired, PairRefusal> {
    let text = scan.scan().await.map_err(PairRefusal::NotScanned)?;
    let invitation = Invitation::read(&text).ok_or(PairRefusal::NotAnInvitation)?;
    let cfg = LineConfig {
        doors: invitation.doors.clone(),
        fingerprint: invitation.fingerprint.clone(),
        dial,
        heartbeat: Heartbeat::STANDARD,
        deadlines: Deadlines::STANDARD,
    };
    let line = Line::open(cfg, w).await.map_err(PairRefusal::Unreachable)?;
    let offer = serde_json::json!({ "code": invitation.code, "name": name }).to_string();
    let request = Request {
        method: "POST".to_owned(),
        path: "/v1/pair".to_owned(),
        headers: vec![("content-type".to_owned(), "application/json".to_owned())],
        body: Some(Bytes::from(offer)),
    };
    let mut answer = line.request(request).await.map_err(PairRefusal::Unreachable)?;
    let mut body = Vec::new();
    while let Some(chunk) = answer.body.next().await {
        body.extend_from_slice(&chunk.map_err(PairRefusal::Unreachable)?);
    }
    if answer.status != 200 {
        let words: Option<String> = serde_json::from_slice::<serde_json::Value>(&body)
            .ok()
            .and_then(|refused| refused.pointer("/error/message").and_then(serde_json::Value::as_str).map(str::to_owned));
        return Err(words.map_or_else(|| PairRefusal::Unreadable(format!("status {} with no words", answer.status)), PairRefusal::Refused));
    }
    let minted: Minted = serde_json::from_slice(&body).map_err(|error| PairRefusal::Unreadable(error.to_string()))?;
    Ok(Paired { line, doors: invitation.doors, fingerprint: invitation.fingerprint, device: minted.device_id, credential: minted.credential })
}

/// The invitation as a QR, an SVG image's `src`.
fn qr_src(invitation: &Invitation) -> Option<String> {
    let code = qrcode::QrCode::new(invitation.text()).ok()?;
    let svg = code.render::<qrcode::render::svg::Color<'_>>().min_dimensions(240, 240).build();
    Some(format!("data:image/svg+xml;base64,{}", STANDARD.encode(svg)))
}

/// The "Pair another phone" dialog: the home's invitation as a QR, or why there is none.
#[component]
pub fn PairPhone(status: GatewayStatus) -> Element {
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
        div { role: "dialog", "aria-labelledby": "pair-phone-title", "data-pair-phone": "",
            h2 { id: "pair-phone-title", "Pair another phone" }
            if let (Some(invitation), Some(src)) = (&invitation, &qr) {
                img { "data-pair-qr": "", src: "{src}", alt: "Pairing code {invitation.code}" }
                p { "Scan this with Tend on your phone. The code is {invitation.code}; it works once." }
            }
            if let Some(why) = why {
                p { role: "status", "{why}" }
            }
        }
    }
}
