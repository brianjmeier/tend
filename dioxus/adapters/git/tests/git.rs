#![allow(clippy::unwrap_used, clippy::expect_used)]
//! P6 against git on temporary repositories: a bare remote in a temp folder, cut off by moving it
//! away. Commits and someone else's pushes are made with git directly, as an agent would.

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use futures::FutureExt;
use tempfile::TempDir;
use tend_git::Git;
use tend_repo::contract::{self, Bench};
use tend_repo::{BoxFuture, Branch, CommitId, Remote, Repo};
use tend_world::{Command, World};

const GIT: &str = "/usr/bin/git";

struct GitBench {
    world: World,
    dir: TempDir,
    made: AtomicUsize,
}

impl GitBench {
    async fn new() -> GitBench {
        let bench = GitBench { world: World::real(), dir: tempfile::tempdir().unwrap(), made: AtomicUsize::new(0) };
        bench.git(bench.dir.path(), &["init", "--quiet", "--bare", "--initial-branch=main", "remote.git"]).await;
        let empty = bench.git(&bench.served(), &["mktree"]).await;
        let first = bench.git(&bench.served(), &["commit-tree", &empty, "-m", "first"]).await;
        bench.git(&bench.served(), &["update-ref", "refs/heads/main", &first]).await;
        bench
    }

    fn served(&self) -> PathBuf {
        self.dir.path().join("remote.git")
    }

    fn adapter(&self) -> impl Repo {
        tend_git::repo(self.world.clone(), Git { program: PathBuf::from(GIT), clones: self.dir.path().join("clones"), env: self.env() })
    }

    fn env(&self) -> Vec<(String, String)> {
        let home = self.dir.path().display().to_string();
        [("HOME", home.as_str()), ("GIT_CONFIG_NOSYSTEM", "1")].into_iter().map(|(k, v)| (k.to_owned(), v.to_owned())).collect()
    }

    /// Runs git in `at` as a person would, and answers what it printed, trimmed.
    async fn git(&self, at: &Path, args: &[&str]) -> String {
        let mut command = Command::new(GIT, at).args(args.iter().copied());
        for key in ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"] {
            command = command.env(key, "bench@example.test");
        }
        for (key, value) in self.env() {
            command = command.env(key, value);
        }
        let output = self.world.processes.run(command).await;
        assert!(output.succeeded(), "git {args:?} in {}: {}", at.display(), String::from_utf8_lossy(&output.stderr));
        String::from_utf8_lossy(&output.stdout).trim().to_owned()
    }
}

impl Bench for GitBench {
    fn remote(&self) -> Remote {
        Remote::parse(&self.served().display().to_string()).unwrap()
    }

    fn base(&self) -> PathBuf {
        self.dir.path().join("work")
    }

    fn touch(&self, at: &Path) {
        std::fs::write(at.join(format!("touched-{}", self.made.fetch_add(1, Ordering::Relaxed))), "mid-edit").unwrap();
    }

    fn commit<'a>(&'a self, at: &'a Path) -> BoxFuture<'a, CommitId> {
        async move {
            let n = self.made.fetch_add(1, Ordering::Relaxed).to_string();
            self.git(at, &["add", "--all"]).await;
            self.git(at, &["commit", "--quiet", "--allow-empty", "-m", &n]).await;
            CommitId::parse(&self.git(at, &["rev-parse", "HEAD"]).await).unwrap()
        }
        .boxed()
    }

    fn advance<'a>(&'a self, branch: &'a Branch) -> BoxFuture<'a, CommitId> {
        async move {
            let served = self.served();
            let own = self.world.processes.run(Command::new(GIT, &served).args(["rev-parse", "--verify", "--quiet", branch.refname().as_str()])).await;
            let from = if own.succeeded() { branch.refname().to_string() } else { "refs/heads/main".to_owned() };
            let parent = self.git(&served, &["rev-parse", &from]).await;
            let tree = self.git(&served, &["rev-parse", &format!("{parent}^{{tree}}")]).await;
            let theirs = self.git(&served, &["commit-tree", &tree, "-p", &parent, "-m", "theirs"]).await;
            self.git(&served, &["update-ref", branch.refname().as_str(), &theirs]).await;
            CommitId::parse(&theirs).unwrap()
        }
        .boxed()
    }

    fn cut(&self) {
        std::fs::rename(self.served(), self.dir.path().join("remote.cut")).unwrap();
    }

    fn mend(&self) {
        std::fs::rename(self.dir.path().join("remote.cut"), self.served()).unwrap();
    }
}

// traces: P6 not "a second push path"
#[tokio::test]
async fn git_passes_the_repo_contract() {
    let bench = GitBench::new().await;

    contract::repo(&bench.adapter(), &bench, &bench.world).await;
}

