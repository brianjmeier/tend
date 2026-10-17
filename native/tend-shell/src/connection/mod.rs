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
/// the async selection lock, so a pending open or catalog mount cannot win later.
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

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MountedDestination { lines: Vec<String>, fingerprint: String, base_url: String }

#[derive(serde::Serialize)]
pub(crate) struct MountedCatalog { home: MountedDestination, machines: Vec<MountedDestination> }

fn catalog_holds(catalog: &NativeCatalog, endpoint: &str) -> bool {
    std::iter::once(&catalog.home).chain(catalog.machines.iter()).any(|destination|
        endpoint_of(&destination.lines, &destination.fingerprint) == endpoint)
}

fn catalog_valid(catalog: &NativeCatalog) -> bool {
    if catalog.machines.len() > 32 { return false; }
    let Ok((group, _)) = selection_identity(&catalog.home.lines, &catalog.home.fingerprint, &Audience::Home) else { return false; };
    if catalog.machines.is_empty() { return true; }
    if !group.starts_with("installation:") { return false; }
    let Some((home_route, home_origin)) = catalog.home.lines.iter().find_map(|line| route_line(line)) else { return false; };
    let mut routes = std::collections::HashSet::new();
    catalog.machines.iter().all(|machine| {
        if machine.lines.len() != 1 { return false; }
        let Some((route, origin)) = route_line(&machine.lines[0]) else { return false; };
        if origin != home_origin || route == home_route { return false; }
        if line_audience(&machine.lines, &machine.fingerprint, &Audience::Machine(route.clone())).is_none() { return false; }
        routes.insert(route)
    })
}

fn catalog_home_serves(catalog: &NativeCatalog, audience: Option<&str>) -> bool {
    line_audience(&catalog.home.lines, &catalog.home.fingerprint, &Audience::Home).as_deref() == audience &&
        audience.is_some_and(|audience| audience.starts_with("home."))
}

fn catalog_home_matches(catalog: &NativeCatalog, group: &str, audience: Option<&str>) -> bool {
    catalog_group(catalog).as_deref() == Some(group) && catalog_home_serves(catalog, audience)
}

fn catalog_admits(catalog: &NativeCatalog, group: &str, endpoint: &str, audience: Option<&str>) -> bool {
    catalog_group(catalog).as_deref() == Some(group) && (catalog_holds(catalog, endpoint) || catalog_home_serves(catalog, audience))
}

fn catalog_from_selected_home(catalog: &NativeCatalog, group: &str, audience: Option<&str>, page: &tauri::Url, door: &tauri::Url) -> bool {
    catalog_valid(catalog) && page.origin() == door.origin() && matches!(page.path(), "/" | "/index.html") &&
        catalog_home_matches(catalog, group, audience)
}

