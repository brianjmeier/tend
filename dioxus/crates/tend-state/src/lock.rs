//! The one writer's hold on the state folder: an exclusive lock on `writer.lock` that the system
//! drops when its process ends, so a writer that crashed never locks the next one out.

use std::fs::{DirBuilder, File, OpenOptions, TryLockError};
use std::io::{Read, Write};
use std::os::unix::fs::DirBuilderExt;
use std::path::Path;

use crate::OpenRefusal;

// shortcut: opens the lock file itself, past `World`, because C3's `Files` has no lock; move it
// behind `Files` when C3 grows one (contract request filed with K1).
pub(crate) struct DirLock {
    _held: File,
}

impl DirLock {
    /// Takes the folder for `holder`, creating it private, or answers who holds it.
    pub(crate) fn take(dir: &Path, holder: &str) -> Result<DirLock, OpenRefusal> {
        DirBuilder::new().recursive(true).mode(0o700).create(dir)?;
        let mut file = OpenOptions::new().read(true).write(true).create(true).truncate(false).open(dir.join("writer.lock"))?;
        match file.try_lock() {
            Ok(()) => {
                file.set_len(0)?;
                file.write_all(holder.as_bytes())?;
                Ok(DirLock { _held: file })
            }
            Err(TryLockError::WouldBlock) => {
                let mut by = String::new();
                file.read_to_string(&mut by)?;
                Err(OpenRefusal::Held { by: if by.is_empty() { "a writer that has not named itself yet".to_owned() } else { by } })
            }
            Err(TryLockError::Error(e)) => Err(e.into()),
        }
    }
}
