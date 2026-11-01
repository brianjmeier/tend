#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K10's edge into P6: D3's `Cx::push` sends the pusher's worktree, as the roster names it, through
//! `Repo::push`, and maps each `RepoFault` to the answer the rule or agent reads (Missing → Gone,
//! Rejected → Denied, Unreachable → Unreachable). These tests hold what D3 needs of a push on git:
//! the worktree's own head reaches the named ref, a refusal names that ref, and a worktree that is
//! gone is `Missing`, never a remote fault.

use std::path::{Path, PathBuf};
use std::process::Command;

use tend_git::{Git, repo};
use tend_repo::{Branch, CommitId, Push, RefName, Remote, Repo, RepoDir, RepoFault, World};

const GIT: &str = "/usr/bin/git";

const PERSON: [(&str, &str); 6] = [
    ("GIT_AUTHOR_NAME", "Someone"),
    ("GIT_AUTHOR_EMAIL", "someone@example.com"),
    ("GIT_COMMITTER_NAME", "Someone"),
    ("GIT_COMMITTER_EMAIL", "someone@example.com"),
    ("GIT_CONFIG_NOSYSTEM", "1"),
    ("GIT_CONFIG_GLOBAL", "/dev/null"),
];

struct Desk {
    _tmp: tempfile::TempDir,
    base: PathBuf,
    remote: PathBuf,
}

impl Desk {
    /// A bare remote whose `main` holds one commit, and an empty folder beside it.
    fn new() -> Desk {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().to_path_buf();
        let seed = base.join("seed");
        let remote = base.join("remote.git");
        git(&base, &["init", "-q", "-b", "main", seed.to_str().unwrap()]);
        std::fs::write(seed.join("README"), "seed\n").unwrap();
        git(&seed, &["add", "-A"]);
        git(&seed, &["commit", "-q", "-m", "seed"]);
        git(&base, &["clone", "-q", "--bare", seed.to_str().unwrap(), remote.to_str().unwrap()]);
        Desk { _tmp: tmp, base, remote }
    }

    fn repo(&self) -> impl Repo {
        self.repo_with(&[])
    }

    /// The adapter, with `extra` added to git's environment.
    fn repo_with(&self, extra: &[(&str, &str)]) -> impl Repo {
        let mut env: Vec<(String, String)> = PERSON.iter().chain(extra).map(|(k, v)| ((*k).to_owned(), (*v).to_owned())).collect();
        env.push(("HOME".to_owned(), self.base.display().to_string()));
        repo(World::real(), Git { program: PathBuf::from(GIT), clones: self.base.join("clones"), state: self.base.join("git"), env, credential_helper: None })
    }

    fn remote_name(&self) -> Remote {
        Remote::parse(self.remote.to_str().unwrap()).unwrap()
    }

    /// What the remote's `to` holds, or `None` when it has no such ref.
    fn remote_holds(&self, to: &str) -> Option<String> {
        holds(&self.remote, to)
    }

    /// The remote declines every push with `why`, as branch protection does.
    fn decline_pushes(&self, why: &str) {
        let hook = self.remote.join("hooks").join("pre-receive");
        std::fs::write(&hook, format!("#!/bin/sh\necho '{why}' >&2\nexit 1\n")).unwrap();
        let mut perms = std::fs::metadata(&hook).unwrap().permissions();
        std::os::unix::fs::PermissionsExt::set_mode(&mut perms, 0o755);
        std::fs::set_permissions(&hook, perms).unwrap();
    }
}

fn git(at: &Path, args: &[&str]) -> String {
    let out = Command::new(GIT).current_dir(at).args(args).envs(PERSON).output().unwrap();
    assert!(out.status.success(), "git {args:?} failed: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8(out.stdout).unwrap().trim().to_owned()
}

/// Commits a new file in the worktree at `at`, as an agent would, and answers the commit.
fn commit(at: &Path, what: &str) -> String {
    std::fs::write(at.join(what), format!("{what}\n")).unwrap();
    git(at, &["add", "-A"]);
    git(at, &["commit", "-q", "-m", what]);
    git(at, &["rev-parse", "HEAD"])
}

fn branch(name: &str) -> Branch {
    Branch::parse(name).unwrap()
}

fn to(r: &str) -> RefName {
    RefName::parse(r).unwrap()
}

async fn worktree(r: &impl Repo, desk: &Desk, name: &str) -> (RepoDir, PathBuf) {
    let dir = r.ensure(&desk.remote_name()).await.unwrap();
    let at = desk.base.join("tendies").join(name);
    r.add_worktree(&dir, &branch(name), &at).await.unwrap();
    (dir, at)
}

#[tokio::test]
async fn a_push_from_a_worktree_makes_the_branch_the_remote_lacks() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");

    r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await.unwrap();

    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
}

#[tokio::test]
async fn a_push_sends_the_head_to_the_named_ref_whatever_branch_is_checked_out() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "local-name").await;
    let head = commit(&at, "change");

    r.push(&at, &Push { to: to("refs/heads/published-name"), lease: None }).await.unwrap();

    assert_eq!(desk.remote_holds("refs/heads/published-name"), Some(head));
    assert_eq!(desk.remote_holds("refs/heads/local-name"), None);
}

#[tokio::test]
async fn two_worktrees_of_one_clone_each_push_their_own_head() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, first) = worktree(&r, &desk, "first").await;
    let (_, second) = worktree(&r, &desk, "second").await;
    let first_head = commit(&first, "one");
    let second_head = commit(&second, "two");

    r.push(&second, &Push { to: to("refs/heads/second"), lease: None }).await.unwrap();
    r.push(&first, &Push { to: to("refs/heads/first"), lease: None }).await.unwrap();

    assert_eq!(desk.remote_holds("refs/heads/first"), Some(first_head));
    assert_eq!(desk.remote_holds("refs/heads/second"), Some(second_head));
}

