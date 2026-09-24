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
#[derive(Default)]
pub struct Held(tokio::sync::Mutex<Option<Selection>>);

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Origin { group: String, port: u16 }
#[derive(serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Origins { version: u8, origins: Vec<Origin> }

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
            if decoded.version != 1 || decoded.origins.len() > 256 || decoded.origins.iter().any(|origin| origin.port < 1024 || origin.group.is_empty() || origin.group.len() > 4096 || !groups.insert(&origin.group) || !ports.insert(origin.port)) { return Err(origin_error()); }
            decoded
        } else { Origins { version: 1, origins: Vec::new() } };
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
    /// The path is supplied by AppHandle in production, never by the WebView.
    pub async fn open(&self, root: &Path, lines: Vec<String>, fingerprint: String) -> Result<String, String> {
        let (group, endpoint) = selection_identity(&lines, &fingerprint)?;
        let mut slot = self.0.lock().await;
        let mut index = OriginIndex::read(root)?;
        if let Some(current) = slot.as_ref() {
            if !index.value.origins.iter().any(|origin| origin.group == current.group && origin.port == current.door.address.port()) { return Err(origin_error()); }
            if current.group == group && current.endpoint == endpoint {
                current.keeper.line().await.map_err(|error| error.to_string())?;
                return Ok(current.door.url());
            }
        }
        let keeper = Arc::new(line::LineKeeper::new(lines, fingerprint));
        keeper.line().await.map_err(|error| error.to_string())?;
        let result = async {
            if let Some(current) = slot.as_mut() {
                if current.group == group {
                    if !index.value.origins.iter().any(|origin| origin.group == group && origin.port == current.door.address.port()) { return Err(origin_error()); }
                    current.door.replace_keeper(keeper.clone()).await.map_err(|error| error.to_string())?;
                    current.keeper = keeper.clone(); current.endpoint = endpoint;
                    return Ok(current.door.url());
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
            if port.is_none() {
                index.value.origins.push(Origin { group: group.clone(), port: listener.local_addr().map_err(|error| error.to_string())?.port() });
                index.save()?;
            }
            if let Some(previous) = slot.take() {
                let drained = previous.door.close_joined().await;
                let sealed = previous.keeper.close_checked().await;
                drained?; sealed?;
            }
            let door = proxy::open_listener(keeper.clone(), listener).await.map_err(|error| error.to_string())?;
            let url = door.url();
            *slot = Some(Selection { group, endpoint, keeper: keeper.clone(), door });
            Ok(url)
        }.await;
        if result.is_err() { keeper.close().await; }
        result
    }

    pub async fn close(&self) {
        let mut slot = self.0.lock().await;
        if let Some(previous) = slot.take() {
            if let Err(error) = previous.door.close_joined().await { eprintln!("[tend connection] {error}"); }
            previous.keeper.close().await;
        }
    }
}

#[tauri::command]
pub(crate) async fn open_line(app: tauri::AppHandle, window: tauri::WebviewWindow, held: State<'_, Held>, lines: Vec<String>, fingerprint: String) -> Result<String, String> {
    if !trusted_launcher(window.label(), &window.url().map_err(|error| error.to_string())?) { return Err("Only the bundled Tend launcher may select a secure connection.".into()); }
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    held.open(&root, lines, fingerprint).await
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
}
