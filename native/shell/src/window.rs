#![allow(clippy::let_underscore_must_use, reason = "tauri::command's async return-type check expands to a module-level non-binding let")]

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::ExitCode,
    sync::{Arc, Mutex},
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Builder, LogicalSize, Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry, ipc::Channel, plugin::PermissionState, webview::PageLoadEvent};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::oneshot;

use crate::{
    door::{self, Called, Door, Ended, LINE_BOUND, Route},
    download, machine_file,
    notify::{Note, Notices, Permission, Poster},
    outside,
    page::{FRAMES_SCRIPT, MAIN, PAGE, own_page},
    place::{self, PLACE_FILE, Place, Told},
    updates,
};

#[cfg(target_os = "macos")]
use crate::overlay;

const TITLE: &str = "Tend";
const MAIN_SIZE: (f64, f64) = (1280.0, 820.0);
const SMALLEST: (f64, f64) = (780.0, 560.0);
const BOARD: &str = "tend-board-";
const BOARD_QUERY: &str = "board=";
const LABEL_BOUND: usize = 128;
const SIDE: std::ops::RangeInclusive<f64> = 320.0..=4096.0;

pub struct Shell {
    door: Door,
    data: PathBuf,
    store: Option<[u8; 16]>,
    streams: Mutex<HashMap<(String, u32), oneshot::Sender<()>>>,
    downloads: Result<PathBuf, String>,
    notices: Notices,
}

impl Shell {
    pub fn placed(place: &Place, told: &Told, home: Option<PathBuf>) -> Shell {
        let downloads = home.filter(|home| home.is_absolute()).map(|home| home.join(download::DOWNLOADS)).ok_or_else(|| "Tend shows a download in its folder under your home folder, and HOME is not an absolute path".to_owned());
        Shell { door: place::door_of(place, told), data: place::data_of(place, told), store: store_of(told), streams: Mutex::default(), downloads, notices: Notices::default() }
    }

    fn stop(&self, label: &str, stream: u32) {
        if let Ok(mut streams) = self.streams.lock() {
            streams.remove(&(label.to_owned(), stream));
        }
    }

    fn stop_all(&self, label: &str) {
        if let Ok(mut streams) = self.streams.lock() {
            streams.retain(|(held, _), _| held != label);
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
enum Heard {
    Line { text: String },
    Ended { ended: Ended },
}

pub fn board_name(name: &str) -> bool {
    name.len() <= LABEL_BOUND
        && name
            .strip_prefix(BOARD)
            .is_some_and(|rest| !rest.is_empty() && rest.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-'))
}

pub fn board_query(query: &str) -> bool {
    query.len() <= LABEL_BOUND * 3
        && query
            .strip_prefix(BOARD_QUERY)
            .is_some_and(|rest| !rest.is_empty() && rest.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"%._~-".contains(&byte)))
}

pub fn store_of(told: &Told) -> Option<[u8; 16]> {
    let Told::Under { folder } = told else {
        return None;
    };
    let digest = Sha256::digest(format!("tend-window --under {}", folder.display()).as_bytes());
    let mut store = [0_u8; 16];
    store.copy_from_slice(&digest[..16]);
    Some(store)
}

pub fn window_of<'app>(app: &'app AppHandle, shell: &Shell, label: &str, page: &str) -> WebviewWindowBuilder<'app, Wry, AppHandle> {
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into())).disable_drag_drop_handler().on_navigation(own_page).initialization_script_for_all_frames(FRAMES_SCRIPT);
    match shell.store {
        Some(store) => builder.data_store_identifier(store),
        None => builder,
    }
}

pub const LIGHTS: &str = include_str!("../lights.json");

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Lights {
    pub left: f64,
    pub middle: f64,
    pub lift: f64,
    pub clear: f64,
}

impl Lights {
    pub fn given(&self) -> (f64, f64) {
        (self.left, self.middle + self.lift)
    }
}

pub fn lights_of(text: &str) -> Result<Lights, String> {
    serde_json::from_str(text).map_err(|error| format!("the stoplights' place does not read: {error}"))
}

