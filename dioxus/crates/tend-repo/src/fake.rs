//! Repositories in memory: remotes a test serves, one clone of each, worktrees on its branches, and
//! commits as an agent makes them. History is a line: each commit knows its parent and nothing more,
//! so a squash's message and author are git's to keep.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use futures::FutureExt;
use futures::future::ready;

use crate::{BoxFuture, Branch, Checkout, CommitId, Push, RefName, Remote, Repo, RepoDir, RepoFault};

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn default_branch() -> RefName {
    RefName::parse("refs/heads/main").unwrap_or_else(|error| panic!("{error}"))
}

struct Upstream {
    refs: BTreeMap<RefName, CommitId>,
    reachable: bool,
}

struct Local {
    remote: Remote,
    branches: BTreeMap<Branch, CommitId>,
    fetched: BTreeMap<RefName, CommitId>,
}

struct Worktree {
    dir: PathBuf,
    branch: Branch,
    dirty: bool,
}

#[derive(Default)]
struct Repos {
    parents: BTreeMap<CommitId, Option<CommitId>>,
    minted: u64,
    remotes: BTreeMap<Remote, Upstream>,
    clones: BTreeMap<PathBuf, Local>,
    worktrees: BTreeMap<PathBuf, Worktree>,
}

impl Repos {
    fn mint(&mut self, parent: Option<CommitId>) -> CommitId {
        self.minted += 1;
        let id = CommitId::parse(&format!("{:040x}", self.minted)).unwrap_or_else(|error| panic!("{error}"));
        self.parents.insert(id.clone(), parent);
        id
    }

    /// `tip` and every commit before it, newest first.
    fn line(&self, tip: &CommitId) -> Vec<CommitId> {
        std::iter::successors(Some(tip.clone()), |commit| self.parents.get(commit).cloned().flatten()).collect()
    }

    fn upstream(&mut self, r: &Remote) -> Result<&mut Upstream, RepoFault> {
        match self.remotes.get_mut(r) {
            Some(upstream) if upstream.reachable => Ok(upstream),
            _ => Err(RepoFault::Unreachable(format!("{r} cannot be reached"))),
        }
    }

    fn local(&mut self, dir: &Path) -> Result<&mut Local, RepoFault> {
        self.clones.get_mut(dir).ok_or_else(|| RepoFault::Missing(dir.to_path_buf()))
    }

    /// The worktree at `at`: its clone, its branch and its head.
    fn head(&self, at: &Path) -> Result<(PathBuf, Branch, CommitId), RepoFault> {
        let missing = || RepoFault::Missing(at.to_path_buf());
        let tree = self.worktrees.get(at).ok_or_else(missing)?;
        let tip = self.clones.get(&tree.dir).and_then(|local| local.branches.get(&tree.branch)).ok_or_else(missing)?;
        Ok((tree.dir.clone(), tree.branch.clone(), tip.clone()))
    }

    fn ensure(&mut self, r: &Remote) -> Result<RepoDir, RepoFault> {
        let refs = self.upstream(r)?.refs.clone();
        let dir = match self.clones.iter().find(|(_, local)| &local.remote == r) {
            Some((dir, _)) => dir.clone(),
            None => PathBuf::from(format!("/repos/{}", self.clones.len() + 1)),
        };
        let local = self.clones.entry(dir.clone()).or_insert_with(|| Local { remote: r.clone(), branches: BTreeMap::new(), fetched: BTreeMap::new() });
        local.fetched = refs;
        Ok(RepoDir(dir))
    }

    fn add_worktree(&mut self, d: &RepoDir, b: &Branch, at: &Path) -> Result<(), RepoFault> {
        self.local(&d.0)?;
        if self.worktrees.contains_key(at) || self.clones.contains_key(at) {
            return Err(RepoFault::Refused(format!("{} is already in use", at.display())));
        }
        if let Some((held, _)) = self.worktrees.iter().find(|(_, tree)| tree.dir == d.0 && &tree.branch == b) {
            return Err(RepoFault::Taken { branch: b.clone(), at: held.clone() });
        }
        let local = self.local(&d.0)?;
        if !local.branches.contains_key(b) {
            let start = local.fetched.get(&b.refname()).or_else(|| local.fetched.get(&default_branch())).cloned();
            let start = start.ok_or_else(|| RepoFault::Refused(format!("{} has no branch {b} and no default branch", local.remote)))?;
            local.branches.insert(b.clone(), start);
        }
        self.worktrees.insert(at.to_path_buf(), Worktree { dir: d.0.clone(), branch: b.clone(), dirty: false });
        Ok(())
    }

