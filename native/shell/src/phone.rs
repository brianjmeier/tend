use std::sync::{Mutex, PoisonError};

use tauri::{Builder, Runtime, State, Url};

use crate::outside::{link_refusal, openable};

pub const SCHEME: &str = "tend";

pub const KIND: &str = "phone";

pub const LINK_BOUND: usize = 4096;

#[derive(Default)]
pub struct Opened(Mutex<Option<String>>);

impl Opened {
    pub fn keep(&self, urls: Vec<Url>) {
        if let Some(link) = urls.into_iter().rfind(|url| url.scheme() == SCHEME && !matches!(url.host_str(), Some("ask" | "pinned")) && url.as_str().len() <= LINK_BOUND) {
            *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(link.into());
        }
    }

    pub fn take(&self) -> Option<String> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).take()
    }
}

#[tauri::command]
fn shell_kind() -> &'static str {
    KIND
}

#[tauri::command]
fn opened_link(opened: State<'_, Opened>) -> Option<String> {
    opened.take()
}

fn openable_link<'de, D: serde::Deserializer<'de>>(read: D) -> Result<String, D::Error> {
    let href = <String as serde::Deserialize>::deserialize(read)?;
    if openable(&href) { Ok(href) } else { Err(serde::de::Error::custom(link_refusal(&href))) }
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum SurfaceRequest {
    Read,
    Piece { id: String, index: u32, offset: u32, length: u32 },
    Ack { id: String },
    Pin { id: String, name: String },
    Bubble { on: bool },
    Push { on: bool },
    Talked { id: String },
    Assistant,
    Errand { errand: Errand },
    Open {
        #[serde(deserialize_with = "openable_link")]
        href: String,
    },
    Nearby,
    StopNearby,
    Clear,
    Sending { what: String, percent: Option<u8>, pressed: bool },
    Sent { failed: Option<String> },
    Update { page: String },
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Errand {
    Link { url: String },
    App { name: String },
    Message { to: Option<String>, text: String },
    Alarm { hour: u8, minute: u8, label: String },
    Timer { seconds: u32, label: String },
}

#[cfg(target_os = "android")]
#[tauri::command]
async fn phone_surface<R: Runtime>(request: SurfaceRequest, app: tauri::AppHandle<R>) -> Result<serde_json::Value, String> {
    use tauri::Manager;
    app.state::<tauri::plugin::PluginHandle<R>>().run_mobile_plugin_async("surface", request).await.map_err(|error| error.to_string())
}

#[cfg(target_os = "ios")]
type SwiftSurface = unsafe extern "C" fn(*const std::ffi::c_char) -> *mut std::ffi::c_char;

#[cfg(target_os = "ios")]
static SWIFT_SURFACE: std::sync::OnceLock<SwiftSurface> = std::sync::OnceLock::new();

#[cfg(target_os = "ios")]
#[unsafe(no_mangle)]
pub extern "C" fn tend_register_surface(surface: SwiftSurface) {
    SWIFT_SURFACE.get_or_init(|| surface);
}

#[cfg(target_os = "ios")]
#[tauri::command]
async fn phone_surface(request: SurfaceRequest) -> Result<serde_json::Value, String> {
    use std::ffi::{CStr, CString, c_void};
    unsafe extern "C" {
        fn free(ptr: *mut c_void);
    }

    let input = CString::new(serde_json::to_vec(&request).map_err(|error| error.to_string())?).map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        // Swift borrows the input for this call and returns a strdup-owned string.
        let surface = SWIFT_SURFACE.get().ok_or("The phone surface has not started.")?;
        let output = unsafe { surface(input.as_ptr()) };
        if output.is_null() {
            return Err("The phone could not complete the action.".to_string());
        }
        let result = serde_json::from_slice(unsafe { CStr::from_ptr(output) }.to_bytes());
        unsafe { free(output.cast()) };
        let value: serde_json::Value = result.map_err(|error| error.to_string())?;
        match value.get("error").and_then(|s| s.as_str()) {
            Some(why) => Err(why.to_owned()),
            None => Ok(value),
        }
    }).await.map_err(|error| error.to_string())?
}

pub fn phone<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    let builder = builder.manage(Opened::default());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri::plugin::Builder::<R>::new("surface")
        .setup(|app, api| {
            use tauri::Manager;
            app.manage(api.register_android_plugin("dev.tend.window", "SurfacePlugin")?);
            Ok(())
        })
        .build());
    #[cfg(mobile)]
    let builder = builder.invoke_handler(tauri::generate_handler![shell_kind, opened_link, phone_surface]);
    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![shell_kind, opened_link]);
    builder
}
