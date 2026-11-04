//! What a paired phone keeps across launches: where its home is, and the credential the home minted.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tend_world::{Bytes, Files};

/// shortcut: a file only the app reads, inside its own sandbox, until a native seam reaches the
/// Keychain and the Keystore.
const FILE: &str = "paired.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Kept {
    pub doors: Vec<String>,
    pub fingerprint: String,
    pub device: String,
    pub credential: String,
}

fn at(folder: &Path) -> PathBuf {
    folder.join(FILE)
}

/// What this phone kept, or `None` for a phone that never paired or kept something unreadable: it
/// pairs again either way.
pub async fn read(files: &dyn Files, folder: &Path) -> Option<Kept> {
    let bytes = files.read(&at(folder)).await.ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// Keeps a pairing, whole or not at all.
///
/// # Errors
/// The file could not be written.
pub async fn keep(files: &dyn Files, folder: &Path, kept: &Kept) -> std::io::Result<()> {
    files.write_private(&at(folder), Bytes::from(serde_json::to_vec(kept)?)).await
}

/// Forgets the pairing: the home signed this phone out.
///
/// # Errors
/// The file could not be removed.
pub async fn forget(files: &dyn Files, folder: &Path) -> std::io::Result<()> {
    files.remove(&at(folder)).await
}
