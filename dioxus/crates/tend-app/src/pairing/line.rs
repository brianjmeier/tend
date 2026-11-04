//! The phone's half of pairing: its camera's read, the sealed line to the home it names, and the
//! device credential the home mints. The web build has no line.

use std::fmt;
use std::sync::Arc;

use futures::future::BoxFuture;
use serde::Deserialize;
use tend_line::{Deadlines, Dial, Heartbeat, Line, LineConfig, LineFault, Request};
use tend_world::{Bytes, World};

use super::Invitation;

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
    pair_with(w, dial, &text, name).await
}

/// Opens the line to the home the QR's `text` names and pairs this phone as `name`.
///
/// # Errors
/// What [`PairRefusal`] names.
pub async fn pair_with(w: &World, dial: Arc<dyn Dial>, text: &str, name: &str) -> Result<Paired, PairRefusal> {
    let invitation = Invitation::read(text).ok_or(PairRefusal::NotAnInvitation)?;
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
