/* `#[tauri::command]` on an async command with reference inputs (tauri-macros
   2.6.3, `command/wrapper.rs`) emits `let _: &dyn AsyncCommandMustReturnResult
   = &_check;` inside a module-level `const _`, spanned to the command's return
   type; no attribute on the command or on `generate_handler!` reaches it, so
   the allow is this file's alone: every submodule declared below re-denies
   the lint, and every real `let _ =` in this file still carries its own
   reason or handles its result. */
#![allow(clippy::let_underscore_must_use, reason = "tauri::command's async return-type check expands to a module-level non-binding let")]

#[deny(clippy::let_underscore_must_use)]
mod attachment;
#[deny(clippy::let_underscore_must_use)]
mod board_stream;
#[deny(clippy::let_underscore_must_use)]
mod daemon;
#[deny(clippy::let_underscore_must_use)]
mod daemon_log;
#[deny(clippy::let_underscore_must_use)]
mod daemon_restart;
#[deny(clippy::let_underscore_must_use)]
mod launch_agent;
#[deny(clippy::let_underscore_must_use)]
mod machine_file_link;
#[deny(clippy::let_underscore_must_use)]
mod preferences;
#[deny(clippy::let_underscore_must_use)]
mod request_cancellation;
#[deny(clippy::let_underscore_must_use)]
mod settings;
#[deny(clippy::let_underscore_must_use)]
mod uds;
/* Mostly a test-time concern: the wire-contract ratchets read the renderer's
and the daemon's TypeScript sources, and the shipped shell has no business
carrying a copy of either. One value is the exception and it is why this
module is no longer `#[cfg(test)]` — `tend_build_id` is read at run time, by
the ensure loop, to decide whether the daemon answering was built from this
Tend. Everything else in there stays gated. */
#[deny(clippy::let_underscore_must_use)]
mod wire_vocabulary;

use std::{
    collections::HashMap,
    fs::{self, OpenOptions},
    os::unix::fs::{MetadataExt, OpenOptionsExt, PermissionsExt},
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

use daemon::{DaemonBootstrap, DaemonCoordinator, DaemonOwner, DaemonStatus};
use launch_agent::{LaunchAgent, LaunchAgentActivation};
use preferences::{PreferencesIssue, PreferencesStore};
use serde::Serialize;
use settings::{SettingsIssue, SettingsStore, TendSettings};
use tauri::{Emitter, Manager, Runtime, State};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};
use uds::{BridgeIssue, DaemonRequest, DaemonResponse};

use crate::desktop::attachment::{AttachmentIssue, AttachmentManager, NativeAttachmentEvent};

const NATIVE_PROTOCOL_VERSION: u8 = 1;
/// The window frame that comes back at the next launch: where it stood, how
/// big, maximized or full screen. Visibility is deliberately not among them —
/// the window is born hidden and shown by `setup` once the shell stands, and
/// a frame remembered while hidden must never keep the next launch dark.
const WINDOW_STATE_FLAGS: StateFlags = StateFlags::SIZE
    .union(StateFlags::POSITION)
    .union(StateFlags::MAXIMIZED)
    .union(StateFlags::FULLSCREEN);

/// Writes the window frame to disk. The plugin keeps the frame in memory as
/// the window moves and only ever writes on request; closing the main window
/// hides it rather than closing it, so both the hide and the exit ask.
fn remember_window_frame<R: Runtime>(app: &tauri::AppHandle<R>) {
    if let Err(error) = app.save_window_state(WINDOW_STATE_FLAGS) {
        eprintln!("[tend shell] the window frame could not be remembered: {error}");
    }
}
const MAIN_WINDOW_VISIBILITY_EVENT: &str = "tend://main-window-visibility";

fn prepare_private_data_directory(path: &Path) -> Result<(), ()> {
    fs::create_dir_all(path).map_err(|_| ())?;

    let mut options = OpenOptions::new();
    options
        .read(true)
        .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC);
    let directory = options.open(path).map_err(|_| ())?;
    let before = directory.metadata().map_err(|_| ())?;
    if !before.is_dir() || before.uid() != daemon::current_uid() {
        return Err(());
    }

    directory
        .set_permissions(fs::Permissions::from_mode(0o700))
        .map_err(|_| ())?;
    let after = directory.metadata().map_err(|_| ())?;
    let standing = fs::symlink_metadata(path).map_err(|_| ())?;
    if !standing.is_dir()
        || standing.dev() != after.dev()
        || standing.ino() != after.ino()
        || standing.uid() != after.uid()
        || (after.mode() & 0o7777) != 0o700
    {
        return Err(());
    }
    Ok(())
}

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
    if let Err(error) = app.emit(event, payload) {
        eprintln!("[tend shell] the main window's visibility could not be announced: {error}");
    }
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

struct BoardStreamSlot {
    stream_id: String,
    cancellation: Arc<AtomicBool>,
}

type BoardStreamSlots = HashMap<String, BoardStreamSlot>;

/// One board reader per window. The attempt ID fences delayed renderer stops;
/// pointer identity fences an old blocking worker's final retirement.
fn replace_board_stream_cancellation(
    slots: &Mutex<BoardStreamSlots>,
    label: &str,
    stream_id: &str,
) -> Result<Arc<AtomicBool>, BridgeIssue> {
    let cancellation = Arc::new(AtomicBool::new(false));
    let mut slots = slots.lock().map_err(|_| BridgeIssue::unavailable())?;
    let next = BoardStreamSlot { stream_id: stream_id.to_owned(), cancellation: cancellation.clone() };
    if let Some(previous) = slots.insert(label.to_owned(), next) {
        previous.cancellation.store(true, Ordering::Release);
    }
    Ok(cancellation)
}

fn cancel_board_stream_attempt(slots: &Mutex<BoardStreamSlots>, label: &str, stream_id: &str) {
    if let Ok(mut slots) = slots.lock()
        && slots.get(label).is_some_and(|slot| slot.stream_id == stream_id)
        && let Some(slot) = slots.remove(label)
    {
        slot.cancellation.store(true, Ordering::Release);
    }
}

