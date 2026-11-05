//! The state document in the Rust app's own data folder: its one writer, the kept generations a bad
//! write falls back to, the quarantine of a document that cannot be read, and the migration ladder,
//! which starts at the Rust app's first schema. Nothing here reads the TS state document.
//!
//! On disk: `state.json` names the root of a tree of parts in `parts/`, each named by its hash;
//! `state.json.1` to `.3` are the documents before it. A commit writes the parts it changed and
//! the nodes above them, then the new `state.json`, so it lands whole or not at all.

mod doc;
mod ladder;
mod parts;

use std::collections::{BTreeMap, HashSet};
use std::fmt;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::{StreamExt, TryStreamExt, stream};
use serde::{Deserialize, Serialize};
use tend_world::{At, Bytes, Files, Install, Lock, LockFault, World};
use tokio::sync::{Mutex, watch};

use doc::Part;
pub use doc::{Doc, Key, KeyError, Revision};
use parts::{Hash, Shelf, Tree, Unread};

/// A rung takes the document from its schema to the next one.
type Rung = fn(&mut Doc);

/// Rung `n` takes schema `n + 1` to `n + 2`. Every change of shape is a rung here; nothing else
/// rewrites a stored document.
const LADDER: &[Rung] = &[
    ladder::gardens_say_their_end,
    ladder::tendies_name_their_garden,
    ladder::gardens_pick_their_own,
    ladder::sessions_hold_no_pane,
    ladder::gardens_keep_a_colour,
    ladder::the_judging_store_is_homes,
];

/// The schema this build writes.
pub const SCHEMA: u32 = schema_of(LADDER);

/// How many documents before the current one are kept.
const KEPT: usize = 3;

const fn schema_of(ladder: &[Rung]) -> u32 {
    1 + ladder.len() as u32
}

/// What a commit's change asks for: its edits written as one revision, or dropped.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[must_use]
pub enum Change {
    Write,
    Discard,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OpenRefusal {
    /// Another writer holds the folder; `by` names it.
    Held {
        by: String,
    },
    /// The document was written by a newer build; it stays in place.
    Newer {
        found: u32,
        ours: u32,
    },
    Io(String),
}

impl From<io::Error> for OpenRefusal {
    fn from(e: io::Error) -> OpenRefusal {
        OpenRefusal::Io(e.to_string())
    }
}

impl fmt::Display for OpenRefusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            OpenRefusal::Held { by } => write!(f, "the state folder is held by {by}"),
            OpenRefusal::Newer { found, ours } => write!(f, "the state document is schema {found}, newer than this build's {ours}"),
            OpenRefusal::Io(why) => write!(f, "the state folder could not be opened: {why}"),
        }
    }
}

impl std::error::Error for OpenRefusal {}

/// A commit that did not land; the document stays at the revision before it.
#[derive(Debug)]
pub struct CommitFault(pub io::Error);

impl fmt::Display for CommitFault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "the state document could not be written: {}", self.0)
    }
}

impl std::error::Error for CommitFault {}

impl From<io::Error> for CommitFault {
    fn from(e: io::Error) -> CommitFault {
        CommitFault(e)
    }
}

impl From<serde_json::Error> for CommitFault {
    fn from(e: serde_json::Error) -> CommitFault {
        CommitFault(e.into())
    }
}

/// A restore that did not happen; the document is as it was.
#[derive(Debug)]
pub enum RestoreRefusal {
    /// No document is kept at this generation (only `.1` to `.3` are, when written).
    NotKept(usize),
    /// The folder could not be taken: a writer holds it, or it did not open.
    Open(OpenRefusal),
    /// The kept document does not read back whole, or a newer build wrote it.
    Unreadable(String),
    Write(CommitFault),
}

