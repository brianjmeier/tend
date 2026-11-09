//! The window's own picture of a part of itself: WebKit's snapshot of a rect of the page, as a PNG
//! (salvaged from `native/tend-shell/src/desktop/page_capture.rs`).

use dioxus::desktop::DesktopContext;
use futures::channel::oneshot;

use crate::capture::{Camera, Rect};
use crate::catalog::conversation::composer::Call;

/// The tallest or widest picture WebKit is asked for.
const MOST: f64 = 16_384.0;

/// A rect WebKit can take: finite, at least a pixel and at most [`MOST`] on each side.
fn checked(rect: Rect) -> Result<Rect, String> {
    let sides = [rect.width, rect.height];
    if [rect.x, rect.y].iter().chain(sides.iter()).any(|value| !value.is_finite()) || sides.iter().any(|side| *side < 1.0 || *side > MOST) {
        return Err(format!("a capture needs a rect at least a pixel and at most {MOST} pixels on each side"));
    }
    Ok(rect)
}

/// The desktop window's camera.
pub struct WindowCamera {
    pub window: DesktopContext,
}

impl Camera for WindowCamera {
    fn shoot(&self, rect: Rect) -> Call<'_, Vec<u8>> {
        Box::pin(async move {
            let (answer, answered) = oneshot::channel();
            snapshot(&self.window, rect, answer);
            answered.await.map_err(|_| "WebKit dropped the snapshot before it answered".to_owned())?
        })
    }
}

#[cfg(target_os = "macos")]
fn snapshot(window: &DesktopContext, rect: Rect, answer: oneshot::Sender<Result<Vec<u8>, String>>) {
    use std::sync::Mutex;

    use block2::RcBlock;
    use dioxus::desktop::wry::WebViewExtMacOS;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_core_foundation::{CGPoint, CGRect, CGSize};
    use objc2_foundation::{MainThreadMarker, NSDictionary, NSError, NSNumber};
    use objc2_web_kit::WKSnapshotConfiguration;

    let answer = Mutex::new(Some(answer));
    let reply = move |result: Result<Vec<u8>, String>| {
        if let Some(sender) = answer.lock().ok().and_then(|mut held| held.take()) {
            let _ = sender.send(result);
        }
    };
    let Some(main) = MainThreadMarker::new() else {
        reply(Err("the capture ran off the main thread".to_owned()));
        return;
    };
    let webview = window.webview.webview();
    // SAFETY: on the main thread, on the webview this window holds, as AppKit asks.
    let (zoom, configuration) = unsafe { (webview.pageZoom(), WKSnapshotConfiguration::new(main)) };
    let rect = match checked(Rect { x: rect.x * zoom, y: rect.y * zoom, width: rect.width * zoom, height: rect.height * zoom }) {
        Ok(rect) => rect,
        Err(why) => return reply(Err(why)),
    };
    let backing = webview.window().map_or(1.0, |window| window.backingScaleFactor());
    // SAFETY: as above; the rect is finite and in the window's points.
    unsafe {
        configuration.setRect(CGRect::new(CGPoint::new(rect.x, rect.y), CGSize::new(rect.width, rect.height)));
        // shortcut: a picture at one pixel a point, half a Retina screen's; take the backing scale when an agent needs the finer one.
        configuration.setSnapshotWidth(Some(&NSNumber::new_f64(rect.width / backing)));
    }
    let done = RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
        // SAFETY: WebKit hands either an image or an error, each valid for this call.
        let png = unsafe { image.as_ref() }
            .and_then(|image| image.TIFFRepresentation())
            .and_then(|tiff| NSBitmapImageRep::imageRepWithData(&tiff))
            // SAFETY: an empty properties dictionary is what AppKit's PNG writer takes.
            .and_then(|bitmap| unsafe { bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) })
            .map(|data| data.to_vec());
        reply(png.ok_or_else(|| {
            // SAFETY: as above.
            let said = unsafe { error.as_ref() }.map(|error| error.localizedDescription().to_string());
            said.map_or_else(|| "WebKit took no snapshot".to_owned(), |said| format!("WebKit took no snapshot: {said}"))
        }));
    });
    // SAFETY: on the main thread; the block lives until WebKit calls it.
    unsafe { webview.takeSnapshotWithConfiguration_completionHandler(Some(&configuration), &done) };
}

#[cfg(not(target_os = "macos"))]
fn snapshot(_window: &DesktopContext, _rect: Rect, answer: oneshot::Sender<Result<Vec<u8>, String>>) {
    let _ = answer.send(Err("boards are captured on macOS only".to_owned()));
}