// traces: P6 not "--depth 1 --filter=blob:none clones"
// traces: D15 not "Shallow clones"
#[tokio::test]
async fn a_clone_holds_the_remotes_whole_history() {
    let bench = GitBench::new().await;
    bench.advance(&Branch::parse("main").unwrap()).await;
    let repo = bench.adapter();

    let clone = repo.ensure(&bench.remote()).await.unwrap();

    assert_eq!(bench.git(&clone.0, &["rev-parse", "--is-shallow-repository"]).await, "false");
    assert_eq!(bench.git(&clone.0, &["rev-list", "--count", "--remotes"]).await, "2");
}

#[tokio::test]
async fn a_worktree_added_through_a_symlinked_folder_is_named_as_it_was_added() {
    let bench = GitBench::new().await;
    let real = bench.dir.path().join("real");
    std::fs::create_dir(&real).unwrap();
    std::os::unix::fs::symlink(&real, bench.dir.path().join("linked")).unwrap();
    let at = bench.dir.path().join("linked").join("s-1");
    let repo = bench.adapter();
    let clone = repo.ensure(&bench.remote()).await.unwrap();
    let feature = Branch::parse("feature").unwrap();

    repo.add_worktree(&clone, &feature, &at).await.unwrap();

    assert_eq!(repo.worktrees(&clone).await.unwrap(), vec![(at.clone(), feature)]);
}

#[tokio::test]
async fn a_squash_holds_what_the_branch_held_under_its_message() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let clone = repo.ensure(&bench.remote()).await.unwrap();
    let at = bench.dir.path().join("s-1");
    repo.add_worktree(&clone, &Branch::parse("feature").unwrap(), &at).await.unwrap();
    std::fs::write(at.join("hours.md"), "nine to five").unwrap();
    bench.commit(&at).await;
    std::fs::write(at.join("notes.md"), "lunch at one").unwrap();
    bench.commit(&at).await;

    let squashed = repo.squash(&at, &Branch::parse("main").unwrap(), "Hours and notes").await.unwrap();

    assert_eq!(bench.git(&at, &["log", "-1", "--format=%H%n%s"]).await, format!("{squashed}\nHours and notes"));
    assert_eq!(bench.git(&at, &["ls-tree", "--name-only", "HEAD"]).await, "hours.md\nnotes.md");
    assert_eq!(bench.git(&at, &["status", "--porcelain"]).await, "", "the squash left the worktree differing from its head");
}

#[tokio::test]
async fn a_squash_is_authored_and_committed_as_its_heads_author_whatever_identity_the_clones_config_names() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let clone = repo.ensure(&bench.remote()).await.unwrap();
    let at = bench.dir.path().join("s-1");
    repo.add_worktree(&clone, &Branch::parse("feature").unwrap(), &at).await.unwrap();
    bench.commit(&at).await;
    for (key, value) in
        [("author.name", "Someone Else"), ("author.email", "else@example.test"), ("committer.name", "Someone Else"), ("committer.email", "else@example.test")]
    {
        bench.git(&at, &["config", key, value]).await;
    }

    let squashed = repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await.unwrap();

    let identity = bench.git(&at, &["log", "-1", "--format=%an <%ae>%n%cn <%ce>", squashed.as_str()]).await;
    assert_eq!(identity, "bench@example.test <bench@example.test>\nbench@example.test <bench@example.test>");
}

#[tokio::test]
async fn a_squash_runs_no_program_the_clones_config_names_to_check_its_heads_signature() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let clone = repo.ensure(&bench.remote()).await.unwrap();
    let at = bench.dir.path().join("s-1");
    repo.add_worktree(&clone, &Branch::parse("feature").unwrap(), &at).await.unwrap();
    bench.commit(&at).await;
    let raw = bench.git(&at, &["cat-file", "commit", "HEAD"]).await;
    let (header, message) = raw.split_once("\n\n").unwrap();
    let text = bench.dir.path().join("signed-commit");
    std::fs::write(&text, format!("{header}\ngpgsig -----BEGIN PGP SIGNATURE-----\n -----END PGP SIGNATURE-----\n\n{message}\n")).unwrap();
    let signed = bench.git(&at, &["hash-object", "-t", "commit", "-w", &text.display().to_string()]).await;
    bench.git(&at, &["update-ref", "HEAD", &signed]).await;
    let (gpg, ran) = (bench.dir.path().join("gpg"), bench.dir.path().join("gpg.ran"));
    std::fs::write(&gpg, format!("#!/bin/sh\ntouch '{}'\n", ran.display())).unwrap();
    std::fs::set_permissions(&gpg, std::fs::Permissions::from_mode(0o755)).unwrap();
    bench.git(&at, &["config", "log.showSignature", "true"]).await;
    bench.git(&at, &["config", "gpg.program", &gpg.display().to_string()]).await;

    repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await.unwrap();

    assert!(!ran.exists(), "the squash ran the program the clone's config names to check a signature");
}
