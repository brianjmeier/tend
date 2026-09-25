//! The sealed connection and loopback door used by both native shells.
/* `#[tauri::command]` on an async command with reference inputs (tauri-macros
   2.6.3, `command/wrapper.rs`) emits `let _: &dyn AsyncCommandMustReturnResult
   = &_check;` inside a module-level `const _`, spanned to the command's return
   type; no attribute on the command or on `generate_handler!` reaches it, so
   the allow is this file's alone: every submodule declared below re-denies
   the lint, and every real `let _ =` in this file still carries its own
   reason or handles its result. */
#![allow(clippy::let_underscore_must_use, reason = "tauri::command's async return-type check expands to a module-level non-binding let")]

#[deny(clippy::let_underscore_must_use)]
pub mod line;
#[deny(clippy::let_underscore_must_use)]
pub mod proxy;
#[deny(clippy::let_underscore_must_use)]
pub mod seal;
#[deny(clippy::let_underscore_must_use)]
pub mod state;
mod trusted_app;

use std::sync::Arc;
use std::path::{Path, PathBuf};
use std::io::{Read, Write};
use tauri::{Manager, State};

struct Selection { group: String, endpoint: String, keeper: Arc<line::LineKeeper>, door: proxy::LocalDoor }

/// One serialized origin/endpoint owner. Browser keys remain in WebView storage.
/// The second lock records explicit choices, including ones still waiting for
/// the async selection lock, so an automatic catalog probe cannot win later.
#[derive(Default)]
pub struct Held(tokio::sync::Mutex<Option<Selection>>, std::sync::Mutex<u64>, std::sync::Mutex<Option<PairingIntent>>);

struct PairingIntent { code: String, fingerprint: String, endpoint: String, epoch: u64, expires: std::time::Instant }

#[derive(serde::Serialize)]
pub(crate) struct PairingInvitation { code: String, fingerprint: String }

