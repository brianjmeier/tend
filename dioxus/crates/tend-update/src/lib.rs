//! The Rust app's updater core: its own feed and version line. `check` reads the feed; `stage` reads
//! the running daemon's build, holds the release to its version floor, downloads it, checks its
//! digest and signature and unpacks it; `swap` waits for the hold (nothing working) and moves the
//! staged build into place, keeping the one it replaces.

use std::fmt;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures::future::BoxFuture;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tend_supervise::{BuildRead, read_build};
use tend_world::{At, HttpRequest, Install, Method, Version, World};

/// How often the app checks the feed; a refused stage is tried again at the next check.
pub const CHECK_EVERY: Duration = Duration::from_secs(10 * 60);

/// Checks a release's signature over its artifact with the app's update key.
pub trait Verify: Send + Sync {
    fn verify(&self, artifact: &[u8], signature: &str) -> bool;
}

/// The app's update key, as the release tooling writes keys and signatures: each the base64 of a
/// minisign file.
pub struct MinisignKey(minisign_verify::PublicKey);

fn minisign_text(encoded: &str) -> Option<String> {
    String::from_utf8(STANDARD.decode(encoded.trim()).ok()?).ok()
}

impl MinisignKey {
    /// # Errors
    /// When `encoded` is not a minisign public key.
    pub fn new(encoded: &str) -> Result<Self, String> {
        let text = minisign_text(encoded).ok_or("the update key is not base64 text")?;
        minisign_verify::PublicKey::decode(&text).map(MinisignKey).map_err(|error| format!("the update key is not a minisign key: {error}"))
    }
}

impl Verify for MinisignKey {
    fn verify(&self, artifact: &[u8], signature: &str) -> bool {
        minisign_text(signature)
            .and_then(|text| minisign_verify::Signature::decode(&text).ok())
            .is_some_and(|signature| self.0.verify(artifact, &signature, false).is_ok())
    }
}