pub fn titled<'app>(app: &'app AppHandle, shell: &Shell, label: &str, page: &str) -> Result<WebviewWindowBuilder<'app, Wry, AppHandle>, String> {
    let builder = window_of(app, shell, label, page);
    #[cfg(target_os = "macos")]
    let builder = {
        let (left, down) = lights_of(LIGHTS)?.given();
        builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true).traffic_light_position(tauri::LogicalPosition::new(left, down))
    };
    Ok(builder)
}

fn windowed(app: &AppHandle, shell: &Shell, label: &str, page: &str, title: &str, size: (f64, f64)) -> Result<WebviewWindow, String> {
    titled(app, shell, label, page)?.title(title).inner_size(size.0, size.1).build().map_err(|error| error.to_string())
}

#[tauri::command]
async fn daemon_call(shell: State<'_, Arc<Shell>>, name: String, body: String) -> Result<Called, ()> {
    Ok(door::call(&shell.door, &name, body).await)
}

#[tauri::command]
fn daemon_stream(window: WebviewWindow, shell: State<'_, Arc<Shell>>, route: Route, lines: Channel<Heard>) {
    let key = (window.label().to_owned(), lines.id());
    let (stopping, stopped) = oneshot::channel::<()>();
    if let Ok(mut streams) = shell.streams.lock() {
        streams.insert(key.clone(), stopping);
    }
    let shell = Arc::clone(&shell);
    tauri::async_runtime::spawn(async move {
        let stop = async {
            drop(stopped.await);
        };
        let ended = door::stream(&shell.door, route, LINE_BOUND, stop, |text| lines.send(Heard::Line { text }).is_ok()).await;
        shell.stop(&key.0, key.1);
        drop(lines.send(Heard::Ended { ended }));
    });
}

#[tauri::command]
fn daemon_stream_stop(window: WebviewWindow, shell: State<'_, Arc<Shell>>, stream: u32) {
    shell.stop(window.label(), stream);
}

#[tauri::command]
fn open_outside(href: String) -> Result<(), String> {
    outside::open_outside(&href)
}

#[tauri::command]
async fn open_machine_file(target: machine_file::Target) -> Result<(), String> {
    let command = machine_file::machine_file_command(&target, machine_file::installed_editor())?;
    tauri::async_runtime::spawn_blocking(move || machine_file::run_file_opener(&command)).await.map_err(|_| machine_file::UNAVAILABLE.to_owned())?
}

struct Posted<'app>(&'app AppHandle);

impl Poster for Posted<'_> {
    fn permission(&self) -> Result<Permission, String> {
        match self.0.notification().permission_state() {
            Ok(PermissionState::Granted) => Ok(Permission::Granted),
            Ok(PermissionState::Denied) => Ok(Permission::Denied),
            Ok(PermissionState::Prompt | PermissionState::PromptWithRationale) => Ok(Permission::Ask),
            Err(error) => Err(format!("the notification permission could not be read: {error}")),
        }
    }

    fn request(&self) -> Result<bool, String> {
        self.0.notification().request_permission().map(|state| state == PermissionState::Granted).map_err(|error| format!("the notification permission could not be asked for: {error}"))
    }

    fn post(&self, note: &Note) -> Result<(), String> {
        self.0.notification().builder().title(&note.title).body(&note.body).show().map_err(|error| format!("the notification could not be shown: {error}"))
    }
}

#[tauri::command]
fn notify(app: AppHandle, shell: State<'_, Arc<Shell>>, title: String, body: String) -> Result<(), String> {
    shell.notices.notify(&Posted(&app), &title, &body)
}

#[tauri::command]
fn reveal_download(shell: State<'_, Arc<Shell>>, path: String) -> Result<(), String> {
    let root = shell.downloads.as_ref().map_err(Clone::clone)?;
    download::reveal_download(root, &path, download::open_folder)
}

