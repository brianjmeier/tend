//! The desktop's update channel: tauri-plugin-updater behind the single
//! operation owner in `updater.rs`. Native keeps the checked artifact and
//! the verified bytes; the renderer only ever sees snapshots.

use super::updater::{Backend, Checked, Progress, Snapshot, Updater, Work};
use super::http_head::{header_end, parse_response_head};
use super::uds::{DaemonMethod, DaemonRequest, round_trip_classified};
use super::NativeState;
use std::path::{Path, PathBuf};
use std::io::{Read, Write};
use std::os::unix::net::UnixStream;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};

pub const UPDATE_STATE_EVENT: &str = "tend://update-state";
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(15 * 60);
const DOWNLOAD_IDLE: Duration = Duration::from_secs(30);
const ARTIFACT_CAP: u64 = 512 * 1024 * 1024;
const PROGRESS_EVERY: Duration = Duration::from_millis(200);
const PROGRESS_BYTES: u64 = 1024 * 1024;

pub struct UpdatesState<R: Runtime = tauri::Wry> {
    pub owner: Arc<Updater<PluginBackend<R>>>,
}

pub struct PluginBackend<R: Runtime = tauri::Wry> {
    app: AppHandle<R>,
    executable: Option<std::path::PathBuf>,
}

pub struct DaemonUpdatePermit {
    // The daemon owns the admission fence for exactly this socket lifetime.
    // Kernel closure on shell crash releases it without a timeout racing an
    // installer that may be blocked inside the platform package manager.
    _stream: UnixStream,
    socket_path: PathBuf,
    lease: String,
}

fn open_update_hold(socket_path: &Path) -> Result<DaemonUpdatePermit, String> {
    const UNAVAILABLE: &str = "The hosting daemon could not be reached for the update safety check.";
    let mut stream = UnixStream::connect(socket_path).map_err(|_| UNAVAILABLE.to_string())?;
    stream.set_read_timeout(Some(Duration::from_secs(35))).map_err(|_| UNAVAILABLE.to_string())?;
    stream.set_write_timeout(Some(Duration::from_secs(2))).map_err(|_| UNAVAILABLE.to_string())?;
    stream.write_all(b"GET /v1/update/hold HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n")
        .map_err(|_| UNAVAILABLE.to_string())?;
    let mut header = Vec::new();
    let mut byte = [0u8; 1];
    while header_end(&header).is_none() {
        if header.len() >= 8 * 1024 || stream.read_exact(&mut byte).is_err() { return Err(UNAVAILABLE.into()) }
        header.push(byte[0]);
    }
    let head = parse_response_head(&header).map_err(|_| UNAVAILABLE.to_string())?;
    if head.status != 200 {
        let mut body = vec![0u8; head.content_length.unwrap_or(0).min(4096) as usize];
        let _read = stream.read_exact(&mut body);
        let message = serde_json::from_slice::<serde_json::Value>(&body).ok()
            .and_then(|value| value.get("error")?.get("message")?.as_str().map(str::to_owned));
        return Err(message.unwrap_or_else(|| "The hosting daemon postponed the update.".into()));
    }
    if head.content_type.as_deref() != Some("application/x-tend-update-hold") || head.content_length.is_some() {
        return Err(UNAVAILABLE.into());
    }
    if head.transfer_encoding.as_deref().is_some_and(|value| value.eq_ignore_ascii_case("chunked")) {
        let mut length = Vec::new();
        loop {
            if length.len() >= 16 || stream.read_exact(&mut byte).is_err() { return Err(UNAVAILABLE.into()) }
            length.push(byte[0]);
            if length.ends_with(b"\r\n") { break }
        }
        let size = std::str::from_utf8(&length[..length.len() - 2]).ok()
            .and_then(|line| usize::from_str_radix(line, 16).ok());
        if size != Some(43) { return Err(UNAVAILABLE.into()) }
    } else if head.transfer_encoding.is_some() {
        return Err(UNAVAILABLE.into());
    }
    let mut ready = [0u8; 43];
    stream.read_exact(&mut ready).map_err(|_| UNAVAILABLE.to_string())?;
    let line = std::str::from_utf8(&ready).map_err(|_| UNAVAILABLE.to_string())?;
    let lease = line.strip_prefix("ready ").and_then(|value| value.strip_suffix('\n'))
        .filter(|value| value.len() == 36 && value.bytes().enumerate().all(|(at, byte)|
            if matches!(at, 8 | 13 | 18 | 23) { byte == b'-' } else { byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase() }
        )).ok_or_else(|| UNAVAILABLE.to_string())?.to_owned();
    if head.transfer_encoding.is_some() {
        let mut ending = [0u8; 2];
        stream.read_exact(&mut ending).map_err(|_| UNAVAILABLE.to_string())?;
        if &ending != b"\r\n" { return Err(UNAVAILABLE.into()) }
    }
    stream.set_read_timeout(None).map_err(|_| UNAVAILABLE.to_string())?;
    Ok(DaemonUpdatePermit { _stream: stream, socket_path: socket_path.to_path_buf(), lease })
}