/// Waits until the daemon has nothing working and holds it so until the swap is done.
pub trait Hold: Send + Sync {
    /// Resolves once the daemon is idle, or with why it will not hold.
    fn idle(&self) -> BoxFuture<'_, Result<(), String>>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Release {
    pub version: Version,
    pub url: String,
    pub sha256: String,
    pub signature: String,
    /// The oldest running version that may move to this release.
    pub floor: Version,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Staged {
    pub version: Version,
    pub dir: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UpdateFault {
    /// The running daemon's build could not be read; the stage is tried again at `retry_at`.
    RunningBuild {
        why: BuildRead,
        retry_at: At,
    },
    BelowFloor {
        running: String,
        floor: Version,
    },
    Download(String),
    Digest,
    Signature,
    /// The signed archive is not one app folder of plain files.
    Unpack(String),
    Write(String),
}

impl fmt::Display for UpdateFault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::RunningBuild { why, retry_at } => write!(f, "Could not prepare the update: {why}. Trying again at {retry_at}."),
            Self::BelowFloor { running, floor } => write!(f, "The running build {running} is older than {floor}, the oldest this update moves from."),
            Self::Download(why) => write!(f, "The update did not download: {why}."),
            Self::Digest => f.write_str("The download is not the build the feed names."),
            Self::Signature => f.write_str("The download's signature is not the app's."),
            Self::Unpack(why) => write!(f, "The update could not be unpacked: {why}."),
            Self::Write(why) => write!(f, "The update could not be staged: {why}."),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SwapOutcome {
    Swapped(Version),
    /// The daemon would not hold; nothing moved.
    Held(String),
    /// The swap failed; the running build is back in place.
    Failed(String),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Feed {
    version: String,
    url: String,
    sha256: String,
    signature: String,
    floor: String,
}

/// `major.minor.patch`, anything after a `+` or `-` aside.
fn version(text: &str) -> Option<Version> {
    let core = text.split(['+', '-']).next()?;
    let mut parts = core.split('.').map(|part| part.parse::<u32>().ok());
    let read = Version { major: parts.next()??, minor: parts.next()??, patch: parts.next()?? };
    parts.next().is_none().then_some(read)
}

/// The files of a `.tar.gz` holding one app folder, each path inside that folder. Folders are
/// implied by their files; a link, a device or a path that leaves the folder is refused.
fn unpack(archive: &[u8]) -> Result<Vec<(PathBuf, Vec<u8>)>, String> {
    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(archive));
    let mut top: Option<PathBuf> = None;
    let mut files = Vec::new();
    for entry in tar.entries().map_err(|error| error.to_string())? {
        let mut entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path().map_err(|error| error.to_string())?.into_owned();
        if !path.components().all(|part| matches!(part, Component::Normal(_) | Component::CurDir)) {
            return Err(format!("{} leaves the app's folder", path.display()));
        }
        let mut parts = path.components().filter(|part| matches!(part, Component::Normal(_)));
        let first = PathBuf::from(parts.next().ok_or("an entry with no name")?.as_os_str());
        if top.get_or_insert_with(|| first.clone()) != &first {
            return Err("it holds more than one folder".into());
        }
        let inside: PathBuf = parts.collect();
        match entry.header().entry_type() {
            tar::EntryType::Directory => {}
            tar::EntryType::Regular if inside != Path::new("") => {
                let mut bytes = Vec::new();
                entry.read_to_end(&mut bytes).map_err(|error| error.to_string())?;
                files.push((inside, bytes));
            }
            kind => return Err(format!("{} is a {kind:?}, not a file", path.display())),
        }
    }
    if files.is_empty() { Err("it holds no files".into()) } else { Ok(files) }
}

pub struct UpdateCore {
    w: World,
    install: Install,
    feed: String,
    app: PathBuf,
    verify: Arc<dyn Verify>,
}

impl UpdateCore {
    /// `feed` is the app's own feed; `app` is where the running app lives.
    pub fn new(w: World, install: Install, feed: String, app: PathBuf, verify: Arc<dyn Verify>) -> Self {
        UpdateCore { w, install, feed, app, verify }
    }

    async fn get(&self, url: &str) -> Result<tend_world::Bytes, String> {
        let request = HttpRequest { method: Method::Get, url: url.to_owned(), headers: Vec::new(), body: tend_world::Bytes::new() };
        match self.w.http.send(request).await {
            Ok(answer) if answer.status == 200 => Ok(answer.body),
            Ok(answer) => Err(format!("status {}", answer.status)),
            Err(fault) => Err(format!("{fault:?}")),
        }
    }

    /// A release on the feed newer than this app; none when there is none or the feed cannot be read.
    pub async fn check(&self) -> Option<Release> {
        let feed: Feed = serde_json::from_slice(&self.get(&self.feed).await.ok()?).ok()?;
        let release = Release { version: version(&feed.version)?, url: feed.url, sha256: feed.sha256, signature: feed.signature, floor: version(&feed.floor)? };
        (release.version > self.install.version).then_some(release)
    }

    pub async fn stage(&self, r: &Release) -> Result<Staged, UpdateFault> {
        let running = read_build(&self.install.socket, &self.w)
            .await
            .map_err(|why| UpdateFault::RunningBuild { why, retry_at: self.w.clock.wall().checked_add(CHECK_EVERY).unwrap_or(At::MAX) })?;
        if version(&running).is_none_or(|at| at < r.floor) {
            return Err(UpdateFault::BelowFloor { running, floor: r.floor });
        }
        let artifact = self.get(&r.url).await.map_err(UpdateFault::Download)?;
        let digest: String = Sha256::digest(&artifact).iter().map(|byte| format!("{byte:02x}")).collect();
        if !digest.eq_ignore_ascii_case(&r.sha256) {
            return Err(UpdateFault::Digest);
        }
        if !self.verify.verify(&artifact, &r.signature) {
            return Err(UpdateFault::Signature);
        }
        let unpacked = unpack(&artifact).map_err(UpdateFault::Unpack)?;
        let dir = self.install.data_dir.join("updates").join(r.version.to_string());
        let write = |error: std::io::Error| UpdateFault::Write(error.to_string());
        self.w.files.remove(&dir).await.map_err(write)?;
        // shortcut: C3's Files keeps no mode, so the app's executables land without their x bit; C3 request filed.
        for (path, bytes) in unpacked {
            self.w.files.write_atomic(&dir.join(path), bytes.into()).await.map_err(write)?;
        }
        Ok(Staged { version: r.version, dir })
    }

    pub async fn swap(&self, s: Staged, hold: &dyn Hold) -> SwapOutcome {
        if let Err(why) = hold.idle().await {
            return SwapOutcome::Held(why);
        }
        let previous = self.install.data_dir.join("updates").join("previous");
        let files = &self.w.files;
        if let Err(error) = files.remove(&previous).await {
            return SwapOutcome::Failed(error.to_string());
        }
        if let Err(error) = files.rename(&self.app, &previous).await {
            return SwapOutcome::Failed(error.to_string());
        }
        match files.rename(&s.dir, &self.app).await {
            Ok(()) => SwapOutcome::Swapped(s.version),
            Err(error) => match files.rename(&previous, &self.app).await {
                Ok(()) => SwapOutcome::Failed(error.to_string()),
                Err(back) => SwapOutcome::Failed(format!("{error}; the running build could not be put back: {back}")),
            },
        }
    }
}
