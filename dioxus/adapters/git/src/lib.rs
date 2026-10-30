//! The git CLI adapter of `Repo`. Each remote's one full clone is a bare repository at
//! `<clones>/<name>-<hash>`, fetching branches to `refs/remotes/origin/*` and Tend's own refs to
//! `refs/remotes/origin-tend/*`, so a commit any ref of the remote holds, archive refs included,
//! never reads as unpushed. The only code in Tend that runs `git push` or squashes a branch.

use std::io;
use std::path::{Path, PathBuf};

use futures::FutureExt;
use tend_repo::{BoxFuture, Branch, CommitId, Push, Remote, Repo, RepoDir, RepoFault};
use tend_world::{Bytes, Command, Exit, World};

/// How this machine runs git: the program, the folder the clones live in, and the whole
/// environment git gets (the child inherits nothing): `HOME` for its config and keys,
/// `SSH_AUTH_SOCK` for an agent, and whatever else the remotes need.
#[derive(Debug, Clone)]
pub struct Git {
    pub program: PathBuf,
    pub clones: PathBuf,
    pub env: Vec<(String, String)>,
}

pub fn repo(w: World, git: Git) -> impl Repo {
    GitRepo { w, git }
}

struct GitRepo {
    w: World,
    git: Git,
}

/// What a git run printed, when it ran to its end.
struct Ran {
    ok: bool,
    stdout: String,
    stderr: String,
}

/// The stable name of a remote's clone: its last path segment, then a hash of the whole address.
fn clone_name(r: &Remote) -> String {
    let last = r.as_str().trim_end_matches('/').rsplit(['/', ':']).next().unwrap_or_default().trim_end_matches(".git");
    let readable: String = last.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')).take(40).collect();
    // FNV-1a: the same name for the same remote across builds.
    let hash = r.as_str().bytes().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3));
    format!("{}-{hash:016x}", if readable.is_empty() { "repo" } else { &readable })
}