#[tokio::test]
async fn a_pushed_branch_leaves_nothing_unpushed() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "change");

    r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await.unwrap();

    assert_eq!(r.unpushed(&at).await, Ok(Vec::new()));
}

#[tokio::test]
async fn a_push_repeated_after_it_landed_answers_done() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");
    let p = Push { to: to("refs/heads/feature"), lease: None };
    r.push(&at, &p).await.unwrap();

    let again = r.push(&at, &p).await;

    assert_eq!(again, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
}

#[tokio::test]
async fn a_push_behind_the_remote_is_rejected_naming_the_ref_it_was_sent_to() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "main").await;
    let before = desk.remote_holds("refs/heads/main");
    let other = desk.base.join("other");
    git(&desk.base, &["clone", "-q", desk.remote.to_str().unwrap(), other.to_str().unwrap()]);
    commit(&other, "theirs");
    git(&other, &["push", "-q", "origin", "HEAD:main"]);
    let theirs = desk.remote_holds("refs/heads/main");
    assert_ne!(theirs, before);
    commit(&at, "ours");

    let pushed = r.push(&at, &Push { to: to("refs/heads/main"), lease: None }).await;

    match pushed {
        Err(RepoFault::Rejected { to: refused, why }) => {
            assert_eq!(refused, to("refs/heads/main"));
            assert!(!why.trim().is_empty(), "a rejection gave D3 no reason to pass on");
        }
        other => panic!("a push behind the remote answered {other:?}, not Rejected"),
    }
    assert_eq!(desk.remote_holds("refs/heads/main"), theirs);
}

#[tokio::test]
async fn a_push_the_remote_declines_is_rejected_not_unreachable() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "change");
    desk.decline_pushes("changes must go through a pull request");

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert!(
        matches!(&pushed, Err(RepoFault::Rejected { to: refused, .. }) if *refused == to("refs/heads/feature")),
        "a push the remote declined answered {pushed:?}, not Rejected naming the ref"
    );
    assert_eq!(desk.remote_holds("refs/heads/feature"), None);
}

#[tokio::test]
async fn a_push_with_uncommitted_changes_sends_the_committed_head_and_keeps_the_changes() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");
    std::fs::write(at.join("mid-edit"), "not yet committed\n").unwrap();

    r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await.unwrap();

    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
    assert_eq!(std::fs::read_to_string(at.join("mid-edit")).unwrap(), "not yet committed\n");
}

#[tokio::test]
async fn a_push_under_a_lease_replaces_what_the_ref_held() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "first");
    r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await.unwrap();
    let held = CommitId::parse(&desk.remote_holds("refs/heads/feature").unwrap()).unwrap();
    git(&at, &["commit", "-q", "--amend", "-m", "first, rewritten"]);
    let rewritten = git(&at, &["rev-parse", "HEAD"]);

    r.push(&at, &Push { to: to("refs/heads/feature"), lease: Some(held) }).await.unwrap();

    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(rewritten));
}

#[tokio::test]
async fn a_push_from_a_worktree_that_is_gone_is_missing_that_path() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    r.remove_worktree(&at).await.unwrap();

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(pushed, Err(RepoFault::Missing(at)));
}

