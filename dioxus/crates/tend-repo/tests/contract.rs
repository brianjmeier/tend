#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use futures::FutureExt;
use futures::future::ready;
use tend_repo::contract::{self, Bench};
use tend_repo::{BoxFuture, Branch, Checkout, CommitId, FakeRepo, Push, RefName, Remote, Repo, RepoDir, RepoFault};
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

    fn touch(&self, at: &Path) {
        self.repo.touch(at).unwrap();
    }

    fn commit<'a>(&'a self, at: &'a Path) -> BoxFuture<'a, CommitId> {
        ready(self.repo.commit(at).unwrap()).boxed()
    }

    fn advance<'a>(&'a self, branch: &'a Branch) -> BoxFuture<'a, CommitId> {
        ready(self.repo.advance(&self.remote, branch).unwrap()).boxed()
    }

    fn cut(&self) {
        self.repo.cut(&self.remote);
    }

    fn mend(&self) {
        self.repo.mend(&self.remote);
    }
}

async fn broken_by(bend: Bend) -> String {
    let w = FakeWorld::new();
    let bent = Bent { bench: FakeBench::new(), bend, ensured: AtomicUsize::new(0) };
    match AssertUnwindSafe(contract::repo(&bent, &bent.bench, &w.world)).catch_unwind().await {
        Ok(()) => panic!("the contract passed a repo that breaks it"),
        Err(payload) => payload.downcast_ref::<String>().cloned().or_else(|| payload.downcast_ref::<&str>().map(|text| (*text).to_owned())).unwrap_or_default(),
    }
}

/// How a faulty adapter bends the fake.
#[derive(PartialEq)]
enum Bend {
    /// Sends every push as a force, whatever the remote holds.
    ForcesPushes,
    /// Refuses a leased push repeated once it landed: the ref has moved off the lease, onto the very
    /// commit the push sends.
    RefusesARepeatedLease,
    /// Makes a new clone on every ensure.
    ClonesAgain,
    /// Answers its stale clone when the fetch cannot reach the remote.
    FallsBackToItsClone,
    /// Fetches before it lists its clones.
    ListsClonesOnline,
    /// Answers nothing unpushed when it cannot fetch.
    AnswersUnpushedUnfetched,
    /// Fetches before it reads a checkout.
    ReadsCheckoutsOnline,
    /// Commits what a worktree holds so that its removal goes through.
    ForcesRemovals,
    /// Names the worktree that holds a branch by its canonical path, as git prints `/private/var`
    /// for a folder under `/var`.
    CanonicalisesHolders,
    /// Answers its clone on every later ensure without fetching, so a branch the remote gained since
    /// starts from `main`.
    FetchesOnce,
    /// Squashes, but answers the head the branch had before.
    AnswersTheOldHead,
    /// Squashes onto `main` when the clone lacks the base it was asked for.
    SquashesOntoMain,
}

struct Bent {
    bench: FakeBench,
    bend: Bend,
    ensured: AtomicUsize,
}

