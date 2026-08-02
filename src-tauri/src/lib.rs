mod attachment;
mod canvas_stream;
mod daemon;
mod homes;
mod launch_agent;
mod provision;
mod settings;
mod ssh;
mod uds;
/* Mostly a test-time concern: the wire-contract ratchets read the renderer's
   and the daemon's TypeScript sources, and the shipped shell has no business
   carrying a copy of either. One value is the exception and it is why this
   module is no longer `#[cfg(test)]` — `tend_build_id` is read at run time, by
   the ensure loop, to decide whether the daemon answering was built from this
   Tend. Everything else in there stays gated. */
mod wire_vocabulary;

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use daemon::{DaemonBootstrap, DaemonCoordinator};
use homes::{HomeManager, HomeStatus, HomeView};
use launch_agent::LaunchAgent;
use serde::Serialize;
use settings::{SettingsIssue, SettingsStore, TendSettings};
use tauri::{Emitter, Manager, Runtime, State};
use uds::{BridgeIssue, DaemonRequest, DaemonResponse};

const LOCAL_HOME_ID: &str = "local";

use crate::attachment::{AttachmentIssue, AttachmentManager, NativeAttachmentEvent};

const NATIVE_PROTOCOL_VERSION: u8 = 1;
const MAIN_WINDOW_VISIBILITY_EVENT: &str = "tend://main-window-visibility";

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
struct MainWindowVisibility {
    visible: bool,
}

fn main_window_visibility_event(visible: bool) -> (&'static str, MainWindowVisibility) {
    (
        MAIN_WINDOW_VISIBILITY_EVENT,
        MainWindowVisibility { visible },
    )
}

fn emit_main_window_visibility<R: Runtime>(app: &tauri::AppHandle<R>, visible: bool) {
    let (event, payload) = main_window_visibility_event(visible);
    let _ = app.emit(event, payload);
}

fn hide_main_window_with_visibility(
    mut emit_visibility: impl FnMut(bool),
    hide: impl FnOnce() -> bool,
) {
    emit_visibility(false);
    if !hide() {
        emit_visibility(true);
    }
}

/// Map a homeId to its daemon socket path against a known set of remote homes.
/// Unknown or malformed homeIds are rejected so the webview can never point the
/// bridge at an arbitrary socket path.
fn resolve_home_socket_path(
    local_socket: &Path,
    homes_directory: &Path,
    remote_homes: &[String],
    home: Option<&str>,
) -> Result<PathBuf, BridgeIssue> {
    match home {
        None | Some(LOCAL_HOME_ID) => Ok(local_socket.to_path_buf()),
        Some(home) => match homes::parse_home_id(home) {
            Some(host) if remote_homes.iter().any(|entry| entry == host) => {
                Ok(homes::forwarded_socket_path(homes_directory, host))
            }
            _ => Err(BridgeIssue::invalid_request()),
        },
    }
}

/// Replace one home's canvas-stream cancellation, cancelling the reader it
/// displaces. The map is keyed by homeId so each home keeps replace-and-cancel
/// semantics independently.
fn replace_home_canvas_stream_cancellation(
    current: &Mutex<HashMap<String, Arc<AtomicBool>>>,
    home: &str,
) -> Result<Arc<AtomicBool>, BridgeIssue> {
    let cancellation = Arc::new(AtomicBool::new(false));
    let mut current = current.lock().map_err(|_| BridgeIssue::unavailable())?;
    if let Some(previous) = current.insert(home.to_owned(), cancellation.clone()) {
        previous.store(true, Ordering::Release);
    }
    Ok(cancellation)
}