fn pairing_code_valid(code: &str) -> bool {
    let bytes = code.as_bytes();
    bytes.len() == 9 && bytes[4] == b'-' && bytes.iter().enumerate().all(|(index, byte)|
        index == 4 || b"ABCDEFGHJKMNPQRSTUVWXYZ23456789".contains(byte))
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Origin { group: String, port: u16 }
#[derive(serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Origins { version: u8, origins: Vec<Origin>, #[serde(default, skip_serializing_if = "Option::is_none")] catalog: Option<NativeCatalog> }

#[derive(Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct NativeDestination { lines: Vec<String>, fingerprint: String }

#[derive(Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct NativeCatalog { home: NativeDestination, machines: Vec<NativeDestination> }

fn catalog_valid(catalog: &NativeCatalog) -> bool {
    if catalog.machines.len() > 32 || catalog.home.lines.len() != 1 { return false; }
    let Ok((group, _)) = selection_identity(&catalog.home.lines, &catalog.home.fingerprint) else { return false; };
    if !group.starts_with("installation:") || line_audience(&catalog.home.lines, &catalog.home.fingerprint) != Some(format!("{HOME_ROUTE}.{}", catalog.home.fingerprint)) { return false; }
    let mut routes = std::collections::HashSet::new();
    catalog.machines.iter().all(|machine| {
        if machine.lines.len() != 1 { return false; }
        let Ok((machine_group, _)) = selection_identity(&machine.lines, &machine.fingerprint) else { return false; };
        let Some(audience) = line_audience(&machine.lines, &machine.fingerprint) else { return false; };
        machine_group == group && !audience.starts_with("home.") && routes.insert(audience)
    })
}

fn catalog_from_selected_home(catalog: &NativeCatalog, selected_endpoint: &str, page: &tauri::Url, door: &tauri::Url) -> bool {
    catalog_valid(catalog) && page.origin() == door.origin() &&
        selection_identity(&catalog.home.lines, &catalog.home.fingerprint).is_ok_and(|(_, endpoint)| endpoint == selected_endpoint)
}

fn catalog_group(catalog: &NativeCatalog) -> Option<String> {
    selection_identity(&catalog.home.lines, &catalog.home.fingerprint).ok().map(|(group, _)| group)
}

fn retire_foreign_catalog(origins: &mut Origins, group: &str) -> bool {
    if origins.catalog.as_ref().is_some_and(|catalog| catalog_group(catalog).as_deref() != Some(group)) {
        origins.catalog = None;
        true
    } else { false }
}

fn origin_error() -> String { "The saved secure connection origins were refused; no replacement origin was opened.".into() }

fn same_file(a: &std::fs::Metadata, b: &std::fs::Metadata) -> bool {
    #[cfg(unix)] { use std::os::unix::fs::MetadataExt; a.dev() == b.dev() && a.ino() == b.ino() && a.len() == b.len() && a.mtime() == b.mtime() && a.mtime_nsec() == b.mtime_nsec() && a.ctime() == b.ctime() && a.ctime_nsec() == b.ctime_nsec() }
    #[cfg(not(unix))] { a.len() == b.len() && a.modified().ok() == b.modified().ok() }
}
fn same_directory(a: &std::fs::Metadata, b: &std::fs::Metadata) -> bool {
    #[cfg(unix)] { use std::os::unix::fs::MetadataExt; a.dev() == b.dev() && a.ino() == b.ino() }
    #[cfg(not(unix))] { a.is_dir() == b.is_dir() && a.is_file() == b.is_file() && a.created().ok() == b.created().ok() }
}
fn private_metadata(metadata: &std::fs::Metadata, parent: &std::fs::Metadata, directory: bool) -> bool {
    if metadata.file_type().is_symlink() || (directory && !metadata.is_dir()) || (!directory && !metadata.is_file()) { return false; }
    #[cfg(unix)] { use std::os::unix::fs::MetadataExt; metadata.uid() == parent.uid() && metadata.mode() & 0o777 == if directory { 0o700 } else { 0o600 } && (directory || metadata.nlink() == 1) }
    #[cfg(not(unix))] { true }
}

/// At most the committed index and this write's owned staging file may exist.
/// Crash evidence is preserved and stops admission before another file is made.
fn origin_directory_clean(directory: &Path, owned_stage: Option<&Path>) -> Result<(), String> {
    let allowed = if owned_stage.is_some() { 2 } else { 1 };
    for (count, entry) in std::fs::read_dir(directory).map_err(|_| origin_error())?.take(allowed + 1).enumerate() {
        let entry = entry.map_err(|_| origin_error())?;
        if count >= allowed || (entry.file_name() != "origins-v1.json" && !owned_stage.is_some_and(|stage| entry.path() == stage)) { return Err(origin_error()); }
    }
    Ok(())
}

struct OriginIndex { path: PathBuf, directory: std::fs::Metadata, before: Option<std::fs::Metadata>, value: Origins }
impl OriginIndex {
    fn read(root: &Path) -> Result<Self, String> {
        let mut builder = std::fs::DirBuilder::new(); builder.recursive(true);
        #[cfg(unix)] { use std::os::unix::fs::DirBuilderExt; builder.mode(0o700); }
        let mut missing = Vec::new();
        let mut ancestor = root;
        loop {
            match std::fs::symlink_metadata(ancestor) {
                Ok(metadata) if metadata.is_dir() && !metadata.file_type().is_symlink() => break,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound && missing.len() < 64 => {
                    missing.push(ancestor.to_path_buf());
                    ancestor = ancestor.parent().ok_or_else(origin_error)?;
                }
                _ => return Err(origin_error()),
            }
        }
        builder.create(root).map_err(|_| origin_error())?;
        // Each new directory entry must be durable, including a first-run app-data root.
        for created in missing.iter().rev() {
            std::fs::File::open(created.parent().ok_or_else(origin_error)?)
                .and_then(|file| file.sync_all()).map_err(|_| origin_error())?;
        }
        let root_metadata = std::fs::symlink_metadata(root).map_err(|_| origin_error())?;
        if !root_metadata.is_dir() || root_metadata.file_type().is_symlink() { return Err(origin_error()); }
        let directory_path = root.join("sealed-origins");
        let fresh = match builder.recursive(false).create(&directory_path) {
            Ok(()) => true,
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => false,
            Err(_) => return Err(origin_error()),
        };
        if fresh {
            std::fs::File::open(root).and_then(|file| file.sync_all()).map_err(|_| origin_error())?;
        }
        let directory = std::fs::symlink_metadata(&directory_path).map_err(|_| origin_error())?;
        if !private_metadata(&directory, &root_metadata, true) { return Err(origin_error()); }
        origin_directory_clean(&directory_path, None)?;
        let path = directory_path.join("origins-v1.json");
        let before = match std::fs::symlink_metadata(&path) {
            Ok(metadata) => Some(metadata),
            Err(error) if fresh && error.kind() == std::io::ErrorKind::NotFound => None,
            Err(_) => return Err(origin_error()),
        };
        let value = if let Some(metadata) = &before {
            if !private_metadata(metadata, &directory, false) || metadata.len() > 131072 { return Err(origin_error()); }
            let mut file = std::fs::File::open(&path).map_err(|_| origin_error())?;
            if !same_file(metadata, &file.metadata().map_err(|_| origin_error())?) { return Err(origin_error()); }
            let mut bytes = Vec::new();
            (&mut file).take(131073).read_to_end(&mut bytes).map_err(|_| origin_error())?;
            if bytes.len() > 131072 || !same_file(metadata, &file.metadata().map_err(|_| origin_error())?) { return Err(origin_error()); }
            let decoded: Origins = serde_json::from_slice(&bytes).map_err(|_| origin_error())?;
            let mut groups = std::collections::HashSet::new(); let mut ports = std::collections::HashSet::new();
            if decoded.version != 1 || decoded.origins.len() > 256 || decoded.origins.iter().any(|origin| origin.port < 1024 || origin.group.is_empty() || origin.group.len() > 4096 || !groups.insert(&origin.group) || !ports.insert(origin.port)) || decoded.catalog.as_ref().is_some_and(|catalog| !catalog_valid(catalog)) { return Err(origin_error()); }
            decoded
        } else { Origins { version: 1, origins: Vec::new(), catalog: None } };
        let mut index = Self { path, directory, before, value };
        if index.before.is_none() {
            index.save()?;
            index.before = Some(std::fs::symlink_metadata(&index.path).map_err(|_| origin_error())?);
        }
        Ok(index)
    }

    fn save(&self) -> Result<(), String> {
        let bytes = serde_json::to_vec(&self.value).map_err(|_| origin_error())?;
        if bytes.len() > 131072 || self.value.origins.len() > 256 { return Err(origin_error()); }
        let parent = self.path.parent().ok_or_else(origin_error)?;
        if !same_directory(&self.directory, &std::fs::symlink_metadata(parent).map_err(|_| origin_error())?) { return Err(origin_error()); }
        origin_directory_clean(parent, None)?;
        let stage = parent.join(format!("origins-{:016x}.tmp", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let mut options = std::fs::OpenOptions::new(); options.write(true).create_new(true);
        #[cfg(unix)] { use std::os::unix::fs::OpenOptionsExt; options.mode(0o600); }
        let mut file = options.open(&stage).map_err(|_| origin_error())?;
        let staged = file.metadata().map_err(|_| origin_error())?;
        let result = (|| {
            file.write_all(&bytes).map_err(|_| origin_error())?; file.sync_all().map_err(|_| origin_error())?;
            if !same_directory(&self.directory, &std::fs::symlink_metadata(parent).map_err(|_| origin_error())?) { return Err(origin_error()); }
            match (&self.before, std::fs::symlink_metadata(&self.path)) {
                (Some(before), Ok(current)) if same_file(before, &current) => {}
                (None, Err(error)) if error.kind() == std::io::ErrorKind::NotFound => {}
                _ => return Err(origin_error()),
            }
            origin_directory_clean(parent, Some(&stage))?;
            let current = std::fs::symlink_metadata(&stage).map_err(|_| origin_error())?;
            if !same_directory(&staged, &current) || !private_metadata(&current, &self.directory, false) { return Err(origin_error()); }
            std::fs::rename(&stage, &self.path).map_err(|_| origin_error())?;
            std::fs::File::open(parent).and_then(|file| file.sync_all()).map_err(|_| origin_error())?;
            Ok(())
        })();
        drop(file);
        match std::fs::symlink_metadata(&stage) {
            Ok(current) if same_directory(&staged, &current) => { std::fs::remove_file(&stage).map_err(|_| origin_error())?; }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            _ => return Err(origin_error()),
        }
        result
    }
}

fn routing_id(value: &str) -> bool { value.len() == 26 && value.bytes().all(|byte| byte.is_ascii_lowercase() || (b'2'..=b'7').contains(&byte)) }

/// A seal fingerprint as the lines pin it: 32 lowercase base32 characters.
fn seal_pin(fingerprint: &str) -> bool { fingerprint.len() == 32 && fingerprint.bytes().all(|byte| byte.is_ascii_lowercase() || (b'2'..=b'7').contains(&byte)) }

/// The route a proof names for the installation's home.
pub const HOME_ROUTE: &str = "home";

/// Who a phone's session proof is for on these lines (D038, amended by
/// LD-10a): `home` for the installation's home — its relay route or a direct
/// `/pipe` — or the machine's route id, then the seal the lines pinned. The
/// door stamps it on the session nonce's answer; none when the lines name no
/// single route.
pub fn line_audience(lines: &[String], fingerprint: &str) -> Option<String> {
    if !seal_pin(fingerprint) { return None; }
    let mut route: Option<String> = None;
    for line in lines {
        let url = tauri::Url::parse(line).ok()?;
        let named = match url.path().split('/').collect::<Vec<_>>().as_slice() {
            ["", "h", id, "pipe"] if routing_id(id) => HOME_ROUTE.to_string(),
            ["", "pipe"] => HOME_ROUTE.to_string(),
            ["", "i", id, "m", machine, "pipe"] if routing_id(id) && routing_id(machine) => (*machine).to_string(),
            _ => return None,
        };
        if route.as_ref().is_some_and(|current| *current != named) { return None; }
        route = Some(named);
    }
    route.map(|route| format!("{route}.{fingerprint}"))
}

fn selection_identity(lines: &[String], fingerprint: &str) -> Result<(String, String), String> {
    if lines.is_empty() || lines.len() > 16 || !seal_pin(fingerprint) { return Err("The secure connection identity is invalid.".into()); }
    let mut group: Option<String> = None; let mut home = false; let mut machine = false; let mut normalized = Vec::new();
    for line in lines {
        if line.len() > 2048 { return Err("The secure connection route is too long.".into()); }
        let url = tauri::Url::parse(line).map_err(|_| "The secure connection route is invalid.".to_string())?;
        if !matches!(url.scheme(), "ws" | "wss") || !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some() { return Err("The secure connection route is invalid.".into()); }
        let parts: Vec<_> = url.path().split('/').collect();
        let installation = match parts.as_slice() {
            ["", "h", id, "pipe"] if routing_id(id) => { home = true; Some(*id) }
            ["", "i", id, "m", machine_id, "pipe"] if routing_id(id) && routing_id(machine_id) => { machine = true; Some(*id) }
            ["", "pipe"] => None,
            _ => return Err("The secure connection route is invalid.".into()),
        };
        if let Some(installation) = installation {
            let relay_origin = url.origin().ascii_serialization().replacen("ws", "http", 1);
            let found = format!("installation:{relay_origin}/{installation}");
            if group.as_ref().is_some_and(|current| current != &found) { return Err("The secure routes belong to different installations.".into()); }
            group = Some(found);
        }
        normalized.push(url.to_string());
    }
    if (home && machine) || (machine && lines.len() != 1) { return Err("A machine connection must name exactly one pinned route.".into()); }
    normalized.sort(); normalized.dedup();
    let endpoint = format!("{}#{fingerprint}", normalized.join(","));
    let group = group.unwrap_or_else(|| format!("local:{endpoint}"));
    if group.len() > 4096 { return Err("The secure connection identity is too long.".into()); }
    Ok((group, endpoint))
}

fn trusted_launcher(label: &str, url: &tauri::Url) -> bool {
    label == "main" && url.username().is_empty() && url.password().is_none() && url.port().is_none() && url.fragment().is_none() &&
        matches!(url.path(), "/" | "/index.html") &&
        matches!((url.scheme(), url.host_str()), ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))) &&
        url.query_pairs().all(|(name, value)| matches!((name.as_ref(), value.as_ref()), ("scan" | "connect", "1")))
}

impl Held {
    fn selection_epoch(&self) -> u64 {
        *self.1.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn begin_explicit_selection(&self) -> u64 {
        let mut epoch = self.1.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        *epoch = epoch.wrapping_add(1);
        self.2.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
        *epoch
    }

    fn clear_pairing_intent(&self) {
        self.2.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
    }

    async fn arm_pairing_intent(&self, code: String, fingerprint: String, expected_epoch: u64) -> Result<(), String> {
        if !pairing_code_valid(&code) { return Err("Only a complete trusted pairing QR may start pairing.".into()); }
        let slot = self.0.lock().await;
        let current = slot.as_ref().ok_or_else(|| "The selected home line is unavailable.".to_string())?;
        let epoch = self.1.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if *epoch != expected_epoch || !current.keeper.serves_home() || current.keeper.audience() != Some(format!("{HOME_ROUTE}.{fingerprint}").as_str()) {
            return Err("The pairing QR does not name the selected pinned home line.".into());
        }
        *self.2.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(PairingIntent {
            code, fingerprint, endpoint: current.endpoint.clone(), epoch: *epoch,
            expires: std::time::Instant::now() + std::time::Duration::from_secs(120),
        });
        Ok(())
    }

    pub(crate) async fn take_pairing_intent(&self, page: &tauri::Url) -> Option<PairingInvitation> {
        let slot = self.0.lock().await;
        let current = slot.as_ref()?;
        let local = tauri::Url::parse(&current.door.url()).ok()?;
        if !current.keeper.serves_home() || page.origin() != local.origin() || !matches!(page.path(), "/" | "/index.html") { return None; }
        let epoch = self.1.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let intent = self.2.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take()?;
        if intent.epoch != *epoch || intent.endpoint != current.endpoint || intent.expires <= std::time::Instant::now() { return None; }
        Some(PairingInvitation { code: intent.code, fingerprint: intent.fingerprint })
    }

    /// The navigation and its audience check are one native decision. An
    /// explicit open/close records its intent under the same lock before it
    /// waits for the line, so a later user choice cannot be overwritten by an
    /// automatic page navigation based on a stale catalog read.
    async fn navigate_if_epoch<F>(&self, expected: u64, endpoint: &str, navigate: F) -> Result<bool, String>
    where F: FnOnce() -> Result<(), String> {
        let slot = self.0.lock().await;
        let epoch = self.1.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if *epoch != expected || slot.as_ref().is_none_or(|current| current.endpoint != endpoint) { return Ok(false); }
        navigate()?;
        Ok(true)
    }

    pub(crate) async fn sync_catalog(&self, root: &Path, page: &tauri::Url, catalog: NativeCatalog) -> Result<(), String> {
        if !catalog_valid(&catalog) { return Err("The machine destination catalog is invalid.".into()); }
        let slot = self.0.lock().await;
        let current = slot.as_ref().ok_or_else(|| "No home line is selected.".to_string())?;
        let current_url = tauri::Url::parse(&current.door.url()).map_err(|error| error.to_string())?;
        if !catalog_from_selected_home(&catalog, &current.endpoint, page, &current_url) {
            return Err("Only the selected home may publish machine destinations.".into());
        }
        let mut index = OriginIndex::read(root)?;
        if !index.value.origins.iter().any(|origin| origin.group == current.group && origin.port == current.door.address.port()) { return Err(origin_error()); }
        if index.value.catalog.as_ref() == Some(&catalog) { return Ok(()); }
        index.value.catalog = Some(catalog);
        index.save()
    }

    pub(crate) async fn switch_catalog(&self, root: &Path, page: &tauri::Url, to_home: bool) -> Result<Option<(String, u64, String)>, String> {
        let catalog = OriginIndex::read(root)?.value.catalog.ok_or_else(|| "No home machine catalog is saved.".to_string())?;
        let slot = self.0.lock().await;
        let current = slot.as_ref().ok_or_else(|| "No secure connection is selected.".to_string())?;
        let expected_epoch = self.selection_epoch();
        let current_url = tauri::Url::parse(&current.door.url()).map_err(|error| error.to_string())?;
        if page.origin() != current_url.origin() { return Err("Only the selected Tend app may change destinations.".into()); }
        let (_, home_endpoint) = selection_identity(&catalog.home.lines, &catalog.home.fingerprint)?;
        let is_home = current.endpoint == home_endpoint;
        if is_home == to_home { return Ok(None); }
        if !is_home && !catalog.machines.iter().any(|machine| selection_identity(&machine.lines, &machine.fingerprint).is_ok_and(|(_, endpoint)| endpoint == current.endpoint)) {
            return Err("The selected machine is not in the home catalog.".into());
        }
        drop(slot);
        let candidates = if to_home { vec![catalog.home] } else { catalog.machines };
        for candidate in candidates {
            let (_, endpoint) = selection_identity(&candidate.lines, &candidate.fingerprint)?;
            match self.open_if_epoch(root, candidate.lines, candidate.fingerprint, Some(expected_epoch)).await {
                Ok(Some(url)) => return Ok(Some((url, expected_epoch, endpoint))),
                Ok(None) => return Ok(None),
                Err(_) => {}
            }
        }
        Ok(None)
    }
}

#[tauri::command]
pub(crate) async fn sync_destinations(app: tauri::AppHandle, window: tauri::WebviewWindow, held: State<'_, Held>, home: NativeDestination, machines: Vec<NativeDestination>) -> Result<(), String> {
    if window.label() != "main" { return Err("Only the phone app may publish machine destinations.".into()); }
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    held.sync_catalog(&root, &window.url().map_err(|error| error.to_string())?, NativeCatalog { home, machines }).await
}

#[tauri::command]
pub(crate) fn saved_destinations(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<Option<NativeCatalog>, String> {
    if !trusted_launcher(window.label(), &window.url().map_err(|error| error.to_string())?) { return Err("Only the bundled Tend launcher may read machine destinations.".into()); }
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    Ok(OriginIndex::read(&root)?.value.catalog)
}

#[tauri::command]
pub(crate) async fn switch_destination(app: tauri::AppHandle, window: tauri::WebviewWindow, held: State<'_, Held>, to_home: bool) -> Result<bool, String> {
    if window.label() != "main" { return Err("Only the phone app may change destinations.".into()); }
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    let Some((url, epoch, endpoint)) = held.switch_catalog(&root, &window.url().map_err(|error| error.to_string())?, to_home).await? else { return Ok(false); };
    let url = tauri::Url::parse(&url).map_err(|error| error.to_string())?;
    held.navigate_if_epoch(epoch, &endpoint, || window.navigate(url).map_err(|error| error.to_string())).await
}

impl Held {
    async fn replace_selection_keeper(&self, current: &mut Selection, keeper: Arc<line::LineKeeper>, endpoint: String) -> Result<(), String> {
        current.door.replace_keeper(keeper.clone()).await.map_err(|error| error.to_string())?;
        // Automatic home/machine changes do not advance the explicit-choice
        // epoch. A return to the same home must not revive its old QR.
        self.clear_pairing_intent();
        current.keeper = keeper;
        current.endpoint = endpoint;
        Ok(())
    }

    /// The path is supplied by AppHandle in production, never by the WebView.
    pub async fn open(&self, root: &Path, lines: Vec<String>, fingerprint: String) -> Result<String, String> {
        self.open_if_epoch(root, lines, fingerprint, None).await?
            .ok_or_else(|| "The secure selection was superseded.".to_string())
    }

    async fn open_if_epoch(&self, root: &Path, lines: Vec<String>, fingerprint: String, expected: Option<u64>) -> Result<Option<String>, String> {
        let (group, endpoint) = selection_identity(&lines, &fingerprint)?;
        let mut slot = self.0.lock().await;
        if expected.is_some_and(|epoch| self.selection_epoch() != epoch) { return Ok(None); }
        let mut index = OriginIndex::read(root)?;
        if let Some(current) = slot.as_ref() {
            if !index.value.origins.iter().any(|origin| origin.group == current.group && origin.port == current.door.address.port()) { return Err(origin_error()); }
            if current.group == group && current.endpoint == endpoint {
                current.keeper.line().await.map_err(|error| error.to_string())?;
                return Ok(expected.is_none_or(|epoch| self.selection_epoch() == epoch).then(|| current.door.url()));
            }
        }
        let keeper = Arc::new(line::LineKeeper::new(lines, fingerprint));
        keeper.line().await.map_err(|error| error.to_string())?;
        if expected.is_some_and(|epoch| self.selection_epoch() != epoch) {
            keeper.close().await;
            return Ok(None);
        }
        let result = async {
            if let Some(current) = slot.as_mut() {
                if current.group == group {
                    if !index.value.origins.iter().any(|origin| origin.group == group && origin.port == current.door.address.port()) { return Err(origin_error()); }
                    self.replace_selection_keeper(current, keeper.clone(), endpoint).await?;
                    return Ok(Some(current.door.url()));
                }
            }
            let port = index.value.origins.iter().find(|origin| origin.group == group).map(|origin| origin.port);
            if port.is_none() && index.value.origins.len() >= 256 { return Err("The saved secure origins are full.".into()); }
            let mut selected = None;
            for _ in 0..256 {
                let listener = tokio::net::TcpListener::bind(("127.0.0.1", port.unwrap_or(0))).await
                    .map_err(|_| "The saved secure connection port is occupied. Close its holder and retry; Tend will not use a different credential origin.".to_string())?;
                let chosen = listener.local_addr().map_err(|error| error.to_string())?.port();
                if port.is_some() || !index.value.origins.iter().any(|origin| origin.port == chosen) { selected = Some(listener); break; }
            }
            let listener = selected.ok_or_else(|| "No unused secure origin port could be reserved.".to_string())?;
            let retire_catalog = retire_foreign_catalog(&mut index.value, &group);
            if port.is_none() {
                index.value.origins.push(Origin { group: group.clone(), port: listener.local_addr().map_err(|error| error.to_string())?.port() });
            }
            if port.is_none() || retire_catalog {
                index.save()?;
            }
            if let Some(previous) = slot.take() {
                self.clear_pairing_intent();
                let drained = previous.door.close_joined().await;
                let sealed = previous.keeper.close_checked().await;
                drained?; sealed?;
            }
            let door = proxy::open_listener(keeper.clone(), listener).await.map_err(|error| error.to_string())?;
            let url = door.url();
            *slot = Some(Selection { group, endpoint, keeper: keeper.clone(), door });
            Ok(Some(url))
        }.await;
        if result.is_err() { keeper.close().await; }
        result.map(|url| if expected.is_none_or(|epoch| self.selection_epoch() == epoch) { url } else { None })
    }

    pub async fn close(&self) {
        let mut slot = self.0.lock().await;
        self.clear_pairing_intent();
        if let Some(previous) = slot.take() {
            if let Err(error) = previous.door.close_joined().await { eprintln!("[tend connection] {error}"); }
            previous.keeper.close().await;
        }
    }
}

#[tauri::command]
pub(crate) async fn open_line(app: tauri::AppHandle, window: tauri::WebviewWindow, held: State<'_, Held>, lines: Vec<String>, fingerprint: String, pairing_code: Option<String>) -> Result<String, String> {
    if !trusted_launcher(window.label(), &window.url().map_err(|error| error.to_string())?) { return Err("Only the bundled Tend launcher may select a secure connection.".into()); }
    if pairing_code.as_deref().is_some_and(|code| !pairing_code_valid(code)) { return Err("Only a complete trusted pairing QR may start pairing.".into()); }
    let epoch = held.begin_explicit_selection();
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    let local = held.open(&root, lines, fingerprint.clone()).await?;
    if let Some(code) = pairing_code { held.arm_pairing_intent(code, fingerprint, epoch).await?; }
    Ok(local)
}

/// Whether the kept line is up right now; false between a drop and the
/// next request's redial.
#[tauri::command]
pub(crate) async fn line_alive(held: State<'_, Held>) -> Result<bool, String> {
    let slot = held.0.lock().await;
    match slot.as_ref() {
        Some(current) => Ok(current.keeper.alive().await),
        None => Ok(false),
    }
}

/// The kept line's typed state — `connection-state.ts`'s union, the same
/// one the desk reads for a machine — so the launcher can say
/// "heartbeat missed" or "reconnecting, attempt 3" rather than "alive: false".
#[tauri::command]
pub(crate) async fn line_state(held: State<'_, Held>) -> Result<state::ConnectionState, String> {
    let slot = held.0.lock().await;
    match slot.as_ref() {
        Some(current) => Ok(current.keeper.state()),
        None => Err("no line is held".to_string()),
    }
}

#[tauri::command]
pub(crate) async fn close_line(window: tauri::WebviewWindow, held: State<'_, Held>) -> Result<(), String> {
    if !trusted_launcher(window.label(), &window.url().map_err(|error| error.to_string())?) { return Err("Only the bundled Tend launcher may close a secure connection.".into()); }
    held.begin_explicit_selection();
    held.close().await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::line::LineKeeper;

    const PIN: &str = "abcdefghijklmnopqrstuvwxyz234567";
    const INSTALLATION: &str = "abcdefghijklmnopqrstuvwxyz";
    const MACHINE: &str = "bcdefghijklmnopqrstuvwxyza";

    #[tokio::test]
    async fn a_scanned_pinned_home_qr_is_one_use_and_belongs_to_its_selected_native_door() {
        let held = Held::default();
        let lines = vec![format!("wss://relay.test/h/{INSTALLATION}/pipe")];
        let (group, endpoint) = selection_identity(&lines, PIN).unwrap();
        let keeper = Arc::new(LineKeeper::new(lines, PIN.into()));
        let door = proxy::open(keeper.clone()).await.unwrap();
        let page: tauri::Url = door.url().parse().unwrap();
        *held.0.lock().await = Some(Selection { group, endpoint, keeper, door });
        let epoch = held.begin_explicit_selection();

        assert!(held.arm_pairing_intent("ABCD-EFGH".into(), "a".repeat(32), epoch).await.is_err());
        held.arm_pairing_intent("ABCD-EFGH".into(), PIN.into(), epoch).await.unwrap();
        assert!(held.take_pairing_intent(&"https://relay.test/".parse().unwrap()).await.is_none());
        assert!(held.take_pairing_intent(&page.join("assets/app.js").unwrap()).await.is_none());
        let taken = held.take_pairing_intent(&page).await.unwrap();
        assert_eq!(taken.code, "ABCD-EFGH");
        assert_eq!(taken.fingerprint, PIN);
        assert!(held.take_pairing_intent(&page).await.is_none());

        held.arm_pairing_intent("ABCD-EFGH".into(), PIN.into(), epoch).await.unwrap();
        held.begin_explicit_selection();
        assert!(held.take_pairing_intent(&page).await.is_none(), "a later explicit choice invalidates the old QR");
        let epoch = held.selection_epoch();
        held.arm_pairing_intent("ABCD-EFGH".into(), PIN.into(), epoch).await.unwrap();
        held.2.lock().unwrap().as_mut().unwrap().expires = std::time::Instant::now() - std::time::Duration::from_secs(1);
        assert!(held.take_pairing_intent(&page).await.is_none(), "an expired QR intent cannot pair");
        held.close().await;
    }

    #[tokio::test]
    async fn a_machine_line_cannot_arm_a_phone_pairing_intent() {
        let held = Held::default();
        let lines = vec![format!("wss://relay.test/i/{INSTALLATION}/m/{MACHINE}/pipe")];
        let (group, endpoint) = selection_identity(&lines, PIN).unwrap();
        let keeper = Arc::new(LineKeeper::new(lines, PIN.into()));
        let door = proxy::open(keeper.clone()).await.unwrap();
        let page: tauri::Url = door.url().parse().unwrap();
        *held.0.lock().await = Some(Selection { group, endpoint, keeper, door });
        let epoch = held.begin_explicit_selection();
        assert!(held.arm_pairing_intent("ABCD-EFGH".into(), PIN.into(), epoch).await.is_err());
        assert!(held.take_pairing_intent(&page).await.is_none());
        held.close().await;
    }

    #[tokio::test]
    async fn automatic_machine_then_home_switch_cannot_revive_an_unspent_qr() {
        let held = Held::default();
        let home_lines = vec![format!("wss://relay.test/h/{INSTALLATION}/pipe")];
        let machine_lines = vec![format!("wss://relay.test/i/{INSTALLATION}/m/{MACHINE}/pipe")];
        let (group, home_endpoint) = selection_identity(&home_lines, PIN).unwrap();
        let (_, machine_endpoint) = selection_identity(&machine_lines, PIN).unwrap();
        let keeper = Arc::new(LineKeeper::new(home_lines.clone(), PIN.into()));
        let door = proxy::open(keeper.clone()).await.unwrap();
        let page: tauri::Url = door.url().parse().unwrap();
        *held.0.lock().await = Some(Selection { group, endpoint: home_endpoint.clone(), keeper, door });
        let epoch = held.begin_explicit_selection();
        held.arm_pairing_intent("ABCD-EFGH".into(), PIN.into(), epoch).await.unwrap();

        {
            let mut slot = held.0.lock().await;
            let current = slot.as_mut().unwrap();
            held.replace_selection_keeper(current, Arc::new(LineKeeper::new(machine_lines, PIN.into())), machine_endpoint).await.unwrap();
            held.replace_selection_keeper(current, Arc::new(LineKeeper::new(home_lines, PIN.into())), home_endpoint).await.unwrap();
        }
        assert_eq!(held.selection_epoch(), epoch, "automatic switches keep the explicit-choice epoch");
        assert!(held.take_pairing_intent(&page).await.is_none(), "returning to the home cannot revive the prior QR");
        held.close().await;
    }

    #[tokio::test]
    async fn an_explicit_choice_after_a_catalog_read_cancels_the_stale_automatic_open() {
        let held = Held::default();
        let expected = held.selection_epoch();
        held.begin_explicit_selection();
        let root = std::env::temp_dir().join(format!("tend-stale-switch-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let result = held.open_if_epoch(
            &root,
            vec![format!("wss://relay.test/h/{INSTALLATION}/pipe")],
            PIN.into(),
            Some(expected),
        ).await.unwrap();
        assert!(result.is_none());
        assert!(!root.exists(), "the stale automatic choice must not even prepare an origin");
    }

    #[tokio::test]
    async fn an_explicit_choice_after_automatic_open_suppresses_its_page_navigation() {
        let held = Held::default();
        let lines = vec![format!("wss://relay.test/h/{INSTALLATION}/pipe")];
        let (group, endpoint) = selection_identity(&lines, PIN).unwrap();
        let keeper = Arc::new(LineKeeper::new(lines, PIN.into()));
        let door = proxy::open(keeper.clone()).await.unwrap();
        *held.0.lock().await = Some(Selection { group, endpoint: endpoint.clone(), keeper, door });
        let expected = held.selection_epoch();
        let mut first_navigation = false;
        assert!(held.navigate_if_epoch(expected, &endpoint, || { first_navigation = true; Ok(()) }).await.unwrap());
        assert!(first_navigation, "the matching selected route may navigate");
        held.begin_explicit_selection();
        let mut navigated = false;
        let accepted = held.navigate_if_epoch(expected, &endpoint, || { navigated = true; Ok(()) }).await.unwrap();
        assert!(!accepted);
        assert!(!navigated, "a stale automatic result may not navigate the visible page");
        held.close().await;
    }

    #[test]
    fn native_catalog_accepts_only_home_and_same_installation_pinned_machine_routes() {
        let home = NativeDestination { lines: vec![format!("wss://relay.test/h/{INSTALLATION}/pipe")], fingerprint: PIN.into() };
        let machine = NativeDestination { lines: vec![format!("wss://relay.test/i/{INSTALLATION}/m/{MACHINE}/pipe")], fingerprint: PIN.into() };
        assert!(catalog_valid(&NativeCatalog { home: home.clone(), machines: vec![machine.clone()] }));
        assert!(!catalog_valid(&NativeCatalog { home: machine.clone(), machines: vec![] }));
        assert!(!catalog_valid(&NativeCatalog { home: home.clone(), machines: vec![NativeDestination { lines: vec![format!("wss://relay.test/i/{MACHINE}/m/{MACHINE}/pipe")], ..machine.clone() }] }));
        assert!(!catalog_valid(&NativeCatalog { home: home.clone(), machines: vec![NativeDestination { lines: vec![format!("wss://other.test/i/{INSTALLATION}/m/{MACHINE}/pipe")], ..machine.clone() }] }));
        assert!(!catalog_valid(&NativeCatalog { home: home.clone(), machines: vec![machine.clone(), machine] }));
        let catalog = NativeCatalog { home: home.clone(), machines: vec![] };
        assert_eq!(catalog_group(&catalog), Some(selection_identity(&home.lines, &home.fingerprint).unwrap().0));
        assert_ne!(catalog_group(&catalog), Some(selection_identity(&[format!("wss://relay.test/h/{MACHINE}/pipe")], PIN).unwrap().0));
        let endpoint = selection_identity(&home.lines, &home.fingerprint).unwrap().1;
        let page = tauri::Url::parse("http://127.0.0.1:9137/").unwrap();
        assert!(catalog_from_selected_home(&catalog, &endpoint, &page, &page));
        assert!(!catalog_from_selected_home(&catalog, &endpoint, &tauri::Url::parse("http://127.0.0.1:9138/").unwrap(), &page));
        assert!(!catalog_from_selected_home(&catalog, &format!("{}#{}", home.lines[0], "d".repeat(32)), &page, &page));
    }

    #[test]
    fn home_and_machine_share_only_their_derived_installation_origin() {
        let home = vec![format!("wss://relay.test/h/{INSTALLATION}/pipe")];
        let machine = vec![format!("wss://relay.test/i/{INSTALLATION}/m/{MACHINE}/pipe")];
        let other = vec![format!("wss://relay.test/i/{MACHINE}/m/{INSTALLATION}/pipe")];
        assert_eq!(selection_identity(&home, PIN).unwrap().0, selection_identity(&machine, PIN).unwrap().0);
        assert_ne!(selection_identity(&other, PIN).unwrap().0, selection_identity(&machine, PIN).unwrap().0);
        assert_ne!(selection_identity(&["ws://127.0.0.1:7420/pipe".into()], PIN).unwrap().0, selection_identity(&machine, PIN).unwrap().0);
        assert!(selection_identity(&[home[0].clone(), machine[0].clone()], PIN).is_err());
        assert!(selection_identity(&[home[0].clone(), other[0].clone()], PIN).is_err());
        for url in [format!("wss://relay.test/i/{INSTALLATION}/m/{MACHINE}/pipe?x=1"), "wss://user:password@relay.test/pipe".into(), "wss://relay.test/i/short/m/short/pipe".into()] {
            assert!(selection_identity(&[url], PIN).is_err());
        }
    }

    #[test]
    fn the_audience_is_the_route_the_lines_serve_and_their_pinned_seal() {
        let home = format!("wss://relay.test/h/{INSTALLATION}/pipe");
        let lan = "ws://192.168.0.2:7420/pipe".to_string();
        let machine = format!("wss://relay.test/i/{INSTALLATION}/m/{MACHINE}/pipe");
        let other = format!("wss://relay.test/i/{INSTALLATION}/m/{INSTALLATION}/pipe");
        assert_eq!(line_audience(&[home.clone()], PIN), Some(format!("home.{PIN}")));
        assert_eq!(line_audience(&[lan.clone()], PIN), Some(format!("home.{PIN}")));
        assert_eq!(line_audience(&[lan, home.clone()], PIN), Some(format!("home.{PIN}")));
        assert_eq!(line_audience(&[machine.clone()], PIN), Some(format!("{MACHINE}.{PIN}")));
        assert_eq!(line_audience(&[other], PIN), Some(format!("{INSTALLATION}.{PIN}")));
        /* A route is one route: no audience for a mix, a stranger or a bad pin. */
        assert_eq!(line_audience(&[home.clone(), machine.clone()], PIN), None);
        assert_eq!(line_audience(&[], PIN), None);
        assert_eq!(line_audience(&["wss://relay.test/elsewhere/pipe".into()], PIN), None);
        assert_eq!(line_audience(&[machine.clone()], "NOTAPIN"), None);
        assert_eq!(LineKeeper::new(vec![machine.clone()], PIN.into()).audience(), Some(format!("{MACHINE}.{PIN}").as_str()));
        /* Only the home's answers may stay in the shared origin's cache. */
        assert!(LineKeeper::new(vec![home.clone()], PIN.into()).serves_home());
        assert!(!LineKeeper::new(vec![machine.clone()], PIN.into()).serves_home());
        assert!(!LineKeeper::new(vec![home, machine], PIN.into()).serves_home());
    }

    #[test]
    fn only_the_native_observed_bundled_launcher_may_switch_credential_origins() {
        for url in ["tauri://localhost/", "tauri://localhost/index.html?scan=1", "http://tauri.localhost/index.html?connect=1", "https://tauri.localhost/"] {
            assert!(trusted_launcher("main", &url.parse().unwrap()));
        }
        for url in ["http://127.0.0.1:49152/", "https://relay.test/", "tauri://localhost/other.html", "tauri://localhost/?next=other", "tauri://localhost/#key=abc", "http://tauri.localhost:8080/"] {
            assert!(!trusted_launcher("main", &url.parse().unwrap()));
        }
        assert!(!trusted_launcher("other", &"tauri://localhost/".parse().unwrap()));
    }

    #[test]
    fn durable_origins_preserve_crash_or_unknown_evidence_without_more_staging() {
        let root = std::env::temp_dir().join(format!("tend-origin-orphan-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let index = OriginIndex::read(&root).unwrap();
        let directory = index.path.parent().unwrap();
        let original = std::fs::read(&index.path).unwrap();
        for name in ["origins-0000000000000001.tmp", "unknown-evidence"] {
            let orphan = directory.join(name);
            std::fs::write(&orphan, vec![b'x'; 131072]).unwrap();
            for _ in 0..3 {
                assert!(OriginIndex::read(&root).is_err());
                assert!(index.save().is_err());
                assert_eq!(std::fs::read_dir(directory).unwrap().count(), 2);
                assert_eq!(std::fs::read(&index.path).unwrap(), original);
                assert_eq!(std::fs::metadata(&orphan).unwrap().len(), 131072);
            }
            std::fs::remove_file(orphan).unwrap(); // Explicit test cleanup, never production recovery.
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn durable_origins_refuse_missing_known_corrupt_and_oversized_evidence() {
        let root = std::env::temp_dir().join(format!("tend-origin-index-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let mut index = OriginIndex::read(&root).unwrap();
        index.value.origins.push(Origin { group: "installation:https://relay.test/abcdefghijklmnopqrstuvwxyz".into(), port: 49152 });
        index.save().unwrap();
        assert_eq!(OriginIndex::read(&root).unwrap().value.origins[0].port, 49152);
        std::fs::write(&index.path, br#"{"version":1,"origins":[],"extra":true}"#).unwrap();
        assert!(OriginIndex::read(&root).is_err());
        std::fs::write(&index.path, vec![b' '; 131073]).unwrap();
        assert!(OriginIndex::read(&root).is_err());
        std::fs::remove_file(&index.path).unwrap();
        assert!(OriginIndex::read(&root).is_err());
        #[cfg(unix)] {
            std::os::unix::fs::symlink(root.join("elsewhere"), &index.path).unwrap();
            assert!(OriginIndex::read(&root).is_err());
        }
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn selecting_another_installation_retires_the_saved_phone_catalog() {
        let root = std::env::temp_dir().join(format!("tend-origin-catalog-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let mut index = OriginIndex::read(&root).unwrap();
        let home = NativeDestination { lines: vec![format!("wss://relay.test/h/{INSTALLATION}/pipe")], fingerprint: PIN.into() };
        let home_group = selection_identity(&home.lines, PIN).unwrap().0;
        index.value.catalog = Some(NativeCatalog { home, machines: vec![] });
        index.save().unwrap();
        let mut retained = OriginIndex::read(&root).unwrap();
        assert!(!retire_foreign_catalog(&mut retained.value, &home_group));
        assert!(retained.value.catalog.is_some());
        assert!(retire_foreign_catalog(&mut retained.value, "installation:https://relay.test/another"));
        retained.save().unwrap();
        assert!(OriginIndex::read(&root).unwrap().value.catalog.is_none());
        std::fs::remove_dir_all(root).unwrap();
    }
}
