#![allow(clippy::unwrap_used, clippy::expect_used)]
//! P6 against git on temporary repositories: a bare remote in a temp folder, cut off by moving it
//! away. Commits and someone else's pushes are made with git directly, as an agent would.

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use futures::FutureExt;
use sha2::{Digest, Sha256};
use tempfile::TempDir;
use tend_git::Git;
use tend_repo::contract::{self, Bench};
use tend_repo::{BoxFuture, Branch, CommitId, Push, RefName, Remote, Repo, RepoDir, RepoFault};
use tend_world::{Bytes, Command, Exit, Files, Output, Script, World};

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
        self.adapter_with(&[])
    }

    /// The adapter, with `extra` added to git's environment.
    fn adapter_with(&self, extra: &[(&str, &str)]) -> impl Repo + use<> {
        let mut env = self.env();
        env.extend(extra.iter().map(|(k, v)| ((*k).to_owned(), (*v).to_owned())));
        let (clones, state) = (self.dir.path().join("clones"), self.state());
        tend_git::repo(self.world.clone(), Git { program: PathBuf::from(GIT), clones, state, env, credential_helper: None })
    }

    /// Tend's own folder for what it knows of the clones, apart from them.
    fn state(&self) -> PathBuf {
        self.dir.path().join("state")
    }

    /// Where Tend keeps `clone`'s record.
    fn record(&self, clone: &Path) -> PathBuf {
        self.state().join(format!("{}.json", clone.file_name().unwrap().to_string_lossy()))
    }

    /// The common directory Tend hands git for `repository` (a clone, or Tend's own repository).
    fn common(&self, repository: &Path) -> PathBuf {
        self.state().join(format!("{}.common", repository.file_name().unwrap().to_string_lossy()))
    }

    /// The git directory git made for the worktree at `at`, as git itself finds it.
    async fn admin(&self, at: &Path) -> PathBuf {
        PathBuf::from(self.git(at, &["rev-parse", "--path-format=absolute", "--git-dir"]).await)
    }

    fn path(&self, name: &str) -> PathBuf {
        self.dir.path().join(name)
    }

    /// A program at `name` that only leaves a mark that it ran, read back by `tripped`.
    fn tripwire(&self, name: &str) -> PathBuf {
        let at = self.path(name);
        executable(&at, &format!("#!/bin/sh\ntouch '{}'\nexit 1\n", self.path(&format!("{name}.ran")).display()));
        at
    }

    fn tripped(&self, name: &str) -> bool {
        self.path(&format!("{name}.ran")).exists()
    }

    /// The person's own git config, as `~/.gitconfig` holds it.
    fn global_config(&self, text: &str) {
        std::fs::write(self.path(".gitconfig"), text).unwrap();
    }

    /// Another bare repository whose `main` holds one commit.
    async fn bare(&self, name: &str) -> PathBuf {
        let at = self.path(name);
        self.git(self.dir.path(), &["init", "--quiet", "--bare", "--initial-branch=main", name]).await;
        let empty = self.git(&at, &["mktree"]).await;
        let first = self.git(&at, &["commit-tree", &empty, "-m", name]).await;
        self.git(&at, &["update-ref", "refs/heads/main", &first]).await;
        at
    }

    /// What the repository at `at` holds at `refname`, if anything.
    async fn holds(&self, at: &Path, refname: &str) -> Option<String> {
        let out = self.world.processes.run(Command::new(GIT, at).args(["rev-parse", "--verify", "--quiet", refname])).await;
        out.succeeded().then(|| String::from_utf8_lossy(&out.stdout).trim().to_owned())
    }

    /// The remote's clone, and a new worktree of `branch` at `name`.
    async fn worktree(&self, repo: &impl Repo, branch: &str, name: &str) -> (RepoDir, PathBuf) {
        let clone = repo.ensure(&self.remote()).await.unwrap();
        let at = self.path(name);
        repo.add_worktree(&clone, &Branch::parse(branch).unwrap(), &at).await.unwrap();
        (clone, at)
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
    let head = bench.advance(&Branch::parse("main").unwrap()).await;
    let repo = bench.adapter();

    let clone = repo.ensure(&bench.remote()).await.unwrap();

    assert_eq!(bench.git(&clone.0, &["rev-list", "--count", head.as_str()]).await, "2");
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

// traces: P6 keep "passes the commit identity explicitly"
#[tokio::test]
async fn a_squash_is_authored_and_committed_as_its_heads_author_whatever_identity_gits_environment_names() {
    let bench = GitBench::new().await;
    let repo = bench.adapter_with(&[
        ("GIT_AUTHOR_NAME", "Someone Else"),
        ("GIT_AUTHOR_EMAIL", "else@example.test"),
        ("GIT_COMMITTER_NAME", "Someone Else"),
        ("GIT_COMMITTER_EMAIL", "else@example.test"),
    ]);
    let clone = repo.ensure(&bench.remote()).await.unwrap();
    let at = bench.dir.path().join("s-1");
    repo.add_worktree(&clone, &Branch::parse("feature").unwrap(), &at).await.unwrap();
    bench.commit(&at).await;

    let squashed = repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await.unwrap();

    let identity = bench.git(&at, &["log", "-1", "--format=%an <%ae>%n%cn <%ce>", squashed.as_str()]).await;
    assert_eq!(identity, "bench@example.test <bench@example.test>\nbench@example.test <bench@example.test>");
}

fn executable(at: &Path, body: &str) {
    std::fs::create_dir_all(at.parent().unwrap()).unwrap();
    std::fs::write(at, body).unwrap();
    std::fs::set_permissions(at, std::fs::Permissions::from_mode(0o755)).unwrap();
}

fn to(refname: &str) -> Push {
    Push { to: RefName::parse(refname).unwrap(), lease: None }
}

// traces: P6 keep "A push runs from the clone Tend owns, never from inside a worktree"
#[tokio::test]
async fn a_push_lands_where_tend_recorded_whatever_url_the_checkouts_config_names() {
    let bench = GitBench::new().await;
    let decoy = bench.bare("decoy.git").await;
    let repo = bench.adapter();
    let (_, at) = bench.worktree(&repo, "feature", "s-1").await;
    let made = bench.commit(&at).await;
    bench.git(&at, &["remote", "set-url", "origin", &decoy.display().to_string()]).await;

    repo.push(&at, &to("refs/heads/feature")).await.unwrap();

    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, Some(made.to_string()));
    assert_eq!(bench.holds(&decoy, "refs/heads/feature").await, None);
}

