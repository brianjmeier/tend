#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K11's edge into D1 state: what D13 settings, D14 templates and D33 workflows need from the one
//! writer. Written from the D1, D13, D14 and D33 cards and K8's agreed interface before reading
//! the implementation.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use serde::{Deserialize, Serialize};
use tend_state::{Change, Key, OpenRefusal, Writer};
use tend_world::{BoxFuture, Bytes, FakeWorld, Files, Lock, LockFault, MemFiles, World};

const DIR: &str = "/data/dev.tend/state";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Step {
    session: String,
    answer: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Session {
    scarf: String,
    garden: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Fence {
    paths: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Template {
    name: String,
    locked: bool,
}

fn key(text: &str) -> Key {
    Key::parse(text).unwrap()
}

/// A step's journal key as D33 builds it: a sha-256 content hash, hex.
fn step_key(run: &str, n: usize) -> Key {
    key(&format!("workflows/{run}/steps/{n:064x}"))
}

/// Files that count the bytes handed to a write and can be told to refuse every write, rename and
/// removal after the next `allowed` of them, as a full disk would.
struct Disk {
    inner: Arc<MemFiles>,
    written: AtomicUsize,
    allowed: AtomicUsize,
}

impl Disk {
    fn new(inner: Arc<MemFiles>) -> Arc<Disk> {
        Arc::new(Disk { inner, written: AtomicUsize::new(0), allowed: AtomicUsize::new(usize::MAX) })
    }

    fn world(self: &Arc<Disk>, fake: &FakeWorld) -> World {
        let mut world = fake.world.clone();
        world.files = self.clone();
        world
    }

    fn written(&self) -> usize {
        self.written.load(Ordering::SeqCst)
    }

    fn allow(&self, n: usize) {
        self.allowed.store(n, Ordering::SeqCst);
    }

    fn admit(&self) -> io::Result<()> {
        self.allowed
            .try_update(Ordering::SeqCst, Ordering::SeqCst, |left| left.checked_sub(1))
            .map(drop)
            .map_err(|_| io::Error::new(io::ErrorKind::StorageFull, "the disk is full"))
    }
}

impl Files for Disk {
    fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>> {
        self.inner.read(p)
    }

    fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        if let Err(e) = self.admit() {
            return Box::pin(async move { Err(e) });
        }
        self.written.fetch_add(b.len(), Ordering::SeqCst);
        self.inner.write_atomic(p, b)
    }

    fn write_private(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        if let Err(e) = self.admit() {
            return Box::pin(async move { Err(e) });
        }
        self.written.fetch_add(b.len(), Ordering::SeqCst);
        self.inner.write_private(p, b)
    }

    fn list(&self, p: &Path) -> BoxFuture<'_, io::Result<Vec<PathBuf>>> {
        self.inner.list(p)
    }

    fn rename(&self, from: &Path, to: &Path) -> BoxFuture<'_, io::Result<()>> {
        if let Err(e) = self.admit() {
            return Box::pin(async move { Err(e) });
        }
        self.inner.rename(from, to)
    }

    fn remove(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        if let Err(e) = self.admit() {
            return Box::pin(async move { Err(e) });
        }
        self.inner.remove(p)
    }

    fn is_symlink(&self, p: &Path) -> BoxFuture<'_, io::Result<bool>> {
        self.inner.is_symlink(p)
    }

    fn lock(&self, p: &Path, holder: &str) -> BoxFuture<'_, Result<Lock, LockFault>> {
        self.inner.lock(p, holder)
    }
}

async fn open(world: &World) -> Writer {
    let (writer, _doc) = Writer::open(Path::new(DIR), world).await.unwrap();
    writer
}

/// D33 records a step's journal entry and D11 its spawned session in one commit (D1's Must keep).
async fn spawn_step(writer: &Writer, run: &str, n: usize, session: &str) -> Result<(), ()> {
    let (journal, record) = (step_key(run, n), key(&format!("sessions/{session}")));
    let step = Step { session: session.to_owned(), answer: None };
    let spawned = Session { scarf: "builder".to_owned(), garden: "home".to_owned() };
    writer
        .commit(move |doc| {
            doc.put(journal, &step).unwrap();
            doc.put(record, &spawned).unwrap();
            Change::Write
        })
        .await
        .map(drop)
        .map_err(drop)
}

#[tokio::test]
async fn a_journal_entry_and_its_spawned_session_land_in_one_commit_and_survive_a_handover() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;

    spawn_step(&writer, "id-1", 1, "s-1").await.unwrap();
    drop(writer);
    let (_writer, doc) = Writer::open(Path::new(DIR), &fake.world).await.unwrap();

    let step = doc.get::<Step>(&step_key("id-1", 1)).unwrap().unwrap();
    let session = doc.get::<Session>(&key("sessions/s-1")).unwrap().unwrap();
    assert_eq!(step.session, "s-1");
    assert_eq!(session.scarf, "builder");
}

