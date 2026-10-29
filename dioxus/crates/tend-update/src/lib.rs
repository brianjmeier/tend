//! The Rust app's updater core: its own feed and version line. `check` reads the feed; `stage` reads
//! the running daemon's build, holds the release to its version floor, downloads it, checks its
//! digest and signature and stages it; `swap` waits for the hold (nothing working) and moves the
//! staged build into place, keeping the one it replaces.

use std::fmt;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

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
        let dir = self.install.data_dir.join("updates").join(r.version.to_string());
        self.w.files.write_atomic(&dir.join("artifact"), artifact).await.map_err(|error| UpdateFault::Write(error.to_string()))?;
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
