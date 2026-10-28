
use super::update_checks::{Planned, UPDATE_CHECK_SOCKET, next_planned, start_checks};
use super::update_hold::{DaemonUpdatePermit, HOLD_KEEPALIVE, hold_when_idle};
use super::update_stager::{MIB, Stager, layout_of, system_stage_io};
use super::daemon_identity::is_build_identity;
use super::updater::{ARTIFACT_CAP, Asked, Backend, Build, Checked, Download, Hold, Holding, InstallFailure, Installing, NextCheck, Phase, Preparing, Progress, Snapshot, StageFailure, Updater, Waited, Work, is_below_floor, is_newer_build};
use super::{NativeState, wire_vocabulary};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};

pub const UPDATE_STATE_EVENT: &str = "tend://update-state";
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(15 * 60);
const DOWNLOAD_IDLE: Duration = Duration::from_secs(30);
const PROGRESS_EVERY: Duration = Duration::from_millis(200);
const PROGRESS_BYTES: u64 = 1024 * 1024;

pub struct UpdatesState<R: Runtime = tauri::Wry> {
    pub owner: Arc<Updater<PluginBackend<R>>>,
}

pub struct PluginBackend<R: Runtime = tauri::Wry> {
    app: AppHandle<R>,
    running_build_id: String,
    stager: Result<Arc<Stager>, String>,
}

pub fn build_of(notes: &str) -> Option<Build> {
    let mut words = notes.split_whitespace();
    let id = words.next().filter(|id| is_build_identity(id))?;
    let untested = match words.next() {
        None => false,
        Some("untested") => true,
        Some(_) => return None,
    };
    words.next().is_none().then(|| Build { id: id.to_owned(), untested })
}

fn offered(running: &str, current: &semver::Version, version: &semver::Version, notes: Option<&str>, floor: &str) -> bool {
    version > current
        && notes.and_then(build_of).is_some_and(|build| {
            build.id.split('+').next() == Some(version.to_string().as_str())
                && is_newer_build(running, &build.id)
                && !is_below_floor(&build.id, floor)
        })
}

fn words(error: tauri_plugin_updater::Error) -> String {
    match error {
        tauri_plugin_updater::Error::ReleaseNotFound => {
            "The update channel did not answer with a release. Try again later.".into()
        }
        tauri_plugin_updater::Error::Network(detail) => format!("The update channel could not be reached: {detail}"),
        tauri_plugin_updater::Error::Reqwest(detail) => format!("The update channel could not be reached: {detail}"),
        tauri_plugin_updater::Error::TargetNotFound(target) => {
            format!("The release has no download for this build ({target}).")
        }
        tauri_plugin_updater::Error::TargetsNotFound(targets) => {
            format!("The release has no download for this build ({}).", targets.join(", "))
        }
        tauri_plugin_updater::Error::Minisign(_) => {
            "The download failed its signature check and was discarded.".into()
        }
        other => other.to_string(),
    }
}

fn blocking<T: Send + 'static>(stopped: &'static str, work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Work<T> {
    Box::pin(async move {
        tauri::async_runtime::spawn_blocking(work)
            .await
            .map_err(|error| format!("{stopped}: {error}"))?
    })
}

impl<R: Runtime> Backend for PluginBackend<R> {
    type Artifact = Update;
    type InstallPermit = DaemonUpdatePermit;

    fn check(&self) -> Work<Option<Checked<Update>>> {
        let app = self.app.clone();
        let executable = self.stager.as_ref().map(|stager| stager.layout.executable.clone()).map_err(String::clone);
        let running = self.running_build_id.clone();
        let floor = wire_vocabulary::tend_cutover_floor();
        Box::pin(async move {
            let updater = app
                .updater_builder()
                .timeout(CHECK_TIMEOUT)
                .version_comparator(move |current, release| offered(&running, &current, &release.version, release.notes.as_deref(), floor))
                .executable_path(executable?)
                .build()
                .map_err(words)?;
            match updater.check().await {
                Ok(Some(update)) => {
                    let build = update
                        .body
                        .as_deref()
                        .and_then(build_of)
                        .ok_or_else(|| "The update channel named no build.".to_string())?;
                    Ok(Some(Checked {
                        version: update.version.clone(),
                        notes: update.body.clone().filter(|notes| !notes.trim().is_empty()),
                        build,
                        artifact: update,
                    }))
                }
                Ok(None) => Ok(None),
                Err(error) => Err(words(error)),
            }
        })
    }