fn commit_update_hold(socket_path: &Path, lease: &str) -> Result<(), String> {
    let request = DaemonRequest {
        method: DaemonMethod::Post,
        path: "/v1/rpc/updates.commit".into(),
        body: Some(format!("{{\"lease\":\"{lease}\"}}").into_bytes()),
        diagnostics: Default::default(),
    };
    let answer = round_trip_classified(socket_path, &request, Duration::from_secs(3))
        .map_err(|_| "The daemon did not answer the committed update.".to_string())?;
    if answer.status == 200 { Ok(()) } else { Err("The daemon refused the committed update.".into()) }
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

impl<R: Runtime> Backend for PluginBackend<R> {
    type Artifact = Update;
    type Bytes = Vec<u8>;
    type InstallPermit = DaemonUpdatePermit;

    fn check(&self) -> Work<Option<Checked<Update>>> {
        let app = self.app.clone();
        let executable = self.executable.clone();
        Box::pin(async move {
            let mut builder = app.updater_builder().timeout(CHECK_TIMEOUT);
            if let Some(executable) = executable {
                builder = builder.executable_path(executable);
            }
            let updater = builder.build().map_err(words)?;
            match updater.check().await {
                Ok(Some(update)) => Ok(Some(Checked {
                    version: update.version.clone(),
                    notes: update.body.clone().filter(|notes| !notes.trim().is_empty()),
                    artifact: update,
                })),
                Ok(None) => Ok(None),
                Err(error) => Err(words(error)),
            }
        })
    }

    fn download(&self, artifact: Arc<Update>, progress: Progress) -> Work<Vec<u8>> {
        Box::pin(async move {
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
                        return format!("The download passed {} MiB and was stopped.", ARTIFACT_CAP / 1024 / 1024);
                    }
                    let idle = last_progress.lock().map(|at| at.elapsed()).unwrap_or(Duration::ZERO);
                    if idle > DOWNLOAD_IDLE {
                        return "The download stalled and was stopped. Try again.".into();
                    }
                }
            };
            tokio::select! {
                received = receive => received.map_err(words),
                stopped = watchdog => Err(stopped),
            }
        })
    }

    fn prepare_install(&self) -> Work<DaemonUpdatePermit> {
        let socket_path = self.app.state::<NativeState>().socket_path.clone();
        Box::pin(async move {
            tauri::async_runtime::spawn_blocking(move || open_update_hold(&socket_path))
                .await.map_err(|error| format!("The update safety check stopped: {error}"))?
        })
    }

    fn install(&self, artifact: Arc<Update>, bytes: Vec<u8>, permit: DaemonUpdatePermit) -> Work<DaemonUpdatePermit> {
        Box::pin(async move {
            tauri::async_runtime::spawn_blocking(move || {
                artifact.install(&bytes).map_err(words)?;
                Ok(permit)
            })
                .await
                .map_err(|error| format!("The installer task stopped: {error}"))?
        })
    }

    fn commit_install(&self, permit: &DaemonUpdatePermit) -> Work<()> {
        let socket_path = permit.socket_path.clone();
        let lease = permit.lease.clone();
        Box::pin(async move {
            tauri::async_runtime::spawn_blocking(move || commit_update_hold(&socket_path, &lease))
                .await.map_err(|error| format!("The update handoff stopped: {error}"))?
        })
    }
}