    fn worktrees(&mut self, d: &RepoDir) -> Result<Vec<(PathBuf, Branch)>, RepoFault> {
        self.local(&d.0)?;
        Ok(self.worktrees.iter().filter(|(_, tree)| tree.dir == d.0).map(|(at, tree)| (at.clone(), tree.branch.clone())).collect())
    }

    fn worktree(&mut self, at: &Path) -> Result<&mut Worktree, RepoFault> {
        self.worktrees.get_mut(at).ok_or_else(|| RepoFault::Missing(at.to_path_buf()))
    }

    fn remove_worktree(&mut self, at: &Path) -> Result<(), RepoFault> {
        if self.worktree(at)?.dirty {
            return Err(RepoFault::Dirty(at.to_path_buf()));
        }
        self.worktrees.remove(at);
        Ok(())
    }

    fn unpushed(&mut self, at: &Path) -> Result<Vec<CommitId>, RepoFault> {
        let (dir, _, tip) = self.head(at)?;
        let remote = self.local(&dir)?.remote.clone();
        self.ensure(&remote)?;
        let held: BTreeSet<CommitId> = self.clones.get(&dir).into_iter().flat_map(|local| local.fetched.values()).flat_map(|tip| self.line(tip)).collect();
        Ok(self.line(&tip).into_iter().take_while(|commit| !held.contains(commit)).collect())
    }

    fn checkout(&self, at: &Path) -> Result<Checkout, RepoFault> {
        let (dir, branch, tip) = self.head(at)?;
        let local = self.clones.get(&dir).ok_or_else(|| RepoFault::Missing(dir.clone()))?;
        let lacking = |held: BTreeSet<CommitId>| self.line(&tip).into_iter().take_while(|commit| !held.contains(commit)).count();
        let main = local.fetched.get(&default_branch()).map(|tip| self.line(tip)).unwrap_or_default();
        Ok(Checkout {
            remote: local.remote.as_str().to_owned(),
            branch,
            changed: self.worktrees.get(at).is_some_and(|tree| tree.dirty),
            unpushed: lacking(local.fetched.values().flat_map(|tip| self.line(tip)).collect()),
            ahead: lacking(main.into_iter().collect()),
        })
    }

    fn push(&mut self, at: &Path, p: &Push) -> Result<(), RepoFault> {
        let (dir, _, tip) = self.head(at)?;
        let line = self.line(&tip);
        let remote = self.local(&dir)?.remote.clone();
        let upstream = self.upstream(&remote)?;
        let current = upstream.refs.get(&p.to);
        let why = match (&p.lease, current) {
            _ if current == Some(&tip) => None,
            (Some(lease), current) if current != Some(lease) => Some("the ref has moved off the lease"),
            (None, Some(current)) if !line.contains(current) => Some("not a fast-forward"),
            _ => None,
        };
        if let Some(why) = why {
            return Err(RepoFault::Rejected { to: p.to.clone(), why: why.to_owned() });
        }
        upstream.refs.insert(p.to.clone(), tip.clone());
        self.local(&dir)?.fetched.insert(p.to.clone(), tip);
        Ok(())
    }

    fn squash(&mut self, at: &Path, base: &Branch) -> Result<CommitId, RepoFault> {
        let (dir, branch, tip) = self.head(at)?;
        let local = self.local(&dir)?;
        let theirs = local.fetched.get(&base.refname()).cloned().ok_or_else(|| RepoFault::Refused(format!("{} has no branch {base}", local.remote)))?;
        let left: BTreeSet<CommitId> = self.line(&theirs).into_iter().collect();
        let fork = self.line(&tip).into_iter().find(|commit| left.contains(commit));
        let fork = fork.ok_or_else(|| RepoFault::Refused(format!("{branch} shares no commit with {base}")))?;
        if fork == tip {
            return Err(RepoFault::Refused(format!("{branch} has no commits since it left {base}")));
        }
        let squashed = self.mint(Some(fork));
        self.local(&dir)?.branches.insert(branch, squashed.clone());
        Ok(squashed)
    }
}

#[derive(Default, Clone)]
pub struct FakeRepo {
    repos: Arc<Mutex<Repos>>,
}

