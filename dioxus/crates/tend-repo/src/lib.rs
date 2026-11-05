//! The repository port: one full clone of each remote per machine, a worktree per branch checked
//! out in it, every push, archive refs and branches alike, and every squash. `contract` is the suite
//! every adapter passes; `FakeRepo` is the fake.

pub mod contract;
mod fake;

use std::fmt;
use std::path::{Path, PathBuf};

pub use tend_world::{BoxFuture, Branch, Checkout, CommitId, NameError, Push, RefName, World};

pub use fake::FakeRepo;

pub trait Repo: Send + Sync {
    /// The remote's one full clone on this machine: cloned the first time, fetched every time after.
    fn ensure(&self, r: &Remote) -> BoxFuture<'_, Result<RepoDir, RepoFault>>;
    /// Every clone on this machine, with its remote, read without reaching any remote.
    fn clones(&self) -> BoxFuture<'_, Result<Vec<(Remote, RepoDir)>, RepoFault>>;
    /// Checks `b` out in a new worktree at `at`: the clone's own `b` when it has one, else a new
    /// branch at the remote's `b`, else at the remote's default branch.
    fn add_worktree(&self, d: &RepoDir, b: &Branch, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>>;
    /// Every worktree added to the clone, with its branch, never the clone itself.
    fn worktrees(&self, d: &RepoDir) -> BoxFuture<'_, Result<Vec<(PathBuf, Branch)>, RepoFault>>;
    /// Removes the worktree at `at`; its branch and commits stay in the clone. A worktree with
    /// changes no commit holds is left in place and refused `Dirty`.
    fn remove_worktree(&self, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>>;
    /// The worktree's commits that no ref of the remote holds, newest first, read after a fetch: a
    /// remote it cannot reach is `Unreachable`, never answered from the refs fetched before.
    fn unpushed(&self, at: &Path) -> BoxFuture<'_, Result<Vec<CommitId>, RepoFault>>;
    /// What the worktree at `at` holds outside its remote, read from what the clone last fetched
    /// and never reaching the remote, so a remote cut off still answers; nothing the worktree's own
    /// config names runs.
    fn checkout(&self, at: &Path) -> BoxFuture<'_, Result<Checkout, RepoFault>>;
    /// Sends the worktree's head to the remote's `p.to`: a fast-forward, or under a lease whatever the
    /// ref held, while it still holds the lease. A ref that already holds the head is done, lease or
    /// none, so a push repeated once it landed answers as it did.
    fn push(&self, at: &Path, p: &Push) -> BoxFuture<'_, Result<(), RepoFault>>;
    /// Rewrites the worktree's branch as one commit on where it left `base`, as the clone last
    /// fetched it, holding what its head holds, under `message`, authored and committed as its
    /// head's author, and answers that commit; changes no commit holds stay as they were. A branch
    /// with no commits since it left `base`, or a `base` the clone lacks, is `Refused`, and no fault
    /// changes anything.
    fn squash(&self, at: &Path, base: &Branch, message: &str) -> BoxFuture<'_, Result<CommitId, RepoFault>>;
}

/// A repository as git clones it: a URL, a `host:path`, or a local path.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Remote(String);

impl Remote {
    /// Refuses an empty address, one with whitespace or control characters, and one starting with
    /// `-`, which git would read as an option.
    pub fn parse(text: &str) -> Result<Remote, NameError> {
        let passes = !text.is_empty() && !text.starts_with('-') && !text.chars().any(|c| c.is_whitespace() || c.is_control());
        if passes { Ok(Remote(text.to_owned())) } else { Err(NameError { kind: "remote", text: text.to_owned() }) }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for Remote {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Where a remote's clone lives on this machine.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct RepoDir(pub PathBuf);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RepoFault {
    /// The remote cannot be reached; the words say why.
    Unreachable(String),
    /// No clone or worktree at that path.
    Missing(PathBuf),
    /// The branch is checked out in the worktree at `at`.
    Taken { branch: Branch, at: PathBuf },
    /// The remote refused the push: not a fast-forward, or the ref has moved off the lease.
    Rejected { to: RefName, why: String },
    /// The worktree at that path has changes no commit holds.
    Dirty(PathBuf),
    /// Git refused anything else; the words say why.
    Refused(String),
}
