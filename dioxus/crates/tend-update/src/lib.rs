//! The Rust app's updater core: its own feed and version line. `check` reads the feed; `stage` reads
//! the running daemon's build, downloads the release, checks its signature, then holds it to what the
//! signature names (version, floor, file name, digest) and unpacks it; `swap` waits for the hold
//! (nothing working) and moves the staged build into place, keeping the one it replaces.
//!
//! The release tooling signs `version:…`, `floor:…`, `file:…` and `sha256:…` in the signature's
//! trusted comment, tab-separated; the feed itself carries only the artifact's URL and signature.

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

/// How a daemon's build id starts, its version after it (R2's `main`).
const DAEMON_BUILD: &str = "tend-daemon-";

/// How often the app checks the feed; a refused stage is tried again at the next check.
pub const CHECK_EVERY: Duration = Duration::from_secs(10 * 60);

/// Reads a release's signature with the app's update key.
pub trait Verify: Send + Sync {
    /// The trusted comment `signature` carries, unchecked: enough to offer a release, never to stage it.
    fn comment(&self, signature: &str) -> Option<String>;
    /// The trusted comment, once the signature holds over `artifact` and that comment.
    fn verify(&self, artifact: &[u8], signature: &str) -> Option<String>;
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

fn minisign_signature(signature: &str) -> Option<minisign_verify::Signature> {
    minisign_verify::Signature::decode(&minisign_text(signature)?).ok()
}

impl Verify for MinisignKey {
    fn comment(&self, signature: &str) -> Option<String> {
        minisign_signature(signature).map(|signature| signature.trusted_comment().to_owned())
    }

    fn verify(&self, artifact: &[u8], signature: &str) -> Option<String> {
        let signature = minisign_signature(signature)?;
        self.0.verify(artifact, &signature, false).ok()?;
        Some(signature.trusted_comment().to_owned())
    }
}

/// Waits until the daemon has nothing working and holds it so until the swap is done.
pub trait Hold: Send + Sync {
    /// Resolves once the daemon is idle with the hold itself, which lets the daemon go when
    /// dropped, or with why it will not hold.
    fn idle(&self) -> BoxFuture<'_, Result<Box<dyn Send>, String>>;
}

/// A release on the feed. `version` is what its signature claims, for offering it; `stage` reads
/// everything it holds the release to from the checked signature.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Release {
    pub version: Version,
    pub url: String,
    pub signature: String,
}

/// What a release's signature names, from its trusted comment.
struct Signed {
    version: Version,
    /// The oldest running version that may move to this release.
    floor: Version,
    file: String,
    sha256: String,
}

impl Signed {
    fn read(comment: &str) -> Option<Signed> {
        let field = |key: &str| comment.split('\t').find_map(|pair| pair.strip_prefix(key)?.strip_prefix(':'));
        Some(Signed {
            version: version_of(field("version")?)?,
            floor: version_of(field("floor")?)?,
            file: field("file")?.to_owned(),
            sha256: field("sha256")?.to_owned(),
        })
    }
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
    /// The release is not newer than the build running.
    NotNewer {
        running: String,
        signed: Version,
    },
    Download(String),
    Digest,
    Signature,
    /// The download is not the release its signature names.
    Mismatch(String),
    /// The signed archive is not one app folder of plain files.
    Unpack(String),
    Write(String),
}

impl fmt::Display for UpdateFault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::RunningBuild { why, retry_at } => write!(f, "Could not prepare the update: {why}. Trying again at {retry_at}."),
            Self::BelowFloor { running, floor } => write!(f, "The running build {running} is older than {floor}, the oldest this update moves from."),
            Self::NotNewer { running, signed } => write!(f, "The update {signed} is not newer than the running build {running}."),
            Self::Download(why) => write!(f, "The update did not download: {why}."),
            Self::Digest => f.write_str("The download is not the build its signature names."),
            Self::Signature => f.write_str("The download's signature is not the app's."),
            Self::Mismatch(why) => write!(f, "The download is not the release its signature names: {why}."),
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
    url: String,
    signature: String,
}

/// `major.minor.patch`, anything after a `+` or `-` aside.
pub fn version_of(text: &str) -> Option<Version> {
    let core = text.split(['+', '-']).next()?;
    let mut parts = core.split('.').map(|part| part.parse::<u32>().ok());
    let read = Version { major: parts.next()??, minor: parts.next()??, patch: parts.next()?? };
    parts.next().is_none().then_some(read)
}

