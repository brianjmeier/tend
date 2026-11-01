//! The world the state tests run in: the real file system on a temp folder, a manual clock, and a
//! `Files` that counts what each write hands it, can refuse the document's own file or every
//! rename, and can show a lock held by a holder that has not written its name yet.

#![allow(dead_code)]

use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tend_world::{BoxFuture, Bytes, FileKind, Files, Lock, LockFault, World};

pub struct Counting {
    real: Arc<dyn Files>,
    written: Mutex<Vec<(PathBuf, Bytes)>>,
    refuse_document: AtomicBool,
    refuse_renames: AtomicBool,
    held_unnamed: AtomicBool,
}

impl Counting {
    /// Makes every rename fail, as a disk gone read-only would.
    pub fn refuse_renames(&self) {
        self.refuse_renames.store(true, Ordering::SeqCst);
    }

    /// Every write since the last call, emptied.
    pub fn take_written(&self) -> Vec<(PathBuf, Bytes)> {
        std::mem::take(&mut *self.written.lock().unwrap())
    }

    /// Makes every write of `state.json` fail, as a full disk would.
    pub fn refuse_the_document(&self, refuse: bool) {
        self.refuse_document.store(refuse, Ordering::SeqCst);
    }

    /// Makes every lock answer that a holder took it and has not written its name yet.
    pub fn hold_unnamed(&self) {
        self.held_unnamed.store(true, Ordering::SeqCst);
    }

    fn written(&self, p: &Path, b: Bytes) -> io::Result<()> {
        if self.refuse_document.load(Ordering::SeqCst) && p.file_name().is_some_and(|n| n == "state.json") {
            return Err(io::Error::other("the disk is full"));
        }
        self.written.lock().unwrap().push((p.to_path_buf(), b));
        Ok(())
    }
}

impl Files for Counting {
    fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>> {
        self.real.read(p)
    }

    fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        let counted = self.written(p, b.clone());
        let p = p.to_path_buf();
        Box::pin(async move {
            counted?;
            self.real.write_atomic(&p, b).await
        })
    }

    fn write_private(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        let counted = self.written(p, b.clone());
        let p = p.to_path_buf();
        Box::pin(async move {
            counted?;
            self.real.write_private(&p, b).await
        })
    }

    fn create_dir_all(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.real.create_dir_all(p)
    }

    fn symlink(&self, original: &Path, link: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.real.symlink(original, link)
    }

    fn list(&self, p: &Path) -> BoxFuture<'_, io::Result<Vec<PathBuf>>> {
        self.real.list(p)
    }

    fn rename(&self, from: &Path, to: &Path) -> BoxFuture<'_, io::Result<()>> {
        if self.refuse_renames.load(Ordering::SeqCst) {
            return Box::pin(futures::future::ready(Err(io::Error::other("the disk is read-only"))));
        }
        self.real.rename(from, to)
    }

    fn remove(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.real.remove(p)
    }

    fn kind(&self, p: &Path) -> BoxFuture<'_, io::Result<FileKind>> {
        self.real.kind(p)
    }

    fn canonicalize(&self, p: &Path) -> BoxFuture<'_, io::Result<PathBuf>> {
        self.real.canonicalize(p)
    }

    fn lock(&self, p: &Path, holder: &str) -> BoxFuture<'_, Result<Lock, LockFault>> {
        if self.held_unnamed.load(Ordering::SeqCst) {
            return Box::pin(futures::future::ready(Err(LockFault::Held { by: String::new() })));
        }
        self.real.lock(p, holder)
    }
}

pub struct Disk {
    pub world: World,
    pub files: Arc<Counting>,
    pub clock: tend_world::ManualClock,
    pub dir: PathBuf,
    _temp: tempfile::TempDir,
}

/// A state folder on a temp dir, real files, a manual clock.
pub fn disk() -> Disk {
    let temp = tempfile::tempdir().unwrap();
    let fake = World::fake();
    let files = Arc::new(Counting {
        real: World::real().files,
        written: Mutex::default(),
        refuse_document: AtomicBool::new(false),
        refuse_renames: AtomicBool::new(false),
        held_unnamed: AtomicBool::new(false),
    });
    let world = World { files: files.clone(), ..fake.world };
    Disk { world, files, clock: fake.clock, dir: temp.path().join("state"), _temp: temp }
}

pub fn key(text: &str) -> tend_state::Key {
    tend_state::Key::parse(text).unwrap()
}

/// The names in a folder, sorted.
pub fn names_in(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    names
}
