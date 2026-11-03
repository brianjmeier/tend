//! Files in the composer: what may be attached, each one's way to the daemon, and words sent while
//! some are still on it. Send never waits: the words leave the draft at once and go when their
//! files are in. A file that failed offers Retry, sending without it, or taking the words back.

use std::rc::Rc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use tend_view::SessionId;
use tend_wire::r#gen::types::{SessionsPromptInputDelivery, UploadedFile};

use super::composer::Call;

pub const MOST_FILES: usize = 8;
pub const MOST_IMAGES: usize = 4;
const MOST_IMAGE_BYTES: usize = 8 * 1024 * 1024;
/// As much as the daemon stages; a larger file is refused before it is read.
pub const MOST_BYTES: u64 = 64 * 1024 * 1024;
/// Each call to the daemon carries at most this much of a file.
const PIECE_BYTES: usize = 1024 * 1024;

/// A file the person picked, pasted or dropped, whole, so a Retry can send it again.
#[derive(Debug, Clone)]
pub struct Picked {
    pub name: String,
    pub mime_type: String,
    pub bytes: Rc<[u8]>,
}

/// The same file is the same bytes: a chip's props compare on every keystroke, and never by content.
impl PartialEq for Picked {
    fn eq(&self, other: &Picked) -> bool {
        self.name == other.name && Rc::ptr_eq(&self.bytes, &other.bytes)
    }
}

impl Eq for Picked {}

impl Picked {
    fn is_image(&self) -> bool {
        self.mime_type.starts_with("image/")
    }
}

/// The daemon's verbs for files on their way in.
pub trait Uploads {
    fn begin<'a>(&'a self, name: &'a str, mime_type: &'a str, size_bytes: u64) -> Call<'a, String>;
    fn append<'a>(&'a self, token: &'a str, offset: u64, data: String) -> Call<'a, ()>;
    fn complete<'a>(&'a self, token: &'a str) -> Call<'a, UploadedFile>;
    fn discard<'a>(&'a self, file: &'a UploadedFile) -> Call<'a, ()>;
    /// The person's turn, carrying `files`.
    fn say<'a>(&'a self, session: &'a SessionId, words: &'a str, files: &'a [UploadedFile], delivery: SessionsPromptInputDelivery) -> Call<'a, ()>;
}

/// Sends the file, piece by piece; answers it as the daemon holds it, or why not.
pub async fn upload(port: &dyn Uploads, file: &Picked) -> Result<UploadedFile, String> {
    let token = port.begin(&file.name, &file.mime_type, file.bytes.len() as u64).await?;
    let mut offset = 0u64;
    for piece in file.bytes.chunks(PIECE_BYTES) {
        port.append(&token, offset, STANDARD.encode(piece)).await?;
        offset += piece.len() as u64;
    }
    port.complete(&token).await
}

/// Where one file stands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Standing {
    Attaching,
    Attached(UploadedFile),
    Failed(String),
}

impl Standing {
    fn attached(&self) -> Option<&UploadedFile> {
        match self {
            Standing::Attached(file) => Some(file),
            Standing::Attaching | Standing::Failed(_) => None,
        }
    }
}

/// One file in the draft, or in words on their way.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Slot {
    pub key: u64,
    pub file: Picked,
    pub standing: Standing,
}

/// Words sent while a file they carry is still on its way.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Waiting {
    pub key: u64,
    pub words: String,
    pub slots: Vec<Slot>,
}

impl Waiting {
    /// The files, once every one is in.
    fn ready(&self) -> Option<Vec<UploadedFile>> {
        self.slots.iter().map(|slot| slot.standing.attached().cloned()).collect()
    }
}

/// Words ready to go, with their files.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ready {
    pub words: String,
    pub files: Vec<UploadedFile>,
}

/// Every file the composer holds: those in the draft, and words on their way with theirs.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Attachments {
    pub draft: Vec<Slot>,
    pub waiting: Vec<Waiting>,
    next: u64,
}

