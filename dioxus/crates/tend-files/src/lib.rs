//! A session's desk: its worktree's files, listed, read and written for the person, never outside
//! the worktree its record holds (D11), every link followed; the files its agent reveals to the
//! person; and the files it gives them, copied into Tend's own folder and held in its record, so
//! ending it frees them.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use tend_sdk::{SessionLookup, SessionRef};
use tend_sessions::{GivenFile, Holding, Refused, Sessions};
use tend_wire::next::{Answer, Done, Refusal, RefusalKind, SessionId, closest};
use tend_world::{Bytes, FileKind, World};
use tokio::sync::watch;

fn refusal(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

/// A place on a desk, relative to it: never absolute, never through `..`; empty is the desk itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RelPath(String);

impl RelPath {
    /// # Errors
    /// `Invalid`, naming `text`, for an absolute path or one with a `..` segment.
    pub fn parse(text: &str) -> Result<RelPath, Refusal> {
        let parts: Vec<&str> = text.split('/').filter(|part| !matches!(*part, "" | ".")).collect();
        if text.starts_with('/') || parts.contains(&"..") {
            return Err(refusal(RefusalKind::Invalid, format!("\"{text}\" names a place outside the desk")));
        }
        Ok(RelPath(parts.join("/")))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// One entry of a desk's folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub name: String,
    pub folder: bool,
}

pub struct Desk {
    sessions: Arc<Sessions>,
    w: World,
    given: PathBuf,
    /// The latest file each live session's agent showed the person.
    revealed: Mutex<BTreeMap<SessionId, watch::Sender<Option<RelPath>>>>,
}

impl Desk {
    /// The desks of `sessions`' sessions; given files are copied into `given`, Tend's own folder.
    pub fn new(sessions: Arc<Sessions>, w: World, given: PathBuf) -> Desk {
        Desk { sessions, w, given, revealed: Mutex::default() }
    }

    /// The live session `s`, else why not: ended is `Gone`, unheld `Unknown` with the closest.
    fn live(&self, s: &SessionId) -> Result<Vec<Holding>, Refusal> {
        let Some(view) = self.sessions.get(&SessionRef::from(s)) else {
            let roster = self.sessions.watch().borrow().clone();
            let closest = closest(s.as_str(), roster.entries.iter().map(|entry| entry.id.as_str()));
            return Err(refusal(RefusalKind::Unknown { closest }, format!("no session {s} is live")));
        };
        match view.ended {
            Some(_) => Err(refusal(RefusalKind::Gone, format!("{s} has ended"))),
            None => Ok(view.holdings),
        }
    }

    /// The real folder of `s`'s desk: the worktree its live record holds.
    async fn root(&self, s: &SessionId) -> Result<PathBuf, Refusal> {
        let folder = self.live(s)?.into_iter().find_map(|holding| match holding {
            Holding::Worktree(wt) => Some(wt.path),
            _ => None,
        });
        let folder = folder.ok_or_else(|| refusal(RefusalKind::Invalid, format!("{s} works in no worktree, so it has no desk")))?;
        self.w.files.canonicalize(&folder).await.map_err(|error| refusal(RefusalKind::Gone, format!("{s}'s desk at {} is gone: {error}", folder.display())))
    }

    /// Where `p` lands on `s`'s desk, every link followed; refused when that is outside it.
    async fn place(&self, s: &SessionId, p: &RelPath) -> Result<PathBuf, Refusal> {
        let root = self.root(s).await?;
        let real = match self.w.files.canonicalize(&root.join(p.as_str())).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Err(refusal(RefusalKind::Gone, format!("{s}'s desk holds no {}", p.as_str()))),
            found => found.map_err(|error| refusal(RefusalKind::Unreachable, format!("{} on {s}'s desk: {error}", p.as_str())))?,
        };
        match real.starts_with(&root) {
            true => Ok(real),
            false => Err(outside(s, p)),
        }
    }

    /// The entries of `folder` on `s`'s desk, folders first, then by name; never `.git`.
    pub async fn tree(&self, s: &SessionId, folder: &RelPath) -> Result<Vec<Entry>, Refusal> {
        let place = self.place(s, folder).await?;
        let listed = self.w.files.list(&place).await.map_err(|error| refusal(RefusalKind::Invalid, format!("{} is no folder: {error}", folder.as_str())))?;
        let mut entries = Vec::new();
        for path in listed {
            let Some(name) = path.file_name().and_then(|name| name.to_str()).filter(|name| *name != ".git") else { continue };
            let folder = matches!(self.followed(&path).await, Ok(FileKind::Folder));
            entries.push(Entry { name: name.to_owned(), folder });
        }
        entries.sort_by(|a, b| b.folder.cmp(&a.folder).then_with(|| a.name.cmp(&b.name)));
        Ok(entries)
    }

    /// The text of the file `p` on `s`'s desk; a folder, or a file that is not text, is refused.
    pub async fn read(&self, s: &SessionId, p: &RelPath) -> Result<String, Refusal> {
        let place = self.place(s, p).await?;
        if !matches!(self.w.files.kind(&place).await, Ok(FileKind::File)) {
            return Err(refusal(RefusalKind::Invalid, format!("{} is no file", p.as_str())));
        }
        // shortcut: the whole file is read, whatever its size; cap it once desks hold files too large to show.
        let bytes = self.w.files.read(&place).await.map_err(|error| refusal(RefusalKind::Invalid, format!("{} is no file: {error}", p.as_str())))?;
        let not_text = || refusal(RefusalKind::Invalid, format!("{} is not text", p.as_str()));
        if bytes.contains(&0) {
            return Err(not_text());
        }
        String::from_utf8(bytes.to_vec()).map_err(|_| not_text())
    }

    /// Writes the file `p` on `s`'s desk whole, making its folders; refused when any part of the
    /// path already there is a link leading outside the desk.
    pub async fn write(&self, s: &SessionId, p: &RelPath, b: Bytes) -> Result<(), Refusal> {
        if p.as_str().is_empty() {
            return Err(refusal(RefusalKind::Invalid, "the desk itself is a folder, not a file"));
        }
        let root = self.root(s).await?;
        let mut at = root.clone();
        for part in p.as_str().split('/') {
            at.push(part);
            let linked = self.w.files.is_symlink(&at).await.map_err(|error| refusal(RefusalKind::Unreachable, error.to_string()))?;
            if linked && !self.w.files.canonicalize(&at).await.is_ok_and(|real| real.starts_with(&root)) {
                return Err(outside(s, p));
            }
        }
        self.w.files.write_atomic(&at, b).await.map_err(|error| refusal(RefusalKind::Unreachable, format!("{} was not written: {error}", p.as_str())))
    }

    /// Shows the person the file `p` on `s`'s desk, through `reveals(s)`; a folder, the desk
    /// itself among them, is refused.
    pub async fn reveal(&self, s: &SessionId, p: &RelPath) -> Answer {
        let place = match self.place(s, p).await {
            Ok(place) => place,
            Err(refused) => return Answer::Refused(refused),
        };
        let why = match self.followed(&place).await {
            Ok(FileKind::File) => {
                self.latest(s).send_replace(Some(p.clone()));
                return Answer::Done(Done::new("revealed", p.as_str()));
            }
            Ok(FileKind::Folder) => format!("\"{}\" is a folder; reveal a file in it", p.as_str()),
            _ => format!("\"{}\" is no file", p.as_str()),
        };
        Answer::Refused(refusal(RefusalKind::Invalid, why))
    }

    /// The latest file `s`'s agent revealed, none before its first.
    pub fn reveals(&self, s: &SessionId) -> watch::Receiver<Option<RelPath>> {
        self.latest(s).subscribe()
    }

    /// Where `s`'s latest reveal is kept; ended sessions' are dropped on the way.
    fn latest(&self, s: &SessionId) -> watch::Sender<Option<RelPath>> {
        let mut revealed = self.revealed.lock().unwrap_or_else(PoisonError::into_inner);
        revealed.retain(|id, _| self.sessions.get(&SessionRef::from(id)).is_some_and(|view| view.ended.is_none()));
        revealed.entry(s.clone()).or_insert_with(|| watch::channel(None).0).clone()
    }

    /// Gives the person a copy of the file at `from`, an absolute path, held in `s`'s record until
    /// it ends; a folder, a missing file and a session that is not live are refused.
    pub async fn give(&self, s: &SessionId, from: &Path) -> Answer {
        match self.stage(s, from).await {
            Ok(given) => Answer::Done(Done::new("given", given.name).with("bytes", given.bytes)),
            Err(refused) => Answer::Refused(refused),
        }
    }

    async fn stage(&self, s: &SessionId, from: &Path) -> Result<GivenFile, Refusal> {
        self.live(s)?;
        let invalid = |why: String| refusal(RefusalKind::Invalid, why);
        if !from.is_absolute() {
            return Err(invalid(format!("give the file's absolute path, such as /tmp/out/sheet.csv; {} is relative", from.display())));
        }
        match self.followed(from).await {
            Ok(FileKind::File) => {}
            Ok(FileKind::Folder) => return Err(invalid(format!("{} is a folder: zip it first, then give the zip", from.display()))),
            _ => return Err(invalid(format!("no file Tend can read at {}", from.display()))),
        }
        // shortcut: the whole file is copied through memory, whatever its size; stream it once a give runs large.
        let bytes = self.w.files.read(from).await.map_err(|error| invalid(format!("no file Tend can read at {}: {error}", from.display())))?;
        let name = from.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
        let given = GivenFile { path: self.given.join(self.w.ids.mint().as_str()), name, bytes: u64::try_from(bytes.len()).unwrap_or(u64::MAX) };
        self.w
            .files
            .write_atomic(&given.path, bytes)
            .await
            .map_err(|error| refusal(RefusalKind::Unreachable, format!("Tend could not copy {}: {error}", from.display())))?;
        if let Err(refused) = self.sessions.hold(s, Holding::File(given.clone())).await {
            let _ = self.w.files.remove(&given.path).await;
            return Err(match refused {
                Refused::Ended(_) => refusal(RefusalKind::Gone, format!("{s} has ended")),
                other => refusal(RefusalKind::Unreachable, format!("{s} could not hold {}: {other:?}", given.name)),
            });
        }
        Ok(given)
    }

    /// What `p` is, its links followed: a dangling link is `Missing`.
    async fn followed(&self, p: &Path) -> io::Result<FileKind> {
        match self.w.files.kind(p).await? {
            FileKind::Symlink { .. } => match self.w.files.canonicalize(p).await {
                Ok(real) => self.w.files.kind(&real).await,
                Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(FileKind::Missing),
                Err(error) => Err(error),
            },
            kind => Ok(kind),
        }
    }
}

fn outside(s: &SessionId, p: &RelPath) -> Refusal {
    refusal(RefusalKind::Denied, format!("{} points outside {s}'s desk", p.as_str()))
}
