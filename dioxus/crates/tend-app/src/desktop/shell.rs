//! The window around the board: one app per install, its frame kept in the app's own data folder,
//! ⌘W and the close button hide it, the Dock brings it back, ⌘Q quits, links open in the browser
//! (Dioxus hands every http, https and mailto navigation to it) and the traffic lights sit in the
//! tab strip, with room kept for them.

use std::io;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tend_world::{Files, Install, Lock, LockFault};
use tokio::net::{UnixListener, UnixStream};

/// The window's frame in logical pixels, as the person last left it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// A first launch's window, and the smallest one the board lays out in (the TS shell's).
pub const FIRST: Frame = Frame { x: 120.0, y: 80.0, width: 1280.0, height: 820.0 };
pub const SMALLEST: (f64, f64) = (780.0, 560.0);

fn frame_file(install: &Install) -> PathBuf {
    install.data_dir.join("window.json")
}

/// The frame the app last saved for `install`; a first launch, or a file it cannot read, opens at
/// [`FIRST`]. A saved frame smaller than [`SMALLEST`] grows to it.
pub async fn saved_frame(install: &Install, files: &dyn Files) -> Frame {
    let saved = files.read(&frame_file(install)).await.ok().and_then(|bytes| serde_json::from_slice::<Frame>(&bytes).ok());
    let frame = saved.unwrap_or(FIRST);
    Frame { width: frame.width.max(SMALLEST.0), height: frame.height.max(SMALLEST.1), ..frame }
}

/// Keeps `frame` for the next launch, in the install's own data folder.
///
/// # Errors
/// The file cannot be written.
pub async fn save_frame(install: &Install, files: &dyn Files, frame: Frame) -> io::Result<()> {
    files.write_atomic(&frame_file(install), serde_json::to_vec(&frame)?.into()).await
}

/// This launch's standing among the app's launches on one install.
pub enum Launch {
    /// The only one running: it shows the window, and each later launch arrives through `Arrivals`.
    First(Arrivals),
    /// Another launch holds the install; it has been told to come forward, and this one ends.
    Later,
}

/// Later launches knocking: the first launch brings its window forward on each.
pub struct Arrivals {
    listener: UnixListener,
    _held: Lock,
}

impl Arrivals {
    /// Resolves when a later launch arrives.
    ///
    /// # Errors
    /// The socket stopped taking connections.
    pub async fn next(&self) -> io::Result<()> {
        self.listener.accept().await.map(drop)
    }
}

/// Claims `install` for this launch: the first takes the install's app lock and listens beside
/// it; a later one knocks there and is told it is `Later`. The system lets the lock go when the
/// first launch ends, however it ends, so a crash never locks the app out.
///
/// # Errors
/// The lock or the socket cannot be made.
pub async fn claim(install: &Install, files: &dyn Files) -> io::Result<Launch> {
    let knock = install.data_dir.join("app.sock");
    match files.lock(&install.data_dir.join("app.lock"), "app").await {
        Ok(held) => {
            files.remove(&knock).await?;
            Ok(Launch::First(Arrivals { listener: UnixListener::bind(&knock)?, _held: held }))
        }
        Err(LockFault::Held { .. }) => {
            if let Err(error) = UnixStream::connect(&knock).await {
                tracing::warn!(%error, "the running app is not listening yet; it shows its window when it starts");
            }
            Ok(Launch::Later)
        }
        Err(LockFault::Io(error)) => Err(error),
    }
}

#[cfg(feature = "desktop")]
pub use window::{chrome, come_forward, desktop_config, press_title_bar, sheeted, use_lights};

#[cfg(feature = "desktop")]
mod window {
    use std::borrow::Cow;
    use std::cell::RefCell;
    use std::rc::Rc;
    use std::sync::Arc;

    use dioxus::desktop::muda::{Menu, PredefinedMenuItem, Submenu};
    use dioxus::desktop::tao::event::{Event, WindowEvent};
    use dioxus::desktop::tao::window::Window;
    use dioxus::desktop::wry::http::Response;
    use dioxus::desktop::wry::http::header::{CONTENT_TYPE, HeaderValue};
    use dioxus::desktop::{Config, LogicalPosition, LogicalSize, WindowBuilder, WindowCloseBehaviour, use_window, use_wry_event_handler};
    use dioxus::prelude::*;
    use tend_world::{Files, Install};