#[tokio::test]
async fn a_commit_the_disk_refuses_at_any_write_lands_neither_the_step_nor_its_session() {
    for allowed in 0..12 {
        let fake = FakeWorld::new();
        let disk = Disk::new(fake.files.clone());
        let world = disk.world(&fake);
        let writer = open(&world).await;
        spawn_step(&writer, "id-1", 1, "s-1").await.unwrap();
        let before = writer.watch().borrow().revision();

        disk.allow(allowed);
        let landed = spawn_step(&writer, "id-1", 2, "s-2").await.is_ok();
        disk.allow(usize::MAX);

        let live = writer.watch().borrow().clone();
        let step = live.get::<Step>(&step_key("id-1", 2)).unwrap().is_some();
        let session = live.get::<Session>(&key("sessions/s-2")).unwrap().is_some();
        assert_eq!((step, session), (landed, landed), "after {allowed} writes");
        if !landed {
            assert_eq!(live.revision(), before, "after {allowed} writes");
        }
        drop(writer);
        let (_writer, reread) = Writer::open(Path::new(DIR), &world).await.unwrap();
        let step = reread.get::<Step>(&step_key("id-1", 2)).unwrap().is_some();
        let session = reread.get::<Session>(&key("sessions/s-2")).unwrap().is_some();
        assert_eq!((step, session), (landed, landed), "reopened after {allowed} writes");
        assert!(reread.get::<Step>(&step_key("id-1", 1)).unwrap().is_some(), "after {allowed} writes");
    }
}

#[tokio::test]
async fn the_writer_commits_again_after_the_disk_refused_one_commit() {
    let fake = FakeWorld::new();
    let disk = Disk::new(fake.files.clone());
    let writer = open(&disk.world(&fake)).await;

    disk.allow(0);
    assert!(spawn_step(&writer, "id-1", 1, "s-1").await.is_err());
    disk.allow(usize::MAX);
    spawn_step(&writer, "id-1", 1, "s-1").await.unwrap();

    assert!(writer.watch().borrow().get::<Step>(&step_key("id-1", 1)).unwrap().is_some());
}

#[tokio::test]
async fn the_journal_of_one_run_never_lists_another_runs_steps() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    spawn_step(&writer, "id-1", 1, "s-1").await.unwrap();
    spawn_step(&writer, "id-10", 1, "s-2").await.unwrap();
    spawn_step(&writer, "id-1", 2, "s-3").await.unwrap();

    let doc = writer.watch().borrow().clone();
    let listed: Vec<Key> = doc.keys("workflows/id-1").cloned().collect();

    assert_eq!(listed.len(), 2, "{listed:?}");
    assert!(listed.contains(&step_key("id-1", 1)));
    assert!(listed.contains(&step_key("id-1", 2)));
}

#[tokio::test]
async fn a_step_removed_from_the_journal_is_gone_after_a_handover() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    spawn_step(&writer, "id-1", 1, "s-1").await.unwrap();
    spawn_step(&writer, "id-1", 2, "s-2").await.unwrap();

    let gone = step_key("id-1", 2);
    writer
        .commit(move |doc| {
            doc.remove(&gone);
            Change::Write
        })
        .await
        .unwrap();
    drop(writer);
    let (_writer, doc) = Writer::open(Path::new(DIR), &fake.world).await.unwrap();

    assert!(doc.get::<Step>(&step_key("id-1", 2)).unwrap().is_none());
    assert_eq!(doc.keys("workflows/id-1").count(), 1);
}

#[tokio::test]
async fn a_refused_template_write_discards_what_the_closure_changed_and_writes_nothing() {
    let fake = FakeWorld::new();
    let disk = Disk::new(fake.files.clone());
    let writer = open(&disk.world(&fake)).await;
    let home = key("templates/home");
    let locked = Template { name: "Home".to_owned(), locked: true };
    let seeded = (home.clone(), locked.clone());
    writer
        .commit(move |doc| {
            doc.put(seeded.0, &seeded.1).unwrap();
            Change::Write
        })
        .await
        .unwrap();
    let mut watcher = writer.watch();
    let before = watcher.borrow_and_update().revision();
    let written = disk.written();

    let edited = home.clone();
    let revision = writer
        .commit(move |doc| {
            let held = doc.get::<Template>(&edited).unwrap();
            doc.put(edited, &Template { name: "Edited".to_owned(), locked: false }).unwrap();
            if held.is_some_and(|t| t.locked) { Change::Discard } else { Change::Write }
        })
        .await
        .unwrap();

    assert_eq!(revision, before);
    assert_eq!(disk.written(), written);
    assert!(!watcher.has_changed().unwrap());
    assert_eq!(*writer.watch().borrow().get::<Template>(&home).unwrap().unwrap(), locked);
}