/// Why this build cannot offer updates, or None when the channel is usable.
/// Read from the committed config: an empty key or no endpoints is a build
/// without a channel, not a build that is current.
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
    install_updates_on(app);
}

fn install_updates_on<R: Runtime>(app: &AppHandle<R>) {
    let executable = std::env::current_exe().unwrap_or_default();
    let unavailable = unavailable_reason(app.config(), &executable);
    let announcer = app.clone();
    let restarter = app.clone();
    let owner = Updater::new(
        app.package_info().version.to_string(),
        Arc::new(PluginBackend { app: app.clone(), executable: None }),
        unavailable,
        Arc::new(move |snapshot: Snapshot| {
            if let Err(error) = announcer.emit(UPDATE_STATE_EVENT, snapshot) {
                eprintln!("[tend shell] the update state could not be announced: {error}");
            }
        }),
        Arc::new(move || restarter.request_restart()),
    );
    app.manage(UpdatesState { owner });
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
    owner(&app).check().await
}

#[tauri::command]
pub async fn native_update_download(app: AppHandle, token: String) -> Result<Snapshot, String> {
    owner(&app).download(&token).await
}

#[tauri::command]
pub async fn native_update_install(app: AppHandle, token: String) -> Result<Snapshot, String> {
    owner(&app).install(&token).await
}

