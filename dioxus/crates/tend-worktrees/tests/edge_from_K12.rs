//! K12's edge D15 -> T13: the push tool works in the worktree D15 checks out and sends its branch
//! through the repository port (P6), the one push path. What T13 needs from D15: the worktree a
//! push runs from is the one `held()` names for its owner, a branch push lands on `refs/heads/…`
//! and frees the worktree for `release`, an archive never moves the branch the tool pushes, a push
//! refused on its lease leaves the commits held, and a squashed branch pushed under its lease
//! releases cleanly on real git.

#![allow(clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use tend_git::{Git, repo};
use tend_repo::{Branch, FakeRepo, Push, Remote, Repo, RepoFault};
use tend_wire::next::SessionId;
use tend_worktrees::{CheckoutSpec, Released, Root, Worktree, Worktrees};
use tend_world::World;

fn owner(id: &str) -> SessionId {
    SessionId::parse(id).expect("a session id")
}

fn branch(name: &str) -> Branch {
    Branch::parse(name).expect("a branch")
}

fn on_fake() -> (FakeRepo, Worktrees, Remote) {
    let fake = FakeRepo::default();
    let remote = Remote::parse("git@example.com:tend/garden.git").expect("a remote");
    fake.serve(&remote);
    let root = Root::parse(Path::new("/work/tendies")).expect("a root");
    let worktrees = Worktrees::new(Arc::new(fake.clone()), root);
    (fake, worktrees, remote)
}

async fn checkout(worktrees: &Worktrees, who: &str, remote: &Remote, b: &str) -> Worktree {
    worktrees.checkout(&owner(who), CheckoutSpec { remote: remote.clone(), branch: branch(b) }).await.expect("a checkout")
}

#[tokio::test]
async fn a_branch_pushed_from_the_worktree_lands_and_release_then_removes_it() {
    let (fake, worktrees, remote) = on_fake();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/push").await;
    let commit = fake.commit(&wt.path).expect("a commit");

    fake.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the push lands");

    assert_eq!(fake.tip(&remote, &wt.branch.refname()), Some(commit));
    assert_eq!(worktrees.release(&wt).await, Released::Removed);
}

#[tokio::test]
async fn the_worktree_held_for_an_owner_is_the_one_its_pushes_run_from() {
    let (fake, worktrees, remote) = on_fake();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/push").await;
    checkout(&worktrees, "builder-2", &remote, "feat/other").await;

    let held = worktrees.held().await.expect("the worktrees held");
    let mine: Vec<&Worktree> = held.iter().filter(|w| w.owner == owner("builder-1")).collect();
    assert_eq!(mine, vec![&wt]);

    let commit = fake.commit(&mine[0].path).expect("a commit");
    fake.push(&mine[0].path, &Push { to: mine[0].branch.refname(), lease: None }).await.expect("the push lands");
    assert_eq!(fake.tip(&remote, &branch("feat/push").refname()), Some(commit));
}

#[tokio::test]
async fn a_push_refused_on_its_lease_leaves_the_commits_held_by_release() {
    let (fake, worktrees, remote) = on_fake();
    let b = branch("feat/shared");
    let seen = fake.advance(&remote, &b).expect("someone pushes first");
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/shared").await;
    let mine = fake.commit(&wt.path).expect("a commit");
    fake.advance(&remote, &b).expect("someone pushes again");

    let refused = fake.push(&wt.path, &Push { to: b.refname(), lease: Some(seen) }).await;

    assert!(matches!(refused, Err(RepoFault::Rejected { ref to, .. }) if *to == b.refname()), "{refused:?}");
    assert_eq!(worktrees.release(&wt).await, Released::HasUnpushed(vec![mine]));
}

#[tokio::test]
async fn an_archive_never_moves_the_branch_the_push_tool_owns() {
    let (fake, worktrees, remote) = on_fake();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/push").await;
    let pushed = fake.commit(&wt.path).expect("a commit");
    fake.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the push lands");
    let archived = fake.commit(&wt.path).expect("a later commit");

    let to = worktrees.archive(&wt).await.expect("the archive lands");

    assert!(to.as_str().starts_with("refs/tend/archive/"), "{to}");
    assert_eq!(fake.tip(&remote, &to), Some(archived));
    assert_eq!(fake.tip(&remote, &wt.branch.refname()), Some(pushed));
}