#[tokio::test]
async fn writing_the_value_a_setting_already_holds_keeps_the_revision_and_wakes_no_one() {
    let fake = FakeWorld::new();
    let disk = Disk::new(fake.files.clone());
    let writer = open(&disk.world(&fake)).await;
    let fence = key("settings/home/fence-builder");
    let value = Fence { paths: vec!["src/".to_owned()] };
    let first = (fence.clone(), value.clone());
    let at = writer
        .commit(move |doc| {
            doc.put(first.0, &first.1).unwrap();
            Change::Write
        })
        .await
        .unwrap();
    let mut watcher = writer.watch();
    watcher.borrow_and_update();
    let written = disk.written();

    let again = writer
        .commit(move |doc| {
            doc.put(fence, &value).unwrap();
            Change::Write
        })
        .await
        .unwrap();

    assert_eq!(again, at);
    assert_eq!(disk.written(), written);
    assert!(!watcher.has_changed().unwrap());
}

#[tokio::test]
async fn a_typed_read_right_after_a_commit_sees_the_value_at_the_revision_the_commit_answered() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let mut watcher = writer.watch();
    let fence = key("settings/gardens/g-1/fence-builder");
    let value = Fence { paths: vec!["docs/".to_owned()] };
    let put = (fence.clone(), value.clone());

    let revision = writer
        .commit(move |doc| {
            doc.put(put.0, &put.1).unwrap();
            Change::Write
        })
        .await
        .unwrap();

    assert!(watcher.has_changed().unwrap());
    let doc = watcher.borrow_and_update().clone();
    assert_eq!(doc.revision(), revision);
    assert_eq!(*doc.get::<Fence>(&fence).unwrap().unwrap(), value);
}

#[tokio::test]
async fn one_unreadable_setting_fails_only_its_own_read() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    writer
        .commit(|doc| {
            doc.put(key("settings/home/a"), "not a fence").unwrap();
            doc.put(key("settings/home/b"), &Fence { paths: vec![] }).unwrap();
            Change::Write
        })
        .await
        .unwrap();
    drop(writer);

    let (_writer, doc) = Writer::open(Path::new(DIR), &fake.world).await.unwrap();

    assert!(doc.get::<Fence>(&key("settings/home/a")).is_err());
    assert_eq!(*doc.get::<Fence>(&key("settings/home/b")).unwrap().unwrap(), Fence { paths: vec![] });
}

#[tokio::test]
async fn two_stores_committing_at_once_both_land() {
    let fake = FakeWorld::new();
    let writer = Arc::new(open(&fake.world).await);

    let settings = {
        let writer = writer.clone();
        tokio::spawn(async move {
            writer
                .commit(|doc| {
                    doc.put(key("settings/home/x"), &Fence { paths: vec![] }).unwrap();
                    Change::Write
                })
                .await
                .unwrap()
        })
    };
    let workflows = {
        let writer = writer.clone();
        tokio::spawn(async move { spawn_step(&writer, "id-1", 1, "s-1").await.unwrap() })
    };
    settings.await.unwrap();
    workflows.await.unwrap();

    let doc = writer.watch().borrow().clone();
    assert!(doc.get::<Fence>(&key("settings/home/x")).unwrap().is_some());
    assert!(doc.get::<Step>(&step_key("id-1", 1)).unwrap().is_some());
}

#[tokio::test]
async fn appending_one_step_to_a_long_journal_writes_only_what_changed() {
    let fake = FakeWorld::new();
    let disk = Disk::new(fake.files.clone());
    let writer = open(&disk.world(&fake)).await;
    let brief = "x".repeat(200);
    writer
        .commit(move |doc| {
            for n in 0..2_000 {
                doc.put(step_key("id-1", n), &Step { session: format!("s-{n}"), answer: Some(brief.clone()) }).unwrap();
            }
            Change::Write
        })
        .await
        .unwrap();
    let whole = disk.written();
    assert!(whole > 400_000, "the journal is {whole} bytes");

    spawn_step(&writer, "id-1", 2_000, "s-2000").await.unwrap();

    let appended = disk.written() - whole;
    assert!(appended < 16_000, "one appended step wrote {appended} bytes");
}

#[tokio::test]
async fn the_next_daemon_reads_the_journal_from_disk_once_the_old_writer_is_gone() {
    let temp = tempfile::tempdir().unwrap();
    let world = World::real();
    let (first, _doc) = Writer::open(temp.path(), &world).await.unwrap();
    spawn_step(&first, "id-1", 1, "s-1").await.unwrap();

    let refused = Writer::open(temp.path(), &world).await;
    assert!(matches!(refused, Err(OpenRefusal::Held { .. })));
    drop(first);
    let (_second, doc) = Writer::open(temp.path(), &world).await.unwrap();

    assert_eq!(doc.get::<Step>(&step_key("id-1", 1)).unwrap().unwrap().session, "s-1");
}