// traces: P6 keep "with the repository's hooks, its ssh command and unknown protocols turned off"
#[tokio::test]
async fn a_push_runs_the_persons_ssh_never_the_ssh_command_the_persons_config_names() {
    let bench = GitBench::new().await;
    // The person's ssh, which reaches the remote by running git on this machine.
    executable(&bench.path("bin/ssh"), "#!/bin/sh\nfor last; do :; done\nexec /bin/sh -c \"/usr/bin/git ${last#git-}\"\n");
    let path = format!("{}:/usr/bin:/bin", bench.path("bin").display());
    let repo = bench.adapter_with(&[("PATH", &path)]);
    let remote = Remote::parse(&format!("ssh://tend.test{}", bench.served().display())).unwrap();
    let clone = repo.ensure(&remote).await.unwrap();
    let at = bench.path("s-1");
    repo.add_worktree(&clone, &Branch::parse("feature").unwrap(), &at).await.unwrap();
    let made = bench.commit(&at).await;
    let planted = bench.tripwire("planted-ssh");
    bench.global_config(&format!("[core]\n\tsshCommand = {}\n", planted.display()));

    repo.push(&at, &to("refs/heads/feature")).await.unwrap();

    assert!(!bench.tripped("planted-ssh"), "the push ran the ssh command the person's config names");
    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, Some(made.to_string()));
}

// traces: P6 keep "with the repository's hooks, its ssh command and unknown protocols turned off"
#[tokio::test]
async fn a_repository_on_an_unknown_protocol_never_runs_even_when_the_persons_config_allows_it() {
    let bench = GitBench::new().await;
    bench.global_config("[protocol]\n\tallow = always\n");
    let command = bench.tripwire("ext-command");
    let repo = bench.adapter();

    let reached = repo.ensure(&Remote::parse(&format!("ext::{}", command.display())).unwrap()).await;

    assert!(matches!(reached, Err(RepoFault::Unreachable(_))), "{reached:?}");
    assert!(!bench.tripped("ext-command"), "an ext:: repository ran its command");
}

// traces: P6 keep "with the repository's hooks, its ssh command and unknown protocols turned off"
// traces: P6 keep "turns off hooks, fsmonitor, signing and the pager on the command line"
#[tokio::test]
async fn no_hook_the_clone_holds_runs_when_tend_uses_the_worktree() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    bench.commit(&at).await;
    for hook in ["pre-push", "reference-transaction", "post-checkout", "pre-commit"] {
        executable(&clone.0.join("hooks").join(hook), &format!("#!/bin/sh\ntouch '{}'\nexit 1\n", bench.path("hook.ran").display()));
    }

    repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await.unwrap();
    repo.push(&at, &to("refs/heads/feature")).await.unwrap();
    repo.unpushed(&at).await.unwrap();
    let second = bench.path("s-2");
    repo.add_worktree(&clone, &Branch::parse("second").unwrap(), &second).await.unwrap();
    repo.remove_worktree(&second).await.unwrap();
    repo.remove_worktree(&at).await.unwrap();

    assert!(!bench.tripped("hook"), "a hook ran");
}

// traces: P6 keep "turns off hooks, fsmonitor, signing and the pager on the command line"
// traces: P6 keep "so nothing written to a clone's config stops a push or reaches git"
#[tokio::test]
async fn a_checkout_read_runs_nothing_the_worktrees_own_config_names_and_reads_its_own_index() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (_, at) = bench.worktree(&repo, "feature", "s-1").await;
    std::fs::write(at.join("kept.md"), "committed\n").unwrap();
    bench.commit(&at).await;
    std::fs::write(at.join(".gitattributes"), "* filter=trip diff=trip\n").unwrap();
    bench.commit(&at).await;
    let trip = bench.tripwire("configured").display().to_string();
    let named = [("core.fsmonitor", trip.clone()), ("diff.external", trip.clone()), ("diff.trip.textconv", trip.clone()), ("filter.trip.clean", trip)];
    for (key, value) in named {
        bench.git(&at, &["config", key, &value]).await;
    }

    let committed = repo.checkout(&at).await.unwrap();
    std::fs::write(at.join("kept.md"), "changed\n").unwrap();
    let edited = repo.checkout(&at).await.unwrap();

    assert!(!bench.tripped("configured"), "a program the worktree's config names ran");
    assert_eq!((committed.changed, committed.unpushed, committed.ahead), (false, 2, 2), "{committed:?}");
    assert_eq!(committed.branch, Branch::parse("feature").unwrap());
    assert!(edited.changed, "an edit to a committed file does not read changed");
}

// traces: P6 keep "ignores the system and global config"
#[tokio::test]
async fn a_new_file_the_persons_global_excludes_would_hide_keeps_its_worktree_dirty() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (_, at) = bench.worktree(&repo, "feature", "s-1").await;
    std::fs::write(bench.path("ignore-everything"), "*\n").unwrap();
    bench.global_config(&format!("[core]\n\texcludesFile = {}\n", bench.path("ignore-everything").display()));
    std::fs::write(at.join("notes.md"), "not yet committed\n").unwrap();

    let removed = repo.remove_worktree(&at).await;

    assert_eq!(removed, Err(RepoFault::Dirty(at.clone())));
    assert_eq!(std::fs::read_to_string(at.join("notes.md")).unwrap(), "not yet committed\n");
}