/// The files of a `.tar.gz` holding one app folder, each path inside that folder. Folders are
/// implied by their files; a link, a device or a path that leaves the folder is refused.
/// One file of the app folder: its path inside, its bytes, and whether it is a program the system runs.
struct Unpacked {
    path: PathBuf,
    bytes: Vec<u8>,
    program: bool,
}

fn unpack(archive: &[u8]) -> Result<Vec<Unpacked>, String> {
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
                let program = entry.header().mode().map_err(|error| error.to_string())? & 0o111 != 0;
                files.push(Unpacked { path: inside, bytes, program });
            }
            kind => return Err(format!("{} is a {kind:?}, not a file", path.display())),
        }
    }
    if files.is_empty() { Err("it holds no files".into()) } else { Ok(files) }
}

/// The app's own version, from its Info.plist's `CFBundleShortVersionString`.
// shortcut: reads an XML plist only, as `dx bundle` writes it; parse binary plists if a bundler writes one.
fn bundle_version(files: &[Unpacked]) -> Option<&str> {
    let plist = &files.iter().find(|file| file.path == Path::new("Contents/Info.plist"))?.bytes;
    let plist = std::str::from_utf8(plist).ok()?;
    let after = plist.split_once("<key>CFBundleShortVersionString</key>")?.1.trim_start();
    after.strip_prefix("<string>")?.split_once("</string>").map(|(value, _)| value.trim())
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

    /// The version this app runs.
    pub fn running(&self) -> Version {
        self.install.version
    }

    /// A release on the feed newer than this app, or none.
    ///
    /// # Errors
    /// The words for a feed that cannot be read, or that is not one this app's releases write.
    pub async fn check(&self) -> Result<Option<Release>, String> {
        let body = self.get(&self.feed).await.map_err(|why| format!("Could not read the update feed: {why}."))?;
        let unread = || "The update feed is not one Tend's releases write.".to_owned();
        let feed: Feed = serde_json::from_slice(&body).map_err(|_| unread())?;
        let claimed = self.verify.comment(&feed.signature).as_deref().and_then(Signed::read).ok_or_else(unread)?;
        Ok((claimed.version > self.install.version).then_some(Release { version: claimed.version, url: feed.url, signature: feed.signature }))
    }

    pub async fn stage(&self, r: &Release) -> Result<Staged, UpdateFault> {
        let running = read_build(&self.install.socket, &self.w)
            .await
            .map_err(|why| UpdateFault::RunningBuild { why, retry_at: self.w.clock.wall().checked_add(CHECK_EVERY).unwrap_or(At::MAX) })?;
        let artifact = self.get(&r.url).await.map_err(UpdateFault::Download)?;
        let signed = self.verify.verify(&artifact, &r.signature).as_deref().and_then(Signed::read).ok_or(UpdateFault::Signature)?;
        let digest: String = Sha256::digest(&artifact).iter().map(|byte| format!("{byte:02x}")).collect();
        if !digest.eq_ignore_ascii_case(&signed.sha256) {
            return Err(UpdateFault::Digest);
        }
        let Some(running_version) = version_of(running.strip_prefix(DAEMON_BUILD).unwrap_or(&running)).filter(|at| *at >= signed.floor) else {
            return Err(UpdateFault::BelowFloor { running, floor: signed.floor });
        };
        if signed.version <= running_version.max(self.install.version) {
            return Err(UpdateFault::NotNewer { running, signed: signed.version });
        }
        let file = r.url.rsplit('/').next().unwrap_or_default();
        if file != signed.file {
            return Err(UpdateFault::Mismatch(format!("the signature names {}, not {file}", signed.file)));
        }
        let unpacked = unpack(&artifact).map_err(UpdateFault::Unpack)?;
        let inside = bundle_version(&unpacked).unwrap_or("no version");
        if version_of(inside) != Some(signed.version) {
            return Err(UpdateFault::Mismatch(format!("the build inside is {inside}, not the signed {}", signed.version)));
        }
        let dir = self.install.data_dir.join("updates").join(signed.version.to_string());
        let write = |error: std::io::Error| UpdateFault::Write(error.to_string());
        self.w.files.remove(&dir).await.map_err(write)?;
        for file in unpacked {
            let (at, bytes) = (dir.join(&file.path), file.bytes.into());
            let written = if file.program { self.w.files.write_program(&at, bytes).await } else { self.w.files.write_atomic(&at, bytes).await };
            written.map_err(write)?;
        }
        Ok(Staged { version: signed.version, dir })
    }

    pub async fn swap(&self, s: Staged, hold: &dyn Hold) -> SwapOutcome {
        let _held = match hold.idle().await {
            Ok(held) => held,
            Err(why) => return SwapOutcome::Held(why),
        };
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
