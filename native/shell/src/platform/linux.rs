use std::path::{Path, PathBuf};

use tauri::{AppHandle, Builder, RunEvent, WebviewWindowBuilder, Window, Wry};

use crate::place::PLACE_FILE;
use crate::update_stager::{DAEMON_PATH, Layout};
use crate::updates::{self, LINUX_UPDATES};
use crate::window;

pub const OS_OPENER: &str = "xdg-open";

pub fn place_file_for(executable: &Path) -> Result<PathBuf, String> {
    let bin = executable.parent().ok_or_else(|| format!("{} is not inside an app folder", executable.display()))?;
    let prefix = bin.parent();
    let candidates = [
        prefix.map(|root| root.join("share").join("tend").join(PLACE_FILE)),
        Some(bin.join(PLACE_FILE)),
        prefix.map(|root| root.join("Resources").join(PLACE_FILE)),
    ];
    if let Some(found) = candidates.iter().flatten().find(|candidate| candidate.is_file()) {
        return Ok(found.clone());
    }
    prefix
        .map(|root| root.join("share").join("tend").join(PLACE_FILE))
        .ok_or_else(|| format!("{} is not inside an app folder", executable.display()))
}

pub fn own_build(application: &Path) -> Result<String, String> {
    updates::linux_window_build(application)
}

pub fn self_updating(_layout: Layout) -> Result<Layout, String> {
    Err(LINUX_UPDATES.into())
}

pub fn is_translocated(_executable: &Path) -> bool {
    false
}

pub fn clone_bundle(from: &Path, _to: &Path) -> Result<(), String> {
    Err(format!("{} can be cloned only on macOS.", from.display()))
}

pub fn daemon_path() -> String {
    match std::env::var("PATH") {
        Ok(current) if !current.is_empty() => format!("{current}:{DAEMON_PATH}"),
        _ => format!("/run/current-system/sw/bin:{DAEMON_PATH}"),
    }
}

pub fn style_titled<'app>(builder: WebviewWindowBuilder<'app, Wry, AppHandle>, _lights: &str) -> Result<WebviewWindowBuilder<'app, Wry, AppHandle>, String> {
    Ok(builder)
}

pub fn configure_builder(builder: Builder<Wry>, _data: &Path) -> Builder<Wry> {
    builder
}

#[tauri::command]
fn overlay_set(on: bool, _keys: String) -> Result<(), String> {
    if on {
        Err("The floating panel is only available on macOS.".to_owned())
    } else {
        Ok(())
    }
}

pub fn with_invoke_handler(builder: Builder<Wry>) -> Builder<Wry> {
    builder.invoke_handler(tauri::generate_handler![
        window::daemon_call,
        window::daemon_stream,
        window::daemon_stream_stop,
        window::open_outside,
        window::open_machine_file,
        window::own_window,
        window::reveal_download,
        window::notify,
        updates::native_builds,
        updates::native_restart,
        updates::native_update_state,
        updates::native_update_check,
        updates::native_update_install,
        updates::native_update_cancel,
        updates::native_update_switch_now,
        overlay_set
    ])
}

pub fn on_window_destroyed(_app: &AppHandle, _label: &str) {}

pub fn on_window_moved(_window: &Window) {}

pub fn on_run_event(_app: &AppHandle, _event: &RunEvent) {}