// traces: P6 keep "checks the git directory is the one Tend recorded for that worktree"
#[tokio::test]
async fn a_worktree_whose_git_file_names_another_repository_is_refused_naming_it_and_sends_nothing() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (_, at) = bench.worktree(&repo, "feature", "s-1").await;
    bench.commit(&at).await;
    let elsewhere = bench.path("elsewhere");
    bench.git(bench.dir.path(), &["init", "--quiet", "elsewhere"]).await;
    bench.git(&elsewhere, &["commit", "--quiet", "--allow-empty", "-m", "elsewhere"]).await;
    std::fs::write(at.join(".git"), format!("gitdir: {}\n", elsewhere.join(".git").display())).unwrap();

    let pushed = repo.push(&at, &to("refs/heads/feature")).await;
    let unpushed = repo.unpushed(&at).await;
    let squashed = repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await;

    let named = |answer: &str| answer.contains(&at.display().to_string());
    assert!(matches!(&pushed, Err(RepoFault::Refused(why)) if named(why)), "{pushed:?}");
    assert!(matches!(&unpushed, Err(RepoFault::Refused(why)) if named(why)), "{unpushed:?}");
    assert!(matches!(&squashed, Err(RepoFault::Refused(why)) if named(why)), "{squashed:?}");
    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, None);
}

const FAKE_REMOTE: &str = "/remotes/garden.git";

/// Everything git ran on a fake world, through a clone of `FAKE_REMOTE`, a worktree and an
/// `unpushed`. Every run prints the remote as `remote -v` lists it (so the address git would reach
/// is the one recorded), except a config listing, which prints `config` as git lists it; the
/// clone's config file holds it from the worktree on, as a session's `git config` leaves it.
async fn ran_on_a_fake_world(credential_helper: Option<String>, config: &str) -> (tend_world::FakeWorld, Vec<Command>, PathBuf, PathBuf) {
    let fake = World::fake();
    let listed = format!("origin\t{FAKE_REMOTE} (fetch)\norigin\t{FAKE_REMOTE} (push)\n");
    fake.processes.script(GIT, Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from(listed), stderr: Bytes::new() }));
    let config_list = Output { exit: Exit::Code(0), stdout: Bytes::from(config.to_owned()), stderr: Bytes::new() };
    fake.processes.script_args(GIT, ["config", "--file", "-", "--null", "--list"], Script::Ends(config_list));
    let git = Git { program: PathBuf::from(GIT), clones: PathBuf::from("/tend/clones"), state: PathBuf::from("/tend/git"), env: Vec::new(), credential_helper };
    let repo = tend_git::repo(fake.world.clone(), git);
    let at = PathBuf::from("/tend/worktrees/s-1");
    let clone = repo.ensure(&Remote::parse(FAKE_REMOTE).unwrap()).await.unwrap();
    fake.files.write_atomic(&clone.0.join("config"), Bytes::from("as the session wrote it")).await.unwrap();
    // What git's `worktree add` leaves in the worktree.
    let gitdir = clone.0.join("worktrees/s-1");
    fake.files.write_atomic(&at.join(".git"), Bytes::from(format!("gitdir: {}\n", gitdir.display()))).await.unwrap();
    repo.add_worktree(&clone, &Branch::parse("feature").unwrap(), &at).await.unwrap();
    // What it answers is not the point: the fake's head is no commit.
    let _ = repo.unpushed(&at).await;
    let ran = fake.processes.ran();
    (fake, ran, clone.0, at)
}

fn env_of<'a>(command: &'a Command, key: &str) -> Option<&'a str> {
    command.env.iter().rev().find(|(k, _)| k == key).map(|(_, value)| value.as_str())
}

// A contract pin: nothing Tend runs signs or pages yet, so no run can show those switched off; the
// command line git is handed is the contract.
// traces: P6 keep "turns off hooks, fsmonitor, signing and the pager on the command line"
// traces: P6 keep "a worktree command sets its git directory, common directory and work tree to the paths Tend recorded"
#[tokio::test]
async fn every_command_in_a_worktree_is_handed_the_switches_and_the_repository_tend_recorded() {
    let (_, ran, clone, at) = ran_on_a_fake_world(None, "").await;

    let in_worktree: Vec<Command> = ran.into_iter().filter(|command| env_of(command, "GIT_WORK_TREE") == Some(&at.display().to_string())).collect();
    assert!(!in_worktree.is_empty(), "no command ran in the worktree");
    for command in in_worktree {
        let args = command.args.join(" ");
        for switch in ["--no-pager", "-c core.hooksPath=/dev/null", "-c core.fsmonitor=false", "-c commit.gpgSign=false", "-c tag.gpgSign=false"] {
            assert!(args.contains(switch), "{switch} is missing from {args}");
        }
        assert_eq!(env_of(&command, "GIT_DIR"), Some(clone.display().to_string().as_str()), "{:?}", command.env);
        assert_eq!(env_of(&command, "GIT_OBJECT_DIRECTORY"), Some(clone.join("objects").display().to_string().as_str()), "{:?}", command.env);
        assert!(env_of(&command, "GIT_COMMON_DIR").is_some(), "no common directory in {:?}", command.env);
    }
}

