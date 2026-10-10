
use super::daemon::DAEMON_PATH;
use super::daemon_identity::{HealthResponse, has_valid_health_identity, health_build_id, is_build_identity};
use super::http_head::{header_end, parse_response_head};
use super::rearm::{SLEEP_GAP, TICK, WakeDetector};
use super::uds::{DaemonMethod, DaemonRequest, round_trip_classified};
use super::updater::{Asked, Backend, Build, Checked, Download, Hold, HoldFailure, Holding, InstallFailure, Installing, Phase, Preparing, Progress, Snapshot, StageFailure, Updater, Waited, Waiting, Work, is_newer_build};
use super::{NativeState, wire_vocabulary};
use std::ffi::CString;
use std::fs::File;
use std::future::Future;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::io::{Read, Write};
use sha2::{Digest, Sha256};
use std::os::unix::net::UnixStream;
use std::pin::Pin;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::mpsc;

pub const UPDATE_STATE_EVENT: &str = "tend://update-state";
pub const UPDATE_CHECK_SOCKET: &str = "update-check.sock";
const UPDATE_CHECK_REQUEST: &[u8] = b"POST /native/update-check HTTP/1.";
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
const CHECK_EVERY: Duration = Duration::from_secs(10 * 60);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(15 * 60);
const DOWNLOAD_IDLE: Duration = Duration::from_secs(30);
const BUILD_ID_BOUND: Duration = Duration::from_secs(60);
const PREPARE_BOUND: Duration = Duration::from_secs(10 * 60);
const ARTIFACT_CAP: u64 = 512 * 1024 * 1024;
const UNPACKED_CAP: u64 = 4 * 1024 * 1024 * 1024;
const MIB: u64 = 1024 * 1024;
const PROGRESS_EVERY: Duration = Duration::from_millis(200);
const PROGRESS_BYTES: u64 = 1024 * 1024;
const HOLD_KEEPALIVE: Duration = Duration::from_secs(15);
const HOLD_LINE_CAP: usize = 4096;

pub struct UpdatesState<R: Runtime = tauri::Wry> {
    pub owner: Arc<Updater<PluginBackend<R>>>,
}

pub struct PluginBackend<R: Runtime = tauri::Wry> {
    app: AppHandle<R>,
    executable: Option<PathBuf>,
    running_build_id: String,
    stager: Result<Arc<Stager>, String>,
}

pub struct DaemonUpdatePermit {
    _stream: UnixStream,
    socket_path: PathBuf,
    lease: String,
}

#[derive(Clone, Debug)]
pub struct Layout {
    pub state: PathBuf,
    pub application: PathBuf,
    pub executable: PathBuf,
}

impl Layout {
    fn staged_root(&self) -> PathBuf {
        self.state.join("installs").join("staged")
    }
    fn previous(&self) -> PathBuf {
        self.state.join("installs").join("previous").join("Tend.app")
    }
}

#[derive(Debug)]
pub struct Ran {
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
}

pub type Run = Arc<dyn Fn(&Path, &[String], Duration) -> Result<Ran, String> + Send + Sync>;
pub type FreeBytes = Arc<dyn Fn(&Path) -> Result<u64, String> + Send + Sync>;
pub type CloneBundle = Arc<dyn Fn(&Path, &Path) -> Result<(), String> + Send + Sync>;
pub type RunningBuildId = Arc<dyn Fn() -> Result<String, String> + Send + Sync>;

#[derive(Clone)]
pub struct StageIo {
    pub free_bytes: FreeBytes,
    pub clone_bundle: CloneBundle,
    pub run: Run,
    pub running_build_id: RunningBuildId,
}

pub struct Stager {
    layout: Layout,
    io: StageIo,
}

const CHANGED_ON_DISK: &str = "The prepared download changed on disk after its signature was checked. Nothing was installed; check again to download it anew.";

fn remove_tree(path: &Path) -> Result<(), String> {
    match std::fs::remove_dir_all(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("{} could not be removed: {error}", path.display())),
    }
}

fn archive(tarball: &[u8]) -> tar::Archive<flate2::read::GzDecoder<&[u8]>> {
    tar::Archive::new(flate2::read::GzDecoder::new(tarball))
}

fn unpacked_size(tarball: &[u8]) -> Result<u64, String> {
    let unreadable = |error: std::io::Error| format!("The download is not a readable application archive: {error}");
    let mut archive = archive(tarball);
    let mut total = 0u64;
    for entry in archive.entries().map_err(unreadable)? {
        total = total.saturating_add(entry.map_err(unreadable)?.header().size().map_err(unreadable)?);
        if total > UNPACKED_CAP {
            return Err(format!("The download unpacks to more than {} MiB.", UNPACKED_CAP / MIB));
        }
    }
    Ok(total)
}

fn said(text: &str, otherwise: &str) -> String {
    let text = text.trim();
    if text.is_empty() { otherwise.to_owned() } else { text.to_owned() }
}

impl Stager {
    pub fn new(layout: Layout, io: StageIo) -> Self {
        Self { layout, io }
    }

    fn directory(&self, build: &Build) -> PathBuf {
        self.layout.staged_root().join(&build.id)
    }

    pub fn write_download(&self, build: &Build, version: &str, bytes: &[u8]) -> Result<Download, String> {
        let directory = self.directory(build);
        self.write_into(&directory, version, bytes).inspect_err(|_| {
            if let Err(message) = remove_tree(&directory) {
                eprintln!("[tend shell] the unwritten download stays: {message}");
            }
        })
    }

    fn write_into(&self, directory: &Path, version: &str, bytes: &[u8]) -> Result<Download, String> {
        let unwritable = |error: std::io::Error| format!("The download could not be kept on disk: {error}");
        std::fs::create_dir_all(directory).map_err(unwritable)?;
        let tarball = directory.join(format!("Tend-{version}.app.tar.gz"));
        let partial = directory.join(format!("Tend-{version}.app.tar.gz.partial"));
        let mut file = File::create(&partial).map_err(unwritable)?;
        file.write_all(bytes).map_err(unwritable)?;
        file.sync_all().map_err(unwritable)?;
        std::fs::rename(&partial, &tarball).map_err(unwritable)?;
        let size = std::fs::metadata(&tarball).map_err(unwritable)?.len();
        Ok(Download { tarball, bytes: size, sha256: Sha256::digest(bytes).into() })
    }

    fn keep_only(&self, build: &Build) -> Result<(), String> {
        let root = self.layout.staged_root();
        let unreadable = |error: std::io::Error| format!("{} could not be read: {error}", root.display());
        for entry in std::fs::read_dir(&root).map_err(unreadable)? {
            let entry = entry.map_err(unreadable)?;
            if entry.file_name() != build.id.as_str() {
                remove_tree(&entry.path())?;
            }
        }
        Ok(())
    }

    pub fn stage(&self, build: &Build, download: &Download) -> Result<PathBuf, StageFailure> {
        self.keep_only(build).map_err(StageFailure::Refused)?;
        let tarball = Self::read_staged(download).map_err(|message| {
            if let Err(stays) = remove_tree(&self.directory(build)) {
                eprintln!("[tend shell] the discarded download stays: {stays}");
            }
            StageFailure::Discarded(message)
        })?;
        self.stage_verified(build, &tarball).map_err(StageFailure::Refused)
    }