impl fmt::Display for RestoreRefusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            RestoreRefusal::NotKept(generation) => write!(f, "no state document is kept at generation {generation}"),
            RestoreRefusal::Open(refusal) => refusal.fmt(f),
            RestoreRefusal::Unreadable(why) => write!(f, "the kept state document cannot be restored: {why}"),
            RestoreRefusal::Write(fault) => fault.fmt(f),
        }
    }
}

impl std::error::Error for RestoreRefusal {}

/// How the document was found at open.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Opened {
    /// The kept document booted from: 0 is the current one.
    pub generation: usize,
    /// Documents that could not be read, copied aside under these names before their originals
    /// were removed.
    pub set_aside: Vec<PathBuf>,
    /// The schema the booted document was written at; below `SCHEMA` it climbed the ladder.
    pub read_schema: u32,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Spine {
    schema: u32,
    revision: u64,
    root: Option<Hash>,
}

/// One document per kept slot, as the parts it names: `state.json`, then `.1` to `.3`.
type Slots = [Option<HashSet<Hash>>; KEPT + 1];

struct Held {
    doc: Arc<Doc>,
    tree: Tree,
    slots: Slots,
    /// The folder's lock, until the writer lets go.
    lock: Option<Lock>,
}

pub struct Writer {
    files: Arc<dyn Files>,
    dir: PathBuf,
    shelf: Shelf,
    schema: u32,
    held: Mutex<Held>,
    published: watch::Sender<Arc<Doc>>,
    opened: Opened,
    letting_go: std::sync::atomic::AtomicBool,
}

fn document(dir: &Path, generation: usize) -> PathBuf {
    match generation {
        0 => dir.join("state.json"),
        n => dir.join(format!("state.json.{n}")),
    }
}

struct Loaded {
    schema: u32,
    revision: Revision,
    tree: Tree,
    parts: BTreeMap<Key, Part>,
}

fn spine_of(bytes: &[u8]) -> Result<Spine, Unread> {
    match serde_json::from_slice::<Spine>(bytes) {
        Ok(spine) if spine.schema == 0 => Err(Unread::Broken("schema 0 precedes the first".to_owned())),
        Ok(spine) => Ok(spine),
        Err(e) => Err(Unread::Broken(format!("not a state document: {e}"))),
    }
}

async fn load(shelf: &Shelf, bytes: &[u8], ours: u32) -> Result<Loaded, Unread> {
    let spine = spine_of(bytes)?;
    if spine.schema > ours {
        return Err(Unread::Newer(spine.schema));
    }
    let tree = Tree::read(shelf, spine.root).await?;
    let entries: Vec<(Key, Hash)> = tree.entries().map(|(k, h)| (k.clone(), h.clone())).collect();
    let parts = stream::iter(entries).map(|(k, h)| async move { shelf.read(&h).await.map(|b| (k, Part::new(b))) }).buffered(64).try_collect().await?;
    Ok(Loaded { schema: spine.schema, revision: Revision(spine.revision), tree, parts })
}

/// The parts a kept document names, or none when it does not read back.
async fn named_by(shelf: &Shelf, bytes: &[u8]) -> io::Result<Option<HashSet<Hash>>> {
    let tree = match spine_of(bytes) {
        Ok(spine) => Tree::read(shelf, spine.root).await,
        Err(unread) => Err(unread),
    };
    match tree {
        Ok(tree) => Ok(Some(tree.hashes())),
        Err(Unread::Io(e)) => Err(e),
        Err(Unread::Newer(_) | Unread::Broken(_)) => Ok(None),
    }
}

/// Takes the folder's `writer.lock` for this process, or answers who holds it. The system lets it
/// go when the process ends, so a writer that crashed never locks the next one out.
async fn take(dir: &Path, w: &World) -> Result<Lock, OpenRefusal> {
    let holder = format!("process {} since {}", std::process::id(), w.clock.wall());
    w.files.lock(&dir.join("writer.lock"), &holder).await.map_err(|fault| match fault {
        LockFault::Held { by } if by.is_empty() => OpenRefusal::Held { by: "a writer that has not named itself yet".to_owned() },
        LockFault::Held { by } => OpenRefusal::Held { by },
        LockFault::Io(e) => e.into(),
    })
}