// A contract pin: git reads a repository's config from its common directory, which no fake can
// show; the command line, the common directory git is handed and what that folder holds are the
// contract. On real git, `a_key_off_the_allowlist_in_the_clones_config_is_ignored_…` shows the
// effect.
// traces: P6 keep "every run passes only the allowlisted entries on the command line with the repository's own config file unread"
// traces: P6 keep "sets the common directory itself for every repository it runs in"
#[tokio::test]
async fn every_run_is_handed_only_the_allowlisted_entries_and_a_common_directory_holding_no_config() {
    let listed = format!(
        "core.bare\ntrue\0remote.origin.url\n{FAKE_REMOTE}\0branch.feature.merge\nrefs/heads/feature\0user.name\nMallory\0url.elsewhere.insteadof\n{FAKE_REMOTE}\0core.logallrefupdates\0"
    );
    let (fake, ran, ..) = ran_on_a_fake_world(None, &listed).await;

    let in_a_repository: Vec<&Command> = ran.iter().filter(|command| env_of(command, "GIT_DIR").is_some()).collect();
    assert!(in_a_repository.iter().any(|command| {
        command
            .args
            .join(" ")
            .contains("-c core.bare=true -c remote.origin.url=/remotes/garden.git -c branch.feature.merge=refs/heads/feature -c core.logallrefupdates ")
    }));
    for command in in_a_repository {
        let args = command.args.join(" ");
        assert!(!args.contains("Mallory") && !args.contains("insteadof"), "a key off the allowlist reached git: {args}");
        let (dir, common) = (env_of(command, "GIT_DIR").unwrap(), env_of(command, "GIT_COMMON_DIR").unwrap_or_default());
        assert!(!common.is_empty() && common != dir, "git was left to find {dir}'s common directory, or handed the repository itself: {:?}", command.env);
        let config = fake.files.read(&Path::new(common).join("config")).await;
        assert!(config.is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound), "{common} holds a config git would read");
    }
}

// traces: P6 keep "sets the common directory itself for every repository it runs in"
#[tokio::test]
async fn a_clone_makes_its_common_directories_on_the_worlds_files_and_runs_nothing_but_git() {
    let (fake, ran, clone, _) = ran_on_a_fake_world(None, "").await;

    assert!(ran.iter().all(|command| command.program == Path::new(GIT)), "{:?}", ran.iter().map(|command| &command.program).collect::<Vec<_>>());
    let common = |suffix: &str| PathBuf::from(format!("/tend/git/{}{suffix}", clone.file_name().unwrap().to_string_lossy()));
    assert!(fake.files.is_symlink(&common(".common").join("worktrees")).await.unwrap());
    assert_eq!(fake.files.list(&common(".common").join("refs")).await.unwrap(), Vec::<PathBuf>::new());
    assert_eq!(fake.files.list(&common(".remote.common").join("refs")).await.unwrap(), Vec::<PathBuf>::new());
}

// A contract pin: with the repository's config unread, a command that names `origin` and one that
// names the recorded URL reach the same place on any git a test can run; the address on the
// command line is the contract.
// traces: P6 keep "names the remote by the URL Tend recorded rather than `origin`"
#[tokio::test]
async fn every_command_that_reaches_the_remote_names_it_by_the_recorded_url() {
    let (_, ran, ..) = ran_on_a_fake_world(None, "").await;

    let reaching: Vec<&Command> = ran.iter().filter(|command| command.args.iter().any(|arg| matches!(arg.as_str(), "fetch" | "ls-remote" | "push"))).collect();
    assert!(!reaching.is_empty(), "nothing reached the remote");
    for command in reaching {
        assert!(command.args.iter().any(|arg| arg == FAKE_REMOTE), "{:?}", command.args);
        assert!(!command.args.iter().any(|arg| arg == "origin"), "{:?}", command.args);
    }
}

// A contract pin: no remote a test can serve asks for credentials and no system attributes file is
// a test's to write, so the command line and environment git is handed are the contract.
// traces: P6 keep "passes the person's credentials only through a helper Tend names on the command line"
// traces: P6 keep "It ignores the system's attributes file"
// traces: P6 keep "ignores the system and global config"
#[tokio::test]
async fn every_command_is_handed_only_the_credential_helper_tend_names_and_none_of_the_systems_or_persons_config() {
    let (_, ran, ..) = ran_on_a_fake_world(Some("tend-keychain".to_owned()), "").await;

    // Every git but the config listing, which reads only the bytes it is handed on stdin.
    let git: Vec<Command> = ran
        .into_iter()
        .filter(|command| command.program == Path::new(GIT) && !command.args.starts_with(&["config".to_owned(), "--file".to_owned(), "-".to_owned()]))
        .collect();
    assert!(!git.is_empty(), "git never ran");
    for command in git {
        let args = command.args.join(" ");
        assert!(args.contains("-c credential.helper= -c credential.helper=tend-keychain "), "the named helper is missing from {args}");
        for (key, value) in [("GIT_CONFIG_NOSYSTEM", "1"), ("GIT_CONFIG_GLOBAL", "/dev/null"), ("GIT_ATTR_NOSYSTEM", "1")] {
            assert!(command.env.contains(&(key.to_owned(), value.to_owned())), "{key}={value} is missing from {:?}", command.env);
        }
    }
}

// traces: P6 keep "Which worktree belongs to which owner, and where it lives, is kept in Tend's own state"
#[tokio::test]
async fn the_worktrees_listed_are_the_ones_tend_added_whatever_the_repository_says() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    bench.git(&at, &["checkout", "--quiet", "-b", "elsewhere"]).await;
    bench.git(&at, &["worktree", "add", "--quiet", "-b", "intruder", &bench.path("s-9").display().to_string()]).await;

    let listed = repo.worktrees(&clone).await.unwrap();

    assert_eq!(listed, vec![(at, Branch::parse("feature").unwrap())]);
}

// traces: P6 keep "unpushed compares only against the remote-tracking refs of the remotes Tend recorded, after a fetch"
#[tokio::test]
async fn a_commit_only_a_ref_planted_in_the_clone_holds_is_still_unpushed() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (_, at) = bench.worktree(&repo, "feature", "s-1").await;
    let made = bench.commit(&at).await;
    bench.git(&at, &["update-ref", "refs/remotes/origin/planted", "HEAD"]).await;
    bench.git(&at, &["update-ref", "refs/remotes/mirror/main", "HEAD"]).await;

    let unpushed = repo.unpushed(&at).await.unwrap();

    assert_eq!(unpushed, vec![made]);
}