struct NativeState {
    settings: SettingsStore,
    socket_path: PathBuf,
    registry_path: PathBuf,
    homes_directory: PathBuf,
    resources_directory: PathBuf,
    daemon: DaemonCoordinator,
    homes: Arc<HomeManager>,
    launch_agent: LaunchAgent,
    attachments: AttachmentManager,
    canvas_stream_cancellations: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl NativeState {
    fn from_app<R: Runtime>(app: &tauri::App<R>) -> Result<Self, ()> {
        let home_directory = app.path().home_dir().map_err(|_| ())?;
        let config_directory = app.path().app_config_dir().map_err(|_| ())?;
        let data_directory = app.path().app_local_data_dir().map_err(|_| ())?;
        let resources_directory = app.path().resource_dir().map_err(|_| ())?;
        Ok(Self {
            settings: SettingsStore::new(
                config_directory.join("settings.json"),
                TendSettings::defaults(&home_directory),
            ),
            socket_path: data_directory.join("tend.sock"),
            registry_path: data_directory.join("session-registry.json"),
            homes_directory: data_directory.join("homes"),
            resources_directory,
            daemon: DaemonCoordinator::default(),
            homes: Arc::new(HomeManager::default()),
            launch_agent: LaunchAgent::new(&home_directory),
            attachments: AttachmentManager::new(),
            canvas_stream_cancellations: Mutex::new(HashMap::new()),
        })
    }

    /// Resolve a homeId to its daemon socket. `None`/`"local"` is the local
    /// sidecar; `"ssh:<host>"` is accepted only when the host is a configured
    /// remote home, so the webview can never point the bridge at an arbitrary
    /// path.
    fn resolve_socket_path(&self, home: Option<&str>) -> Result<PathBuf, BridgeIssue> {
        match home {
            None | Some(LOCAL_HOME_ID) => Ok(self.socket_path.clone()),
            Some(home) => {
                let settings = self
                    .settings
                    .load_or_create()
                    .map_err(|_| BridgeIssue::unavailable())?;
                resolve_home_socket_path(
                    &self.socket_path,
                    &self.homes_directory,
                    &settings.remote_homes,
                    Some(home),
                )
            }
        }
    }

    /// Resolve the bare host alias an attachment command targets. `None` is the
    /// local machine (exactly today's behavior); a `Some(host)` is accepted only
    /// when it is a configured remote home, so the webview cannot open a PTY to
    /// an arbitrary host. Unknown hosts reuse the opaque attachment issue —
    /// attachments carry no invalid-request wire code.
    fn attachment_host(&self, host: Option<&str>) -> Result<Option<String>, AttachmentIssue> {
        match host {
            None => Ok(None),
            Some(host) => {
                let settings = self
                    .settings
                    .load_or_create()
                    .map_err(|_| AttachmentIssue::unavailable())?;
                settings
                    .has_remote_home(host)
                    .then(|| Some(host.to_owned()))
                    .ok_or_else(AttachmentIssue::unavailable)
            }
        }
    }

    /// Load settings and confirm `host` is a configured remote home, the guard
    /// the home-scoped commands share before touching the `HomeManager`.
    fn require_configured_remote_home(&self, host: &str) -> Result<(), SettingsIssue> {
        self.settings
            .load_or_create()?
            .has_remote_home(host)
            .then_some(())
            .ok_or_else(SettingsIssue::unavailable)
    }

    fn begin_canvas_stream(&self, home: &str) -> Result<Arc<AtomicBool>, BridgeIssue> {
        replace_home_canvas_stream_cancellation(&self.canvas_stream_cancellations, home)
    }

    fn cancel_canvas_streams(&self) {
        if let Ok(mut current) = self.canvas_stream_cancellations.lock() {
            for (_, cancellation) in current.drain() {
                cancellation.store(true, Ordering::Release);
            }
        }
    }

    fn ensure_remote_homes(&self, settings: &TendSettings) -> Vec<HomeView> {
        settings
            .remote_homes
            .iter()
            .map(|host| self.homes.ensure(&self.homes_directory, host))
            .collect()
    }

    fn refresh_launch_agent(&self, settings: &TendSettings) -> bool {
        if cfg!(debug_assertions) {
            return false;
        }
        let arguments = daemon::daemon_arguments(&self.socket_path, &self.registry_path, settings);
        daemon::sidecar_path()
            .and_then(|program| self.launch_agent.install(&program, &arguments))
            .is_ok()
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeBootstrap {
    protocol_version: u8,
    socket_path: String,
    settings: TendSettings,
    daemon: DaemonBootstrap,
    remote_homes: Vec<HomeView>,
    login_autostart_enabled: bool,
}

#[tauri::command]
fn native_bootstrap(state: State<'_, NativeState>) -> Result<NativeBootstrap, SettingsIssue> {
    let settings = state.settings.load_or_create()?;
    let login_autostart_enabled = state.refresh_launch_agent(&settings);
    let daemon = state
        .daemon
        .ensure(&state.socket_path, &state.registry_path, &settings);
    let remote_homes = state.ensure_remote_homes(&settings);
    Ok(NativeBootstrap {
        protocol_version: NATIVE_PROTOCOL_VERSION,
        socket_path: state.socket_path.to_string_lossy().into_owned(),
        settings,
        daemon,
        remote_homes,
        login_autostart_enabled,
    })
}

#[tauri::command]
fn native_home_ensure(
    host: String,
    state: State<'_, NativeState>,
) -> Result<HomeView, SettingsIssue> {
    state.require_configured_remote_home(&host)?;
    Ok(state.homes.ensure(&state.homes_directory, &host))
}

/// Run `ssh <arguments>` for one provisioning stage, optionally streaming a
/// local file (the daemon binary) to the remote stdin. No shell is exposed to
/// the webview: the argv is built by the pure `provision` pipeline.
fn run_provision_ssh(arguments: &[String], stdin_file: Option<&Path>) -> Result<String, ()> {
    let mut command = std::process::Command::new("ssh");
    command.args(arguments).env("PATH", daemon::DAEMON_PATH);
    match stdin_file {
        Some(path) => {
            let file = std::fs::File::open(path).map_err(|_| ())?;
            command.stdin(std::process::Stdio::from(file));
        }
        None => {
            command.stdin(std::process::Stdio::null());
        }
    }
    let output = command.output().map_err(|_| ())?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(())
    }
}

/// The live runner injected into the provision pipeline: real ssh, the existing
/// `HomeManager` for the tunnel+probe used by verify-health, and a real sleep.
struct NativeProvisionRunner {
    homes: Arc<HomeManager>,
    homes_directory: PathBuf,
    host: String,
}

impl provision::ProvisionRunner for NativeProvisionRunner {
    fn run_ssh(&self, arguments: &[String], stdin_file: Option<&Path>) -> Result<String, ()> {
        run_provision_ssh(arguments, stdin_file)
    }

    fn ensure_home(&self) -> bool {
        self.homes.ensure(&self.homes_directory, &self.host).status == HomeStatus::Joined
    }

    fn sleep(&self, duration: Duration) {
        std::thread::sleep(duration);
    }
}

#[tauri::command]
async fn native_home_provision(
    host: String,
    state: State<'_, NativeState>,
) -> Result<provision::ProvisionResult, SettingsIssue> {
    state.require_configured_remote_home(&host)?;
    let provision_host = host.clone();
    let resources_directory = state.resources_directory.clone();
    let runner = NativeProvisionRunner {
        homes: state.homes.clone(),
        homes_directory: state.homes_directory.clone(),
        host,
    };
    tauri::async_runtime::spawn_blocking(move || {
        provision::provision_home(&provision_host, &resources_directory, &runner)
    })
    .await
    .map_err(|_| SettingsIssue::unavailable())
}

#[tauri::command]
fn native_settings_get(state: State<'_, NativeState>) -> Result<TendSettings, SettingsIssue> {
    state.settings.load_or_create()
}

#[tauri::command]
fn native_settings_update(
    settings: TendSettings,
    state: State<'_, NativeState>,
) -> Result<TendSettings, SettingsIssue> {
    state.settings.save(&settings)?;
    state.refresh_launch_agent(&settings);
    state.homes.retain(&settings.remote_homes);
    Ok(settings)
}

const DIRECTORY_SUGGESTION_LIMIT: usize = 12;

/// Complete a partially typed absolute (or ~-prefixed) path to existing
/// directories. Hidden directories are offered only once the typed segment
/// itself starts with a dot.
#[tauri::command]
fn native_directory_suggestions(prefix: String) -> Vec<String> {
    let home = std::env::var("HOME").unwrap_or_default();
    let expanded = match prefix.strip_prefix('~') {
        Some(rest) if !home.is_empty() => format!("{home}{rest}"),
        _ => prefix,
    };
    if !expanded.starts_with('/') {
        return Vec::new();
    }
    let Some((parent, partial)) = expanded.rsplit_once('/') else {
        return Vec::new();
    };
    let parent = if parent.is_empty() { "/" } else { parent };
    let Ok(entries) = std::fs::read_dir(parent) else {
        return Vec::new();
    };
    let partial_lower = partial.to_lowercase();
    let wants_hidden = partial.starts_with('.');
    let mut directories: Vec<String> = entries
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.path().is_dir())
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| {
            (wants_hidden || !name.starts_with('.'))
                && name.to_lowercase().starts_with(&partial_lower)
        })
        .map(|name| {
            if parent == "/" {
                format!("/{name}")
            } else {
                format!("{parent}/{name}")
            }
        })
        .collect();
    directories.sort();
    directories.truncate(DIRECTORY_SUGGESTION_LIMIT);
    directories
}