fn aside(path: &Path, at: At) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(format!(".rejected-{}", at.to_string().replace(':', "-")));
    PathBuf::from(name)
}

/// The state folder of `install`.
pub fn folder(install: &Install) -> PathBuf {
    install.state_dir()
}

/// Puts kept generation `generation` of `install`'s state back as the current document, as the next
/// revision; the document it replaces is kept as generation 1. Takes the writer's lock, so it is
/// refused while a daemon holds the writer. The helper's `rollback` job is its one caller.
///
/// # Errors
/// No document is kept at `generation`, the folder does not open (a daemon holds it, or the disk
/// refused), the kept document does not read back whole or is newer than this build, or the write
/// failed; the document is then as it was.
pub async fn restore(install: &Install, generation: usize, w: &World) -> Result<Revision, RestoreRefusal> {
    if generation == 0 || generation > KEPT {
        return Err(RestoreRefusal::NotKept(generation));
    }
    let dir = folder(install);
    let (writer, _) = Writer::open(&dir, w).await.map_err(RestoreRefusal::Open)?;
    let bytes = match writer.files.read(&document(&dir, generation)).await {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Err(RestoreRefusal::NotKept(generation)),
        read => read.map_err(|e| RestoreRefusal::Open(e.into()))?,
    };
    let loaded = load(&writer.shelf, &bytes, writer.schema).await.map_err(|unread| match unread {
        Unread::Newer(found) => RestoreRefusal::Unreadable(format!("it is schema {found}, newer than this build's {}", writer.schema)),
        Unread::Broken(why) => RestoreRefusal::Unreadable(why),
        Unread::Io(e) => RestoreRefusal::Open(e.into()),
    })?;
    let mut held = writer.held.lock().await;
    let mut next = (*held.doc).clone();
    let differs = |k: &Key| next.parts.get(k).map(Part::hash) != loaded.parts.get(k).map(Part::hash);
    let touched = next.parts.keys().chain(loaded.parts.keys()).filter(|k| differs(k)).cloned().collect();
    next.parts = loaded.parts;
    next.touched = touched;
    LADDER[(loaded.schema as usize).saturating_sub(1)..].iter().for_each(|rung| rung(&mut next));
    writer.write(&mut held, next).await.map_err(RestoreRefusal::Write)
}

impl Writer {
    /// Takes the state folder `dir` and reads its document: the newest kept one that reads back
    /// whole, with any newer that does not set aside, or an empty one when none is left. When a set
    /// aside document names its revision, the booted one is written at once past it, so no revision
    /// a client was served is handed out again for other content (KI-32). A set-aside original is
    /// removed only after that write, so a boot the disk refuses leaves it for the next open.
    pub async fn open(dir: &Path, w: &World) -> Result<(Writer, Doc), OpenRefusal> {
        Writer::open_on(dir, w, LADDER).await
    }