fn finish_board_stream_cancellation(slots: &Mutex<BoardStreamSlots>, label: &str, cancellation: &Arc<AtomicBool>) {
    if let Ok(mut slots) = slots.lock()
        && slots.get(label).is_some_and(|slot| Arc::ptr_eq(&slot.cancellation, cancellation))
    {
        slots.remove(label);
    }
}

/// Window closure cancels whichever attempt it currently owns.
fn cancel_stream_slot(slots: &Mutex<BoardStreamSlots>, label: &str) {
    if let Ok(mut slots) = slots.lock()
        && let Some(slot) = slots.remove(label)
    {
        slot.cancellation.store(true, Ordering::Release);
    }
}

type ConversationStreamSlots = HashMap<String, HashMap<String, Arc<AtomicBool>>>;

/// Conversation readers are addressed below the window: every visible pane
/// (and every briefly retained background tab) owns one logical channel.
fn begin_conversation_stream_cancellation(
    slots: &Mutex<ConversationStreamSlots>,
    label: &str,
    stream_id: &str,
) -> Result<Arc<AtomicBool>, BridgeIssue> {
    let cancellation = Arc::new(AtomicBool::new(false));
    let mut slots = slots.lock().map_err(|_| BridgeIssue::unavailable())?;
    let window = slots.entry(label.to_owned()).or_default();
    if let Some(previous) = window.insert(stream_id.to_owned(), cancellation.clone()) {
        previous.store(true, Ordering::Release);
    }
    Ok(cancellation)
}

/// The stream command runs asynchronously after its registration command has
/// acknowledged. It may only adopt the slot that handshake already installed;
/// a stop which arrived in between removes it and therefore prevents startup.
fn registered_conversation_stream_cancellation(
    slots: &Mutex<ConversationStreamSlots>,
    label: &str,
    stream_id: &str,
) -> Result<Arc<AtomicBool>, BridgeIssue> {
    slots
        .lock()
        .map_err(|_| BridgeIssue::unavailable())?
        .get(label)
        .and_then(|window| window.get(stream_id))
        .cloned()
        .ok_or_else(BridgeIssue::unavailable)
}

/// Forget a reader that ended on its own, without erasing a newer generation
/// which reused the same id while the old blocking task was unwinding.
fn finish_conversation_stream_cancellation(
    slots: &Mutex<ConversationStreamSlots>,
    label: &str,
    stream_id: &str,
    cancellation: &Arc<AtomicBool>,
) {
    if let Ok(mut slots) = slots.lock()
        && let Some(window) = slots.get_mut(label)
    {
        if window
            .get(stream_id)
            .is_some_and(|current| Arc::ptr_eq(current, cancellation))
        {
            window.remove(stream_id);
        }
        if window.is_empty() {
            slots.remove(label);
        }
    }
}

fn cancel_conversation_stream_slot(
    slots: &Mutex<ConversationStreamSlots>,
    label: &str,
    stream_id: &str,
) {
    if let Ok(mut slots) = slots.lock()
        && let Some(window) = slots.get_mut(label)
    {
        if let Some(cancellation) = window.remove(stream_id) {
            cancellation.store(true, Ordering::Release);
        }
        if window.is_empty() {
            slots.remove(label);
        }
    }
}

fn cancel_window_conversation_streams(slots: &Mutex<ConversationStreamSlots>, label: &str) {
    if let Ok(mut slots) = slots.lock()
        && let Some(window) = slots.remove(label)
    {
        for (_, cancellation) in window {
            cancellation.store(true, Ordering::Release);
        }
    }
}

#[derive(Debug, Default)]
struct LifecycleGate {
    exiting: AtomicBool,
    transaction: Mutex<()>,
}

impl LifecycleGate {
    fn transaction<T>(&self, operation: impl FnOnce() -> T) -> Result<T, ()> {
        if self.exiting.load(Ordering::Acquire) {
            return Err(());
        }
        let _guard = self.transaction.lock().map_err(|_| ())?;
        if self.exiting.load(Ordering::Acquire) {
            return Err(());
        }
        Ok(operation())
    }

