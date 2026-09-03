//! The Tend mobile shell: one webview that opens the launcher page bundled
//! here, which then navigates itself to the Mac daemon's phone app. The shell
//! owns two native abilities: the camera reads the desktop's pairing QR, and
//! iOS launch URLs select an already-enrolled machine route. The latter is a
//! one-shot handoff; durable route state remains in the webview.

use std::sync::Mutex;

use tauri::State;

#[cfg(target_os = "ios")]
use tauri::{Emitter, Manager};

#[cfg(target_os = "ios")]
const OPENED_URL_EVENT: &str = "tend-opened-url";

#[derive(Default)]
struct OpenedUrl(Mutex<Option<String>>);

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    let app = builder
        .manage(OpenedUrl::default())
        .invoke_handler(tauri::generate_handler![take_opened_url])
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