    async fn open_on(dir: &Path, w: &World, ladder: &[Rung]) -> Result<(Writer, Doc), OpenRefusal> {
        let lock = take(dir, w).await?;
        let shelf = Shelf::new(w.files.clone(), dir.join("parts"));
        let ours = schema_of(ladder);
        let mut slots = Slots::default();
        let mut set_aside = Vec::new();
        let mut broken = Vec::new();
        let mut served: Option<Revision> = None;
        let mut booted: Option<(usize, Loaded)> = None;
        for (generation, slot) in slots.iter_mut().enumerate() {
            let path = document(dir, generation);
            let bytes = match w.files.read(&path).await {
                Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
                read => read?,
            };
            if booted.is_some() {
                *slot = named_by(&shelf, &bytes).await?;
                continue;
            }
            match load(&shelf, &bytes, ours).await {
                Ok(loaded) => {
                    *slot = Some(loaded.tree.hashes());
                    booted = Some((generation, loaded));
                }
                Err(Unread::Newer(found)) => return Err(OpenRefusal::Newer { found, ours }),
                Err(Unread::Io(e)) => return Err(e.into()),
                Err(Unread::Broken(why)) => {
                    served = served.max(spine_of(&bytes).ok().map(|spine| Revision(spine.revision)));
                    let to = aside(&path, w.clock.wall());
                    w.files.write_private(&to, bytes).await?;
                    tracing::warn!(document = %path.display(), set_aside = %to.display(), %why, "a state document that cannot be read was set aside");
                    set_aside.push(to);
                    broken.push(path);
                }
            }
        }
        shelf.sweep(&slots.iter().flatten().flatten().cloned().collect()).await;
        let (generation, loaded) = booted.unwrap_or((0, Loaded { schema: ours, revision: Revision::default(), tree: Tree::empty(), parts: BTreeMap::new() }));
        let doc = Doc { revision: loaded.revision, parts: loaded.parts, touched: Default::default() };
        let (published, _) = watch::channel(Arc::new(doc.clone()));
        let writer = Writer {
            files: w.files.clone(),
            dir: dir.to_path_buf(),
            shelf,
            schema: ours,
            held: Mutex::new(Held { doc: Arc::new(doc), tree: loaded.tree, slots, lock: Some(lock) }),
            published,
            opened: Opened { generation, set_aside, read_schema: loaded.schema },
            letting_go: std::sync::atomic::AtomicBool::new(false),
        };
        let climbing = &ladder[(loaded.schema as usize).saturating_sub(1)..];
        let wrote = !climbing.is_empty() || served.is_some();
        if wrote {
            let mut held = writer.held.lock().await;
            let mut next = (*held.doc).clone();
            next.revision = next.revision.max(served.unwrap_or_default());
            climbing.iter().for_each(|rung| rung(&mut next));
            writer.write(&mut held, next).await.map_err(|e| OpenRefusal::Io(e.to_string()))?;
        }
        for path in broken.iter().filter(|path| !wrote || **path != document(dir, 0)) {
            w.files.remove(path).await?;
        }
        let doc = (**writer.published.borrow()).clone();
        Ok((writer, doc))
    }

    /// Applies `f` to the current document and writes what it changed as the next revision. A
    /// change that is discarded, or that changes nothing, writes nothing and keeps the revision.
    pub async fn commit(&self, f: impl FnOnce(&mut Doc) -> Change) -> Result<Revision, CommitFault> {
        let mut held = self.held.lock().await;
        if held.lock.is_none() {
            return Err(CommitFault(io::Error::other("this writer let go of the state document")));
        }
        let mut next = (*held.doc).clone();
        let written = if f(&mut next) == Change::Discard || next.touched.is_empty() { Ok(held.doc.revision) } else { self.write(&mut held, next).await };
        if self.letting_go.load(std::sync::atomic::Ordering::Acquire) {
            held.lock = None;
        }
        written
    }

    /// `commit` for a change that can refuse: what `f` answers, its edits written as one revision, or
    /// its refusal with nothing written.
    ///
    /// # Errors
    /// The commit that did not land.
    pub async fn try_commit<T, E>(&self, f: impl FnOnce(&mut Doc) -> Result<T, E>) -> Result<Result<T, E>, CommitFault> {
        let mut answered = None;
        self.commit(|doc| {
            let answer = f(doc);
            let change = if answer.is_ok() { Change::Write } else { Change::Discard };
            answered = Some(answer);
            change
        })
        .await?;
        answered.ok_or_else(|| CommitFault(io::Error::other("the change never ran")))
    }

    /// Lets go of the folder's lock, so the next writer opens it at once; a commit in flight
    /// finishes first and lets go as it ends. Every later commit is refused.
    pub fn let_go(&self) {
        self.letting_go.store(true, std::sync::atomic::Ordering::Release);
        if let Ok(mut held) = self.held.try_lock() {
            held.lock = None;
        }
    }