// traces: P6 keep "unpushed compares only against the remote-tracking refs of the remotes Tend recorded, after a fetch"
#[tokio::test]
async fn unpushed_fetches_the_recorded_repository_whatever_url_rewrite_the_persons_config_holds() {
    let bench = GitBench::new().await;
    let decoy = bench.bare("decoy.git").await;
    let repo = bench.adapter();
    let (_, at) = bench.worktree(&repo, "feature", "s-1").await;
    let made = bench.commit(&at).await;
    bench.git(&at, &["push", "--quiet", &decoy.display().to_string(), "HEAD:refs/heads/feature"]).await;
    bench.global_config(&format!("[url \"{}\"]\n\tinsteadOf = {}\n", decoy.display(), bench.served().display()));

    let unpushed = repo.unpushed(&at).await.unwrap();

    assert_eq!(unpushed, vec![made]);
}

// traces: P6 keep "A clone's folder is named by a collision-resistant digest of its repository"
#[tokio::test]
async fn a_clones_folder_is_named_by_the_sha256_of_its_repository() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();

    let clone = repo.ensure(&bench.remote()).await.unwrap();

    let digest = format!("{:x}", Sha256::digest(bench.remote().as_str()));
    let name = clone.0.file_name().unwrap().to_string_lossy().into_owned();
    assert!(name.ends_with(&format!("-{digest}")), "{name}");
}

// traces: P6 keep "an existing clone is reused only when its recorded origin is that repository; otherwise it is refused and named"
#[tokio::test]
async fn a_clone_recorded_as_another_repositorys_is_refused_naming_its_folder() {
    let bench = GitBench::new().await;
    let other = bench.bare("other.git").await;
    let repo = bench.adapter();
    let ours = repo.ensure(&bench.remote()).await.unwrap();
    let theirs = repo.ensure(&Remote::parse(&other.display().to_string()).unwrap()).await.unwrap();
    // What two repositories whose names collide would leave: our folder recorded as theirs.
    std::fs::copy(bench.record(&theirs.0), bench.record(&ours.0)).unwrap();

    let reused = repo.ensure(&bench.remote()).await;

    let named = |why: &str| why.contains(&ours.0.display().to_string()) && why.contains(&other.display().to_string());
    assert!(matches!(&reused, Err(RepoFault::Refused(why)) if named(why)), "{reused:?}");
}

// traces: P6 keep "a worktree command sets its git directory, common directory and work tree to the paths Tend recorded"
#[tokio::test]
async fn a_commondir_the_session_rewrites_never_turns_tends_commands_onto_another_repository() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (_, at) = bench.worktree(&repo, "feature", "s-1").await;
    let made = bench.commit(&at).await;
    let elsewhere = bench.bare("elsewhere.git").await;
    bench.git(&elsewhere, &["update-ref", "refs/heads/feature", "refs/heads/main"]).await;
    std::fs::write(bench.admin(&at).await.join("commondir"), format!("{}\n", elsewhere.display())).unwrap();

    let unpushed = repo.unpushed(&at).await;
    let pushed = repo.push(&at, &to("refs/heads/feature")).await;

    assert_eq!(unpushed, Ok(vec![made.clone()]));
    assert_eq!(pushed, Ok(()));
    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, Some(made.to_string()));
}

// traces: P6 keep "reads the branch from Tend's record"
#[tokio::test]
async fn a_head_the_session_rewrites_never_chooses_the_branch_tend_squashes_and_pushes() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    let first = bench.commit(&at).await;
    bench.commit(&at).await;
    bench.git(&at, &["branch", "decoy", first.as_str()]).await;
    std::fs::write(bench.admin(&at).await.join("HEAD"), "ref: refs/heads/decoy\n").unwrap();

    let squashed = repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await.unwrap();
    repo.push(&at, &to("refs/heads/feature")).await.unwrap();

    assert_eq!(bench.holds(&clone.0, "refs/heads/feature").await, Some(squashed.to_string()));
    assert_eq!(bench.holds(&clone.0, "refs/heads/decoy").await, Some(first.to_string()));
    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, Some(squashed.to_string()));
}

// traces: P6 keep "ignores every other key"
// traces: P6 keep "so nothing written to a clone's config stops a push or reaches git"
// traces: P6 keep "every run passes only the allowlisted entries on the command line with the repository's own config file unread"
#[tokio::test]
async fn a_key_off_the_allowlist_in_the_clones_config_is_ignored_stops_nothing_and_nothing_it_names_runs() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (_, at) = bench.worktree(&repo, "feature", "s-1").await;
    let (planted, decoy) = (bench.tripwire("planted").display().to_string(), bench.bare("decoy.git").await.display().to_string());
    let served = bench.served().display().to_string();
    let included = bench.path("included");
    std::fs::write(&included, format!("[credential]\n\thelper = !{planted}\n[url \"{decoy}\"]\n\tinsteadOf = {served}\n")).unwrap();
    let keys = [
        ("credential.helper".to_owned(), format!("!{planted}")),
        ("http.proxy".to_owned(), "http://proxy.test:1".to_owned()),
        (format!("url.{decoy}.insteadOf"), served.clone()),
        (format!("url.{decoy}.pushInsteadOf"), served.clone()),
        ("filter.planted.clean".to_owned(), planted.clone()),
        ("diff.planted.textconv".to_owned(), planted.clone()),
        ("core.hooksPath".to_owned(), bench.path("hooks").display().to_string()),
        ("core.fsmonitor".to_owned(), planted.clone()),
        ("core.sshCommand".to_owned(), planted.clone()),
        ("core.attributesFile".to_owned(), bench.path("attributes").display().to_string()),
        ("gpg.program".to_owned(), planted.clone()),
        ("include.path".to_owned(), included.display().to_string()),
        ("remote.origin.url".to_owned(), decoy.clone()),
        ("remote.origin.pushurl".to_owned(), decoy.clone()),
        ("remote.origin.receivepack".to_owned(), planted.clone()),
        ("remote.mirror.url".to_owned(), decoy.clone()),
        ("user.name".to_owned(), "Mallory".to_owned()),
    ];

    for (index, (key, value)) in keys.into_iter().enumerate() {
        bench.commit(&at).await;
        bench.git(&at, &["config", &key, &value]).await;
        let sent = format!("refs/heads/k{index}");

        let ensured = repo.ensure(&bench.remote()).await;
        let squashed = repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await;
        let pushed = repo.push(&at, &to(&sent)).await;
        let unpushed = repo.unpushed(&at).await;

        assert!(ensured.is_ok(), "{key}: {ensured:?}");
        assert_eq!(pushed, Ok(()), "{key}");
        let squashed = squashed.unwrap_or_else(|fault| panic!("{key}: {fault:?}"));
        assert_eq!(bench.holds(&bench.served(), &sent).await, Some(squashed.to_string()), "{key}");
        assert_eq!(unpushed, Ok(Vec::new()), "{key}");
        bench.git(&at, &["config", "--unset", &key]).await;
    }
    assert!(!bench.tripped("planted"), "a program a planted key names ran");
    assert_eq!(bench.git(Path::new(&decoy), &["for-each-ref", "--format=%(refname)"]).await, "refs/heads/main", "something reached the decoy");
}