#[tokio::test]
async fn a_push_from_a_released_worktree_is_missing() {
    let (fake, worktrees, remote) = on_fake();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/push").await;
    assert_eq!(worktrees.release(&wt).await, Released::Removed);

    let gone = fake.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await;

    assert_eq!(gone, Err(RepoFault::Missing(wt.path.clone())));
}

const GIT: &str = "/usr/bin/git";

/// The person's and agent's side on real git: a bare remote and commits made in a worktree.
struct Bench {
    dir: tempfile::TempDir,
}

impl Bench {
    fn new() -> Bench {
        Bench { dir: tempfile::Builder::new().prefix("edge-k12-").tempdir().expect("a temp dir") }
    }

    fn path(&self, name: &str) -> PathBuf {
        self.dir.path().join(name)
    }

    fn env(&self) -> Vec<(String, String)> {
        let home = self.path("home");
        std::fs::create_dir_all(&home).expect("a home");
        vec![
            ("HOME".to_owned(), home.display().to_string()),
            ("GIT_CONFIG_NOSYSTEM".to_owned(), "1".to_owned()),
            ("GIT_AUTHOR_NAME".to_owned(), "Agent".to_owned()),
            ("GIT_AUTHOR_EMAIL".to_owned(), "agent@example.com".to_owned()),
            ("GIT_COMMITTER_NAME".to_owned(), "Agent".to_owned()),
            ("GIT_COMMITTER_EMAIL".to_owned(), "agent@example.com".to_owned()),
        ]
    }

    fn git(&self, at: &Path, args: &[&str]) -> String {
        let out = Command::new(GIT).args(args).current_dir(at).env_clear().envs(self.env()).output().expect("git runs");
        assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8_lossy(&out.stdout).trim().to_owned()
    }

    fn remote(&self) -> Remote {
        let bare = self.path("remote.git");
        let seed = self.path("seed");
        std::fs::create_dir_all(&bare).expect("a bare folder");
        std::fs::create_dir_all(&seed).expect("a seed folder");
        self.git(&bare, &["init", "--bare", "--initial-branch=main"]);
        self.git(&seed, &["init", "--initial-branch=main"]);
        std::fs::write(seed.join("README"), "garden\n").expect("a file");
        self.git(&seed, &["add", "."]);
        self.git(&seed, &["commit", "-m", "first"]);
        self.git(&seed, &["push", bare.to_str().expect("utf-8"), "main"]);
        Remote::parse(bare.to_str().expect("utf-8")).expect("a remote")
    }

    fn commit(&self, at: &Path, file: &str) -> String {
        std::fs::write(at.join(file), file).expect("a file");
        self.git(at, &["add", "."]);
        self.git(at, &["commit", "-m", file]);
        self.git(at, &["rev-parse", "HEAD"])
    }

    fn tip(&self, remote: &Remote, refname: &str) -> String {
        self.git(Path::new(remote.as_str()), &["rev-parse", refname])
    }

    fn worktrees(&self) -> (Arc<dyn Repo>, Worktrees) {
        let clones = self.path("clones");
        let root = self.path("tendies");
        std::fs::create_dir_all(&clones).expect("a clones folder");
        std::fs::create_dir_all(&root).expect("a root folder");
        let git: Arc<dyn Repo> =
            Arc::new(repo(World::real(), Git { program: PathBuf::from(GIT), clones, state: self.path("state"), env: self.env(), credential_helper: None }));
        let worktrees = Worktrees::new(git.clone(), Root::parse(&root).expect("a root"));
        (git, worktrees)
    }
}

fn lease(id: &str) -> Option<tend_repo::CommitId> {
    Some(tend_repo::CommitId::parse(id).expect("a commit id"))
}

#[tokio::test]
async fn on_git_a_squashed_branch_pushed_under_its_lease_lands_and_then_releases() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/squash").await;
    let base = bench.git(&wt.path, &["rev-parse", "HEAD"]);
    bench.commit(&wt.path, "one");
    let first = bench.commit(&wt.path, "two");
    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the first push lands");

    bench.git(&wt.path, &["reset", "--soft", &base]);
    bench.git(&wt.path, &["commit", "-m", "squashed"]);
    let squashed = bench.git(&wt.path, &["rev-parse", "HEAD"]);
    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: lease(&first) }).await.expect("the squash lands under its lease");

    assert_eq!(bench.tip(&remote, "refs/heads/feat/squash"), squashed);
    assert_eq!(worktrees.release(&wt).await, Released::Removed);
}