impl Repo for Bent {
    fn ensure(&self, r: &Remote) -> BoxFuture<'_, Result<RepoDir, RepoFault>> {
        let times = self.ensured.fetch_add(1, Ordering::Relaxed);
        let r = r.clone();
        async move {
            if self.bend == Bend::FetchesOnce && times > 0 {
                return Ok(self.bench.repo.clones().await?.remove(0).1);
            }
            match (self.bench.repo.ensure(&r).await, &self.bend) {
                (Ok(dir), Bend::ClonesAgain) => Ok(RepoDir(dir.0.join(times.to_string()))),
                (Err(RepoFault::Unreachable(_)), Bend::FallsBackToItsClone) => Ok(self.bench.repo.clones().await?.remove(0).1),
                (answer, _) => answer,
            }
        }
        .boxed()
    }

    fn clones(&self) -> BoxFuture<'_, Result<Vec<(Remote, RepoDir)>, RepoFault>> {
        async move {
            if self.bend == Bend::ListsClonesOnline {
                self.bench.repo.ensure(&self.bench.remote).await?;
            }
            self.bench.repo.clones().await
        }
        .boxed()
    }

    fn add_worktree(&self, d: &RepoDir, b: &Branch, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>> {
        let added = self.bench.repo.add_worktree(d, b, at);
        async move {
            match (added.await, &self.bend) {
                (Err(RepoFault::Taken { branch, at }), Bend::CanonicalisesHolders) => {
                    Err(RepoFault::Taken { branch, at: PathBuf::from(format!("/private{}", at.display())) })
                }
                (answer, _) => answer,
            }
        }
        .boxed()
    }

    fn worktrees(&self, d: &RepoDir) -> BoxFuture<'_, Result<Vec<(PathBuf, Branch)>, RepoFault>> {
        self.bench.repo.worktrees(d)
    }

    fn remove_worktree(&self, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>> {
        if self.bend == Bend::ForcesRemovals {
            let _ = self.bench.repo.commit(at);
        }
        self.bench.repo.remove_worktree(at)
    }

    fn unpushed(&self, at: &Path) -> BoxFuture<'_, Result<Vec<CommitId>, RepoFault>> {
        let unpushed = self.bench.repo.unpushed(at);
        async move {
            match (unpushed.await, &self.bend) {
                (Err(RepoFault::Unreachable(_)), Bend::AnswersUnpushedUnfetched) => Ok(Vec::new()),
                (answer, _) => answer,
            }
        }
        .boxed()
    }

    fn checkout(&self, at: &Path) -> BoxFuture<'_, Result<Checkout, RepoFault>> {
        let at = at.to_path_buf();
        async move {
            if self.bend == Bend::ReadsCheckoutsOnline {
                self.bench.repo.ensure(&self.bench.remote).await?;
            }
            self.bench.repo.checkout(&at).await
        }
        .boxed()
    }

    fn push(&self, at: &Path, p: &Push) -> BoxFuture<'_, Result<(), RepoFault>> {
        let held = self.bench.repo.tip(&self.bench.remote, &p.to);
        if self.bend == Bend::RefusesARepeatedLease && p.lease.is_some() && held != p.lease {
            return ready(Err(RepoFault::Rejected { to: p.to.clone(), why: "the ref has moved off the lease".to_owned() })).boxed();
        }
        let lease = if self.bend == Bend::ForcesPushes { held } else { p.lease.clone() };
        let (at, sent) = (at.to_path_buf(), Push { to: p.to.clone(), lease });
        async move { self.bench.repo.push(&at, &sent).await }.boxed()
    }

    fn squash(&self, at: &Path, base: &Branch, message: &str) -> BoxFuture<'_, Result<CommitId, RepoFault>> {
        let (at, base, message) = (at.to_path_buf(), base.clone(), message.to_owned());
        async move {
            let before = self.bench.repo.unpushed(&at).await?;
            match (self.bench.repo.squash(&at, &base, &message).await, &self.bend) {
                (Ok(_), Bend::AnswersTheOldHead) => Ok(before[0].clone()),
                (Err(RepoFault::Refused(_)), Bend::SquashesOntoMain) => self.bench.repo.squash(&at, &branch("main"), &message).await,
                (answer, _) => answer,
            }
        }
        .boxed()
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
    assert!(broken_by(Bend::ForcesPushes).await.contains("not a fast-forward went without a lease"));
}

#[tokio::test]
async fn the_contract_fails_a_repo_that_refuses_a_leased_push_repeated_once_it_landed() {
    assert!(broken_by(Bend::RefusesARepeatedLease).await.contains("a leased push repeated once it landed failed: Rejected"));
}

#[tokio::test]
async fn the_contract_fails_a_repo_that_clones_again_on_every_ensure() {
    assert!(broken_by(Bend::ClonesAgain).await.contains("a second ensure made a second clone"));
}

#[tokio::test]
async fn the_contract_fails_a_repo_that_answers_its_stale_clone_when_the_remote_is_cut_off() {
    assert!(broken_by(Bend::FallsBackToItsClone).await.contains("an ensure of a remote that was cut off did not answer Unreachable"));
}

#[tokio::test]
async fn the_contract_fails_a_repo_that_needs_the_remote_to_list_its_clones() {
    assert!(broken_by(Bend::ListsClonesOnline).await.contains("clones failed: Unreachable"));
}

#[tokio::test]
async fn the_contract_fails_a_repo_that_answers_unpushed_without_reaching_the_remote() {
    assert!(broken_by(Bend::AnswersUnpushedUnfetched).await.contains("unpushed did not answer Unreachable with the remote cut off"));
}

#[tokio::test]
async fn the_contract_fails_a_repo_that_reaches_the_remote_to_read_a_checkout() {
    assert!(broken_by(Bend::ReadsCheckoutsOnline).await.contains("a checkout read reached the remote that was cut off"));
}

#[tokio::test]
async fn the_contract_fails_a_repo_that_removes_a_worktree_with_uncommitted_changes() {
    assert!(broken_by(Bend::ForcesRemovals).await.contains("a worktree with uncommitted changes was not refused Dirty"));
}

#[tokio::test]
async fn the_contract_fails_a_repo_that_names_a_held_branchs_worktree_by_another_path() {
    assert!(broken_by(Bend::CanonicalisesHolders).await.contains("a held branch was not refused naming where it is held"));
}

#[tokio::test]
async fn the_contract_fails_a_repo_that_starts_a_branch_the_remote_has_short_of_the_remotes_tip() {
    assert!(broken_by(Bend::FetchesOnce).await.contains("a fast-forward push from a branch the remote has failed: Rejected"));
}

#[tokio::test]
async fn the_contract_fails_a_repo_whose_squash_answers_a_commit_the_branch_no_longer_holds() {
    assert!(broken_by(Bend::AnswersTheOldHead).await.contains("the branch is not the one commit the squash answered"));
}

#[tokio::test]
async fn the_contract_fails_a_repo_that_squashes_onto_main_when_the_clone_lacks_the_base() {
    assert!(broken_by(Bend::SquashesOntoMain).await.contains("a squash onto a branch the clone does not have went"));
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