    fn exit<T>(&self, operation: impl FnOnce() -> T) -> Result<T, ()> {
        self.exiting.store(true, Ordering::Release);
        let _guard = self.transaction.lock().map_err(|_| ())?;
        Ok(operation())
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct DaemonSelection {
    owner: DaemonOwner,
    definition_current: bool,
}

impl DaemonSelection {
    fn shell() -> Self {
        Self {
            owner: DaemonOwner::Shell,
            definition_current: true,
        }
    }
}

struct NativeState {
    settings: SettingsStore,
    preferences: PreferencesStore,
    socket_path: PathBuf,
    linux_runtime_path: PathBuf,
    linux_daemon_bundle_path: PathBuf,
    linux_artifact_descriptor_path: PathBuf,
    daemon: DaemonCoordinator,
    daemon_lifecycle: LifecycleGate,
    launch_agent: LaunchAgent,
    attachments: AttachmentManager,
    board_stream_cancellation: Mutex<BoardStreamSlots>,
    conversation_stream_cancellation: Mutex<ConversationStreamSlots>,
    request_cancellation: request_cancellation::RequestSlots,
}

impl NativeState {
    fn from_app<R: Runtime>(app: &tauri::App<R>) -> Result<Self, ()> {
        let home_directory = app.path().home_dir().map_err(|_| ())?;
        let config_directory = app.path().app_config_dir().map_err(|_| ())?;
        let data_directory = app.path().app_local_data_dir().map_err(|_| ())?;
        let resource_directory = app.path().resource_dir().map_err(|_| ())?;
        prepare_private_data_directory(&data_directory)?;
        Ok(Self {
            settings: SettingsStore::new(
                config_directory.join("settings.json"),
                TendSettings::defaults(&home_directory),
            ),
            preferences: PreferencesStore::new(data_directory.join("board.json")),
            socket_path: data_directory.join("tend.sock"),
            linux_runtime_path: resource_directory.join("tend-bun-linux-x64.gz"),
            linux_daemon_bundle_path: resource_directory.join("tend-daemon-linux-x64.mjs"),
            linux_artifact_descriptor_path: resource_directory.join("tend-linux-x64.artifact.json"),
            daemon: DaemonCoordinator::default(),
            daemon_lifecycle: LifecycleGate::default(),
            launch_agent: LaunchAgent::new(&home_directory),
            attachments: AttachmentManager::new(),
            board_stream_cancellation: Mutex::new(HashMap::new()),
            conversation_stream_cancellation: Mutex::new(HashMap::new()),
            request_cancellation: request_cancellation::RequestSlots::default(),
        })
    }

    fn begin_board_stream(&self, label: &str, stream_id: &str) -> Result<Arc<AtomicBool>, BridgeIssue> {
        replace_board_stream_cancellation(&self.board_stream_cancellation, label, stream_id)
    }

    fn begin_conversation_stream(
        &self,
        label: &str,
        stream_id: &str,
    ) -> Result<Arc<AtomicBool>, BridgeIssue> {
        begin_conversation_stream_cancellation(
            &self.conversation_stream_cancellation,
            label,
            stream_id,
        )
    }

    fn registered_conversation_stream(
        &self,
        label: &str,
        stream_id: &str,
    ) -> Result<Arc<AtomicBool>, BridgeIssue> {
        registered_conversation_stream_cancellation(
            &self.conversation_stream_cancellation,
            label,
            stream_id,
        )
    }

    fn finish_conversation_stream(
        &self,
        label: &str,
        stream_id: &str,
        cancellation: &Arc<AtomicBool>,
    ) {
        finish_conversation_stream_cancellation(
            &self.conversation_stream_cancellation,
            label,
            stream_id,
            cancellation,
        );
    }

    fn cancel_conversation_stream(&self, label: &str, stream_id: &str) {
        cancel_conversation_stream_slot(&self.conversation_stream_cancellation, label, stream_id);
    }

    /// A window went away: whatever it was reading stops with it.
    fn cancel_window_streams(&self, label: &str) {
        self.request_cancellation.cancel_window(Some(label));
        cancel_stream_slot(&self.board_stream_cancellation, label);
        cancel_window_conversation_streams(&self.conversation_stream_cancellation, label);
    }

    fn cancel_streams(&self) {
        self.request_cancellation.cancel_window(None);
        if let Ok(mut slots) = self.board_stream_cancellation.lock() {
            for (_, slot) in slots.drain() {
                slot.cancellation.store(true, Ordering::Release);
            }
        }
        if let Ok(mut slots) = self.conversation_stream_cancellation.lock() {
            for (_, window) in slots.drain() {
                for (_, cancellation) in window {
                    cancellation.store(true, Ordering::Release);
                }
            }
        }
    }

    fn refresh_launch_agent(&self, settings: &TendSettings) -> DaemonSelection {
        if cfg!(debug_assertions) {
            return DaemonSelection::shell();
        }
        let arguments = daemon::daemon_arguments(
            &self.socket_path,
            settings,
            &self.linux_runtime_path,
            &self.linux_daemon_bundle_path,
            &self.linux_artifact_descriptor_path,
            // A LaunchAgent begins after the shell that writes this plist has
            // gone; unlike a direct shell spawn, it has no live supervisor.
            None,
        );
        // launchd appends to StandardErrorPath. The shell never rotates this
        // file by rename here: a KeepAlive daemon is usually alive across app
        // restarts and holds the descriptor, and a rename would leave it
        // writing into the retired generation with its own in-place rotation
        // disarmed. A full log is shifted by the daemon itself — its first
        // line at boot, or any line past the size — copy-then-truncate.
        let log_path = daemon_log::daemon_log_path(daemon::state_directory_of(&self.socket_path));
        match daemon::sidecar_path().and_then(|program| {
            self.launch_agent
                .install_and_activate(&program, &arguments, &log_path)
        }) {
            Ok(LaunchAgentActivation::Active) => DaemonSelection {
                owner: DaemonOwner::LaunchAgent,
                definition_current: true,
            },
            Ok(LaunchAgentActivation::ActiveStale) => DaemonSelection {
                owner: DaemonOwner::LaunchAgent,
                definition_current: false,
            },
            Err(()) => DaemonSelection::shell(),
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeBootstrap {
    protocol_version: u8,
    socket_path: String,
    settings: TendSettings,
    daemon: DaemonBootstrap,
    login_autostart_enabled: bool,
}

/// `retry` is a person's press on Retry: a daemon the shell had given up on
/// (two exits inside a minute) may be started again. The renderer's own
/// automatic recovery passes nothing and gets the policy's answer.
#[tauri::command]
fn native_bootstrap(
    retry: Option<bool>,
    state: State<'_, NativeState>,
) -> Result<NativeBootstrap, SettingsIssue> {
    state
        .daemon_lifecycle
        .transaction(|| {
            if retry == Some(true) {
                state.daemon.forgive();
            }
            let settings = state.settings.load_or_create()?;
            let daemon_selection = state.refresh_launch_agent(&settings);
            let login_autostart_enabled = daemon_selection.owner == DaemonOwner::LaunchAgent;
            let daemon = state.daemon.ensure(
                daemon_selection.owner,
                &state.socket_path,
                &settings,
                &state.linux_runtime_path,
                &state.linux_daemon_bundle_path,
                &state.linux_artifact_descriptor_path,
            );
            Ok(NativeBootstrap {
                protocol_version: NATIVE_PROTOCOL_VERSION,
                socket_path: state.socket_path.to_string_lossy().into_owned(),
                settings,
                daemon,
                login_autostart_enabled,
            })
        })
        .map_err(|()| SettingsIssue::unavailable())?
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
    state
        .daemon_lifecycle
        .transaction(|| {
            state.settings.save(&settings)?;
            let daemon_selection = state.refresh_launch_agent(&settings);
            let daemon = state.daemon.ensure(
                daemon_selection.owner,
                &state.socket_path,
                &settings,
                &state.linux_runtime_path,
                &state.linux_daemon_bundle_path,
                &state.linux_artifact_descriptor_path,
            );
            if !daemon_selection.definition_current || daemon.status == DaemonStatus::Unavailable {
                return Err(SettingsIssue::unavailable());
            }
            Ok(settings)
        })
        .map_err(|()| SettingsIssue::unavailable())?
}

/* ————— the board as it was left —————
The renderer's one document about how the board was left. The shell keeps
it on disk and never reads inside it (preferences.rs). */
#[tauri::command]
fn native_preferences_read(state: State<'_, NativeState>) -> Option<String> {
    state.preferences.read()
}

#[tauri::command]
fn native_preferences_write(
    document: String,
    state: State<'_, NativeState>,
) -> Result<(), PreferencesIssue> {
    state.preferences.write(&document)
}

/* ————— the one door out —————
A board link is drawn by a context and clicked by a person, but a webview
swallows a new-window navigation, so the address has to reach the browser
through the shell. This is that hand-off, and it is deliberately one
command rather than a shell permission: the only thing the board may ask
the operating system to do is open a web address. A file, a scheme that
runs something, an address with a shell's idea of whitespace in it — each
is refused here, in Rust, before anything is spawned. */
const EXTERNAL_LINK_REFUSED_MESSAGE: &str = "Tend opens only http and https links.";
const EXTERNAL_LINK_UNAVAILABLE_MESSAGE: &str = "Tend could not hand this link to your browser.";
const MAXIMUM_EXTERNAL_URL_BYTES: usize = 2048;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalLinkIssue {
    code: &'static str,
    message: &'static str,
}

impl ExternalLinkIssue {
    fn refused() -> Self {
        Self {
            code: "external-link-refused",
            message: EXTERNAL_LINK_REFUSED_MESSAGE,
        }
    }

    fn unavailable() -> Self {
        Self {
            code: "external-link-unavailable",
            message: EXTERNAL_LINK_UNAVAILABLE_MESSAGE,
        }
    }
}

/// Whether this is an address Tend will open: short enough to be a link
/// rather than a payload, http or https, with a host after the scheme, and no
/// control characters or whitespace anywhere. The length is checked first, so
/// a megabyte of nonsense is refused without ever being walked.
fn is_openable_web_url(url: &str) -> bool {
    if url.len() > MAXIMUM_EXTERNAL_URL_BYTES {
        return false;
    }
    let Some(rest) = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))
    else {
        return false;
    };
    /* Whatever stands before the first `/`, `?` or `#` is the host, so a host
    exists exactly when the remainder is neither empty nor one of those. */
    !rest.is_empty()
        && !rest.starts_with(['/', '?', '#'])
        && !url
            .chars()
            .any(|character| character.is_whitespace() || character.is_control())
}

/// Hands a validated web address to the operating system's own opener. The
/// address travels as one argument of an argv — never through a shell — so
/// the scheme check above is the whole gate.
#[tauri::command]
fn native_open_external(url: String) -> Result<(), ExternalLinkIssue> {
    if !is_openable_web_url(&url) {
        return Err(ExternalLinkIssue::refused());
    }
    let opener = if cfg!(target_os = "macos") {
        "/usr/bin/open"
    } else {
        "xdg-open"
    };
    let mut child = std::process::Command::new(opener)
        .arg(&url)
        .spawn()
        .map_err(|_| ExternalLinkIssue::unavailable())?;
    /* The opener exits as soon as it has handed the address to the browser,
    and nothing here waits on it — so a thread reaps it, and a person
    clicking links all day leaves no zombies behind. */
    std::thread::spawn(move || {
        #[allow(clippy::let_underscore_must_use, reason = "reaping only; the opener's exit status is nobody's business")]
        let _ = child.wait();
    });
    Ok(())
}

/// Hands the renderer's ⌘+/⌘− factor to the webview's own page zoom, which
/// rescales CSS pixels whole — every rect, pointer, and written length stays
/// in one coordinate space, so no renderer math has to know about it. The
/// bounds mirror the renderer's own (`BOARD_ZOOM_BOUNDS`).
#[tauri::command]
fn native_set_zoom(window: tauri::WebviewWindow, factor: f64) -> Result<(), String> {
    if !factor.is_finite() || !(0.5..=2.0).contains(&factor) {
        return Err("The zoom factor must sit between 0.5 and 2.".to_string());
    }
    window.set_zoom(factor).map_err(|error| error.to_string())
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
fn native_daemon_request_register(window: tauri::Window, request_id: String, state: State<'_, NativeState>) -> Result<(), BridgeIssue> {
    if !valid_stream_id(&request_id) { return Err(BridgeIssue::invalid_request()); }
    state.request_cancellation.register(window.label(), &request_id).map_err(|_| BridgeIssue::invalid_request())
}

#[tauri::command]
fn native_daemon_request_cancel(window: tauri::Window, request_id: String, state: State<'_, NativeState>) {
    state.request_cancellation.cancel(window.label(), &request_id);
}

#[tauri::command]
async fn native_daemon_request(
    window: tauri::Window,
    request: DaemonRequest,
    request_id: Option<String>,
    state: State<'_, NativeState>,
) -> Result<DaemonResponse, BridgeIssue> {
    let socket_path = state.socket_path.clone();
    let owner = request_id.as_ref().map(|id| state.request_cancellation.get(window.label(), id)).transpose().map_err(|_| BridgeIssue::invalid_request())?;
    let worker_owner = owner.clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || match worker_owner {
        Some(owner) => uds::round_trip_cancellable(&socket_path, &request, &owner),
        None => uds::round_trip(&socket_path, &request),
    }).await;
    if let (Some(id), Some(owner)) = (request_id.as_ref(), owner.as_ref()) { state.request_cancellation.finish(window.label(), id, owner); }
    outcome.map_err(|_| BridgeIssue::unavailable())?
}

#[tauri::command]
async fn native_board_stream(
    window: tauri::Window,
    stream_id: String,
    channel: tauri::ipc::Channel<board_stream::NativeBoardTransportEvent>,
    state: State<'_, NativeState>,
) -> Result<(), BridgeIssue> {
    if !valid_stream_id(&stream_id) {
        return Err(BridgeIssue::invalid_request());
    }
    let socket_path = state.socket_path.clone();
    let label = window.label().to_owned();
    let cancellation = state.begin_board_stream(&label, &stream_id)?;
    let worker_cancellation = Arc::clone(&cancellation);
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        board_stream::stream_board(&socket_path, channel, worker_cancellation)
    }).await;
    finish_board_stream_cancellation(&state.board_stream_cancellation, &label, &cancellation);
    outcome.map_err(|_| BridgeIssue::unavailable())?
}

#[tauri::command]
fn native_board_stream_stop(
    window: tauri::Window,
    stream_id: String,
    state: State<'_, NativeState>,
) -> Result<(), BridgeIssue> {
    if !valid_stream_id(&stream_id) {
        return Err(BridgeIssue::invalid_request());
    }
    cancel_board_stream_attempt(&state.board_stream_cancellation, window.label(), &stream_id);
    Ok(())
}

/// Take-over. The argv and env arrive verbatim from `sessions.attach` — the
/// shell runs what it was told and knows nothing about the terminal behind
/// the string (docs/rebuild-plan.md §10).
/// One conversation's NDJSON stream (chat-surface S5), forwarded as bytes
/// over a channel exactly like the board's.
fn valid_stream_id(stream_id: &str) -> bool {
    !stream_id.is_empty()
        && stream_id.len() <= 64
        && stream_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

/// Registration is a separate, awaited handshake so an immediate renderer
/// stop cannot overtake the asynchronous stream command and leak its reader.
#[tauri::command]
fn native_conversation_stream_register(
    window: tauri::Window,
    stream_id: String,
    state: State<'_, NativeState>,
) -> Result<(), BridgeIssue> {
    if !valid_stream_id(&stream_id) {
        return Err(BridgeIssue::invalid_request());
    }
    state.begin_conversation_stream(window.label(), &stream_id)?;
    Ok(())
}

#[tauri::command]
async fn native_conversation_stream(
    window: tauri::Window,
    session_id: String,
    stream_id: String,
    channel: tauri::ipc::Channel<board_stream::NativeBoardTransportEvent>,
    state: State<'_, NativeState>,
) -> Result<(), BridgeIssue> {
    if !valid_stream_id(&stream_id) {
        return Err(BridgeIssue::invalid_request());
    }
    let socket_path = state.socket_path.clone();
    let window_label = window.label().to_owned();
    let cancellation = state.registered_conversation_stream(&window_label, &stream_id)?;
    let worker_cancellation = Arc::clone(&cancellation);
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        board_stream::stream_conversation(&socket_path, &session_id, channel, worker_cancellation)
    })
    .await;
    state.finish_conversation_stream(&window_label, &stream_id, &cancellation);
    outcome.map_err(|_| BridgeIssue::unavailable())?
}