    use super::{Arrivals, Frame, SMALLEST, save_frame, saved_frame};
    use crate::desktop::standing::APPEARANCE_SCRIPT;
    use crate::face::atlas;
    use crate::sheet::SHEET;

    const SHEET_SCHEME: &str = "tend-sheet";

    /// What shows a press's tip on hover and on keyboard focus.
    const TIP_SCRIPT: &str = include_str!("../windows/tip.js");

    /// What brings a window's keys to it when the focus is on nothing.
    const KEYS_SCRIPT: &str = include_str!("../windows/keys.js");

    /// What walks the pane under the pointer on the mouse's back and forward buttons and a swipe.
    const WALK_SCRIPT: &str = include_str!("../windows/walk.js");

    /// The tab strip's height, which the native traffic lights are centred in. The app has no page
    /// zoom, so a CSS pixel stays a point.
    const TAB_STRIP: f64 = 44.0;

    /// How far in from the window's edge the lights start.
    #[cfg(target_os = "macos")]
    const LIGHTS_FROM_EDGE: f64 = 14.0;

    /// The strip's measures for the page, with the room the lights take at its head: the edge, the
    /// board's 78 pt gutter, and the bar's gap.
    fn strip_rule() -> String {
        let lights = if cfg!(target_os = "macos") { "--lights-clear:104px" } else { "" };
        format!(":root{{--tab-strip:{TAB_STRIP}px;{lights}}}")
    }

    /// Keeps this window's traffic lights in the tab strip: AppKit puts them back each time it lays
    /// the title bar out. Mount it once in each window's root. Tao's own inset never lands, because
    /// wry replaces the content view whose drawing would have applied it. In full screen the lights
    /// are hidden, and the strip gives back their room.
    /// Answers whether the window is in full screen now.
    pub fn use_lights() -> Signal<bool> {
        let window = use_window().window.clone();
        let mut full = use_signal(|| full_screen(&window));
        use_hook(|| seat_lights(&window));
        use_wry_event_handler(move |event, _| {
            if let Event::WindowEvent { event: WindowEvent::Resized(_) | WindowEvent::Focused(_) | WindowEvent::ThemeChanged(_), .. } = event {
                seat_lights(&window);
                let now = full_screen(&window);
                if *full.peek() != now {
                    full.set(now);
                }
            }
        });
        full
    }

    /// A press on the tab strip between its presses, as on a title bar: the second press of a
    /// double-click does what the system's setting says, and any other moves the window. Read from
    /// the press itself, because the window drag takes the press's release, so the page never hears
    /// a double-click.
    pub fn press_title_bar() {
        let window = dioxus::desktop::window();
        if clicks() < 2 {
            window.drag();
            return;
        }
        let window = &window.window;
        match double_click_action() {
            DoubleClick::Zoom if !full_screen(window) => window.set_maximized(!window.is_maximized()),
            DoubleClick::Minimize => window.set_minimized(true),
            DoubleClick::Zoom | DoubleClick::Nothing => {}
        }
    }

    /// How many presses make up the press the app is handling now.
    #[cfg(target_os = "macos")]
    fn clicks() -> isize {
        use objc2_app_kit::NSApplication;
        let Some(main) = objc2_foundation::MainThreadMarker::new() else { return 1 };
        NSApplication::sharedApplication(main).currentEvent().map_or(1, |event| event.clickCount())
    }

    #[cfg(not(target_os = "macos"))]
    fn clicks() -> isize {
        1
    }

    /// What the system's "Double-click a window's title bar to" setting asks for. macOS 15's Fill
    /// zooms here.
    enum DoubleClick {
        Zoom,
        Minimize,
        Nothing,
    }

