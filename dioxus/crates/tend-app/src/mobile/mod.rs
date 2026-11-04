//! A23 the phone runtime: what the phone app launches with (its sealed line to home and its own
//! build), the same-version rule against the home it reaches, deep links that open a board path,
//! and where a download is saved. `kept` holds the pairing across launches, `door` draws the screens
//! before a board, and `root` is the phone's own root over them.

pub mod door;
pub mod kept;
#[cfg(feature = "phone")]
pub mod root;

use std::cmp::Ordering;
use std::fmt;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tend_line::{Line, LineFault, Request};
use tend_view::{BoardPath, Subject};
use tend_wire::stream::BuildId;
use tend_world::{Bytes, Files};

/// What the phone app launches with: its line to home and the build it runs.
pub struct LaunchConfig {
    pub line: Arc<Line>,
    pub build: BuildId,
}

pub fn mobile_launch(line: Line, build: BuildId) -> LaunchConfig {
    LaunchConfig { line: Arc::new(line), build }
}

/// Why the phone refuses the home it reached.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outdated {
    /// The home runs another build than this app.
    Skew { phone: BuildId, home: BuildId },
    /// The home did not say which build it runs.
    Unread(String),
    /// The line never answered: a sign-out sends the phone back to pairing, a line that is down
    /// waits on the retry ladder; neither is a build skew.
    Line(LineFault),
}

impl fmt::Display for Outdated {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Skew { phone, home } => f.write_str(match compare(phone.as_str(), home.as_str()) {
                Some(Ordering::Less) => "This phone's Tend is older than your Mac's. Update it, then open it again.",
                Some(Ordering::Greater) => "Your Mac's Tend is older than this phone's. Update it, then open this app again.",
                _ => "This phone's Tend and your Mac's are different builds. Install the same one on both, then open this app again.",
            }),
            Self::Unread(why) => write!(f, "Tend at home did not say which build it runs: {why}"),
            Self::Line(fault) => write!(f, "{fault}"),
        }
    }
}

impl std::error::Error for Outdated {}

fn compare(phone: &str, home: &str) -> Option<Ordering> {
    Some(semver::Version::parse(phone).ok()?.cmp_precedence(&semver::Version::parse(home).ok()?))
}

/// The phone runs only against a home of its own build.
///
/// # Errors
/// `Skew` naming both builds when they differ.
pub fn same_version(phone: &BuildId, home: &BuildId) -> Result<(), Outdated> {
    if phone == home { Ok(()) } else { Err(Outdated::Skew { phone: phone.clone(), home: home.clone() }) }
}

impl LaunchConfig {
    /// Reads the home's build over the line (its health needs no credential) and holds it to this
    /// app's.
    ///
    /// # Errors
    /// What [`Outdated`] names; only `Skew` and `Unread` are the outdated screen.
    pub async fn check_version(&self) -> Result<(), Outdated> {
        let health = Request { method: "GET".to_owned(), path: "/v1/health".to_owned(), headers: Vec::new(), body: None };
        let mut answer = self.line.request(health).await.map_err(Outdated::Line)?;
        let mut body = Vec::new();
        while let Some(chunk) = answer.body.next().await {
            body.extend_from_slice(&chunk.map_err(Outdated::Line)?);
        }
        let read: serde_json::Value = serde_json::from_slice(&body).map_err(|error| Outdated::Unread(error.to_string()))?;
        let named =
            read.get("buildId").and_then(serde_json::Value::as_str).ok_or_else(|| Outdated::Unread(format!("its health answered {}", answer.status)))?;
        let home = BuildId::parse(named).map_err(|error| Outdated::Unread(error.to_string()))?;
        same_version(&self.build, &home)
    }
}

/// The board path a deep link opens: `tend://open/garden/<id>/agent/<id>`, each board opened over
/// the one before it from Home, so the crumbs read Home › garden › agent; `tend://open` is Home and
/// `tend://open/settings` Settings. `None` for any other link.
pub fn opened(link: &str) -> Option<BoardPath> {
    let rest = if link == "tend://open" { "" } else { link.strip_prefix("tend://open/")? };
    let mut words = rest.split('/').filter(|word| !word.is_empty());
    let mut path = BoardPath::home();
    while let Some(kind) = words.next() {
        let subject = match kind {
            "settings" => Subject::Settings,
            "garden" => Subject::Garden(words.next()?.parse().ok()?),
            "agent" => Subject::Agent(words.next()?.parse().ok()?),
            "code-tendy" => Subject::CodeTendy(words.next()?.parse().ok()?),
            _ => return None,
        };
        path.open(subject);
    }
    Some(path)
}

/// Saves a download into `dir` under the last part of `name` the home gave it, never over a file
/// already there (`report.pdf`, then `report (2).pdf`), and answers where it went.
///
/// # Errors
/// The folder could not be listed or the file written.
pub async fn save(files: &dyn Files, dir: &Path, name: &str, body: Bytes) -> io::Result<PathBuf> {
    let base = name.rsplit(['/', '\\']).next().filter(|base| !matches!(*base, "" | "." | "..")).unwrap_or("download");
    files.create_dir_all(dir).await?;
    let taken = files.list(dir).await?;
    let (stem, ext) = match base.rfind('.') {
        Some(at) if at > 0 => base.split_at(at),
        _ => (base, ""),
    };
    let at = std::iter::once(dir.join(base))
        .chain((2..).map(|n| dir.join(format!("{stem} ({n}){ext}"))))
        .find(|candidate| !taken.contains(candidate))
        .unwrap_or_else(|| dir.join(base));
    files.write_atomic(&at, body).await?;
    Ok(at)
}