/// Close exactly the conversation stream whose panel folded. Other panes in
/// the same renderer keep their channels.
#[tauri::command]
async fn native_conversation_stream_stop(
    window: tauri::Window,
    stream_id: String,
    state: State<'_, NativeState>,
) -> Result<(), BridgeIssue> {
    if !valid_stream_id(&stream_id) {
        return Err(BridgeIssue::invalid_request());
    }
    state.cancel_conversation_stream(window.label(), &stream_id);
    Ok(())
}

/// Detached windows: a context tab or a worker's board carried out of the
/// main window. The label is the renderer's (`detached-…`), the URL the one
/// entry told what to be; the window is an ordinary second renderer of the
/// same daemon, with its own stream slots (`NativeState`).
const DETACHED_LABEL_PREFIX: &str = "detached-";
const DETACHED_CLOSED_EVENT: &str = "tend://detached-closed";

#[derive(Clone, Serialize)]
struct DetachedClosed {
    label: String,
}

#[tauri::command]
async fn native_open_detached_window(
    app: tauri::AppHandle,
    label: String,
    url: String,
    title: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    if !label.starts_with(DETACHED_LABEL_PREFIX) {
        return Err("Only detached windows open this way.".into());
    }
    if let Some(existing) = app.get_webview_window(&label) {
        #[allow(clippy::let_underscore_must_use, reason = "focus is best effort; the window exists either way")]
        let _ = existing.set_focus();
        return Ok(());
    }
    /* The renderer names an app-relative page (`index.html?detached=…`);
    anything absolute is refused — a detached window shows Tend, nothing
    else. */
    if !url.starts_with("index.html?detached=")
        || !url
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '?' | '=' | '%' | '.' | '_' | '-'))
    {
        return Err("The detached window's address is malformed.".to_owned());
    }
    let mut builder =
        tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App(url.into()))
            .title(title)
            .position(x, y)
            .inner_size(width.max(480.0), height.max(360.0));
    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true);
    }
    builder
        .build()
        .map(|_| ())
        .map_err(|error| format!("The window could not open: {error}"))
}