    fn stage_verified(&self, build: &Build, tarball: &[u8]) -> Result<PathBuf, String> {
        let directory = self.directory(build);
        let size = unpacked_size(tarball)?;
        let free = (self.io.free_bytes)(&self.layout.state)?;
        if free < size.saturating_mul(2) {
            return Err(format!(
                "It needs {} MiB of free disk space and {} MiB are free.",
                size.saturating_mul(2).div_ceil(MIB),
                free / MIB
            ));
        }
        let unpacking = directory.join("unpacking");
        let bundle = directory.join("Tend.app");
        remove_tree(&unpacking)?;
        remove_tree(&bundle)?;
        let mut archive = archive(tarball);
        archive.set_preserve_permissions(true);
        archive
            .unpack(&unpacking)
            .map_err(|error| format!("The download could not be unpacked: {error}"))?;
        let unpacked = std::fs::read_dir(&unpacking)
            .map_err(|error| format!("The unpacked download could not be read: {error}"))?
            .map(|entry| entry.map(|entry| entry.path()))
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("The unpacked download could not be read: {error}"))?;
        let [application] = unpacked.as_slice() else {
            return Err("The download holds no single application.".into());
        };
        if application.extension().is_none_or(|extension| extension != "app") || !application.is_dir() {
            return Err("The download holds no single application.".into());
        }
        std::fs::rename(application, &bundle).map_err(|error| format!("The unpacked application could not be kept: {error}"))?;
        remove_tree(&unpacking)?;
        let previous = self.layout.previous();
        remove_tree(&previous)?;
        if let Some(parent) = previous.parent() {
            std::fs::create_dir_all(parent).map_err(|error| format!("{} could not be made: {error}", parent.display()))?;
        }
        (self.io.clone_bundle)(&self.layout.application, &previous)?;
        let daemon = bundle.join("Contents").join("MacOS").join("tend-daemon");
        let identity = (self.io.run)(&daemon, &["--build-id".into()], BUILD_ID_BOUND)?;
        if !identity.success {
            return Err(said(&identity.stderr, "Its daemon did not say which build it is."));
        }
        let staged = identity.stdout.trim();
        if staged != build.id {
            return Err(format!("The update channel named {} but its daemon is {staged}.", build.id));
        }
        let running = (self.io.running_build_id)()?;
        if !is_newer_build(&running, staged) {
            return Err(format!("Its daemon is {staged}, which is not newer than the running {running}."));
        }
        let native = bundle.join("Contents").join("Resources").join("tend-station-sources").join("native");
        let prepared = (self.io.run)(
            &daemon,
            &[
                "--prepare".into(),
                "--state-directory".into(),
                self.layout.state.to_string_lossy().into_owned(),
                "--native-stations-directory".into(),
                native.to_string_lossy().into_owned(),
            ],
            PREPARE_BOUND,
        )?;
        if !prepared.success {
            return Err(said(&prepared.stderr, "Its daemon refused this Mac's state document."));
        }
        Ok(bundle)
    }

    pub fn read_staged(download: &Download) -> Result<Vec<u8>, String> {
        let bytes = std::fs::read(&download.tarball).map_err(|error| format!("The prepared download could not be read: {error}. Nothing was installed; check again to download it anew."))?;
        if <[u8; 32]>::from(Sha256::digest(&bytes)) != download.sha256 {
            return Err(CHANGED_ON_DISK.into());
        }
        Ok(bytes)
    }

    pub fn kept(&self, current: &str) -> Option<String> {
        let plist = std::fs::read_to_string(self.layout.previous().join("Contents").join("Info.plist")).ok()?;
        let (_, after) = plist.split_once("<key>CFBundleShortVersionString</key>")?;
        let value = after.trim_start().strip_prefix("<string>")?;
        let version = value.split_once("</string>")?.0.trim();
        is_newer_build(version, current).then(|| version.to_owned())
    }

    pub fn install(&self, build: &Build, download: &Download, install: impl FnOnce(&[u8]) -> Result<(), String>) -> Result<(), InstallFailure> {
        let bytes = Self::read_staged(download).map_err(InstallFailure::Untouched)?;
        install(&bytes).map_err(InstallFailure::Incomplete)?;
        if let Err(message) = remove_tree(&self.directory(build)) {
            eprintln!("[tend shell] the installed update's staged copy stays: {message}");
        }
        Ok(())
    }
}

fn free_bytes(path: &Path) -> Result<u64, String> {
    let unreadable = || format!("The free space on {} could not be read: {}", path.display(), std::io::Error::last_os_error());
    let name = CString::new(path.as_os_str().as_bytes()).map_err(|_| unreadable())?;
    let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
    if unsafe { libc::statvfs(name.as_ptr(), &mut stat) } != 0 {
        return Err(unreadable());
    }
    Ok(u64::from(stat.f_bavail).saturating_mul(stat.f_frsize))
}

#[cfg(target_os = "macos")]
fn clone_bundle(from: &Path, to: &Path) -> Result<(), String> {
    let refused = |detail: String| format!("{} could not be cloned to {}: {detail}", from.display(), to.display());
    let source = CString::new(from.as_os_str().as_bytes()).map_err(|error| refused(error.to_string()))?;
    let target = CString::new(to.as_os_str().as_bytes()).map_err(|error| refused(error.to_string()))?;
    if unsafe { libc::clonefile(source.as_ptr(), target.as_ptr(), 0) } == 0 {
        return Ok(());
    }
    let error = std::io::Error::last_os_error();
    if error.raw_os_error() == Some(libc::EXDEV) {
        return Err(format!("Tend keeps its rollback copy beside its state in {}, which is on another disk than {}.", to.display(), from.display()));
    }
    Err(refused(error.to_string()))
}

#[cfg(not(target_os = "macos"))]
fn clone_bundle(from: &Path, _: &Path) -> Result<(), String> {
    Err(format!("{} can be cloned only on macOS.", from.display()))
}

fn collect(pipe: Option<impl Read + Send + 'static>) -> std::thread::JoinHandle<String> {
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        if let Some(pipe) = pipe {
            pipe.take(MIB).read_to_end(&mut bytes).ok();
        }
        String::from_utf8_lossy(&bytes).into_owned()
    })
}

fn run_bounded(program: &Path, arguments: &[String], bound: Duration) -> Result<Ran, String> {
    let mut child = Command::new(program)
        .args(arguments)
        .env("PATH", DAEMON_PATH)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("{} could not start: {error}", program.display()))?;
    let stdout = collect(child.stdout.take());
    let stderr = collect(child.stderr.take());
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() > bound => {
                child.kill().ok();
                child.wait().ok();
                return Err(format!("{} did not finish within {} seconds.", program.display(), bound.as_secs()));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(50)),
            Err(error) => return Err(format!("{} could not be awaited: {error}", program.display())),
        }
    };
    Ok(Ran {
        success: status.success(),
        stdout: stdout.join().unwrap_or_default(),
        stderr: stderr.join().unwrap_or_default(),
    })
}

fn running_build_id(socket_path: &Path) -> Result<String, String> {
    const SILENT: &str = "The running daemon did not say which build it is.";
    let request = DaemonRequest {
        method: DaemonMethod::Get,
        path: "/v1/health".into(),
        body: None,
        diagnostics: Default::default(),
    };
    let response = round_trip_classified(socket_path, &request, Duration::from_secs(3)).map_err(|_| SILENT.to_string())?;
    let health = serde_json::from_slice::<HealthResponse>(&response.body).map_err(|_| SILENT.to_string())?;
    if response.status != 200 || !has_valid_health_identity(&health) {
        return Err(SILENT.into());
    }
    health_build_id(&health).map(str::to_owned).ok_or_else(|| SILENT.into())
}

