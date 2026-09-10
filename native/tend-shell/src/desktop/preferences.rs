//! The board document on disk.
//!
//! The renderer keeps everything about how the board was left — the tabs,
//! the stage, the zoom, the ramp — in one JSON document. The shell keeps that
//! document as `board.json` in the app's own data directory, beside the
//! daemon's socket: a place nothing evicts, unlike the webview's storage.
//!
//! The shell never reads inside the document. It checks only that what it is
//! asked to keep is a JSON object of a sane size, writes it atomically, and
//! answers a read with the text or with nothing. A file that no longer parses
//! is parked beside itself under a dated name — once, since the next read
//! finds nothing — rather than refused forever or read as a document.

use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, PoisonError},
    time::{SystemTime, UNIX_EPOCH},
};

use serde::Serialize;

const MAX_DOCUMENT_BYTES: u64 = 4 * 1024 * 1024;
const PREFERENCES_UNAVAILABLE_MESSAGE: &str = "Tend could not keep the board document.";
const PREFERENCES_INVALID_MESSAGE: &str = "The board document is not a JSON object.";

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreferencesIssue {
    pub code: &'static str,
    pub message: &'static str,
}

impl PreferencesIssue {
    fn unavailable() -> Self {
        Self {
            code: "preferences-unavailable",
            message: PREFERENCES_UNAVAILABLE_MESSAGE,
        }
    }

    fn invalid() -> Self {
        Self {
            code: "preferences-invalid",
            message: PREFERENCES_INVALID_MESSAGE,
        }
    }
}

/// Whether the text is a document the shell will keep: a JSON object within
/// the size bound. Nothing inside it is the shell's business.
fn is_document(text: &str) -> bool {
    text.len() as u64 <= MAX_DOCUMENT_BYTES
        && matches!(
            serde_json::from_str::<serde_json::Value>(text),
            Ok(serde_json::Value::Object(_))
        )
}

#[derive(Clone, Debug)]
pub struct PreferencesStore {
    path: PathBuf,
    lock: Arc<Mutex<()>>,
}

impl PreferencesStore {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            lock: Arc::new(Mutex::new(())),
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// The document as the file holds it, or `None`: a missing file, a file
    /// that is not a document (parked as `board.json.broken-<seconds>`), or
    /// a file that cannot be read at all.
    pub fn read(&self) -> Option<String> {
        /* A poisoned lock is a panic elsewhere, not a missing document: the
           guard only serializes the file, so reading past it is right. */
        let _guard = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        let metadata = fs::metadata(&self.path).ok()?;
        if !metadata.is_file() || metadata.len() > MAX_DOCUMENT_BYTES {
            self.park();
            return None;
        }
        let bytes = fs::read(&self.path).ok()?;
        match String::from_utf8(bytes) {
            /* The file ends in the newline the write appended; the document
            the renderer handed over did not. */
            Ok(text) if is_document(&text) => {
                Some(text.strip_suffix('\n').unwrap_or(&text).to_string())
            }
            _ => {
                self.park();
                None
            }
        }
    }

