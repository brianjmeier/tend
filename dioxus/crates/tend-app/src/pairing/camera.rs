//! The real scanner: the phone app's own webview opens the camera (`getUserMedia`) into the
//! [`Viewfinder`], sends each frame's luma back, and `quircs` reads the invitation from it.

use std::sync::Arc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use dioxus::document::Eval;
use dioxus::prelude::*;
use futures::StreamExt;
use futures::channel::{mpsc, oneshot};
use futures::future::{self, BoxFuture, Either};
use serde::Deserialize;

use super::{Invitation, Scanner};

/// Opens the back camera into the viewfinder and sends a frame's luma, base64, a few times a
/// second, each only once Rust asked for the next; any word other than `next` stops the camera.
const SCAN_JS: &str = r#"
const video = document.querySelector("video[data-scan]");
if (!video) { dioxus.send({ refused: "NoViewfinder" }); return; }
let stream;
try {
  stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } });
} catch (error) { dioxus.send({ refused: (error && error.name) || "Error" }); return; }
video.srcObject = stream;
await video.play().catch(() => {});
const canvas = document.createElement("canvas");
const context = canvas.getContext("2d", { willReadFrequently: true });
try {
  for (;;) {
    await new Promise((done) => setTimeout(done, 250));
    const width = video.videoWidth, height = video.videoHeight;
    if (!width || !height) continue;
    canvas.width = width; canvas.height = height;
    context.drawImage(video, 0, 0, width, height);
    const rgba = context.getImageData(0, 0, width, height).data;
    const luma = new Uint8Array(width * height);
    for (let i = 0; i < luma.length; i++) luma[i] = (rgba[4 * i] * 77 + rgba[4 * i + 1] * 150 + rgba[4 * i + 2] * 29) >> 8;
    let text = "";
    for (let i = 0; i < luma.length; i += 0x8000) text += String.fromCharCode.apply(null, luma.subarray(i, i + 0x8000));
    dioxus.send({ frame: { width, height, luma: btoa(text) } });
    if ((await dioxus.recv()) !== "next") break;
  }
} finally {
  stream.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
}
"#;

/// What the webview sends: a frame, or the name of the error that kept the camera shut.
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Seen {
    Frame { width: usize, height: usize, luma: String },
    Refused(String),
}

/// The first Tend invitation a camera frame of `width` × `height` luma pixels shows, as its text.
/// A frame whose pixels do not fill its size reads nothing.
pub fn read_frame(width: usize, height: usize, luma: &[u8]) -> Option<String> {
    if width.checked_mul(height) != Some(luma.len()) || luma.is_empty() {
        return None;
    }
    let mut quirc = quircs::Quirc::default();
    quirc
        .identify(width, height, luma)
        .filter_map(|code| code.ok()?.decode().ok())
        .filter_map(|data| String::from_utf8(data.payload).ok())
        .find(|text| Invitation::read(text).is_some())
}

/// The camera's refusal, by the name the webview gave it, in the person's words.
fn refused_words(name: &str) -> String {
    match name {
        "NotAllowedError" | "SecurityError" => "Tend may not use the camera. Allow it in this phone's settings, then scan again.".to_owned(),
        "NotFoundError" | "OverconstrainedError" => "This phone has no camera Tend can use.".to_owned(),
        "NotReadableError" => "Another app is using the camera. Close it, then scan again.".to_owned(),
        other => format!("The camera did not start ({other})."),
    }
}

/// Tells the webview to stop the camera however the scan ends.
struct StopOnDrop(Eval);

impl Drop for StopOnDrop {
    fn drop(&mut self) {
        // The webview may already have stopped on its own; nothing is left to tell it then.
        let _ = self.0.send("stop");
    }
}

async fn scan_camera() -> Result<String, String> {
    let mut eval = StopOnDrop(document::eval(SCAN_JS));
    loop {
        match eval.0.recv::<Seen>().await.map_err(|error| format!("the camera stopped: {error}"))? {
            Seen::Refused(name) => return Err(refused_words(&name)),
            Seen::Frame { width, height, luma } => {
                if let Some(text) = STANDARD.decode(luma).ok().and_then(|luma| read_frame(width, height, &luma)) {
                    return Ok(text);
                }
                eval.0.send("next").map_err(|error| format!("the camera stopped: {error}"))?;
            }
        }
    }
}

type Ask = oneshot::Sender<Result<String, String>>;

/// A [`Scanner`] over the webview's camera. Its scans run on the Dioxus runtime of the component
/// that made it (the webview's eval is not `Send`); once that component is gone, a scan says so.
pub struct CameraScanner(mpsc::UnboundedSender<Ask>);

impl Scanner for CameraScanner {
    fn scan(&self) -> BoxFuture<'_, Result<String, String>> {
        let (ask, answer) = oneshot::channel();
        let sent = self.0.unbounded_send(ask);
        Box::pin(async move {
            sent.map_err(|_| CLOSED.to_owned())?;
            answer.await.map_err(|_| CLOSED.to_owned())?
        })
    }
}

const CLOSED: &str = "the scan screen closed";

/// The camera scanner for this component's webview; draw a [`Viewfinder`] beside it. A scan
/// dropped before it reads a code stops the camera.
pub fn use_camera_scanner() -> Arc<dyn Scanner> {
    use_hook(|| {
        let (asks, mut asked) = mpsc::unbounded::<Ask>();
        spawn(async move {
            while let Some(mut ask) = asked.next().await {
                let read = std::pin::pin!(scan_camera());
                if let Either::Right((read, _)) = future::select(ask.cancellation(), read).await {
                    // The scan was dropped if this answer has no one waiting for it.
                    let _ = ask.send(read);
                }
            }
        });
        Arc::new(CameraScanner(asks)) as Arc<dyn Scanner>
    })
}

/// Where the camera shows while a scan runs.
#[component]
pub fn Viewfinder() -> Element {
    rsx! {
        video { "data-scan": "", autoplay: true, playsinline: true, muted: true, "aria-label": "Camera, pointed at the code Tend shows" }
    }
}
