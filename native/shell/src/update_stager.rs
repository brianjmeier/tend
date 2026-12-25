use crate::http_head::{header_end, parse_response_head};
use crate::place::DAEMON_UNIT;
use crate::updater::{Build, Download, InstallFailure, StageFailure, is_newer_build};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::ffi::CString;
use std::fs::File;
use std::io::{Read, Write};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

mod shape;
mod swap;

pub use shape::{BUILD_FILE, BuildDocument, LINUX_TOP, Shape, WINDOW, build_document, copy_tree, user_install};

const BUILD_ID_BOUND: Duration = Duration::from_secs(60);
pub const HEALTH_BOUND: Duration = Duration::from_secs(3);
const PREPARE_BOUND: Duration = Duration::from_secs(10 * 60);
pub const DAEMON_PATH: &str = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";
pub const APP: &str = "Tend.app";
const DAEMON: &str = "tend-daemon";
const ANSWER_CAP: usize = 64 * 1024;
const UNPACKED_CAP: u64 = 4 * 1024 * 1024 * 1024;
pub const MIB: u64 = 1024 * 1024;

#[derive(Clone, Debug)]
pub struct Layout {
    pub shape: Shape,
    pub data: PathBuf,
    pub application: PathBuf,
    pub executable: PathBuf,
}

pub fn main_pid(shown: &str) -> Option<u32> {
    shown.lines().find_map(|line| line.strip_prefix("MainPID=")?.parse().ok()).filter(|pid| *pid > 0)
}

fn supervised_pid(unit: &Ran) -> Result<u32, String> {
    if !unit.success {
        return Err(format!("systemctl could not find the Tend user service: {}", said(&unit.stderr, &unit.stdout)));
    }
    if !unit.stdout.lines().any(|line| line == "Restart=always") {
        return Err("The Tend user service needs Restart=always to start the new daemon.".into());
    }
    main_pid(&unit.stdout).ok_or_else(|| "The Tend user service has no running daemon.".to_string())
}

impl Layout {
    fn staged_root(&self) -> PathBuf {
        self.data.join("installs").join("staged")
    }
    fn previous(&self) -> PathBuf {
        match self.shape {
            Shape::MacBundle => self.data.join("installs").join("previous").join(APP),
            Shape::LinuxDirectory => {
                let mut name = self.application.as_os_str().to_os_string();
                name.push(".previous");
                PathBuf::from(name)
            }
        }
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
pub type RunningBuildId = Arc<dyn Fn() -> Result<String, RunningBuildFailure> + Send + Sync>;
pub type Exchange = Arc<dyn Fn(&Path, &Path) -> Result<(), String> + Send + Sync>;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RunningBuildFailure {
    Unconnected(PathBuf, std::io::ErrorKind),
    NoAnswer(Duration),
    Unanswered,
    Status(u16),
    Undecodable(String),
    Identity(&'static str, String),
    NoBuild,
}

impl std::fmt::Display for RunningBuildFailure {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("The running daemon's health read failed: ")?;
        match self {
            Self::Unconnected(socket, kind) => write!(formatter, "could not connect to {}: {kind}.", socket.display()),
            Self::NoAnswer(bound) => write!(formatter, "no answer within {} s.", bound.as_secs_f64()),
            Self::Unanswered => formatter.write_str("the connection closed without a whole answer."),
            Self::Status(status) => write!(formatter, "status {status}."),
            Self::Undecodable(error) => write!(formatter, "the health answer did not decode: {error}."),
            Self::Identity(field, value) => write!(formatter, "identity rejected: {field}={value}."),
            Self::NoBuild => formatter.write_str("the health answer names no build."),
        }
    }
}

pub type Behind = Arc<dyn Fn() -> Option<String> + Send + Sync>;

#[derive(Clone)]
pub struct StageIo {
    // The data's build, while this copy is older and so runs no daemon to ask or to stop.
    pub behind: Behind,
    pub free_bytes: FreeBytes,
    pub clone_bundle: CloneBundle,
    pub run: Run,
    pub running_build_id: RunningBuildId,
    pub exchange: Exchange,
    pub process_executable: Arc<dyn Fn(u32) -> Result<PathBuf, String> + Send + Sync>,
}

pub struct Stager {
    pub layout: Layout,
    io: StageIo,
}

const PREPARED_MARK: &str = "prepared";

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

    pub fn behind(&self) -> Option<String> {
        (self.io.behind)()
    }

    pub fn is_behind(&self) -> bool {
        self.behind().is_some()
    }

    pub fn check_restart(&self) -> Result<(), String> {
        self.check_restart_with(self.is_behind())
    }

    pub fn check_restart_with(&self, behind: bool) -> Result<(), String> {
        if self.layout.shape == Shape::MacBundle {
            return Ok(());
        }
        if behind {
            return swap::check_exchange(&self.layout, &self.io.exchange);
        }
        let args = ["--user", "show", "--no-pager", "--property=MainPID,Restart", DAEMON_UNIT].map(String::from);
        let status = (self.io.run)(Path::new("systemctl"), &args, HEALTH_BOUND)?;
        let pid = supervised_pid(&status)?;
        let supervised = (self.io.process_executable)(pid)?;
        let expected = self.layout.shape.daemon(&self.layout.application);
        if supervised != expected {
            let folder = self.layout.shape.application_of(&supervised).unwrap_or(supervised);
            return Err(format!("Tend's daemon runs from the copy in {}. Open that copy to update it.", folder.display()));
        }
        swap::check_exchange(&self.layout, &self.io.exchange)
    }

    fn directory(&self, build: &Build) -> PathBuf {
        self.layout.staged_root().join(&build.id)
    }

    pub fn write_download(&self, build: &Build, version: &str, bytes: &[u8]) -> Result<Download, String> {
        let directory = self.directory(build);
        self.write_into(&directory, version, bytes).inspect_err(|_| {
            if let Err(message) = remove_tree(&directory) {
                eprintln!("[tend] the unwritten download stays: {message}");
            }
        })
    }

    fn write_into(&self, directory: &Path, version: &str, bytes: &[u8]) -> Result<Download, String> {
        let unwritable = |error: std::io::Error| format!("The download could not be kept on disk: {error}");
        std::fs::create_dir_all(directory).map_err(unwritable)?;
        let name = self.layout.shape.tarball(version);
        let tarball = directory.join(&name);
        let partial = directory.join(format!("{name}.partial"));
        let mut file = File::create(&partial).map_err(unwritable)?;
        file.write_all(bytes).map_err(unwritable)?;
        file.sync_all().map_err(unwritable)?;
        std::fs::rename(&partial, &tarball).map_err(unwritable)?;
        let size = std::fs::metadata(&tarball).map_err(unwritable)?.len();
        Ok(Download { tarball, bytes: size, sha256: Sha256::digest(bytes).into() })
    }

    pub fn drop_staged(&self) -> Result<(), String> {
        remove_tree(&self.layout.staged_root())
    }

    fn keep_only(&self, build: &Build, and_prepared: bool) -> Result<(), String> {
        let root = self.layout.staged_root();
        let unreadable = |error: std::io::Error| format!("{} could not be read: {error}", root.display());
        let entries = match std::fs::read_dir(&root) {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(error) => return Err(unreadable(error)),
        };
        for entry in entries {
            let path = entry.map_err(unreadable)?.path();
            let ready = and_prepared && path.join(PREPARED_MARK).is_file();
            if path.file_name() != Some(std::ffi::OsStr::new(&build.id)) && !ready {
                remove_tree(&path)?;
            }
        }
        Ok(())
    }

    pub fn stage(&self, build: &Build, download: &Download) -> Result<PathBuf, StageFailure> {
        let tarball = Self::read_staged(download).map_err(|message| {
            if let Err(stays) = remove_tree(&self.directory(build)) {
                eprintln!("[tend] the discarded download stays: {stays}");
            }
            StageFailure::Discarded(message)
        })?;
        let staged = self.stage_verified(build, &tarball).and_then(|bundle| {
            let mark = self.directory(build).join(PREPARED_MARK);
            std::fs::write(&mark, b"").map(|()| bundle).map_err(|error| StageFailure::Refused(format!("{} could not be written: {error}", mark.display())))
        });
        if let Err(message) = self.keep_only(build, staged.is_err()) {
            eprintln!("[tend] an earlier update stays on disk: {message}");
        }
        staged
    }

    pub fn room_to_download(&self) -> Result<(), String> {
        let state = self.layout.data.join("state");
        let needed = tree_size(&self.layout.application)?.saturating_mul(3).saturating_add(tree_size(&state)?);
        let free = (self.io.free_bytes)(&self.layout.data)?;
        if free < needed {
            return Err(format!("It needs {} MiB of free disk space and {} MiB are free.", needed.div_ceil(MIB), free / MIB));
        }
        Ok(())
    }

    fn stage_verified(&self, build: &Build, tarball: &[u8]) -> Result<PathBuf, StageFailure> {
        let refused = StageFailure::Refused;
        let bundle = self.unpack(build, tarball).map_err(refused)?;
        let daemon = self.layout.shape.daemon(&bundle);
        let identity = (self.io.run)(&daemon, &["--version".into()], BUILD_ID_BOUND).map_err(refused)?;
        if !identity.success {
            return Err(refused(said(&identity.stderr, "Its daemon did not say which build it is.")));
        }
        let staged = identity.stdout.trim();
        if staged != build.id {
            return Err(refused(format!("The update channel named {} but its daemon is {staged}.", build.id)));
        }
        let running = if self.is_behind() {
            self.layout.shape.own_build(&self.layout.application).map_err(refused)?
        } else {
            (self.io.running_build_id)().map_err(|failure| refused(failure.to_string()))?
        };
        if !is_newer_build(&running, staged) {
            return Err(refused(format!("Its daemon is {staged}, which is not newer than the running {running}.")));
        }
        self.prepare(&bundle).map_err(StageFailure::DryRun)?;
        if self.layout.shape == Shape::LinuxDirectory {
            if build_document(&self.layout.application).map_err(refused)?.build != running {
                return Err(refused("The installed folder and the running daemon have different builds. Restart Tend first.".into()));
            }
            swap::check_exchange(&self.layout, &self.io.exchange).map_err(refused)?;
        }
        Ok(bundle)
    }

    fn keep_running_app(&self) -> Result<(), String> {
        if self.is_behind() {
            // This older copy wrote none of the kept state, so it never replaces the app an earlier update kept.
            return Ok(());
        }
        let previous = self.layout.previous();
        let beside = |word: &str| previous.with_file_name(format!(".{word}-{}", previous.file_name().map_or_else(String::new, |name| name.to_string_lossy().into_owned())));
        let incoming = beside("incoming");
        if let Some(parent) = previous.parent() {
            std::fs::create_dir_all(parent).map_err(|error| format!("{} could not be made: {error}", parent.display()))?;
        }
        remove_tree(&incoming)?;
        if let Err(message) = (self.io.clone_bundle)(&self.layout.application, &incoming) {
            remove_tree(&incoming)?;
            return Err(message);
        }
        if previous.exists() {
            (self.io.exchange)(&incoming, &previous)?;
            return remove_tree(&incoming);
        }
        std::fs::rename(&incoming, &previous).map_err(|error| format!("{} could not be moved to {}: {error}", incoming.display(), previous.display()))
    }

    fn unpack(&self, build: &Build, tarball: &[u8]) -> Result<PathBuf, String> {
        let shape = self.layout.shape;
        let directory = self.directory(build);
        let size = unpacked_size(tarball)?;
        shape.check_archive(tarball)?;
        let unpacking = directory.join("unpacking");
        let bundle = directory.join(shape.top());
        remove_tree(&unpacking)?;
        remove_tree(&bundle)?;
        let free = (self.io.free_bytes)(&self.layout.data)?;
        if free < size.saturating_mul(2) {
            return Err(format!(
                "It needs {} MiB of free disk space and {} MiB are free.",
                size.saturating_mul(2).div_ceil(MIB),
                free / MIB
            ));
        }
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
        if !shape.is_top(application) {
            return Err("The download holds no single application.".into());
        }
        std::fs::rename(application, &bundle).map_err(|error| format!("The unpacked application could not be kept: {error}"))?;
        remove_tree(&unpacking)?;
        shape.check_bundle(&bundle, build, &self.layout.application)?;
        Ok(bundle)
    }

    fn prepare(&self, bundle: &Path) -> Result<(), String> {
        let daemon = self.layout.shape.daemon(bundle);
        let sdk = self.layout.shape.sdk(&self.layout.application);
        let args = [
            "--prepare".into(),
            "--under".into(),
            self.layout.data.to_string_lossy().into_owned(),
            "--against".into(),
            sdk.to_string_lossy().into_owned(),
        ];
        let prepared = (self.io.run)(&daemon, &args, PREPARE_BOUND)?;
        if !prepared.success {
            return Err(said(&prepared.stderr, "Its daemon refused this Mac's kept state."));
        }
        Ok(())
    }

    pub fn read_staged(download: &Download) -> Result<Vec<u8>, String> {
        let bytes = std::fs::read(&download.tarball).map_err(|error| format!("The prepared download could not be read: {error}. Nothing was installed; check again to download it anew."))?;
        if <[u8; 32]>::from(Sha256::digest(&bytes)) != download.sha256 {
            return Err(CHANGED_ON_DISK.into());
        }
        Ok(bytes)
    }

    pub fn kept(&self, current: &str) -> Option<String> {
        let slot = match self.layout.shape {
            Shape::MacBundle => self.layout.previous(),
            Shape::LinuxDirectory => swap::rollback_slot(&self.layout)?,
        };
        let build = self.layout.shape.own_build(&slot).ok()?;
        is_newer_build(&build, current).then_some(build)
    }

    // The updater plugin replaces a Mac bundle; on Linux it knows only AppImage, deb and rpm, so Tend swaps its own folder.
    pub fn install(&self, build: &Build, download: &Download, replace_mac_bundle: impl FnOnce(&[u8]) -> Result<(), String>) -> Result<(), InstallFailure> {
        let bytes = Self::read_staged(download).map_err(InstallFailure::Untouched)?;
        // Both the person's folder and the unpacked daemon can change between staging and Refresh.
        let bundle = self.unpack(build, &bytes).map_err(InstallFailure::Untouched)?;
        self.prepare(&bundle).map_err(InstallFailure::Untouched)?;
        match self.layout.shape {
            Shape::MacBundle => {
                self.keep_running_app().map_err(InstallFailure::Untouched)?;
                replace_mac_bundle(&bytes).map_err(InstallFailure::Incomplete)?;
            }
            Shape::LinuxDirectory => swap::swap_in(&self.layout, &self.io.exchange, &bundle, build)?,
        }
        if let Err(message) = remove_tree(&self.directory(build)) {
            eprintln!("[tend] the installed update's staged copy stays: {message}");
        }
        Ok(())
    }
}

fn tree_size(path: &Path) -> Result<u64, String> {
    let unread = |error: std::io::Error| format!("{} could not be measured: {error}", path.display());
    let meta = match std::fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(0),
        Err(error) => return Err(unread(error)),
    };
    if !meta.is_dir() {
        return Ok(meta.len());
    }
    let mut total = 0u64;
    for entry in std::fs::read_dir(path).map_err(unread)? {
        total = total.saturating_add(tree_size(&entry.map_err(unread)?.path())?);
    }
    Ok(total)
}