    fn download(&self, artifact: Arc<Update>, build: Build, progress: Progress) -> Work<Download> {
        let stager = self.stager.clone();
        Box::pin(async move {
            let stager = stager?;
            let mut update = (*artifact).clone();
            update.timeout = Some(DOWNLOAD_TIMEOUT);
            let downloaded = Arc::new(AtomicU64::new(0));
            let last_progress = Arc::new(Mutex::new(Instant::now()));
            let counted = downloaded.clone();
            let ticked = last_progress.clone();
            let mut announced = (Instant::now(), 0u64);
            let receive = update.download(
                move |chunk, total| {
                    let so_far = counted.fetch_add(chunk as u64, Ordering::SeqCst) + chunk as u64;
                    if let Ok(mut at) = ticked.lock() {
                        *at = Instant::now();
                    }
                    let due = announced.0.elapsed() >= PROGRESS_EVERY || so_far - announced.1 >= PROGRESS_BYTES;
                    if due || total.is_some_and(|total| so_far >= total) {
                        announced = (Instant::now(), so_far);
                        progress(so_far, total);
                    }
                },
                || {},
            );
            let watchdog = async {
                loop {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    if downloaded.load(Ordering::SeqCst) > ARTIFACT_CAP {
                        return format!("The download passed {} MiB and was stopped.", ARTIFACT_CAP / MIB);
                    }
                    let idle = last_progress.lock().map(|at| at.elapsed()).unwrap_or(Duration::ZERO);
                    if idle > DOWNLOAD_IDLE {
                        return "The download stalled and was stopped. Try again.".into();
                    }
                }
            };
            let bytes = tokio::select! {
                received = receive => received.map_err(words)?,
                stopped = watchdog => return Err(stopped),
            };
            if bytes.len() as u64 > ARTIFACT_CAP {
                return Err(format!("The download passed {} MiB and was stopped.", ARTIFACT_CAP / MIB));
            }
            let version = update.version.clone();
            blocking("The download could not be kept", move || stager.write_download(&build, &version, &bytes)).await
        })
    }

    fn stage(&self, build: Build, download: Download) -> Preparing {
        let stager = self.stager.clone();
        Box::pin(async move {
            tauri::async_runtime::spawn_blocking(move || stager.map_err(StageFailure::Refused)?.stage(&build, &download))
                .await
                .map_err(|error| StageFailure::Refused(format!("The preparation stopped: {error}")))?
        })
    }

    fn prepare_install(&self, hold: Hold, waited: Waited) -> Holding<DaemonUpdatePermit> {
        hold_when_idle(self.app.state::<NativeState>().socket_path.clone(), hold, HOLD_KEEPALIVE, waited)
    }

    fn install(&self, artifact: Arc<Update>, build: Build, download: Download, permit: DaemonUpdatePermit) -> Installing<DaemonUpdatePermit> {
        let stager = self.stager.clone();
        Box::pin(async move {
            tauri::async_runtime::spawn_blocking(move || {
                let stager = stager.map_err(InstallFailure::Untouched)?;
                stager.install(&build, &download, |bytes| artifact.install(bytes).map_err(words))?;
                Ok(permit)
            })
            .await
            .map_err(|error| InstallFailure::Incomplete(format!("The installer task stopped: {error}")))?
        })
    }

    fn commit_install(&self, permit: &DaemonUpdatePermit) -> Work<()> {
        blocking("The update handoff stopped", permit.commit())
    }
}

pub fn unavailable_reason(config: &tauri::Config, executable: &std::path::Path) -> Option<String> {
    let updater = config.plugins.0.get("updater");
    let pubkey = updater.and_then(|plugin| plugin.get("pubkey")).and_then(|value| value.as_str()).unwrap_or("");
    let endpoints = updater.and_then(|plugin| plugin.get("endpoints")).and_then(|value| value.as_array()).map(Vec::len).unwrap_or(0);
    if pubkey.trim().is_empty() || endpoints == 0 {
        return Some("This build has no update channel.".into());
    }
    if cfg!(target_os = "macos") && executable.components().any(|part| part.as_os_str() == "AppTranslocation") {
        return Some("Move Tend to the Applications folder first, then check for updates.".into());
    }
    None
}


