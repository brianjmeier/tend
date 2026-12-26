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

#[tauri::mobile_entry_point]
fn run() {
    let built = phone(tauri::Builder::default())
        .setup(|app| {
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
