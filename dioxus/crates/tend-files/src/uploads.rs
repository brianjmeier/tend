//! Files the person attaches, on their way in: bytes staged piece by piece, a stored file once
//! complete, and moved into a conversation's folder when words carry it.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use tend_wire::next::{Refusal, RefusalKind};
use tend_world::{Bytes, World};

/// shortcut: a file is staged whole in memory, so one file stops here; stream it once `Files` can append.
pub const MOST_BYTES: u64 = 64 * 1024 * 1024;

fn invalid(why: impl Into<String>) -> Refusal {
    Refusal { kind: RefusalKind::Invalid, why: why.into() }
}

fn unreachable(name: &str, error: &std::io::Error) -> Refusal {
    Refusal { kind: RefusalKind::Unreachable, why: format!("Tend could not keep {name}: {error}") }
}

/// A file's name as a path and a prompt line may hold it: no control or format characters, no
/// quotes or brackets, so a crafted name forges nothing where the agent reads it.
fn safe_name(name: &str) -> String {
    let format_char = |c: char| matches!(c, '\u{AD}' | '\u{61C}' | '\u{200B}'..='\u{200F}' | '\u{2028}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{FEFF}');
    let kept: String = name.chars().filter(|c| !c.is_control() && !format_char(*c) && !matches!(c, '"' | '[' | ']')).collect();
    match kept.trim() {
        "" | "." | ".." => "file".to_owned(),
        kept => kept.to_owned(),
    }
}

/// A file as the person named it, once it is stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Uploaded {
    pub id: String,
    pub name: String,
    pub mime_type: String,
    pub size_bytes: u64,
}

/// A file claimed by a conversation, at the path its agent reads.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Claimed {
    pub name: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub path: PathBuf,
}

struct Staged {
    name: String,
    mime_type: String,
    size_bytes: u64,
    bytes: Vec<u8>,
}

/// One machine's files on their way into its conversations.
pub struct Uploads {
    w: World,
    folder: PathBuf,
    staged: Mutex<BTreeMap<String, Staged>>,
    stored: Mutex<BTreeMap<String, Uploaded>>,
}

impl Uploads {
    pub fn new(w: World, folder: PathBuf) -> Uploads {
        Uploads { w, folder, staged: Mutex::default(), stored: Mutex::default() }
    }

    /// Opens an upload and answers its token.
    ///
    /// # Errors
    /// `Invalid` for a name that is not one file's name, an empty file, or one past [`MOST_BYTES`].
    pub fn begin(&self, name: &str, mime_type: &str, size_bytes: u64) -> Result<String, Refusal> {
        if name.is_empty() || name.len() > 255 || name == "." || name == ".." || name.contains(['/', '\\', '\0', '\n']) {
            return Err(invalid("An uploaded file needs a plain file name of at most 255 characters."));
        }
        if mime_type.is_empty() || mime_type.len() > 255 {
            return Err(invalid("An uploaded file needs a MIME type of at most 255 characters."));
        }
        if size_bytes == 0 {
            return Err(invalid("An uploaded file cannot be empty."));
        }
        if size_bytes > MOST_BYTES {
            return Err(invalid(format!("“{name}” is past the {} MiB a file may be.", MOST_BYTES / (1024 * 1024))));
        }
        let token = self.w.ids.mint().as_str().to_owned();
        let staged = Staged { name: name.to_owned(), mime_type: mime_type.to_owned(), size_bytes, bytes: Vec::new() };
        self.staged.lock().unwrap_or_else(PoisonError::into_inner).insert(token.clone(), staged);
        Ok(token)
    }

    /// Adds the next piece.
    ///
    /// # Errors
    /// `Invalid` for an unknown upload, a piece out of order, or more than was declared.
    pub fn append(&self, token: &str, offset: u64, piece: &[u8]) -> Result<(), Refusal> {
        let mut staged = self.staged.lock().unwrap_or_else(PoisonError::into_inner);
        let Some(upload) = staged.get_mut(token) else { return Err(invalid("This upload is no longer open. Attach the file again.")) };
        let received = upload.bytes.len() as u64;
        if offset != received {
            return Err(invalid(format!("This upload expected bytes from offset {received}, not {offset}.")));
        }
        if piece.is_empty() || received + piece.len() as u64 > upload.size_bytes {
            return Err(invalid("The uploaded file bytes do not match its declared size."));
        }
        upload.bytes.extend_from_slice(piece);
        Ok(())
    }

    /// Stores what was staged.
    ///
    /// # Errors
    /// `Invalid` for an unknown or short upload; `Unreachable` when the file cannot be written.
    pub async fn complete(&self, token: &str) -> Result<Uploaded, Refusal> {
        let upload = {
            let mut staged = self.staged.lock().unwrap_or_else(PoisonError::into_inner);
            let Some(upload) = staged.remove(token) else { return Err(invalid("This upload is no longer open. Attach the file again.")) };
            upload
        };
        if upload.bytes.len() as u64 != upload.size_bytes {
            return Err(invalid("The uploaded file bytes do not match its declared size."));
        }
        let id = self.w.ids.mint().as_str().to_owned();
        self.w.files.create_dir_all(&self.folder).await.map_err(|error| unreachable(&upload.name, &error))?;
        self.w.files.write_atomic(&self.folder.join(&id), Bytes::from(upload.bytes)).await.map_err(|error| unreachable(&upload.name, &error))?;
        let stored = Uploaded { id: id.clone(), name: upload.name, mime_type: upload.mime_type, size_bytes: upload.size_bytes };
        self.stored.lock().unwrap_or_else(PoisonError::into_inner).insert(id, stored.clone());
        Ok(stored)
    }

    /// Moves a stored file into `into`, which words about to be delivered then carry.
    ///
    /// # Errors
    /// `Invalid` for a file this machine does not hold; `Unreachable` when it cannot be moved.
    pub async fn claim(&self, id: &str, into: &Path) -> Result<Claimed, Refusal> {
        let held = self.stored.lock().unwrap_or_else(PoisonError::into_inner).get(id).cloned();
        let Some(held) = held else { return Err(invalid("That uploaded file is no longer available on this machine. Attach it again.")) };
        let folder = into.join(&held.id);
        let name = safe_name(&held.name);
        let path = folder.join(&name);
        self.w.files.create_dir_all(&folder).await.map_err(|error| unreachable(&held.name, &error))?;
        self.w.files.rename(&self.folder.join(id), &path).await.map_err(|error| unreachable(&held.name, &error))?;
        self.stored.lock().unwrap_or_else(PoisonError::into_inner).remove(id);
        Ok(Claimed { name, mime_type: held.mime_type, size_bytes: held.size_bytes, path })
    }

    /// Lets go of a stored file nothing carried; a file already gone changes nothing.
    ///
    /// # Errors
    /// `Unreachable` when the file cannot be removed.
    pub async fn discard(&self, id: &str) -> Result<(), Refusal> {
        let held = self.stored.lock().unwrap_or_else(PoisonError::into_inner).remove(id);
        let Some(held) = held else { return Ok(()) };
        self.w.files.remove(&self.folder.join(id)).await.map_err(|error| unreachable(&held.name, &error))
    }
}