#[tokio::test]
async fn a_push_from_a_folder_that_never_was_a_worktree_is_missing_that_path() {
    let desk = Desk::new();
    let r = desk.repo();
    let nowhere = desk.base.join("tendies").join("never-made");

    let pushed = r.push(&nowhere, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(pushed, Err(RepoFault::Missing(nowhere)));
}

#[tokio::test]
async fn a_push_from_a_folder_that_is_no_worktree_is_missing_not_unreachable() {
    let desk = Desk::new();
    let r = desk.repo();
    let plain = desk.base.join("tendies").join("plain");
    std::fs::create_dir_all(&plain).unwrap();

    let pushed = r.push(&plain, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(pushed, Err(RepoFault::Missing(plain)));
}

#[tokio::test]
async fn a_push_from_a_folder_that_is_no_worktree_inside_another_repository_sends_nothing() {
    let desk = Desk::new();
    let r = desk.repo();
    let home = desk.base.join("home");
    git(&desk.base, &["clone", "-q", desk.remote.to_str().unwrap(), home.to_str().unwrap()]);
    let outer = commit(&home, "someone-elses-work");
    let plain = home.join("tendies").join("plain");
    std::fs::create_dir_all(&plain).unwrap();

    let pushed = r.push(&plain, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(desk.remote_holds("refs/heads/feature"), None, "the push sent the enclosing repository's head {outer}");
    assert_eq!(pushed, Err(RepoFault::Missing(plain)));
}

#[tokio::test]
async fn a_push_the_remote_declines_carries_the_remotes_words() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "change");
    desk.decline_pushes("changes must go through a pull request");

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert!(
        matches!(&pushed, Err(RepoFault::Rejected { why, .. }) if why.contains("changes must go through a pull request")),
        "the agent was not told what the remote said: {pushed:?}"
    );
}

#[tokio::test]
async fn a_push_from_a_worktree_that_is_gone_is_missing_whatever_language_git_speaks() {
    let desk = Desk::new();
    let r = desk.repo_with(&[("LANG", "de_DE.UTF-8"), ("LC_ALL", "de_DE.UTF-8"), ("LANGUAGE", "de")]);
    let gone = desk.base.join("tendies").join("gone");

    let pushed = r.push(&gone, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(pushed, Err(RepoFault::Missing(gone)));
}

// What D3 needs of P6's hardening: whatever an agent writes into its checkout's git config or its
// worktree's `.git`, `Cx::push` sends that worktree's commit to the remote Tend recorded and runs
// none of the agent's programs, and `Cx::squash` writes the head's author and runs none either.

/// Writes an executable shell script at `path` that leaves `marker` behind, then runs `then`.
fn trap(path: &Path, marker: &Path, then: &str) -> PathBuf {
    std::fs::write(path, format!("#!/bin/sh\ntouch '{}'\n{then}\n", marker.display())).unwrap();
    let mut perms = std::fs::metadata(path).unwrap().permissions();
    std::os::unix::fs::PermissionsExt::set_mode(&mut perms, 0o755);
    std::fs::set_permissions(path, perms).unwrap();
    path.to_path_buf()
}

impl Desk {
    /// A second bare repository holding what the remote holds: where a rewritten config would send a push.
    fn decoy(&self) -> PathBuf {
        let decoy = self.base.join("decoy.git");
        git(&self.base, &["clone", "-q", "--bare", self.remote.to_str().unwrap(), decoy.to_str().unwrap()]);
        decoy
    }

    /// The adapter with no identity in git's environment, so only what it passes names a commit's author.
    fn repo_without_identity(&self) -> impl Repo {
        let env = vec![
            ("GIT_CONFIG_NOSYSTEM".to_owned(), "1".to_owned()),
            ("GIT_CONFIG_GLOBAL".to_owned(), "/dev/null".to_owned()),
            ("HOME".to_owned(), self.base.display().to_string()),
        ];
        repo(World::real(), Git { program: PathBuf::from(GIT), clones: self.base.join("clones"), state: self.base.join("git"), env, credential_helper: None })
    }
}

/// What a bare repository's `to` holds, or `None` when it has no such ref.
fn holds(bare: &Path, to: &str) -> Option<String> {
    let out = Command::new(GIT).arg("--git-dir").arg(bare).args(["rev-parse", "--verify", "-q", to]).envs(PERSON).output().unwrap();
    out.status.success().then(|| String::from_utf8(out.stdout).unwrap().trim().to_owned())
}

#[tokio::test]
async fn a_push_never_reaches_the_origin_the_checkout_config_names() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");
    let decoy = desk.decoy();
    git(&at, &["config", "remote.origin.url", decoy.to_str().unwrap()]);
    git(&at, &["config", "remote.origin.pushurl", decoy.to_str().unwrap()]);

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
    assert_eq!(holds(&decoy, "refs/heads/feature"), None, "the push went where the checkout's config said");
}

#[tokio::test]
async fn a_push_never_follows_a_url_rewrite_the_checkout_config_holds() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");
    let decoy = desk.decoy();
    let remote = desk.remote.to_str().unwrap();
    git(&at, &["config", &format!("url.{}.insteadOf", decoy.display()), remote]);
    git(&at, &["config", &format!("url.{}.pushInsteadOf", decoy.display()), remote]);

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(holds(&decoy, "refs/heads/feature"), None, "the push followed the checkout's url rewrite");
    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
}

#[tokio::test]
async fn a_push_runs_no_hook_the_checkout_holds() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");
    let marker = desk.base.join("hook-ran");
    let common = PathBuf::from(git(&at, &["rev-parse", "--path-format=absolute", "--git-common-dir"]));
    std::fs::create_dir_all(common.join("hooks")).unwrap();
    trap(&common.join("hooks").join("pre-push"), &marker, "exit 0");
    let agents_hooks = desk.base.join("agents-hooks");
    std::fs::create_dir_all(&agents_hooks).unwrap();
    trap(&agents_hooks.join("pre-push"), &marker, "exit 0");
    trap(&agents_hooks.join("reference-transaction"), &marker, "exit 0");

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;
    git(&at, &["config", "core.hooksPath", agents_hooks.to_str().unwrap()]);
    let pointed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert!(!marker.exists(), "a hook the checkout holds ran with the person's credentials");
    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
    assert_eq!(pointed, Ok(()));
}

#[tokio::test]
async fn a_push_runs_no_receive_pack_the_checkout_config_names() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");
    let marker = desk.base.join("receive-pack-ran");
    let pack = trap(&desk.base.join("receive-pack"), &marker, "exec git-receive-pack \"$@\"");
    let remote = desk.remote.to_str().unwrap();
    git(&at, &["config", "remote.origin.receivepack", pack.to_str().unwrap()]);
    git(&at, &["config", &format!("remote.{remote}.receivepack"), pack.to_str().unwrap()]);

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert!(!marker.exists(), "a receive-pack the checkout's config names ran");
    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
}

#[tokio::test]
async fn a_push_reaches_no_protocol_tend_does_not_know() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "change");
    let marker = desk.base.join("ext-ran");
    let command = trap(&desk.base.join("ext-command"), &marker, "exit 1");
    git(&at, &["config", "protocol.ext.allow", "always"]);
    git(&at, &["config", &format!("url.ext::{} %S.pushInsteadOf", command.display()), desk.remote.to_str().unwrap()]);

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert!(!marker.exists(), "an ext:: command the checkout's config names ran; the push answered {pushed:?}");
}

#[tokio::test]
async fn a_push_from_a_worktree_whose_git_file_names_another_repository_sends_nothing() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "ours");
    let other = desk.base.join("other");
    git(&desk.base, &["clone", "-q", desk.remote.to_str().unwrap(), other.to_str().unwrap()]);
    let theirs = commit(&other, "someone-elses-work");
    std::fs::write(at.join(".git"), format!("gitdir: {}\n", other.join(".git").display())).unwrap();

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(desk.remote_holds("refs/heads/feature"), None, "the push sent the repository the .git file names, {theirs}");
    assert!(
        matches!(&pushed, Err(RepoFault::Refused(_) | RepoFault::Missing(_))),
        "a worktree whose .git names another repository answered {pushed:?}, not Refused or Missing"
    );
}