fn catalog_group(catalog: &NativeCatalog) -> Option<String> {
    selection_identity(&catalog.home.lines, &catalog.home.fingerprint, &Audience::Home).ok().map(|(group, _)| group)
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
const ORIGIN_INDEX_MAX_BYTES: u64 = 131_072;

fn private_metadata(metadata: &std::fs::Metadata, parent: &std::fs::Metadata, directory: bool) -> bool {
    if metadata.file_type().is_symlink() || (directory && !metadata.is_dir()) || (!directory && !metadata.is_file()) { return false; }
    #[cfg(unix)] { use std::os::unix::fs::MetadataExt; metadata.uid() == parent.uid() && metadata.mode() & 0o777 == if directory { 0o700 } else { 0o600 } && (directory || metadata.nlink() == 1) }
    #[cfg(not(unix))] { true }
}

fn origin_directory_clean(directory: &Path, owned_stage: Option<&Path>) -> Result<(), String> {
    let allowed = if owned_stage.is_some() { 2 } else { 1 };
    for (count, entry) in std::fs::read_dir(directory).map_err(|_| origin_error())?.take(allowed + 1).enumerate() {
        let entry = entry.map_err(|_| origin_error())?;
        if count >= allowed || (entry.file_name() != "origins-v1.json" && !owned_stage.is_some_and(|stage| entry.path() == stage)) { return Err(origin_error()); }
    }
    Ok(())
}

#[derive(Debug)]
enum OriginReadError { Unreadable, Refused }

struct OriginIndex { path: PathBuf, directory: std::fs::Metadata, before: Option<std::fs::Metadata>, value: Origins }
impl OriginIndex {
    fn read(root: &Path) -> Result<Self, OriginReadError> {
        let mut builder = std::fs::DirBuilder::new(); builder.recursive(true);
        #[cfg(unix)] { use std::os::unix::fs::DirBuilderExt; builder.mode(0o700); }
        let mut missing = Vec::new();
        let mut ancestor = root;
        loop {
            match std::fs::symlink_metadata(ancestor) {
                Ok(metadata) if metadata.is_dir() && !metadata.file_type().is_symlink() => break,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound && missing.len() < 64 => {
                    missing.push(ancestor.to_path_buf());
                    ancestor = ancestor.parent().ok_or(OriginReadError::Unreadable)?;
                }
                _ => return Err(OriginReadError::Unreadable),
            }
        }
        builder.create(root).map_err(|_| OriginReadError::Unreadable)?;
        for created in missing.iter().rev() {
            std::fs::File::open(created.parent().ok_or(OriginReadError::Unreadable)?)
                .and_then(|file| file.sync_all()).map_err(|_| OriginReadError::Unreadable)?;
        }
        let root_metadata = std::fs::symlink_metadata(root).map_err(|_| OriginReadError::Unreadable)?;
        if !root_metadata.is_dir() || root_metadata.file_type().is_symlink() { return Err(OriginReadError::Unreadable); }
        let directory_path = root.join("sealed-origins");
        let fresh = match builder.recursive(false).create(&directory_path) {
            Ok(()) => true,
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => false,
            Err(_) => return Err(OriginReadError::Unreadable),
        };
        if fresh {
            std::fs::File::open(root).and_then(|file| file.sync_all()).map_err(|_| OriginReadError::Unreadable)?;
        }
        let directory = std::fs::symlink_metadata(&directory_path).map_err(|_| OriginReadError::Unreadable)?;
        if !private_metadata(&directory, &root_metadata, true) { return Err(OriginReadError::Unreadable); }
        origin_directory_clean(&directory_path, None).map_err(|_| OriginReadError::Unreadable)?;
        let path = directory_path.join("origins-v1.json");
        let before = match std::fs::symlink_metadata(&path) {
            Ok(metadata) => Some(metadata),
            Err(error) if fresh && error.kind() == std::io::ErrorKind::NotFound => None,
            Err(_) => return Err(OriginReadError::Unreadable),
        };
        let value = if let Some(metadata) = &before {
            if !private_metadata(metadata, &directory, false) || metadata.len() > ORIGIN_INDEX_MAX_BYTES { return Err(OriginReadError::Refused); }
            let mut file = std::fs::File::open(&path).map_err(|_| OriginReadError::Unreadable)?;
            if !same_file(metadata, &file.metadata().map_err(|_| OriginReadError::Unreadable)?) { return Err(OriginReadError::Unreadable); }
            let mut bytes = Vec::new();
            (&mut file).take(ORIGIN_INDEX_MAX_BYTES + 1).read_to_end(&mut bytes).map_err(|_| OriginReadError::Unreadable)?;
            if bytes.len() as u64 > ORIGIN_INDEX_MAX_BYTES { return Err(OriginReadError::Refused); }
            if !same_file(metadata, &file.metadata().map_err(|_| OriginReadError::Unreadable)?) { return Err(OriginReadError::Unreadable); }
            let decoded: Origins = serde_json::from_slice(&bytes).map_err(|_| OriginReadError::Refused)?;
            let mut groups = std::collections::HashSet::new(); let mut ports = std::collections::HashSet::new();
            if decoded.version != 1 || decoded.origins.len() > 256 || decoded.origins.iter().any(|origin| origin.port < 1024 || origin.group.is_empty() || origin.group.len() > 4096 || !groups.insert(&origin.group) || !ports.insert(origin.port)) || decoded.catalog.as_ref().is_some_and(|catalog| !catalog_valid(catalog)) { return Err(OriginReadError::Refused); }
            decoded
        } else { Origins { version: 1, origins: Vec::new(), catalog: None } };
        let mut index = Self { path, directory, before, value };
        if index.before.is_none() {
            index.save().map_err(|_| OriginReadError::Unreadable)?;
            index.before = Some(std::fs::symlink_metadata(&index.path).map_err(|_| OriginReadError::Unreadable)?);
        }
        Ok(index)
    }

    fn save(&self) -> Result<(), String> {
        let bytes = serde_json::to_vec(&self.value).map_err(|_| origin_error())?;
        if bytes.len() as u64 > ORIGIN_INDEX_MAX_BYTES || self.value.origins.len() > 256 { return Err(origin_error()); }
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

fn forget_origins(root: &Path) -> Result<(), String> {
    let directory = root.join("sealed-origins");
    match std::fs::remove_file(directory.join("origins-v1.json")) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => return Err(origin_error()),
    }
    match std::fs::remove_dir(&directory) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(_) => return Err(origin_error()),
    }
    std::fs::File::open(root).and_then(|file| file.sync_all()).map_err(|_| origin_error())
}

fn origins_or_unpaired(root: &Path) -> Result<Option<OriginIndex>, String> {
    match OriginIndex::read(root) {
        Ok(index) => Ok(Some(index)),
        Err(OriginReadError::Refused) => {
            forget_origins(root)?;
            Ok(None)
        }
        Err(OriginReadError::Unreadable) => Err(origin_error()),
    }
}

fn routing_id(value: &str) -> bool { value.len() == 26 && value.bytes().all(|byte| byte.is_ascii_lowercase() || (b'2'..=b'7').contains(&byte)) }

fn seal_pin(fingerprint: &str) -> bool { fingerprint.len() == 32 && fingerprint.bytes().all(|byte| byte.is_ascii_lowercase() || (b'2'..=b'7').contains(&byte)) }

/// The route a proof names for the installation's home.
pub const HOME_ROUTE: &str = "home";

const MACHINE_FROM_CATALOG: &str = "A machine opens only from the catalog its home sent.";

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Audience { Home, Machine(String) }

impl Audience {
    pub fn parse(value: &str) -> Option<Self> {
        if value == HOME_ROUTE { return Some(Self::Home); }
        routing_id(value).then(|| Self::Machine(value.to_string()))
    }

    pub fn route(&self) -> &str {
        match self {
            Self::Home => HOME_ROUTE,
            Self::Machine(route) => route,
        }
    }
}

const SEAL_REFUSED_REASON: &str = "the phone expects another home";

#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum OpenRefusalCode { SealRefused, Failed }

#[derive(Debug, PartialEq, Eq, serde::Serialize)]
pub(crate) struct OpenRefusal { code: OpenRefusalCode, message: String }

impl OpenRefusal {
    fn of_line(error: &line::LineError) -> Self {
        let code = match error {
            line::LineError::Closed { code: 4403, reason } if reason == SEAL_REFUSED_REASON => OpenRefusalCode::SealRefused,
            _ => OpenRefusalCode::Failed,
        };
        Self { code, message: error.to_string() }
    }
}

impl From<String> for OpenRefusal {
    fn from(message: String) -> Self { Self { code: OpenRefusalCode::Failed, message } }
}

fn http_origin(url: &tauri::Url) -> String { url.origin().ascii_serialization().replacen("ws", "http", 1) }

fn route_line(line: &str) -> Option<(String, String)> {
    let url = tauri::Url::parse(line).ok()?;
    match url.path().split('/').collect::<Vec<_>>().as_slice() {
        ["", "r", route, "pipe"] if routing_id(route) => Some(((*route).to_string(), http_origin(&url))),
        _ => None,
    }
}

fn endpoint_of(lines: &[String], fingerprint: &str) -> String {
    let mut normalized: Vec<String> = lines.to_vec();
    normalized.sort(); normalized.dedup();
    format!("{}#{fingerprint}", normalized.join(","))
}

pub fn line_audience(lines: &[String], fingerprint: &str, audience: &Audience) -> Option<String> {
    if !seal_pin(fingerprint) || lines.is_empty() { return None; }
    let is_home = *audience == Audience::Home;
    if !is_home && !routing_id(audience.route()) { return None; }
    let mut home_route: Option<String> = None;
    for line in lines {
        let url = tauri::Url::parse(line).ok()?;
        if !matches!(url.scheme(), "ws" | "wss") || !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some() { return None; }
        match url.path().split('/').collect::<Vec<_>>().as_slice() {
            ["", "r", route, "pipe"] if routing_id(route) => {
                if is_home {
                    if home_route.as_deref().is_some_and(|current| current != *route) { return None; }
                    home_route = Some((*route).to_string());
                } else if *route != audience.route() {
                    return None;
                }
            }
            ["", "pipe"] if is_home => {}
            _ => return None,
        }
    }
    if !is_home && lines.len() != 1 { return None; }
    Some(format!("{}.{fingerprint}", audience.route()))
}

fn selection_identity(lines: &[String], fingerprint: &str, audience: &Audience) -> Result<(String, String), String> {
    if lines.is_empty() || lines.len() > 16 || !seal_pin(fingerprint) { return Err("The secure connection identity is invalid.".into()); }
    let mut relay_origin: Option<String> = None; let mut relay_route: Option<String> = None;
    for line in lines {
        if line.len() > 2048 { return Err("The secure connection route is too long.".into()); }
        let url = tauri::Url::parse(line).map_err(|_| "The secure connection route is invalid.".to_string())?;
        if !matches!(url.scheme(), "ws" | "wss") || !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some() { return Err("The secure connection route is invalid.".into()); }
        let parts: Vec<_> = url.path().split('/').collect();
        match parts.as_slice() {
            ["", "r", route, "pipe"] if routing_id(route) => {
                let origin = http_origin(&url);
                if relay_origin.as_ref().is_some_and(|current| current != &origin) { return Err("The secure routes belong to different installations.".into()); }
                if relay_route.as_ref().is_some_and(|current| current.as_str() != *route) { return Err("The secure routes belong to different installations.".into()); }
                relay_origin = Some(origin);
                relay_route = Some((*route).to_string());
            }
            ["", "pipe"] => {}
            _ => return Err("The secure connection route is invalid.".into()),
        }
    }
    if line_audience(lines, fingerprint, audience).is_none() { return Err("The secure connection identity is invalid.".into()); }
    if *audience != Audience::Home { return Err(MACHINE_FROM_CATALOG.into()); }
    let endpoint = endpoint_of(lines, fingerprint);
    let group = relay_origin.map_or_else(|| format!("local:{endpoint}"), |origin| format!("installation:{origin}/{}", relay_route.unwrap_or_default()));
    if group.len() > 4096 { return Err("The secure connection identity is too long.".into()); }
    Ok((group, endpoint))
}

fn trusted_launcher(label: &str, url: &tauri::Url) -> bool {
    label == "main" && url.username().is_empty() && url.password().is_none() && url.port().is_none() && url.fragment().is_none() &&
        matches!((url.scheme(), url.path()), (_, "/" | "/index.html") | ("tauri", "")) &&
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

    pub(crate) async fn sync_catalog(&self, root: &Path, page: &tauri::Url, catalog: NativeCatalog) -> Result<(), String> {
        if !catalog_valid(&catalog) { return Err("The machine destination catalog is invalid.".into()); }
        let slot = self.0.lock().await;
        let current = slot.as_ref().ok_or_else(|| "No home line is selected.".to_string())?;
        let current_url = tauri::Url::parse(&current.door.url()).map_err(|error| error.to_string())?;
        if !catalog_from_selected_home(&catalog, &current.group, current.keeper.audience(), page, &current_url) {
            return Err("Only the selected home may publish machine destinations.".into());
        }
        let mut index = origins_or_unpaired(root)?.ok_or_else(origin_error)?;
        if !index.value.origins.iter().any(|origin| origin.group == current.group && origin.port == current.door.address.port()) { return Err(origin_error()); }
        if index.value.catalog.as_ref() == Some(&catalog) { return Ok(()); }
        index.value.catalog = Some(catalog);
        index.save()
    }

    /// The caller supplies no endpoint. Only the saved, home-admitted catalog
    /// may create peer routes on the selected installation's credential origin.
    pub(crate) async fn mount_catalog(&self, root: &Path, page: &tauri::Url) -> Result<Option<MountedCatalog>, String> {
        let slot = self.0.lock().await;
        let current = slot.as_ref().ok_or_else(|| "No secure connection is selected.".to_string())?;
        let expected_epoch = self.selection_epoch();
        let current_url = tauri::Url::parse(&current.door.url()).map_err(|error| error.to_string())?;
        if page.origin() != current_url.origin() || !matches!(page.path(), "/" | "/index.html") {
            return Err("Only the selected bundled Tend app may mount machine destinations.".into());
        }
        let index = origins_or_unpaired(root)?.ok_or_else(origin_error)?;
        if !index.value.origins.iter().any(|origin| origin.group == current.group && origin.port == current.door.address.port()) { return Err(origin_error()); }
        let catalog = match index.value.catalog {
            Some(mut catalog) => {
                if current.keeper.serves_home() && catalog_home_matches(&catalog, &current.group, current.keeper.audience()) {
                    catalog.home = current.keeper.destination();
                }
                catalog
            }
            None if current.keeper.serves_home() => NativeCatalog { home: current.keeper.destination(), machines: Vec::new() },
            None => return Ok(None),
        };
        if !catalog_admits(&catalog, &current.group, &current.endpoint, current.keeper.audience()) {
            return Err("The selected destination is not in this home catalog.".into());
        }
        let mut keepers = Vec::new();
        let mut prepare = |destination: NativeDestination, audience: Audience| -> Result<(NativeDestination, Arc<line::LineKeeper>), String> {
            let endpoint = if audience == Audience::Home {
                selection_identity(&destination.lines, &destination.fingerprint, &Audience::Home)?.1
            } else {
                endpoint_of(&destination.lines, &destination.fingerprint)
            };
            let keeper = if endpoint == current.endpoint { current.keeper.clone() }
                else { Arc::new(line::LineKeeper::new(destination.lines.clone(), destination.fingerprint.clone(), audience)) };
            keepers.push(keeper.clone());
            Ok((destination, keeper))
        };
        let home = prepare(catalog.home, Audience::Home)?;
        let machines = catalog.machines.into_iter().map(|machine| {
            let Some((route, _)) = machine.lines.first().and_then(|line| route_line(line)) else { return Err("The machine destination catalog is invalid.".to_string()); };
            prepare(machine, Audience::Machine(route))
        }).collect::<Result<Vec<_>, _>>()?;
        current.door.mount_keepers(keepers).await.map_err(|error| error.to_string())?;
        if self.selection_epoch() != expected_epoch { return Err("The secure selection was superseded.".into()); }
        let mount = |(destination, keeper): (NativeDestination, Arc<line::LineKeeper>)| -> Result<MountedDestination, String> {
            let base_url = current.door.peer_base(&keeper).ok_or_else(|| "The admitted API listener is unavailable.".to_string())?;
            Ok(MountedDestination { lines: destination.lines, fingerprint: destination.fingerprint, base_url })
        };
        let home = mount(home)?;
        let machines = machines.into_iter().map(mount).collect::<Result<Vec<_>, _>>()?;
        Ok(Some(MountedCatalog { home, machines }))
    }

}

#[tauri::command]
pub(crate) async fn sync_destinations(app: tauri::AppHandle, window: tauri::WebviewWindow, held: State<'_, Held>, home: NativeDestination, machines: Vec<NativeDestination>) -> Result<(), String> {
    if window.label() != "main" { return Err("Only the phone app may publish machine destinations.".into()); }
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    held.sync_catalog(&root, &window.url().map_err(|error| error.to_string())?, NativeCatalog { home, machines }).await
}

#[tauri::command]
pub(crate) async fn mount_destinations(app: tauri::AppHandle, window: tauri::WebviewWindow, held: State<'_, Held>) -> Result<Option<MountedCatalog>, String> {
    if window.label() != "main" { return Err("Only the phone app may mount machine destinations.".into()); }
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    held.mount_catalog(&root, &window.url().map_err(|error| error.to_string())?).await
}

#[tauri::command]
pub(crate) fn saved_destinations(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<Option<NativeCatalog>, String> {
    if !trusted_launcher(window.label(), &window.url().map_err(|error| error.to_string())?) { return Err("Only the bundled Tend launcher may read machine destinations.".into()); }
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    Ok(origins_or_unpaired(&root)?.and_then(|index| index.value.catalog))
}

impl Held {
    async fn replace_selection_keeper(&self, current: &mut Selection, keeper: Arc<line::LineKeeper>, endpoint: String) -> Result<(), String> {
        current.door.replace_keeper(keeper.clone()).await.map_err(|error| error.to_string())?;
        // Reusing an installation origin must not revive that home's old QR.
        self.clear_pairing_intent();
        current.keeper = keeper;
        current.endpoint = endpoint;
        Ok(())
    }

    /// The path is supplied by AppHandle in production, never by the WebView.
    pub async fn open(&self, root: &Path, lines: Vec<String>, fingerprint: String, audience: Audience) -> Result<String, String> {
        self.open_if_epoch(root, lines, fingerprint, audience, None).await.map_err(|refusal| refusal.message)?
            .ok_or_else(|| "The secure selection was superseded.".to_string())
    }

    async fn open_if_epoch(&self, root: &Path, lines: Vec<String>, fingerprint: String, audience: Audience, expected: Option<u64>) -> Result<Option<String>, OpenRefusal> {
        let mut slot = self.0.lock().await;
        if expected.is_some_and(|epoch| self.selection_epoch() != epoch) { return Ok(None); }
        let mut index = match origins_or_unpaired(root)? {
            Some(index) => index,
            None if audience == Audience::Home => OriginIndex::read(root).map_err(|_| origin_error())?,
            None => return Err(MACHINE_FROM_CATALOG.to_string().into()),
        };
        // An exact previously home-admitted pin can open the trusted shell
        // offline. Fresh invitations still prove the seal before creating or
        // replacing an origin; saved peers are read independently after mount.
        let (group, endpoint, admitted) = if audience == Audience::Home {
            let (group, endpoint) = selection_identity(&lines, &fingerprint, &Audience::Home)?;
            let admitted = index.value.catalog.as_ref().is_some_and(|catalog|
                catalog_admits(catalog, &group, &endpoint, line_audience(&lines, &fingerprint, &Audience::Home).as_deref()));
            (group, endpoint, admitted)
        } else {
            let catalog = index.value.catalog.as_ref().ok_or_else(|| MACHINE_FROM_CATALOG.to_string())?;
            let destination = catalog.machines.iter().find(|machine| machine.lines == lines && machine.fingerprint == fingerprint)
                .ok_or_else(|| MACHINE_FROM_CATALOG.to_string())?;
            let group = catalog_group(catalog).ok_or_else(origin_error)?;
            (group, endpoint_of(&destination.lines, &destination.fingerprint), true)
        };
        if let Some(current) = slot.as_ref() {
            if !index.value.origins.iter().any(|origin| origin.group == current.group && origin.port == current.door.address.port()) { return Err(origin_error().into()); }
            if current.group == group && current.endpoint == endpoint {
                if !admitted { current.keeper.line().await.map_err(|error| OpenRefusal::of_line(&error))?; }
                return Ok(expected.is_none_or(|epoch| self.selection_epoch() == epoch).then(|| current.door.url()));
            }
        }
        let keeper = Arc::new(line::LineKeeper::new(lines, fingerprint, audience));
        if !admitted { keeper.line().await.map_err(|error| OpenRefusal::of_line(&error))?; }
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
        result.map(|url| if expected.is_none_or(|epoch| self.selection_epoch() == epoch) { url } else { None }).map_err(OpenRefusal::from)
    }

    pub async fn close(&self) {
        let mut slot = self.0.lock().await;
        self.clear_pairing_intent();
        if let Some(previous) = slot.take() {
            if let Err(error) = previous.door.close_joined().await { eprintln!("[tend connection] {error}"); }
            previous.keeper.close().await;
        }
    }

    pub(crate) async fn forget(&self, root: &Path) -> Result<(), String> {
        let mut slot = self.0.lock().await;
        self.clear_pairing_intent();
        let previous = slot.take();
        drop(slot);
        let forgotten = forget_origins(root);
        if let Some(previous) = previous {
            let drained = previous.door.close_joined().await;
            let sealed = previous.keeper.close_checked().await;
            forgotten?;
            drained?;
            sealed?;
            return Ok(());
        }
        forgotten
    }
}

#[tauri::command]
pub(crate) async fn open_line(app: tauri::AppHandle, window: tauri::WebviewWindow, held: State<'_, Held>, lines: Vec<String>, fingerprint: String, audience: String, pairing_code: Option<String>) -> Result<String, OpenRefusal> {
    if !trusted_launcher(window.label(), &window.url().map_err(|error| error.to_string())?) { return Err("Only the bundled Tend launcher may select a secure connection.".to_string().into()); }
    let audience = Audience::parse(&audience).ok_or_else(|| "The secure connection identity is invalid.".to_string())?;
    if pairing_code.is_some() && (audience != Audience::Home || pairing_code.as_deref().is_some_and(|code| !pairing_code_valid(code))) { return Err("Only a complete trusted pairing QR may start pairing.".to_string().into()); }
    let epoch = held.begin_explicit_selection();
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    let local = held.open_if_epoch(&root, lines, fingerprint.clone(), audience, Some(epoch)).await?
        .ok_or_else(|| "The secure selection was superseded.".to_string())?;
    if let Some(code) = pairing_code { held.arm_pairing_intent(code, fingerprint, epoch).await?; }
    Ok(local)
}

#[tauri::command]
pub(crate) async fn line_alive(held: State<'_, Held>) -> Result<bool, String> {
    let slot = held.0.lock().await;
    match slot.as_ref() {
        Some(current) => Ok(current.keeper.alive().await),
        None => Ok(false),
    }
}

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

#[tauri::command]
pub(crate) async fn forget_trust(app: tauri::AppHandle, window: tauri::WebviewWindow, held: State<'_, Held>) -> Result<(), String> {
    if window.label() != "main" { return Err("Only the phone app may forget its saved connections.".into()); }
    let page = window.url().map_err(|error| error.to_string())?;
    if !trusted_launcher(window.label(), &page) {
        let door = {
            let slot = held.0.lock().await;
            slot.as_ref().and_then(|current| tauri::Url::parse(&current.door.url()).ok())
        };
        if !door.is_some_and(|local| page.origin() == local.origin() && matches!(page.path(), "/" | "/index.html")) {
            return Err("Only the bundled Tend launcher may forget its saved connections.".into());
        }
    }
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    held.forget(&root).await?;
    window.clear_all_browsing_data().map_err(|error| error.to_string())?;
    #[cfg(any(target_os = "android", target_os = "ios"))]
    window.navigate(crate::mobile::scanner_url(cfg!(target_os = "android"))).map_err(|error| error.to_string())?;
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
    async fn first_local_and_mixed_home_mounts_preserve_the_selected_home_api_on_catalog_normalization() {
        for lines in [vec!["ws://127.0.0.1:9/pipe".to_string()], vec!["ws://127.0.0.1:9/pipe".to_string(), format!("ws://127.0.0.1:9/r/{INSTALLATION}/pipe")]] {
            let root = std::env::temp_dir().join(format!("tend-home-api-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
            let held = Held::default();
            let (group, endpoint) = selection_identity(&lines, PIN, &Audience::Home).unwrap();
            let keeper = Arc::new(LineKeeper::new(lines.clone(), PIN.into(), Audience::Home));
            let door = proxy::open(keeper.clone()).await.unwrap();
            let page: tauri::Url = door.url().parse().unwrap();
            let mut index = OriginIndex::read(&root).unwrap();
            index.value.origins.push(Origin { group: group.clone(), port: door.address.port() });
            index.save().unwrap();
            *held.0.lock().await = Some(Selection { group, endpoint, keeper: keeper.clone(), door });
            let initial = held.mount_catalog(&root, &page).await.unwrap().unwrap();
            assert_eq!(initial.home.lines, lines);
            assert!(initial.machines.is_empty());
            let home = NativeDestination { lines: vec![lines.last().unwrap().clone()], fingerprint: PIN.into() };
            let machines = if lines.len() == 1 { Vec::new() } else { vec![NativeDestination { lines: vec![format!("ws://127.0.0.1:9/r/{MACHINE}/pipe")], fingerprint: "a".repeat(32) }] };
            held.sync_catalog(&root, &page, NativeCatalog { home, machines }).await.unwrap();
            let normalized = held.mount_catalog(&root, &page).await.unwrap().unwrap();
            assert_eq!(normalized.home.lines, lines);
            assert_eq!(normalized.home.base_url, initial.home.base_url, "relay-only catalog normalization must retain the selected home API and its jar");
            assert_eq!(normalized.machines.len(), lines.len() - 1);
            assert!(Arc::ptr_eq(&held.0.lock().await.as_ref().unwrap().keeper, &keeper));
            held.close().await;
            std::fs::remove_dir_all(root).unwrap();
        }
    }

    /// Local test-host control only. It exercises the production native
    /// admission methods without adding a public API or WebView command.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    #[ignore = "launched explicitly by the isolated browser acceptance fixture"]
    async fn native_catalog_browser_fixture() {
        use std::io::BufRead;
        let root = PathBuf::from(std::env::var("TEND_ORIGIN_FIXTURE_ROOT").expect("temporary fixture root"));
        let held = Held::default();
        println!("TEND_ORIGIN_READY");
        for command in std::io::stdin().lock().lines() {
            let value: serde_json::Value = serde_json::from_str(&command.unwrap()).unwrap();
            if value["stop"] == true { break; }
            let reply = if value["close"] == true {
                held.close().await;
                serde_json::json!({ "closed": true })
            } else if let Some(catalog) = value.get("sync") {
                let catalog: NativeCatalog = serde_json::from_value(catalog.clone()).unwrap();
                let page: tauri::Url = value["page"].as_str().unwrap().parse().unwrap();
                match held.sync_catalog(&root, &page, catalog).await {
                    Ok(()) => serde_json::json!({ "synced": true }),
                    Err(error) => serde_json::json!({ "error": error }),
                }
            } else if value["mount"] == true {
                let page: tauri::Url = value["page"].as_str().unwrap().parse().unwrap();
                match held.mount_catalog(&root, &page).await {
                    Ok(catalog) => serde_json::json!({ "catalog": catalog }),
                    Err(error) => serde_json::json!({ "error": error }),
                }
            } else {
                let lines: Vec<String> = serde_json::from_value(value["lines"].clone()).unwrap();
                let fingerprint = value["fingerprint"].as_str().unwrap().to_owned();
                let audience = Audience::parse(value["audience"].as_str().unwrap()).unwrap();
                match held.open(&root, lines, fingerprint, audience).await {
                    Ok(url) => serde_json::json!({ "url": url }),
                    Err(error) => serde_json::json!({ "error": error }),
                }
            };
            println!("TEND_ORIGIN_REPLY {reply}");
        }
        held.close().await;
    }

    #[tokio::test]
    async fn a_saved_home_catalog_mounts_every_peer_without_contacting_an_offline_home() {
        let root = std::env::temp_dir().join(format!("tend-offline-catalog-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let home = NativeDestination { lines: vec![format!("ws://127.0.0.1:9/r/{INSTALLATION}/pipe")], fingerprint: PIN.into() };
        let machine = NativeDestination { lines: vec![format!("ws://127.0.0.1:9/r/{MACHINE}/pipe")], fingerprint: "a".repeat(32) };
        let second = NativeDestination { lines: vec![format!("ws://127.0.0.1:9/r/{}/pipe", "c".repeat(26))], fingerprint: "b".repeat(32) };
        let mut index = OriginIndex::read(&root).unwrap();
        index.value.catalog = Some(NativeCatalog { home: home.clone(), machines: vec![machine.clone(), second] });
        index.save().unwrap();
        let held = Held::default();
        let local = held.open(&root, home.lines.clone(), home.fingerprint.clone(), Audience::Home).await.unwrap();
        let page: tauri::Url = local.parse().unwrap();
        let mounted = held.mount_catalog(&root, &page).await.unwrap().unwrap();
        assert_eq!(mounted.machines.len(), 2, "all peers remain available together");
        let mut bases = std::collections::HashSet::new();
        for peer in std::iter::once(&mounted.home).chain(mounted.machines.iter()) {
            let base: tauri::Url = peer.base_url.parse().unwrap();
            assert_ne!(base.origin(), page.origin(), "API-only listeners do not consume the shell's stream pool or hold its key");
            assert_eq!(base.host_str(), Some("127.0.0.1"));
            assert!(base.path().starts_with("/_tend/peers/"));
            assert!(bases.insert(peer.base_url.clone()), "every endpoint has its own fetch base");
        }
        assert!(!held.0.lock().await.as_ref().unwrap().keeper.alive().await, "mounting never dials the offline Mac");
        assert!(held.mount_catalog(&root, &"http://127.0.0.1:9138/".parse().unwrap()).await.is_err());
        assert!(held.mount_catalog(&root, &page.join("v1/health").unwrap()).await.is_err());
        held.close().await;
        assert_eq!(held.open(&root, home.lines.clone(), home.fingerprint.clone(), Audience::Home).await.unwrap(), local, "saved offline startup keeps its durable port");
        assert!(held.sync_catalog(&root, &page, NativeCatalog { home: home.clone(), machines: vec![machine.clone()] }).await.is_ok());
        held.open(&root, machine.lines.clone(), machine.fingerprint.clone(), Audience::Machine(MACHINE.into())).await.unwrap();
        assert!(held.sync_catalog(&root, &page, NativeCatalog { home, machines: vec![machine] }).await.is_err(), "a trusted shell selected on a machine cannot author the home catalog");
        held.close().await;
        std::fs::remove_dir_all(root).unwrap();
    }

    #[tokio::test]
    async fn forgetting_trust_removes_every_saved_origin_and_catalog() {
        let root = std::env::temp_dir().join(format!("tend-forget-trust-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let home = NativeDestination { lines: vec![format!("ws://127.0.0.1:9/r/{INSTALLATION}/pipe")], fingerprint: PIN.into() };
        let machine = NativeDestination { lines: vec![format!("ws://127.0.0.1:9/r/{MACHINE}/pipe")], fingerprint: "a".repeat(32) };
        let second = NativeDestination { lines: vec![format!("ws://127.0.0.1:9/r/{}/pipe", "c".repeat(26))], fingerprint: "b".repeat(32) };
        let mut index = OriginIndex::read(&root).unwrap();
        index.value.catalog = Some(NativeCatalog { home: home.clone(), machines: vec![machine.clone(), second] });
        index.save().unwrap();
        let held = Held::default();
        let local = held.open(&root, home.lines.clone(), home.fingerprint.clone(), Audience::Home).await.unwrap();
        let page: tauri::Url = local.parse().unwrap();
        held.mount_catalog(&root, &page).await.unwrap().unwrap();
        let port = held.0.lock().await.as_ref().unwrap().door.address.port();
        let mut index = OriginIndex::read(&root).unwrap();
        index.value.origins.push(Origin { group: "installation:https://relay.test/another".into(), port: 49152 });
        index.save().unwrap();
        assert_eq!(OriginIndex::read(&root).unwrap().value.origins.len(), 2);

        held.forget(&root).await.unwrap();
        assert!(std::fs::symlink_metadata(root.join("sealed-origins").join("origins-v1.json")).is_err(), "the saved origins file is gone");
        let reopened = OriginIndex::read(&root).unwrap();
        assert!(reopened.value.origins.is_empty());
        assert!(reopened.value.catalog.is_none());
        assert!(tokio::net::TcpStream::connect(("127.0.0.1", port)).await.is_err(), "the previous door's port no longer accepts connections");
        assert!(held.0.lock().await.is_none());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[tokio::test]
    async fn forgetting_trust_with_nothing_saved_succeeds() {
        let root = std::env::temp_dir().join(format!("tend-forget-empty-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let held = Held::default();
        held.forget(&root).await.unwrap();
        assert!(std::fs::symlink_metadata(root.join("sealed-origins").join("origins-v1.json")).is_err());
        assert!(held.0.lock().await.is_none());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_index_the_phone_cannot_read_right_now_is_kept_not_forgotten() {
        let root = std::env::temp_dir().join(format!("tend-keep-unreadable-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let mut index = OriginIndex::read(&root).unwrap();
        index.value.origins.push(Origin { group: "installation:https://relay.test/another".into(), port: 49152 });
        index.save().unwrap();
        let saved = root.join("sealed-origins").join("origins-v1.json");
        let stray = root.join("sealed-origins").join("origins-0000000000000000.tmp");
        std::fs::write(&stray, b"half a save").unwrap();

        assert!(origins_or_unpaired(&root).is_err(), "an index beside a stray save refuses the open");
        std::fs::remove_file(&stray).unwrap();
        assert!(std::fs::symlink_metadata(&saved).is_ok(), "the saved origins survive a read that could not finish");
        assert_eq!(OriginIndex::read(&root).unwrap().value.origins.len(), 1);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_index_that_is_not_private_or_is_oversized_is_refused_and_forgotten_so_the_phone_can_pair_again() {
        use std::os::unix::fs::PermissionsExt;
        for spoil in ["shared", "oversized"] {
            let root = std::env::temp_dir().join(format!("tend-forget-{spoil}-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
            let mut index = OriginIndex::read(&root).unwrap();
            index.value.origins.push(Origin { group: "installation:https://relay.test/another".into(), port: 49152 });
            index.save().unwrap();
            let saved = root.join("sealed-origins").join("origins-v1.json");
            if spoil == "shared" {
                std::fs::set_permissions(&saved, std::fs::Permissions::from_mode(0o644)).unwrap();
            } else {
                std::fs::write(&saved, vec![b' '; ORIGIN_INDEX_MAX_BYTES as usize + 1]).unwrap();
            }

            assert!(origins_or_unpaired(&root).unwrap().is_none(), "{spoil}");
            assert!(std::fs::symlink_metadata(&saved).is_err(), "the {spoil} index is forgotten");
            assert!(OriginIndex::read(&root).unwrap().value.origins.is_empty());
            std::fs::remove_dir_all(root).unwrap();
        }
    }

    #[tokio::test]
    async fn a_pre_cutover_catalog_is_forgotten_as_unpaired() {
        let root = std::env::temp_dir().join(format!("tend-forget-cutover-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let old_home = format!("ws://127.0.0.1:9/h/{INSTALLATION}/pipe");
        let old_machine = format!("ws://127.0.0.1:9/i/{INSTALLATION}/m/{MACHINE}/pipe");
        let mut index = OriginIndex::read(&root).unwrap();
        index.value.catalog = Some(NativeCatalog {
            home: NativeDestination { lines: vec![old_home], fingerprint: PIN.into() },
            machines: vec![NativeDestination { lines: vec![old_machine.clone()], fingerprint: "a".repeat(32) }],
        });
        index.save().unwrap();
        assert!(OriginIndex::read(&root).is_err(), "the pre-cutover catalog is not a valid current index");

        let held = Held::default();
        let result = held.open(&root, vec![old_machine], "a".repeat(32), Audience::Machine(MACHINE.into())).await;
        assert_eq!(result.unwrap_err(), "A machine opens only from the catalog its home sent.");
        assert!(std::fs::symlink_metadata(root.join("sealed-origins").join("origins-v1.json")).is_err(), "the unreadable index is forgotten");
        assert!(OriginIndex::read(&root).unwrap().value.catalog.is_none());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[tokio::test]
    async fn a_scanned_pinned_home_qr_is_one_use_and_belongs_to_its_selected_native_door() {
        let held = Held::default();
        let lines = vec![format!("wss://relay.test/r/{INSTALLATION}/pipe")];
        let (group, endpoint) = selection_identity(&lines, PIN, &Audience::Home).unwrap();
        let keeper = Arc::new(LineKeeper::new(lines, PIN.into(), Audience::Home));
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
        let home_lines = vec![format!("wss://relay.test/r/{INSTALLATION}/pipe")];
        let lines = vec![format!("wss://relay.test/r/{MACHINE}/pipe")];
        let (group, _) = selection_identity(&home_lines, PIN, &Audience::Home).unwrap();
        let endpoint = endpoint_of(&lines, PIN);
        let keeper = Arc::new(LineKeeper::new(lines, PIN.into(), Audience::Machine(MACHINE.into())));
        let door = proxy::open(keeper.clone()).await.unwrap();
        let page: tauri::Url = door.url().parse().unwrap();
        *held.0.lock().await = Some(Selection { group, endpoint, keeper, door });
        let epoch = held.begin_explicit_selection();
        assert!(held.arm_pairing_intent("ABCD-EFGH".into(), PIN.into(), epoch).await.is_err());
        assert!(held.take_pairing_intent(&page).await.is_none());
        held.close().await;
    }

    #[tokio::test]
    async fn selecting_a_machine_then_home_cannot_revive_an_unspent_qr() {
        let held = Held::default();
        let home_lines = vec![format!("wss://relay.test/r/{INSTALLATION}/pipe")];
        let machine_lines = vec![format!("wss://relay.test/r/{MACHINE}/pipe")];
        let (group, home_endpoint) = selection_identity(&home_lines, PIN, &Audience::Home).unwrap();
        let machine_endpoint = endpoint_of(&machine_lines, PIN);
        let keeper = Arc::new(LineKeeper::new(home_lines.clone(), PIN.into(), Audience::Home));
        let door = proxy::open(keeper.clone()).await.unwrap();
        let page: tauri::Url = door.url().parse().unwrap();
        *held.0.lock().await = Some(Selection { group, endpoint: home_endpoint.clone(), keeper, door });
        let epoch = held.begin_explicit_selection();
        held.arm_pairing_intent("ABCD-EFGH".into(), PIN.into(), epoch).await.unwrap();

        {
            let mut slot = held.0.lock().await;
            let current = slot.as_mut().unwrap();
            held.replace_selection_keeper(current, Arc::new(LineKeeper::new(machine_lines, PIN.into(), Audience::Machine(MACHINE.into()))), machine_endpoint).await.unwrap();
            held.replace_selection_keeper(current, Arc::new(LineKeeper::new(home_lines, PIN.into(), Audience::Home)), home_endpoint).await.unwrap();
        }
        assert_eq!(held.selection_epoch(), epoch, "replacing an endpoint does not itself record a new explicit choice");
        assert!(held.take_pairing_intent(&page).await.is_none(), "returning to the home cannot revive the prior QR");
        held.close().await;
    }

    #[tokio::test]
    async fn a_later_explicit_choice_cancels_a_pending_sealed_open() {
        let held = Held::default();
        let expected = held.selection_epoch();
        held.begin_explicit_selection();
        let root = std::env::temp_dir().join(format!("tend-stale-switch-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let result = held.open_if_epoch(
            &root,
            vec![format!("wss://relay.test/r/{INSTALLATION}/pipe")],
            PIN.into(),
            Audience::Home,
            Some(expected),
        ).await.unwrap();
        assert!(result.is_none());
        assert!(!root.exists(), "the stale choice must not even prepare an origin");
    }

    #[test]
    fn a_route_line_carries_no_installation_and_its_audience_comes_from_its_source() {
        let pin = "a".repeat(32);
        let route = "b".repeat(26);
        let line = format!("wss://relay.test/r/{route}/pipe");
        assert_eq!(line_audience(&[line.clone()], &pin, &Audience::Home), Some(format!("home.{pin}")));
        assert_eq!(line_audience(&[line.clone()], &pin, &Audience::Machine(route.clone())), Some(format!("{route}.{pin}")));
        assert_eq!(line_audience(&[line.clone()], &pin, &Audience::Machine("c".repeat(26))), None);
        assert_eq!(line_audience(&["ws://192.168.0.2:7420/pipe".into()], &pin, &Audience::Machine(route.clone())), None);
    }

    #[test]
    fn native_catalog_accepts_only_home_and_its_pinned_machine_routes() {
        let home = NativeDestination { lines: vec![format!("wss://relay.test/r/{INSTALLATION}/pipe")], fingerprint: PIN.into() };
        let machine = NativeDestination { lines: vec![format!("wss://relay.test/r/{MACHINE}/pipe")], fingerprint: PIN.into() };
        assert!(catalog_valid(&NativeCatalog { home: home.clone(), machines: vec![machine.clone()] }));
        assert!(catalog_valid(&NativeCatalog { home: home.clone(), machines: vec![] }));
        assert!(!catalog_valid(&NativeCatalog { home: NativeDestination { lines: vec![format!("wss://relay.test/r/{MACHINE}/pipe"), format!("wss://relay.test/r/{INSTALLATION}/pipe")], ..home.clone() }, machines: vec![] }), "a home names one route");
        assert!(!catalog_valid(&NativeCatalog { home: home.clone(), machines: vec![NativeDestination { lines: vec![format!("wss://relay.test/r/{INSTALLATION}/pipe")], ..machine.clone() }] }), "a machine cannot borrow the home's route");
        assert!(!catalog_valid(&NativeCatalog { home: home.clone(), machines: vec![NativeDestination { lines: vec![format!("wss://other.test/r/{MACHINE}/pipe")], ..machine.clone() }] }), "a machine shares the home's relay origin");
        assert!(!catalog_valid(&NativeCatalog { home: home.clone(), machines: vec![machine.clone(), machine] }), "a machine is named once");
        let duplicate_route = NativeDestination { lines: vec![format!("wss://relay.test/r/{MACHINE}/pipe")], fingerprint: "a".repeat(32) };
        assert!(!catalog_valid(&NativeCatalog { home: home.clone(), machines: vec![duplicate_route, NativeDestination { lines: vec![format!("wss://relay.test/r/{MACHINE}/pipe")], fingerprint: "b".repeat(32) }] }));
        let catalog = NativeCatalog { home: home.clone(), machines: vec![] };
        assert_eq!(catalog_group(&catalog), Some(selection_identity(&home.lines, &home.fingerprint, &Audience::Home).unwrap().0));
        assert_ne!(catalog_group(&catalog), Some(selection_identity(&[format!("wss://relay.test/r/{MACHINE}/pipe")], PIN, &Audience::Home).unwrap().0));
        let group = selection_identity(&home.lines, &home.fingerprint, &Audience::Home).unwrap().0;
        let audience = format!("home.{}", home.fingerprint);
        let page = tauri::Url::parse("http://127.0.0.1:9137/").unwrap();
        assert!(catalog_from_selected_home(&catalog, &group, Some(&audience), &page, &page));
        assert!(!catalog_from_selected_home(&catalog, &group, Some(&audience), &tauri::Url::parse("http://127.0.0.1:9138/").unwrap(), &page));
        assert!(!catalog_from_selected_home(&catalog, &group, Some(&format!("home.{}", "d".repeat(32))), &page, &page));
        assert!(!catalog_from_selected_home(&catalog, &group, Some(&format!("{MACHINE}.{}", home.fingerprint)), &page, &page));
        let both = vec!["ws://192.168.0.2:7420/pipe".to_string(), home.lines[0].clone()];
        assert!(catalog_from_selected_home(&catalog, &selection_identity(&both, &home.fingerprint, &Audience::Home).unwrap().0, LineKeeper::new(both, home.fingerprint.clone(), Audience::Home).audience(), &page, &page), "the pinned home may be reached by LAN and relay lines together");
    }

    #[test]
    fn home_and_machine_share_only_their_derived_installation_origin() {
        let home = vec![format!("wss://relay.test/r/{INSTALLATION}/pipe")];
        let machine = vec![format!("wss://relay.test/r/{MACHINE}/pipe")];
        let other_home = vec![format!("wss://relay.test/r/{MACHINE}/pipe")];
        let catalog = NativeCatalog {
            home: NativeDestination { lines: home.clone(), fingerprint: PIN.into() },
            machines: vec![NativeDestination { lines: machine.clone(), fingerprint: PIN.into() }],
        };
        assert!(catalog_valid(&catalog));
        assert_eq!(catalog_group(&catalog), Some(selection_identity(&home, PIN, &Audience::Home).unwrap().0), "a machine lives on the home's derived origin");
        assert!(selection_identity(&machine, PIN, &Audience::Machine(MACHINE.into())).is_err(), "a machine line has no native identity of its own");
        assert_ne!(selection_identity(&home, PIN, &Audience::Home).unwrap().0, selection_identity(&other_home, PIN, &Audience::Home).unwrap().0);
        assert_ne!(selection_identity(&["ws://127.0.0.1:7420/pipe".into()], PIN, &Audience::Home).unwrap().0, selection_identity(&home, PIN, &Audience::Home).unwrap().0);
        assert!(selection_identity(&[home[0].clone(), other_home[0].clone()], PIN, &Audience::Home).is_err());
        for url in [format!("wss://relay.test/r/{INSTALLATION}/pipe?x=1"), "wss://user:password@relay.test/pipe".into(), "wss://relay.test/i/short/m/short/pipe".into()] {
            assert!(selection_identity(&[url], PIN, &Audience::Home).is_err());
        }
    }

    #[test]
    fn an_audience_is_the_home_or_one_machine_route() {
        assert_eq!(Audience::parse("home"), Some(Audience::Home));
        assert_eq!(Audience::parse(MACHINE), Some(Audience::Machine(MACHINE.into())));
        assert_eq!(Audience::parse("HOME"), None);
        assert_eq!(Audience::parse("short"), None);
        assert_eq!(Audience::Machine(MACHINE.into()).route(), MACHINE);
    }

    #[test]
    fn only_a_home_that_expects_another_seal_answers_seal_refused() {
        let refused = OpenRefusal::of_line(&line::LineError::Closed { code: 4403, reason: "the phone expects another home".into() });
        assert_eq!(serde_json::to_value(&refused).unwrap(), serde_json::json!({ "code": "seal-refused", "message": "The sealed line closed (4403 the phone expects another home)." }));
        for other in [
            line::LineError::Closed { code: 4403, reason: "another home".into() },
            line::LineError::Closed { code: 4400, reason: "the phone expects another home".into() },
            line::LineError::Aborted,
        ] {
            assert_eq!(OpenRefusal::of_line(&other).code, OpenRefusalCode::Failed);
        }
        assert_eq!(serde_json::to_value(OpenRefusal::from("no".to_string())).unwrap(), serde_json::json!({ "code": "failed", "message": "no" }));
    }

    #[test]
    fn the_audience_is_the_route_the_lines_serve_and_their_pinned_seal() {
        let home = format!("wss://relay.test/r/{INSTALLATION}/pipe");
        let lan = "ws://192.168.0.2:7420/pipe".to_string();
        let machine = format!("wss://relay.test/r/{MACHINE}/pipe");
        let other = format!("wss://relay.test/r/{INSTALLATION}/pipe");
        assert_eq!(line_audience(&[home.clone()], PIN, &Audience::Home), Some(format!("home.{PIN}")));
        assert_eq!(line_audience(&[lan.clone()], PIN, &Audience::Home), Some(format!("home.{PIN}")));
        assert_eq!(line_audience(&[lan.clone(), home.clone()], PIN, &Audience::Home), Some(format!("home.{PIN}")));
        assert_eq!(line_audience(&[machine.clone()], PIN, &Audience::Machine(MACHINE.into())), Some(format!("{MACHINE}.{PIN}")));
        assert_eq!(line_audience(&[other.clone()], PIN, &Audience::Machine(INSTALLATION.into())), Some(format!("{INSTALLATION}.{PIN}")));
        assert_eq!(line_audience(&[home.clone(), machine.clone()], PIN, &Audience::Home), None);
        assert_eq!(line_audience(&[], PIN, &Audience::Home), None);
        assert_eq!(line_audience(&["wss://relay.test/elsewhere/pipe".into()], PIN, &Audience::Home), None);
        assert_eq!(line_audience(&[machine.clone()], "NOTAPIN", &Audience::Machine(MACHINE.into())), None);
        assert_eq!(line_audience(&[lan], PIN, &Audience::Machine(MACHINE.into())), None, "a LAN pipe names no machine route");
        assert_eq!(LineKeeper::new(vec![machine.clone()], PIN.into(), Audience::Machine(MACHINE.into())).audience(), Some(format!("{MACHINE}.{PIN}").as_str()));
        assert!(LineKeeper::new(vec![home.clone()], PIN.into(), Audience::Home).serves_home());
        assert!(!LineKeeper::new(vec![machine.clone()], PIN.into(), Audience::Machine(MACHINE.into())).serves_home());
        assert!(!LineKeeper::new(vec![home, machine], PIN.into(), Audience::Home).serves_home());
    }

    #[tokio::test]
    async fn a_machine_outside_the_saved_catalog_does_not_open() {
        let root = std::env::temp_dir().join(format!("tend-machine-catalog-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng)));
        let home_lines = vec![format!("ws://127.0.0.1:9/r/{INSTALLATION}/pipe")];
        let machine_lines = vec![format!("ws://127.0.0.1:9/r/{MACHINE}/pipe")];
        let held = Held::default();
        let error = held.open(&root, machine_lines.clone(), PIN.into(), Audience::Machine(MACHINE.into())).await.unwrap_err();
        assert_eq!(error, "A machine opens only from the catalog its home sent.");

        let (group, endpoint) = selection_identity(&home_lines, PIN, &Audience::Home).unwrap();
        let keeper = Arc::new(LineKeeper::new(home_lines.clone(), PIN.into(), Audience::Home));
        let door = proxy::open(keeper.clone()).await.unwrap();
        let page: tauri::Url = door.url().parse().unwrap();
        let mut index = OriginIndex::read(&root).unwrap();
        index.value.origins.push(Origin { group: group.clone(), port: door.address.port() });
        index.save().unwrap();
        *held.0.lock().await = Some(Selection { group, endpoint, keeper, door });

        let catalog = NativeCatalog {
            home: NativeDestination { lines: home_lines, fingerprint: PIN.into() },
            machines: vec![NativeDestination { lines: machine_lines.clone(), fingerprint: PIN.into() }],
        };
        assert!(catalog_valid(&catalog));
        held.sync_catalog(&root, &page, catalog).await.unwrap();
        let opened = held.open(&root, machine_lines, PIN.into(), Audience::Machine(MACHINE.into())).await.unwrap();
        assert!(opened.starts_with("http://127.0.0.1:"));
        held.close().await;
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn only_the_native_observed_bundled_launcher_may_switch_credential_origins() {
        for url in ["tauri://localhost", "tauri://localhost/", "tauri://localhost/index.html?scan=1", "http://tauri.localhost/index.html?connect=1", "https://tauri.localhost/"] {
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
            std::fs::remove_file(orphan).unwrap();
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
        let home = NativeDestination { lines: vec![format!("wss://relay.test/r/{INSTALLATION}/pipe")], fingerprint: PIN.into() };
        let home_group = selection_identity(&home.lines, PIN, &Audience::Home).unwrap().0;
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