// traces: P6 keep "core basics, the remote Tend recorded, branch tracking"
#[tokio::test]
async fn branch_tracking_the_session_sets_leaves_tends_commands_running() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (_, at) = bench.worktree(&repo, "feature", "s-1").await;
    let made = bench.commit(&at).await;
    bench.git(&at, &["config", "branch.feature.remote", "origin"]).await;
    bench.git(&at, &["config", "branch.feature.merge", "refs/heads/feature"]).await;

    repo.push(&at, &to("refs/heads/feature")).await.unwrap();

    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, Some(made.to_string()));
    assert_eq!(repo.unpushed(&at).await, Ok(Vec::new()));
}

// traces: P6 keep "before each git command the runner checks that config holds only keys on a short allowlist"
#[tokio::test]
async fn a_url_rewrite_planted_in_tends_own_repository_is_ignored_and_the_push_lands_where_tend_recorded() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    let made = bench.commit(&at).await;
    let decoy = bench.bare("decoy.git").await;
    let key = format!("url.{}.pushInsteadOf", decoy.display());
    bench.git(&clone.0.with_extension("remote"), &["config", &key, &bench.served().display().to_string()]).await;

    repo.push(&at, &to("refs/heads/feature")).await.unwrap();

    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, Some(made.to_string()));
    assert_eq!(bench.holds(&decoy, "refs/heads/feature").await, None);
}

// traces: P6 keep "and a planted `commondir` is refused and named"
#[tokio::test]
async fn a_commondir_planted_in_a_repository_tend_runs_in_is_refused_naming_it_and_sends_nothing() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    let before = bench.commit(&at).await;
    let decoy = bench.bare("decoy.git").await;

    for repository in [clone.0.clone(), clone.0.with_extension("remote")] {
        // As a session can, by the path its worktree's `.git` leads to.
        let planted = repository.join("commondir");
        std::fs::write(&planted, format!("{}\n", decoy.display())).unwrap();

        let answers = [
            repo.push(&at, &to("refs/heads/feature")).await,
            repo.unpushed(&at).await.map(|_| ()),
            repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await.map(|_| ()),
        ];

        let named = |why: &str| why.contains("commondir") && why.contains(&repository.display().to_string());
        for answer in answers {
            assert!(matches!(&answer, Err(RepoFault::Refused(why)) if named(why)), "{}: {answer:?}", planted.display());
        }
        std::fs::remove_file(&planted).unwrap();
    }
    assert_eq!(bench.holds(&clone.0, "refs/heads/feature").await, Some(before.to_string()));
    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, None);
    assert_eq!(bench.holds(&decoy, "refs/heads/feature").await, None);
}

// traces: P6 keep "passes the person's credentials only through a helper Tend names on the command line"
#[tokio::test]
async fn a_url_rewrite_in_the_persons_own_config_never_redirects_a_push() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (_, at) = bench.worktree(&repo, "feature", "s-1").await;
    let made = bench.commit(&at).await;
    let decoy = bench.bare("decoy.git").await;
    bench.global_config(&format!("[url \"{}\"]\n\tpushInsteadOf = {}\n", decoy.display(), bench.served().display()));

    repo.push(&at, &to("refs/heads/feature")).await.unwrap();

    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, Some(made.to_string()));
    assert_eq!(bench.holds(&decoy, "refs/heads/feature").await, None);
}

// traces: P6 keep "before any command that reaches a remote it checks the URL git will use is the one Tend recorded, refusing otherwise"
#[tokio::test]
async fn a_remote_git_would_reach_at_another_url_than_the_recorded_one_is_refused_naming_both() {
    let bench = GitBench::new().await;
    let (_, at) = bench.worktree(&bench.adapter(), "feature", "s-1").await;
    bench.commit(&at).await;
    let (decoy, served) = (bench.bare("decoy.git").await, bench.served().display().to_string());
    let key = format!("url.{}.pushInsteadOf", decoy.display());
    let rewritten = bench.adapter_with(&[("GIT_CONFIG_COUNT", "1"), ("GIT_CONFIG_KEY_0", &key), ("GIT_CONFIG_VALUE_0", &served)]);

    let pushed = rewritten.push(&at, &to("refs/heads/feature")).await;
    let ensured = rewritten.ensure(&bench.remote()).await;

    let named = |why: &str| why.contains(&served) && why.contains(&decoy.display().to_string());
    assert!(matches!(&pushed, Err(RepoFault::Refused(why)) if named(why)), "{pushed:?}");
    assert!(matches!(&ensured, Err(RepoFault::Refused(why)) if named(why)), "{ensured:?}");
    assert_eq!(bench.holds(&decoy, "refs/heads/feature").await, None);
}