    #[cfg(target_os = "macos")]
    fn double_click_action() -> DoubleClick {
        use objc2_foundation::{NSString, NSUserDefaults};
        let chosen = NSUserDefaults::standardUserDefaults().stringForKey(&NSString::from_str("AppleActionOnDoubleClick"));
        match chosen.map(|chosen| chosen.to_string()).as_deref() {
            Some("Minimize") => DoubleClick::Minimize,
            Some("None") => DoubleClick::Nothing,
            _ => DoubleClick::Zoom,
        }
    }

    #[cfg(not(target_os = "macos"))]
    fn double_click_action() -> DoubleClick {
        DoubleClick::Zoom
    }

    #[cfg(target_os = "macos")]
    fn full_screen(window: &Window) -> bool {
        use dioxus::desktop::tao::platform::macos::WindowExtMacOS;
        use objc2_app_kit::{NSWindow, NSWindowStyleMask};
        // SAFETY: `ns_window` is this live window's NSWindow, read on the main thread that runs it.
        let window = unsafe { &*window.ns_window().cast::<NSWindow>() };
        window.styleMask().contains(NSWindowStyleMask::FullScreen)
    }

    #[cfg(not(target_os = "macos"))]
    fn full_screen(window: &Window) -> bool {
        window.fullscreen().is_some()
    }

    #[cfg(target_os = "macos")]
    fn seat_lights(window: &Window) {
        use dioxus::desktop::tao::platform::macos::WindowExtMacOS;
        use objc2_app_kit::{NSWindow, NSWindowButton};
        use objc2_foundation::NSPoint;

        // SAFETY: `ns_window` is this live window's NSWindow, and only the main thread's event loop
        // and the window's root, which it runs, get here.
        let window = unsafe { &*window.ns_window().cast::<NSWindow>() };
        let lights =
            [NSWindowButton::CloseButton, NSWindowButton::MiniaturizeButton, NSWindowButton::ZoomButton].map(|light| window.standardWindowButton(light));
        let [Some(close), Some(minimize), Some(zoom)] = lights else { return };
        // SAFETY: only reads which views hold the light, on the main thread, as above.
        let bar = unsafe { close.superview().and_then(|view| view.superview()) };
        let Some(bar) = bar else { return };
        let mut frame = bar.frame();
        frame.size.height = TAB_STRIP;
        frame.origin.y = window.frame().size.height - TAB_STRIP;
        bar.setFrame(frame);
        let step = minimize.frame().origin.x - close.frame().origin.x;
        let mut x = LIGHTS_FROM_EDGE;
        for light in [close, minimize, zoom] {
            light.setFrameOrigin(NSPoint::new(x, (TAB_STRIP - light.frame().size.height) / 2.0));
            x += step;
        }
    }

    #[cfg(not(target_os = "macos"))]
    fn seat_lights(_: &Window) {}

    /// The desktop app's config: the window at its saved frame, titled Tend; close hides it, the Dock shows it again, and its frame is kept
    /// in `install`'s data folder each time it hides and when the app quits.
    pub async fn desktop_config(install: &Install, store: Arc<dyn Files>) -> Config {
        let frame = saved_frame(install, store.as_ref()).await;
        let window = chrome().with_position(LogicalPosition::new(frame.x, frame.y)).with_inner_size(LogicalSize::new(frame.width, frame.height));
        let shown: Rc<RefCell<Option<Arc<Window>>>> = Rc::default();
        let held = shown.clone();
        let install = install.clone();
        sheeted(window)
            .with_close_behaviour(WindowCloseBehaviour::WindowHides)
            .with_on_window(move |window, _| *held.borrow_mut() = Some(window))
            .with_custom_event_handler(move |event, _| {
                let Some(window) = shown.borrow().clone() else { return };
                match event {
                    Event::WindowEvent { event: WindowEvent::CloseRequested, .. } | Event::LoopDestroyed => keep(&install, store.as_ref(), &window),
                    Event::Reopen { has_visible_windows: false, .. } => forward(&window),
                    _ => {}
                }
            })
    }