    /// The document as of each commit.
    pub fn watch(&self) -> watch::Receiver<Arc<Doc>> {
        self.published.subscribe()
    }

    pub fn opened(&self) -> &Opened {
        &self.opened
    }

    async fn write(&self, held: &mut Held, mut next: Doc) -> Result<Revision, CommitFault> {
        let touched = std::mem::take(&mut next.touched);
        next.revision = Revision(next.revision.0 + 1);
        let mut tree = held.tree.clone();
        let mut fresh: Vec<(Hash, Bytes)> = touched.iter().filter_map(|k| next.parts.get(k)).map(|p| (p.hash().clone(), p.bytes().clone())).collect();
        fresh.extend(tree.update(touched.into_iter().map(|k| {
            let hash = next.parts.get(&k).map(|p| p.hash().clone());
            (k, hash)
        }))?);
        let on_disk = |h: &Hash| held.slots.iter().flatten().any(|s| s.contains(h));
        let mut seen = HashSet::new();
        fresh.retain(|(h, _)| !on_disk(h) && seen.insert(h.clone()));
        self.shelf.keep(fresh).await?;

        let mut dropped = Vec::new();
        let gap = held.slots[..KEPT].iter().position(Option::is_none).unwrap_or(KEPT);
        for generation in (1..=gap).rev() {
            match self.files.rename(&document(&self.dir, generation - 1), &document(&self.dir, generation)).await {
                Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                Err(e) => return Err(e.into()),
                Ok(()) => {
                    let moved = held.slots[generation - 1].take();
                    dropped.extend(std::mem::replace(&mut held.slots[generation], moved));
                }
            }
        }
        let spine = Spine { schema: self.schema, revision: next.revision.0, root: tree.root.clone() };
        self.files.write_private(&document(&self.dir, 0), Bytes::from(serde_json::to_vec(&spine)?)).await?;
        held.slots[0] = Some(tree.hashes());

        for gone in dropped.iter().flatten().filter(|h| !held.slots.iter().flatten().any(|s| s.contains(*h))) {
            self.shelf.remove(gone).await;
        }
        held.tree = tree;
        held.doc = Arc::new(next);
        self.published.send_replace(held.doc.clone());
        Ok(held.doc.revision)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use serde_json::{Value, json};

    use super::*;

    fn climbed(doc: &mut Doc) {
        doc.put(Key::parse("notes/climbed").unwrap(), json!(true)).unwrap();
    }

    fn world() -> (World, tempfile::TempDir) {
        let temp = tempfile::tempdir().unwrap();
        (World { files: World::real().files, ..World::fake().world }, temp)
    }

    #[tokio::test]
    async fn an_older_document_climbs_each_rung_once_and_is_written_at_the_new_schema() {
        let (w, temp) = world();
        let dir = temp.path().join("state");
        let (writer, _) = Writer::open_on(&dir, &w, &[]).await.unwrap();
        writer
            .commit(|doc| {
                doc.put(Key::parse("notes/a").unwrap(), json!(1)).unwrap();
                Change::Write
            })
            .await
            .unwrap();
        drop(writer);

        let (writer, doc) = Writer::open_on(&dir, &w, &[climbed]).await.unwrap();
        assert_eq!(writer.opened().read_schema, 1);
        assert_eq!(doc.get::<Value>(&Key::parse("notes/climbed").unwrap()).unwrap().as_deref(), Some(&json!(true)));
        assert_eq!(doc.revision(), Revision(2));
        drop(writer);

        let (writer, doc) = Writer::open_on(&dir, &w, &[climbed]).await.unwrap();
        assert_eq!(writer.opened().read_schema, 2);
        assert_eq!(doc.revision(), Revision(2));
        drop(writer);
        let refused = Writer::open_on(&dir, &w, &[]).await.err();
        assert_eq!(refused, Some(OpenRefusal::Newer { found: 2, ours: 1 }));
    }
}