#[tauri::command]
async fn native_daemon_request(
    request: DaemonRequest,
    home: Option<String>,
    state: State<'_, NativeState>,
) -> Result<DaemonResponse, BridgeIssue> {
    let socket_path = state.resolve_socket_path(home.as_deref())?;
    tauri::async_runtime::spawn_blocking(move || uds::round_trip(&socket_path, &request))
        .await
        .map_err(|_| BridgeIssue::unavailable())?
}

#[tauri::command]
async fn native_canvas_stream(
    home: Option<String>,
    channel: tauri::ipc::Channel<canvas_stream::NativeCanvasTransportEvent>,
    state: State<'_, NativeState>,
) -> Result<(), BridgeIssue> {
    let socket_path = state.resolve_socket_path(home.as_deref())?;
    let cancellation =
        state.begin_canvas_stream(home.as_deref().unwrap_or(LOCAL_HOME_ID))?;
    tauri::async_runtime::spawn_blocking(move || {
        canvas_stream::stream_canvas(&socket_path, channel, cancellation)
    })
    .await
    .map_err(|_| BridgeIssue::unavailable())?
}

#[tauri::command]
async fn native_attachment_attach(
    attachment_id: String,
    rows: u16,
    cols: u16,
    channel: tauri::ipc::Channel<NativeAttachmentEvent>,
    host: Option<String>,
    state: State<'_, NativeState>,
) -> Result<(), AttachmentIssue> {
    let host = state.attachment_host(host.as_deref())?;
    let attachments = state.attachments.clone();
    tauri::async_runtime::spawn_blocking(move || {
        attachments.attach(host.as_deref(), &attachment_id, rows, cols, move |event| {
            channel.send(event).map_err(|_| ())
        })
    })
    .await
    .map_err(|_| AttachmentIssue::unavailable())?
}