pub fn install_updates(app: &AppHandle) {
    let socket_path = app.state::<NativeState>().socket_path.clone();
    let stager = layout_of(&socket_path, std::env::current_exe()).map(|layout| Stager::new(layout, system_stage_io(socket_path)));
    let poke_socket = stager.as_ref().map(|stager| stager.layout.state.join(UPDATE_CHECK_SOCKET)).ok();
    let planned = Planned::default();
    let owner = install_updates_on(app, stager, wire_vocabulary::tend_build_id().to_owned(), next_planned(planned.clone()));
    if let Some(poke_socket) = poke_socket.filter(|_| owner.read().is_ok_and(|snapshot| snapshot.phase != Phase::Unavailable)) {
        start_checks(owner, poke_socket, planned);
    }
}

fn install_updates_on<R: Runtime>(app: &AppHandle<R>, stager: Result<Stager, String>, running_build_id: String, next_check: NextCheck) -> Arc<Updater<PluginBackend<R>>> {
    let (stager, unavailable) = match stager {
        Ok(stager) => {
            let unavailable = unavailable_reason(app.config(), &stager.layout.executable);
            (Ok(Arc::new(stager)), unavailable)
        }
        Err(sentence) => (Err(sentence.clone()), Some(sentence)),
    };
    let announcer = app.clone();
    let restarter = app.clone();
    let current = app.package_info().version.to_string();
    let kept = stager.as_ref().ok().and_then(|stager| stager.kept(&current, wire_vocabulary::tend_cutover_floor()));
    let owner = Updater::new(
        current,
        kept,
        Arc::new(PluginBackend { app: app.clone(), running_build_id, stager }),
        unavailable,
        Arc::new(move |snapshot: Snapshot| {
            if let Err(error) = announcer.emit(UPDATE_STATE_EVENT, snapshot) {
                eprintln!("[tend shell] the update state could not be announced: {error}");
            }
        }),
        Arc::new(move || restarter.request_restart()),
        next_check,
    );
    app.manage(UpdatesState { owner: owner.clone() });
    owner
}

fn owner(app: &AppHandle) -> Arc<Updater<PluginBackend>> {
    app.state::<UpdatesState>().owner.clone()
}

#[tauri::command]
pub fn native_update_state(app: AppHandle) -> Result<Snapshot, String> {
    owner(&app).read()
}

#[tauri::command]
pub async fn native_update_check(app: AppHandle) -> Result<Snapshot, String> {
    owner(&app).check(Asked::Person).await
}

#[tauri::command]
pub fn native_update_download() -> Result<Snapshot, String> {
    Err("Tend downloads and prepares updates on its own. Check again to retry.".into())
}

#[tauri::command]
pub async fn native_update_install(app: AppHandle, token: String) -> Result<Snapshot, String> {
    owner(&app).install(&token).await
}

#[tauri::command]
pub async fn native_update_cancel(app: AppHandle) -> Result<Snapshot, String> {
    owner(&app).cancel().await
}

