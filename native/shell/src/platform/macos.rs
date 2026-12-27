use std::ffi::{CString, OsString};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Builder, LogicalPosition, RunEvent, Runtime, TitleBarStyle, WebviewWindowBuilder, Window, Wry};

use crate::daemon_start::{Stopped, data_ahead};
use crate::daemon_start::launchd::{self, AGENT, Domain};
use crate::notification_center;
use crate::notify::Note;
use crate::overlay;
use crate::place::{PLACE_FILE, Place};
use crate::update_stager::{DAEMON_PATH, Layout, Run, Shape, run_bounded};
use crate::updates;
use crate::window::{self, lights_of};

pub const OS_OPENER: &str = "/usr/bin/open";

pub fn place_file_for(executable: &Path) -> Result<PathBuf, String> {
    let bin = executable.parent().ok_or_else(|| format!("{} is not inside an app folder", executable.display()))?;
    let contents = bin.parent().ok_or_else(|| format!("{} is not inside an app's Contents folder", executable.display()))?;
    Ok(contents.join("Resources").join(PLACE_FILE))
}

pub fn self_updating(layout: Layout) -> Result<Layout, String> {
    Ok(layout)
}

pub fn is_translocated(executable: &Path) -> bool {
    executable.components().any(|part| part.as_os_str() == "AppTranslocation")
}

pub fn clone_bundle(from: &Path, to: &Path) -> Result<(), String> {
    let refused = |detail: String| format!("{} could not be cloned to {}: {detail}", from.display(), to.display());
    let source = CString::new(from.as_os_str().as_bytes()).map_err(|error| refused(error.to_string()))?;
    let target = CString::new(to.as_os_str().as_bytes()).map_err(|error| refused(error.to_string()))?;
    if unsafe { libc::clonefile(source.as_ptr(), target.as_ptr(), 0) } == 0 {
        return Ok(());
    }
    let error = std::io::Error::last_os_error();
    if error.raw_os_error() == Some(libc::EXDEV) {
        return Err(format!("Tend keeps its rollback copy beside its data in {}, which is on another disk than {}.", to.display(), from.display()));
    }
    Err(refused(error.to_string()))
}

pub fn exchange(one: &Path, other: &Path) -> Result<(), String> {
    let refused = |detail: String| format!("{} and {} could not be swapped: {detail}", one.display(), other.display());
    let one_name = CString::new(one.as_os_str().as_bytes()).map_err(|error| refused(error.to_string()))?;
    let other_name = CString::new(other.as_os_str().as_bytes()).map_err(|error| refused(error.to_string()))?;
    if unsafe { libc::renamex_np(one_name.as_ptr(), other_name.as_ptr(), libc::RENAME_SWAP) } == 0 {
        return Ok(());
    }
    Err(refused(std::io::Error::last_os_error().to_string()))
}

pub fn start_daemon(executable: &Path, place: &Place, home: &Path) -> Result<(), Stopped> {
    let run: Run = std::sync::Arc::new(run_bounded);
    let domain = Domain { label: AGENT, uid: unsafe { libc::getuid() } };
    let application = Shape::HOST.application_of(executable)?;
    let ahead = |copy: &Path| data_ahead(&run, &Shape::HOST.daemon(&application), &home.join(&place.data), Shape::HOST.own_build(copy).ok().as_deref());
    launchd::start(&run, &domain, &application, is_translocated(executable), &ahead, place, home)
}

pub fn daemon_path() -> String {
    DAEMON_PATH.to_owned()
}

pub fn style_titled<'app>(builder: WebviewWindowBuilder<'app, Wry, AppHandle>, lights: &str) -> Result<WebviewWindowBuilder<'app, Wry, AppHandle>, String> {
    let (left, down) = lights_of(lights)?.given();
    Ok(builder.title_bar_style(TitleBarStyle::Overlay).hidden_title(true).traffic_light_position(LogicalPosition::new(left, down)))
}

