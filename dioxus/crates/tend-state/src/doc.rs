//! The document: named parts, each kept as the bytes it is stored as and decoded at most once.

use std::any::Any;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::sync::{Arc, OnceLock};

use serde::Serialize;
use serde::de::DeserializeOwned;
use tend_world::Bytes;

use crate::parts::{Hash, hash_of};

/// How many commits the document has seen; a fresh document is at zero.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Revision(pub(crate) u64);

impl fmt::Display for Revision {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(f)
    }
}

/// The most bytes an id holds under C2's grammar, and a setting id, which holds `fence.` more.
const LONGEST_ID: usize = 128;
const LONGEST_SETTING_ID: usize = LONGEST_ID + "fence.".len();

/// The longest key a module builds: D13's garden choice, `settings/gardens/<garden>/<setting>`.
const LONGEST_KEY: usize = "settings/gardens/".len() + LONGEST_ID + "/".len() + LONGEST_SETTING_ID;

/// A part's name: `/`-separated segments of ASCII letters, digits and `-_.:@`, at most
/// [`LONGEST_KEY`] long.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Key(String);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeyError(pub String);

impl fmt::Display for KeyError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:?} is not a state document key", self.0)
    }
}

impl std::error::Error for KeyError {}

impl Key {
    pub fn parse(text: &str) -> Result<Key, KeyError> {
        let segment = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.:@".contains(&b));
        match text.len() <= LONGEST_KEY && text.split('/').all(segment) {
            true => Ok(Key(text.to_owned())),
            false => Err(KeyError(text.to_owned())),
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for Key {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// One part as stored. Shared by every revision it is unchanged in, so its decoding is too.
#[derive(Clone)]
pub(crate) struct Part(Arc<Stored>);

struct Stored {
    bytes: Bytes,
    hash: Hash,
    decoded: OnceLock<Arc<dyn Any + Send + Sync>>,
}

impl Part {
    pub(crate) fn new(bytes: Bytes) -> Part {
        Part(Arc::new(Stored { hash: hash_of(&bytes), bytes, decoded: OnceLock::new() }))
    }

    pub(crate) fn bytes(&self) -> &Bytes {
        &self.0.bytes
    }

    pub(crate) fn hash(&self) -> &Hash {
        &self.0.hash
    }

    fn decode<T: DeserializeOwned + Send + Sync + 'static>(&self) -> Result<Arc<T>, serde_json::Error> {
        if let Some(Ok(known)) = self.0.decoded.get().map(|any| any.clone().downcast::<T>()) {
            return Ok(known);
        }
        let value = Arc::new(serde_json::from_slice::<T>(&self.0.bytes)?);
        // the first type a part is read as keeps its decoding
        let _ = self.0.decoded.set(value.clone());
        Ok(value)
    }
}

/// The state document at one revision. Change it only inside `Writer::commit`.
#[derive(Clone, Default)]
pub struct Doc {
    pub(crate) revision: Revision,
    pub(crate) parts: BTreeMap<Key, Part>,
    pub(crate) touched: BTreeSet<Key>,
}

impl Doc {
    pub fn revision(&self) -> Revision {
        self.revision
    }

    pub fn is_empty(&self) -> bool {
        self.parts.is_empty()
    }

    /// The part under `key`, decoded once for as long as it is unchanged.
    pub fn get<T: DeserializeOwned + Send + Sync + 'static>(&self, key: &Key) -> Result<Option<Arc<T>>, serde_json::Error> {
        self.parts.get(key).map(Part::decode).transpose()
    }

    /// Every key that is `prefix` or continues it at a `/`, in order; `""` lists every key.
    pub fn keys<'a>(&'a self, prefix: &'a str) -> impl Iterator<Item = &'a Key> + 'a {
        self.parts
            .range(Key(prefix.to_owned())..)
            .map(|(k, _)| k)
            .take_while(move |k| k.0.starts_with(prefix))
            .filter(move |k| prefix.is_empty() || matches!(k.0.as_bytes().get(prefix.len()), None | Some(b'/')))
    }

    pub fn put(&mut self, key: Key, value: impl Serialize) -> Result<(), serde_json::Error> {
        let bytes = Bytes::from(serde_json::to_vec(&value)?);
        if self.parts.get(&key).is_none_or(|held| *held.bytes() != bytes) {
            self.touched.insert(key.clone());
            self.parts.insert(key, Part::new(bytes));
        }
        Ok(())
    }

    pub fn remove(&mut self, key: &Key) {
        if self.parts.remove(key).is_some() {
            self.touched.insert(key.clone());
        }
    }
}