    fn park(&self) {
        let seconds = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|elapsed| elapsed.as_secs())
            .unwrap_or(0);
        let parked = self.path.with_file_name(format!(
            "{}.broken-{seconds}",
            self.path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| "board.json".to_string())
        ));
        if let Err(error) = fs::rename(&self.path, &parked) {
            eprintln!("[tend shell] the broken preferences document could not be parked at {}: {error}", parked.display());
        }
    }

    /// Keeps the document: written whole to a temporary file beside the
    /// target and renamed over it, so a reader finds the old document or the
    /// new one and never a half of either.
    pub fn write(&self, document: &str) -> Result<(), PreferencesIssue> {
        if !is_document(document) {
            return Err(PreferencesIssue::invalid());
        }
        let _guard = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        let parent = self
            .path
            .parent()
            .ok_or_else(PreferencesIssue::unavailable)?;
        fs::create_dir_all(parent).map_err(|_| PreferencesIssue::unavailable())?;
        let temporary_path = self
            .path
            .with_extension(format!("tmp-{}", std::process::id()));
        let result = (|| {
            #[cfg(unix)]
            use std::os::unix::fs::OpenOptionsExt;

            let mut options = OpenOptions::new();
            options.write(true).create(true).truncate(true);
            #[cfg(unix)]
            options.mode(0o600);
            let mut temporary = options
                .open(&temporary_path)
                .map_err(|_| PreferencesIssue::unavailable())?;
            temporary
                .write_all(document.as_bytes())
                .and_then(|()| temporary.write_all(b"\n"))
                .and_then(|()| temporary.sync_all())
                .map_err(|_| PreferencesIssue::unavailable())?;
            fs::rename(&temporary_path, &self.path).map_err(|_| PreferencesIssue::unavailable())
        })();
        if result.is_err() {
            #[allow(clippy::let_underscore_must_use, reason = "the write already failed and its error is returned; the temporary file is best-effort cleanup")]
            let _ = fs::remove_file(&temporary_path);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::let_underscore_must_use, reason = "fixture cleanup, reaping and channel sends in tests are best effort")]
    use std::{
        fs,
        time::{SystemTime, UNIX_EPOCH},
    };

    use super::{PreferencesIssue, PreferencesStore};

    fn scratch(label: &str) -> std::path::PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let directory = std::env::temp_dir().join(format!("tend-preferences-{label}-{unique}"));
        fs::create_dir_all(&directory).expect("scratch directory");
        directory
    }

    #[test]
    fn a_poisoned_lock_still_reads_and_writes_the_document() {
        let store = PreferencesStore::new(scratch("poisoned").join("board.json"));
        store.write(r#"{"collapsed":[]}"#).expect("the document is kept");
        let poisoned = std::thread::scope(|scope| {
            scope
                .spawn(|| {
                    let _guard = store.lock.lock().unwrap();
                    panic!("a panic while the preferences lock is held");
                })
                .join()
                .is_err()
        });
        assert!(poisoned);
        assert!(store.lock.lock().is_err(), "the lock is poisoned");
        assert_eq!(store.read().as_deref(), Some(r#"{"collapsed":[]}"#));
        store.write(r#"{"collapsed":["a"]}"#).expect("a poisoned lock does not refuse a write");
        assert_eq!(store.read().as_deref(), Some(r#"{"collapsed":["a"]}"#));
        let _ = fs::remove_dir_all(store.path().parent().expect("parent"));
    }

    #[test]
    fn a_missing_file_reads_as_nothing_and_a_write_makes_it() {
        let store = PreferencesStore::new(scratch("missing").join("board.json"));
        assert_eq!(store.read(), None);
        store
            .write(r#"{"collapsed":[],"orders":{}}"#)
            .expect("the document is kept");
        assert_eq!(
            store.read().as_deref(),
            Some(r#"{"collapsed":[],"orders":{}}"#)
        );
        assert_eq!(
            fs::read_to_string(store.path()).expect("file"),
            "{\"collapsed\":[],\"orders\":{}}\n"
        );
        let _ = fs::remove_dir_all(store.path().parent().expect("parent"));
    }

    #[test]
    fn the_write_lands_whole_and_the_temporary_is_gone() {
        let store = PreferencesStore::new(scratch("atomic").join("board.json"));
        store.write(r#"{"a":1}"#).expect("first");
        store.write(r#"{"a":2}"#).expect("second");
        assert_eq!(store.read().as_deref(), Some(r#"{"a":2}"#));
        let leftovers: Vec<_> = fs::read_dir(store.path().parent().expect("parent"))
            .expect("dir")
            .map(|entry| {
                entry
                    .expect("entry")
                    .file_name()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect();
        assert_eq!(leftovers, vec!["board.json".to_string()]);
        let _ = fs::remove_dir_all(store.path().parent().expect("parent"));
    }

    #[test]
    fn only_a_json_object_is_kept() {
        let store = PreferencesStore::new(scratch("object").join("board.json"));
        assert_eq!(store.write("[1,2]"), Err(PreferencesIssue::invalid()));
        assert_eq!(store.write("not json"), Err(PreferencesIssue::invalid()));
        assert_eq!(store.read(), None);
        let _ = fs::remove_dir_all(store.path().parent().expect("parent"));
    }

    #[test]
    fn a_broken_file_is_parked_once_and_reads_as_nothing() {
        let store = PreferencesStore::new(scratch("broken").join("board.json"));
        fs::write(store.path(), "{\"collapsed\": [").expect("a torn write");
        assert_eq!(store.read(), None);
        assert_eq!(store.read(), None);
        let names: Vec<_> = fs::read_dir(store.path().parent().expect("parent"))
            .expect("dir")
            .map(|entry| {
                entry
                    .expect("entry")
                    .file_name()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect();
        assert_eq!(names.len(), 1);
        assert!(names[0].starts_with("board.json.broken-"), "{names:?}");
        assert!(!store.path().exists());
        let _ = fs::remove_dir_all(store.path().parent().expect("parent"));
    }
}
