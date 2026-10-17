use base64::Engine as _;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct CaptureRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Debug, Serialize)]
pub struct PageShot {
    png: String,
    width: u32,
    height: u32,
}

const CAPTURE_MAX_SIDE: f64 = 16_384.0;

fn checked(rect: CaptureRect) -> Result<CaptureRect, String> {
    let sides = [rect.width, rect.height];
    if [rect.x, rect.y].iter().chain(sides.iter()).any(|value| !value.is_finite())
        || sides.iter().any(|side| *side < 1.0 || *side > CAPTURE_MAX_SIDE)
    {
        return Err(format!("A page capture needs a finite rectangle at least one pixel and at most {CAPTURE_MAX_SIDE} pixels wide and tall."));
    }
    Ok(rect)
}

fn unshot(reason: Option<String>) -> String {
    match reason {
        Some(reason) => format!("WebKit took no snapshot of the page: {reason}"),
        None => "WebKit took no snapshot of the page.".to_string(),
    }
}

fn shot_of(png: Vec<u8>, width: i64, height: i64) -> Result<PageShot, String> {
    let side = |value: i64| u32::try_from(value).ok().filter(|side| *side > 0);
    match (side(width), side(height)) {
        (Some(width), Some(height)) => Ok(PageShot { png: base64::engine::general_purpose::STANDARD.encode(png), width, height }),
        _ => Err("The page capture came back without pixels.".to_string()),
    }
}

#[cfg(target_os = "macos")]
fn snapshot(webview: tauri::webview::PlatformWebview, rect: CaptureRect, answer: tokio::sync::oneshot::Sender<Result<PageShot, String>>) {
    use block2::RcBlock;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_core_foundation::{CGPoint, CGRect, CGSize};
    use objc2_foundation::{MainThreadMarker, NSDictionary, NSError, NSNumber};
    use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};
    use std::sync::Mutex;

    let answer = Mutex::new(Some(answer));
    let reply = move |result: Result<PageShot, String>| {
        if let Some(sender) = answer.lock().ok().and_then(|mut held| held.take()) {
            sender.send(result).ok();
        }
    };
    let Some(main_thread) = MainThreadMarker::new() else {
        reply(Err("The page capture ran off the main thread.".to_string()));
        return;
    };
    let view = unsafe { &*webview.inner().cast::<WKWebView>() };
    let zoom = unsafe { view.pageZoom() };
    let backing = view.window().map_or(1.0, |window| window.backingScaleFactor());
    let configuration = unsafe { WKSnapshotConfiguration::new(main_thread) };
    unsafe {
        configuration.setRect(CGRect::new(CGPoint::new(rect.x * zoom, rect.y * zoom), CGSize::new(rect.width * zoom, rect.height * zoom)));
        configuration.setSnapshotWidth(Some(&NSNumber::new_f64(rect.width * zoom / backing)));
    }
    let done = RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
        let encoded = unsafe { image.as_ref() }
            .and_then(|image| image.TIFFRepresentation())
            .and_then(|tiff| NSBitmapImageRep::imageRepWithData(&tiff))
            .and_then(|bitmap| {
                let png = unsafe { bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) }?;
                Some((png.to_vec(), bitmap.pixelsWide() as i64, bitmap.pixelsHigh() as i64))
            });
        reply(match encoded {
            Some((png, width, height)) => shot_of(png, width, height),
            None => Err(unshot(unsafe { error.as_ref() }.map(|error| error.localizedDescription().to_string()))),
        });
    });
    unsafe { view.takeSnapshotWithConfiguration_completionHandler(Some(&configuration), &done) };
}

#[cfg(not(target_os = "macos"))]
fn snapshot(_webview: tauri::webview::PlatformWebview, _rect: CaptureRect, answer: tokio::sync::oneshot::Sender<Result<PageShot, String>>) {
    answer.send(Err("Pages are captured on macOS only.".to_string())).ok();
}

#[tauri::command]
pub async fn native_capture_page(window: tauri::WebviewWindow, rect: CaptureRect) -> Result<PageShot, String> {
    let rect = checked(rect)?;
    let (answer, answered) = tokio::sync::oneshot::channel();
    window
        .with_webview(move |webview| snapshot(webview, rect, answer))
        .map_err(|error| error.to_string())?;
    answered.await.map_err(|_| "The page capture was dropped before it answered.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_capture_rectangle_must_be_finite_and_have_area() {
        let rect = |x: f64, width: f64| CaptureRect { x, y: 0.0, width, height: 10.0 };
        assert!(checked(rect(4.0, 744.0)).is_ok());
        assert!(checked(rect(f64::NAN, 744.0)).is_err());
        assert!(checked(rect(4.0, 0.0)).is_err());
        assert!(checked(rect(4.0, 20_000.0)).is_err());
    }

    #[test]
    fn a_shot_is_base64_png_bytes_with_its_pixel_size() {
        let shot = shot_of(vec![137, 80, 78, 71], 744, 900).expect("a shot");
        assert_eq!((shot.png.as_str(), shot.width, shot.height), ("iVBORw==", 744, 900));
        assert!(shot_of(vec![1], 0, 900).is_err());
    }

    #[test]
    fn a_missing_snapshot_names_what_webkit_said() {
        assert_eq!(unshot(Some("The view is hidden.".to_string())), "WebKit took no snapshot of the page: The view is hidden.");
        assert_eq!(unshot(None), "WebKit took no snapshot of the page.");
    }
}