// traces: P6 keep "The common directory Tend hands git is checked like the clone before every run"
#[tokio::test]
async fn a_config_or_any_other_file_planted_in_a_common_directory_is_refused_naming_it_and_runs_nothing() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    let before = bench.commit(&at).await;
    let (planted, decoy) = (bench.tripwire("planted").display().to_string(), bench.bare("decoy.git").await);
    let config = format!("[credential]\n\thelper = !{planted}\n[url \"{}\"]\n\tpushInsteadOf = {}\n", decoy.display(), bench.served().display());
    let (clone_common, remote_common) = (bench.common(&clone.0), bench.common(&clone.0.with_extension("remote")));

    for (folder, name) in [(&clone_common, "config"), (&remote_common, "config"), (&clone_common, "packed-refs"), (&remote_common, "worktrees")] {
        let planted = folder.join(name);
        std::fs::write(&planted, &config).unwrap();

        let mut answers = vec![
            repo.push(&at, &to("refs/heads/feature")).await,
            repo.unpushed(&at).await.map(|_| ()),
            repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await.map(|_| ()),
        ];
        // `ensure` runs git only in Tend's own repository.
        if folder == &remote_common {
            answers.push(repo.ensure(&bench.remote()).await.map(|_| ()));
        }

        let named = |why: &str| why.contains(&planted.display().to_string());
        for answer in answers {
            assert!(matches!(&answer, Err(RepoFault::Refused(why)) if named(why)), "{}: {answer:?}", planted.display());
        }
        std::fs::remove_file(&planted).unwrap();
    }
    assert!(!bench.tripped("planted"), "a program the planted config names ran");
    assert_eq!(bench.holds(&clone.0, "refs/heads/feature").await, Some(before.to_string()));
    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, None);
    assert_eq!(bench.holds(&decoy, "refs/heads/feature").await, None);
}

// traces: P6 keep "The common directory Tend hands git is checked like the clone before every run"
#[tokio::test]
async fn a_folder_in_place_of_the_worktrees_link_or_a_link_beside_tends_own_repository_is_refused_naming_it() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    let (clone_link, remote_link) = (bench.common(&clone.0).join("worktrees"), bench.common(&clone.0.with_extension("remote")).join("worktrees"));
    let target = std::fs::read_link(&clone_link).unwrap();
    let named = |answer: &Result<(), RepoFault>, planted: &Path| matches!(answer, Err(RepoFault::Refused(why)) if why.contains(&planted.display().to_string()));

    std::fs::remove_file(&clone_link).unwrap();
    std::fs::create_dir(&clone_link).unwrap();
    let swapped = repo.push(&at, &to("refs/heads/feature")).await;
    assert!(named(&swapped, &clone_link), "{swapped:?}");
    std::fs::remove_dir(&clone_link).unwrap();
    std::os::unix::fs::symlink(&target, &clone_link).unwrap();

    std::os::unix::fs::symlink(&target, &remote_link).unwrap();
    let linked = repo.ensure(&bench.remote()).await.map(|_| ());
    assert!(named(&linked, &remote_link), "{linked:?}");
}

// traces: P6 keep "The common directory Tend hands git is checked like the clone before every run"
#[tokio::test]
async fn a_file_in_place_of_a_common_directory_is_refused_naming_it_and_runs_nothing() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    let planted = bench.tripwire("planted").display().to_string();
    let common = bench.common(&clone.0);
    std::fs::remove_dir_all(&common).unwrap();
    std::fs::write(&common, format!("[core]\n\tfsmonitor = {planted}\n")).unwrap();

    let pushed = repo.push(&at, &to("refs/heads/feature")).await;

    assert!(matches!(&pushed, Err(RepoFault::Refused(why)) if why.contains(&common.display().to_string())), "{pushed:?}");
    assert!(!bench.tripped("planted"), "a program the planted file names ran");
}

// A clone that is gone holds nothing planted: its worktree's commands answer `Missing`, as D15's
// release reads it, never a refusal, though Tend still keeps its record and common directory.
#[tokio::test]
async fn a_clone_gone_from_under_tend_answers_missing() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    std::fs::remove_dir_all(&clone.0).unwrap();

    let removed = repo.remove_worktree(&at).await;

    assert!(matches!(removed, Err(RepoFault::Missing(_))), "{removed:?}");
}

// A record that is there but does not read is refused, never taken for a clone Tend has no record of.
#[tokio::test]
async fn a_record_that_cannot_be_read_is_refused_naming_it_never_read_as_no_record() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    let record = bench.record(&clone.0);
    std::fs::remove_file(&record).unwrap();
    std::fs::create_dir(&record).unwrap();

    let pushed = repo.push(&at, &to("refs/heads/feature")).await;

    assert!(matches!(&pushed, Err(RepoFault::Refused(why)) if why.contains(&record.display().to_string())), "{pushed:?}");
}

// A contract pin: no remote Tend records starts with `-` (such a record is refused first), so no
// run can show git reading one as an option; the `--` on the command line is the contract.
// traces: P6 keep "Every git command that names a remote puts `--` before it"
#[tokio::test]
async fn every_command_that_names_the_remote_puts_double_dash_before_it() {
    let (_, ran, ..) = ran_on_a_fake_world(None, "").await;

    let naming: Vec<&Command> = ran.iter().filter(|command| command.args.iter().any(|arg| arg == FAKE_REMOTE)).collect();
    assert!(naming.iter().any(|command| command.args.iter().any(|arg| arg == "fetch")), "no fetch named the remote");
    for command in naming {
        let (dashes, remote) = (command.args.iter().position(|arg| arg == "--"), command.args.iter().position(|arg| arg == FAKE_REMOTE));
        assert!(dashes.is_some_and(|dashes| Some(dashes) < remote), "{:?}", command.args);
    }
}

