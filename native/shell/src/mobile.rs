use tauri::{
    Manager, RunEvent, WebviewUrl, WebviewWindowBuilder,
    utils::config::BackgroundThrottlingPolicy,
    webview::{PermissionKind, PermissionResponse},
};

use crate::{
    page::{FRAMES_SCRIPT, MAIN, PAGE, own_page},
    phone::{Opened, phone},
};

fn camera_only<R: tauri::Runtime>(_: tauri::Webview<R>, kind: PermissionKind) -> PermissionResponse {
    match kind {
        PermissionKind::Camera => PermissionResponse::Allow,
        _ => PermissionResponse::Deny,
    }
}

#[cfg(target_os = "ios")]
static APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

#[cfg(target_os = "ios")]
#[unsafe(no_mangle)]
pub extern "C" fn tend_sending_paused(paused: bool) {
    if let Some(page) = APP.get().and_then(|app| app.get_webview_window(MAIN)) {
        let event = if paused { "tend-pause-sending" } else { "tend-resume-sending" };
        if let Err(error) = page.eval(format!("window.dispatchEvent(new Event('{event}'))")) {
            eprintln!("Tend could not tell the page about {event}: {error}");
        }
    }
}

#[tauri::mobile_entry_point]
fn run() {
    let built = phone(tauri::Builder::default())
        .setup(|app| {
            #[cfg(target_os = "ios")]
            APP.get_or_init(|| app.handle().clone());
            // iOS pauses a hidden page before the app itself, and the page is what sends.
            WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App(PAGE.into())).background_throttling(BackgroundThrottlingPolicy::Disabled).on_navigation(own_page).on_permission_request(camera_only).initialization_script_for_all_frames(FRAMES_SCRIPT).build()?;
            Ok(())
        })
        .build(tauri::generate_context!());
    match built {
        Ok(app) => app.run(|app, event| {
            if let RunEvent::Opened { urls } = event {
                app.state::<Opened>().keep(urls);
            }
        }),
        Err(error) => eprintln!("Tend did not start: {error}"),
    }
}