/// Where every detached window stands, in logical px — a board tab let go on
/// the screens is measured against these to see which window, if any, it
/// landed in.
#[tauri::command]
fn native_detached_window_frames(app: tauri::AppHandle) -> Vec<DetachedWindowFrame> {
    let mut frames = Vec::new();
    for (label, window) in app.webview_windows() {
        if !label.starts_with(DETACHED_LABEL_PREFIX) {
            continue;
        }
        let (Ok(position), Ok(size), Ok(scale)) = (
            window.outer_position(),
            window.outer_size(),
            window.scale_factor(),
        ) else {
            continue;
        };
        let position = position.to_logical::<f64>(scale);
        let size = size.to_logical::<f64>(scale);
        frames.push(DetachedWindowFrame {
            label,
            x: position.x,
            y: position.y,
            width: size.width,
            height: size.height,
        });
    }
    frames
}

#[derive(serde::Serialize)]
struct DetachedWindowFrame {
    label: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

fn detached_window_destroyed<R: Runtime>(app: &tauri::AppHandle<R>, label: &str) {
    if let Some(state) = app.try_state::<NativeState>() {
        state.cancel_window_streams(label);
    }
    if let Err(error) = app.emit_to(
        "main",
        DETACHED_CLOSED_EVENT,
        DetachedClosed {
            label: label.to_owned(),
        },
    ) {
        eprintln!("[tend shell] the closing of detached window {label:?} could not be announced: {error}");
    }
}

#[tauri::command]
async fn native_attachment_attach(
    attachment_id: String,
    argv: Vec<String>,
    env: Option<HashMap<String, String>>,
    rows: u16,
    cols: u16,
    channel: tauri::ipc::Channel<NativeAttachmentEvent>,
    state: State<'_, NativeState>,
) -> Result<(), AttachmentIssue> {
    let attachments = state.attachments.clone();
    tauri::async_runtime::spawn_blocking(move || {
        attachments.attach(
            &attachment_id,
            argv,
            env.unwrap_or_default(),
            rows,
            cols,
            move |event| channel.send(event).map_err(|_| ()),
        )
    })
    .await
    .map_err(|_| AttachmentIssue::unavailable())?
}

#[tauri::command]
async fn native_attachment_write(
    attachment_id: String,
    bytes: Vec<u8>,
    state: State<'_, NativeState>,
) -> Result<(), AttachmentIssue> {
    let attachments = state.attachments.clone();
    tauri::async_runtime::spawn_blocking(move || attachments.write(&attachment_id, &bytes))
        .await
        .map_err(|_| AttachmentIssue::unavailable())?
}

#[tauri::command]
async fn native_attachment_resize(
    attachment_id: String,
    rows: u16,
    cols: u16,
    state: State<'_, NativeState>,
) -> Result<(), AttachmentIssue> {
    let attachments = state.attachments.clone();
    tauri::async_runtime::spawn_blocking(move || attachments.resize(&attachment_id, rows, cols))
        .await
        .map_err(|_| AttachmentIssue::unavailable())?
}

#[tauri::command]
async fn native_attachment_detach(
    attachment_id: String,
    state: State<'_, NativeState>,
) -> Result<(), AttachmentIssue> {
    let attachments = state.attachments.clone();
    tauri::async_runtime::spawn_blocking(move || attachments.detach(&attachment_id))
        .await
        .map_err(|_| AttachmentIssue::unavailable())?
}

fn begin_shutdown<R: Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(state) = app.try_state::<NativeState>() {
        state.cancel_streams();
        state.attachments.shutdown();
    }
}