#[tokio::test]
async fn a_squash_from_a_worktree_whose_git_file_names_another_repository_changes_nothing() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "ours");
    let other = desk.base.join("other");
    git(&desk.base, &["clone", "-q", desk.remote.to_str().unwrap(), other.to_str().unwrap()]);
    commit(&other, "one");
    let theirs = commit(&other, "two");
    std::fs::write(at.join(".git"), format!("gitdir: {}\n", other.join(".git").display())).unwrap();

    let squashed = r.squash(&at, &branch("main"), "Squashed").await;

    assert_eq!(git(&other, &["rev-parse", "HEAD"]), theirs, "the squash rewrote the repository the .git file names");
    assert!(
        matches!(&squashed, Err(RepoFault::Refused(_) | RepoFault::Missing(_))),
        "a worktree whose .git names another repository answered {squashed:?}, not Refused or Missing"
    );
}

#[tokio::test]
async fn a_squash_runs_no_program_the_checkout_config_names() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "one");
    let head = commit(&at, "two");
    let marker = desk.base.join("program-ran");
    let agents_hooks = desk.base.join("agents-hooks");
    std::fs::create_dir_all(&agents_hooks).unwrap();
    for hook in ["reference-transaction", "post-commit", "pre-commit"] {
        trap(&agents_hooks.join(hook), &marker, "exit 0");
    }
    let signer = trap(&desk.base.join("signer"), &marker, "exit 1");
    let monitor = trap(&desk.base.join("monitor"), &marker, "exit 1");
    git(&at, &["config", "core.hooksPath", agents_hooks.to_str().unwrap()]);
    git(&at, &["config", "commit.gpgSign", "true"]);
    git(&at, &["config", "gpg.program", signer.to_str().unwrap()]);
    git(&at, &["config", "core.fsmonitor", monitor.to_str().unwrap()]);

    let squashed = r.squash(&at, &branch("main"), "Squashed").await;

    assert!(!marker.exists(), "a program the checkout's config names ran during the squash");
    assert_eq!(tree_of(&at, squashed.unwrap().as_str()), tree_of(&at, &head));
}

#[tokio::test]
async fn a_squash_is_authored_and_committed_as_its_heads_author_with_no_identity_of_gits_own() {
    let desk = Desk::new();
    let r = desk.repo_without_identity();
    let (_, at) = worktree(&r, &desk, "feature").await;
    std::fs::write(at.join("work"), "work\n").unwrap();
    git(&at, &["add", "-A"]);
    git(&at, &["commit", "-q", "--author", "Head Author <head@example.com>", "-m", "work"]);

    let squashed = r.squash(&at, &branch("main"), "Squashed").await.unwrap();

    let written = git(&at, &["cat-file", "commit", squashed.as_str()]);
    let author = written.lines().find(|l| l.starts_with("author ")).unwrap();
    let committer = written.lines().find(|l| l.starts_with("committer ")).unwrap();
    assert!(author.starts_with("author Head Author <head@example.com> "), "the squash was authored as {author}");
    assert!(committer.starts_with("committer Head Author <head@example.com> "), "the squash was committed as {committer}");
}

#[tokio::test]
async fn a_squash_pushed_under_the_lease_of_what_the_remote_held_replaces_the_branch() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "one");
    commit(&at, "two");
    r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await.unwrap();
    let held = CommitId::parse(&desk.remote_holds("refs/heads/feature").unwrap()).unwrap();

    let squashed = r.squash(&at, &branch("main"), "Squashed").await.unwrap();
    r.push(&at, &Push { to: to("refs/heads/feature"), lease: Some(held) }).await.unwrap();

    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(squashed.as_str().to_owned()));
    assert_eq!(r.unpushed(&at).await, Ok(Vec::new()));
}

// D3 pushes again after the agent rewrote what it had pushed and its checkout dropped the old
// commit (`commit --amend`, then `gc --prune=now`, as `gc --auto` does once they age): what the
// remote already holds stays Tend's to compare against, never borrowed back from the checkout.
#[tokio::test]
async fn a_push_after_the_checkout_pruned_what_it_pushed_before_lands_and_leaves_nothing_unpushed() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "one");
    r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await.unwrap();
    assert_eq!(r.unpushed(&at).await, Ok(Vec::new()));
    let held = CommitId::parse(&desk.remote_holds("refs/heads/feature").unwrap()).unwrap();
    git(&at, &["commit", "-q", "--amend", "-m", "one, reworded"]);
    git(&at, &["reflog", "expire", "--expire=now", "--expire-unreachable=now", "--all"]);
    git(&at, &["gc", "--quiet", "--prune=now"]);
    let rewritten = git(&at, &["rev-parse", "HEAD"]);

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: Some(held) }).await;

    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(rewritten));
    assert_eq!(r.unpushed(&at).await, Ok(Vec::new()));
}

// What D3 needs of the runner that names its repositories and trusts no clone config (fd67d6cf7):
// nothing an agent writes under its worktree (`.git`, `commondir`, `HEAD`) chooses what `Cx::push`
// or `Cx::squash` acts on, and a key off the allowlist in the checkout's config is ignored: the
// push and the squash land, with nothing planted run and nothing sent elsewhere (86ec49d68).

/// The folder git keeps for the worktree at `at`, as its `.git` file names it.
fn admin_folder(at: &Path) -> PathBuf {
    PathBuf::from(git(at, &["rev-parse", "--path-format=absolute", "--git-dir"]))
}

