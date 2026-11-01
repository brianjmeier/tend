#![allow(clippy::unwrap_used, clippy::expect_used)]
//! Done-when 1-3 once more on P6 git: a bare remote in a temporary folder, cut off by moving it
//! away, and commits made with git directly in a worktree, as an agent would.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use tempfile::TempDir;
use tend_git::Git;
use tend_repo::{Branch, CommitId, Remote, Repo};
use tend_wire::next::SessionId;
use tend_worktrees::{CheckoutRefusal, CheckoutSpec, Released, Root, Worktree, Worktrees};
use tend_world::{Command, World};

const GIT: &str = "/usr/bin/git";

struct Bench {
    world: World,
    dir: TempDir,
    repo: Arc<dyn Repo>,
    worktrees: Worktrees,
}

impl Bench {
    async fn new() -> Bench {
        let world = World::real();
        // Named without a leading dot: the root under it must have no dot-folder segment.
        let dir = tempfile::Builder::new().prefix("tend-worktrees-").tempdir().unwrap();
        let git = Git {
            program: PathBuf::from(GIT),
            clones: dir.path().join("clones"),
            state: dir.path().join("git"),
            env: env(dir.path()),
            credential_helper: None,
        };
        let repo: Arc<dyn Repo> = Arc::new(tend_git::repo(world.clone(), git));
        let worktrees = Worktrees::new(repo.clone(), Root::parse(&dir.path().join("worktrees")).unwrap());
        let bench = Bench { world, dir, repo, worktrees };
        bench.git(bench.dir.path(), &["init", "--quiet", "--bare", "--initial-branch=main", "remote.git"]).await;
        let empty = bench.git(&bench.served(), &["mktree"]).await;
        let first = bench.git(&bench.served(), &["commit-tree", &empty, "-m", "first"]).await;
        bench.git(&bench.served(), &["update-ref", "refs/heads/main", &first]).await;
        bench
    }

    fn served(&self) -> PathBuf {
        self.dir.path().join("remote.git")
    }

    fn spec(&self, branch: &str) -> CheckoutSpec {
        CheckoutSpec { remote: Remote::parse(&self.served().display().to_string()).unwrap(), branch: Branch::parse(branch).unwrap() }
    }

    fn cut(&self) {
        std::fs::rename(self.served(), self.dir.path().join("remote.cut")).unwrap();
    }

    async fn commit(&self, at: &Path) -> CommitId {
        self.git(at, &["commit", "--quiet", "--allow-empty", "-m", "made"]).await;
        CommitId::parse(&self.git(at, &["rev-parse", "HEAD"]).await).unwrap()
    }

    async fn held(&self) -> Vec<Worktree> {
        let mut held = self.worktrees.held().await.unwrap();
        held.sort_by(|a, b| a.path.cmp(&b.path));
        held
    }

    /// Runs git in `at` as a person would, and answers what it printed, trimmed.
    async fn git(&self, at: &Path, args: &[&str]) -> String {
        let mut command = Command::new(GIT, at).args(args.iter().copied());
        for key in ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"] {
            command = command.env(key, "bench@example.test");
        }
        for (key, value) in env(self.dir.path()) {
            command = command.env(key, value);
        }
        let output = self.world.processes.run(command).await;
        assert!(output.succeeded(), "git {args:?} in {}: {}", at.display(), String::from_utf8_lossy(&output.stderr));
        String::from_utf8_lossy(&output.stdout).trim().to_owned()
    }
}

fn env(home: &Path) -> Vec<(String, String)> {
    vec![("HOME".to_owned(), home.display().to_string()), ("GIT_CONFIG_NOSYSTEM".to_owned(), "1".to_owned())]
}

fn session(id: &str) -> SessionId {
    SessionId::parse(id).unwrap()
}

#[tokio::test]
async fn on_git_two_tendies_share_one_clone_and_a_branch_committed_in_one_reaches_the_next_with_no_fetch() {
    let bench = Bench::new().await;
    let one = bench.worktrees.checkout(&session("s-1"), bench.spec("one")).await.unwrap();
    let two = bench.worktrees.checkout(&session("s-2"), bench.spec("two")).await.unwrap();
    assert_eq!(bench.repo.clones().await.unwrap().len(), 1);
    assert_eq!(bench.held().await, vec![one.clone(), two]);

    let made = bench.commit(&one.path).await;
    bench.repo.remove_worktree(&one.path).await.unwrap();
    bench.cut();
    let next = bench.worktrees.checkout(&session("s-3"), bench.spec("one")).await.unwrap();

    assert_eq!(bench.git(&next.path, &["rev-parse", "HEAD"]).await, made.to_string());
}

#[tokio::test]
async fn on_git_the_same_branch_in_a_second_worktree_is_refused_naming_its_holder() {
    let bench = Bench::new().await;
    bench.worktrees.checkout(&session("s-1"), bench.spec("feature")).await.unwrap();

    let second = bench.worktrees.checkout(&session("s-2"), bench.spec("feature")).await;

    assert_eq!(second, Err(CheckoutRefusal::BranchHeld { by: session("s-1") }));
}

#[tokio::test]
async fn on_git_release_removes_and_keeps_the_clone_and_unpushed_commits_are_archived_before_it_removes() {
    let bench = Bench::new().await;
    let clean = bench.worktrees.checkout(&session("s-1"), bench.spec("clean")).await.unwrap();
    assert_eq!(bench.worktrees.release(&clean).await, Released::Removed);
    assert_eq!(bench.held().await, Vec::<Worktree>::new());
    assert_eq!(bench.repo.clones().await.unwrap().len(), 1);

    let held = bench.worktrees.checkout(&session("s-2"), bench.spec("feature")).await.unwrap();
    let made = bench.commit(&held.path).await;
    assert_eq!(bench.worktrees.release(&held).await, Released::HasUnpushed(vec![made.clone()]));
    assert_eq!(bench.held().await, vec![held.clone()]);

    let archived = bench.worktrees.archive(&held).await.unwrap();
    let released = bench.worktrees.release(&held).await;

    assert_eq!(bench.git(&bench.served(), &["rev-parse", archived.as_str()]).await, made.to_string());
    assert_eq!(archived.as_str(), "refs/tend/archive/s-2/feature");
    assert_eq!(released, Released::Removed);
    assert_eq!(bench.held().await, Vec::<Worktree>::new());
}