#[tauri::command]
async fn native_attachment_write(
    attachment_id: String,
    bytes: Vec<u8>,
    host: Option<String>,
    state: State<'_, NativeState>,
) -> Result<(), AttachmentIssue> {
    let host = state.attachment_host(host.as_deref())?;
    let attachments = state.attachments.clone();
    tauri::async_runtime::spawn_blocking(move || {
        attachments.write(host.as_deref(), &attachment_id, &bytes)
    })
    .await
    .map_err(|_| AttachmentIssue::unavailable())?
}

#[tauri::command]
async fn native_attachment_resize(
    attachment_id: String,
    rows: u16,
    cols: u16,
    host: Option<String>,
    state: State<'_, NativeState>,
) -> Result<(), AttachmentIssue> {
    let host = state.attachment_host(host.as_deref())?;
    let attachments = state.attachments.clone();
    tauri::async_runtime::spawn_blocking(move || {
        attachments.resize(host.as_deref(), &attachment_id, rows, cols)
    })
    .await
    .map_err(|_| AttachmentIssue::unavailable())?
}

#[tauri::command]
async fn native_attachment_detach(
    attachment_id: String,
    host: Option<String>,
    state: State<'_, NativeState>,
) -> Result<(), AttachmentIssue> {
    let host = state.attachment_host(host.as_deref())?;
    let attachments = state.attachments.clone();
    tauri::async_runtime::spawn_blocking(move || {
        attachments.detach(host.as_deref(), &attachment_id)
    })
    .await
    .map_err(|_| AttachmentIssue::unavailable())?
}

fn begin_shutdown<R: Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(state) = app.try_state::<NativeState>() {
        state.cancel_canvas_streams();
        state.attachments.shutdown();
        state.homes.shutdown();
    }
}

fn show_main_window<R: Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let shown = window.show().is_ok();
        let unminimized = window.unminimize().is_ok();
        if shown && unminimized {
            emit_main_window_visibility(app, true);
        }
        let _ = window.set_focus();
    }
}

