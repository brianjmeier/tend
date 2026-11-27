#![allow(clippy::let_underscore_must_use, reason = "tauri::command's async return-type check expands to a module-level non-binding let")]

use std::{
    path::{Path, PathBuf},
    str::FromStr,
    sync::Mutex,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Monitor, State, WebviewWindow, WebviewWindowBuilder, Window, Wry, ipc::Channel};
use tauri_nspanel::{CollectionBehavior, ManagerExt, PanelLevel, StyleMask, WebviewWindowExt, objc2_app_kit::NSWindowCollectionBehavior, tauri_panel};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

use crate::window::{self, Shell};

tauri_panel! {
    panel!(OverlayPanel {
        config: {
            can_become_key_window: true,
            can_become_main_window: false,
            is_floating_panel: true
        }
    })
}

pub const OVERLAY: &str = "tend-overlay";
pub const OVERLAY_PAGE: &str = "index.html?overlay";
pub const SEAT_FILE: &str = "overlay-seat.json";
pub const AT_REST: Size = Size { width: 112.0, height: 120.0 };
pub const TRAY: Size = Size { width: 480.0, height: 640.0 };
pub const LINE: Size = Size { width: 360.0, height: 184.0 };

const TITLE: &str = "Home's Tendy";
const MARGIN: f64 = 24.0;
const STILL_IN_MISSION_CONTROL: NSWindowCollectionBehavior = NSWindowCollectionBehavior(1 << 4);

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Size {
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Area {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tray {
    Away,
    Open,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Shown {
    Away,
    Open { left: bool, up: bool },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Holds {
    Talk,
    Line,
}

pub fn size_of(holds: Holds) -> Size {
    match holds {
        Holds::Talk => TRAY,
        Holds::Line => LINE,
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Opened {
    pub frame: Area,
    pub toward: Shown,
}

impl Area {
    fn holds(&self, point: Point) -> bool {
        point.x >= self.x && point.x < self.x + self.width && point.y >= self.y && point.y < self.y + self.height
    }
}

fn middle_of(seat: Point) -> Point {
    Point { x: seat.x + AT_REST.width / 2.0, y: seat.y + AT_REST.height / 2.0 }
}

fn corner_of(screen: Area) -> Point {
    Point { x: screen.x + screen.width - AT_REST.width - MARGIN, y: screen.y + screen.height - AT_REST.height - MARGIN }
}

pub fn seat_of(saved: Option<Point>, primary: Area, screens: &[Area]) -> Point {
    saved.filter(|seat| screens.iter().any(|screen| screen.holds(middle_of(*seat)))).unwrap_or_else(|| corner_of(primary))
}

fn within(at: f64, low: f64, high: f64) -> f64 {
    at.min(high).max(low)
}

pub fn shown_of(seat: Point, screens: &[Area], size: Size) -> Opened {
    let middle = middle_of(seat);
    let Some(screen) = screens.iter().find(|screen| screen.holds(middle)).or(screens.first()) else {
        return Opened { frame: Area { x: seat.x, y: seat.y, width: size.width, height: size.height }, toward: Shown::Open { left: false, up: false } };
    };
    let left = middle.x > screen.x + screen.width / 2.0;
    let up = middle.y > screen.y + screen.height / 2.0;
    let width = size.width.min(screen.width);
    let height = size.height.min(screen.height);
    let x = if left { seat.x + AT_REST.width - width } else { seat.x };
    let y = if up { seat.y + AT_REST.height - height } else { seat.y };
    let frame = Area { x: within(x, screen.x, screen.x + screen.width - width), y: within(y, screen.y, screen.y + screen.height - height), width, height };
    Opened { frame, toward: Shown::Open { left, up } }
}

pub fn pressed(tray: Tray) -> Tray {
    match tray {
        Tray::Away => Tray::Open,
        Tray::Open => Tray::Away,
    }
}

fn tray_of(shown: Shown) -> Tray {
    match shown {
        Shown::Away => Tray::Away,
        Shown::Open { .. } => Tray::Open,
    }
}

pub fn ends_app(left: &[&str]) -> bool {
    !left.is_empty() && left.iter().all(|label| *label == OVERLAY)
}

pub fn keys_of(spelled: &str) -> Result<Shortcut, String> {
    let refusal = || format!("{spelled:?} is not a key combination: it needs one or more of Control, Option, Shift and Command, then one key");
    let shortcut = Shortcut::from_str(spelled).map_err(|_| refusal())?;
    if shortcut.mods.is_empty() {
        return Err(refusal());
    }
    Ok(shortcut)
}

pub fn read_seat(file: &Path) -> Option<Point> {
    std::fs::read(file).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok())
}

pub fn write_seat(file: &Path, seat: Point) -> Result<(), String> {
    let bytes = serde_json::to_vec(&seat).map_err(|error| format!("the overlay's place could not be written: {error}"))?;
    let beside = file.with_extension("json.part");
    std::fs::write(&beside, bytes).and_then(|()| std::fs::rename(&beside, file)).map_err(|error| format!("the overlay's place could not be kept in {}: {error}", file.display()))
}

struct Held {
    keys: Option<Shortcut>,
    shown: Shown,
    seat: Point,
    carried: bool,
    holds: Holds,
    watchers: Vec<Channel<Shown>>,
}

pub struct Overlay {
    seat_file: PathBuf,
    held: Mutex<Held>,
}

impl Overlay {
    pub fn kept_in(data: &Path) -> Overlay {
        Overlay { seat_file: data.join(SEAT_FILE), held: Mutex::new(Held { keys: None, shown: Shown::Away, seat: Point { x: 0.0, y: 0.0 }, carried: false, holds: Holds::Line, watchers: Vec::new() }) }
    }

    fn with<T>(&self, change: impl FnOnce(&mut Held) -> T) -> Result<T, String> {
        self.held.lock().map(|mut held| change(&mut held)).map_err(|_| "the overlay's state was lost to a crash in the window".to_owned())
    }
}

fn area_of(monitor: &Monitor) -> Area {
    let scale = monitor.scale_factor();
    let work = monitor.work_area();
    Area { x: f64::from(work.position.x) / scale, y: f64::from(work.position.y) / scale, width: f64::from(work.size.width) / scale, height: f64::from(work.size.height) / scale }
}

fn screens_of(app: &AppHandle) -> Result<(Area, Vec<Area>), String> {
    let monitors = app.available_monitors().map_err(|error| format!("the screens could not be read: {error}"))?;
    let primary = app.primary_monitor().map_err(|error| format!("the main screen could not be read: {error}"))?.ok_or_else(|| "there is no screen to stand Home's Tendy on".to_owned())?;
    Ok((area_of(&primary), monitors.iter().map(area_of).collect()))
}

fn placed(window: &WebviewWindow, frame: Area) -> Result<(), String> {
    window
        .set_size(LogicalSize::new(frame.width, frame.height))
        .and_then(|()| window.set_position(LogicalPosition::new(frame.x, frame.y)))
        .map_err(|error| format!("the overlay could not be moved: {error}"))
}

fn told(overlay: &Overlay, shown: Shown) -> Result<(), String> {
    overlay.with(|held| held.watchers.retain(|watcher| watcher.send(shown).is_ok()))
}

pub fn window_for<'app>(app: &'app AppHandle, shell: &Shell, overlay: &Overlay, page: &str) -> Result<WebviewWindowBuilder<'app, Wry, AppHandle>, String> {
    let (primary, screens) = screens_of(app)?;
    let seat = seat_of(read_seat(&overlay.seat_file), primary, &screens);
    overlay.with(|held| {
        held.seat = seat;
        held.carried = false;
        held.shown = Shown::Away;
    })?;
    Ok(window::window_of(app, shell, OVERLAY, page)
        .title(TITLE)
        .inner_size(AT_REST.width, AT_REST.height)
        .position(seat.x, seat.y)
        .visible(false)
        .focused(false)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .accept_first_mouse(true))
}

pub fn floated(window: &WebviewWindow) -> Result<(), String> {
    let panel = window.to_panel::<OverlayPanel>().map_err(|error| format!("Home's Tendy's window could not float: {error}"))?;
    panel.set_level(PanelLevel::Floating.value());
    panel.set_style_mask(StyleMask::empty().nonactivating_panel().value()).map_err(|error| format!("Home's Tendy's window could not be kept from taking the keyboard: {error}"))?;
    panel.set_collection_behavior(CollectionBehavior::new().can_join_all_spaces().full_screen_auxiliary().ignores_cycle().value() | STILL_IN_MISSION_CONTROL);
    panel.set_hides_on_deactivate(false);
    panel.set_becomes_key_only_if_needed(true);
    panel.set_has_shadow(false);
    panel.set_transparent(true);
    panel.as_panel().setExcludedFromWindowsMenu(true);
    Ok(())
}

fn make(app: &AppHandle, shell: &Shell, overlay: &Overlay) -> Result<(), String> {
    if app.get_webview_window(OVERLAY).is_some() {
        return Ok(());
    }
    let window = window_for(app, shell, overlay, OVERLAY_PAGE)?.build().map_err(|error| format!("Home's Tendy could not be given its window: {error}"))?;
    floated(&window)
}

fn keep_seat(overlay: &Overlay) -> Result<(), String> {
    let carried = overlay.with(|held| std::mem::replace(&mut held.carried, false).then_some(held.seat))?;
    if let Some(seat) = carried {
        let file = overlay.seat_file.clone();
        drop(tauri::async_runtime::spawn_blocking(move || drop(write_seat(&file, seat))));
    }
    Ok(())
}

pub fn gone(app: &AppHandle) -> Result<(), String> {
    let overlay = app.state::<Overlay>();
    let keys = overlay.with(|held| {
        held.shown = Shown::Away;
        held.watchers.clear();
        held.keys
    })?;
    let kept = keep_seat(&overlay);
    let let_go = keys.map_or(Ok(()), |keys| {
        app.global_shortcut().unregister(keys).map_err(|error| format!("the keys for Home's Tendy could not be let go: {error}")).and_then(|()| overlay.with(|held| held.keys = None))
    });
    let window = match app.get_webview_panel(OVERLAY) {
        Ok(panel) => panel.to_window(),
        Err(_) => app.get_webview_window(OVERLAY),
    };
    let closed = window.map_or(Ok(()), |window| window.destroy().map_err(|error| format!("Home's Tendy's window could not be closed: {error}")));
    let failures: Vec<String> = [kept, let_go, closed].into_iter().filter_map(Result::err).collect();
    if failures.is_empty() { Ok(()) } else { Err(failures.join("; ")) }
}

fn hold_keys(app: &AppHandle, overlay: &Overlay, keys: Shortcut) -> Result<(), String> {
    let held = overlay.with(|held| held.keys)?;
    if held == Some(keys) {
        return Ok(());
    }
    app.global_shortcut().register(keys).map_err(|error| format!("Tend could not take those keys: {error}"))?;
    overlay.with(|held| held.keys = Some(keys))?;
    match held {
        Some(was) => app.global_shortcut().unregister(was).map_err(|error| format!("Tend took the new keys, but the old ones could not be let go: {error}")),
        None => Ok(()),
    }
}

fn on(app: &AppHandle, shell: &Shell, overlay: &Overlay, keys: &str) -> Result<(), String> {
    let keys = keys_of(keys)?;
    make(app, shell, overlay)?;
    hold_keys(app, overlay, keys)?;
    app.get_webview_panel(OVERLAY).map(|panel| panel.show()).map_err(|_| "Home's Tendy's window is not there to show".to_owned())
}

fn turned(app: &AppHandle, tray: Tray) -> Result<(), String> {
    let overlay = app.state::<Overlay>();
    let (Some(window), Ok(panel)) = (app.get_webview_window(OVERLAY), app.get_webview_panel(OVERLAY)) else {
        return Ok(());
    };
    let (seat, holds) = overlay.with(|held| (held.seat, held.holds))?;
    match tray {
        Tray::Open => {
            let (_, screens) = screens_of(app)?;
            keep_seat(&overlay)?;
            let opened = shown_of(seat, &screens, size_of(holds));
            overlay.with(|held| held.shown = opened.toward)?;
            placed(&window, opened.frame)?;
            panel.make_key_window();
            if !panel.as_panel().isKeyWindow() {
                panel.make_key_and_order_front();
            }
            told(&overlay, opened.toward)
        }
        Tray::Away => {
            overlay.with(|held| held.shown = Shown::Away)?;
            told(&overlay, Shown::Away)?;
            placed(&window, Area { x: seat.x, y: seat.y, width: AT_REST.width, height: AT_REST.height })?;
            panel.hide();
            panel.show();
            Ok(())
        }
    }
}

fn press(app: &AppHandle) -> Result<(), String> {
    let shown = app.state::<Overlay>().with(|held| held.shown)?;
    turned(app, pressed(tray_of(shown)))
}

pub fn heard_keys(app: &AppHandle, shortcut: &Shortcut, event: &ShortcutEvent) {
    let ours = app.state::<Overlay>().with(|held| held.keys == Some(*shortcut)).unwrap_or(false);
    if ours && event.state == ShortcutState::Pressed {
        let pressing = app.clone();
        drop(app.run_on_main_thread(move || drop(press(&pressing))));
    }
}

pub fn closed(app: &AppHandle, label: &str) {
    let windows = app.webview_windows();
    let left: Vec<&str> = windows.keys().map(String::as_str).filter(|open| *open != label).collect();
    if ends_app(&left) {
        drop(gone(app));
        app.exit(0);
    }
}

pub fn moved(window: &Window) {
    let overlay = window.state::<Overlay>();
    let Ok(Shown::Away) = overlay.with(|held| held.shown) else {
        return;
    };
    let (Ok(at), Ok(scale)) = (window.outer_position(), window.scale_factor()) else {
        return;
    };
    let seat = Point { x: f64::from(at.x) / scale, y: f64::from(at.y) / scale };
    drop(overlay.with(|held| {
        held.seat = seat;
        held.carried = true;
    }));
}

#[tauri::command]
pub fn overlay_set(app: AppHandle, shell: State<'_, std::sync::Arc<Shell>>, overlay: State<'_, Overlay>, on: bool, keys: String) -> Result<(), String> {
    if on { self::on(&app, &shell, &overlay, &keys) } else { gone(&app) }
}

#[tauri::command]
pub fn overlay_press(app: AppHandle) -> Result<(), String> {
    press(&app)
}

#[tauri::command]
pub fn overlay_put_away(app: AppHandle) -> Result<(), String> {
    turned(&app, Tray::Away)
}

#[tauri::command]
pub fn overlay_holds(app: AppHandle, overlay: State<'_, Overlay>, holds: Holds) -> Result<(), String> {
    let shown = overlay.with(|held| {
        held.holds = holds;
        held.shown
    })?;
    match shown {
        Shown::Open { .. } => turned(&app, Tray::Open),
        Shown::Away => Ok(()),
    }
}

#[tauri::command]
pub fn overlay_drag(window: WebviewWindow) -> Result<(), String> {
    window.start_dragging().map_err(|error| format!("Home's Tendy could not be moved: {error}"))
}

#[tauri::command]
pub fn overlay_watch(overlay: State<'_, Overlay>, shown: Channel<Shown>) -> Result<(), String> {
    let now = overlay.with(|held| held.shown)?;
    shown.send(now).map_err(|error| format!("the overlay's page could not be told: {error}"))?;
    overlay.with(|held| held.watchers.push(shown))
}