#[tokio::test]
async fn on_git_a_squash_on_a_stale_lease_is_refused_and_release_keeps_it() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/squash").await;
    let base = bench.git(&wt.path, &["rev-parse", "HEAD"]);
    let first = bench.commit(&wt.path, "one");
    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the first push lands");
    bench.commit(&wt.path, "two");
    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the second push lands");

    bench.git(&wt.path, &["reset", "--soft", &base]);
    bench.git(&wt.path, &["commit", "-m", "squashed"]);
    let squashed = bench.git(&wt.path, &["rev-parse", "HEAD"]);
    let refused = git.push(&wt.path, &Push { to: wt.branch.refname(), lease: lease(&first) }).await;

    assert!(matches!(refused, Err(RepoFault::Rejected { .. })), "{refused:?}");
    let kept = tend_repo::CommitId::parse(&squashed).expect("a commit id");
    assert_eq!(worktrees.release(&wt).await, Released::HasUnpushed(vec![kept]));
}

#[tokio::test]
async fn on_git_the_worktree_held_for_an_owner_is_where_its_push_lands_from() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/held").await;

    let held = worktrees.held().await.expect("the worktrees held");
    assert_eq!(held, vec![wt.clone()]);

    let commit = bench.commit(&held[0].path, "work");
    git.push(&held[0].path, &Push { to: held[0].branch.refname(), lease: None }).await.expect("the push lands");
    assert_eq!(bench.tip(&remote, "refs/heads/feat/held"), commit);
    assert_eq!(worktrees.release(&wt).await, Released::Removed);
}

// Step 1 rerun, after P6's hardened runner: T13 squashes through `Repo::squash` and pushes through
// `Repo::push` from the worktree D15 checked out, and what the agent writes in that worktree's git
// config or `.git` file never redirects a push or runs a program.

impl Bench {
    fn fails(&self, at: &Path, args: &[&str]) -> bool {
        let out = Command::new(GIT).args(args).current_dir(at).env_clear().envs(self.env()).output().expect("git runs");
        !out.status.success()
    }

    fn bare(&self, name: &str) -> PathBuf {
        let bare = self.path(name);
        std::fs::create_dir_all(&bare).expect("a bare folder");
        self.git(&bare, &["init", "--bare", "--initial-branch=main"]);
        bare
    }

    fn hooks(&self, marks: &Path) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let hooks = self.path("agent-hooks");
        std::fs::create_dir_all(&hooks).expect("a hooks folder");
        std::fs::create_dir_all(marks).expect("a marks folder");
        for hook in ["pre-push", "reference-transaction", "post-commit", "pre-commit", "post-rewrite"] {
            let script = hooks.join(hook);
            std::fs::write(&script, format!("#!/bin/sh\ntouch '{}/{hook}'\nexit 0\n", marks.display())).expect("a hook");
            std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).expect("an executable hook");
        }
        hooks
    }
}

fn marks(at: &Path) -> Vec<String> {
    let mut names: Vec<String> =
        std::fs::read_dir(at).expect("the marks folder").map(|e| e.expect("an entry").file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    names
}

#[tokio::test]
async fn on_git_a_squash_through_the_port_pushed_under_its_lease_lands_and_then_releases() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/squash").await;
    bench.commit(&wt.path, "one");
    let first = bench.commit(&wt.path, "two");
    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the first push lands");

    let squashed = git.squash(&wt.path, &branch("main"), "one and two").await.expect("the squash");
    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: lease(&first) }).await.expect("the squash lands under its lease");

    assert_eq!(bench.tip(&remote, "refs/heads/feat/squash"), squashed.to_string());
    assert_eq!(bench.git(&wt.path, &["rev-parse", "HEAD"]), squashed.to_string());
    assert_eq!(worktrees.release(&wt).await, Released::Removed);
}

