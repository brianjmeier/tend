#![allow(clippy::let_underscore_must_use, reason = "tauri::command's async return-type check expands to a module-level non-binding let")]

use std::{
    path::{Path, PathBuf},
    str::FromStr,
    sync::Mutex,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Monitor, State, WebviewWindow, WebviewWindowBuilder, Window, Wry, ipc::Channel};
use tauri_nspanel::{
    CollectionBehavior, ManagerExt, PanelLevel, StyleMask, WebviewWindowExt,
    objc2_app_kit::{NSApplication, NSApplicationActivationOptions, NSRunningApplication, NSScreen, NSWindowCollectionBehavior, NSWorkspace},
    tauri_panel,
};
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
pub const TRAY: Size = Size { width: 520.0, height: 660.0 };
pub const LINE: Size = Size { width: 400.0, height: 232.0 };
pub const SETTLE_FOR: Duration = Duration::from_millis(400);

const TITLE: &str = "Home's Tendy";
const MARGIN: f64 = 24.0;
const AT_FIRST: Shown = Shown { kind: Tray::Away, toward: Toward { left: false, up: false } };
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

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Tray {
    Away,
    Open,
    Told,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Toward {
    pub left: bool,
    pub up: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Shown {
    pub kind: Tray,
    #[serde(flatten)]
    pub toward: Toward,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Keyboard {
    Stays,
    To(String),
    ToTendsMainWindow,
    ToTheAppBeneath,
    ToTheAppInFront(i32),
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
    pub toward: Toward,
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

fn screen_of(seat: Point, screens: &[Area]) -> Option<&Area> {
    let middle = middle_of(seat);
    screens.iter().find(|screen| screen.holds(middle)).or(screens.first())
}

pub fn toward_of(seat: Point, screens: &[Area]) -> Toward {
    let middle = middle_of(seat);
    screen_of(seat, screens).map_or(Toward { left: false, up: false }, |screen| Toward { left: middle.x > screen.x + screen.width / 2.0, up: middle.y > screen.y + screen.height / 2.0 })
}

pub fn rest_of(seat: Point) -> Area {
    Area { x: seat.x, y: seat.y, width: AT_REST.width, height: AT_REST.height }
}

pub fn seat_in(frame: Area, toward: Toward) -> Point {
    Point { x: if toward.left { frame.x + frame.width - AT_REST.width } else { frame.x }, y: if toward.up { frame.y + frame.height - AT_REST.height } else { frame.y } }
}

pub fn carried_to(toward: Toward, seat: Point, frame: Area) -> Option<Point> {
    let now = seat_in(frame, toward);
    (now != seat).then_some(now)
}

pub fn away_on(seat: Point, screens: &[Area]) -> Shown {
    Shown { kind: Tray::Away, toward: toward_of(seat, screens) }
}

pub fn shown_of(seat: Point, screens: &[Area], size: Size) -> Opened {
    let toward = toward_of(seat, screens);
    let Some(screen) = screen_of(seat, screens) else {
        return Opened { frame: Area { x: seat.x, y: seat.y, width: size.width, height: size.height }, toward };
    };
    let width = size.width.min(if toward.left { seat.x + AT_REST.width - screen.x } else { screen.x + screen.width - seat.x });
    let height = size.height.min(if toward.up { seat.y + AT_REST.height - screen.y } else { screen.y + screen.height - seat.y });
    let x = if toward.left { seat.x + AT_REST.width - width } else { seat.x };
    let y = if toward.up { seat.y + AT_REST.height - height } else { seat.y };
    Opened { frame: Area { x, y, width, height }, toward }
}

pub fn bottom_up(frame: Area, tall: f64) -> Area {
    Area { y: tall - (frame.y + frame.height), ..frame }
}

pub fn retold(shown: Shown, seat: Point, screens: &[Area]) -> Option<Shown> {
    let toward = toward_of(seat, screens);
    (shown.kind == Tray::Away && toward != shown.toward).then_some(Shown { kind: Tray::Away, toward })
}

pub fn keyboard_back(tray_has_it: bool, tend_in_front: bool, before: Option<String>, in_front: Option<i32>) -> Keyboard {
    match (tray_has_it, tend_in_front, before, in_front) {
        (false, _, _, _) => Keyboard::Stays,
        (true, true, Some(label), _) => Keyboard::To(label),
        (true, true, None, _) => Keyboard::ToTendsMainWindow,
        (true, false, _, Some(app)) => Keyboard::ToTheAppInFront(app),
        (true, _, _, _) => Keyboard::ToTheAppBeneath,
    }
}

pub fn pressed(tray: Tray) -> Tray {
    match tray {
        Tray::Away | Tray::Told => Tray::Open,
        Tray::Open => Tray::Away,
    }
}

pub fn leaves_first(from: Tray) -> bool {
    from != Tray::Away
}

pub fn settles(leaving: Option<Shown>, shown: Shown) -> bool {
    shown.kind == Tray::Away && leaving == Some(shown)
}

pub fn told_to(tray: Tray, telling: bool) -> Option<Tray> {
    match (tray, telling) {
        (Tray::Away, true) => Some(Tray::Told),
        (Tray::Told, false) => Some(Tray::Away),
        _ => None,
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
    before: Option<String>,
    holds: Holds,
    leaving: Option<Shown>,
    watchers: Vec<Channel<Shown>>,
}

pub struct Overlay {
    seat_file: PathBuf,
    held: Mutex<Held>,
}

impl Overlay {
    pub fn kept_in(data: &Path) -> Overlay {
        Overlay { seat_file: data.join(SEAT_FILE), held: Mutex::new(Held { keys: None, shown: AT_FIRST, seat: Point { x: 0.0, y: 0.0 }, carried: false, before: None, holds: Holds::Line, leaving: None, watchers: Vec::new() }) }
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

fn main_thread() -> Result<MainThreadMarker, String> {
    MainThreadMarker::new().ok_or_else(|| "Home's Tendy can only be moved from the window's own thread".to_owned())
}

fn placed(panel: &NSPanel, frame: Area) -> Result<(), String> {
    let tall = NSScreen::screens(main_thread()?).firstObject().map(|primary| primary.frame().size.height).ok_or_else(|| "there is no screen to stand Home's Tendy on".to_owned())?;
    let drawn = bottom_up(frame, tall);
    panel.setFrame_display(NSRect::new(NSPoint::new(drawn.x, drawn.y), NSSize::new(drawn.width, drawn.height)), true);
    Ok(())
}

fn focused_beside(app: &AppHandle) -> Option<String> {
    app.webview_windows().into_iter().find(|(label, window)| label != OVERLAY && window.is_focused().unwrap_or(false)).map(|(label, _)| label)
}

fn given_back(app: &AppHandle, keyboard: Keyboard) -> Result<(), String> {
    match keyboard {
        Keyboard::Stays => Ok(()),
        Keyboard::To(label) => match app.get_webview_window(&label) {
            Some(window) => window.set_focus().map_err(|error| format!("the keyboard could not be handed back to Tend's window: {error}")),
            None => given_back(app, Keyboard::ToTendsMainWindow),
        },
        Keyboard::ToTendsMainWindow => match NSApplication::sharedApplication(main_thread()?).mainWindow().filter(|window| window.isVisible()) {
            Some(window) => {
                window.makeKeyWindow();
                Ok(())
            }
            None => given_back(app, Keyboard::ToTheAppBeneath),
        },
        Keyboard::ToTheAppBeneath => {
            NSApplication::sharedApplication(main_thread()?).deactivate();
            Ok(())
        }
        Keyboard::ToTheAppInFront(pid) => match NSRunningApplication::runningApplicationWithProcessIdentifier(pid) {
            Some(beneath) if beneath.activateWithOptions(NSApplicationActivationOptions::empty()) => Ok(()),
            Some(_) => Err("the keyboard could not be handed back to the app in front".to_owned()),
            None => given_back(app, Keyboard::ToTheAppBeneath),
        },
    }
}

fn app_in_front() -> Option<i32> {
    let ours = NSRunningApplication::currentApplication().processIdentifier();
    NSWorkspace::sharedWorkspace().frontmostApplication().map(|front| front.processIdentifier()).filter(|front| *front != ours)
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
        held.before = None;
        held.shown = away_on(seat, &screens);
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
        held.shown.kind = Tray::Away;
        held.before = None;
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

fn stood(app: &AppHandle, shell: &Shell, overlay: &Overlay, keys: Shortcut) -> Result<(), String> {
    make(app, shell, overlay)?;
    hold_keys(app, overlay, keys)?;
    app.get_webview_panel(OVERLAY).map(|panel| panel.show()).map_err(|_| "Home's Tendy's window is not there to show".to_owned())
}

fn on(app: &AppHandle, shell: &Shell, overlay: &Overlay, keys: &str) -> Result<(), String> {
    let keys = keys_of(keys)?;
    let there = app.get_webview_window(OVERLAY).is_some();
    stood(app, shell, overlay, keys).map_err(|why| {
        if there {
            return why;
        }
        match gone(app) {
            Ok(()) => why,
            Err(left) => format!("{why}; {left}"),
        }
    })
}

fn turned(app: &AppHandle, tray: Tray) -> Result<(), String> {
    let overlay = app.state::<Overlay>();
    let Ok(panel) = app.get_webview_panel(OVERLAY) else {
        return Ok(());
    };
    let (seat, holds, shown) = overlay.with(|held| (held.seat, held.holds, held.shown))?;
    match tray {
        Tray::Open => {
            let (_, screens) = screens_of(app)?;
            keep_seat(&overlay)?;
            let opened = shown_of(seat, &screens, size_of(holds));
            let now = Shown { kind: Tray::Open, toward: opened.toward };
            let before = if shown.kind == Tray::Open { None } else { focused_beside(app) };
            overlay.with(|held| {
                if shown.kind != Tray::Open {
                    held.before = before;
                }
                held.shown = now;
                held.leaving = None;
            })?;
            placed(panel.as_panel(), opened.frame)?;
            panel.make_key_window();
            if !panel.as_panel().isKeyWindow() {
                panel.make_key_and_order_front();
            }
            told(&overlay, now)
        }
        Tray::Told => {
            let (_, screens) = screens_of(app)?;
            keep_seat(&overlay)?;
            let opened = shown_of(seat, &screens, LINE);
            let now = Shown { kind: Tray::Told, toward: opened.toward };
            overlay.with(|held| {
                held.shown = now;
                held.leaving = None;
            })?;
            placed(panel.as_panel(), opened.frame)?;
            told(&overlay, now)
        }
        Tray::Away => {
            let now = screens_of(app).map_or(Shown { kind: Tray::Away, toward: shown.toward }, |(_, screens)| away_on(seat, &screens));
            let first = leaves_first(shown.kind);
            overlay.with(|held| {
                held.shown = now;
                held.leaving = Some(now);
            })?;
            if first {
                let told_now = told(&overlay, now);
                settle_later(app, now);
                return told_now;
            }
            told(&overlay, now).and(settle(app, now))
        }
    }
}

fn settle(app: &AppHandle, shown: Shown) -> Result<(), String> {
    let overlay = app.state::<Overlay>();
    let Ok(panel) = app.get_webview_panel(OVERLAY) else {
        return Ok(());
    };
    let settling = overlay.with(|held| {
        (settles(held.leaving, shown) && held.shown == shown).then(|| {
            held.leaving = None;
            (held.seat, held.before.take())
        })
    })?;
    let Some((seat, before)) = settling else {
        return Ok(());
    };
    placed(panel.as_panel(), rest_of(seat))?;
    given_back(app, keyboard_back(panel.as_panel().isKeyWindow(), NSRunningApplication::currentApplication().isActive(), before, app_in_front()))
}

fn settle_later(app: &AppHandle, shown: Shown) {
    let later = app.clone();
    drop(tauri::async_runtime::spawn(async move {
        tokio::time::sleep(SETTLE_FOR).await;
        let settling = later.clone();
        drop(later.run_on_main_thread(move || drop(settle(&settling, shown))));
    }));
}

fn press(app: &AppHandle) -> Result<(), String> {
    let shown = app.state::<Overlay>().with(|held| held.shown)?;
    turned(app, pressed(shown.kind))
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
    let (Ok((shown, was)), Ok(at), Ok(size), Ok(scale)) = (overlay.with(|held| (held.shown, held.seat)), window.outer_position(), window.outer_size(), window.scale_factor()) else {
        return;
    };
    let frame = Area { x: f64::from(at.x) / scale, y: f64::from(at.y) / scale, width: f64::from(size.width) / scale, height: f64::from(size.height) / scale };
    let Some(seat) = carried_to(shown.toward, was, frame) else {
        return;
    };
    let crossed = screens_of(window.app_handle()).ok().and_then(|(_, screens)| retold(shown, seat, &screens));
    drop(overlay.with(|held| {
        held.seat = seat;
        held.carried = true;
        if let Some(now) = crossed {
            held.shown = now;
        }
    }));
    if let Some(now) = crossed {
        drop(told(&overlay, now));
    }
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
    match shown.kind {
        Tray::Open => turned(&app, Tray::Open),
        Tray::Away | Tray::Told => Ok(()),
    }
}

#[tauri::command]
pub fn overlay_tell(app: AppHandle, overlay: State<'_, Overlay>, telling: bool) -> Result<(), String> {
    let shown = overlay.with(|held| held.shown)?;
    told_to(shown.kind, telling).map_or(Ok(()), |tray| turned(&app, tray))
}

#[tauri::command]
pub fn overlay_settled(app: AppHandle, overlay: State<'_, Overlay>) -> Result<(), String> {
    let shown = overlay.with(|held| held.shown)?;
    settle(&app, shown)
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