/// Keep the overlay title bar's traffic lights vertically centered. The
/// config's trafficLightPosition is applied by tao's view drawRect, but a
/// webview window rarely redraws that view, so macOS resets the buttons on
/// focus/resize/theme changes. Reapplying here mirrors tao's own logic.
/// Must run on the main thread (RunEvent callbacks are).
#[cfg(target_os = "macos")]
fn reapply_traffic_light_inset(app: &tauri::AppHandle) {
    const INSET_X: f64 = 20.0;
    const INSET_Y: f64 = 28.0;
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Ok(ns_window_ptr) = window.ns_window() else {
        return;
    };
    unsafe {
        use objc2_app_kit::{NSWindow, NSWindowButton};
        let ns_window = &*(ns_window_ptr as *const NSWindow);
        let (Some(close), Some(miniaturize), Some(zoom)) = (
            ns_window.standardWindowButton(NSWindowButton::CloseButton),
            ns_window.standardWindowButton(NSWindowButton::MiniaturizeButton),
            ns_window.standardWindowButton(NSWindowButton::ZoomButton),
        ) else {
            return;
        };
        let Some(container) = close.superview().and_then(|view| view.superview()) else {
            return;
        };
        let close_rect = close.frame();
        let title_bar_height = close_rect.size.height + INSET_Y;
        let mut title_bar_rect = container.frame();
        title_bar_rect.size.height = title_bar_height;
        title_bar_rect.origin.y = ns_window.frame().size.height - title_bar_height;
        container.setFrame(title_bar_rect);
        let space_between = miniaturize.frame().origin.x - close_rect.origin.x;
        for (index, button) in [&*close, &*miniaturize, &*zoom].into_iter().enumerate() {
            let mut rect = button.frame();
            rect.origin.x = INSET_X + (index as f64 * space_between);
            button.setFrameOrigin(rect.origin);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // Tauri requires single-instance to be the first registered plugin.
        .plugin(tauri_plugin_single_instance::init(
            |app, _arguments, _cwd| {
                show_main_window(app);
            },
        ))
        .invoke_handler(tauri::generate_handler![
            native_bootstrap,
            native_home_ensure,
            native_home_provision,
            native_settings_get,
            native_settings_update,
            native_directory_suggestions,
            native_daemon_request,
            native_canvas_stream,
            native_attachment_attach,
            native_attachment_write,
            native_attachment_resize,
            native_attachment_detach
        ])
        .setup(|app| {
            let native_state = NativeState::from_app(app)
                .map_err(|()| std::io::Error::other("Tend native state is unavailable."))?;
            app.manage(native_state);
            show_main_window(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Tend native application could not start");

    app.run(|app, event| match event {
        tauri::RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::CloseRequested { api, .. },
            ..
        } if label == "main" => {
            api.prevent_close();
            if let Some(window) = app.get_webview_window("main") {
                hide_main_window_with_visibility(
                    |visible| emit_main_window_visibility(app, visible),
                    || window.hide().is_ok(),
                );
            }
        }
        tauri::RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::Destroyed,
            ..
        } if label == "main" => begin_shutdown(app),
        #[cfg(target_os = "macos")]
        tauri::RunEvent::WindowEvent {
            label,
            event:
                tauri::WindowEvent::Focused(_)
                | tauri::WindowEvent::Resized(_)
                | tauri::WindowEvent::ThemeChanged(_),
            ..
        } if label == "main" => reapply_traffic_light_inset(app),
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen {
            has_visible_windows: false,
            ..
        } => show_main_window(app),
        tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit => begin_shutdown(app),
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use std::{
        collections::HashMap,
        sync::{Mutex, atomic::Ordering},
    };

    use serde_json::json;

    use super::{
        MAIN_WINDOW_VISIBILITY_EVENT, NativeBootstrap, TendSettings,
        hide_main_window_with_visibility, main_window_visibility_event,
        replace_home_canvas_stream_cancellation,
    };
    use crate::daemon::{DaemonBootstrap, DaemonStatus};
    use crate::homes::forwarded_socket_path;

    #[test]
    fn bootstrap_serialization_includes_the_login_autostart_contract() {
        let bootstrap = NativeBootstrap {
            protocol_version: 1,
            socket_path: "/runtime/tend.sock".into(),
            settings: TendSettings {
                appearance: Default::default(),
                contexts_directory: "/contexts".into(),
                repository_path: "/repository".into(),
                remote_homes: Vec::new(),
                board_enabled: false,
            },
            daemon: DaemonBootstrap {
                status: DaemonStatus::Joined,
                issue: None,
            },
            remote_homes: Vec::new(),
            login_autostart_enabled: false,
        };

        assert_eq!(
            serde_json::to_value(bootstrap).expect("serialize bootstrap"),
            json!({
                "protocolVersion": 1,
                "socketPath": "/runtime/tend.sock",
                "settings": {
                    "appearance": "light",
                    "contextsDirectory": "/contexts",
                    "repositoryPath": "/repository",
                },
                "daemon": { "status": "joined" },
                "remoteHomes": [],
                "loginAutostartEnabled": false,
            }),
        );
    }

    #[test]
    fn both_bridge_commands_reject_unknown_or_malformed_homes() {
        let local = std::path::Path::new("/runtime/tend.sock");
        let homes = std::path::Path::new("/data/homes");
        let configured = vec!["devbox".to_owned()];

        assert_eq!(
            super::resolve_home_socket_path(local, homes, &configured, None),
            Ok(local.to_path_buf()),
        );
        assert_eq!(
            super::resolve_home_socket_path(local, homes, &configured, Some("local")),
            Ok(local.to_path_buf()),
        );
        assert_eq!(
            super::resolve_home_socket_path(local, homes, &configured, Some("ssh:devbox")),
            Ok(std::path::PathBuf::from("/data/homes/devbox.sock")),
        );
        for rejected in ["ssh:ghost", "ssh:user@devbox", "ssh:", "devbox", "../secret"] {
            assert_eq!(
                super::resolve_home_socket_path(local, homes, &configured, Some(rejected)),
                Err(crate::uds::BridgeIssue::invalid_request()),
                "accepted {rejected}",
            );
        }
    }

    #[test]
    fn replacing_a_home_canvas_stream_cancels_only_that_homes_reader() {
        let streams = Mutex::new(HashMap::new());
        let local =
            replace_home_canvas_stream_cancellation(&streams, "local").expect("start local");
        let remote = replace_home_canvas_stream_cancellation(&streams, "ssh:devbox")
            .expect("start remote");

        let local_replacement =
            replace_home_canvas_stream_cancellation(&streams, "local").expect("replace local");

        assert!(local.load(Ordering::Acquire));
        assert!(!remote.load(Ordering::Acquire));
        assert!(!local_replacement.load(Ordering::Acquire));
    }

    #[test]
    fn a_forwarded_socket_never_collides_with_the_local_socket() {
        assert_eq!(
            forwarded_socket_path(std::path::Path::new("/data/homes"), "devbox"),
            std::path::Path::new("/data/homes/devbox.sock"),
        );
    }

    #[test]
    fn main_window_visibility_event_has_the_exact_frontend_contract() {
        assert_eq!(
            MAIN_WINDOW_VISIBILITY_EVENT,
            "tend://main-window-visibility"
        );
        for visible in [false, true] {
            let (event, payload) = main_window_visibility_event(visible);
            assert_eq!(event, "tend://main-window-visibility");
            assert_eq!(
                serde_json::to_value(payload).expect("serialize visibility"),
                json!({ "visible": visible })
            );
        }
    }

    #[test]
    fn main_window_close_emits_hidden_before_hiding() {
        let actions = Mutex::new(Vec::new());

        hide_main_window_with_visibility(
            |visible| {
                actions.lock().expect("actions lock").push(if visible {
                    "emit-visible"
                } else {
                    "emit-hidden"
                })
            },
            || {
                actions.lock().expect("actions lock").push("hide");
                true
            },
        );

        assert_eq!(
            *actions.lock().expect("actions lock"),
            ["emit-hidden", "hide"]
        );
    }

    #[test]
    fn main_window_close_rolls_visibility_back_when_hide_fails() {
        let actions = Mutex::new(Vec::new());

        hide_main_window_with_visibility(
            |visible| {
                actions.lock().expect("actions lock").push(if visible {
                    "emit-visible"
                } else {
                    "emit-hidden"
                })
            },
            || {
                actions.lock().expect("actions lock").push("hide");
                false
            },
        );

        assert_eq!(
            *actions.lock().expect("actions lock"),
            ["emit-hidden", "hide", "emit-visible"]
        );
    }
}