pub fn configure_builder(builder: Builder<Wry>, data: &Path) -> Builder<Wry> {
    builder
        .plugin(tauri_nspanel::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(|app, shortcut, event| overlay::heard_keys(app, shortcut, &event)).build())
        .manage(overlay::Overlay::kept_in(data))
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
        notification_center::notifications_stand,
        notification_center::notifications_settings,
        updates::native_builds,
        updates::native_restart,
        updates::native_update_state,
        updates::native_update_check,
        updates::native_update_choose,
        updates::native_update_install,
        updates::native_update_cancel,
        updates::native_update_switch_now,
        overlay::overlay_set,
        overlay::overlay_press,
        overlay::overlay_put_away,
        overlay::overlay_drag,
        overlay::overlay_holds,
        overlay::overlay_tell,
        overlay::overlay_settled,
        overlay::overlay_let_go,
        overlay::overlay_seat,
        overlay::overlay_out_of_captures,
        overlay::overlay_watch
    ])
}

pub fn ask_to_notify(app: &AppHandle) -> Result<(), String> {
    notification_center::ask(app)
}

pub async fn post(_app: &AppHandle, note: &Note) -> Result<(), String> {
    notification_center::post(note).await
}

pub fn on_window_destroyed(app: &AppHandle, label: &str) {
    overlay::closed(app, label);
}

pub fn on_window_moved(window: &Window) {
    if window.label() == overlay::OVERLAY {
        overlay::moved(window);
    }
}

pub fn on_run_event(app: &AppHandle, event: &RunEvent) {
    if let RunEvent::Exit = event {
        overlay::gone(app).unwrap_or_else(|why| eprintln!("{why}"));
        if REOPENS.load(Ordering::Relaxed) {
            reopen();
        }
    }
}

static REOPENS: AtomicBool = AtomicBool::new(false);

/// Tauri's own restart opens the app behind the others, so Tend opens itself as it ends.
pub fn restart<R: Runtime>(app: &AppHandle<R>) {
    REOPENS.store(true, Ordering::Relaxed);
    app.exit(0);
}

fn reopen() {
    let arguments: Vec<OsString> = std::env::args_os().skip(1).collect();
    let opened = std::env::current_exe().and_then(|executable| open_again(Path::new(OS_OPENER), &executable, &arguments));
    if let Err(error) = opened {
        eprintln!("[tend] Tend could not open itself again: {error}");
    }
}

/// Starts the program itself, and answers with it, where macOS does not open the app.
fn open_again(opener: &Path, executable: &Path, arguments: &[OsString]) -> std::io::Result<Option<Child>> {
    if let Ok(application) = Shape::MacBundle.application_of(executable) {
        match Command::new(opener).args(opening(&application, arguments)).stdin(Stdio::null()).status() {
            Ok(status) if status.success() => return Ok(None),
            Ok(status) => eprintln!("[tend] macOS did not open Tend again: {status}"),
            Err(error) => eprintln!("[tend] macOS did not open Tend again: {error}"),
        }
    }
    Command::new(executable).args(arguments).process_group(0).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map(Some)
}

// No -g, which would leave the new window behind the other apps.
fn opening(application: &Path, arguments: &[OsString]) -> Vec<OsString> {
    [OsString::from("-n"), application.into(), OsString::from("--args")].into_iter().chain(arguments.iter().cloned()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tend_opens_itself_again_in_front_of_other_apps_with_what_it_was_started_with() {
        let words = opening(Path::new("/Applications/Tend.app"), &["--under".into(), "/a home".into()]);
        assert_eq!(words, ["-n", "/Applications/Tend.app", "--args", "--under", "/a home"].map(OsString::from).to_vec());
    }

    #[test]
    fn tend_starts_its_own_program_where_macos_does_not_open_the_app() -> std::io::Result<()> {
        let folder = tempfile::tempdir()?;
        let programs = folder.path().join("Tend.app/Contents/MacOS");
        std::fs::create_dir_all(&programs)?;
        let executable = programs.join("tend-window");
        std::os::unix::fs::symlink("/usr/bin/touch", &executable)?;
        let started = folder.path().join("started");
        let child = open_again(Path::new("/usr/bin/false"), &executable, &[started.clone().into()])?;
        let ended = child.map(|mut program| program.wait()).transpose()?;
        assert!(ended.is_some_and(|status| status.success()));
        assert!(started.exists());
        Ok(())
    }
}
