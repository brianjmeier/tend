#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use futures::FutureExt;
use futures::future::ready;
use tend_repo::contract::{self, Bench};
use tend_repo::{BoxFuture, Branch, CommitId, FakeRepo, Push, RefName, Remote, Repo, RepoDir, RepoFault};
use tend_world::FakeWorld;

fn remote() -> Remote {
    Remote::parse("ssh://git.example/hours.git").unwrap()
}

fn branch(name: &str) -> Branch {
    Branch::parse(name).unwrap()
}

struct FakeBench {
    repo: FakeRepo,
    remote: Remote,
}

impl FakeBench {
    fn new() -> FakeBench {
        let repo = FakeRepo::default();
        repo.serve(&remote());
        FakeBench { repo, remote: remote() }
    }
}

impl Bench for FakeBench {
    fn remote(&self) -> Remote {
        self.remote.clone()
    }

    fn base(&self) -> PathBuf {
        PathBuf::from("/work")
    }

    fn commit<'a>(&'a self, at: &'a Path) -> BoxFuture<'a, CommitId> {
        ready(self.repo.commit(at).unwrap()).boxed()
    }

    fn advance<'a>(&'a self, branch: &'a Branch) -> BoxFuture<'a, CommitId> {
        ready(self.repo.advance(&self.remote, branch).unwrap()).boxed()
    }
}

async fn broken_by(r: &dyn Repo, bench: &dyn Bench) -> String {
    let w = FakeWorld::new();
    match AssertUnwindSafe(contract::repo(r, bench, &w.world)).catch_unwind().await {
        Ok(()) => panic!("the contract passed a repo that breaks it"),
        Err(payload) => payload.downcast_ref::<String>().cloned().or_else(|| payload.downcast_ref::<&str>().map(|text| (*text).to_owned())).unwrap_or_default(),
    }
}

/// A repo that sends every push as a force, whatever the remote holds.
struct Forcing(FakeBench);

impl Repo for Forcing {
    fn ensure(&self, r: &Remote) -> BoxFuture<'_, Result<RepoDir, RepoFault>> {
        self.0.repo.ensure(r)
    }

    fn add_worktree(&self, d: &RepoDir, b: &Branch, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>> {
        self.0.repo.add_worktree(d, b, at)
    }

    fn worktrees(&self, d: &RepoDir) -> BoxFuture<'_, Result<Vec<(PathBuf, Branch)>, RepoFault>> {
        self.0.repo.worktrees(d)
    }

    fn remove_worktree(&self, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>> {
        self.0.repo.remove_worktree(at)
    }

    fn unpushed(&self, at: &Path) -> BoxFuture<'_, Result<Vec<CommitId>, RepoFault>> {
        self.0.repo.unpushed(at)
    }

    fn push(&self, at: &Path, p: &Push) -> BoxFuture<'_, Result<(), RepoFault>> {
        let forced = Push { to: p.to.clone(), lease: self.0.repo.tip(&self.0.remote, &p.to) };
        let at = at.to_path_buf();
        async move { self.0.repo.push(&at, &forced).await }.boxed()
    }
}

/// A repo that makes a new clone on every ensure.
struct Recloning {
    bench: FakeBench,
    ensured: AtomicUsize,
}

impl Repo for Recloning {
    fn ensure(&self, r: &Remote) -> BoxFuture<'_, Result<RepoDir, RepoFault>> {
        let times = self.ensured.fetch_add(1, Ordering::Relaxed);
        let ensured = self.bench.repo.ensure(r);
        async move { ensured.await.map(|dir| RepoDir(dir.0.join(times.to_string()))) }.boxed()
    }

    fn add_worktree(&self, d: &RepoDir, b: &Branch, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>> {
        self.bench.repo.add_worktree(d, b, at)
    }

    fn worktrees(&self, d: &RepoDir) -> BoxFuture<'_, Result<Vec<(PathBuf, Branch)>, RepoFault>> {
        self.bench.repo.worktrees(d)
    }

    fn remove_worktree(&self, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>> {
        self.bench.repo.remove_worktree(at)
    }

    fn unpushed(&self, at: &Path) -> BoxFuture<'_, Result<Vec<CommitId>, RepoFault>> {
        self.bench.repo.unpushed(at)
    }

    fn push(&self, at: &Path, p: &Push) -> BoxFuture<'_, Result<(), RepoFault>> {
        self.bench.repo.push(at, p)
    }
}