// shortcut: a path git is handed is read as UTF-8 (the world's `Command` takes strings); Tend's own
// folders are UTF-8, upgrade if a clone or worktree ever lives under one that is not.
fn arg(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

impl GitRepo {
    /// Runs git in `at`, never in a repository enclosing it, with git's messages in English. A
    /// folder that is not there or is no repository is `Missing`; git that cannot start is `Refused`.
    async fn run(&self, at: &Path, args: &[&str]) -> Result<Ran, RepoFault> {
        let mut command = Command::new(&self.git.program, "/").args(["-C".to_owned(), arg(at)]).args(args.iter().copied());
        command.env.extend(self.git.env.iter().cloned());
        command = command.env("GIT_TERMINAL_PROMPT", "0").env("LC_ALL", "C");
        if let Some(parent) = at.parent() {
            command = command.env("GIT_CEILING_DIRECTORIES", arg(parent));
        }
        let output = self.w.processes.run(command).await;
        let text = |bytes: &Bytes| String::from_utf8_lossy(bytes).trim().to_owned();
        let ran = Ran { ok: output.succeeded(), stdout: text(&output.stdout), stderr: text(&output.stderr) };
        match output.exit {
            Exit::NotStarted(why) => Err(RepoFault::Refused(why)),
            _ if !ran.ok && ["cannot change to", "not a git repository"].iter().any(|gone| ran.stderr.contains(gone)) => {
                Err(RepoFault::Missing(at.to_path_buf()))
            }
            _ => Ok(ran),
        }
    }

    /// As `run`, with any failure `Refused`, answering what git printed.
    async fn done(&self, at: &Path, args: &[&str]) -> Result<String, RepoFault> {
        let ran = self.run(at, args).await?;
        if ran.ok { Ok(ran.stdout) } else { Err(RepoFault::Refused(ran.stderr)) }
    }

    async fn has(&self, d: &Path, refname: &str) -> Result<bool, RepoFault> {
        Ok(self.run(d, &["rev-parse", "--verify", "--quiet", refname]).await?.ok)
    }

    async fn read(&self, p: &Path) -> io::Result<String> {
        Ok(String::from_utf8_lossy(&self.w.files.read(p).await?).trim().to_owned())
    }

    async fn ensure(&self, r: &Remote) -> Result<RepoDir, RepoFault> {
        let dir = self.git.clones.join(clone_name(r));
        let made = matches!(self.run(&dir, &["config", "--get", "remote.origin.url"]).await, Ok(Ran { ok: true, .. }));
        if !made {
            self.done(Path::new("/"), &["init", "--quiet", "--bare", &arg(&dir)]).await?;
            self.done(&dir, &["config", "remote.origin.url", r.as_str()]).await?;
            self.done(&dir, &["config", "--replace-all", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"]).await?;
            self.done(&dir, &["config", "--add", "remote.origin.fetch", "+refs/tend/*:refs/remotes/origin-tend/*"]).await?;
        }
        for args in [&["fetch", "--quiet", "--prune", "origin"][..], &["remote", "set-head", "origin", "--auto"]] {
            let ran = self.run(&dir, args).await?;
            if !ran.ok {
                return Err(RepoFault::Unreachable(ran.stderr));
            }
        }
        Ok(RepoDir(dir))
    }

    async fn clones(&self) -> Result<Vec<(Remote, RepoDir)>, RepoFault> {
        let entries = match self.w.files.list(&self.git.clones).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Vec::new(),
            listed => listed.map_err(|error| RepoFault::Refused(error.to_string()))?,
        };
        let mut clones = Vec::new();
        for dir in entries {
            let url = self.run(&dir, &["config", "--get", "remote.origin.url"]).await?;
            if let (true, Ok(remote)) = (url.ok, Remote::parse(&url.stdout)) {
                clones.push((remote, RepoDir(dir)));
            }
        }
        Ok(clones)
    }

    async fn add_worktree(&self, d: &RepoDir, b: &Branch, at: &Path) -> Result<(), RepoFault> {
        if let Some((held, _)) = self.worktrees(d).await?.into_iter().find(|(_, held)| held == b) {
            return Err(RepoFault::Taken { branch: b.clone(), at: held });
        }
        let (at_arg, theirs) = (arg(at), format!("refs/remotes/origin/{b}"));
        let start = if self.has(&d.0, b.refname().as_str()).await? {
            None
        } else if self.has(&d.0, &theirs).await? {
            Some(theirs.as_str())
        } else {
            Some("refs/remotes/origin/HEAD")
        };
        match start {
            None => self.done(&d.0, &["worktree", "add", "--quiet", &at_arg, b.as_str()]).await?,
            Some(start) => self.done(&d.0, &["worktree", "add", "--quiet", "--no-track", "-b", b.as_str(), &at_arg, start]).await?,
        };
        // git records a worktree by its real path; keep the path it was added at, to name it by.
        let admin = self.done(at, &["rev-parse", "--absolute-git-dir"]).await?;
        self.w.files.write_atomic(&Path::new(&admin).join("tend-path"), Bytes::from(at_arg)).await.map_err(|error| RepoFault::Refused(error.to_string()))
    }

    async fn worktrees(&self, d: &RepoDir) -> Result<Vec<(PathBuf, Branch)>, RepoFault> {
        self.done(&d.0, &["worktree", "prune"]).await?;
        let admins = match self.w.files.list(&d.0.join("worktrees")).await {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Vec::new(),
            listed => listed.map_err(|error| RepoFault::Refused(error.to_string()))?,
        };
        let mut listed = Vec::new();
        for admin in admins {
            let head = self.read(&admin.join("HEAD")).await.unwrap_or_default();
            let Some(branch) = head.strip_prefix("ref: refs/heads/").and_then(|name| Branch::parse(name).ok()) else { continue };
            let path = match self.read(&admin.join("tend-path")).await {
                Ok(added) => PathBuf::from(added),
                Err(_) => PathBuf::from(self.read(&admin.join("gitdir")).await.unwrap_or_default().trim_end_matches("/.git")),
            };
            listed.push((path, branch));
        }
        listed.sort();
        Ok(listed)
    }

    async fn remove_worktree(&self, at: &Path) -> Result<(), RepoFault> {
        let common = self.done(at, &["rev-parse", "--path-format=absolute", "--git-common-dir"]).await?;
        let removed = self.run(Path::new(&common), &["worktree", "remove", &arg(at)]).await?;
        match removed.stderr {
            _ if removed.ok => Ok(()),
            why if why.contains("modified or untracked") => Err(RepoFault::Dirty(at.to_path_buf())),
            why if why.contains("is not a working tree") => Err(RepoFault::Missing(at.to_path_buf())),
            why => Err(RepoFault::Refused(why)),
        }
    }

    async fn unpushed(&self, at: &Path) -> Result<Vec<CommitId>, RepoFault> {
        let common = self.done(at, &["rev-parse", "--path-format=absolute", "--git-common-dir"]).await?;
        let fetched = self.run(Path::new(&common), &["fetch", "--quiet", "--prune", "origin"]).await?;
        if !fetched.ok {
            return Err(RepoFault::Unreachable(fetched.stderr));
        }
        let listed = self.done(at, &["rev-list", "HEAD", "--not", "--remotes"]).await?;
        listed.lines().map(|line| CommitId::parse(line).map_err(|error| RepoFault::Refused(error.to_string()))).collect()
    }

    async fn push(&self, at: &Path, p: &Push) -> Result<(), RepoFault> {
        let (onto, lease) = (format!("HEAD:{}", p.to), p.lease.as_ref().map(|lease| format!("--force-with-lease={}:{lease}", p.to)));
        let mut args = vec!["push", "--porcelain"];
        args.extend(lease.as_deref());
        args.extend(["origin", onto.as_str()]);
        let ran = self.run(at, &args).await?;
        // `--porcelain` marks a ref the remote refused with `!`, its reason in the last field (the
        // remote's own words come on stderr as `remote:` lines); one that already held what was sent
        // is `=` and done, as git checks no lease there.
        let marked = |mark: char| ran.stdout.lines().find(|line| line.starts_with(mark));
        let rejected = |why: &str| Err(RepoFault::Rejected { to: p.to.clone(), why: why.to_owned() });
        if let Some(line) = marked('!') {
            let reason = line.rsplit('\t').next().unwrap_or(line);
            let said = ran.stderr.lines().filter_map(|said| said.strip_prefix("remote:")).map(str::trim).filter(|said| !said.is_empty());
            return rejected(&std::iter::once(reason).chain(said).collect::<Vec<_>>().join("; "));
        }
        if !ran.ok {
            return Err(RepoFault::Unreachable(ran.stderr));
        }
        Ok(())
    }

    /// Plumbing alone, from one read of the head: its tree committed onto where the branch left
    /// `base`, authored and committed as the head's author, then the branch moved there only while
    /// it still holds that head, so the worktree's files and index stay as they were.
    async fn squash(&self, at: &Path, base: &Branch, message: &str) -> Result<CommitId, RepoFault> {
        let branch = self.run(at, &["symbolic-ref", "--quiet", "HEAD"]).await?;
        if !branch.ok {
            return Err(RepoFault::Refused(format!("the worktree at {} is on no branch", at.display())));
        }
        let head = self.done(at, &["rev-parse", "--verify", "HEAD^{commit}"]).await?;
        let fork = self.run(at, &["merge-base", &head, &format!("refs/remotes/origin/{base}")]).await?;
        if !fork.ok {
            let why = if fork.stderr.is_empty() { format!("{} shares no commit with {base}", branch.stdout) } else { fork.stderr };
            return Err(RepoFault::Refused(why));
        }
        if fork.stdout == head {
            return Err(RepoFault::Refused(format!("{} has no commits since it left {base}", branch.stdout)));
        }
        let commit = self.done(at, &["cat-file", "commit", &head]).await?;
        let author = commit.lines().find_map(|line| line.strip_prefix("author ")).unwrap_or_default();
        let (name, rest) = author.split_once(" <").unwrap_or_default();
        let (email, _) = rest.split_once('>').unwrap_or_default();
        let [an, ae, cn, ce] =
            [("author.name", name), ("author.email", email), ("committer.name", name), ("committer.email", email)].map(|(key, value)| format!("{key}={value}"));
        let tree = format!("{head}^{{tree}}");
        let squashed = self.done(at, &["-c", &an, "-c", &ae, "-c", &cn, "-c", &ce, "commit-tree", &tree, "-p", &fork.stdout, "-m", message]).await?;
        let squashed = CommitId::parse(&squashed).map_err(|error| RepoFault::Refused(error.to_string()))?;
        self.done(at, &["update-ref", &branch.stdout, squashed.as_str(), &head]).await?;
        Ok(squashed)
    }
}

impl Repo for GitRepo {
    fn ensure(&self, r: &Remote) -> BoxFuture<'_, Result<RepoDir, RepoFault>> {
        let r = r.clone();
        async move { self.ensure(&r).await }.boxed()
    }

    fn clones(&self) -> BoxFuture<'_, Result<Vec<(Remote, RepoDir)>, RepoFault>> {
        self.clones().boxed()
    }

    fn add_worktree(&self, d: &RepoDir, b: &Branch, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>> {
        let (d, b, at) = (d.clone(), b.clone(), at.to_path_buf());
        async move { self.add_worktree(&d, &b, &at).await }.boxed()
    }

    fn worktrees(&self, d: &RepoDir) -> BoxFuture<'_, Result<Vec<(PathBuf, Branch)>, RepoFault>> {
        let d = d.clone();
        async move { self.worktrees(&d).await }.boxed()
    }

    fn remove_worktree(&self, at: &Path) -> BoxFuture<'_, Result<(), RepoFault>> {
        let at = at.to_path_buf();
        async move { self.remove_worktree(&at).await }.boxed()
    }

    fn unpushed(&self, at: &Path) -> BoxFuture<'_, Result<Vec<CommitId>, RepoFault>> {
        let at = at.to_path_buf();
        async move { self.unpushed(&at).await }.boxed()
    }

    fn push(&self, at: &Path, p: &Push) -> BoxFuture<'_, Result<(), RepoFault>> {
        let (at, p) = (at.to_path_buf(), p.clone());
        async move { self.push(&at, &p).await }.boxed()
    }

    fn squash(&self, at: &Path, base: &Branch, message: &str) -> BoxFuture<'_, Result<CommitId, RepoFault>> {
        let (at, base, message) = (at.to_path_buf(), base.clone(), message.to_owned());
        async move { self.squash(&at, &base, &message).await }.boxed()
    }
}