fn system_stage_io(socket_path: PathBuf) -> StageIo {
    StageIo {
        free_bytes: Arc::new(free_bytes),
        clone_bundle: Arc::new(clone_bundle),
        run: Arc::new(run_bounded),
        running_build_id: Arc::new(move || running_build_id(&socket_path)),
    }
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

fn offered(running: &str, current: &semver::Version, version: &semver::Version, notes: Option<&str>) -> bool {
    version > current
        && notes.and_then(build_of).is_some_and(|build| {
            build.id.split('+').next() == Some(version.to_string().as_str()) && is_newer_build(running, &build.id)
        })
}

#[derive(Debug, PartialEq, Eq)]
enum HoldLine {
    Waiting(Waiting),
    Ready(String),
}

#[derive(Default)]
struct HoldLines {
    pending: Vec<u8>,
}

fn is_lease(value: &str) -> bool {
    value.len() == 36 && value.bytes().enumerate().all(|(at, byte)|
        if matches!(at, 8 | 13 | 18 | 23) { byte == b'-' } else { byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase() })
}

fn hold_line(line: &str) -> Option<HoldLine> {
    if let Some(lease) = line.strip_prefix("ready ") {
        return is_lease(lease).then(|| HoldLine::Ready(lease.to_owned()));
    }
    let waiting = line.strip_prefix("waiting ")?;
    if let Some(machine) = waiting.strip_prefix("for ").and_then(|rest| rest.strip_suffix("'s deploy")) {
        return (!machine.is_empty() && !machine.contains(' ')).then(|| HoldLine::Waiting(Waiting { conversations: 0, remote: 0, deploy: Some(machine.to_owned()) }));
    }
    let mut words = waiting.split(' ');
    let (Some(conversations), Some(remote), Some(deploy), None) = (words.next(), words.next(), words.next(), words.next()) else { return None };
    Some(HoldLine::Waiting(Waiting {
        conversations: conversations.parse().ok()?,
        remote: remote.parse().ok()?,
        deploy: match deploy {
            "" => return None,
            "none" => None,
            machine => Some(machine.to_owned()),
        },
    }))
}

impl HoldLines {
    fn push(&mut self, bytes: &[u8]) -> Result<Vec<HoldLine>, String> {
        let mut lines = Vec::new();
        for &byte in bytes {
            if byte != b'\n' {
                if self.pending.len() >= HOLD_LINE_CAP {
                    return Err(HOLD_UNREADABLE.into());
                }
                self.pending.push(byte);
                continue;
            }
            let line = std::str::from_utf8(&self.pending).ok().and_then(hold_line).ok_or_else(|| HOLD_UNREADABLE.to_string())?;
            self.pending.clear();
            lines.push(line);
        }
        Ok(lines)
    }
}

const HOLD_UNAVAILABLE: &str = "The hosting daemon could not be reached for the update safety check.";
const HOLD_UNREADABLE: &str = "The hosting daemon answered the update hold with something Tend cannot read.";
const HOLD_SILENT: &str = "The hosting daemon stopped answering while the update waited.";

enum HoldBody {
    Chunked,
    Raw,
}

fn hold_read_failure(error: std::io::Error) -> HoldFailure {
    match error.kind() {
        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut => HoldFailure::Refused(HOLD_SILENT.into()),
        _ => HoldFailure::ReCheck,
    }
}

fn read_hold_piece(stream: &mut impl Read, body: &HoldBody) -> Result<Option<Vec<u8>>, HoldFailure> {
    match body {
        HoldBody::Raw => {
            let mut piece = vec![0u8; 512];
            let read = stream.read(&mut piece).map_err(hold_read_failure)?;
            piece.truncate(read);
            Ok((read != 0).then_some(piece))
        }
        HoldBody::Chunked => {
            let mut length = Vec::new();
            let mut byte = [0u8; 1];
            while !length.ends_with(b"\r\n") {
                if length.len() >= 18 {
                    return Err(HoldFailure::Refused(HOLD_UNREADABLE.into()));
                }
                if stream.read(&mut byte).map_err(hold_read_failure)? == 0 {
                    return Ok(None);
                }
                length.push(byte[0]);
            }
            let size = std::str::from_utf8(&length[..length.len() - 2]).ok()
                .and_then(|line| usize::from_str_radix(line, 16).ok())
                .filter(|size| *size <= HOLD_LINE_CAP)
                .ok_or_else(|| HoldFailure::Refused(HOLD_UNREADABLE.into()))?;
            if size == 0 {
                return Ok(None);
            }
            let mut piece = vec![0u8; size + 2];
            stream.read_exact(&mut piece).map_err(hold_read_failure)?;
            if !piece.ends_with(b"\r\n") {
                return Err(HoldFailure::Refused(HOLD_UNREADABLE.into()));
            }
            piece.truncate(size);
            Ok(Some(piece))
        }
    }
}

struct HoldCancel(Option<UnixStream>);

impl HoldCancel {
    fn disarm(mut self) {
        self.0 = None;
    }
}

impl Drop for HoldCancel {
    fn drop(&mut self) {
        if let Some(stream) = self.0.take() {
            let _closed = stream.shutdown(std::net::Shutdown::Both);
        }
    }
}

fn hold_route(hold: Hold) -> &'static str {
    match hold {
        Hold::WhenIdle => "/v1/update/hold-when-idle",
        Hold::Forced => "/v1/update/force-hold",
    }
}

fn hold_when_idle(socket_path: PathBuf, hold: Hold, keepalive: Duration, waited: Waited) -> Holding<DaemonUpdatePermit> {
    Box::pin(async move {
        let unavailable = || HoldFailure::Refused(HOLD_UNAVAILABLE.into());
        let stream = UnixStream::connect(&socket_path).map_err(|_| unavailable())?;
        let cancel = HoldCancel(Some(stream.try_clone().map_err(|_| unavailable())?));
        let held = tauri::async_runtime::spawn_blocking(move || open_update_hold(stream, &socket_path, hold, keepalive, &*waited))
            .await
            .map_err(|error| HoldFailure::Refused(format!("The update safety check stopped: {error}")))?;
        if held.is_ok() {
            cancel.disarm();
        }
        held
    })
}

fn open_update_hold(mut stream: UnixStream, socket_path: &Path, hold: Hold, keepalive: Duration, waited: &dyn Fn(Waiting)) -> Result<DaemonUpdatePermit, HoldFailure> {
    let unavailable = || HoldFailure::Refused(HOLD_UNAVAILABLE.into());
    stream.set_read_timeout(Some(keepalive)).map_err(|_| unavailable())?;
    stream.set_write_timeout(Some(Duration::from_secs(2))).map_err(|_| unavailable())?;
    stream.write_all(format!("GET {} HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n", hold_route(hold)).as_bytes())
        .map_err(|_| unavailable())?;
    let mut header = Vec::new();
    let mut byte = [0u8; 1];
    while header_end(&header).is_none() {
        if header.len() >= 8 * 1024 || stream.read_exact(&mut byte).is_err() { return Err(unavailable()) }
        header.push(byte[0]);
    }
    let head = parse_response_head(&header).map_err(|_| unavailable())?;
    if head.status != 200 {
        let mut body = vec![0u8; head.content_length.unwrap_or(0).min(4096) as usize];
        let _read = stream.read_exact(&mut body);
        let message = serde_json::from_slice::<serde_json::Value>(&body).ok()
            .and_then(|value| value.get("error")?.get("message")?.as_str().map(str::to_owned));
        return Err(HoldFailure::Refused(message.unwrap_or_else(|| "The hosting daemon postponed the update.".into())));
    }
    if head.content_type.as_deref() != Some("application/x-tend-update-hold") || head.content_length.is_some() {
        return Err(unavailable());
    }
    let body = match head.transfer_encoding.as_deref() {
        Some(encoding) if encoding.eq_ignore_ascii_case("chunked") => HoldBody::Chunked,
        Some(_) => return Err(unavailable()),
        None => HoldBody::Raw,
    };
    let mut lines = HoldLines::default();
    loop {
        let Some(piece) = read_hold_piece(&mut stream, &body)? else { return Err(HoldFailure::ReCheck) };
        for line in lines.push(&piece).map_err(HoldFailure::Refused)? {
            match line {
                HoldLine::Waiting(waiting) => waited(waiting),
                HoldLine::Ready(lease) => {
                    stream.set_read_timeout(None).map_err(|_| unavailable())?;
                    return Ok(DaemonUpdatePermit { _stream: stream, socket_path: socket_path.to_path_buf(), lease });
                }
            }
        }
    }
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
        let executable = self.executable.clone();
        let running = self.running_build_id.clone();
        Box::pin(async move {
            let mut builder = app
                .updater_builder()
                .timeout(CHECK_TIMEOUT)
                .version_comparator(move |current, release| offered(&running, &current, &release.version, release.notes.as_deref()));
            if let Some(executable) = executable {
                builder = builder.executable_path(executable);
            }
            let updater = builder.build().map_err(words)?;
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
        let socket_path = permit.socket_path.clone();
        let lease = permit.lease.clone();
        blocking("The update handoff stopped", move || commit_update_hold(&socket_path, &lease))
    }
}

pub type Sleep = Arc<dyn Fn(Duration) -> Pin<Box<dyn Future<Output = ()> + Send>> + Send + Sync>;
pub type Clock = Arc<dyn Fn() -> (Instant, SystemTime) + Send + Sync>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CheckReason {
    Interval,
    Wake,
    Poke,
}

fn offer_check(reasons: &mpsc::Sender<CheckReason>, reason: CheckReason) -> bool {
    !matches!(reasons.try_send(reason), Err(mpsc::error::TrySendError::Closed(_)))
}

pub async fn every(interval: Duration, sleep: Sleep, reasons: mpsc::Sender<CheckReason>) {
    while offer_check(&reasons, CheckReason::Interval) {
        sleep(interval).await;
    }
}

pub async fn on_wake(sleep: Sleep, clock: Clock, reasons: mpsc::Sender<CheckReason>) {
    let (now, wall) = clock();
    let mut wake = WakeDetector::new(now, wall, TICK, SLEEP_GAP);
    loop {
        sleep(TICK).await;
        let (now, wall) = clock();
        if wake.observe(now, wall).is_some() && !offer_check(&reasons, CheckReason::Wake) {
            return;
        }
    }
}

async fn answer_poke(mut stream: tokio::net::UnixStream, reasons: mpsc::Sender<CheckReason>) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut head = Vec::new();
    let mut chunk = [0u8; 512];
    let read = tokio::time::timeout(Duration::from_secs(2), async {
        while header_end(&head).is_none() && head.len() < 8 * 1024 {
            let count = stream.read(&mut chunk).await?;
            if count == 0 {
                break;
            }
            head.extend_from_slice(&chunk[..count]);
        }
        Ok::<(), std::io::Error>(())
    })
    .await;
    let answer: &[u8] = if read.is_ok_and(|read| read.is_ok()) && head.starts_with(UPDATE_CHECK_REQUEST) && header_end(&head).is_some() {
        if offer_check(&reasons, CheckReason::Poke) {
            b"HTTP/1.1 202 Accepted\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        } else {
            b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        }
    } else {
        b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    };
    stream.write_all(answer).await.ok();
}