    /// The app's menus. Dioxus's own offer Close Window, which would take ⌘W for itself, and ⌘W closes
    /// the focused pane; a window's red light closes it.
    fn menu() -> Menu {
        let (menu, window, edit) = (Menu::new(), Submenu::new("Window", true), Submenu::new("Edit", true));
        let built = window
            .append_items(&[
                &PredefinedMenuItem::fullscreen(None),
                &PredefinedMenuItem::separator(),
                &PredefinedMenuItem::hide(None),
                &PredefinedMenuItem::hide_others(None),
                &PredefinedMenuItem::show_all(None),
                &PredefinedMenuItem::maximize(None),
                &PredefinedMenuItem::minimize(None),
                &PredefinedMenuItem::separator(),
                &PredefinedMenuItem::quit(None),
            ])
            .and_then(|()| {
                edit.append_items(&[
                    &PredefinedMenuItem::undo(None),
                    &PredefinedMenuItem::redo(None),
                    &PredefinedMenuItem::separator(),
                    &PredefinedMenuItem::cut(None),
                    &PredefinedMenuItem::copy(None),
                    &PredefinedMenuItem::paste(None),
                    &PredefinedMenuItem::separator(),
                    &PredefinedMenuItem::select_all(None),
                ])
            })
            .and_then(|()| menu.append_items(&[&window, &edit]));
        if let Err(why) = built {
            tracing::warn!(%why, "the menus did not build");
        }
        menu
    }

    /// A window's config with the page's head: the sheet, and its appearance before it shows. Every
    /// window starts here; it is on no page otherwise. The sheet is served by link because Dioxus
    /// copies the head for each request the page makes, each event included.
    pub fn sheeted(window: WindowBuilder) -> Config {
        let strip_rule = strip_rule();
        let head = format!(
            r#"<link rel="stylesheet" href="{SHEET_SCHEME}://sheet.css"><style>{strip_rule}</style><script>{APPEARANCE_SCRIPT}</script><script>{TIP_SCRIPT}</script><script>{KEYS_SCRIPT}</script><script>{WALK_SCRIPT}</script>"#
        );
        Config::new().with_window(window).with_menu(menu()).with_custom_head(head).with_custom_protocol(SHEET_SCHEME, |_, request| {
            match atlas(request.uri().path()) {
                Some(atlas) => served(atlas, "image/png"),
                None => served(SHEET.as_bytes(), "text/css"),
            }
        })
    }

    fn served(bytes: &'static [u8], kind: &'static str) -> Response<Cow<'static, [u8]>> {
        let mut answer = Response::new(Cow::Borrowed(bytes));
        answer.headers_mut().insert(CONTENT_TYPE, HeaderValue::from_static(kind));
        answer
    }

    /// Every Tend window's chrome: titled Tend, never smaller than the board lays out in, its page
    /// running under a title bar with no title, for `use_lights` to place the lights in.
    pub fn chrome() -> WindowBuilder {
        let window = WindowBuilder::new().with_title("Tend").with_min_inner_size(LogicalSize::new(SMALLEST.0, SMALLEST.1));
        #[cfg(target_os = "macos")]
        let window = {
            use dioxus::desktop::tao::platform::macos::WindowBuilderExtMacOS;
            window.with_titlebar_transparent(true).with_title_hidden(true).with_fullsize_content_view(true)
        };
        window
    }

    /// Brings the window forward each time a later launch arrives; mount it once, in the root.
    pub async fn come_forward(arrivals: Arrivals) {
        while arrivals.next().await.is_ok() {
            forward(&dioxus::desktop::window().window);
        }
    }

    fn forward(window: &Window) {
        window.set_visible(true);
        window.set_focus();
    }

    /// Saves the window's frame now, before it hides or the app ends; the event loop waits on the
    /// one small write.
    fn keep(install: &Install, files: &dyn Files, window: &Window) {
        let scale = window.scale_factor();
        let (Ok(at), size) = (window.outer_position(), window.inner_size()) else { return };
        let (at, size) = (at.to_logical::<f64>(scale), size.to_logical::<f64>(scale));
        let frame = Frame { x: at.x, y: at.y, width: size.width, height: size.height };
        if let Err(error) = futures::executor::block_on(save_frame(install, files, frame)) {
            tracing::warn!(%error, "the window's frame could not be kept");
        }
    }
}