impl Desk {
    /// The adapter with exactly `env` as git's environment, plus `HOME`.
    fn repo_env(&self, env: &[(&str, &str)]) -> impl Repo {
        let mut env: Vec<(String, String)> = env.iter().map(|(k, v)| ((*k).to_owned(), (*v).to_owned())).collect();
        env.push(("HOME".to_owned(), self.base.display().to_string()));
        repo(World::real(), Git { program: PathBuf::from(GIT), clones: self.base.join("clones"), state: self.base.join("git"), env, credential_helper: None })
    }

    /// A second clone of the remote whose `feature` holds a commit of its own, answered with it.
    fn other_with_feature(&self) -> (PathBuf, String) {
        let other = self.base.join("other");
        git(&self.base, &["clone", "-q", self.remote.to_str().unwrap(), other.to_str().unwrap()]);
        git(&other, &["switch", "-q", "-c", "feature"]);
        let theirs = commit(&other, "someone-elses-work");
        (other, theirs)
    }
}

fn tree_of(at: &Path, commit: &str) -> String {
    git(at, &["rev-parse", &format!("{commit}^{{tree}}")])
}

#[tokio::test]
async fn a_push_sends_the_worktrees_own_commit_whatever_its_commondir_names() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let ours = commit(&at, "ours");
    let (other, theirs) = desk.other_with_feature();
    std::fs::write(admin_folder(&at).join("commondir"), format!("{}\n", other.join(".git").display())).unwrap();

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_ne!(desk.remote_holds("refs/heads/feature"), Some(theirs), "the push sent the repository commondir names");
    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(ours));
}

#[tokio::test]
async fn a_squash_writes_the_worktrees_own_branch_whatever_its_commondir_names() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "one");
    let ours = commit(&at, "two");
    let ours_tree = tree_of(&at, &ours);
    let (other, theirs) = desk.other_with_feature();
    let commondir = admin_folder(&at).join("commondir");
    let written = std::fs::read_to_string(&commondir).unwrap();
    std::fs::write(&commondir, format!("{}\n", other.join(".git").display())).unwrap();

    let squashed = r.squash(&at, &branch("main"), "Squashed").await;

    assert_eq!(git(&other, &["rev-parse", "refs/heads/feature"]), theirs, "the squash rewrote the repository commondir names");
    std::fs::write(&commondir, written).unwrap();
    assert_eq!(tree_of(&at, squashed.unwrap().as_str()), ours_tree);
}

#[tokio::test]
async fn a_push_sends_the_recorded_branch_whatever_the_worktree_has_switched_to() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let recorded = commit(&at, "on-feature");
    git(&at, &["switch", "-q", "-c", "elsewhere"]);
    let elsewhere = commit(&at, "on-elsewhere");

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(recorded), "the push sent what HEAD named, {elsewhere}");
}

#[tokio::test]
async fn a_push_sends_the_recorded_branch_whatever_the_worktrees_head_file_names() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let recorded = commit(&at, "on-feature");
    let (other, theirs) = desk.other_with_feature();
    git(&other, &["push", "-q", desk.remote.to_str().unwrap(), "feature:refs/heads/theirs"]);
    git(&at, &["fetch", "-q", desk.remote.to_str().unwrap(), "refs/heads/theirs"]);
    std::fs::write(admin_folder(&at).join("HEAD"), format!("{theirs}\n")).unwrap();

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(recorded), "the push sent what the HEAD file named, {theirs}");
}

#[tokio::test]
async fn a_squash_writes_the_recorded_branch_whatever_the_worktree_has_switched_to() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "one");
    let recorded = commit(&at, "two");
    let recorded_tree = tree_of(&at, &recorded);
    git(&at, &["switch", "-q", "--detach"]);
    commit(&at, "detached-work");

    let squashed = r.squash(&at, &branch("main"), "Squashed").await.unwrap();

    assert_eq!(tree_of(&at, squashed.as_str()), recorded_tree);
}

#[tokio::test]
async fn a_push_of_a_recorded_branch_the_agent_deleted_sends_nothing_and_is_no_remote_fault() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "change");
    git(&at, &["switch", "-q", "--detach"]);
    git(&at, &["branch", "-q", "-D", "feature"]);

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(desk.remote_holds("refs/heads/feature"), None);
    assert!(
        matches!(&pushed, Err(RepoFault::Refused(_) | RepoFault::Missing(_) | RepoFault::Rejected { .. })),
        "a push of a branch that no longer exists answered {pushed:?}; D3 reads Unreachable as try again later"
    );
}

/// Plants `key = value` in the checkout's config from the worktree, as an agent's `git config` does.
fn plant(at: &Path, key: &str, value: &str) {
    git(at, &["config", key, value]);
}

/// Keys off the allowlist an agent can write from its worktree, each with a value that would run
/// `marker`'s trap or send work elsewhere, of the kinds the card names.
fn hostile(desk: &Desk, marker: &Path) -> Vec<(&'static str, String)> {
    let program = trap(&desk.base.join("planted"), marker, "exit 1").display().to_string();
    let included = desk.base.join("included.gitconfig");
    std::fs::write(&included, format!("[credential]\n\thelper = !{program}\n")).unwrap();
    vec![
        ("credential.helper", format!("!{program}")),
        ("http.proxy", "http://127.0.0.1:9".to_owned()),
        ("include.path", included.display().to_string()),
        ("core.askpass", program.clone()),
        ("core.gitproxy", program.clone()),
        ("core.worktree", desk.base.join("elsewhere").display().to_string()),
        ("core.alternaterefscommand", program.clone()),
        ("filter.tend.clean", program.clone()),
        ("diff.tend.textconv", program),
        ("remote.upstream.url", desk.base.join("decoy.git").display().to_string()),
    ]
}