#[tokio::test]
async fn the_fake_repo_passes_the_contract() {
    let w = FakeWorld::new();
    let bench = FakeBench::new();

    contract::repo(&bench.repo, &bench, &w.world).await;
}

#[tokio::test]
async fn the_contract_fails_a_repo_that_forces_every_push() {
    let forcing = Forcing(FakeBench::new());

    assert!(broken_by(&forcing, &forcing.0).await.contains("not a fast-forward went without a lease"));
}

#[tokio::test]
async fn the_contract_fails_a_repo_that_clones_again_on_every_ensure() {
    let recloning = Recloning { bench: FakeBench::new(), ensured: AtomicUsize::new(0) };

    assert!(broken_by(&recloning, &recloning.bench).await.contains("a second ensure made a second clone"));
}

#[tokio::test]
async fn a_remote_that_cannot_be_reached_refuses_a_clone_and_a_push_until_it_mends() {
    let bench = FakeBench::new();
    let repo = &bench.repo;
    let dir = repo.ensure(&remote()).await.unwrap();
    repo.add_worktree(&dir, &branch("hours"), Path::new("/work/hours")).await.unwrap();
    repo.commit(Path::new("/work/hours")).unwrap();
    let send = Push { to: branch("hours").refname(), lease: None };

    repo.cut(&remote());

    assert!(matches!(repo.ensure(&remote()).await, Err(RepoFault::Unreachable(_))));
    assert!(matches!(repo.push(Path::new("/work/hours"), &send).await, Err(RepoFault::Unreachable(_))));
    repo.mend(&remote());
    assert_eq!(repo.push(Path::new("/work/hours"), &send).await, Ok(()));
}

#[tokio::test]
async fn a_worktree_of_a_branch_the_remote_has_starts_at_the_remotes_tip() {
    let bench = FakeBench::new();
    let repo = &bench.repo;
    let theirs = repo.advance(&remote(), &branch("hours")).unwrap();
    let dir = repo.ensure(&remote()).await.unwrap();

    repo.add_worktree(&dir, &branch("hours"), Path::new("/work/hours")).await.unwrap();

    assert_eq!(repo.unpushed(Path::new("/work/hours")).await, Ok(Vec::new()));
    let ours = repo.commit(Path::new("/work/hours")).unwrap();
    repo.push(Path::new("/work/hours"), &Push { to: branch("hours").refname(), lease: None }).await.unwrap();
    assert_ne!(ours, theirs);
    assert_eq!(repo.tip(&remote(), &branch("hours").refname()), Some(ours));
}

#[tokio::test]
async fn a_push_under_a_lease_on_a_ref_the_remote_lacks_is_rejected() {
    let bench = FakeBench::new();
    let repo = &bench.repo;
    let dir = repo.ensure(&remote()).await.unwrap();
    repo.add_worktree(&dir, &branch("hours"), Path::new("/work/hours")).await.unwrap();
    let head = repo.commit(Path::new("/work/hours")).unwrap();
    let archive = RefName::parse("refs/tend/archive/hours").unwrap();

    let leased = repo.push(Path::new("/work/hours"), &Push { to: archive.clone(), lease: Some(head) }).await;

    assert!(matches!(leased, Err(RepoFault::Rejected { .. })));
    assert_eq!(repo.tip(&remote(), &archive), None);
}

#[test]
fn a_remote_is_refused_when_git_would_misread_it() {
    for refused in ["", "-uupload-pack=touch /tmp/x", "ssh://git.example/my hours.git", "git.example:hours\n"] {
        assert!(Remote::parse(refused).is_err(), "{refused:?}");
    }
    for taken in ["ssh://git.example/hours.git", "git.example:team/hours.git", "/srv/git/hours.git"] {
        assert_eq!(Remote::parse(taken).unwrap().as_str(), taken);
    }
}
