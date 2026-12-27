use std::ffi::CString;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Builder, RunEvent, Runtime, WebviewWindowBuilder, Window, Wry};
use tauri_plugin_notification::NotificationExt;

use crate::daemon_start::{Stopped, data_ahead};
use crate::daemon_start::systemd::{self, Environment, Facts};
use crate::notify::Note;
use crate::place::{PLACE_FILE, Place};
use crate::update_stager::{DAEMON_PATH, HEALTH_BOUND, Layout, Run, Shape, build_document, copy_tree, process_executable, run_bounded, running_build_id, user_install};
use crate::updates;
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

pub fn self_updating(layout: Layout) -> Result<Layout, String> {
    user_install(&layout.application, &layout.executable, unsafe { libc::geteuid() })?;
    Ok(layout)
}

pub fn is_translocated(_executable: &Path) -> bool {
    false
}

pub fn clone_bundle(from: &Path, to: &Path) -> Result<(), String> {
    copy_tree(from, to)
}

// Fails closed where the file system cannot swap two folders in one step: two renames would leave a moment with no app.
pub fn exchange(one: &Path, other: &Path) -> Result<(), String> {
    let refused = |detail: String| format!("{} and {} could not be swapped: {detail}", one.display(), other.display());
    let one_name = CString::new(one.as_os_str().as_bytes()).map_err(|error| refused(error.to_string()))?;
    let other_name = CString::new(other.as_os_str().as_bytes()).map_err(|error| refused(error.to_string()))?;
    let swapped = unsafe {
        libc::syscall(libc::SYS_renameat2, libc::AT_FDCWD, one_name.as_ptr(), libc::AT_FDCWD, other_name.as_ptr(), libc::RENAME_EXCHANGE)
    };
    if swapped == 0 {
        return Ok(());
    }
    let error = std::io::Error::last_os_error();
    match error.raw_os_error() {
        Some(libc::EINVAL | libc::ENOSYS) => Err(refused("this file system cannot swap two folders in one step, so Tend was left as it is.".into())),
        _ => Err(refused(error.to_string())),
    }
}

pub fn start_daemon(executable: &Path, place: &Place, home: &Path) -> Result<(), Stopped> {
    let run: Run = std::sync::Arc::new(run_bounded);
    let environment = Environment { path: daemon_path(), shell: std::env::var("SHELL").ok() };
    let application = Shape::HOST.application_of(executable)?;
    let data = home.join(&place.data);
    let ours = build_document(&application).ok().map(|document| document.build);
    let facts = Facts {
        executable_of: &process_executable,
        running_build: &|| running_build_id(&data.join(&place.socket), HEALTH_BOUND).ok(),
        our_build: ours.clone(),
        data_ahead: &|| data_ahead(&run, &Shape::HOST.daemon(&application), &data, ours.as_deref()),
    };
    systemd::start(&run, &facts, &application, place, home, &environment)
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
    builder.plugin(tauri_plugin_notification::init())
}

#[tauri::command]
fn overlay_set(on: bool, _keys: String, _out_of_captures: bool) -> Result<(), String> {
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
        updates::native_update_choose,
        updates::native_update_install,
        updates::native_update_cancel,
        updates::native_update_switch_now,
        overlay_set
    ])
}

pub fn ask_to_notify(_app: &AppHandle) -> Result<(), String> {
    Ok(())
}

pub async fn post(app: &AppHandle, note: &Note) -> Result<(), String> {
    app.notification().builder().title(&note.title).body(&note.body).show().map_err(|error| format!("the notification could not be shown: {error}"))
}

pub fn on_window_destroyed(_app: &AppHandle, _label: &str) {}

pub fn on_window_moved(_window: &Window) {}

pub fn on_run_event(_app: &AppHandle, _event: &RunEvent) {}

pub fn restart<R: Runtime>(app: &AppHandle<R>) {
    app.request_restart();
}