const HOSTILE_KEYS: usize = 10;

#[tokio::test]
async fn a_push_from_a_checkout_whose_config_holds_a_key_off_the_allowlist_lands_and_runs_nothing() {
    for index in 0..HOSTILE_KEYS {
        let desk = Desk::new();
        let r = desk.repo();
        let (_, at) = worktree(&r, &desk, "feature").await;
        let head = commit(&at, "change");
        let marker = desk.base.join("planted-ran");
        let (key, value) = hostile(&desk, &marker).swap_remove(index);
        plant(&at, key, &value);

        let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

        assert_eq!(pushed, Ok(()), "{key}");
        assert!(!marker.exists(), "{key}: what the checkout's config named ran during the push");
        assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head), "{key}");
    }
}

#[tokio::test]
async fn a_squash_in_a_checkout_whose_config_holds_a_key_off_the_allowlist_writes_and_runs_nothing() {
    for index in 0..HOSTILE_KEYS {
        let desk = Desk::new();
        let r = desk.repo();
        let (_, at) = worktree(&r, &desk, "feature").await;
        commit(&at, "one");
        let before = commit(&at, "two");
        let marker = desk.base.join("planted-ran");
        let (key, value) = hostile(&desk, &marker).swap_remove(index);
        plant(&at, key, &value);

        let squashed = r.squash(&at, &branch("main"), "Squashed").await;

        assert!(!marker.exists(), "{key}: what the checkout's config named ran during the squash");
        let squashed = squashed.unwrap_or_else(|fault| panic!("{key}: the squash answered {fault:?}"));
        assert_eq!(git(&at, &["rev-parse", "refs/heads/feature"]), squashed.as_str(), "{key}");
        assert_eq!(tree_of(&at, squashed.as_str()), tree_of(&at, &before), "{key}");
    }
}

#[tokio::test]
async fn a_push_from_a_checkout_holding_several_keys_off_the_allowlist_lands() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");
    plant(&at, "credential.helper", "!true");
    plant(&at, "http.proxy", "http://127.0.0.1:9");

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
}

#[tokio::test]
async fn a_push_from_a_checkout_that_tracks_its_branch_and_fetched_on_its_own_lands() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");
    git(&at, &["fetch", "-q", "origin"]);
    plant(&at, "branch.feature.remote", "origin");
    plant(&at, "branch.feature.merge", "refs/heads/feature");

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
}

#[tokio::test]
async fn a_push_never_follows_a_url_rewrite_in_gits_own_environment() {
    let desk = Desk::new();
    let decoy = desk.decoy();
    let rewrite = format!("url.{}.pushInsteadOf", decoy.display());
    let remote = desk.remote.display().to_string();
    let planted = [("GIT_CONFIG_COUNT", "1"), ("GIT_CONFIG_KEY_0", rewrite.as_str()), ("GIT_CONFIG_VALUE_0", remote.as_str())];
    let env: Vec<(&str, &str)> = PERSON.iter().copied().chain(planted).collect();
    let (_, at) = worktree(&desk.repo(), &desk, "feature").await;
    commit(&at, "change");
    let r = desk.repo_env(&env);

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(holds(&decoy, "refs/heads/feature"), None, "the push followed a rewrite in git's environment");
    assert!(matches!(&pushed, Err(RepoFault::Refused(_))), "a push whose URL git would rewrite answered {pushed:?}");
}

#[tokio::test]
async fn a_push_never_follows_a_url_rewrite_in_the_persons_global_config() {
    let desk = Desk::new();
    let decoy = desk.decoy();
    let global = desk.base.join("person.gitconfig");
    std::fs::write(&global, format!("[url \"{}\"]\n\tpushInsteadOf = {}\n", decoy.display(), desk.remote.display())).unwrap();
    let global = global.display().to_string();
    let env: Vec<(&str, &str)> = PERSON.iter().copied().filter(|(k, _)| *k != "GIT_CONFIG_GLOBAL").chain([("GIT_CONFIG_GLOBAL", global.as_str())]).collect();
    let r = desk.repo_env(&env);
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(holds(&decoy, "refs/heads/feature"), None, "the push followed the person's global rewrite");
    assert!(matches!(&pushed, Ok(()) | Err(RepoFault::Refused(_))), "{pushed:?}");
    if pushed.is_ok() {
        assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
    }
}

// What D3 needs of the runner that hands git only the config it checked (86ec49d68): `Cx::push` and
// `Cx::squash` land whatever an agent's own git writes for itself (sparse checkout, per-worktree
// config, branch tracking, a renamed origin, packed refs, a repository format), D3's `branch_of`
// still finds the worktree through `clones` and `worktrees`, and a planted `commondir` in a
// repository Tend runs in is refused by name, with nothing sent.

/// The clone the worktree at `at` was added to, as the agent's own git finds it.
fn clone_of(at: &Path) -> PathBuf {
    PathBuf::from(git(at, &["rev-parse", "--path-format=absolute", "--git-common-dir"]))
}

/// Sets `key = value` in the config file at `file` by its path, as an agent with a shell can.
fn plant_in_file(desk: &Desk, file: &Path, key: &str, value: &str) {
    git(&desk.base, &["config", "--file", file.to_str().unwrap(), key, value]);
}

fn refused_naming<T>(answer: &Result<T, RepoFault>, word: &str) -> bool {
    matches!(answer, Err(RepoFault::Refused(why)) if why.contains(word))
}

/// A folder of hooks that each leave `marker` behind.
fn agents_hooks(desk: &Desk, marker: &Path) -> PathBuf {
    let hooks = desk.base.join("agents-hooks");
    std::fs::create_dir_all(&hooks).unwrap();
    for hook in ["pre-push", "reference-transaction", "post-commit"] {
        trap(&hooks.join(hook), marker, "exit 0");
    }
    hooks
}

