//! The Tend mobile shell: one webview that opens the launcher page bundled
//! here, which then navigates itself to the Mac daemon's phone app. The shell
//! owns three native abilities: the camera reads the desktop's pairing QR;
//! iOS launch URLs select an already-enrolled machine route (a one-shot
//! handoff — durable route state remains in the webview); and the sealed
//! line (`line`, `proxy`): a local door on 127.0.0.1 that answers the
//! webview from an end-to-end sealed pipe to the Mac, so nothing between
//! the phone and the Mac reads a byte.

pub mod line;
pub mod proxy;
pub mod seal;

use std::sync::Arc;

use tauri::State;

#[cfg(target_os = "ios")]
use tauri::{Emitter, Manager};

#[cfg(target_os = "ios")]
const OPENED_URL_EVENT: &str = "tend-opened-url";

#[derive(Default)]
struct OpenedUrl(std::sync::Mutex<Option<String>>);

impl OpenedUrl {
    #[cfg(any(target_os = "ios", test))]
    fn replace(&self, url: String) {
        if let Ok(mut opened) = self.0.lock() {
            *opened = Some(url);
        }
    }

    fn take(&self) -> Option<String> {
        self.0.lock().ok()?.take()
    }
}

#[tauri::command]
fn take_opened_url(opened: State<'_, OpenedUrl>) -> Option<String> {
    opened.take()
}

/// The keeper the shell holds, and the door in front of it.
#[derive(Default)]
pub struct Held(tokio::sync::Mutex<Option<(Arc<line::LineKeeper>, proxy::LocalDoor)>>);

impl Held {
    /// Hold this line and door, closing whatever was held before.
    async fn hold(&self, next: Option<(Arc<line::LineKeeper>, proxy::LocalDoor)>) {
        let mut slot = self.0.lock().await;
        if let Some((keeper, door)) = slot.take() {
            door.close();
            keeper.close().await;
        }
        *slot = next;
    }
}

/// Keep a sealed line to the first of `lines` that answers under
/// `fingerprint`, behind a local door. Answers the door's URL —
/// `http://127.0.0.1:<port>/` — for the webview to navigate to. The first
/// dial happens here, so a home that is not there is refused now, with
/// its reason; later drops are redialed behind the door on demand.
#[tauri::command]
async fn open_line(held: State<'_, Held>, lines: Vec<String>, fingerprint: String) -> Result<String, String> {
    let keeper = Arc::new(line::LineKeeper::new(lines, fingerprint));
    keeper.line().await.map_err(|error| error.to_string())?;
    let door = proxy::open(keeper.clone()).await.map_err(|error| error.to_string())?;
    let answer = door.url();
    held.hold(Some((keeper, door))).await;
    Ok(answer)
}

/// Whether the kept line is up right now; false between a drop and the
/// next request's redial.
#[tauri::command]
async fn line_alive(held: State<'_, Held>) -> Result<bool, String> {
    let slot = held.0.lock().await;
    match slot.as_ref() {
        Some((keeper, _)) => Ok(keeper.alive().await),
        None => Ok(false),
    }
}

#[tauri::command]
async fn close_line(held: State<'_, Held>) -> Result<(), String> {
    held.hold(None).await;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    /* One handler carries every command: a second `invoke_handler` would
       replace the first, not add to it. */
    let builder = tauri::Builder::default()
        .manage(Held::default())
        .manage(OpenedUrl::default())
        .invoke_handler(tauri::generate_handler![open_line, line_alive, close_line, take_opened_url]);
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    let app = builder
        .build(tauri::generate_context!())
        .expect("the Tend mobile shell could not start");
    #[cfg(target_os = "ios")]
    app.run(|app, event| {
        if let tauri::RunEvent::Opened { urls } = event {
            if let Some(url) = urls.into_iter().next() {
                let url = url.to_string();
                app.state::<OpenedUrl>().replace(url.clone());
                let _ = app.emit(OPENED_URL_EVENT, url);
            }
        }
    });
    #[cfg(not(target_os = "ios"))]
    app.run(|_, _| {});
}

#[cfg(test)]
mod tests {
    use super::OpenedUrl;

    #[test]
    fn an_opened_url_is_consumed_once() {
        let opened = OpenedUrl::default();
        opened.replace("tend://open?url=machine".to_owned());
        assert_eq!(opened.take().as_deref(), Some("tend://open?url=machine"));
        assert_eq!(opened.take(), None);
    }
}