impl FakeRepo {
    /// Serves `r` afresh, with a default branch `main` at one commit, and answers that commit.
    pub fn serve(&self, r: &Remote) -> CommitId {
        let mut repos = lock(&self.repos);
        let first = repos.mint(None);
        repos.remotes.insert(r.clone(), Upstream { refs: BTreeMap::from([(default_branch(), first.clone())]), reachable: true });
        first
    }

    /// Changes the worktree at `at` without committing, as an agent mid-edit leaves it.
    pub fn touch(&self, at: &Path) -> Result<(), RepoFault> {
        lock(&self.repos).worktree(at)?.dirty = true;
        Ok(())
    }

    /// Commits every change on the branch of the worktree at `at`, as an agent would, and answers
    /// the commit.
    pub fn commit(&self, at: &Path) -> Result<CommitId, RepoFault> {
        let mut repos = lock(&self.repos);
        let (dir, branch, tip) = repos.head(at)?;
        let commit = repos.mint(Some(tip));
        repos.local(&dir)?.branches.insert(branch, commit.clone());
        repos.worktree(at)?.dirty = false;
        Ok(commit)
    }

    /// Moves the remote's `b` on by one commit, as someone else's push would: from its tip, or from
    /// the default branch when it has no `b` yet. An outage of this machine's does not stop it.
    pub fn advance(&self, r: &Remote, b: &Branch) -> Result<CommitId, RepoFault> {
        let mut repos = lock(&self.repos);
        let upstream = repos.remotes.get(r).ok_or_else(|| RepoFault::Unreachable(format!("{r} is not served")))?;
        let parent = upstream.refs.get(&b.refname()).or_else(|| upstream.refs.get(&default_branch())).cloned();
        let commit = repos.mint(parent);
        if let Some(upstream) = repos.remotes.get_mut(r) {
            upstream.refs.insert(b.refname(), commit.clone());
        }
        Ok(commit)
    }

    /// What the remote's `to` holds.
    pub fn tip(&self, r: &Remote, to: &RefName) -> Option<CommitId> {
        lock(&self.repos).remotes.get(r).and_then(|upstream| upstream.refs.get(to)).cloned()
    }

    /// `r` cannot be reached from this machine until `mend`.
    pub fn cut(&self, r: &Remote) {
        self.reach(r, false);
    }

    pub fn mend(&self, r: &Remote) {
        self.reach(r, true);
    }

    fn reach(&self, r: &Remote, reachable: bool) {
        if let Some(upstream) = lock(&self.repos).remotes.get_mut(r) {
            upstream.reachable = reachable;
        }
    }
}

impl Repo for FakeRepo {
    fn ensure(&self, r: &Remote) -> BoxFuture<'_, Result<RepoDir, RepoFault>> {
        ready(lock(&self.repos).ensure(r)).boxed()
    }

    fn clones(&self) -> BoxFuture<'_, Result<Vec<(Remote, RepoDir)>, RepoFault>> {
        let clones = lock(&self.repos).clones.iter().map(|(dir, local)| (local.remote.clone(), RepoDir(dir.clone()))).collect();
        ready(Ok(clones)).boxed()
    }

    fn add_worktree(&self, d: &RepoDir, b: &Branch, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>> {
        ready(lock(&self.repos).add_worktree(d, b, at)).boxed()
    }

    fn worktrees(&self, d: &RepoDir) -> BoxFuture<'_, Result<Vec<(PathBuf, Branch)>, RepoFault>> {
        ready(lock(&self.repos).worktrees(d)).boxed()
    }

    fn remove_worktree(&self, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>> {
        ready(lock(&self.repos).remove_worktree(at)).boxed()
    }

    fn unpushed(&self, at: &Path) -> BoxFuture<'_, Result<Vec<CommitId>, RepoFault>> {
        ready(lock(&self.repos).unpushed(at)).boxed()
    }

    fn checkout(&self, at: &Path) -> BoxFuture<'_, Result<Checkout, RepoFault>> {
        ready(lock(&self.repos).checkout(at)).boxed()
    }

    fn push(&self, at: &Path, p: &Push) -> BoxFuture<'_, Result<(), RepoFault>> {
        ready(lock(&self.repos).push(at, p)).boxed()
    }

    fn squash(&self, at: &Path, base: &Branch, _message: &str) -> BoxFuture<'_, Result<CommitId, RepoFault>> {
        ready(lock(&self.repos).squash(at, base)).boxed()
    }
}
