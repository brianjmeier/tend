//! Parts on disk, each named by the hash of its bytes, and the tree that names them. The tree has
//! two levels of sixteen-way branches over a key's hash, then leaves of keys, so a commit that
//! changes one part rewrites that part and the three small nodes above it, never the rest.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tend_world::{Bytes, Files};

use crate::doc::Key;

const FAN: usize = 16;

/// The sha-256 of a part's bytes, in lowercase hex; the part's file is named by it.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub(crate) struct Hash(String);

impl TryFrom<String> for Hash {
    type Error = String;
    fn try_from(text: String) -> Result<Hash, String> {
        match text.len() == 64 && text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
            true => Ok(Hash(text)),
            false => Err(format!("{text:?} names no part")),
        }
    }
}

impl From<Hash> for String {
    fn from(hash: Hash) -> String {
        hash.0
    }
}

fn hex(digest: &[u8]) -> String {
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

pub(crate) fn hash_of(bytes: &[u8]) -> Hash {
    Hash(hex(&Sha256::digest(bytes)))
}

/// Which leaf a key lives in: the first byte of its hash.
fn bucket(key: &Key) -> usize {
    usize::from(Sha256::digest(key.as_str().as_bytes())[0])
}

/// Why a kept document was not read back.
#[derive(Debug)]
pub(crate) enum Unread {
    /// Written by a newer build, at this schema.
    Newer(u32),
    /// It does not read back whole: set it aside.
    Broken(String),
    /// The disk did not answer; nothing is known about the document.
    Io(io::Error),
}

fn broken(why: String) -> Unread {
    Unread::Broken(why)
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "lowercase", deny_unknown_fields)]
enum Node {
    Branch(Vec<Option<Hash>>),
    Leaf(BTreeMap<String, Hash>),
}

#[derive(Clone)]
pub(crate) struct Tree {
    leaves: Vec<BTreeMap<Key, Hash>>,
    leaf: Vec<Option<Hash>>,
    mid: Vec<Option<Hash>>,
    pub(crate) root: Option<Hash>,
}

impl Tree {
    pub(crate) fn empty() -> Tree {
        Tree { leaves: vec![BTreeMap::new(); FAN * FAN], leaf: vec![None; FAN * FAN], mid: vec![None; FAN], root: None }
    }

    /// Every key and the hash of its part.
    pub(crate) fn entries(&self) -> impl Iterator<Item = (&Key, &Hash)> {
        self.leaves.iter().flatten()
    }

    /// Every part this tree names: its values and its own nodes.
    pub(crate) fn hashes(&self) -> HashSet<Hash> {
        let nodes = self.leaf.iter().chain(&self.mid).chain([&self.root]).flatten();
        self.leaves.iter().flat_map(BTreeMap::values).chain(nodes).cloned().collect()
    }

    /// Points each key at its part's new hash, or drops it, and answers the nodes that changed.
    pub(crate) fn update(&mut self, changes: impl IntoIterator<Item = (Key, Option<Hash>)>) -> serde_json::Result<Vec<(Hash, Bytes)>> {
        let mut leaves = BTreeSet::new();
        for (key, hash) in changes {
            let at = bucket(&key);
            match hash {
                Some(hash) => self.leaves[at].insert(key, hash),
                None => self.leaves[at].remove(&key),
            };
            leaves.insert(at);
        }
        let mids: BTreeSet<usize> = leaves.iter().map(|at| at / FAN).collect();
        let mut nodes = Vec::new();
        for at in leaves {
            let entries = &self.leaves[at];
            let leaf = Node::Leaf(entries.iter().map(|(k, h)| (k.as_str().to_owned(), h.clone())).collect());
            self.leaf[at] = encode(!entries.is_empty(), &leaf, &mut nodes)?;
        }
        for m in &mids {
            let children = self.leaf[m * FAN..(m + 1) * FAN].to_vec();
            self.mid[*m] = encode(children.iter().any(Option::is_some), &Node::Branch(children), &mut nodes)?;
        }
        if !mids.is_empty() {
            self.root = encode(self.mid.iter().any(Option::is_some), &Node::Branch(self.mid.clone()), &mut nodes)?;
        }
        Ok(nodes)
    }