/// Main-window close is deliberately intercepted and hidden, so only the app
/// exit events retire the daemon. `Destroyed` still owns its native cleanup,
/// but hiding a window must leave sessions and their daemon alive.
fn begin_exit_shutdown<R: Runtime>(app: &tauri::AppHandle<R>) {
    remember_window_frame(app);
    begin_shutdown(app);
    if let Some(state) = app.try_state::<NativeState>() {
        if state
            .daemon_lifecycle
            .exit(|| state.daemon.shutdown(&state.socket_path))
            .is_err()
        {
            eprintln!("[tend shell] the daemon was not retired at exit: the lifecycle transaction lock is poisoned");
        }
    }
}

fn show_main_window<R: Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let shown = window.show().is_ok();
        let unminimized = window.unminimize().is_ok();
        if shown && unminimized {
            emit_main_window_visibility(app, true);
        }
        #[allow(clippy::let_underscore_must_use, reason = "focus is best effort; the window is shown either way")]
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
    /* Mirrors tauri.conf.json trafficLightPosition: inside the 38px
    inset the sidebar / rail reserve (packages/renderer/src/shell/window-chrome.ts). */
    const INSET_X: f64 = 14.0;
    const INSET_Y: f64 = 21.0;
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

pub fn run() {
    let builder = tauri::Builder::default();
    /* A second Tend beside the installed one is a development-only door:
    debug builds skip the single-instance hand-off when asked, so a build
    under test can run against its own scratch home. Release builds never
    read the flag. */
    let allow_second_instance =
        cfg!(debug_assertions) && std::env::var_os("TEND_ALLOW_SECOND_INSTANCE").is_some();
    let builder = if allow_second_instance {
        builder
    } else {
        // Tauri requires single-instance to be the first registered plugin.
        builder.plugin(tauri_plugin_single_instance::init(
            |app, _arguments, _cwd| {
                show_main_window(app);
            },
        ))
    };
    #[allow(clippy::expect_used, reason = "the shell has no caller to report to before it runs; failing to build is the report")]
    let app = builder
        /* The frame comes back before the window is shown: the plugin
        restores it as the window is created, clamped to a monitor that
        still holds it, and `setup` shows the window afterwards. */
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(WINDOW_STATE_FLAGS)
                .build(),
        )
        .manage(crate::connection::Held::default())
        .invoke_handler(tauri::generate_handler![
            crate::connection::open_line,
            crate::connection::line_alive,
            crate::connection::close_line,
            native_bootstrap,
            native_settings_get,
            native_settings_update,
            native_preferences_read,
            native_preferences_write,
            native_open_external,
            machine_file_link::native_open_machine_file,
            native_set_zoom,
            native_directory_suggestions,
            native_daemon_request,
            native_daemon_request_register,
            native_daemon_request_cancel,
            native_board_stream,
            native_board_stream_stop,
            native_conversation_stream_register,
            native_conversation_stream,
            native_conversation_stream_stop,
            native_open_detached_window,
            native_detached_window_frames,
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
            remember_window_frame(app);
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
        tauri::RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::Destroyed,
            ..
        } if label.starts_with(DETACHED_LABEL_PREFIX) => detached_window_destroyed(app, &label),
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
        tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit => begin_exit_shutdown(app),
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    #![allow(clippy::let_underscore_must_use, reason = "fixture cleanup, reaping and channel sends in tests are best effort")]
    use std::{
        fs,
        os::unix::fs::{PermissionsExt, symlink},
        sync::{Mutex, atomic::Ordering},
        time::{SystemTime, UNIX_EPOCH},
    };

    use serde_json::json;

    use super::{
        LifecycleGate, MAIN_WINDOW_VISIBILITY_EVENT, NativeBootstrap, TendSettings,
        begin_conversation_stream_cancellation, cancel_conversation_stream_slot,
        cancel_stream_slot, cancel_window_conversation_streams, cancel_board_stream_attempt,
        finish_board_stream_cancellation,
        finish_conversation_stream_cancellation, hide_main_window_with_visibility,
        is_openable_web_url, main_window_visibility_event, prepare_private_data_directory,
        registered_conversation_stream_cancellation, replace_board_stream_cancellation,
        valid_stream_id,
    };
    use crate::desktop::daemon::{DaemonBootstrap, DaemonStatus};
    use std::collections::HashMap;

    #[test]
    fn local_daemon_lifecycle_transactions_do_not_overlap() {
        use std::{
            sync::{Arc, mpsc},
            time::Duration,
        };

        let gate = Arc::new(LifecycleGate::default());
        let (first_entered_send, first_entered_receive) = mpsc::channel();
        let (release_first_send, release_first_receive) = mpsc::channel();
        let first_gate = Arc::clone(&gate);
        let first = std::thread::spawn(move || {
            first_gate
                .transaction(|| {
                    first_entered_send.send(()).expect("announce first entry");
                    release_first_receive.recv().expect("release first entry");
                })
                .expect("first lifecycle transaction");
        });
        first_entered_receive
            .recv()
            .expect("first lifecycle transaction entered");

        let (second_attempt_send, second_attempt_receive) = mpsc::channel();
        let (second_entered_send, second_entered_receive) = mpsc::channel();
        let second_gate = Arc::clone(&gate);
        let second = std::thread::spawn(move || {
            second_attempt_send
                .send(())
                .expect("announce second attempt");
            second_gate
                .transaction(|| {
                    second_entered_send.send(()).expect("announce second entry");
                })
                .expect("second lifecycle transaction");
        });
        second_attempt_receive
            .recv()
            .expect("second lifecycle transaction attempted");

        assert!(
            second_entered_receive
                .recv_timeout(Duration::from_millis(100))
                .is_err(),
            "the second daemon-lifecycle transaction overlapped the first",
        );

        release_first_send
            .send(())
            .expect("release first transaction");
        second_entered_receive
            .recv_timeout(Duration::from_secs(1))
            .expect("second transaction entered after release");
        first.join().expect("join first lifecycle transaction");
        second.join().expect("join second lifecycle transaction");
    }

    #[test]
    fn lifecycle_exit_waits_for_inflight_work_and_rejects_every_later_transaction() {
        use std::{
            sync::{Arc, mpsc},
            time::Duration,
        };

        let gate = Arc::new(LifecycleGate::default());
        let (first_entered_send, first_entered_receive) = mpsc::channel();
        let (release_first_send, release_first_receive) = mpsc::channel();
        let first_gate = Arc::clone(&gate);
        let first = std::thread::spawn(move || {
            first_gate
                .transaction(|| {
                    first_entered_send.send(()).expect("announce first entry");
                    release_first_receive.recv().expect("release first entry");
                })
                .expect("in-flight lifecycle transaction");
        });
        first_entered_receive
            .recv()
            .expect("in-flight lifecycle transaction entered");

        let (exit_entered_send, exit_entered_receive) = mpsc::channel();
        let exit_gate = Arc::clone(&gate);
        let exit = std::thread::spawn(move || {
            exit_gate
                .exit(|| exit_entered_send.send(()).expect("announce exit entry"))
                .expect("lifecycle exit transaction");
        });
        while !gate.exiting.load(Ordering::Acquire) {
            std::thread::yield_now();
        }

        assert!(
            gate.transaction(|| panic!("late transaction ran after exit began"))
                .is_err(),
        );
        assert!(
            exit_entered_receive
                .recv_timeout(Duration::from_millis(100))
                .is_err(),
            "exit overlapped the in-flight lifecycle transaction",
        );

        release_first_send
            .send(())
            .expect("release in-flight transaction");
        exit_entered_receive
            .recv_timeout(Duration::from_secs(1))
            .expect("exit entered after in-flight transaction");
        first.join().expect("join in-flight transaction");
        exit.join().expect("join exit transaction");
    }

    #[test]
    fn the_board_may_open_a_web_address() {
        for address in [
            "https://github.com/michiadas/tend/pull/40",
            "http://localhost:5173/template-visual.html",
            "https://linear.app/registro/issue/REG-12",
            "https://example.com",
        ] {
            assert!(is_openable_web_url(address), "refused {address}");
        }
    }

    /// The scheme check is the whole gate, so it is the whole test: nothing
    /// that could run something, read a file, or carry a shell's whitespace
    /// reaches the operating system's opener.
    #[test]
    fn the_board_may_open_nothing_else() {
        for refused in [
            "file:///Users/brian/.ssh/id_ed25519",
            "javascript:alert(1)",
            "data:text/html,<script>alert(1)</script>",
            "tend://internal",
            "https://",
            "http:///no-host",
            "https://example.com/a b",
            "https://example.com/\nopen -a Calculator",
            "  https://example.com",
            "",
        ] {
            assert!(!is_openable_web_url(refused), "accepted {refused:?}");
        }
    }

    #[test]
    fn an_address_longer_than_a_link_is_refused() {
        let payload = format!("https://example.com/{}", "a".repeat(2048));
        assert!(!is_openable_web_url(&payload));
    }

    #[test]
    fn bootstrap_serialization_includes_the_login_autostart_contract() {
        let bootstrap = NativeBootstrap {
            protocol_version: 1,
            socket_path: "/runtime/tend.sock".into(),
            settings: TendSettings {
                appearance: Default::default(),
                contexts_directory: "/contexts".into(),
                repository_path: None,
                context_order: Default::default(),
                board_enabled: None,
            },
            daemon: DaemonBootstrap {
                status: DaemonStatus::Joined,
                issue: None,
            },
            login_autostart_enabled: false,
        };

        assert_eq!(
            serde_json::to_value(bootstrap).expect("serialize bootstrap"),
            json!({
                "protocolVersion": 1,
                "socketPath": "/runtime/tend.sock",
                "settings": {
                    "appearance": "dark",
                    "contextsDirectory": "/contexts",
                },
                "daemon": { "status": "joined" },
                "loginAutostartEnabled": false,
            }),
        );
    }

    #[test]
    fn a_fresh_native_data_directory_is_private_before_daemon_startup() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock")
            .as_nanos();
        let directory = std::env::temp_dir().join(format!(
            "tend-native-data-mode-{}-{unique}",
            std::process::id()
        ));
        fs::create_dir(&directory).expect("create fresh app data directory");
        fs::set_permissions(&directory, fs::Permissions::from_mode(0o755))
            .expect("model Tauri's fresh directory mode");

        prepare_private_data_directory(&directory).expect("prepare app data directory");

        let mode = fs::symlink_metadata(&directory)
            .expect("inspect app data directory")
            .permissions()
            .mode()
            & 0o777;
        let _ = fs::remove_dir(&directory);
        assert_eq!(mode, 0o700);
    }

    #[test]
    fn native_data_directory_preparation_never_follows_a_symlink() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock")
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "tend-native-data-symlink-{}-{unique}",
            std::process::id()
        ));
        let target = root.join("target");
        let link = root.join("data");
        fs::create_dir(&root).expect("create test root");
        fs::create_dir(&target).expect("create symlink target");
        fs::set_permissions(&target, fs::Permissions::from_mode(0o755))
            .expect("make target public");
        symlink(&target, &link).expect("create data-directory symlink");

        assert!(prepare_private_data_directory(&link).is_err());
        let target_mode = fs::symlink_metadata(&target)
            .expect("inspect untouched target")
            .permissions()
            .mode()
            & 0o777;

        let _ = fs::remove_file(&link);
        let _ = fs::remove_dir(&target);
        let _ = fs::remove_dir(&root);
        assert_eq!(target_mode, 0o755);
    }

    #[test]
    fn a_delayed_board_stop_and_completion_cannot_cancel_a_successor() {
        let slots = Mutex::new(HashMap::new());
        let old = replace_board_stream_cancellation(&slots, "main", "attempt-1").unwrap();
        let current = replace_board_stream_cancellation(&slots, "main", "attempt-2").unwrap();
        cancel_board_stream_attempt(&slots, "main", "attempt-1");
        finish_board_stream_cancellation(&slots, "main", &old);
        assert!(old.load(Ordering::Acquire));
        assert!(!current.load(Ordering::Acquire));
        assert_eq!(slots.lock().unwrap().len(), 1);
        cancel_board_stream_attempt(&slots, "main", "attempt-2");
        assert!(current.load(Ordering::Acquire));
        assert!(slots.lock().unwrap().is_empty());
    }

    #[test]
    fn starting_a_board_stream_cancels_the_reader_it_replaces() {
        let stream = Mutex::new(HashMap::new());
        let first = replace_board_stream_cancellation(&stream, "main", "first").expect("start");

        let second = replace_board_stream_cancellation(&stream, "main", "second").expect("replace");

        assert!(first.load(Ordering::Acquire));
        assert!(!second.load(Ordering::Acquire));
    }

    #[test]
    fn a_detached_window_reads_beside_the_main_window_not_instead_of_it() {
        let stream = Mutex::new(HashMap::new());
        let main = replace_board_stream_cancellation(&stream, "main", "main-1").expect("main");

        let detached =
            replace_board_stream_cancellation(&stream, "detached-context-prs", "detached-1").expect("detached");
        assert!(!main.load(Ordering::Acquire));
        assert!(!detached.load(Ordering::Acquire));

        cancel_stream_slot(&stream, "detached-context-prs");
        assert!(detached.load(Ordering::Acquire));
        assert!(!main.load(Ordering::Acquire));
    }

    #[test]
    fn conversation_streams_in_one_window_own_independent_slots() {
        let streams = Mutex::new(HashMap::new());
        let left =
            begin_conversation_stream_cancellation(&streams, "main", "left").expect("left stream");
        let right = begin_conversation_stream_cancellation(&streams, "main", "right")
            .expect("right stream");

        cancel_conversation_stream_slot(&streams, "main", "left");

        assert!(left.load(Ordering::Acquire));
        assert!(!right.load(Ordering::Acquire));
    }

    #[test]
    fn an_old_conversation_generation_cannot_erase_its_replacement() {
        let streams = Mutex::new(HashMap::new());
        let first = begin_conversation_stream_cancellation(&streams, "main", "chat")
            .expect("first generation");
        let second = begin_conversation_stream_cancellation(&streams, "main", "chat")
            .expect("second generation");

        finish_conversation_stream_cancellation(&streams, "main", "chat", &first);
        cancel_conversation_stream_slot(&streams, "main", "chat");

        assert!(first.load(Ordering::Acquire));
        assert!(second.load(Ordering::Acquire));
    }

    #[test]
    fn a_stop_after_registration_prevents_a_late_stream_start() {
        let streams = Mutex::new(HashMap::new());
        let registered = begin_conversation_stream_cancellation(&streams, "main", "chat")
            .expect("register stream");

        cancel_conversation_stream_slot(&streams, "main", "chat");

        assert!(registered.load(Ordering::Acquire));
        assert!(registered_conversation_stream_cancellation(&streams, "main", "chat").is_err());
    }

    #[test]
    fn closing_a_window_cancels_all_its_conversations_only() {
        let streams = Mutex::new(HashMap::new());
        let left =
            begin_conversation_stream_cancellation(&streams, "main", "left").expect("left stream");
        let right = begin_conversation_stream_cancellation(&streams, "main", "right")
            .expect("right stream");
        let detached =
            begin_conversation_stream_cancellation(&streams, "detached-context-prs", "detached")
                .expect("detached stream");

        cancel_window_conversation_streams(&streams, "main");

        assert!(left.load(Ordering::Acquire));
        assert!(right.load(Ordering::Acquire));
        assert!(!detached.load(Ordering::Acquire));
    }

    #[test]
    fn conversation_stream_ids_are_small_ascii_tokens() {
        assert!(valid_stream_id(
            "018f6aa0-d2a5-7a3c-9d3c-4cf1ff71d701"
        ));
        assert!(!valid_stream_id(""));
        assert!(!valid_stream_id("chat/../../other"));
        assert!(!valid_stream_id(&"x".repeat(65)));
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