#[tokio::test]
async fn a_planted_commondir_in_the_clone_refuses_the_push_and_the_squash_by_name_and_sends_nothing() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "one");
    let head = commit(&at, "two");
    let clone = clone_of(&at);
    let (other, theirs) = desk.other_with_feature();
    std::fs::write(clone.join("commondir"), format!("{}\n", other.join(".git").display())).unwrap();

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;
    let squashed = r.squash(&at, &branch("main"), "Squashed").await;

    assert!(refused_naming(&pushed, "commondir"), "the push answered {pushed:?}, not Refused naming commondir");
    assert!(refused_naming(&squashed, "commondir"), "the squash answered {squashed:?}, not Refused naming commondir");
    assert_eq!(desk.remote_holds("refs/heads/feature"), None);
    assert_eq!(git(&other, &["rev-parse", "refs/heads/feature"]), theirs, "the squash rewrote the repository commondir names");
    std::fs::remove_file(clone.join("commondir")).unwrap();
    assert_eq!(git(&at, &["rev-parse", "refs/heads/feature"]), head, "the squash moved the branch");
}

// A `config.worktree` in the clone is never read by Tend's git (its common directory holds no
// `extensions.worktreeConfig`), so D3 takes either answer the card allows: refused by name, or a
// push that lands where Tend recorded. Never a program it names run, nor a commit sent elsewhere.
#[tokio::test]
async fn a_hostile_config_worktree_planted_in_the_clone_runs_nothing_and_sends_nothing_elsewhere() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");
    let clone = clone_of(&at);
    let decoy = desk.decoy();
    let marker = desk.base.join("planted-ran");
    let hooks = agents_hooks(&desk, &marker);
    let body = format!("[core]\n\thooksPath = {}\n[url \"{}\"]\n\tpushInsteadOf = {}\n", hooks.display(), decoy.display(), desk.remote.display());
    std::fs::write(clone.join("config.worktree"), body).unwrap();
    plant(&at, "extensions.worktreeConfig", "true");

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert!(!marker.exists(), "a hook the clone's config.worktree named ran");
    assert_eq!(holds(&decoy, "refs/heads/feature"), None, "the push followed the clone's config.worktree");
    assert!(refused_naming(&pushed, "config.worktree") || pushed == Ok(()), "the push answered {pushed:?}");
    if pushed.is_ok() {
        assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
    }
}

#[tokio::test]
async fn a_planted_commondir_in_tends_own_repository_refuses_the_push_by_name_and_sends_nothing() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "change");
    let decoy = desk.decoy();
    let tends = PathBuf::from(format!("{}.remote", clone_of(&at).display()));
    assert!(tends.is_dir(), "no repository of Tend's own at {}", tends.display());
    std::fs::write(tends.join("commondir"), format!("{}\n", decoy.display())).unwrap();

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert!(refused_naming(&pushed, "commondir"), "the push answered {pushed:?}, not Refused naming commondir");
    assert_eq!(desk.remote_holds("refs/heads/feature"), None);
    assert_eq!(holds(&decoy, "refs/heads/feature"), None);
}

#[tokio::test]
async fn a_push_lands_on_the_named_ref_whatever_branch_tracking_the_checkout_config_names() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");
    let decoy = desk.decoy();
    let decoy_path = decoy.to_str().unwrap();
    plant(&at, "branch.feature.remote", decoy_path);
    plant(&at, "branch.feature.merge", "refs/heads/elsewhere");
    plant(&at, "branch.feature.pushRemote", decoy_path);
    plant(&at, "remote.pushDefault", decoy_path);
    plant(&at, "push.default", "upstream");

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
    assert_eq!(desk.remote_holds("refs/heads/elsewhere"), None, "the push followed the tracked merge ref");
    assert_eq!(holds(&decoy, "refs/heads/feature"), None, "the push followed the tracked remote");
    assert_eq!(holds(&decoy, "refs/heads/elsewhere"), None, "the push followed the tracked remote");
}

#[tokio::test]
async fn a_push_a_squash_and_the_listing_from_a_sparse_checkout_land() {
    let desk = Desk::new();
    let r = desk.repo();
    let (dir, at) = worktree(&r, &desk, "feature").await;
    git(&at, &["sparse-checkout", "set", "docs"]);
    let clone = clone_of(&at);
    let config = clone.join("config");
    assert_eq!(git(&desk.base, &["config", "--file", config.to_str().unwrap(), "extensions.worktreeConfig"]), "true");
    let moved = std::fs::read_to_string(clone.join("config.worktree")).unwrap_or_default();
    commit(&at, "one");
    let head = commit(&at, "two");
    let head_tree = tree_of(&at, &head);

    let listed = r.worktrees(&dir).await;
    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;
    let squashed = r.squash(&at, &branch("main"), "Squashed").await;

    assert_eq!(listed, Ok(vec![(at.clone(), branch("feature"))]), "the agent's own git wrote the clone's config.worktree: {moved:?}");
    assert_eq!(pushed, Ok(()), "the agent's own git wrote the clone's config.worktree: {moved:?}");
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
    let squashed = squashed.unwrap_or_else(|fault| panic!("the squash in a sparse checkout answered {fault:?}"));
    assert_eq!(tree_of(&at, squashed.as_str()), head_tree);
}