impl Attachments {
    fn key(&mut self) -> u64 {
        self.next += 1;
        self.next
    }

    /// Takes `file` into the draft and answers its key, or says why it may not come.
    pub fn add(&mut self, file: Picked) -> Result<u64, String> {
        if file.bytes.is_empty() {
            return Err(format!("“{}” is empty.", file.name));
        }
        if self.draft.len() >= MOST_FILES {
            return Err(format!("A message can carry at most {MOST_FILES} files."));
        }
        if file.is_image() {
            if file.bytes.len() > MOST_IMAGE_BYTES {
                return Err(format!("“{}” must be an image under 8 MiB.", file.name));
            }
            if self.draft.iter().filter(|slot| slot.file.is_image()).count() >= MOST_IMAGES {
                return Err(format!("A message can carry at most {MOST_IMAGES} images."));
            }
        }
        let key = self.key();
        self.draft.push(Slot { key, file, standing: Standing::Attaching });
        Ok(key)
    }

    fn slot_mut(&mut self, key: u64) -> Option<&mut Slot> {
        self.draft.iter_mut().chain(self.waiting.iter_mut().flat_map(|waiting| waiting.slots.iter_mut())).find(|slot| slot.key == key)
    }

    /// A file's upload ended. Answers the file back when its slot was taken out meanwhile, for the
    /// daemon to let go of.
    pub fn settled(&mut self, key: u64, answer: Result<UploadedFile, String>) -> Option<UploadedFile> {
        let Some(slot) = self.slot_mut(key) else { return answer.ok() };
        slot.standing = match answer {
            Ok(file) => Standing::Attached(file),
            Err(why) => Standing::Failed(why),
        };
        None
    }

    /// Takes a file out of the draft; answers what the daemon holds of it.
    pub fn remove(&mut self, key: u64) -> Option<UploadedFile> {
        let at = self.draft.iter().position(|slot| slot.key == key)?;
        self.draft.remove(at).standing.attached().cloned()
    }

    /// Retrying `key`: its file, to send again.
    pub fn retry(&mut self, key: u64) -> Option<Picked> {
        let slot = self.slot_mut(key).filter(|slot| matches!(slot.standing, Standing::Failed(_)))?;
        slot.standing = Standing::Attaching;
        Some(slot.file.clone())
    }

    /// Send was pressed: the words and the draft's files leave together. Ready at once when every
    /// file is in; otherwise they wait, and [`Attachments::next_ready`] answers them.
    pub fn send(&mut self, words: String) -> Option<Ready> {
        let slots = std::mem::take(&mut self.draft);
        let key = self.key();
        let waiting = Waiting { key, words, slots };
        match waiting.ready() {
            Some(files) if self.waiting.is_empty() => Some(Ready { words: waiting.words, files }),
            _ => {
                self.waiting.push(waiting);
                None
            }
        }
    }

    /// The oldest words on their way, once all their files are in; later words wait their turn, so
    /// they go in the order they were said.
    pub fn next_ready(&mut self) -> Option<Ready> {
        let files = self.waiting.first()?.ready()?;
        let first = self.waiting.remove(0);
        Some(Ready { words: first.words, files })
    }

    /// Send without the files that failed.
    pub fn without_failed(&mut self, key: u64) {
        if let Some(waiting) = self.waiting.iter_mut().find(|waiting| waiting.key == key) {
            waiting.slots.retain(|slot| !matches!(slot.standing, Standing::Failed(_)));
        }
    }

    /// Takes words on their way back and answers them. Their files return to the draft, those still
    /// on their way too.
    pub fn take_back(&mut self, key: u64) -> Option<String> {
        let at = self.waiting.iter().position(|waiting| waiting.key == key)?;
        let waiting = self.waiting.remove(at);
        self.draft.extend(waiting.slots);
        Some(waiting.words)
    }
}