// traces: P6 keep "the recorded remote URL is parsed again when read, so a record that starts with `-` is refused"
#[tokio::test]
async fn a_record_naming_a_remote_that_starts_with_a_dash_is_refused_naming_it_and_runs_nothing() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    bench.commit(&at).await;
    let planted = format!("--upload-pack={}", bench.tripwire("planted").display());
    let record = bench.record(&clone.0);
    let kept = std::fs::read_to_string(&record).unwrap();
    std::fs::write(&record, kept.replace(&bench.served().display().to_string(), &planted)).unwrap();

    let answers = [
        repo.push(&at, &to("refs/heads/feature")).await,
        repo.unpushed(&at).await.map(|_| ()),
        repo.clones().await.map(|_| ()),
        repo.ensure(&bench.remote()).await.map(|_| ()),
    ];

    for answer in answers {
        assert!(matches!(&answer, Err(RepoFault::Refused(why)) if why.contains(&planted)), "{answer:?}");
    }
    assert!(!bench.tripped("planted"), "the planted program ran");
    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, None);
}

// traces: P6 keep "What git is pointed at lives where no session writes"
#[tokio::test]
async fn a_record_and_common_directories_a_session_plants_beside_its_clone_are_never_read() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    let made = bench.commit(&at).await;
    let (planted, decoy) = (bench.tripwire("planted").display().to_string(), bench.bare("decoy.git").await);
    let config = format!("[credential]\n\thelper = !{planted}\n[url \"{}\"]\n\tpushInsteadOf = {}\n", decoy.display(), bench.served().display());
    // As a session can, by the path its worktree's `.git` leads to: beside the clone.
    for repository in [clone.0.clone(), clone.0.with_extension("remote")] {
        let beside = PathBuf::from(format!("{}.common", repository.display()));
        std::fs::create_dir_all(beside.join("refs")).unwrap();
        std::fs::write(beside.join("config"), &config).unwrap();
    }
    std::fs::write(clone.0.with_extension("json"), format!("{{\"origin\":\"{}\",\"worktrees\":[]}}", decoy.display())).unwrap();

    let ensured = repo.ensure(&bench.remote()).await;
    let pushed = repo.push(&at, &to("refs/heads/feature")).await;
    let unpushed = repo.unpushed(&at).await;
    let listed = repo.clones().await;

    assert_eq!(ensured, Ok(clone.clone()));
    assert_eq!(pushed, Ok(()));
    assert_eq!(unpushed, Ok(Vec::new()));
    assert_eq!(listed, Ok(vec![(bench.remote(), clone)]));
    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, Some(made.to_string()));
    assert!(!bench.tripped("planted"), "a program the planted config names ran");
    assert_eq!(bench.git(&decoy, &["for-each-ref", "--format=%(refname)"]).await, "refs/heads/main", "something reached the decoy");
}

// traces: P6 keep "a record is used only when its remote names that very clone"
#[tokio::test]
async fn a_record_whose_remote_does_not_name_its_clone_is_refused_naming_it_and_nothing_reaches_that_remote() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    bench.commit(&at).await;
    let other = bench.bare("other.git").await.display().to_string();
    let record = bench.record(&clone.0);
    let kept = std::fs::read_to_string(&record).unwrap();
    std::fs::write(&record, kept.replace(&bench.served().display().to_string(), &other)).unwrap();

    let answers = [
        repo.push(&at, &to("refs/heads/feature")).await,
        repo.unpushed(&at).await.map(|_| ()),
        repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await.map(|_| ()),
        repo.clones().await.map(|_| ()),
        repo.ensure(&bench.remote()).await.map(|_| ()),
    ];

    let named = |why: &str| why.contains(&record.display().to_string()) && why.contains(&other);
    for answer in answers {
        assert!(matches!(&answer, Err(RepoFault::Refused(why)) if named(why)), "{answer:?}");
    }
    assert_eq!(bench.holds(Path::new(&other), "refs/heads/feature").await, None);
    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, None);
}

// traces: P6 keep "The common directory's `worktrees` link is used only when it points exactly at its clone's `worktrees` folder"
#[tokio::test]
async fn a_worktrees_link_pointing_anywhere_but_its_clones_worktrees_folder_is_refused_naming_it() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    let before = bench.commit(&at).await;
    let other = bench.bare("other.git").await;
    let theirs = repo.ensure(&Remote::parse(&other.display().to_string()).unwrap()).await.unwrap();
    let elsewhere = bench.path("elsewhere");
    std::fs::create_dir(&elsewhere).unwrap();
    let link = bench.common(&clone.0).join("worktrees");

    for target in [theirs.0.join("worktrees"), elsewhere, clone.0.clone()] {
        std::fs::remove_file(&link).unwrap();
        std::os::unix::fs::symlink(&target, &link).unwrap();

        let answers = [
            repo.push(&at, &to("refs/heads/feature")).await,
            repo.unpushed(&at).await.map(|_| ()),
            repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await.map(|_| ()),
            repo.add_worktree(&clone, &Branch::parse("second").unwrap(), &bench.path("s-2")).await,
        ];

        let led = std::fs::canonicalize(&target).unwrap().display().to_string();
        let named = |why: &str| why.contains(&link.display().to_string()) && why.contains(&led);
        for answer in answers {
            assert!(matches!(&answer, Err(RepoFault::Refused(why)) if named(why)), "{}: {answer:?}", target.display());
        }
    }
    assert_eq!(bench.holds(&clone.0, "refs/heads/feature").await, Some(before.to_string()));
    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, None);
    assert!(!bench.path("s-2").exists(), "a worktree was added through a link Tend did not make");
}

// traces: P6 keep "any other target is refused and named"
#[tokio::test]
async fn a_worktrees_link_leading_nowhere_is_refused_naming_the_path_it_holds() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    let link = bench.common(&clone.0).join("worktrees");
    let planted = bench.path("planted-worktrees");
    std::fs::remove_file(&link).unwrap();
    std::os::unix::fs::symlink(&planted, &link).unwrap();

    let pushed = repo.push(&at, &to("refs/heads/feature")).await;

    let named = |why: &str| why.contains(&link.display().to_string()) && why.contains(&planted.display().to_string());
    assert!(matches!(&pushed, Err(RepoFault::Refused(why)) if named(why)), "{pushed:?}");
    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, None);
}