#[tokio::test]
async fn on_git_hooks_the_agent_sets_in_its_worktree_never_run_on_a_push_or_a_squash() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/hooks").await;
    bench.commit(&wt.path, "one");
    let head = bench.commit(&wt.path, "two");
    let marked = bench.path("marks");
    let hooks = bench.hooks(&marked);
    bench.git(&wt.path, &["config", "core.hooksPath", hooks.to_str().expect("utf-8")]);

    let pushed = git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await;
    let squashed = git.squash(&wt.path, &branch("main"), "squashed").await;

    assert_eq!(marks(&marked), Vec::<String>::new());
    assert_eq!(pushed, Ok(()));
    assert_eq!(bench.tip(&remote, "refs/heads/feat/hooks"), head);
    assert!(squashed.is_ok(), "{squashed:?}");
    bench.git(&wt.path, &["commit", "--allow-empty", "-m", "the agent's own"]);
    assert!(marks(&marked).contains(&"post-commit".to_owned()), "the hooks were live for the agent's own git");
}

#[tokio::test]
async fn on_git_a_push_never_reaches_what_the_worktree_names_as_origin() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/origin").await;
    let work = bench.commit(&wt.path, "work");
    let decoy = bench.bare("decoy.git");
    let decoy_url = decoy.to_str().expect("utf-8");
    bench.git(&wt.path, &["remote", "set-url", "origin", decoy_url]);
    bench.git(&wt.path, &["config", "remote.origin.pushurl", decoy_url]);

    let pushed = git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await;

    assert_eq!(pushed, Ok(()));
    assert_eq!(bench.tip(&remote, "refs/heads/feat/origin"), work);
    assert!(bench.fails(&decoy, &["rev-parse", "--verify", "refs/heads/feat/origin"]), "the decoy got the push");
}

#[tokio::test]
async fn on_git_a_url_rewrite_the_agent_writes_never_redirects_a_push() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/rewrite").await;
    let work = bench.commit(&wt.path, "work");
    let decoy = bench.bare("decoy.git");
    let key = format!("url.{}.insteadOf", decoy.display());
    bench.git(&wt.path, &["config", &key, remote.as_str()]);

    let pushed = git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await;

    assert!(bench.fails(&decoy, &["rev-parse", "--verify", "refs/heads/feat/rewrite"]), "the decoy got the push");
    assert_eq!(pushed, Ok(()));
    assert_eq!(bench.tip(&remote, "refs/heads/feat/rewrite"), work);
}

#[tokio::test]
async fn on_git_a_worktree_whose_git_file_names_another_repository_is_refused_push_and_squash() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/swap").await;
    bench.commit(&wt.path, "work");
    let elsewhere = bench.path("elsewhere");
    std::fs::create_dir_all(&elsewhere).expect("a folder");
    bench.git(&elsewhere, &["init", "--initial-branch=main"]);
    bench.commit(&elsewhere, "theirs");
    std::fs::write(wt.path.join(".git"), format!("gitdir: {}\n", elsewhere.join(".git").display())).expect("the .git file rewritten");

    let pushed = git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await;
    let squashed = git.squash(&wt.path, &branch("main"), "squashed").await;

    assert!(matches!(&pushed, Err(RepoFault::Refused(why)) if why.contains(&wt.path.display().to_string())), "{pushed:?}");
    assert!(matches!(&squashed, Err(RepoFault::Refused(_))), "{squashed:?}");
    assert!(bench.fails(Path::new(remote.as_str()), &["rev-parse", "--verify", "refs/heads/feat/swap"]), "the push landed");
}

#[tokio::test]
async fn on_git_with_the_remote_cut_release_removes_nothing_the_push_tool_left() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/cut").await;
    bench.commit(&wt.path, "work");
    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the push lands");
    bench.commit(&wt.path, "more");
    std::fs::rename(remote.as_str(), bench.path("moved.git")).expect("the remote cut");

    let released = worktrees.release(&wt).await;

    assert!(matches!(released, Released::Kept(RepoFault::Unreachable(_))), "{released:?}");
    assert!(wt.path.join("more").exists());
}

// Step 1 follow-up, after P6's runner names its repositories and admits only an allowlisted
// config (fd67d6cf7): T13 pushes and squashes the branch D15 recorded for the worktree, whatever
// branch, `commondir` or hooks the agent leaves there; a key off the list refuses T13's call by
// name until the agent removes it, and the tracking an agent's own `push -u` writes does not.

impl Bench {
    fn admin(&self, wt: &Path) -> PathBuf {
        PathBuf::from(self.git(wt, &["rev-parse", "--absolute-git-dir"]))
    }