#[tauri::command]
pub async fn native_update_cancel(app: AppHandle) -> Result<Snapshot, String> {
    owner(&app).cancel().await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::net::UnixListener;
    use std::path::Path;
    use super::super::updater::Phase;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::AtomicUsize;

    #[test]
    fn update_hold_keeps_the_socket_open_until_the_permit_is_dropped() {
        let directory = std::env::temp_dir().join(format!("tend-update-hold-{}", std::process::id()));
        std::fs::create_dir_all(&directory).unwrap();
        let socket = directory.join("daemon.sock");
        let listener = UnixListener::bind(&socket).unwrap();
        let served = std::thread::spawn(move || {
            let (mut client, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut byte = [0u8; 1];
            while !request.ends_with(b"\r\n\r\n") {
                client.read_exact(&mut byte).unwrap();
                request.push(byte[0]);
            }
            assert!(request.starts_with(b"GET /v1/update/hold HTTP/1.1\r\n"));
            client.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/x-tend-update-hold\r\nTransfer-Encoding: chunked\r\n\r\n2b\r\nready 00000000-0000-4000-8000-000000000000\n\r\n").unwrap();
            client.read(&mut byte).unwrap()
        });
        let permit = open_update_hold(&socket).unwrap();
        drop(permit);
        assert_eq!(served.join().unwrap(), 0);
        std::fs::remove_dir_all(directory).unwrap();
    }

    /// The eight-key manifest a release publishes, served from a loopback
    /// socket the way GitHub would serve it. `artifact` decides what the
    /// download answers with.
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
            "notes": "What changed",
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

    fn owner_of(app: &tauri::App<tauri::test::MockRuntime>, restarts: &Arc<AtomicUsize>) -> Arc<Updater<PluginBackend<tauri::test::MockRuntime>>> {
        let counted = restarts.clone();
        Updater::new(
            app.package_info().version.to_string(),
            Arc::new(PluginBackend { app: app.handle().clone(), executable: Some(std::env::current_exe().unwrap()) }),
            None,
            Arc::new(|_| {}),
            Arc::new(move || { counted.fetch_add(1, Ordering::SeqCst); }),
        )
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_newer_signed_release_is_checked_downloaded_and_verified() {
        let bytes: Vec<u8> = (0..300_000u32).map(|n| n as u8).collect();
        let (pubkey, signature) = signed(&bytes);
        let channel = serve("1.0.1", bytes.clone(), signature, Artifact::Signed);
        let app = app(&channel, &pubkey, "1.0.0");
        let owner = owner_of(&app, &Arc::new(AtomicUsize::new(0)));
        owner.check().await.unwrap();
        let available = settle(&owner, &[Phase::Available, Phase::Failed]).await;
        assert_eq!(available.phase, Phase::Available, "{available:?}");
        assert_eq!(available.version.as_deref(), Some("1.0.1"));
        assert_eq!(available.notes.as_deref(), Some("What changed"));
        owner.download(available.token.as_deref().unwrap()).await.unwrap();
        let ready = settle(&owner, &[Phase::Ready, Phase::Failed]).await;
        assert_eq!(ready.phase, Phase::Ready, "{ready:?}");
        assert_eq!(ready.downloaded, Some(bytes.len() as u64));
        assert_eq!(ready.total, Some(bytes.len() as u64));
        assert_eq!(channel.requests.load(Ordering::SeqCst), 2);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_equal_or_older_release_leaves_the_build_current() {
        let (pubkey, signature) = signed(b"unused");
        for version in ["1.0.0", "0.9.9", "1.0.0-alpha.9"] {
            let channel = serve(version, b"unused".to_vec(), signature.clone(), Artifact::Signed);
            let app = app(&channel, &pubkey, "1.0.0");
            let owner = owner_of(&app, &Arc::new(AtomicUsize::new(0)));
            owner.check().await.unwrap();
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
            let owner = owner_of(&app, &Arc::new(AtomicUsize::new(0)));
            owner.check().await.unwrap();
            let available = settle(&owner, &[Phase::Available, Phase::Failed]).await;
            owner.download(available.token.as_deref().unwrap()).await.unwrap();
            let failed = settle(&owner, &[Phase::Ready, Phase::Failed]).await;
            assert_eq!(failed.phase, Phase::Failed, "{failed:?}");
            assert!(failed.message.as_deref().unwrap().contains(expected), "{failed:?}");
            assert!(failed.token.is_none());
            owner.check().await.unwrap();
            assert_eq!(settle(&owner, &[Phase::Available]).await.phase, Phase::Available);
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn canceling_a_stalled_download_closes_the_connection_and_returns_to_idle() {
        let bytes: Vec<u8> = vec![7; 4 * 1024 * 1024];
        let (pubkey, signature) = signed(&bytes);
        let channel = serve("2.0.0", bytes, signature, Artifact::Stalled);
        let app = app(&channel, &pubkey, "1.0.0");
        let owner = owner_of(&app, &Arc::new(AtomicUsize::new(0)));
        owner.check().await.unwrap();
        let available = settle(&owner, &[Phase::Available]).await;
        owner.download(available.token.as_deref().unwrap()).await.unwrap();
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
        let owner = owner_of(&app, &Arc::new(AtomicUsize::new(0)));
        owner.check().await.unwrap();
        let available = settle(&owner, &[Phase::Available]).await;
        owner.download(available.token.as_deref().unwrap()).await.unwrap();
        let failed = settle(&owner, &[Phase::Ready, Phase::Failed]).await;
        assert_eq!(failed.phase, Phase::Failed);
        assert!(owner.install(available.token.as_deref().unwrap()).await.is_err());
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

    /// The block as committed — empty key, no endpoints — must let the shell
    /// start; a missing block would fail plugin initialization instead.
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
        install_updates_on(app.handle());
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