pub async fn serve_pokes(listener: tokio::net::UnixListener, reasons: mpsc::Sender<CheckReason>) {
    loop {
        match listener.accept().await {
            Ok((stream, _)) => {
                tokio::spawn(answer_poke(stream, reasons.clone()));
            }
            Err(error) => {
                eprintln!("[tend shell] the update-check socket stopped accepting: {error}");
                return;
            }
        }
    }
}

pub async fn drive_checks<F: Future<Output = Result<Snapshot, String>>>(check: impl Fn() -> F, mut reasons: mpsc::Receiver<CheckReason>) {
    while let Some(reason) = reasons.recv().await {
        if let Err(message) = check().await {
            eprintln!("[tend shell] the update check ({reason:?}) did not start: {message}");
        }
    }
}

fn bind_pokes(path: &Path) -> std::io::Result<tokio::net::UnixListener> {
    match std::fs::remove_file(path) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    tokio::net::UnixListener::bind(path)
}

fn start_checks<B: Backend>(owner: Arc<Updater<B>>, poke_socket: PathBuf) {
    let (reasons, received) = mpsc::channel(1);
    let sleep: Sleep = Arc::new(|duration| Box::pin(tokio::time::sleep(duration)));
    let clock: Clock = Arc::new(|| (Instant::now(), SystemTime::now()));
    tauri::async_runtime::spawn(every(CHECK_EVERY, sleep.clone(), reasons.clone()));
    tauri::async_runtime::spawn(on_wake(sleep, clock, reasons.clone()));
    tauri::async_runtime::spawn(async move {
        match bind_pokes(&poke_socket) {
            Ok(listener) => serve_pokes(listener, reasons).await,
            Err(error) => eprintln!("[tend shell] {} could not be opened: {error}", poke_socket.display()),
        }
    });
    tauri::async_runtime::spawn(drive_checks(
        move || {
            let owner = owner.clone();
            async move { owner.check(Asked::Schedule).await }
        },
        received,
    ));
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

fn layout_of(socket_path: &Path, executable: Result<PathBuf, std::io::Error>) -> Result<Layout, String> {
    let state = socket_path
        .parent()
        .filter(|state| state.is_absolute())
        .ok_or_else(|| format!("Tend could not tell where its state lives from {}.", socket_path.display()))?
        .to_path_buf();
    let executable = executable.map_err(|error| format!("Tend could not tell where it is installed: {error}"))?;
    let application = tauri_plugin_updater::extract_path_from_executable(&executable)
        .map_err(|error| format!("Tend could not tell which application holds {}: {error}", executable.display()))?;
    Ok(Layout { state, application, executable })
}

pub fn install_updates(app: &AppHandle) {
    let socket_path = app.state::<NativeState>().socket_path.clone();
    let stager = layout_of(&socket_path, std::env::current_exe()).map(|layout| Stager::new(layout, system_stage_io(socket_path)));
    let poke_socket = stager.as_ref().map(|stager| stager.layout.state.join(UPDATE_CHECK_SOCKET)).ok();
    let owner = install_updates_on(app, stager, wire_vocabulary::tend_build_id().to_owned());
    if let Some(poke_socket) = poke_socket.filter(|_| owner.read().is_ok_and(|snapshot| snapshot.phase != Phase::Unavailable)) {
        start_checks(owner, poke_socket);
    }
}

fn install_updates_on<R: Runtime>(app: &AppHandle<R>, stager: Result<Stager, String>, running_build_id: String) -> Arc<Updater<PluginBackend<R>>> {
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
    let kept = stager.as_ref().ok().and_then(|stager| stager.kept(&current));
    let owner = Updater::new(
        current,
        kept,
        Arc::new(PluginBackend { app: app.clone(), executable: None, running_build_id, stager }),
        unavailable,
        Arc::new(move |snapshot: Snapshot| {
            if let Err(error) = announcer.emit(UPDATE_STATE_EVENT, snapshot) {
                eprintln!("[tend shell] the update state could not be announced: {error}");
            }
        }),
        Arc::new(move || restarter.request_restart()),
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
    use std::os::unix::net::UnixListener;
    use std::path::Path;
    use super::super::updater::Phase;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::AtomicUsize;

    const STAGED_ID: &str = "0.0.1-alpha.90+cccccccccccc";
    const RUNNING_ID: &str = "0.0.1-alpha.89+aaaaaaaaaaaa";

    fn application_tarball() -> Vec<u8> {
        application_tarball_saying(b"staged")
    }

    fn application_tarball_saying(info: &[u8]) -> Vec<u8> {
        let mut builder = tar::Builder::new(flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast()));
        for (path, mode, body) in [
            ("Tend.app/Contents/Info.plist", 0o644, info),
            ("Tend.app/Contents/MacOS/tend-daemon", 0o755, b"#!/bin/sh\n".as_slice()),
        ] {
            let mut header = tar::Header::new_gnu();
            header.set_size(body.len() as u64);
            header.set_mode(mode);
            header.set_cksum();
            builder.append_data(&mut header, path, body).unwrap();
        }
        builder.into_inner().unwrap().finish().unwrap()
    }

    struct World {
        root: tempfile::TempDir,
        layout: Layout,
        runs: Arc<Mutex<Vec<Vec<String>>>>,
        free: Arc<AtomicU64>,
        staged_id: Arc<Mutex<String>>,
        refuse_prepare: Arc<Mutex<Option<String>>>,
        rewrite_while_staging: Arc<Mutex<Option<(PathBuf, Vec<u8>)>>>,
    }

    impl World {
        fn new() -> Self {
            let root = tempfile::tempdir().unwrap();
            let application = root.path().join("Applications").join("Tend.app");
            std::fs::create_dir_all(application.join("Contents")).unwrap();
            std::fs::write(application.join("Contents").join("Info.plist"), "running").unwrap();
            let state = root.path().join("state");
            std::fs::create_dir_all(&state).unwrap();
            Self {
                layout: Layout { state, executable: application.join("Contents").join("MacOS").join("tend-native"), application },
                root,
                runs: Arc::new(Mutex::new(Vec::new())),
                free: Arc::new(AtomicU64::new(u64::MAX)),
                staged_id: Arc::new(Mutex::new(STAGED_ID.into())),
                refuse_prepare: Arc::new(Mutex::new(None)),
                rewrite_while_staging: Arc::new(Mutex::new(None)),
            }
        }
        fn stager(&self) -> Stager {
            let runs = self.runs.clone();
            let free = self.free.clone();
            let staged_id = self.staged_id.clone();
            let refuse_prepare = self.refuse_prepare.clone();
            let rewrite = self.rewrite_while_staging.clone();
            Stager::new(self.layout.clone(), StageIo {
                free_bytes: Arc::new(move |_| {
                    if let Some((path, bytes)) = rewrite.lock().unwrap().take() {
                        std::fs::write(path, bytes).unwrap();
                    }
                    Ok(free.load(Ordering::SeqCst))
                }),
                clone_bundle: Arc::new(|from, to| {
                    std::fs::create_dir_all(to.join("Contents")).map_err(|error| error.to_string())?;
                    std::fs::copy(from.join("Contents").join("Info.plist"), to.join("Contents").join("Info.plist"))
                        .map(|_| ())
                        .map_err(|error| error.to_string())
                }),
                run: Arc::new(move |program, arguments, _| {
                    assert!(program.ends_with("Tend.app/Contents/MacOS/tend-daemon") && program.is_file(), "{program:?}");
                    runs.lock().unwrap().push(arguments.to_vec());
                    if arguments[0] == "--build-id" {
                        return Ok(Ran { success: true, stdout: format!("{}\n", staged_id.lock().unwrap()), stderr: String::new() });
                    }
                    Ok(match refuse_prepare.lock().unwrap().clone() {
                        Some(stderr) => Ran { success: false, stdout: String::new(), stderr },
                        None => Ran { success: true, stdout: "opens as it is\n".into(), stderr: String::new() },
                    })
                }),
                running_build_id: Arc::new(|| Ok(RUNNING_ID.into())),
            })
        }
        fn staged(&self, id: &str) -> PathBuf {
            self.layout.state.join("installs").join("staged").join(id)
        }
    }

    fn refused(staged: Result<PathBuf, StageFailure>) -> String {
        match staged {
            Err(StageFailure::Refused(message)) => message,
            other => panic!("staging was not refused: {other:?}"),
        }
    }

    fn build(id: &str) -> Build {
        Build { id: id.into(), untested: false }
    }

    #[test]
    fn a_download_lands_on_disk_beside_the_staged_build_and_staging_it_replaces_that_build() {
        let world = World::new();
        let stager = world.stager();
        let first = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        assert_eq!(first.tarball, world.staged(STAGED_ID).join("Tend-0.0.1-alpha.90.app.tar.gz"));
        assert_eq!(std::fs::read(&first.tarball).unwrap(), application_tarball());
        assert_eq!(first.bytes, application_tarball().len() as u64);
        stager.stage(&build(STAGED_ID), &first).unwrap();
        let newer = "0.0.1-alpha.91+bbbbbbbbbbbb";
        let second = stager.write_download(&build(newer), "0.0.1-alpha.91", &application_tarball()).unwrap();
        assert_eq!(std::fs::read(&second.tarball).unwrap(), application_tarball());
        assert!(world.staged(STAGED_ID).join("Tend.app").is_dir());
        *world.staged_id.lock().unwrap() = newer.into();
        stager.stage(&build(newer), &second).unwrap();
        assert!(!world.staged(STAGED_ID).exists());
        assert_eq!(std::fs::read_dir(world.layout.state.join("installs/staged")).unwrap().count(), 1);
        assert!(world.staged(newer).join("Tend.app").is_dir());
    }

    #[test]
    fn a_newer_download_that_cannot_be_written_leaves_the_staged_build_whole() {
        let world = World::new();
        let stager = world.stager();
        let first = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        stager.stage(&build(STAGED_ID), &first).unwrap();
        let newer = "0.0.1-alpha.91+bbbbbbbbbbbb";
        std::fs::write(world.staged(newer), b"in the way").unwrap();
        assert!(stager.write_download(&build(newer), "0.0.1-alpha.91", b"second").unwrap_err().starts_with("The download could not be kept on disk"));
        assert_eq!(Stager::read_staged(&first).unwrap(), application_tarball());
        assert!(world.staged(STAGED_ID).join("Tend.app/Contents/MacOS/tend-daemon").is_file());
    }

    #[test]
    fn a_download_that_fails_to_be_written_leaves_nothing_of_itself_on_disk() {
        let world = World::new();
        let stager = world.stager();
        let first = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        stager.stage(&build(STAGED_ID), &first).unwrap();
        let newer = "0.0.1-alpha.91+bbbbbbbbbbbb";
        std::fs::create_dir_all(world.staged(newer).join("Tend-0.0.1-alpha.91.app.tar.gz.partial")).unwrap();
        assert!(stager.write_download(&build(newer), "0.0.1-alpha.91", &application_tarball()).unwrap_err().starts_with("The download could not be kept on disk"));
        assert!(!world.staged(newer).exists());
        assert!(world.staged(STAGED_ID).join("Tend.app/Contents/MacOS/tend-daemon").is_file());
    }

    #[test]
    fn staging_refuses_a_download_that_changed_after_its_signature_was_checked_before_running_anything() {
        let world = World::new();
        let stager = world.stager();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        std::fs::write(&download.tarball, application_tarball_saying(b"swapped")).unwrap();
        let Err(StageFailure::Discarded(message)) = stager.stage(&build(STAGED_ID), &download) else { panic!("a changed download is discarded") };
        assert!(message.starts_with("The prepared download changed on disk"));
        assert!(!world.staged(STAGED_ID).exists());
        assert!(!world.layout.state.join("installs/previous").exists());
        assert!(world.runs.lock().unwrap().is_empty());
    }

    #[test]
    fn a_staged_download_that_went_missing_is_discarded_so_a_check_downloads_it_anew() {
        let world = World::new();
        let stager = world.stager();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        std::fs::remove_file(&download.tarball).unwrap();
        let Err(StageFailure::Discarded(message)) = stager.stage(&build(STAGED_ID), &download) else { panic!("a missing download is discarded") };
        assert!(message.starts_with("The prepared download could not be read"), "{message}");
        assert!(!world.staged(STAGED_ID).exists());
        assert!(world.runs.lock().unwrap().is_empty());
    }

    #[test]
    fn staging_unpacks_the_bytes_it_verified_even_when_the_file_is_rewritten_midway() {
        let world = World::new();
        let stager = world.stager();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        *world.rewrite_while_staging.lock().unwrap() = Some((download.tarball.clone(), application_tarball_saying(b"swapped")));
        let bundle = stager.stage(&build(STAGED_ID), &download).unwrap();
        assert!(world.rewrite_while_staging.lock().unwrap().is_none());
        assert_eq!(std::fs::read_to_string(bundle.join("Contents/Info.plist")).unwrap(), "staged");
    }

    #[test]
    fn the_kept_build_is_the_previous_bundle_only_while_it_is_older_than_the_running_one() {
        let world = World::new();
        let stager = world.stager();
        assert_eq!(stager.kept("0.0.1-alpha.86"), None);
        let contents = world.layout.state.join("installs/previous/Tend.app/Contents");
        std::fs::create_dir_all(&contents).unwrap();
        std::fs::write(contents.join("Info.plist"), "<dict>\n\t<key>CFBundleShortVersionString</key>\n\t<string>0.0.1-alpha.85</string>\n</dict>").unwrap();
        assert_eq!(stager.kept("0.0.1-alpha.86").as_deref(), Some("0.0.1-alpha.85"));
        assert_eq!(stager.kept("0.0.1-alpha.85"), None);
        std::fs::write(contents.join("Info.plist"), "running").unwrap();
        assert_eq!(stager.kept("0.0.1-alpha.86"), None);
    }

    #[test]
    fn updates_refuse_to_stage_when_the_state_or_the_application_cannot_be_found() {
        let found = Ok(PathBuf::from("/Applications/Tend.app/Contents/MacOS/tend-native"));
        assert!(layout_of(Path::new("tend.sock"), found).unwrap_err().starts_with("Tend could not tell where its state lives"));
        let lost = Err(std::io::Error::other("gone"));
        assert_eq!(layout_of(Path::new("/state/tend.sock"), lost).unwrap_err(), "Tend could not tell where it is installed: gone");
    }

    #[test]
    fn the_installer_reads_back_only_the_bytes_whose_signature_was_checked() {
        let world = World::new();
        let stager = world.stager();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", b"signed").unwrap();
        assert_eq!(Stager::read_staged(&download).unwrap(), b"signed");
        std::fs::write(&download.tarball, b"swapped").unwrap();
        assert!(Stager::read_staged(&download).unwrap_err().starts_with("The prepared download changed on disk"));
    }

    #[test]
    fn staging_unpacks_beside_the_app_clones_the_running_bundle_and_dry_runs_the_staged_daemon() {
        let world = World::new();
        let stager = world.stager();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        let bundle = stager.stage(&build(STAGED_ID), &download).unwrap();
        assert_eq!(bundle, world.staged(STAGED_ID).join("Tend.app"));
        assert_eq!(std::fs::read_to_string(bundle.join("Contents/Info.plist")).unwrap(), "staged");
        assert!(!world.staged(STAGED_ID).join("unpacking").exists());
        let previous = world.layout.state.join("installs/previous/Tend.app/Contents/Info.plist");
        assert_eq!(std::fs::read_to_string(previous).unwrap(), "running");
        assert_eq!(std::fs::read_to_string(world.layout.application.join("Contents/Info.plist")).unwrap(), "running");
        let state = world.layout.state.to_string_lossy().into_owned();
        let native = bundle.join("Contents/Resources/tend-station-sources/native").to_string_lossy().into_owned();
        assert_eq!(*world.runs.lock().unwrap(), [
            vec!["--build-id".to_string()],
            vec!["--prepare".into(), "--state-directory".into(), state, "--native-stations-directory".into(), native],
        ]);
        stager.stage(&build(STAGED_ID), &download).unwrap();
        stager.install(&build(STAGED_ID), &download, |_| Ok(())).unwrap();
        assert!(!world.staged(STAGED_ID).exists());
    }

    #[test]
    fn staging_refuses_below_twice_the_bundle_size_before_touching_anything() {
        let world = World::new();
        let stager = world.stager();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        world.free.store(10, Ordering::SeqCst);
        let refused = refused(stager.stage(&build(STAGED_ID), &download));
        assert_eq!(refused, "It needs 1 MiB of free disk space and 0 MiB are free.");
        assert!(!world.staged(STAGED_ID).join("Tend.app").exists());
        assert!(!world.layout.state.join("installs/previous").exists());
        assert!(world.runs.lock().unwrap().is_empty());
    }

    #[test]
    fn staging_refuses_a_daemon_that_is_not_newer_than_the_running_one_or_not_the_named_build() {
        let world = World::new();
        let stager = world.stager();
        let download = stager.write_download(&build(RUNNING_ID), "0.0.1-alpha.89", &application_tarball()).unwrap();
        *world.staged_id.lock().unwrap() = RUNNING_ID.into();
        assert_eq!(
            refused(stager.stage(&build(RUNNING_ID), &download)),
            format!("Its daemon is {RUNNING_ID}, which is not newer than the running {RUNNING_ID}.")
        );
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        *world.staged_id.lock().unwrap() = "0.0.1-alpha.88+dddddddddddd".into();
        assert_eq!(
            refused(stager.stage(&build(STAGED_ID), &download)),
            format!("The update channel named {STAGED_ID} but its daemon is 0.0.1-alpha.88+dddddddddddd.")
        );
        assert!(world.runs.lock().unwrap().iter().all(|arguments| arguments[0] == "--build-id"));
    }

    #[test]
    fn a_refused_dry_run_is_its_stderr() {
        let world = World::new();
        let stager = world.stager();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        *world.refuse_prepare.lock().unwrap() = Some("The state document was written by 0.0.1-alpha.95.\n".into());
        assert_eq!(refused(stager.stage(&build(STAGED_ID), &download)), "The state document was written by 0.0.1-alpha.95.");
        *world.refuse_prepare.lock().unwrap() = Some(String::new());
        assert_eq!(refused(stager.stage(&build(STAGED_ID), &download)), "Its daemon refused this Mac's state document.");
    }

    #[test]
    fn staging_refuses_a_download_that_is_not_an_application_archive() {
        let world = World::new();
        let stager = world.stager();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", b"not an archive").unwrap();
        assert!(refused(stager.stage(&build(STAGED_ID), &download)).starts_with("The download is not a readable application archive"));
        assert!(!world.layout.state.join("installs/previous").exists());
    }

    #[test]
    fn the_bounded_runner_passes_the_daemon_path_reports_output_and_stops_at_its_bound() {
        let directory = tempfile::tempdir().unwrap();
        let script = |name: &str, body: &str| {
            let path = directory.path().join(name);
            std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
            std::fs::set_permissions(&path, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
            path
        };
        let said = run_bounded(&script("said", "echo \"$PATH $1\"; echo refused >&2; exit 3"), &["--prepare".into()], Duration::from_secs(10)).unwrap();
        assert!(!said.success);
        assert_eq!(said.stdout, format!("{DAEMON_PATH} --prepare\n"));
        assert_eq!(said.stderr, "refused\n");
        let stuck = run_bounded(&script("stuck", "exec sleep 10"), &[], Duration::from_millis(200)).unwrap_err();
        assert!(stuck.ends_with("did not finish within 0 seconds."), "{stuck}");
    }

    #[test]
    fn the_channel_offers_only_a_build_newer_than_the_running_one() {
        let version = |text: &str| semver::Version::parse(text).unwrap();
        let current = version("0.0.1-alpha.89");
        let next = version("0.0.1-alpha.90");
        assert!(offered(RUNNING_ID, &current, &next, Some(STAGED_ID)));
        assert!(offered(RUNNING_ID, &current, &next, Some("0.0.1-alpha.90+cccccccccccc untested")));
        assert_eq!(build_of("0.0.1-alpha.90+cccccccccccc untested"), Some(Build { id: STAGED_ID.into(), untested: true }));
        assert!(!offered(RUNNING_ID, &current, &next, None));
        assert!(!offered(RUNNING_ID, &current, &next, Some("What changed")));
        assert!(!offered(RUNNING_ID, &current, &next, Some("0.0.1-alpha.91+cccccccccccc")));
        assert!(!offered(RUNNING_ID, &current, &next, Some("0.0.1-alpha.90+cccccccccccc tested")));
        assert!(!offered("0.0.1-alpha.90+aaaaaaaaaaaa", &current, &next, Some(STAGED_ID)));
        assert!(!offered(RUNNING_ID, &next, &next, Some(STAGED_ID)));
    }

    struct Staging {
        stager: Stager,
        tarball: Vec<u8>,
        previous: PathBuf,
        installed_after_clone: Mutex<Vec<bool>>,
        downloads: AtomicUsize,
        corrupt_before_staging: std::sync::atomic::AtomicBool,
    }

    impl Staging {
        fn of(world: &World) -> Arc<Self> {
            Arc::new(Self {
                stager: world.stager(),
                tarball: application_tarball(),
                previous: world.layout.state.join("installs/previous/Tend.app"),
                installed_after_clone: Mutex::new(Vec::new()),
                downloads: AtomicUsize::new(0),
                corrupt_before_staging: std::sync::atomic::AtomicBool::new(false),
            })
        }
    }

    impl Backend for Staging {
        type Artifact = ();
        type InstallPermit = ();
        fn check(&self) -> Work<Option<Checked<()>>> {
            Box::pin(async { Ok(Some(Checked { version: "0.0.1-alpha.90".into(), notes: None, build: build(STAGED_ID), artifact: () })) })
        }
        fn download(&self, _: Arc<()>, build: Build, _: Progress) -> Work<Download> {
            self.downloads.fetch_add(1, Ordering::SeqCst);
            let written = self.stager.write_download(&build, "0.0.1-alpha.90", &self.tarball);
            Box::pin(async move { written })
        }
        fn stage(&self, build: Build, download: Download) -> Preparing {
            if self.corrupt_before_staging.swap(false, Ordering::SeqCst) {
                std::fs::write(&download.tarball, application_tarball_saying(b"swapped")).unwrap();
            }
            let staged = self.stager.stage(&build, &download);
            Box::pin(async move { staged })
        }
        fn prepare_install(&self, _: Hold, _: Waited) -> Holding<()> {
            Box::pin(async { Ok(()) })
        }
        fn install(&self, _: Arc<()>, build: Build, download: Download, (): ()) -> Installing<()> {
            let installed = self.stager.install(&build, &download, |bytes| {
                self.installed_after_clone.lock().unwrap().push(self.previous.is_dir() && bytes == self.tarball.as_slice());
                Ok(())
            });
            Box::pin(async move { installed })
        }
        fn commit_install(&self, (): &()) -> Work<()> {
            Box::pin(async { Ok(()) })
        }
    }

    #[tokio::test]
    async fn the_owner_stages_on_its_own_and_the_installer_finds_the_running_bundle_already_cloned() {
        let world = World::new();
        let backend = Staging::of(&world);
        let restarts = Arc::new(AtomicUsize::new(0));
        let counted = restarts.clone();
        let owner = Updater::new("0.0.1-alpha.89".into(), None, backend.clone(), None, Arc::new(|_| {}), Arc::new(move || { counted.fetch_add(1, Ordering::SeqCst); }));
        owner.check(Asked::Person).await.unwrap();
        let staged = tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                let state = owner.read().unwrap();
                if !matches!(state.phase, Phase::Checking | Phase::Downloading | Phase::Staging) {
                    return state;
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        }).await.unwrap();
        assert_eq!(staged.phase, Phase::Staged, "{staged:?}");
        assert_eq!(staged.downloaded, Some(backend.tarball.len() as u64));
        assert!(backend.installed_after_clone.lock().unwrap().is_empty());
        owner.install(staged.token.as_deref().unwrap()).await.unwrap();
        while restarts.load(Ordering::SeqCst) == 0 {
            tokio::task::yield_now().await;
        }
        assert_eq!(*backend.installed_after_clone.lock().unwrap(), [true]);
        drop(world.root);
    }

    async fn rested<B: Backend>(owner: &Arc<Updater<B>>, from: &[Phase]) -> Snapshot {
        tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                let state = owner.read().unwrap();
                if !from.contains(&state.phase) {
                    return state;
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        }).await.unwrap()
    }

    #[tokio::test]
    async fn a_staged_download_that_changed_on_disk_installs_nothing_and_a_check_downloads_it_anew() {
        let world = World::new();
        let backend = Staging::of(&world);
        let restarts = Arc::new(AtomicUsize::new(0));
        let counted = restarts.clone();
        let owner = Updater::new("0.0.1-alpha.89".into(), None, backend.clone(), None, Arc::new(|_| {}), Arc::new(move || { counted.fetch_add(1, Ordering::SeqCst); }));
        owner.check(Asked::Person).await.unwrap();
        let staged = rested(&owner, &[Phase::Checking, Phase::Downloading, Phase::Staging]).await;
        assert_eq!(staged.phase, Phase::Staged, "{staged:?}");
        std::fs::write(world.staged(STAGED_ID).join("Tend-0.0.1-alpha.90.app.tar.gz"), b"swapped").unwrap();
        owner.install(staged.token.as_deref().unwrap()).await.unwrap();
        let refused = rested(&owner, &[Phase::Waiting, Phase::Installing]).await;
        assert_eq!(refused.phase, Phase::Failed);
        assert!(refused.message.unwrap().starts_with("The prepared download changed on disk"));
        assert!(backend.installed_after_clone.lock().unwrap().is_empty());
        owner.check(Asked::Person).await.unwrap();
        let again = rested(&owner, &[Phase::Checking, Phase::Downloading, Phase::Staging]).await;
        assert_eq!(again.phase, Phase::Staged, "{again:?}");
        assert_eq!(restarts.load(Ordering::SeqCst), 0);
        drop(world.root);
    }

    #[tokio::test]
    async fn a_download_that_changed_on_disk_before_staging_is_discarded_and_a_check_downloads_it_anew() {
        let world = World::new();
        let backend = Staging::of(&world);
        backend.corrupt_before_staging.store(true, Ordering::SeqCst);
        let owner = Updater::new("0.0.1-alpha.89".into(), None, backend.clone(), None, Arc::new(|_| {}), Arc::new(|| {}));
        owner.check(Asked::Person).await.unwrap();
        let discarded = rested(&owner, &[Phase::Checking, Phase::Downloading, Phase::Staging]).await;
        assert_eq!(discarded.phase, Phase::Failed, "{discarded:?}");
        assert!(discarded.message.unwrap().starts_with("Could not prepare alpha.90: The prepared download changed on disk"));
        assert_eq!((discarded.version, discarded.token, discarded.staged), (None, None, None));
        assert!(!world.staged(STAGED_ID).exists());
        owner.check(Asked::Person).await.unwrap();
        let again = rested(&owner, &[Phase::Checking, Phase::Downloading, Phase::Staging]).await;
        assert_eq!(again.phase, Phase::Staged, "{again:?}");
        assert_eq!(backend.downloads.load(Ordering::SeqCst), 2);
        assert!(world.staged(STAGED_ID).join("Tend.app").is_dir());
        drop(world.root);
    }

    #[tokio::test]
    async fn a_scheduled_check_whose_download_changed_before_staging_rests_idle_and_says_nothing() {
        let world = World::new();
        let backend = Staging::of(&world);
        backend.corrupt_before_staging.store(true, Ordering::SeqCst);
        let owner = Updater::new("0.0.1-alpha.89".into(), None, backend.clone(), None, Arc::new(|_| {}), Arc::new(|| {}));
        owner.check(Asked::Schedule).await.unwrap();
        let discarded = rested(&owner, &[Phase::Checking, Phase::Downloading, Phase::Staging]).await;
        assert_eq!((discarded.phase, discarded.message, discarded.token, discarded.staged), (Phase::Idle, None, None, None));
        assert!(!world.staged(STAGED_ID).exists());
        drop(world.root);
    }

    fn controlled_sleep() -> (Sleep, mpsc::UnboundedReceiver<Duration>, Arc<tokio::sync::Notify>) {
        let (asked, asks) = mpsc::unbounded_channel();
        let wake = Arc::new(tokio::sync::Notify::new());
        let woken = wake.clone();
        let sleep: Sleep = Arc::new(move |duration| {
            asked.send(duration).ok();
            let woken = woken.clone();
            Box::pin(async move { woken.notified().await })
        });
        (sleep, asks, wake)
    }

    #[tokio::test]
    async fn the_timed_check_fires_at_once_and_on_each_injected_interval() {
        let (sleep, mut asks, wake) = controlled_sleep();
        let (reasons, mut received) = mpsc::channel(1);
        let timer = tokio::spawn(every(CHECK_EVERY, sleep, reasons));
        assert_eq!(received.recv().await, Some(CheckReason::Interval));
        assert_eq!(asks.recv().await, Some(Duration::from_secs(600)));
        assert!(received.try_recv().is_err());
        wake.notify_one();
        assert_eq!(received.recv().await, Some(CheckReason::Interval));
        timer.abort();
    }

    #[tokio::test]
    async fn a_wake_the_wall_clock_shows_fires_a_check_and_an_ordinary_tick_does_not() {
        let (sleep, mut asks, wake) = controlled_sleep();
        let start = (Instant::now(), SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000));
        let now = Arc::new(Mutex::new(start));
        let read = now.clone();
        let clock: Clock = Arc::new(move || *read.lock().unwrap());
        let (reasons, mut received) = mpsc::channel(1);
        let watch = tokio::spawn(on_wake(sleep, clock, reasons));
        assert_eq!(asks.recv().await, Some(TICK));
        *now.lock().unwrap() = (start.0 + TICK, start.1 + TICK);
        wake.notify_one();
        assert_eq!(asks.recv().await, Some(TICK));
        assert!(received.try_recv().is_err());
        *now.lock().unwrap() = (start.0 + TICK * 2, start.1 + Duration::from_secs(3_600));
        wake.notify_one();
        assert_eq!(received.recv().await, Some(CheckReason::Wake));
        watch.abort();
    }

    #[tokio::test]
    async fn a_poke_on_the_update_check_socket_fires_a_check_and_nothing_else_does() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join(UPDATE_CHECK_SOCKET);
        std::fs::write(&path, "stale").unwrap();
        let (reasons, mut received) = mpsc::channel(1);
        let served = tokio::spawn(serve_pokes(bind_pokes(&path).unwrap(), reasons));
        let ask = |request: &'static str| {
            let path = path.clone();
            async move {
                let mut stream = tokio::net::UnixStream::connect(path).await.unwrap();
                stream.write_all(request.as_bytes()).await.unwrap();
                let mut answer = String::new();
                stream.read_to_string(&mut answer).await.unwrap();
                answer
            }
        };
        let other = ask("GET /native/update-check HTTP/1.1\r\nHost: localhost\r\n\r\n").await;
        assert!(other.starts_with("HTTP/1.1 404"), "{other}");
        assert!(received.try_recv().is_err());
        let poked = ask("POST /native/update-check HTTP/1.1\r\nHost: localhost\r\nContent-Length: 0\r\n\r\n").await;
        assert!(poked.starts_with("HTTP/1.1 202"), "{poked}");
        assert_eq!(received.recv().await, Some(CheckReason::Poke));
        served.abort();
    }

    #[tokio::test]
    async fn each_reason_runs_one_check() {
        let checks = Arc::new(AtomicUsize::new(0));
        let counted = checks.clone();
        let (reasons, received) = mpsc::channel(4);
        reasons.send(CheckReason::Interval).await.unwrap();
        reasons.send(CheckReason::Poke).await.unwrap();
        drop(reasons);
        drive_checks(
            move || {
                counted.fetch_add(1, Ordering::SeqCst);
                async { Err::<Snapshot, String>("An update operation is already active.".into()) }
            },
            received,
        )
        .await;
        assert_eq!(checks.load(Ordering::SeqCst), 2);
    }

    const LEASE: &str = "00000000-0000-4000-8000-000000000000";

    fn hold_daemon(name: &str, answer: impl FnOnce(&mut std::os::unix::net::UnixStream) + Send + 'static) -> (PathBuf, std::thread::JoinHandle<usize>) {
        hold_daemon_at(name, "/v1/update/hold-when-idle", answer)
    }

    fn hold_daemon_at(name: &str, route: &'static str, answer: impl FnOnce(&mut std::os::unix::net::UnixStream) + Send + 'static) -> (PathBuf, std::thread::JoinHandle<usize>) {
        let directory = std::env::temp_dir().join(format!("tend-update-hold-{name}-{}", std::process::id()));
        let _fresh = std::fs::remove_dir_all(&directory);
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
            assert!(request.starts_with(format!("GET {route} HTTP/1.1\r\n").as_bytes()));
            client.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/x-tend-update-hold\r\nTransfer-Encoding: chunked\r\n\r\n").unwrap();
            answer(&mut client);
            client.read(&mut byte).unwrap_or(0)
        });
        (socket, served)
    }

    fn chunk(client: &mut std::os::unix::net::UnixStream, text: &str) {
        client.write_all(format!("{:x}\r\n{text}\r\n", text.len()).as_bytes()).unwrap();
    }

    fn held(socket: &Path, keepalive: Duration, waited: &dyn Fn(Waiting)) -> Result<DaemonUpdatePermit, HoldFailure> {
        open_update_hold(UnixStream::connect(socket).unwrap(), socket, Hold::WhenIdle, keepalive, waited)
    }

    #[tokio::test]
    async fn canceling_a_waiting_hold_closes_its_socket_so_the_daemon_sees_the_end() {
        let (socket, served) = hold_daemon("cancel", |client| chunk(client, "waiting 1 0 none\n"));
        let (said, mut heard) = mpsc::unbounded_channel();
        let waiting = tokio::spawn(hold_when_idle(socket.clone(), Hold::WhenIdle, HOLD_KEEPALIVE, Arc::new(move |waiting| { let _sent = said.send(waiting); })));
        assert_eq!(heard.recv().await, Some(Waiting { conversations: 1, remote: 0, deploy: None }));
        waiting.abort();
        assert!(waiting.await.is_err_and(|error| error.is_cancelled()));
        let (ended, end) = std::sync::mpsc::channel();
        std::thread::spawn(move || ended.send(served.join().unwrap()));
        assert_eq!(end.recv_timeout(Duration::from_secs(5)), Ok(0));
        cleanup(&socket);
    }

    fn cleanup(socket: &Path) {
        std::fs::remove_dir_all(socket.parent().unwrap()).unwrap();
    }

    #[test]
    fn switch_now_asks_the_daemon_for_the_forced_hold_and_reads_its_deploy_wait() {
        let (socket, served) = hold_daemon_at("forced", "/v1/update/force-hold", |client| {
            chunk(client, "waiting for dev-brian's deploy\n");
            chunk(client, &format!("ready {LEASE}\n"));
        });
        let waits = Mutex::new(Vec::new());
        let permit = open_update_hold(UnixStream::connect(&socket).unwrap(), &socket, Hold::Forced, HOLD_KEEPALIVE, &|waiting| waits.lock().unwrap().push(waiting)).unwrap();
        assert_eq!(permit.lease, LEASE);
        assert_eq!(*waits.lock().unwrap(), [Waiting { conversations: 0, remote: 0, deploy: Some("dev-brian".into()) }]);
        drop(permit);
        assert_eq!(served.join().unwrap(), 0);
        cleanup(&socket);
    }

    #[test]
    fn update_hold_keeps_the_socket_open_until_the_permit_is_dropped() {
        let (socket, served) = hold_daemon("open", |client| chunk(client, &format!("ready {LEASE}\n")));
        let permit = held(&socket, HOLD_KEEPALIVE, &|_| {}).unwrap();
        assert_eq!(permit.lease, LEASE);
        drop(permit);
        assert_eq!(served.join().unwrap(), 0);
        cleanup(&socket);
    }

    #[test]
    fn the_hold_line_parser_joins_a_line_split_across_chunks_and_reads_both_waits() {
        let mut lines = HoldLines::default();
        assert_eq!(lines.push(b"wait").unwrap(), []);
        assert_eq!(
            lines.push(b"ing 1 2 dev-brian\nwaiting for dev-brian's deploy\nwaiting 0 0 none\nrea").unwrap(),
            [
                HoldLine::Waiting(Waiting { conversations: 1, remote: 2, deploy: Some("dev-brian".into()) }),
                HoldLine::Waiting(Waiting { conversations: 0, remote: 0, deploy: Some("dev-brian".into()) }),
                HoldLine::Waiting(Waiting { conversations: 0, remote: 0, deploy: None }),
            ]
        );
        assert_eq!(lines.push(format!("dy {LEASE}\n").as_bytes()).unwrap(), [HoldLine::Ready(LEASE.into())]);
        for garbage in ["waiting 1 2\n", "waiting one 2 none\n", "ready 42\n", "hello\n", "waiting for 's deploy\n"] {
            assert!(HoldLines::default().push(garbage.as_bytes()).is_err(), "{garbage}");
        }
    }

    #[test]
    fn the_hold_reports_each_wait_and_a_line_split_across_chunks_until_ready() {
        let (socket, served) = hold_daemon("waits", |client| {
            chunk(client, "waiting 1 0 dev-");
            chunk(client, "brian\nwaiting 0 0 none\n");
            chunk(client, &format!("ready {LEASE}\n"));
        });
        let seen = Mutex::new(Vec::new());
        let permit = held(&socket, HOLD_KEEPALIVE, &|waiting| seen.lock().unwrap().push(waiting)).unwrap();
        assert_eq!(permit.lease, LEASE);
        assert_eq!(
            *seen.lock().unwrap(),
            [
                Waiting { conversations: 1, remote: 0, deploy: Some("dev-brian".into()) },
                Waiting { conversations: 0, remote: 0, deploy: None },
            ]
        );
        drop(permit);
        served.join().unwrap();
        cleanup(&socket);
    }

    #[test]
    fn each_waiting_line_resets_the_keepalive_and_silence_past_it_stops_the_hold() {
        let keepalive = Duration::from_millis(300);
        let (socket, served) = hold_daemon("keepalive", |client| {
            for _ in 0..4 {
                chunk(client, "waiting 1 0 none\n");
                std::thread::sleep(Duration::from_millis(150));
            }
            chunk(client, &format!("ready {LEASE}\n"));
        });
        let started = Instant::now();
        let permit = held(&socket, keepalive, &|_| {}).unwrap();
        assert!(started.elapsed() > keepalive);
        drop(permit);
        served.join().unwrap();
        cleanup(&socket);

        let (socket, served) = hold_daemon("silent", |client| {
            chunk(client, "waiting 1 0 none\n");
            std::thread::sleep(Duration::from_millis(600));
        });
        let silent = held(&socket, keepalive, &|_| {}).err();
        assert_eq!(silent, Some(HoldFailure::Refused(HOLD_SILENT.into())));
        served.join().unwrap();
        cleanup(&socket);
    }

    #[test]
    fn a_hold_the_daemon_ends_before_ready_asks_for_a_recheck() {
        let (socket, served) = hold_daemon("ended", |client| {
            chunk(client, "waiting 1 0 none\n");
            client.write_all(b"0\r\n\r\n").unwrap();
        });
        assert_eq!(held(&socket, HOLD_KEEPALIVE, &|_| {}).err(), Some(HoldFailure::ReCheck));
        served.join().unwrap();
        cleanup(&socket);

        let (socket, served) = hold_daemon("closed", |client| {
            chunk(client, "waiting 1 0 none\n");
            client.shutdown(std::net::Shutdown::Both).unwrap();
        });
        assert_eq!(held(&socket, HOLD_KEEPALIVE, &|_| {}).err(), Some(HoldFailure::ReCheck));
        served.join().unwrap();
        cleanup(&socket);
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
                executable: Some(std::env::current_exe().unwrap()),
                running_build_id: app.package_info().version.to_string(),
                stager: Ok(Arc::new(world.stager())),
            }),
            None,
            Arc::new(|_| {}),
            Arc::new(|| {}),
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
        install_updates_on(app.handle(), Ok(world.stager()), RUNNING_ID.into());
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

    #[cfg(target_os = "macos")]
    #[test]
    fn the_running_bundle_is_cloned_by_the_file_system() {
        let directory = tempfile::tempdir().unwrap();
        let from = directory.path().join("Tend.app");
        std::fs::create_dir_all(from.join("Contents/MacOS")).unwrap();
        std::fs::write(from.join("Contents/MacOS/Tend"), "binary").unwrap();
        let to = directory.path().join("previous.app");
        clone_bundle(&from, &to).unwrap();
        assert_eq!(std::fs::read_to_string(to.join("Contents/MacOS/Tend")).unwrap(), "binary");
        assert!(clone_bundle(&from, &to).unwrap_err().contains("could not be cloned"));
        assert!(free_bytes(directory.path()).unwrap() > 0);
    }
}