    fn clone_of(&self, wt: &Path) -> PathBuf {
        let common = PathBuf::from(self.git(wt, &["rev-parse", "--git-common-dir"]));
        if common.is_absolute() { common } else { wt.join(common) }
    }
}

#[tokio::test]
async fn on_git_a_push_sends_the_recorded_branch_whatever_branch_the_agent_switched_to() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/recorded").await;
    let work = bench.commit(&wt.path, "work");
    bench.git(&wt.path, &["switch", "-c", "side"]);
    bench.commit(&wt.path, "aside");

    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the push lands");

    assert_eq!(bench.tip(&remote, "refs/heads/feat/recorded"), work);
    assert!(bench.fails(Path::new(remote.as_str()), &["rev-parse", "--verify", "refs/heads/side"]), "the side branch was sent");
}

#[tokio::test]
async fn on_git_a_squash_rewrites_the_recorded_branch_whatever_branch_the_agent_switched_to() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/recorded").await;
    let base = bench.git(&wt.path, &["rev-parse", "HEAD"]);
    bench.commit(&wt.path, "one");
    bench.commit(&wt.path, "two");
    let tree = bench.git(&wt.path, &["rev-parse", "feat/recorded^{tree}"]);
    bench.git(&wt.path, &["switch", "-c", "side"]);
    let aside = bench.commit(&wt.path, "aside");

    let squashed = git.squash(&wt.path, &branch("main"), "one and two").await.expect("the squash");

    assert_eq!(bench.git(&wt.path, &["rev-parse", "refs/heads/feat/recorded"]), squashed.to_string());
    assert_eq!(bench.git(&wt.path, &["rev-parse", &format!("{squashed}^{{tree}}")]), tree);
    assert_eq!(bench.git(&wt.path, &["rev-parse", &format!("{squashed}^")]), base);
    assert_eq!(bench.git(&wt.path, &["rev-parse", "refs/heads/side"]), aside);
}

#[tokio::test]
async fn on_git_a_commondir_the_agent_rewrites_never_chooses_what_a_push_sends() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/common").await;
    let work = bench.commit(&wt.path, "work");
    let admin = bench.admin(&wt.path);
    let elsewhere = bench.path("elsewhere");
    std::fs::create_dir_all(&elsewhere).expect("a folder");
    bench.git(&elsewhere, &["init", "--initial-branch=feat/common"]);
    bench.commit(&elsewhere, "theirs");
    std::fs::write(admin.join("commondir"), format!("{}\n", elsewhere.join(".git").display())).expect("commondir rewritten");

    let pushed = git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await;

    assert_eq!(pushed, Ok(()));
    assert_eq!(bench.tip(&remote, "refs/heads/feat/common"), work);
}

#[tokio::test]
async fn on_git_hooks_planted_in_the_clone_never_run_and_the_push_and_squash_still_land() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/hooks").await;
    bench.commit(&wt.path, "one");
    let first = bench.commit(&wt.path, "two");
    let marked = bench.path("marks");
    let planted = bench.hooks(&marked);
    let hooks = bench.clone_of(&wt.path).join("hooks");
    std::fs::create_dir_all(&hooks).expect("the clone's hooks folder");
    for hook in std::fs::read_dir(&planted).expect("the planted hooks") {
        let hook = hook.expect("a hook");
        std::fs::copy(hook.path(), hooks.join(hook.file_name())).expect("a hook planted in the clone");
    }

    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the push lands");
    let squashed = git.squash(&wt.path, &branch("main"), "one and two").await.expect("the squash");
    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: lease(&first) }).await.expect("the squash lands under its lease");

    assert_eq!(marks(&marked), Vec::<String>::new());
    assert_eq!(bench.tip(&remote, "refs/heads/feat/hooks"), squashed.to_string());
}

#[tokio::test]
async fn on_git_an_identity_the_agent_writes_never_stops_the_push() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/identity").await;
    let work = bench.commit(&wt.path, "work");
    bench.git(&wt.path, &["config", "user.email", "agent@example.com"]);

    let pushed = git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await;

    assert_eq!(pushed, Ok(()));
    assert_eq!(bench.tip(&remote, "refs/heads/feat/identity"), work);
}

