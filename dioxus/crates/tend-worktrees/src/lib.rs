//! One full clone per repository per machine, and one worktree per Tendy at `<root>/<owner>`. Keeps
//! no state: a worktree's path names its owner, the repositories list what is held, and the
//! session's record keeps the holding. Archive refs go through the `Repo` port, the one push path.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use tend_repo::{Branch, CommitId, NameError, Push, RefName, Remote, Repo, RepoDir, RepoFault};
use tend_wire::next::SessionId;

/// Where worktrees live: an absolute path with no dot-folder segment, so ignore rules a repository
/// writes for its own tree (`.local/`, `.cache/`) never match a worktree's absolute paths.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Root(PathBuf);

impl Root {
    pub fn parse(path: &Path) -> Result<Root, NameError> {
        // Read as written: `components()` drops a `.` segment.
        if path.is_absolute() && !path.to_string_lossy().split('/').any(|segment| segment.starts_with('.')) {
            Ok(Root(path.to_path_buf()))
        } else {
            Err(NameError { kind: "worktree root (absolute, no dot-folder)", text: path.display().to_string() })
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckoutSpec {
    pub remote: Remote,
    pub branch: Branch,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Worktree {
    pub owner: SessionId,
    pub remote: Remote,
    pub branch: Branch,
    pub path: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CheckoutRefusal {
    /// The branch is checked out in the worktree of `by`.
    BranchHeld {
        by: SessionId,
    },
    Repo(RepoFault),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Released {
    /// The worktree is gone, or was already; its branch stays in the clone.
    Removed,
    /// Nothing was removed: these commits, newest first, are on no ref of the remote.
    HasUnpushed(Vec<CommitId>),
    /// The repository kept the worktree: `Dirty` when it has changes no commit holds.
    Kept(RepoFault),
}

pub struct Worktrees {
    repo: Arc<dyn Repo>,
    root: Root,
}

impl Worktrees {
    pub fn new(repo: Arc<dyn Repo>, root: Root) -> Worktrees {
        Worktrees { repo, root }
    }

    /// Checks `spec.branch` out at `<root>/<owner>` in the remote's one clone, fetched first. While
    /// the remote cannot be reached, the clone already on this machine serves as last fetched.
    pub async fn checkout(&self, owner: &SessionId, spec: CheckoutSpec) -> Result<Worktree, CheckoutRefusal> {
        let clone = self.clone_of(&spec.remote).await.map_err(CheckoutRefusal::Repo)?;
        let path = self.root.0.join(owner.as_str());
        match self.repo.add_worktree(&clone, &spec.branch, &path).await {
            Ok(()) => Ok(Worktree { owner: owner.clone(), remote: spec.remote, branch: spec.branch, path }),
            Err(RepoFault::Taken { branch, at }) => match self.owner_of(&at) {
                Some(by) => Err(CheckoutRefusal::BranchHeld { by }),
                None => Err(CheckoutRefusal::Repo(RepoFault::Taken { branch, at })),
            },
            Err(fault) => Err(CheckoutRefusal::Repo(fault)),
        }
    }

    /// Removes the worktree when the remote holds all its commits; the caller decides when.
    pub async fn release(&self, wt: &Worktree) -> Released {
        match self.repo.unpushed(&wt.path).await {
            Ok(unpushed) if !unpushed.is_empty() => return Released::HasUnpushed(unpushed),
            Ok(_) | Err(RepoFault::Missing(_)) => {}
            Err(fault) => return Released::Kept(fault),
        }
        match self.repo.remove_worktree(&wt.path).await {
            Ok(()) | Err(RepoFault::Missing(_)) => Released::Removed,
            Err(fault) => Released::Kept(fault),
        }
    }

    /// Sends the worktree's head to `refs/tend/archive/<owner>/<branch>`, so its commits survive
    /// the worktree's release.
    pub async fn archive(&self, wt: &Worktree) -> Result<RefName, RepoFault> {
        let to = RefName::parse(&format!("refs/tend/archive/{}/{}", wt.owner, wt.branch)).map_err(|error| RepoFault::Refused(error.to_string()))?;
        self.repo.push(&wt.path, &Push { to: to.clone(), lease: None }).await?;
        Ok(to)
    }

    /// Every worktree under the root with its owner, read from the repositories alone.
    pub async fn held(&self) -> Result<Vec<Worktree>, RepoFault> {
        let mut held = Vec::new();
        for (remote, clone) in self.repo.clones().await? {
            for (path, branch) in self.repo.worktrees(&clone).await? {
                if let Some(owner) = self.owner_of(&path) {
                    held.push(Worktree { owner, remote: remote.clone(), branch, path });
                }
            }
        }
        Ok(held)
    }

    async fn clone_of(&self, remote: &Remote) -> Result<RepoDir, RepoFault> {
        match self.repo.ensure(remote).await {
            Err(RepoFault::Unreachable(why)) => {
                let kept = self.repo.clones().await?.into_iter().find(|(cloned, _)| cloned == remote);
                kept.map(|(_, clone)| clone).ok_or(RepoFault::Unreachable(why))
            }
            answer => answer,
        }
    }

    fn owner_of(&self, path: &Path) -> Option<SessionId> {
        let name = path.strip_prefix(&self.root.0).ok().filter(|rest| rest.components().count() == 1)?;
        SessionId::parse(name.to_string_lossy()).ok()
    }
}