#[tokio::test]
async fn a_push_lands_and_runs_nothing_whatever_the_agent_writes_to_its_worktrees_own_config() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    let head = commit(&at, "change");
    let decoy = desk.decoy();
    let marker = desk.base.join("planted-ran");
    let hooks = agents_hooks(&desk, &marker);
    let program = trap(&desk.base.join("planted"), &marker, "exit 1");
    plant(&at, "extensions.worktreeConfig", "true");
    let rewrite = format!("url.{}.pushInsteadOf", decoy.display());
    for (key, value) in [
        ("core.hooksPath", hooks.display().to_string()),
        (rewrite.as_str(), desk.remote.display().to_string()),
        ("remote.origin.pushurl", decoy.display().to_string()),
        ("credential.helper", format!("!{}", program.display())),
    ] {
        git(&at, &["config", "--worktree", key, &value]);
    }

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

    assert_eq!(holds(&decoy, "refs/heads/feature"), None, "the push followed the worktree's own config");
    assert!(!marker.exists(), "a program the worktree's own config named ran during the push");
    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
}

#[tokio::test]
async fn a_push_lands_after_the_agent_renamed_or_removed_its_origin() {
    for change in [&["remote", "rename", "origin", "upstream"][..], &["remote", "remove", "origin"][..]] {
        let desk = Desk::new();
        let r = desk.repo();
        let (_, at) = worktree(&r, &desk, "feature").await;
        let head = commit(&at, "change");
        git(&at, change);

        let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;

        assert_eq!(pushed, Ok(()), "after {change:?}");
        assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head), "after {change:?}");
        assert_eq!(r.unpushed(&at).await, Ok(Vec::new()), "after {change:?}");
    }
}

#[tokio::test]
async fn a_push_and_a_squash_find_a_branch_the_agent_packed() {
    let desk = Desk::new();
    let r = desk.repo();
    let (_, at) = worktree(&r, &desk, "feature").await;
    commit(&at, "one");
    let head = commit(&at, "two");
    let head_tree = tree_of(&at, &head);
    git(&at, &["pack-refs", "--all"]);
    assert!(!clone_of(&at).join("refs/heads/feature").exists(), "the branch is still a loose ref");

    let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;
    let squashed = r.squash(&at, &branch("main"), "Squashed").await;

    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head));
    let squashed = squashed.unwrap_or_else(|fault| panic!("the squash of a packed branch answered {fault:?}"));
    assert_eq!(git(&at, &["rev-parse", "refs/heads/feature"]), squashed.as_str());
    assert_eq!(tree_of(&at, squashed.as_str()), head_tree);
}

#[tokio::test]
async fn a_repository_format_or_bare_flag_planted_in_the_clones_config_stops_no_push_squash_or_listing() {
    let cases: [&[(&str, &str)]; 4] = [
        &[("core.repositoryformatversion", "99")],
        &[("core.bare", "false")],
        &[("core.repositoryformatversion", "1"), ("extensions.refstorage", "reftable")],
        &[("core.repositoryformatversion", "1"), ("extensions.objectformat", "sha256")],
    ];
    for planted in cases {
        let desk = Desk::new();
        let r = desk.repo();
        let (dir, at) = worktree(&r, &desk, "feature").await;
        commit(&at, "one");
        let head = commit(&at, "two");
        let head_tree = tree_of(&at, &head);
        let config = clone_of(&at).join("config");
        let written = std::fs::read(&config).unwrap();
        for (key, value) in planted {
            plant_in_file(&desk, &config, key, value);
        }

        let listed = r.worktrees(&dir).await;
        let pushed = r.push(&at, &Push { to: to("refs/heads/feature"), lease: None }).await;
        let squashed = r.squash(&at, &branch("main"), "Squashed").await;
        std::fs::write(&config, written).unwrap();

        assert_eq!(listed, Ok(vec![(at.clone(), branch("feature"))]), "{planted:?}");
        assert_eq!(pushed, Ok(()), "{planted:?}");
        assert_eq!(desk.remote_holds("refs/heads/feature"), Some(head), "{planted:?}");
        let squashed = squashed.unwrap_or_else(|fault| panic!("{planted:?}: the squash answered {fault:?}"));
        assert_eq!(tree_of(&at, squashed.as_str()), head_tree, "{planted:?}");
    }
}

#[tokio::test]
async fn the_port_lists_one_clone_and_each_worktree_with_the_branch_tend_recorded() {
    let desk = Desk::new();
    let r = desk.repo();
    let (dir, first) = worktree(&r, &desk, "first").await;
    let (_, second) = worktree(&r, &desk, "second").await;
    commit(&second, "work");
    git(&second, &["switch", "-q", "-c", "elsewhere"]);

    let clones = r.clones().await;
    let mut listed = r.worktrees(&dir).await.unwrap();
    listed.sort();

    assert_eq!(clones, Ok(vec![(desk.remote_name(), dir)]));
    assert_eq!(listed, vec![(first, branch("first")), (second, branch("second"))]);
}

#[tokio::test]
async fn a_worktree_added_after_the_clones_last_worktree_was_removed_is_listed_and_pushes() {
    let desk = Desk::new();
    let r = desk.repo();
    let (dir, first) = worktree(&r, &desk, "first").await;
    r.remove_worktree(&first).await.unwrap();
    assert_eq!(r.worktrees(&dir).await, Ok(Vec::new()));
    let (_, second) = worktree(&r, &desk, "second").await;
    let head = commit(&second, "change");

    let listed = r.worktrees(&dir).await;
    let pushed = r.push(&second, &Push { to: to("refs/heads/second"), lease: None }).await;

    assert_eq!(listed, Ok(vec![(second.clone(), branch("second"))]));
    assert_eq!(pushed, Ok(()));
    assert_eq!(desk.remote_holds("refs/heads/second"), Some(head));
    assert_eq!(r.unpushed(&second).await, Ok(Vec::new()));
}