#[tokio::test]
async fn on_git_branch_tracking_the_agent_sets_never_stops_a_push_or_a_squash() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/track").await;
    bench.commit(&wt.path, "one");
    let first = bench.commit(&wt.path, "two");
    bench.git(&wt.path, &["config", "branch.feat/track.remote", "origin"]);
    bench.git(&wt.path, &["config", "branch.feat/track.merge", "refs/heads/feat/track"]);

    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the push lands");
    let squashed = git.squash(&wt.path, &branch("main"), "one and two").await.expect("the squash");
    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: lease(&first) }).await.expect("the squash lands");

    assert_eq!(bench.tip(&remote, "refs/heads/feat/track"), squashed.to_string());
    assert_eq!(worktrees.release(&wt).await, Released::Removed);
}

// Step 1, fourth pass, after the cards say P6 ignores every clone config key off its allowlist and
// hands git only the entries it checked (86ec49d68): what an agent writes to its clone's config
// never signs, monitors or names T13's squash and never turns the fetch `release` reads after T13's
// push; a `commondir` planted in the clone is refused by name, for push and squash alike, and
// nothing reaches the remote. A `config.worktree` planted in the folder git keeps for a worktree
// is never read (the runner runs in the clone), so T13's push and squash land and nothing it names
// runs; a filter driver the agent writes never runs when `release` removes the worktree.

impl Bench {
    fn program(&self, name: &str, marks: &Path, exit: u8) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        std::fs::create_dir_all(marks).expect("a marks folder");
        let script = self.path(name);
        std::fs::write(&script, format!("#!/bin/sh\ntouch '{}/{name}'\nexit {exit}\n", marks.display())).expect("a program");
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).expect("an executable program");
        script
    }

    fn signed(&self, at: &Path, commit: &str) -> (String, String) {
        let both = self.git(at, &["log", "-1", "--format=%an <%ae>%n%cn <%ce>", commit]);
        let (author, committer) = both.split_once('\n').expect("two lines");
        (author.to_owned(), committer.to_owned())
    }
}

#[tokio::test]
async fn on_git_an_identity_the_agent_writes_never_names_the_squash() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/who").await;
    bench.commit(&wt.path, "one");
    std::fs::write(wt.path.join("two"), "two").expect("a file");
    bench.git(&wt.path, &["add", "."]);
    bench.git(&wt.path, &["commit", "--author=Head Author <head@example.com>", "-m", "two"]);
    bench.git(&wt.path, &["config", "user.name", "Planted"]);
    bench.git(&wt.path, &["config", "user.email", "planted@example.com"]);

    let squashed = git.squash(&wt.path, &branch("main"), "one and two").await.expect("the squash");

    let (author, committer) = bench.signed(&wt.path, &squashed.to_string());
    assert_eq!(author, "Head Author <head@example.com>");
    assert_eq!(committer, "Head Author <head@example.com>");
}

#[tokio::test]
async fn on_git_signing_and_an_fsmonitor_the_agent_writes_never_run_on_a_push_or_a_squash() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/sign").await;
    bench.commit(&wt.path, "one");
    let first = bench.commit(&wt.path, "two");
    let marked = bench.path("marks");
    let gpg = bench.program("gpg", &marked, 1);
    let monitor = bench.program("fsmonitor", &marked, 0);
    bench.git(&wt.path, &["config", "commit.gpgSign", "true"]);
    bench.git(&wt.path, &["config", "gpg.program", gpg.to_str().expect("utf-8")]);
    bench.git(&wt.path, &["config", "core.fsmonitor", monitor.to_str().expect("utf-8")]);

    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the push lands");
    let squashed = git.squash(&wt.path, &branch("main"), "one and two").await.expect("the squash");
    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: lease(&first) }).await.expect("the squash lands under its lease");

    assert_eq!(marks(&marked), Vec::<String>::new());
    assert_eq!(bench.tip(&remote, "refs/heads/feat/sign"), squashed.to_string());
}

#[tokio::test]
async fn on_git_a_url_rewrite_the_agent_writes_never_turns_the_fetch_release_reads() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/fetch").await;
    let work = bench.commit(&wt.path, "work");
    let decoy = bench.bare("decoy.git");
    let key = format!("url.{}.insteadOf", decoy.display());
    bench.git(&wt.path, &["config", &key, remote.as_str()]);

    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the push lands");
    let released = worktrees.release(&wt).await;

    assert_eq!(bench.tip(&remote, "refs/heads/feat/fetch"), work);
    assert_eq!(released, Released::Removed);
}

