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
        tend_git::repo(self.world.clone(), Git { program: PathBuf::from(GIT), clones: self.dir.path().join("clones"), env })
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
    executable(&gpg, &format!("#!/bin/sh\ntouch '{}'\n", ran.display()));
    bench.git(&at, &["config", "log.showSignature", "true"]).await;
    bench.git(&at, &["config", "gpg.program", &gpg.display().to_string()]).await;

    repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await.unwrap();

    assert!(!ran.exists(), "the squash ran the program the clone's config names to check a signature");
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
async fn a_push_lands_on_the_recorded_repository_whatever_url_the_checkouts_config_names() {
    let bench = GitBench::new().await;
    let decoy = bench.bare("decoy.git").await;
    let repo = bench.adapter();
    let (_, at) = bench.worktree(&repo, "feature", "s-1").await;
    let made = bench.commit(&at).await;
    bench.git(&at, &["remote", "set-url", "origin", &decoy.display().to_string()]).await;
    bench.git(&at, &["config", "remote.origin.pushurl", &decoy.display().to_string()]).await;

    repo.push(&at, &to("refs/heads/feature")).await.unwrap();

    assert_eq!(bench.holds(&bench.served(), "refs/heads/feature").await, Some(made.to_string()));
    assert_eq!(bench.holds(&decoy, "refs/heads/feature").await, None);
}

// traces: P6 keep "with the repository's hooks, its ssh command and unknown protocols turned off"
#[tokio::test]
async fn a_push_runs_the_persons_ssh_never_the_ssh_command_the_checkouts_config_names() {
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
    bench.git(&at, &["config", "core.sshCommand", &planted.display().to_string()]).await;

    repo.push(&at, &to("refs/heads/feature")).await.unwrap();

    assert!(!bench.tripped("planted-ssh"), "the push ran the ssh command the checkout's config names");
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
async fn no_hook_or_fsmonitor_a_checkout_or_its_clone_names_runs_when_tend_uses_the_worktree() {
    let bench = GitBench::new().await;
    let repo = bench.adapter();
    let (clone, at) = bench.worktree(&repo, "feature", "s-1").await;
    bench.commit(&at).await;
    let hooks = bench.path("hooks");
    for hook in ["pre-push", "reference-transaction", "post-checkout", "pre-commit"] {
        executable(&hooks.join(hook), &format!("#!/bin/sh\ntouch '{}'\nexit 1\n", bench.path("hook.ran").display()));
    }
    std::fs::copy(hooks.join("pre-push"), clone.0.join("hooks/pre-push")).unwrap();
    bench.git(&at, &["config", "core.hooksPath", &hooks.display().to_string()]).await;
    bench.git(&at, &["config", "core.fsmonitor", &bench.tripwire("fsmonitor").display().to_string()]).await;

    repo.squash(&at, &Branch::parse("main").unwrap(), "Squashed").await.unwrap();
    repo.push(&at, &to("refs/heads/feature")).await.unwrap();
    repo.unpushed(&at).await.unwrap();
    let second = bench.path("s-2");
    repo.add_worktree(&clone, &Branch::parse("second").unwrap(), &second).await.unwrap();
    repo.remove_worktree(&second).await.unwrap();
    repo.remove_worktree(&at).await.unwrap();

    assert!(!bench.tripped("hook"), "a hook ran");
    assert!(!bench.tripped("fsmonitor"), "an fsmonitor ran");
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

// A contract pin: nothing Tend runs signs or pages yet, so no run can show those switched off; the
// command line git is handed is the contract.
// traces: P6 keep "turns off hooks, fsmonitor, signing and the pager on the command line"
#[tokio::test]
async fn every_command_in_a_worktree_is_handed_the_switches_and_none_of_the_persons_config() {
    let fake = World::fake();
    fake.processes.script(GIT, Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::new(), stderr: Bytes::new() }));
    let repo = tend_git::repo(fake.world.clone(), Git { program: PathBuf::from(GIT), clones: PathBuf::from("/tend/clones"), env: Vec::new() });
    let at = PathBuf::from("/tend/worktrees/s-1");
    let clone = repo.ensure(&Remote::parse("/remotes/garden.git").unwrap()).await.unwrap();
    // What git's `worktree add` leaves in the worktree.
    let gitdir = clone.0.join("worktrees/s-1");
    fake.files.write_atomic(&at.join(".git"), Bytes::from(format!("gitdir: {}\n", gitdir.display()))).await.unwrap();
    repo.add_worktree(&clone, &Branch::parse("feature").unwrap(), &at).await.unwrap();

    repo.unpushed(&at).await.unwrap();

    let tree = ("GIT_WORK_TREE".to_owned(), at.display().to_string());
    let in_worktree: Vec<Command> = fake.processes.ran().into_iter().filter(|command| command.env.contains(&tree)).collect();
    assert!(!in_worktree.is_empty(), "no command ran in the worktree");
    for command in in_worktree {
        let args = command.args.join(" ");
        for switch in ["--no-pager", "-c core.hooksPath=/dev/null", "-c core.fsmonitor=false", "-c commit.gpgSign=false", "-c tag.gpgSign=false"] {
            assert!(args.contains(switch), "{switch} is missing from {args}");
        }
        for (key, value) in [("GIT_CONFIG_NOSYSTEM", "1".to_owned()), ("GIT_CONFIG_GLOBAL", "/dev/null".to_owned()), ("GIT_DIR", gitdir.display().to_string())]
        {
            assert!(command.env.contains(&(key.to_owned(), value.clone())), "{key}={value} is missing from {:?}", command.env);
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
async fn unpushed_fetches_the_recorded_repository_whatever_url_rewrite_the_checkouts_config_holds() {
    let bench = GitBench::new().await;
    let decoy = bench.bare("decoy.git").await;
    let repo = bench.adapter();
    let (_, at) = bench.worktree(&repo, "feature", "s-1").await;
    let made = bench.commit(&at).await;
    bench.git(&at, &["push", "--quiet", &decoy.display().to_string(), "HEAD:refs/heads/feature"]).await;
    bench.git(&at, &["config", &format!("url.{}.insteadOf", decoy.display()), &bench.served().display().to_string()]).await;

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
    std::fs::copy(theirs.0.with_extension("json"), ours.0.with_extension("json")).unwrap();

    let reused = repo.ensure(&bench.remote()).await;

    let named = |why: &str| why.contains(&ours.0.display().to_string()) && why.contains(&other.display().to_string());
    assert!(matches!(&reused, Err(RepoFault::Refused(why)) if named(why)), "{reused:?}");
}