fn free_bytes(path: &Path) -> Result<u64, String> {
    let unreadable = || format!("The free space on {} could not be read: {}", path.display(), std::io::Error::last_os_error());
    let name = CString::new(path.as_os_str().as_bytes()).map_err(|_| unreadable())?;
    let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
    if unsafe { libc::statvfs(name.as_ptr(), &mut stat) } != 0 {
        return Err(unreadable());
    }
    #[allow(clippy::useless_conversion, reason = "f_bavail is u32 on macOS and u64 on 64-bit Linux")]
    let available = u64::from(stat.f_bavail);
    #[allow(clippy::useless_conversion, reason = "f_frsize width varies across Unix targets")]
    let block = u64::from(stat.f_frsize);
    Ok(available.saturating_mul(block))
}

fn clone_bundle(from: &Path, to: &Path) -> Result<(), String> {
    crate::platform::clone_bundle(from, to)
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

fn daemon_path() -> String {
    crate::platform::daemon_path()
}

pub fn run_bounded(program: &Path, arguments: &[String], bound: Duration) -> Result<Ran, String> {
    let mut child = Command::new(program)
        .args(arguments)
        .env("PATH", daemon_path())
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

pub fn is_build_identity(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value.chars().all(|character| character.is_ascii_alphanumeric() || "._+-".contains(character))
        && value.chars().next().is_some_and(|first| first.is_ascii_alphanumeric())
}

#[derive(Deserialize)]
struct Health {
    status: String,
    build: Option<String>,
}

fn lost(bound: Duration) -> impl Fn(std::io::Error) -> RunningBuildFailure {
    move |error| match error.kind() {
        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut => RunningBuildFailure::NoAnswer(bound),
        _ => RunningBuildFailure::Unanswered,
    }
}

fn health_answer(socket_path: &Path, bound: Duration) -> Result<(u16, Vec<u8>), RunningBuildFailure> {
    let mut stream = UnixStream::connect(socket_path).map_err(|error| RunningBuildFailure::Unconnected(socket_path.to_path_buf(), error.kind()))?;
    stream.set_read_timeout(Some(bound)).map_err(lost(bound))?;
    stream.set_write_timeout(Some(bound)).map_err(lost(bound))?;
    stream.write_all(b"GET /v1/health HTTP/1.1\r\nHost: tend.local\r\nConnection: close\r\n\r\n").map_err(lost(bound))?;
    let mut held = Vec::new();
    let mut chunk = [0u8; 4096];
    let head = loop {
        if header_end(&held).is_some() {
            break parse_response_head(&held).map_err(|_| RunningBuildFailure::Unanswered)?;
        }
        let read = stream.read(&mut chunk).map_err(lost(bound))?;
        if read == 0 || held.len() > ANSWER_CAP {
            return Err(RunningBuildFailure::Unanswered);
        }
        held.extend_from_slice(&chunk[..read]);
    };
    let length = head.content_length.and_then(|length| usize::try_from(length).ok()).filter(|length| *length <= ANSWER_CAP).ok_or(RunningBuildFailure::Unanswered)?;
    let mut body = held.split_off(head.body_start);
    while body.len() < length {
        let read = stream.read(&mut chunk).map_err(lost(bound))?;
        if read == 0 {
            return Err(RunningBuildFailure::Unanswered);
        }
        body.extend_from_slice(&chunk[..read]);
    }
    body.truncate(length);
    Ok((head.status, body))
}

pub fn running_build_id(socket_path: &Path, bound: Duration) -> Result<String, RunningBuildFailure> {
    let (status, body) = health_answer(socket_path, bound)?;
    if status != 200 {
        return Err(RunningBuildFailure::Status(status));
    }
    let health: Health = serde_json::from_slice(&body).map_err(|error| RunningBuildFailure::Undecodable(error.to_string()))?;
    if health.status != "ready" {
        return Err(RunningBuildFailure::Identity("status", health.status));
    }
    let build = health.build.ok_or(RunningBuildFailure::NoBuild)?;
    if !is_build_identity(&build) {
        return Err(RunningBuildFailure::Identity("build", build));
    }
    Ok(build)
}

pub fn process_executable(pid: u32) -> Result<PathBuf, String> {
    std::fs::read_link(format!("/proc/{pid}/exe")).map_err(|e| format!("Could not verify daemon {pid}: {e}"))
}

pub fn system_stage_io(socket_path: PathBuf) -> StageIo {
    StageIo {
        behind: Arc::new(|| None),
        free_bytes: Arc::new(free_bytes),
        clone_bundle: Arc::new(clone_bundle),
        run: Arc::new(run_bounded),
        running_build_id: Arc::new(move || running_build_id(&socket_path, HEALTH_BOUND)),
        process_executable: Arc::new(process_executable),
        exchange: Arc::new(crate::platform::exchange),
    }
}

pub fn layout_of(data: &Path, executable: Result<PathBuf, std::io::Error>) -> Result<Layout, String> {
    if !data.is_absolute() {
        return Err(format!("Tend could not tell where its data lives from {}.", data.display()));
    }
    let executable = executable.map_err(|error| format!("Tend could not tell where it is installed: {error}"))?;
    let shape = Shape::HOST;
    let application = shape.application_of(&executable)?;
    Ok(Layout { shape, data: data.to_path_buf(), application, executable })
}
#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, reason = "a test stops at the line whose setup failed")]
pub(crate) mod fixture {
    use super::*;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicU64, Ordering};

    pub const STAGED_ID: &str = "0.0.1-alpha.90+cccccccccccc";
    pub const RUNNING_ID: &str = "0.0.1-alpha.89+aaaaaaaaaaaa";

    pub fn application_tarball() -> Vec<u8> {
        application_tarball_saying(b"staged")
    }

    pub fn application_tarball_saying(info: &[u8]) -> Vec<u8> {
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

    pub use crate::daemon_start::launchd::IDENTIFIER;

    pub enum Entry<'a> {
        Folder(&'a str),
        File(&'a str, u32, &'a [u8]),
        Link(&'a str, &'a str),
        Escaping(&'a str),
    }

    pub fn tarball_of(entries: &[Entry]) -> Vec<u8> {
        let mut builder = tar::Builder::new(flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast()));
        for entry in entries {
            let mut header = tar::Header::new_gnu();
            match entry {
                Entry::Folder(path) => {
                    header.set_entry_type(tar::EntryType::Directory);
                    header.set_mode(0o755);
                    header.set_size(0);
                    header.set_cksum();
                    builder.append_data(&mut header, path, std::io::empty()).unwrap();
                }
                Entry::File(path, mode, body) => {
                    header.set_size(body.len() as u64);
                    header.set_mode(*mode);
                    header.set_cksum();
                    builder.append_data(&mut header, path, *body).unwrap();
                }
                Entry::Link(path, target) => {
                    header.set_entry_type(tar::EntryType::Symlink);
                    header.set_mode(0o777);
                    header.set_size(0);
                    builder.append_link(&mut header, path, target).unwrap();
                }
                Entry::Escaping(path) => {
                    header.as_old_mut().name[..path.len()].copy_from_slice(path.as_bytes());
                    header.set_mode(0o644);
                    header.set_size(0);
                    header.set_cksum();
                    builder.append(&header, std::io::empty()).unwrap();
                }
            }
        }
        builder.into_inner().unwrap().finish().unwrap()
    }

    pub fn build_json(identifier: &str, build: &str) -> String {
        let version = build.split('+').next().unwrap();
        serde_json::json!({ "name": "Tend", "identifier": identifier, "version": version, "build": build }).to_string()
    }

    pub fn linux_entries<'a>(document: &'a str, window: &'a [u8]) -> Vec<Entry<'a>> {
        vec![
            Entry::Folder("Tend"),
            Entry::Folder("Tend/bin"),
            Entry::File("Tend/bin/tend-window", 0o755, window),
            Entry::File("Tend/bin/tend-daemon", 0o755, b"#!/bin/sh\n"),
            Entry::Folder("Tend/share/tend"),
            Entry::File("Tend/share/tend/build.json", 0o644, document.as_bytes()),
            Entry::File("Tend/share/tend/code/sdk.ts", 0o644, b"export {}\n"),
        ]
    }

    pub fn linux_tarball(build: &str) -> Vec<u8> {
        let document = build_json(IDENTIFIER, build);
        tarball_of(&linux_entries(&document, b"new window"))
    }

    pub type Rewrite = (PathBuf, Vec<u8>);

    pub struct World {
        pub root: tempfile::TempDir,
        pub layout: Layout,
        pub runs: Arc<Mutex<Vec<Vec<String>>>>,
        pub free: Arc<AtomicU64>,
        pub staged_id: Arc<Mutex<String>>,
        pub refuse_prepare: Arc<Mutex<Option<String>>>,
        pub rewrite_while_staging: Arc<Mutex<Option<Rewrite>>>,
    }

    impl World {
        pub fn new() -> Self {
            let root = tempfile::tempdir().unwrap();
            let application = root.path().join("Applications").join(APP);
            std::fs::create_dir_all(application.join("Contents")).unwrap();
            std::fs::write(application.join("Contents").join("Info.plist"), "running").unwrap();
            let data = root.path().join("data");
            std::fs::create_dir_all(&data).unwrap();
            let executable = application.join("Contents").join("MacOS").join("tend-window");
            Self::of(root, Layout { shape: Shape::MacBundle, data, executable, application })
        }

        pub fn linux() -> Self {
            let root = tempfile::tempdir().unwrap();
            let home = root.path().canonicalize().unwrap().join("home");
            let application = home.join(".local/lib/dev.tend/app");
            std::fs::create_dir_all(application.join("bin")).unwrap();
            std::fs::create_dir_all(application.join("share/tend/code")).unwrap();
            for (program, body) in [(WINDOW, "running window"), (DAEMON, "#!/bin/sh\n")] {
                std::fs::write(application.join("bin").join(program), body).unwrap();
                std::fs::set_permissions(application.join("bin").join(program), std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
            }
            std::fs::write(application.join("share/tend").join(BUILD_FILE), build_json(IDENTIFIER, RUNNING_ID)).unwrap();
            let data = home.join(".local/share/dev.tend");
            std::fs::create_dir_all(&data).unwrap();
            let executable = application.join("bin").join(WINDOW);
            Self::of(root, Layout { shape: Shape::LinuxDirectory, data, executable, application })
        }

        fn of(root: tempfile::TempDir, layout: Layout) -> Self {
            Self {
                layout,
                root,
                runs: Arc::new(Mutex::new(Vec::new())),
                free: Arc::new(AtomicU64::new(u64::MAX)),
                staged_id: Arc::new(Mutex::new(STAGED_ID.into())),
                refuse_prepare: Arc::new(Mutex::new(None)),
                rewrite_while_staging: Arc::new(Mutex::new(None)),
            }
        }

        pub fn stager(&self) -> Stager {
            let runs = self.runs.clone();
            let free = self.free.clone();
            let staged_id = self.staged_id.clone();
            let refuse_prepare = self.refuse_prepare.clone();
            let rewrite = self.rewrite_while_staging.clone();
            let shape = self.layout.shape;
            let daemon = shape.daemon(&self.layout.application);
            let clone_bundle: CloneBundle = match shape {
                Shape::MacBundle => Arc::new(|from: &Path, to: &Path| {
                    std::fs::create_dir_all(to.join("Contents")).map_err(|error| error.to_string())?;
                    std::fs::copy(from.join("Contents").join("Info.plist"), to.join("Contents").join("Info.plist"))
                        .map(|_| ())
                        .map_err(|error| error.to_string())
                }),
                Shape::LinuxDirectory => Arc::new(copy_tree),
            };
            Stager::new(self.layout.clone(), StageIo {
                behind: Arc::new(|| None),
                free_bytes: Arc::new(move |_| {
                    if let Some((path, bytes)) = rewrite.lock().unwrap().take() {
                        std::fs::write(path, bytes).unwrap();
                    }
                    Ok(free.load(Ordering::SeqCst))
                }),
                clone_bundle,
                process_executable: Arc::new(move |_| Ok(daemon.clone())),
                run: Arc::new(move |program, arguments, _| {
                    if program == Path::new("systemctl") {
                        return Ok(Ran { success: true, stdout: "Restart=always\nMainPID=1234".into(), stderr: String::new() });
                    }
                    assert!(program.ends_with(shape.daemon(Path::new(shape.top()))) && program.is_file(), "{program:?}");
                    runs.lock().unwrap().push(arguments.to_vec());
                    if arguments[0] == "--version" {
                        return Ok(Ran { success: true, stdout: format!("{}\n", staged_id.lock().unwrap()), stderr: String::new() });
                    }
                    Ok(match refuse_prepare.lock().unwrap().clone() {
                        Some(stderr) => Ran { success: false, stdout: String::new(), stderr },
                        None => Ran { success: true, stdout: "opens as it is\n".into(), stderr: String::new() },
                    })
                }),
                running_build_id: Arc::new(|| Ok(RUNNING_ID.into())),
                exchange: Arc::new(crate::platform::exchange),
            })
        }
        pub fn staged(&self, id: &str) -> PathBuf {
            self.layout.data.join("installs").join("staged").join(id)
        }
    }

    pub fn build(id: &str) -> Build {
        Build { id: id.into(), untested: false }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, reason = "a test stops at the line whose setup failed")]
mod tests {
    use super::*;
    use super::fixture::*;
    use crate::update_choice::{Offers, Standing};
    use crate::updater::{Asked, Backend, Checked, Hold, Holding, Installing, Phase, Port, Preparing, Progress, Snapshot, Updater, Waited, Work};
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn refused(staged: Result<PathBuf, StageFailure>) -> String {
        match staged {
            Err(StageFailure::Refused(message)) => message,
            other => panic!("staging was not refused: {other:?}"),
        }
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
        assert!(world.staged(STAGED_ID).join(APP).is_dir());
        *world.staged_id.lock().unwrap() = newer.into();
        stager.stage(&build(newer), &second).unwrap();
        assert!(!world.staged(STAGED_ID).exists());
        assert_eq!(std::fs::read_dir(world.layout.data.join("installs/staged")).unwrap().count(), 1);
        assert!(world.staged(newer).join(APP).is_dir());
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
        assert!(!world.layout.data.join("installs/previous").exists());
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
        let contents = world.layout.data.join("installs/previous/Tend.app/Contents");
        std::fs::create_dir_all(&contents).unwrap();
        std::fs::write(contents.join("Info.plist"), "<dict>\n\t<key>TendBuild</key>\n\t<string>0.0.1-alpha.85+bbbbbbbbbbbb</string>\n</dict>").unwrap();
        assert_eq!(stager.kept("0.0.1-alpha.86").as_deref(), Some("0.0.1-alpha.85+bbbbbbbbbbbb"));
        assert_eq!(stager.kept("0.0.1-alpha.85"), None);
        std::fs::write(contents.join("Info.plist"), "running").unwrap();
        assert_eq!(stager.kept("0.0.1-alpha.86"), None);
    }

    #[test]
    fn updates_refuse_to_stage_when_the_state_or_the_application_cannot_be_found() {
        let found = Ok(PathBuf::from("/Applications/Tend.app/Contents/MacOS/tend-window"));
        assert!(layout_of(Path::new("dev.tend"), found).unwrap_err().starts_with("Tend could not tell where its data lives"));
        let lost = Err(std::io::Error::other("gone"));
        assert_eq!(layout_of(Path::new("/data"), lost).unwrap_err(), "Tend could not tell where it is installed: gone");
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
    fn staging_unpacks_beside_the_app_and_dry_runs_the_staged_daemon_and_only_refresh_keeps_the_running_bundle() {
        let world = World::new();
        let stager = world.stager();
        let kept = world.layout.data.join("installs/previous/Tend.app/Contents/Info.plist");
        std::fs::create_dir_all(kept.parent().unwrap()).unwrap();
        std::fs::write(&kept, "the build before").unwrap();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        let bundle = stager.stage(&build(STAGED_ID), &download).unwrap();
        assert_eq!(bundle, world.staged(STAGED_ID).join(APP));
        assert_eq!(std::fs::read_to_string(bundle.join("Contents/Info.plist")).unwrap(), "staged");
        assert!(!world.staged(STAGED_ID).join("unpacking").exists());
        assert_eq!(std::fs::read_to_string(&kept).unwrap(), "the build before", "preparing leaves the rollback copy as it was");
        assert_eq!(std::fs::read_to_string(world.layout.application.join("Contents/Info.plist")).unwrap(), "running");
        let data = world.layout.data.to_string_lossy().into_owned();
        let sdk = world.layout.application.join("Contents/Resources/code").to_string_lossy().into_owned();
        assert_eq!(*world.runs.lock().unwrap(), [vec!["--version".to_string()], vec!["--prepare".into(), "--under".into(), data, "--against".into(), sdk]]);
        stager.stage(&build(STAGED_ID), &download).unwrap();
        assert_eq!(std::fs::read_to_string(&kept).unwrap(), "the build before");
        stager.install(&build(STAGED_ID), &download, |_| Ok(())).unwrap();
        assert_eq!(std::fs::read_to_string(&kept).unwrap(), "running");
        assert!(!world.staged(STAGED_ID).exists());
    }

    #[test]
    fn refresh_reclaims_the_staged_copy_before_checking_available_space() {
        let world = World::new();
        let mut stager = world.stager();
        let build = build(STAGED_ID);
        let bytes = application_tarball();
        let size = unpacked_size(&bytes).unwrap();
        let download = stager.write_download(&build, "0.0.1-alpha.90", &bytes).unwrap();
        let bundle = world.staged(STAGED_ID).join(APP);
        stager.io.free_bytes = Arc::new(move |_| Ok(if bundle.exists() { size } else { 2 * size }));
        stager.stage(&build, &download).unwrap();
        stager.install(&build, &download, |_| Ok(())).unwrap();
        assert!(world.layout.previous().is_dir());
    }

    #[test]
    fn staging_refuses_below_twice_the_bundle_size_before_touching_anything() {
        let world = World::new();
        let stager = world.stager();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        world.free.store(10, Ordering::SeqCst);
        let refused = refused(stager.stage(&build(STAGED_ID), &download));
        assert_eq!(refused, "It needs 1 MiB of free disk space and 0 MiB are free.");
        assert!(!world.staged(STAGED_ID).join(APP).exists());
        assert!(!world.layout.data.join("installs/previous").exists());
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
        assert!(world.runs.lock().unwrap().iter().all(|arguments| arguments[0] == "--version"));
    }

    #[test]
    fn refresh_checks_personal_code_even_when_the_old_daemon_cannot_answer_health_again() {
        let world = World::new();
        let mut stager = world.stager();
        let build = build(STAGED_ID);
        let download = stager.write_download(&build, "0.0.1-alpha.90", &application_tarball()).unwrap();
        stager.stage(&build, &download).unwrap();
        stager.io.running_build_id = Arc::new(|| Err(RunningBuildFailure::Status(503)));
        world.runs.lock().unwrap().clear();
        stager.install(&build, &download, |_| Ok(())).unwrap();
        let runs = world.runs.lock().unwrap();
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0][0], "--prepare");
    }

    #[test]
    fn an_incompatible_edit_after_staging_keeps_the_running_app_and_the_rollback_copy() {
        let world = World::new();
        let stager = world.stager();
        let build = build(STAGED_ID);
        std::fs::create_dir_all(world.layout.previous().join("Contents")).unwrap();
        std::fs::write(world.layout.previous().join("Contents/Info.plist"), "the build before").unwrap();
        let download = stager.write_download(&build, "0.0.1-alpha.90", &application_tarball()).unwrap();
        let bundle = stager.stage(&build, &download).unwrap();
        std::fs::write(bundle.join("Contents/Info.plist"), "changed after staging").unwrap();
        *world.refuse_prepare.lock().unwrap() = Some("Calendar no longer type-checks".into());
        let result = stager.install(&build, &download, |_| panic!("an incompatible toolkit must block the switch"));
        assert!(matches!(result, Err(InstallFailure::Untouched(why)) if why == "Calendar no longer type-checks"));
        assert_eq!(std::fs::read_to_string(bundle.join("Contents/Info.plist")).unwrap(), "staged");
        assert_eq!(std::fs::read_to_string(world.layout.previous().join("Contents/Info.plist")).unwrap(), "the build before");
        assert_eq!(std::fs::read_to_string(world.layout.application.join("Contents/Info.plist")).unwrap(), "running");
        *world.refuse_prepare.lock().unwrap() = None;
        stager.install(&build, &download, |_| Ok(())).unwrap();
        assert_eq!(std::fs::read_to_string(world.layout.previous().join("Contents/Info.plist")).unwrap(), "running");
    }

    #[test]
    fn the_room_to_download_counts_three_copies_of_the_app_and_the_state_before_anything_is_fetched() {
        let world = World::new();
        let state = world.layout.data.join("state");
        std::fs::create_dir_all(&state).unwrap();
        std::fs::write(state.join("state.db"), vec![0u8; 4096]).unwrap();
        let needed = tree_size(&world.layout.application).unwrap() * 3 + 4096;
        let stager = world.stager();
        world.free.store(needed, Ordering::SeqCst);
        assert_eq!(stager.room_to_download(), Ok(()));
        world.free.store(needed - 1, Ordering::SeqCst);
        assert!(stager.room_to_download().unwrap_err().starts_with("It needs 1 MiB of free disk space and 0 MiB are free"));
        assert!(!world.layout.data.join("installs").exists());
    }

    #[test]
    fn a_ready_build_stays_on_disk_until_a_newer_one_is_prepared() {
        let world = World::new();
        let stager = world.stager();
        let ready = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        stager.stage(&build(STAGED_ID), &ready).unwrap();
        let newer = "0.0.1-alpha.91+dddddddddddd";
        *world.staged_id.lock().unwrap() = newer.into();
        let download = stager.write_download(&build(newer), "0.0.1-alpha.91", &application_tarball()).unwrap();
        *world.refuse_prepare.lock().unwrap() = Some("Calendar no longer type-checks".into());
        assert!(matches!(stager.stage(&build(newer), &download), Err(StageFailure::DryRun(_))));
        assert!(world.staged(STAGED_ID).join(APP).is_dir(), "the refused newer build leaves the ready one");
        *world.refuse_prepare.lock().unwrap() = None;
        stager.stage(&build(newer), &download).unwrap();
        assert!(!world.staged(STAGED_ID).exists());
    }

    #[test]
    fn refusals_keep_only_the_ready_build_and_the_newest_refused_one() {
        let world = World::new();
        let stager = world.stager();
        let ready = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        stager.stage(&build(STAGED_ID), &ready).unwrap();
        *world.refuse_prepare.lock().unwrap() = Some("Calendar no longer type-checks".into());
        for newer in ["0.0.1-alpha.91+dddddddddddd", "0.0.1-alpha.92+eeeeeeeeeeee", "0.0.1-alpha.93+ffffffffffff"] {
            *world.staged_id.lock().unwrap() = newer.into();
            let download = stager.write_download(&build(newer), newer.split('+').next().unwrap(), &application_tarball()).unwrap();
            assert!(matches!(stager.stage(&build(newer), &download), Err(StageFailure::DryRun(_))));
        }
        let mut left: Vec<_> = std::fs::read_dir(world.layout.data.join("installs/staged")).unwrap().map(|entry| entry.unwrap().file_name().into_string().unwrap()).collect();
        left.sort();
        assert_eq!(left, [STAGED_ID, "0.0.1-alpha.93+ffffffffffff"]);
    }

    #[test]
    fn a_build_whose_prepared_mark_cannot_be_written_is_refused_and_leaves_the_ready_one() {
        let world = World::new();
        let stager = world.stager();
        let ready = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        stager.stage(&build(STAGED_ID), &ready).unwrap();
        let newer = "0.0.1-alpha.91+dddddddddddd";
        *world.staged_id.lock().unwrap() = newer.into();
        let download = stager.write_download(&build(newer), "0.0.1-alpha.91", &application_tarball()).unwrap();
        std::fs::create_dir_all(world.staged(newer).join(PREPARED_MARK).join("in the way")).unwrap();
        let refused = refused(stager.stage(&build(newer), &download));
        assert!(refused.ends_with("could not be written: Is a directory (os error 21)"), "{refused}");
        assert!(world.staged(STAGED_ID).join(APP).is_dir(), "the ready build stays");
        assert!(world.staged(STAGED_ID).join(PREPARED_MARK).is_file());
    }

    #[test]
    fn a_rollback_copy_that_cannot_be_made_at_refresh_leaves_the_one_before() {
        let world = World::new();
        let mut stager = world.stager();
        let previous = world.layout.previous();
        std::fs::create_dir_all(previous.join("Contents")).unwrap();
        std::fs::write(previous.join("Contents/Info.plist"), "the build before").unwrap();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        stager.stage(&build(STAGED_ID), &download).unwrap();
        stager.io.clone_bundle = Arc::new(|_, to| {
            std::fs::create_dir_all(to).unwrap();
            Err("the disk is full".into())
        });
        let result = stager.install(&build(STAGED_ID), &download, |_| panic!("no copy, no replacement"));
        assert!(matches!(result, Err(InstallFailure::Untouched(why)) if why == "the disk is full"));
        assert_eq!(read(&previous.join("Contents/Info.plist")), "the build before");
        let siblings: Vec<_> = std::fs::read_dir(previous.parent().unwrap()).unwrap().map(|entry| entry.unwrap().file_name()).collect();
        assert_eq!(siblings, [std::ffi::OsString::from(APP)]);
    }

    #[test]
    fn a_refused_dry_run_is_its_stderr_and_tells_itself_apart_from_other_refusals() {
        let world = World::new();
        let stager = world.stager();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        let dry_run = |staged| match staged {
            Err(StageFailure::DryRun(message)) => message,
            other => panic!("the dry run did not refuse: {other:?}"),
        };
        *world.refuse_prepare.lock().unwrap() = Some("The state document was written by 0.0.1-alpha.95.\n".into());
        assert_eq!(dry_run(stager.stage(&build(STAGED_ID), &download)), "The state document was written by 0.0.1-alpha.95.");
        *world.refuse_prepare.lock().unwrap() = Some(String::new());
        assert_eq!(dry_run(stager.stage(&build(STAGED_ID), &download)), "Its daemon refused this Mac's kept state.");
    }

    #[test]
    fn staging_refuses_a_download_that_is_not_an_application_archive() {
        let world = World::new();
        let stager = world.stager();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", b"not an archive").unwrap();
        assert!(refused(stager.stage(&build(STAGED_ID), &download)).starts_with("The download is not a readable application archive"));
        assert!(!world.layout.data.join("installs/previous").exists());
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
        assert_eq!(said.stdout, format!("{} --prepare\n", daemon_path()));
        assert_eq!(said.stderr, "refused\n");
        let stuck = run_bounded(&script("stuck", "exec sleep 10"), &[], Duration::from_millis(200)).unwrap_err();
        assert!(stuck.ends_with("did not finish within 0 seconds."), "{stuck}");
    }

    fn health_socket(answer: Option<Vec<u8>>) -> (tempfile::TempDir, PathBuf, std::thread::JoinHandle<()>) {
        let directory = tempfile::tempdir().unwrap();
        let socket = directory.path().join("tend.sock");
        let listener = std::os::unix::net::UnixListener::bind(&socket).unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut head = Vec::new();
            while crate::http_head::header_end(&head).is_none() {
                let mut chunk = [0u8; 512];
                let read = stream.read(&mut chunk).unwrap();
                assert!(read > 0);
                head.extend_from_slice(&chunk[..read]);
            }
            assert!(head.starts_with(b"GET /v1/health HTTP/1.1\r\n"));
            match answer {
                Some(answer) => stream.write_all(&answer).unwrap(),
                None => std::thread::sleep(Duration::from_millis(400)),
            }
        });
        (directory, socket, server)
    }

    fn daemon_answer(status: &str, body: &str) -> Vec<u8> {
        format!("HTTP/1.1 {status}\r\nContent-Type: application/json;charset=utf-8\r\nDate: Wed, 28 Oct 2026 19:48:28 GMT\r\nContent-Length: {}\r\n\r\n{body}", body.len()).into_bytes()
    }

    fn health_read(answer: Option<Vec<u8>>) -> Result<String, RunningBuildFailure> {
        let (_directory, socket, server) = health_socket(answer);
        let read = running_build_id(&socket, Duration::from_millis(100));
        server.join().unwrap();
        read
    }

    #[test]
    fn each_way_the_running_build_read_fails_names_itself_on_the_update_line() {
        let directory = tempfile::tempdir().unwrap();
        let missing = directory.path().join("tend.sock");
        let ready = r#"{"status":"ready","instance":"d","build":"0.0.1-alpha.186+c3680b54fcee","startedAt":"2026-10-28T19:48:28.000Z","wire":"abcdefghij234"}"#;
        let lines = [
            running_build_id(&missing, Duration::from_millis(100)),
            health_read(None),
            health_read(Some(b"HTTP/1.1 200 OK\r\nContent-Length: 40\r\n\r\n{}".to_vec())),
            health_read(Some(daemon_answer("200 OK", r#"{"instance":"d","build":"0.0.1-alpha.186+c3680b54fcee"}"#))),
            health_read(Some(daemon_answer("503 Service Unavailable", ready))),
            health_read(Some(daemon_answer("200 OK", &ready.replace(r#""status":"ready""#, r#""status":"starting""#)))),
            health_read(Some(daemon_answer("200 OK", &ready.replace(r#""build":"0.0.1-alpha.186+c3680b54fcee","#, "")))),
        ]
        .map(|read| read.unwrap_err().to_string());
        assert_eq!(lines, [
            format!("The running daemon's health read failed: could not connect to {}: entity not found.", missing.display()),
            "The running daemon's health read failed: no answer within 0.1 s.".to_string(),
            "The running daemon's health read failed: the connection closed without a whole answer.".to_string(),
            "The running daemon's health read failed: the health answer did not decode: missing field `status` at line 1 column 55.".to_string(),
            "The running daemon's health read failed: status 503.".to_string(),
            "The running daemon's health read failed: identity rejected: status=starting.".to_string(),
            "The running daemon's health read failed: the health answer names no build.".to_string(),
        ]);
    }

    #[test]
    fn a_daemon_of_another_build_is_read_whatever_else_its_health_says() {
        let before_the_wire = r#"{"status":"ready","instance":"d","build":"0.1.2+c19fd3dbec00","startedAt":"2026-11-23T20:25:00.000Z"}"#;
        let with_the_wire = r#"{"status":"ready","instance":"d","build":"0.1.3+b3bdb9878900","startedAt":"2026-11-25T14:00:00.000Z","wire":"abcdefghij234"}"#;
        let with_a_field_not_yet_named = r#"{"status":"ready","build":"0.2.0+aaaaaaaaaaaa","later":{"any":[1,2]}}"#;
        let builds = [before_the_wire, with_the_wire, with_a_field_not_yet_named].map(|body| health_read(Some(daemon_answer("200 OK", body))).unwrap());
        assert_eq!(builds, ["0.1.2+c19fd3dbec00", "0.1.3+b3bdb9878900", "0.2.0+aaaaaaaaaaaa"]);
    }

    #[test]
    fn a_failed_running_build_read_is_the_refusal_sentence() {
        let world = World::new();
        let stager = Stager::new(world.layout.clone(), StageIo {
            behind: Arc::new(|| None),
            running_build_id: Arc::new(|| Err(RunningBuildFailure::Status(503))),
            ..world.stager().io
        });
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &application_tarball()).unwrap();
        assert_eq!(refused(stager.stage(&build(STAGED_ID), &download)), "The running daemon's health read failed: status 503.");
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
                previous: world.layout.data.join("installs/previous/Tend.app"),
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
            Box::pin(async { Ok(Some(Checked { standing: Standing::Released, page: None, version: "0.0.1-alpha.90".into(), notes: None, build: build(STAGED_ID), artifact: () })) })
        }
        fn download(&self, _: Arc<()>, build: Build, _: Progress) -> Work<Download> {
            self.downloads.fetch_add(1, Ordering::SeqCst);
            let written = self.stager.write_download(&build, "0.0.1-alpha.90", &self.tarball);
            Box::pin(async move { written })
        }
        fn stage(&self, build: Build, download: Download, _: Port) -> Preparing {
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
        fn offers(&self) -> Offers {
            Offers::Released
        }
        fn choose(&self, _: Offers) -> Result<(), String> {
            Ok(())
        }
        fn drop_staged(&self) -> Work<()> {
            Box::pin(async { Ok(()) })
        }
        fn running(&self) -> Standing {
            Standing::Released
        }
        fn running_build(&self) -> String {
            RUNNING_ID.into()
        }
        fn refreshed_from(&self) -> Option<String> {
            None
        }
    }

    #[tokio::test]
    async fn the_owner_stages_on_its_own_leaving_the_rollback_copy_and_refresh_clones_the_running_bundle_before_replacing_it() {
        let world = World::new();
        let backend = Staging::of(&world);
        let restarts = Arc::new(AtomicUsize::new(0));
        let counted = restarts.clone();
        let owner = Updater::new("0.0.1-alpha.89".into(), None, backend.clone(), None, Arc::new(|_| {}), Arc::new(move || { counted.fetch_add(1, Ordering::SeqCst); }), Arc::new(|_| None));
        owner.check(Asked::Person).await.unwrap();
        let staged = rested(&owner, &[Phase::Checking, Phase::Downloading, Phase::Staging]).await;
        assert_eq!(staged.phase, Phase::Staged, "{staged:?}");
        assert_eq!(staged.downloaded, Some(backend.tarball.len() as u64));
        assert!(!backend.previous.exists(), "preparing leaves installs/previous as it was");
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
        let owner = Updater::new("0.0.1-alpha.89".into(), None, backend.clone(), None, Arc::new(|_| {}), Arc::new(move || { counted.fetch_add(1, Ordering::SeqCst); }), Arc::new(|_| None));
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
        let owner = Updater::new("0.0.1-alpha.89".into(), None, backend.clone(), None, Arc::new(|_| {}), Arc::new(|| {}), Arc::new(|_| None));
        owner.check(Asked::Person).await.unwrap();
        let discarded = rested(&owner, &[Phase::Checking, Phase::Downloading, Phase::Staging]).await;
        assert_eq!(discarded.phase, Phase::Failed, "{discarded:?}");
        assert!(discarded.message.unwrap().starts_with("Could not prepare alpha.90: The prepared download changed on disk"));
        assert_eq!((discarded.version.as_deref(), discarded.token, discarded.staged), (Some("0.0.1-alpha.90"), None, None));
        assert!(!world.staged(STAGED_ID).exists());
        owner.check(Asked::Person).await.unwrap();
        let again = rested(&owner, &[Phase::Checking, Phase::Downloading, Phase::Staging]).await;
        assert_eq!(again.phase, Phase::Staged, "{again:?}");
        assert_eq!(backend.downloads.load(Ordering::SeqCst), 2);
        assert!(world.staged(STAGED_ID).join(APP).is_dir());
        drop(world.root);
    }

    #[tokio::test]
    async fn a_scheduled_check_whose_download_changed_before_staging_says_so_once_and_downloads_it_anew_at_the_next() {
        let world = World::new();
        let backend = Staging::of(&world);
        backend.corrupt_before_staging.store(true, Ordering::SeqCst);
        let owner = Updater::new("0.0.1-alpha.89".into(), None, backend.clone(), None, Arc::new(|_| {}), Arc::new(|| {}), Arc::new(|_| Some("19:40".into())));
        owner.check(Asked::Schedule).await.unwrap();
        let discarded = rested(&owner, &[Phase::Checking, Phase::Downloading, Phase::Staging]).await;
        assert_eq!((discarded.phase, discarded.token, discarded.staged), (Phase::Failed, None, None));
        let said = discarded.message.unwrap();
        assert!(said.starts_with("Could not prepare alpha.90: The prepared download changed on disk") && said.ends_with(" Trying again at 19:40."), "{said}");
        assert!(!world.staged(STAGED_ID).exists());
        owner.check(Asked::Schedule).await.unwrap();
        let again = rested(&owner, &[Phase::Checking, Phase::Downloading, Phase::Staging]).await;
        assert_eq!((again.phase, again.message), (Phase::Staged, None));
        assert_eq!(backend.downloads.load(Ordering::SeqCst), 2);
        drop(world.root);
    }

    fn read(path: &Path) -> String {
        std::fs::read_to_string(path).unwrap()
    }

    fn linux_staged(world: &World) -> (Stager, Download) {
        let stager = world.stager();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &linux_tarball(STAGED_ID)).unwrap();
        (stager, download)
    }

    fn untouched(installed: Result<(), InstallFailure>) -> String {
        match installed {
            Err(InstallFailure::Untouched(message)) => message,
            other => panic!("the install was not refused untouched: {other:?}"),
        }
    }

    fn beside_the_app(world: &World) -> Vec<std::ffi::OsString> {
        let parent = world.layout.application.parent().unwrap();
        std::fs::read_dir(parent).unwrap().map(|entry| entry.unwrap().file_name()).collect()
    }

    #[test]
    fn staging_linux_leaves_the_previous_install_intact_until_refresh() {
        let world = World::linux();
        let (stager, download) = linux_staged(&world);
        assert_eq!(download.tarball, world.staged(STAGED_ID).join("Tend-0.0.1-alpha.90.tar.gz"));
        let bundle = stager.stage(&build(STAGED_ID), &download).unwrap();
        assert_eq!(bundle, world.staged(STAGED_ID).join(LINUX_TOP));
        assert_eq!(read(&bundle.join("bin/tend-window")), "new window");
        let application = &world.layout.application;
        assert_eq!(read(&application.join("bin/tend-window")), "running window");
        assert!(!world.layout.previous().exists());
        let data = world.layout.data.to_string_lossy().into_owned();
        let sdk = application.join("share/tend/code").to_string_lossy().into_owned();
        assert_eq!(*world.runs.lock().unwrap(), [vec!["--version".to_string()], vec!["--prepare".into(), "--under".into(), data, "--against".into(), sdk]]);
    }

    #[test]
    fn installing_a_linux_folder_swaps_it_in_whole_while_the_running_window_keeps_its_own_file() {
        let world = World::linux();
        let (stager, download) = linux_staged(&world);
        stager.stage(&build(STAGED_ID), &download).unwrap();
        let mut running = File::open(&world.layout.executable).unwrap();
        stager.install(&build(STAGED_ID), &download, |_| panic!("the plugin's Linux installer asks for root and is never used")).unwrap();
        assert_eq!(read(&world.layout.executable), "new window");
        assert_eq!(build_document(&world.layout.application).unwrap().build, STAGED_ID);
        let mut kept_open = String::new();
        running.read_to_string(&mut kept_open).unwrap();
        assert_eq!(kept_open, "running window");
        let previous = world.layout.application.with_file_name("app.previous");
        assert_eq!(read(&previous.join("bin/tend-window")), "running window");
        assert_eq!(build_document(&previous).unwrap().build, RUNNING_ID);
        assert!(!world.staged(STAGED_ID).exists());
        assert_eq!(stager.kept("0.0.1-alpha.90").as_deref(), Some("0.0.1-alpha.89+aaaaaaaaaaaa"));
    }

    #[test]
    fn a_copy_older_than_its_data_stages_and_swaps_with_no_daemon_or_service_to_ask() {
        let world = World::linux();
        let mut stager = world.stager();
        stager.io.behind = Arc::new(|| Some("0.0.1-alpha.90+bbbbbbbbbbbb".into()));
        stager.io.running_build_id = Arc::new(|| Err(RunningBuildFailure::Unanswered));
        let run = stager.io.run.clone();
        stager.io.run = Arc::new(move |program, arguments, bound| {
            assert_ne!(program, Path::new("systemctl"));
            run(program, arguments, bound)
        });
        stager.check_restart().unwrap();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &linux_tarball(STAGED_ID)).unwrap();
        stager.stage(&build(STAGED_ID), &download).unwrap();
        stager.install(&build(STAGED_ID), &download, |_| panic!("Linux never runs the plugin's installer")).unwrap();
        assert_eq!(build_document(&world.layout.application).unwrap().build, STAGED_ID);
    }

    #[test]
    fn a_mac_copy_older_than_its_data_stages_and_installs_with_no_daemon_to_ask() {
        let world = World::new();
        let plist = format!("<dict>\n\t<key>TendBuild</key>\n\t<string>{RUNNING_ID}</string>\n</dict>");
        std::fs::write(world.layout.application.join("Contents/Info.plist"), plist).unwrap();
        let previous = world.layout.previous();
        std::fs::create_dir_all(previous.join("Contents")).unwrap();
        std::fs::write(previous.join("Contents/Info.plist"), "the app the newer data can go back to").unwrap();
        let mut stager = world.stager();
        stager.io.behind = Arc::new(|| Some("0.0.1-alpha.90+bbbbbbbbbbbb".into()));
        stager.io.running_build_id = Arc::new(|| Err(RunningBuildFailure::Unanswered));
        stager.check_restart().unwrap();
        let tarball = application_tarball();
        let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &tarball).unwrap();
        stager.stage(&build(STAGED_ID), &download).unwrap();
        let replaced = std::cell::Cell::new(false);
        stager.install(&build(STAGED_ID), &download, |bytes| { replaced.set(bytes == tarball.as_slice()); Ok(()) }).unwrap();
        assert!(replaced.get());
        assert_eq!(read(&previous.join("Contents/Info.plist")), "the app the newer data can go back to");
    }

    #[test]
    fn a_linux_download_that_is_not_one_tend_folder_of_plain_files_for_this_app_is_refused_before_anything_runs() {
        let document = build_json(IDENTIFIER, STAGED_ID);
        let foreign = build_json("dev.other.app", STAGED_ID);
        let misnamed = build_json(IDENTIFIER, "0.0.1-alpha.90+dddddddddddd");
        let with = |extra: Entry<'static>| {
            let mut entries = linux_entries(&document, b"new window");
            entries.push(extra);
            tarball_of(&entries)
        };
        let without = |program: &str| tarball_of(&linux_entries(&document, b"new window").into_iter().filter(|entry| !matches!(entry, Entry::File(path, _, _) if path.ends_with(program))).collect::<Vec<_>>());
        let cases = [
            (with(Entry::File("Other/readme", 0o644, b"")), "outside one Tend folder"),
            (tarball_of(&[Entry::File("Tend.app/Contents/MacOS/tend-daemon", 0o755, b"")]), "outside one Tend folder"),
            (with(Entry::Link("Tend/bin/escape", "/usr/bin/env")), "as a link or a special file"),
            (with(Entry::Escaping("Tend/../escape")), "with a path that leaves its folder"),
            (with(Entry::File("Tend/bin/elevated", 0o4755, b"")), "with mode 4755"),
            (with(Entry::File("Tend/share/tend/open", 0o666, b"")), "with mode 666"),
            (without("tend-daemon"), "no runnable bin/tend-daemon"),
            (tarball_of(&linux_entries(&foreign, b"new window")), "The download is dev.other.app, and this Tend is dev.tend.window."),
            (tarball_of(&linux_entries(&misnamed, b"new window")), "build.json names 0.0.1-alpha.90+dddddddddddd"),
        ];
        for (tarball, said) in cases {
            let world = World::linux();
            let stager = world.stager();
            let download = stager.write_download(&build(STAGED_ID), "0.0.1-alpha.90", &tarball).unwrap();
            let refusal = refused(stager.stage(&build(STAGED_ID), &download));
            assert!(refusal.contains(said), "{said}: {refusal}");
            assert_eq!(read(&world.layout.executable), "running window");
            assert!(!world.layout.data.join("installs/previous").exists(), "{said}");
            assert!(world.runs.lock().unwrap().is_empty(), "{said}");
        }
    }

    #[test]
    fn an_unsupported_file_system_is_reported_before_refresh() {
        let world = World::linux();
        let (mut stager, download) = linux_staged(&world);
        stager.io.exchange = Arc::new(|_, _| Err("exchange unavailable".into()));
        assert!(refused(stager.stage(&build(STAGED_ID), &download)).contains("exchange unavailable"));
        assert_eq!(beside_the_app(&world), ["app"]);
    }

    #[test]
    fn an_exchange_refusal_preserves_the_complete_earlier_rollback_copy() {
        let world = World::linux();
        let (mut stager, download) = linux_staged(&world);
        stager.stage(&build(STAGED_ID), &download).unwrap();
        let previous = world.layout.previous();
        copy_tree(&world.layout.application, &previous).unwrap();
        let prior = "0.0.1-alpha.88+bbbbbbbbbbbb";
        std::fs::write(previous.join("share/tend/build.json"), build_json(IDENTIFIER, prior)).unwrap();
        std::fs::write(previous.join("share/tend/code/precious"), "kept").unwrap();
        std::fs::write(world.layout.application.join(".tend-rollback-from"), prior).unwrap();
        stager.io.exchange = Arc::new(|_, _| Err("exchange refused".into()));
        assert!(untouched(stager.install(&build(STAGED_ID), &download, |_| Ok(()))).contains("exchange refused"));
        assert_eq!(read(&world.layout.executable), "running window");
        assert_eq!(read(&previous.join("share/tend/code/precious")), "kept");
        assert_eq!(stager.kept("0.0.1-alpha.89").as_deref(), Some("0.0.1-alpha.88+bbbbbbbbbbbb"));
    }

    #[test]
    fn interruption_after_the_live_exchange_leaves_a_discoverable_app_and_backup() {
        let world = World::linux();
        let (mut stager, download) = linux_staged(&world);
        stager.stage(&build(STAGED_ID), &download).unwrap();
        let previous = world.layout.previous();
        std::fs::create_dir_all(previous.join("bin")).unwrap();
        std::fs::write(previous.join("bin/tend-window"), "interrupted legacy delete").unwrap();
        stager.io.exchange = Arc::new(|one, two| {
            crate::platform::exchange(one, two)?;
            panic!("simulated exit at the exchange");
        });
        let interrupted = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| stager.install(&build(STAGED_ID), &download, |_| Ok(()))));
        assert!(interrupted.is_err());
        assert_eq!(read(&world.layout.executable), "new window");
        assert_eq!(stager.kept("0.0.1-alpha.90").as_deref(), Some("0.0.1-alpha.89+aaaaaaaaaaaa"));
        let incoming = world.layout.application.with_file_name(".app.incoming");
        assert_eq!(read(&incoming.join("bin/tend-window")), "running window");

        let discard = world.layout.application.with_file_name(".app.discard");
        std::fs::rename(&previous, &discard).unwrap();
        std::fs::remove_file(discard.join("bin/tend-window")).unwrap();
        assert_eq!(stager.kept("0.0.1-alpha.90").as_deref(), Some("0.0.1-alpha.89+aaaaaaaaaaaa"));
        swap::recover(&world.layout, &incoming).unwrap();
        assert_eq!(read(&previous.join("bin/tend-window")), "running window");
        assert_eq!(read(&world.layout.executable), "new window");
        assert!(!discard.exists());
        assert!(!incoming.exists());
    }

    #[test]
    fn stale_partial_trees_are_never_used_as_backups_or_allowed_to_block_a_later_refresh() {
        let world = World::linux();
        let (stager, download) = linux_staged(&world);
        stager.stage(&build(STAGED_ID), &download).unwrap();
        let previous = world.layout.previous();
        copy_tree(&world.layout.application, &previous).unwrap();
        std::fs::write(previous.join("share/tend/build.json"), build_json(IDENTIFIER, "0.0.1-alpha.88+bbbbbbbbbbbb")).unwrap();
        std::fs::remove_dir_all(previous.join("share/tend/code")).unwrap();
        assert!(stager.kept("0.0.1-alpha.89").is_none());
        for name in [".app.incoming", ".app.discard"] {
            let partial = world.layout.application.with_file_name(name);
            std::fs::create_dir_all(partial.join("bin")).unwrap();
            std::fs::write(partial.join("bin/tend-window"), "partial").unwrap();
        }
        stager.install(&build(STAGED_ID), &download, |_| Ok(())).unwrap();
        assert_eq!(read(&world.layout.executable), "new window");
        assert_eq!(read(&previous.join("bin/tend-window")), "running window");
        assert!(previous.join("share/tend/code").is_dir());
        assert_eq!(beside_the_app(&world).len(), 2);
    }

    #[test]
    fn a_linux_swap_the_file_system_refuses_leaves_the_running_folder_and_a_later_refresh_still_installs() {
        let world = World::linux();
        let (mut stager, download) = linux_staged(&world);
        stager.stage(&build(STAGED_ID), &download).unwrap();
        stager.io.exchange = Arc::new(|_, _| Err("cross-device".into()));
        let refusal = untouched(stager.install(&build(STAGED_ID), &download, |_| Ok(())));
        assert!(refusal.starts_with("The new Tend could not be swapped into"), "{refusal}");
        assert_eq!(read(&world.layout.executable), "running window");
        assert_eq!(beside_the_app(&world), ["app"]);
        stager.io.exchange = Arc::new(crate::platform::exchange);
        stager.install(&build(STAGED_ID), &download, |_| Ok(())).unwrap();
        assert_eq!(read(&world.layout.executable), "new window");
    }

    #[test]
    fn a_linux_swap_after_which_the_restart_path_is_not_the_new_window_is_undone() {
        let world = World::linux();
        let (mut stager, download) = linux_staged(&world);
        stager.stage(&build(STAGED_ID), &download).unwrap();
        stager.io.exchange = Arc::new(|_, _| Ok(()));
        let refusal = untouched(stager.install(&build(STAGED_ID), &download, |_| Ok(())));
        assert!(refusal.ends_with("was not the new window, so the running Tend was put back."), "{refusal}");
        assert_eq!(read(&world.layout.executable), "running window");
        assert_eq!(beside_the_app(&world), ["app"]);
    }

    #[test]
    fn a_linux_folder_changed_after_staging_is_unpacked_and_checked_again_before_the_swap() {
        let world = World::linux();
        let (stager, download) = linux_staged(&world);
        let bundle = stager.stage(&build(STAGED_ID), &download).unwrap();
        std::fs::remove_file(bundle.join("bin/tend-daemon")).unwrap();
        *world.refuse_prepare.lock().unwrap() = Some("Calendar no longer type-checks".into());
        assert_eq!(untouched(stager.install(&build(STAGED_ID), &download, |_| Ok(()))), "Calendar no longer type-checks");
        assert_eq!(read(&world.layout.executable), "running window");
        *world.refuse_prepare.lock().unwrap() = None;
        stager.install(&build(STAGED_ID), &download, |_| Ok(())).unwrap();
        assert!(world.layout.application.join("bin/tend-daemon").is_file());
        assert_eq!(read(&world.layout.executable), "new window");
    }

    #[test]
    fn a_detached_daemon_cannot_be_stopped_for_a_linux_update() {
        let unit = |text: &str| Ran { stdout: text.into(), stderr: String::new(), success: true };
        assert_eq!(supervised_pid(&unit("MainPID=491\nRestart=always\n")), Ok(491));
        assert!(supervised_pid(&unit("MainPID=491\nRestart=on-failure")).unwrap_err().contains("Restart=always"));
        assert!(supervised_pid(&unit("MainPID=0\nRestart=always")).unwrap_err().contains("no running daemon"));
        let world = World::linux();
        let mut stager = world.stager();
        stager.io.run = Arc::new(|_, _, _| Ok(Ran { success: false, stdout: String::new(), stderr: "No user bus".into() }));
        assert!(stager.check_restart().unwrap_err().contains("No user bus"));
        stager.io.run = Arc::new(|_, _, _| Err("systemctl missing".into()));
        assert_eq!(stager.check_restart().unwrap_err(), "systemctl missing");
        stager.io.run = Arc::new(|_, _, _| Ok(Ran { success: true, stdout: "MainPID=491\nRestart=always\n".into(), stderr: String::new() }));
        stager.io.process_executable = Arc::new(|_| Ok("/home/sam/other/Tend/bin/tend-daemon".into()));
        assert_eq!(stager.check_restart().unwrap_err(), "Tend's daemon runs from the copy in /home/sam/other/Tend. Open that copy to update it.");
    }

    #[test]
    fn only_a_window_in_its_own_users_app_folder_replaces_itself() {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        let world = World::linux();
        let application = &world.layout.application;
        let executable = &world.layout.executable;
        let owner = std::fs::metadata(application).unwrap().uid();
        user_install(application, executable, owner).unwrap();
        assert!(user_install(application, executable, owner + 1).unwrap_err().contains("belongs to another user or to the system"));
        assert!(user_install(application, &application.join("tend-window"), owner).unwrap_err().contains("is not the window of a Tend app folder"));
        let linked = world.root.path().canonicalize().unwrap().join("linked");
        std::os::unix::fs::symlink(application, &linked).unwrap();
        assert!(user_install(&linked, &linked.join("bin/tend-window"), owner).unwrap_err().contains("is not the window of a Tend app folder"));
        let parent = application.parent().unwrap();
        for folder in [application, parent] {
            std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o775)).unwrap();
            assert!(user_install(application, executable, owner).unwrap_err().contains("other users can write"));
            std::fs::set_permissions(folder, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o555)).unwrap();
        let read_only = user_install(application, executable, owner);
        std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(read_only.unwrap_err().ends_with("belongs to another user or to the system. Update it the way it was installed."));
    }

    #[test]
    fn a_linux_window_names_the_app_folder_above_its_bin() {
        let shape = Shape::LinuxDirectory;
        assert_eq!(shape.application_of(Path::new("/home/a/.local/lib/dev.tend/app/bin/tend-window")).unwrap(), PathBuf::from("/home/a/.local/lib/dev.tend/app"));
        assert!(shape.application_of(Path::new("/home/a/tend/target/debug/tend-window")).unwrap_err().ends_with("it is not in an app folder's bin."));
    }

    #[test]
    fn a_copied_tree_keeps_modes_and_links_and_never_lands_on_an_existing_folder() {
        use std::os::unix::fs::PermissionsExt;
        let directory = tempfile::tempdir().unwrap();
        let from = directory.path().join("from");
        std::fs::create_dir_all(from.join("bin")).unwrap();
        std::fs::write(from.join("bin/run"), "program").unwrap();
        std::fs::set_permissions(from.join("bin/run"), std::fs::Permissions::from_mode(0o750)).unwrap();
        std::os::unix::fs::symlink("bin/run", from.join("run")).unwrap();
        let to = directory.path().join("to");
        copy_tree(&from, &to).unwrap();
        assert_eq!(read(&to.join("bin/run")), "program");
        assert_eq!(std::fs::metadata(to.join("bin/run")).unwrap().permissions().mode() & 0o777, 0o750);
        assert_eq!(std::fs::read_link(to.join("run")).unwrap(), PathBuf::from("bin/run"));
        assert!(copy_tree(&from, &to).unwrap_err().ends_with("it already exists."));
    }

    #[test]
    fn two_folders_swap_in_one_step_and_a_missing_one_is_refused() {
        let directory = tempfile::tempdir().unwrap();
        let (one, other) = (directory.path().join("one"), directory.path().join("other"));
        std::fs::create_dir(&one).unwrap();
        std::fs::create_dir(&other).unwrap();
        std::fs::write(one.join("is"), "one").unwrap();
        std::fs::write(other.join("is"), "other").unwrap();
        crate::platform::exchange(&one, &other).unwrap();
        assert_eq!((read(&one.join("is")), read(&other.join("is"))), ("other".into(), "one".into()));
        assert!(crate::platform::exchange(&one, &directory.path().join("missing")).unwrap_err().contains("could not be swapped"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_running_bundle_is_cloned_by_the_file_system() {
        let directory = tempfile::tempdir().unwrap();
        let from = directory.path().join(APP);
        std::fs::create_dir_all(from.join("Contents/MacOS")).unwrap();
        std::fs::write(from.join("Contents/MacOS/Tend"), "binary").unwrap();
        let to = directory.path().join("previous.app");
        clone_bundle(&from, &to).unwrap();
        assert_eq!(std::fs::read_to_string(to.join("Contents/MacOS/Tend")).unwrap(), "binary");
        assert!(clone_bundle(&from, &to).unwrap_err().contains("could not be cloned"));
        assert!(free_bytes(directory.path()).unwrap() > 0);
    }
}