#[tokio::test]
async fn on_git_a_config_worktree_beside_the_worktree_is_never_read_and_the_push_and_squash_land() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/planted").await;
    bench.commit(&wt.path, "one");
    let first = bench.commit(&wt.path, "two");
    let marked = bench.path("marks");
    let hooks = bench.hooks(&marked);
    bench.git(&wt.path, &["config", "extensions.worktreeConfig", "true"]);
    let planted = format!("[core]\n\thooksPath = {}\n", hooks.display());
    std::fs::write(bench.admin(&wt.path).join("config.worktree"), planted).expect("config.worktree planted");

    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the push lands");
    let squashed = git.squash(&wt.path, &branch("main"), "one and two").await.expect("the squash");
    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: lease(&first) }).await.expect("the squash lands under its lease");

    assert_eq!(marks(&marked), Vec::<String>::new());
    assert_eq!(bench.tip(&remote, "refs/heads/feat/planted"), squashed.to_string());
    assert_eq!(bench.git(&wt.path, &["config", "--get", "core.hooksPath"]), hooks.display().to_string(), "the planted file was live for the agent's own git");
}

#[tokio::test]
async fn on_git_a_commondir_planted_in_the_clone_refuses_push_and_squash_by_name() {
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/common").await;
    bench.commit(&wt.path, "work");
    let elsewhere = bench.path("elsewhere");
    std::fs::create_dir_all(&elsewhere).expect("a folder");
    bench.git(&elsewhere, &["init", "--initial-branch=feat/common"]);
    bench.commit(&elsewhere, "theirs");
    let planted = format!("{}\n", elsewhere.join(".git").display());
    std::fs::write(bench.clone_of(&wt.path).join("commondir"), planted).expect("commondir planted");

    let pushed = git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await;
    let squashed = git.squash(&wt.path, &branch("main"), "squashed").await;

    assert!(matches!(&pushed, Err(RepoFault::Refused(why)) if why.contains("commondir")), "{pushed:?}");
    assert!(matches!(&squashed, Err(RepoFault::Refused(why)) if why.contains("commondir")), "{squashed:?}");
    assert!(bench.fails(Path::new(remote.as_str()), &["rev-parse", "--verify", "refs/heads/feat/common"]), "the push landed");
}

/// Gives `file` a modified time of its own, so git must read it again to know it is unchanged.
fn touched(file: &Path, seconds: u64) {
    let at = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(seconds);
    std::fs::File::options().write(true).open(file).expect("the file").set_modified(at).expect("a modified time");
}

#[tokio::test]
async fn on_git_a_filter_the_agent_writes_never_runs_when_release_removes_the_worktree() {
    use std::os::unix::fs::PermissionsExt;
    let bench = Bench::new();
    let remote = bench.remote();
    let (git, worktrees) = bench.worktrees();
    let wt = checkout(&worktrees, "builder-1", &remote, "feat/filter").await;
    std::fs::write(wt.path.join(".gitattributes"), "* filter=mark\n").expect("an attributes file");
    bench.commit(&wt.path, "work");
    git.push(&wt.path, &Push { to: wt.branch.refname(), lease: None }).await.expect("the push lands");
    let marked = bench.path("marks");
    std::fs::create_dir_all(&marked).expect("a marks folder");
    let clean = bench.path("clean");
    std::fs::write(&clean, format!("#!/bin/sh\ntouch '{}/clean'\ncat\n", marked.display())).expect("a filter");
    std::fs::set_permissions(&clean, std::fs::Permissions::from_mode(0o755)).expect("an executable filter");
    bench.git(&wt.path, &["config", "filter.mark.clean", clean.to_str().expect("utf-8")]);
    touched(&wt.path.join("work"), 1_000_000_000);
    bench.git(&wt.path, &["status", "--porcelain"]);
    assert_eq!(marks(&marked), vec!["clean".to_owned()], "the filter was not live for the agent's own git");
    std::fs::remove_file(marked.join("clean")).expect("the mark cleared");
    touched(&wt.path.join("work"), 1_000_000_100);

    let released = worktrees.release(&wt).await;

    assert_eq!(released, Released::Removed);
    assert_eq!(marks(&marked), Vec::<String>::new());
}