#[tauri::command]
pub async fn native_update_switch_now(app: AppHandle) -> Result<Snapshot, String> {
    owner(&app).switch_now().await
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::update_stager::fixture::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::path::Path;
    use std::sync::atomic::AtomicUsize;

    #[test]
    fn the_channel_offers_only_a_build_newer_than_the_running_one() {
        let version = |text: &str| semver::Version::parse(text).unwrap();
        let current = version("0.0.1-alpha.89");
        let next = version("0.0.1-alpha.90");
        let floor = "0.0.1-alpha.0";
        assert!(offered(RUNNING_ID, &current, &next, Some(STAGED_ID), floor));
        assert!(offered(RUNNING_ID, &current, &next, Some("0.0.1-alpha.90+cccccccccccc untested"), floor));
        assert_eq!(build_of("0.0.1-alpha.90+cccccccccccc untested"), Some(Build { id: STAGED_ID.into(), untested: true }));
        assert!(!offered(RUNNING_ID, &current, &next, None, floor));
        assert!(!offered(RUNNING_ID, &current, &next, Some("What changed"), floor));
        assert!(!offered(RUNNING_ID, &current, &next, Some("0.0.1-alpha.91+cccccccccccc"), floor));
        assert!(!offered(RUNNING_ID, &current, &next, Some("0.0.1-alpha.90+cccccccccccc tested"), floor));
        assert!(!offered("0.0.1-alpha.90+aaaaaaaaaaaa", &current, &next, Some(STAGED_ID), floor));
        assert!(!offered(RUNNING_ID, &next, &next, Some(STAGED_ID), floor));
    }

    #[test]
    fn the_channel_never_offers_a_build_below_the_cutover_floor() {
        let version = |text: &str| semver::Version::parse(text).unwrap();
        let current = version("0.0.1-alpha.89");
        let next = version("0.0.1-alpha.90");
        assert!(!offered(RUNNING_ID, &current, &next, Some(STAGED_ID), "0.0.1-alpha.91"));
        assert!(offered(RUNNING_ID, &current, &next, Some(STAGED_ID), "0.0.1-alpha.90"));
        assert!(offered(RUNNING_ID, &current, &next, Some(STAGED_ID), "0.0.1-alpha.0"));
    }

    enum Artifact {
        Signed,
        Tampered,
        Truncated,
        Stalled,
    }

    struct Channel {
        base: String,
        requests: Arc<AtomicUsize>,
        closed_early: Arc<AtomicUsize>,
    }

    fn base64(text: &str) -> String {
        use base64::Engine;
        base64::engine::general_purpose::STANDARD.encode(text)
    }

    fn signed(bytes: &[u8]) -> (String, String) {
        let pair = minisign::KeyPair::generate_unencrypted_keypair().unwrap();
        let signature = minisign::sign(Some(&pair.pk), &pair.sk, std::io::Cursor::new(bytes), Some("trusted"), Some("untrusted")).unwrap();
        (base64(&pair.pk.to_box().unwrap().to_string()), base64(&signature.into_string()))
    }

    fn answer(stream: &mut std::net::TcpStream, kind: &str, declared: usize, body: &[u8]) {
        let head = format!("HTTP/1.1 200 OK\r\nContent-Type: {kind}\r\nContent-Length: {declared}\r\nConnection: close\r\n\r\n");
        if stream.write_all(head.as_bytes()).and_then(|()| stream.write_all(body)).is_err() {
            eprintln!("the fixture's client went away mid-answer");
        }
    }

    fn serve(version: &str, artifact_bytes: Vec<u8>, signature: String, artifact: Artifact) -> Channel {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let requests = Arc::new(AtomicUsize::new(0));
        let closed_early = Arc::new(AtomicUsize::new(0));
        let key = format!("{}-{}", if cfg!(target_os = "macos") { "darwin" } else { "linux" }, std::env::consts::ARCH);
        let manifest = serde_json::json!({
            "version": version,
            "notes": format!("{version}+abcdefabcdef"),
            "pub_date": "2026-09-16T00:00:00Z",
            "platforms": { key: { "url": format!("{base}/artifact"), "signature": signature } },
        }).to_string();
        let counted = requests.clone();
        let early = closed_early.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { break };
                let mut head = [0u8; 2048];
                let read = stream.read(&mut head).unwrap_or(0);
                let request = String::from_utf8_lossy(&head[..read]).to_string();
                counted.fetch_add(1, Ordering::SeqCst);
                if request.starts_with("GET /latest.json") {
                    answer(&mut stream, "application/json", manifest.len(), manifest.as_bytes());
                    continue;
                }
                let body: Vec<u8> = match artifact {
                    Artifact::Signed => artifact_bytes.clone(),
                    Artifact::Tampered => artifact_bytes.iter().map(|byte| byte ^ 0xff).collect(),
                    Artifact::Truncated | Artifact::Stalled => artifact_bytes[..artifact_bytes.len() / 2].to_vec(),
                };
                answer(&mut stream, "application/octet-stream", artifact_bytes.len(), &body);
                if matches!(artifact, Artifact::Stalled) {
                    let mut probe = [0u8; 1];
                    stream.set_read_timeout(Some(Duration::from_secs(60))).unwrap();
                    if !matches!(stream.read(&mut probe), Err(error) if error.kind() == std::io::ErrorKind::WouldBlock || error.kind() == std::io::ErrorKind::TimedOut) {
                        early.fetch_add(1, Ordering::SeqCst);
                    }
                }
            }
        });
        Channel { base, requests, closed_early }
    }

    fn app(channel: &Channel, pubkey: &str, current: &str) -> tauri::App<tauri::test::MockRuntime> {
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().version = Some(current.into());
        context.package_info_mut().version = semver::Version::parse(current).unwrap();
        context.config_mut().plugins.0.insert("updater".into(), serde_json::json!({ "pubkey": pubkey, "endpoints": [format!("{}/latest.json", channel.base)] }));
        tauri::test::mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context)
            .unwrap()
    }

    async fn settle(owner: &Updater<PluginBackend<tauri::test::MockRuntime>>, phases: &[Phase]) -> Snapshot {
        tokio::time::timeout(Duration::from_secs(60), async {
            loop {
                let state = owner.read().unwrap();
                if phases.contains(&state.phase) {
                    return state;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap()
    }

    fn owner_of(app: &tauri::App<tauri::test::MockRuntime>, world: &World) -> Arc<Updater<PluginBackend<tauri::test::MockRuntime>>> {
        Updater::new(
            app.package_info().version.to_string(),
            None,
            Arc::new(PluginBackend {
                app: app.handle().clone(),
                running_build_id: app.package_info().version.to_string(),
                stager: Ok(Arc::new(world.stager())),
            }),
            None,
            Arc::new(|_| {}),
            Arc::new(|| {}),
            Arc::new(|| None),
        )
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_newer_signed_release_is_checked_downloaded_to_disk_and_staged() {
        let bytes = application_tarball();
        let (pubkey, signature) = signed(&bytes);
        let channel = serve("1.0.1", bytes.clone(), signature, Artifact::Signed);
        let app = app(&channel, &pubkey, "1.0.0");
        let world = World::new();
        *world.staged_id.lock().unwrap() = "1.0.1+abcdefabcdef".into();
        let owner = owner_of(&app, &world);
        owner.check(Asked::Person).await.unwrap();
        let staged = settle(&owner, &[Phase::Staged, Phase::Ready, Phase::Failed, Phase::Idle]).await;
        assert_eq!(staged.phase, Phase::Staged, "{staged:?}");
        assert_eq!(staged.version.as_deref(), Some("1.0.1"));
        assert_eq!(staged.notes.as_deref(), Some("1.0.1+abcdefabcdef"));
        assert_eq!(staged.downloaded, Some(bytes.len() as u64));
        assert_eq!(std::fs::read(world.staged("1.0.1+abcdefabcdef").join("Tend-1.0.1.app.tar.gz")).unwrap(), bytes);
        assert!(world.staged("1.0.1+abcdefabcdef").join("Tend.app/Contents/MacOS/tend-daemon").is_file());
        assert_eq!(channel.requests.load(Ordering::SeqCst), 2);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_equal_or_older_release_leaves_the_build_current() {
        let (pubkey, signature) = signed(b"unused");
        for version in ["1.0.0", "0.9.9", "1.0.0-alpha.9"] {
            let channel = serve(version, b"unused".to_vec(), signature.clone(), Artifact::Signed);
            let app = app(&channel, &pubkey, "1.0.0");
            let world = World::new();
            let owner = owner_of(&app, &world);
            owner.check(Asked::Person).await.unwrap();
            let idle = settle(&owner, &[Phase::Idle, Phase::Failed]).await;
            assert_eq!(idle.phase, Phase::Idle, "{version}: {idle:?}");
            assert!(idle.message.unwrap().contains("No newer version"));
            assert_eq!(channel.requests.load(Ordering::SeqCst), 1);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_tampered_or_truncated_download_is_discarded_and_the_app_stays_usable() {
        let bytes: Vec<u8> = (0..100_000u32).map(|n| (n * 7) as u8).collect();
        let (pubkey, signature) = signed(&bytes);
        for (artifact, expected) in [(Artifact::Tampered, "signature"), (Artifact::Truncated, "reached")] {
            let channel = serve("2.0.0", bytes.clone(), signature.clone(), artifact);
            let app = app(&channel, &pubkey, "1.0.0");
            let world = World::new();
            let owner = owner_of(&app, &world);
            owner.check(Asked::Person).await.unwrap();
            let failed = settle(&owner, &[Phase::Staged, Phase::Ready, Phase::Failed]).await;
            assert_eq!(failed.phase, Phase::Failed, "{failed:?}");
            assert!(failed.message.as_deref().unwrap().contains(expected), "{failed:?}");
            assert!(failed.token.is_none());
            assert!(!world.layout.state.join("installs/staged").exists());
            owner.check(Asked::Person).await.unwrap();
            assert_eq!(settle(&owner, &[Phase::Failed]).await.phase, Phase::Failed);
            assert_eq!(channel.requests.load(Ordering::SeqCst), 4);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn canceling_a_stalled_download_closes_the_connection_and_returns_to_idle() {
        let bytes: Vec<u8> = vec![7; 4 * 1024 * 1024];
        let (pubkey, signature) = signed(&bytes);
        let channel = serve("2.0.0", bytes, signature, Artifact::Stalled);
        let app = app(&channel, &pubkey, "1.0.0");
        let world = World::new();
        let owner = owner_of(&app, &world);
        owner.check(Asked::Person).await.unwrap();
        let downloading = settle(&owner, &[Phase::Downloading]).await;
        assert!(downloading.downloaded.is_some());
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(channel.closed_early.load(Ordering::SeqCst), 0, "the stalled download holds its socket until cancel");
        let idle = owner.cancel().await.unwrap();
        assert_eq!(idle.phase, Phase::Idle);
        tokio::time::timeout(Duration::from_secs(10), async {
            while channel.closed_early.load(Ordering::SeqCst) == 0 {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .expect("the server saw the download's socket close");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_wrong_release_key_fails_every_download_before_install() {
        let bytes = b"artifact".to_vec();
        let (_, signature) = signed(&bytes);
        let (other_key, _) = signed(b"other");
        let channel = serve("2.0.0", bytes, signature, Artifact::Signed);
        let app = app(&channel, &other_key, "1.0.0");
        let world = World::new();
        let owner = owner_of(&app, &world);
        owner.check(Asked::Person).await.unwrap();
        let failed = settle(&owner, &[Phase::Staged, Phase::Ready, Phase::Failed]).await;
        assert_eq!(failed.phase, Phase::Failed);
        assert!(owner.install("update-1").await.is_err());
    }

    fn config(updater: serde_json::Value) -> tauri::Config {
        let mut config = tauri::test::mock_context::<tauri::Wry, _>(tauri::test::noop_assets()).config().clone();
        config.plugins.0.insert("updater".into(), updater);
        config
    }

    #[test]
    fn a_build_without_a_key_or_a_channel_is_unavailable_not_current() {
        let installed = Path::new("/Applications/Tend.app/Contents/MacOS/Tend");
        let unconfigured = tauri::test::mock_context::<tauri::Wry, _>(tauri::test::noop_assets()).config().clone();
        assert!(unavailable_reason(&unconfigured, installed).unwrap().contains("no update channel"));
        assert!(unavailable_reason(&config(serde_json::json!({ "pubkey": "", "endpoints": ["https://example.test/latest.json"] })), installed).is_some());
        assert!(unavailable_reason(&config(serde_json::json!({ "pubkey": "RWT", "endpoints": [] })), installed).is_some());
        assert!(unavailable_reason(&config(serde_json::json!({ "pubkey": "RWT", "endpoints": ["https://example.test/latest.json"] })), installed).is_none());
    }

    #[test]
    fn the_committed_updater_block_starts_the_shell_as_unavailable() {
        let committed: serde_json::Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        let block = committed["plugins"]["updater"].clone();
        assert!(block.is_object(), "tauri.conf.json must carry plugins.updater");
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().plugins.0.insert("updater".into(), block);
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context)
            .expect("the shell starts with the committed updater block");
        let world = World::new();
        install_updates_on(app.handle(), Ok(world.stager()), RUNNING_ID.into(), Arc::new(|| None));
        let owner = app.state::<UpdatesState<tauri::test::MockRuntime>>().owner.clone();
        let state = owner.read().unwrap();
        assert_eq!(state.phase, Phase::Unavailable);
        assert!(state.message.unwrap().contains("no update channel"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_translocated_app_is_told_to_move_to_applications() {
        let translocated = Path::new("/private/var/folders/xx/T/AppTranslocation/1234/d/Tend.app/Contents/MacOS/Tend");
        let ready = config(serde_json::json!({ "pubkey": "RWT", "endpoints": ["https://example.test/latest.json"] }));
        assert!(unavailable_reason(&ready, translocated).unwrap().contains("Applications"));
    }

}