#[tauri::command]
async fn own_window(app: AppHandle, shell: State<'_, Arc<Shell>>, name: String, query: String, title: String, width: f64, height: f64) -> Result<(), String> {
    if !board_name(&name) {
        return Err(format!("{name:?} is not the name of a tab's window"));
    }
    if !board_query(&query) {
        return Err(format!("{query:?} does not name a tab to show in its own window"));
    }
    if !SIDE.contains(&width) || !SIDE.contains(&height) {
        return Err(format!("a window of {width} by {height} is not opened: each side is between {} and {}", SIDE.start(), SIDE.end()));
    }
    if let Some(open) = app.get_webview_window(&name) {
        return open.unminimize().and_then(|()| open.show()).and_then(|()| open.set_focus()).map_err(|error| format!("the window of {title} could not be brought forward: {error}"));
    }
    windowed(&app, &shell, &name, &format!("{PAGE}?{query}"), &title, (width, height))
        .map(drop)
        .map_err(|error| format!("the window of {title} could not be opened: {error}"))
}

fn place_file() -> Result<PathBuf, String> {
    let program = std::env::current_exe().map_err(|error| format!("Tend could not find where it runs from: {error}"))?;
    let contents = program.parent().and_then(Path::parent).ok_or_else(|| format!("{} is not inside an app's Contents folder", program.display()))?;
    Ok(contents.join("Resources").join(PLACE_FILE))
}

fn shell() -> Result<Shell, String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let told = place::told(&args, home.clone())?;
    let place = place::read_place(&place_file()?)?;
    Ok(Shell::placed(&place, &told, home))
}

pub fn app(shell: Arc<Shell>) -> Builder<Wry> {
    let builder = tauri::Builder::default().plugin(tauri_plugin_notification::init()).plugin(tauri_plugin_updater::Builder::new().build());
    #[cfg(target_os = "macos")]
    let builder = builder
        .plugin(tauri_nspanel::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(|app, shortcut, event| overlay::heard_keys(app, shortcut, &event)).build())
        .manage(overlay::Overlay::kept_in(&shell.data));
    builder
        .manage(shell)
        .invoke_handler(tauri::generate_handler![
            daemon_call,
            daemon_stream,
            daemon_stream_stop,
            open_outside,
            open_machine_file,
            own_window,
            reveal_download,
            notify,
            updates::native_builds,
            updates::native_restart,
            updates::native_update_state,
            updates::native_update_check,
            updates::native_update_install,
            updates::native_update_cancel,
            updates::native_update_switch_now,
            #[cfg(target_os = "macos")]
            overlay::overlay_set,
            #[cfg(target_os = "macos")]
            overlay::overlay_press,
            #[cfg(target_os = "macos")]
            overlay::overlay_put_away,
            #[cfg(target_os = "macos")]
            overlay::overlay_drag,
            #[cfg(target_os = "macos")]
            overlay::overlay_holds,
            #[cfg(target_os = "macos")]
            overlay::overlay_watch
        ])
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Started {
                webview.state::<Arc<Shell>>().stop_all(webview.label());
            }
        })
        .on_window_event(|window, event| match event {
            WindowEvent::Destroyed => {
                window.state::<Arc<Shell>>().stop_all(window.label());
                #[cfg(target_os = "macos")]
                overlay::closed(window.app_handle(), window.label());
            }
            #[cfg(target_os = "macos")]
            WindowEvent::Moved(_) if window.label() == overlay::OVERLAY => overlay::moved(window),
            _ => {}
        })
}

pub fn ended(app: &AppHandle, event: &RunEvent) {
    #[cfg(target_os = "macos")]
    if let RunEvent::Exit = event {
        overlay::gone(app).unwrap_or_else(|why| eprintln!("{why}"));
    }
}

pub fn run() -> ExitCode {
    let shell = match shell() {
        Ok(shell) => Arc::new(shell),
        Err(why) => {
            eprintln!("{why}");
            return ExitCode::from(2);
        }
    };
    let opening = Arc::clone(&shell);
    let ran = app(shell)
        .setup(move |app| {
            updates::install_updates(app.handle(), opening.door.clone(), &opening.data);
            let main = windowed(app.handle(), &opening, MAIN, PAGE, TITLE, MAIN_SIZE)?;
            main.set_min_size(Some(LogicalSize::new(SMALLEST.0, SMALLEST.1)))?;
            main.show().and_then(|()| main.set_focus())?;
            Ok(())
        })
        .build(tauri::generate_context!());
    match ran {
        Ok(app) => {
            app.run(|app, event| ended(app, &event));
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("Tend stopped: {error}");
            ExitCode::FAILURE
        }
    }
}