    /// The tree a kept document's root names, read node by node; its values are not read.
    pub(crate) async fn read(shelf: &Shelf, root: Option<Hash>) -> Result<Tree, Unread> {
        let mut tree = Tree::empty();
        let Some(root) = root else { return Ok(tree) };
        for (m, mid) in shelf.branch(&root).await?.into_iter().enumerate() {
            let Some(mid) = mid else { continue };
            for (l, leaf) in shelf.branch(&mid).await?.into_iter().enumerate() {
                let Some(leaf) = leaf else { continue };
                let Node::Leaf(entries) = shelf.node(&leaf).await? else { return Err(broken(format!("the part {} is not a leaf", leaf.0))) };
                tree.leaves[m * FAN + l] =
                    entries.into_iter().map(|(k, h)| Key::parse(&k).map(|k| (k, h)).map_err(|e| broken(e.to_string()))).collect::<Result<_, _>>()?;
                tree.leaf[m * FAN + l] = Some(leaf);
            }
            tree.mid[m] = Some(mid);
        }
        tree.root = Some(root);
        Ok(tree)
    }
}

/// Encodes a node that holds something into `nodes`, and answers its hash; an empty one is none.
fn encode(holds: bool, node: &Node, nodes: &mut Vec<(Hash, Bytes)>) -> serde_json::Result<Option<Hash>> {
    if !holds {
        return Ok(None);
    }
    let bytes = Bytes::from(serde_json::to_vec(node)?);
    let hash = hash_of(&bytes);
    nodes.push((hash.clone(), bytes));
    Ok(Some(hash))
}

/// The folder of parts.
pub(crate) struct Shelf {
    files: Arc<dyn Files>,
    dir: PathBuf,
}

impl Shelf {
    pub(crate) fn new(files: Arc<dyn Files>, dir: PathBuf) -> Shelf {
        Shelf { files, dir }
    }

    fn path(&self, hash: &Hash) -> PathBuf {
        self.dir.join(format!("{}.json", hash.0))
    }

    /// A part's bytes, refused unless they still hash to its name.
    pub(crate) async fn read(&self, hash: &Hash) -> Result<Bytes, Unread> {
        let bytes = match self.files.read(&self.path(hash)).await {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Err(broken(format!("the part {} is missing", hash.0))),
            read => read.map_err(Unread::Io)?,
        };
        match hash_of(&bytes) == *hash {
            true => Ok(bytes),
            false => Err(broken(format!("the part {} does not match its name", hash.0))),
        }
    }

    async fn node(&self, hash: &Hash) -> Result<Node, Unread> {
        serde_json::from_slice(&self.read(hash).await?).map_err(|e| broken(format!("the part {} is no node: {e}", hash.0)))
    }

    async fn branch(&self, hash: &Hash) -> Result<Vec<Option<Hash>>, Unread> {
        match self.node(hash).await? {
            Node::Branch(children) if children.len() == FAN => Ok(children),
            _ => Err(broken(format!("the part {} is not a branch", hash.0))),
        }
    }

    pub(crate) async fn keep(&self, parts: Vec<(Hash, Bytes)>) -> io::Result<()> {
        for (hash, bytes) in parts {
            self.files.write_private(&self.path(&hash), bytes).await?;
        }
        Ok(())
    }

    pub(crate) async fn remove(&self, hash: &Hash) {
        if let Err(e) = self.files.remove(&self.path(hash)).await {
            tracing::warn!(part = %hash.0, error = %e, "a part no kept document names could not be removed; the next open sweeps it");
        }
    }

    /// Removes every file in the folder that is not a part some kept document names. A sweep that
    /// fails leaves the files for the next one.
    pub(crate) async fn sweep(&self, kept: &HashSet<Hash>) {
        let Ok(listed) = self.files.list(&self.dir).await else { return };
        let named = |p: &Path| p.file_stem().and_then(|s| Hash::try_from(s.to_string_lossy().into_owned()).ok());
        for path in listed {
            if named(&path).is_none_or(|h| !kept.contains(&h) || path.extension().is_none_or(|e| e != "json"))
                && let Err(e) = self.files.remove(&path).await
            {
                tracing::warn!(file = %path.display(), error = %e, "a file no kept document names could not be removed");
            }
        }
    }
}
